import {
  useState,
  useEffect,
  useRef,
  useMemo,
  useCallback,
  useContext,
  createContext,
} from 'react';
import { useLinkCheck, LinkStatus, readDiscord, parseLink, requireToken } from './linkCheck';
import { linkError, linkRule, collectFormErrors, BAD_LINK, NO_TOKEN } from './errors';
import Cache from '@react-native-async-storage/async-storage';
import { Text, View, Keyboard, TextInput } from 'react-native';
import {
  Field,
  Button,
  CenterModal,
  useTheme,
  easeLayout,
  showAlert,
  showToast,
} from './ui';
import {
  SearchablePickerModal,
  DestinationThreePanelModal,
  ParentMessagePickerModal,
  SAVED_MESSAGES_KEY,
  defaultFormFromCfg,
  defaultTargetFor,
  getBots,
  getWebhooks,
  getDefaultSender,
  channelDisplay,
} from './windows';
import { useGuildCache } from './useGuildCache';
import { fileLimitBytes, oversizedFiles } from './sendChecks';
import { fromMessage } from './load';
import {
  buildMessage,
  DEFAULT_MENTION_TYPES,
  buildMessages,
  checkParts,
  splitCounter,
  parseMessageRef,
  DEFAULT_SPLIT,
  DEFAULT_SUGGESTION_TYPES,
  DEFAULT_TOOLBAR_BUTTONS,
  DEFAULT_DELIVERY_OPTIONS,
  HARD_LIMITS,
  MAX_SPLIT_PARTS,
  fetchChannelThreads,
} from './api';
import { useAttachments } from './attachments';
import { useJsonEditor } from './jsonEditor';
import { MAX_SAVED } from './importJson';
import { useSendProgress, SendProgressModal } from './sendProgress';

const DRAFT_KEY = 'discord_desk_draft_v1';

function useDebouncedValue(value, delayMs, immediate = false) {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    if (immediate) {
      setDebounced(value);
      return undefined;
    }
    const id = setTimeout(() => setDebounced(value), delayMs);
    return () => clearTimeout(id);
  }, [value, delayMs, immediate]);
  return immediate ? value : debounced;
}

function hasEmbedContent(form) {
  return (form?.embeds || []).some(
    (e) =>
      (e.title || '').trim() ||
      (e.body || '').trim() ||
      (e.author || '').trim() ||
      (e.footer || '').trim() ||
      (e.images || '').trim() ||
      (e.thumb || '').trim() ||
      (e.fields || []).length > 0
  );
}

function hasBlockContent(form) {
  return (form?.blocks || []).some(
    (b) =>
      (b.text || '').trim() ||
      (b.images || '').trim() ||
      (b.buttons || '').trim() ||
      (b.thumb || '').trim() ||
      (b.blocks || []).length > 0 ||
      (b.kind && b.kind !== 'Text')
  );
}

function hasRealMessageContent(type, f, files, cfg) {
  if (files && files.length > 0) return true;
  if ((f.threadName || '').trim()) return true;
  if ((f.replyTo || '').trim()) return true;
  if ((f.parentLink || '').trim()) return true;
  if ((f.username || '').trim() !== (cfg?.defaultWebhookName || '').trim()) return true;
  if ((f.avatar || '').trim() !== (cfg?.defaultWebhookAvatar || '').trim()) return true;
  if (type === 'Plain') return !!(f.body || '').trim();
  if (type === 'Embed') return !!(f.above || '').trim() || hasEmbedContent(f);
  if (type === 'Components') return hasBlockContent(f);
  return false;
}

function makeContentSnapshot(type, formObj, files, editing, mentions) {
  return JSON.stringify({
    type,
    f: formObj,
    files: files.map((x) => `${x.id}:${x.spoiler ? 1 : 0}`),
    kept: editing?.attachments?.map((x) => x.id),
    mentions,
  });
}

const TAB_ORDER = { Normal: 0, JSON: 1, Preview: 2 };
const ComposeContext = createContext(null);

export function useCompose() {
  const ctx = useContext(ComposeContext);
  if (!ctx) throw new Error('useCompose must be used inside ComposeProvider');
  return ctx;
}

export function ComposeProvider({ cfg, savedItems = [], sentHistory = [], onRefreshLists, children }) {
  const { styles } = useTheme();
  const bots = useMemo(() => getBots(cfg), [cfg]);
  const hooks = useMemo(() => getWebhooks(cfg), [cfg]);

  const [type, setType] = useState('Plain');
  const [mode, setMode] = useState('Normal');
  const [slideDir, setSlideDir] = useState(0);

  const [senderKind, setSenderKind] = useState('bot');
  const [botId, setBotId] = useState('');
  const [hookId, setHookId] = useState('');

  const [guildId, setGuildId] = useState('');
  const [channel, setChannel] = useState('');

  const [f, setF] = useState(() => defaultFormFromCfg(cfg));
  const [mentions, setMentions] = useState(true);
  const [splitEnabled, setSplitEnabled] = useState(true);

  const [editing, setEditing] = useState(null);
  const [savedTitle, setSavedTitle] = useState('');
  const [savedId, setSavedId] = useState('');

  const [hookOverridesOpen, setHookOverridesOpen] = useState(false);
  const [replyOpen, setReplyOpen] = useState(false);
  const [threadModeOpen, setThreadModeOpen] = useState(false);
  const [parentSentId, setParentSentId] = useState('');
  const [parentSavedId, setParentSavedId] = useState('');
  const [editLinkModalOpen, setEditLinkModalOpen] = useState(false);
  const [editLinkDraft, setEditLinkDraft] = useState('');
  const [loadingEditLink, setLoadingEditLink] = useState(false);
  const [editLinkError, setEditLinkError] = useState('');

  const [pickerModal, setPickerModal] = useState(null);
  const [saveModalOpen, setSaveModalOpen] = useState(false);
  const [saveNameDraft, setSaveNameDraft] = useState('');
  const [leaveAfterSave, setLeaveAfterSave] = useState(false);
  const onLeaveAfterSaveRef = useRef(null);

  const [ready, setReady] = useState(false);
  const [baselineSnapshot, setBaselineSnapshot] = useState(null);
  const loadedFromExistingRef = useRef(false);

  const compressPhotos = cfg.compressPhotos !== false;
  const suggestionsEnabled = cfg.suggestionsEnabled !== false;
  const suggestionTypes = useMemo(
    () => ({ ...DEFAULT_SUGGESTION_TYPES, ...(cfg.suggestionTypes || {}) }),
    [cfg.suggestionTypes]
  );
  const toolbarEnabled = cfg.toolbarEnabled !== false;
  const toolbarButtons = useMemo(
    () => ({ ...DEFAULT_TOOLBAR_BUTTONS, ...(cfg.toolbarButtons || {}) }),
    [cfg.toolbarButtons]
  );
  const deliveryOptionsEnabled = cfg.deliveryOptionsEnabled !== false;
  const deliveryOptions = useMemo(
    () => ({ ...DEFAULT_DELIVERY_OPTIONS, ...(cfg.deliveryOptions || {}) }),
    [cfg.deliveryOptions]
  );

  const existingAttachmentCount =
    type === 'Components' ? 0 : editing?.attachments?.length || 0;

  const attachments = useAttachments({
    compressPhotos,
    spoilerImages: f.spoilerImages,
    existingCount: existingAttachmentCount,
  });
  const { files, effectiveFiles, resetAttachments } = attachments;

  const jsonEditor = useJsonEditor({
    editing,
    canReply: senderKind === 'bot' && !editing,
    setType,
    setF,
    setMentions,
    setReplyOpen,
    setThreadModeOpen,
    setMode,
    setSlideDir,
  });

  const activeBot = useMemo(
    () =>
      senderKind === 'bot'
        ? bots.find((b) => b.id === botId) || bots[0] || null
        : null,
    [senderKind, bots, botId]
  );

  const activeHook = useMemo(
    () =>
      senderKind === 'webhook'
        ? hooks.find((h) => h.id === hookId) || null
        : null,
    [senderKind, hooks, hookId]
  );

  const cacheBot = useMemo(() => {
    if (activeBot) return activeBot;
    const def = getDefaultSender(cfg);
    if (def?.kind === 'bot') {
      return bots.find((b) => b.id === def.id) || bots[0] || null;
    }
    return bots[0] || null;
  }, [activeBot, cfg, bots]);

  const { list, roles, members, emojis, tiers } = useGuildCache(cacheBot);

  const servers = useMemo(() => {
    if (senderKind === 'webhook') {
      const map = new Map();
      for (const item of list) {
        if (item.guildId && !map.has(item.guildId)) {
          map.set(item.guildId, {
            id: item.guildId,
            name: item.guild || `Server (${item.guildId})`,
          });
        }
      }
      return Array.from(map.values());
    }
    const added = Array.isArray(activeBot?.servers) ? activeBot.servers : [];
    return added.map((sItem) => ({
      id: sItem.id,
      name: sItem.name || `Server (${sItem.id})`,
    }));
  }, [senderKind, activeBot, list]);

  useEffect(() => {
    if (!ready || editing || senderKind !== 'bot') return;
    if (servers.length === 0) {
      if (guildId) setGuildId('');
      if (channel) setChannel('');
      return;
    }
    const preferredServerId =
      (activeBot?.defaultServerId &&
      servers.some((srv) => srv.id === activeBot.defaultServerId)
        ? activeBot.defaultServerId
        : '') || servers[0].id;

    if (!guildId) {
      setGuildId(preferredServerId);
      if (!channel) setChannel(defaultTargetFor(activeBot, preferredServerId).channel);
    } else if (!servers.some((srv) => srv.id === guildId)) {
      setGuildId(preferredServerId);
      setChannel(defaultTargetFor(activeBot, preferredServerId).channel);
    }
  }, [ready, editing, senderKind, activeBot, servers, guildId, channel]);

  const activeGuildId = useMemo(() => {
    if (guildId) return guildId;
    const chId = channel || activeHook?.channelId || '';
    if (!chId) return '';
    return list.find((x) => x.id === chId)?.guildId || '';
  }, [guildId, channel, activeHook, list]);

  // Webhooks can't tell us the server's boost level
  const uploadTier =
    senderKind === 'bot' ? tiers[editing?.guildId || activeGuildId] : undefined;

  const resetSession = useCallback(
    (initialLoad) => {
      loadedFromExistingRef.current = !!initialLoad && initialLoad.kind !== 'composeInThread';
      setSavedId(initialLoad?.kind === 'saved' ? initialLoad.item.id : '');
      setMode('Normal');
      setSlideDir(0);
      setPickerModal(null);
      setSaveModalOpen(false);
      setLeaveAfterSave(false);
      onLeaveAfterSaveRef.current = null;
      setHookOverridesOpen(false);
      setReplyOpen(false);
      setThreadModeOpen(false);
      setParentSentId('');
      setParentSavedId('');
      setEditLinkModalOpen(false);
      setEditLinkDraft('');
      resetAttachments();
      jsonEditor.resetJson();

      const defSender = getDefaultSender(cfg);

      if (!initialLoad) {
        setType('Plain');
        setF(defaultFormFromCfg(cfg));
        setMentions(true);
        setSplitEnabled(true);
        setGuildId('');
        setChannel('');
        setEditing(null);
        setSavedTitle('');
        if (defSender?.kind === 'webhook') {
          const wh = hooks.find((h) => h.id === defSender.id) || hooks[0];
          setSenderKind('webhook');
          setHookId(wh?.id || '');
          setBotId(bots[0]?.id || '');
          setChannel(wh?.channelId || '');
        } else {
          const bt =
            (defSender?.kind === 'bot' && bots.find((b) => b.id === defSender.id)) ||
            bots[0] ||
            null;
          setSenderKind('bot');
          setBotId(bt?.id || '');
          setHookId('');
          const target = defaultTargetFor(bt);
          setGuildId(target.guildId);
          setChannel(target.channel);
        }
      } else if (initialLoad.kind === 'saved') {
        const item = initialLoad.item;
        setType(item.type || 'Plain');
        setF({ ...defaultFormFromCfg(cfg), ...(item.f || {}) });
        setMentions(!!item.mentions);
        setSplitEnabled(!!item.splitEnabled);
        setSavedTitle(item.title || '');
        setEditing(null);

        if (item.senderKind === 'webhook' || item.hookId) {
          const matchedHook =
            hooks.find((h) => h.id === item.hookId) || hooks[0] || null;
          setSenderKind('webhook');
          setHookId(matchedHook?.id || '');
          setBotId(bots[0]?.id || '');
          setGuildId(item.guildId || '');
          setChannel(item.channel || matchedHook?.channelId || '');
          if ((item.f?.username || '').trim() || (item.f?.avatar || '').trim()) {
            setHookOverridesOpen(true);
          }
        } else {
          const matchedBot =
            (item.botId && bots.find((b) => b.id === item.botId)) ||
            (defSender?.kind === 'bot' && bots.find((b) => b.id === defSender.id)) ||
            bots[0] ||
            null;
          setSenderKind('bot');
          setBotId(matchedBot?.id || '');
          setHookId('');
          setGuildId(item.guildId || '');
          setChannel(item.channel || '');
        }
      } else if (initialLoad.kind === 'editSent' || initialLoad.kind === 'reuseSent') {
        const isEdit = initialLoad.kind === 'editSent';
        const { parsed, meta } = initialLoad;
        const resolvedType = parsed.type || 'Plain';
        setType(resolvedType);
        setF({
          ...defaultFormFromCfg(cfg),
          ...parsed.f,
          threadId: meta.threadId || '',
          silent: !!meta.silent,
          noPreview: !!meta.noPreview,
          username: meta.username || '',
          avatar: meta.avatar || '',
        });
        setMentions(!!meta.mentions);
        setSplitEnabled(!isEdit || (Array.isArray(meta.partIds) && meta.partIds.length > 1));
        setSavedTitle('');

        if (meta.hook || meta.senderKind === 'webhook') {
          const matchedHook =
            hooks.find((h) => h.id === meta.hookId) ||
            hooks.find((h) => meta.hookUrl && h.url === meta.hookUrl) ||
            null;
          setSenderKind('webhook');
          setHookId(matchedHook?.id || meta.hookId || '');
          setBotId(bots[0]?.id || '');
          setGuildId(meta.guildId || '');
          setChannel(meta.channel || matchedHook?.channelId || '');
          if (!isEdit && ((meta.username || '').trim() || (meta.avatar || '').trim())) {
            setHookOverridesOpen(true);
          }
          setEditing(
            isEdit
              ? {
                  ...meta,
                  hookUrl: matchedHook?.url || meta.hookUrl || '',
                  parsedType: resolvedType,
                }
              : null
          );
        } else {
          const matchedBot =
            (meta.botId && bots.find((b) => b.id === meta.botId)) ||
            bots[0] ||
            null;
          setSenderKind('bot');
          setBotId(matchedBot?.id || '');
          setHookId('');
          setGuildId(meta.guildId || '');
          setChannel(meta.channel || '');
          setEditing(isEdit ? { ...meta, parsedType: resolvedType } : null);
        }
      } else if (initialLoad.kind === 'composeInThread') {
        const { meta } = initialLoad;
        setType('Plain');
        setF({
          ...defaultFormFromCfg(cfg),
          threadId: meta.threadId || '',
        });
        setMentions(true);
        setSplitEnabled(true);
        setSavedTitle('');
        setEditing(null);

        const matchedBot =
          (meta.botId && bots.find((b) => b.id === meta.botId)) ||
          (meta.guildId &&
            bots.find(
              (b) => Array.isArray(b.servers) && b.servers.some((s) => s.id === meta.guildId)
            )) ||
          (defSender?.kind === 'bot' && bots.find((b) => b.id === defSender.id)) ||
          bots[0] ||
          null;
        setSenderKind('bot');
        setBotId(matchedBot?.id || '');
        setHookId('');
        setGuildId(meta.guildId || '');
        setChannel(meta.channel || '');
      }
      setBaselineSnapshot(null);
      setReady(true);
    },
    [cfg, bots, hooks]
  );

  // Debounce heavy JSON.stringify while typing in Editor; flush immediately on session load or tab switch
  const debouncedF = useDebouncedValue(f, 250, mode !== 'Normal' || baselineSnapshot === null);

  // Tracks real content edits only — ignores passive sender/server/channel defaults
  const contentSnapshot = useMemo(
    () => makeContentSnapshot(type, debouncedF, files, editing, mentions),
    [type, debouncedF, files, editing, mentions]
  );

  useEffect(() => {
    if (ready && baselineSnapshot === null) {
      setBaselineSnapshot(contentSnapshot);
    }
  }, [ready, baselineSnapshot, contentSnapshot]);

  const hasContent = useMemo(
    () => hasRealMessageContent(type, f, files, cfg),
    [type, f, files, cfg]
  );

  const isDirty = useMemo(() => {
    if (!ready || baselineSnapshot === null) return false;
    if (f !== debouncedF && hasContent) return true;
    if (contentSnapshot === baselineSnapshot) return false;
    // On a fresh blank message, only prompt if real message content exists
    if (!loadedFromExistingRef.current && !editing && !hasContent) return false;
    return true;
  }, [ready, baselineSnapshot, f, debouncedF, contentSnapshot, editing, hasContent]);

  const canSave = hasContent || (editing?.attachments?.length || 0) > 0;

  // One unsent draft, kept in case Android closes the app. Attachments aren't included.
  const draftTimerRef = useRef(null);
  const wroteDraftRef = useRef(false);

  const clearDraft = useCallback(() => {
    clearTimeout(draftTimerRef.current);
    wroteDraftRef.current = false;
    Cache.removeItem(DRAFT_KEY).catch(() => {});
  }, []);

  const restoreDraft = useCallback(async () => {
    try {
      const raw = await Cache.getItem(DRAFT_KEY);
      if (!raw) return;
      const item = JSON.parse(raw);
      showAlert('Restore draft?', 'You have an unsent message from earlier.', [
        { text: 'Discard', style: 'destructive', onPress: clearDraft },
        {
          text: 'Restore',
          onPress: () => {
            resetSession({ kind: 'saved', item });
            wroteDraftRef.current = true;
            setBaselineSnapshot('');
          },
        },
      ]);
    } catch {}
  }, [clearDraft, resetSession]);

  useEffect(() => {
    if (!isDirty || editing || cfg.autoSaveDraft === false) return;
    const hasTextOrBlocks =
      !!(type === 'Embed' ? f.above : type === 'Plain' ? f.body : '')?.trim() ||
      (type === 'Embed' && hasEmbedContent(f)) ||
      (type === 'Components' && hasBlockContent(f));
    if (!hasTextOrBlocks) {
      if (wroteDraftRef.current) clearDraft();
      return;
    }
    draftTimerRef.current = setTimeout(() => {
      wroteDraftRef.current = true;
      Cache.setItem(
        DRAFT_KEY,
        JSON.stringify({
          id: savedId,
          title: savedTitle,
          type,
          f,
          senderKind,
          botId,
          hookId,
          guildId,
          channel,
          mentions,
          splitEnabled,
        })
      ).catch(() => {});
    }, 800);
    return () => clearTimeout(draftTimerRef.current);
  }, [
    contentSnapshot,
    isDirty,
    editing,
    savedId,
    savedTitle,
    senderKind,
    botId,
    hookId,
    guildId,
    channel,
    splitEnabled,
    cfg.autoSaveDraft,
    clearDraft,
  ]);

  useEffect(() => {
    if (!editing && !replyOpen && !threadModeOpen && (f.threadName || '').trim()) {
      setThreadModeOpen(true);
    }
  }, [editing, replyOpen, threadModeOpen, f.threadName]);

  const autoSplitSetting = cfg.split?.enabled !== false;
  const editPartLimit =
    editing && Array.isArray(editing.partIds) && editing.partIds.length > 1
      ? editing.partIds.length
      : 1;
  const isMultiPartEdit = Boolean(editing && editPartLimit > 1);
  const splitting = isMultiPartEdit ? true : autoSplitSetting && splitEnabled && !editing;
  const effectiveMaxParts = isMultiPartEdit ? editPartLimit : MAX_SPLIT_PARTS;

  const splitOpts = useMemo(
    () => ({
      ...DEFAULT_SPLIT,
      ...(cfg.split || {}),
      maxParts: effectiveMaxParts,
      enabled: splitting,
    }),
    [cfg.split, splitting, effectiveMaxParts]
  );

  const maxLimit = splitting
    ? Math.min(effectiveMaxParts * 2000, HARD_LIMITS.maxTotalChars)
    : 2000;
  const mainText = type === 'Embed' ? f.above || '' : f.body || '';
  const counter = useMemo(
    () => (splitting ? splitCounter(mainText, 2000, splitOpts) : null),
    [splitting, mainText, splitOpts]
  );

  const canReply = senderKind === 'bot' && !editing;
  const canThread = !editing;
  const buildForm = useMemo(() => {
    if (canReply && replyOpen) return { ...f, threadId: '', threadName: '', parentLink: '' };
    if (canThread && threadModeOpen) return { ...f, replyTo: '', threadId: '' };
    return { ...f, replyTo: '', parentLink: '' };
  }, [canReply, canThread, replyOpen, threadModeOpen, f]);

  // Debounce auto-splitting & validation while typing in Editor; flush immediately on Preview/JSON
  const deferredBuildForm = useDebouncedValue(buildForm, 250, mode !== 'Normal');

  const mentionArg = mentions ? cfg.mentionTypes || DEFAULT_MENTION_TYPES : false;
  const parts = useMemo(
    () => buildMessages(type, deferredBuildForm, mentionArg, effectiveFiles, splitOpts, emojis),
    [type, deferredBuildForm, mentionArg, effectiveFiles, splitOpts, emojis]
  );
  const message = useMemo(
    () =>
      parts[0]?.message ||
      buildMessage(type, deferredBuildForm, mentionArg, effectiveFiles, emojis),
    [parts, type, deferredBuildForm, mentionArg, effectiveFiles, emojis]
  );

  // Built only when the JSON tab is opened, not on every keystroke
  const buildPayloadObject = () => {
    const whole = buildMessage(type, buildForm, mentionArg, effectiveFiles, emojis);
    if (canReply && replyOpen) {
      const ref = parseMessageRef(f.replyTo);
      return {
        ...whole,
        message_reference: {
          message_id: ref?.messageId || '',
          ...(ref?.channelId ? { channel_id: ref.channelId } : {}),
          ...(ref?.guildId ? { guild_id: ref.guildId } : {}),
          fail_if_not_exists: false,
        },
      };
    }
    if (canReply && threadModeOpen) {
      return {
        ...whole,
        parent_message_link: (f.parentLink || '').trim(),
        thread_name: (f.threadName || '').trim(),
      };
    }
    if (senderKind === 'webhook' && (activeHook || editing?.hook)) {
      return {
        ...whole,
        ...(f.username ? { username: f.username } : {}),
        ...(f.avatar ? { avatar_url: f.avatar } : {}),
        ...(f.threadName ? { thread_name: f.threadName } : {}),
      };
    }
    return whole;
  };

  const handleModeChange = (tab) => {
    if (tab === mode) return;
    TextInput.State.currentlyFocusedInput()?.blur();
    Keyboard.dismiss();
    const dir = (TAB_ORDER[tab] ?? 0) >= (TAB_ORDER[mode] ?? 0) ? 1 : -1;
    if (tab === 'JSON') {
      jsonEditor.enterJsonMode(buildPayloadObject(), dir);
    } else {
      setSlideDir(dir);
      setMode(tab);
    }
  };

  const handleSelectSender = (compositeId) => {
    if (!compositeId || editing) return;
    const [kind, rawId] = compositeId.split(':');
    if (kind === 'bot') {
      const found = bots.find((b) => b.id === rawId);
      if (!found) return;
      easeLayout();
      setSenderKind('bot');
      setBotId(found.id);
      setHookId('');
      setHookOverridesOpen(false);
      const target = defaultTargetFor(found);
      setGuildId(target.guildId);
      setChannel(target.channel);
      setF((old) => ({ ...old, threadId: '', threadName: '' }));
      return;
    }
    if (kind === 'webhook') {
      const found = hooks.find((h) => h.id === rawId);
      if (!found) return;
      easeLayout();
      if (replyOpen) {
        setReplyOpen(false);
        showToast('Reply cleared', 'Replying to a message is only available for bots.', 'info');
      }
      setParentSentId('');
      setParentSavedId('');
      setSenderKind('webhook');
      setHookId(found.id);
      setF((old) => ({ ...old, threadId: '', replyTo: '', parentLink: '' }));
      if (found.channelId) {
        setChannel(found.channelId);
        const hit = list.find((x) => x.id === found.channelId);
        setGuildId(hit?.guildId || '');
      } else {
        setChannel('');
        setGuildId('');
      }
    }
  };

  const selectComposeType = (nextType) => {
    if (nextType === type) return;
    if (editing) {
      const wasV2 = editing.parsedType === 'Components';
      if (wasV2 && nextType !== 'Components') return;
      if (!wasV2 && nextType === 'Components') return;
    }

    const commitSwitch = () => {
      easeLayout();
      if (nextType === 'Plain') {
        setType('Plain');
        setF((old) => ({
          ...old,
          body: type === 'Embed' ? old.above || old.body || '' : old.body || '',
          above: type === 'Embed' ? '' : old.above || '',
          embeds: [],
          blocks: [],
        }));
      } else if (nextType === 'Embed') {
        setType('Embed');
        setF((old) => ({
          ...old,
          above: type === 'Plain' ? old.body || old.above || '' : old.above || '',
          body: type === 'Plain' ? '' : old.body || '',
          blocks: [],
          embeds: old.embeds && old.embeds.length ? old.embeds : [{ id: `${Date.now()}` }],
        }));
      } else if (nextType === 'Components') {
        setType('Components');
        setF((old) => ({
          ...old,
          embeds: [],
          blocks:
            old.blocks && old.blocks.length
              ? old.blocks
              : [{ id: `${Date.now()}`, kind: 'Text', text: '' }],
        }));
      }
    };

    if (type === 'Embed' && hasEmbedContent(f)) {
      showAlert(
        'Reset embed fields?',
        `Switching to ${nextType} will clear your current embed fields.`,
        [
          { text: 'Cancel', style: 'cancel' },
          { text: 'Reset & Switch', style: 'destructive', onPress: commitSwitch },
        ]
      );
      return;
    }

    if (type === 'Components' && hasBlockContent(f)) {
      showAlert(
        'Reset component blocks?',
        `Switching to ${nextType} will clear your current Components V2 blocks.`,
        [
          { text: 'Cancel', style: 'cancel' },
          { text: 'Reset & Switch', style: 'destructive', onPress: commitSwitch },
        ]
      );
      return;
    }

    commitSwitch();
  };

  const removeAttachment = (id) => {
    easeLayout();
    setEditing((old) => ({
      ...old,
      attachments: old.attachments.filter((x) => x.id !== id),
      attachmentsChanged: true,
    }));
  };

  const openSaveModal = (onLeave) => {
    if (!canSave) return;
    onLeaveAfterSaveRef.current = onLeave || null;
    setLeaveAfterSave(!!onLeave);
    setSaveNameDraft(savedTitle);
    setSaveModalOpen(true);
  };

  const confirmSaveMessage = async () => {
    const title = saveNameDraft.trim() || savedTitle || 'Saved Message';
    const snippet = (
      type === 'Embed'
        ? f.above || f.embeds?.[0]?.title || f.embeds?.[0]?.body
        : type === 'Components'
        ? f.blocks?.[0]?.text || 'Components V2 layout'
        : f.body || ''
    ).slice(0, 90);
    const fields = {
      title,
      type,
      snippet,
      senderKind,
      botId: activeBot?.id || '',
      hookId: activeHook?.id || '',
      guildId,
      channel,
      mentions,
      splitEnabled,
      f,
      updatedAt: Date.now(),
    };
    try {
      const raw = await Cache.getItem(SAVED_MESSAGES_KEY);
      const existing = raw ? JSON.parse(raw) : [];
      const original = existing.find((x) => x.id === savedId);
      const id = original?.title === title ? original.id : `${Date.now()}`;
      const others = existing.filter((x) => x.id !== id);
      const next = [{ id, ...fields }, ...others].slice(0, MAX_SAVED);

      const write = async () => {
        try {
          await Cache.setItem(SAVED_MESSAGES_KEY, JSON.stringify(next));
          onRefreshLists?.();
          clearDraft();
          setSavedId(id);
          setSavedTitle(title);
          setBaselineSnapshot(makeContentSnapshot(type, f, files, editing, mentions));
          loadedFromExistingRef.current = true;
          const shouldLeave = leaveAfterSave;
          const leaveCb = onLeaveAfterSaveRef.current;
          onLeaveAfterSaveRef.current = null;
          setLeaveAfterSave(false);
          setSaveModalOpen(false);
          setSaveNameDraft('');
          if (shouldLeave && leaveCb) {
            leaveCb();
          } else {
            showToast('Saved', `"${title}" saved to Saved Messages.`, 'success');
          }
        } catch (e) {
          showToast('Could not save message', e.message, 'error');
        }
      };

      if (others.length < MAX_SAVED) return write();
      setSaveModalOpen(false);
      showAlert(
        'Saved Messages is full',
        `Saving removes the oldest one, "${others[others.length - 1].title}".`,
        [
          { text: 'Cancel', style: 'cancel' },
          { text: 'Save anyway', style: 'destructive', onPress: write },
        ]
      );
    } catch (e) {
      showToast('Could not save message', e.message, 'error');
    }
  };

  const liveSnapshotRef = useRef(() => '');
  liveSnapshotRef.current = () => makeContentSnapshot(type, f, files, editing, mentions);

  const sendProgress = useSendProgress({
    onHistoryChange: onRefreshLists,
    onSuccess: ({ editing: wasEditing }) => {
      onRefreshLists?.();
      if (wasEditing) {
        resetSession(null);
      } else {
        clearDraft();
        setBaselineSnapshot(liveSnapshotRef.current());
      }
    },
  });

  const replyInput = (f.replyTo || '').trim();
  const replyParsed = canReply && replyOpen && replyInput ? parseMessageRef(replyInput) : null;
  const replyLinkValid = Boolean(
    replyParsed?.isLink && replyParsed.channelId && replyParsed.messageId
  );

  // The reply link is checked when Confirm is tapped
  const activeBotTokenForReply = activeBot?.token || cfg?.token || '';
  const replyRaw = canReply && replyOpen ? String(replyInput || '').trim() : '';
  const replyCheck = useLinkCheck(
    replyRaw ? `${replyRaw} ${activeBot?.id}` : '',
    async () => {
      const ref = parseLink(replyRaw);
      requireToken(activeBotTokenForReply);
      await readDiscord(
        activeBotTokenForReply,
        `/channels/${ref.channelId}/messages/${ref.messageId}`
      );
      return ref;
    },
    { guildId: replyParsed?.guildId, bots, botId: activeBot?.id }
  );
  const replyAccessStatus = replyCheck.status;
  const replyAccessError = replyCheck.error;
  // Move the destination only for the link that is still in the field
  useEffect(() => {
    if (replyAccessStatus !== 'ok') return;
    if (replyCheck.data.guildId) setGuildId(replyCheck.data.guildId);
    setChannel(replyCheck.data.channelId);
  }, [replyAccessStatus]);

  const selectedParentSent = useMemo(
    () =>
      canReply && threadModeOpen && parentSentId
        ? sentHistory.find((x) => x.id === parentSentId) || null
        : null,
    [canReply, threadModeOpen, parentSentId, sentHistory]
  );

  const selectedParentSaved = useMemo(
    () =>
      canReply && threadModeOpen && parentSavedId
        ? savedItems.find((x) => x.id === parentSavedId) || null
        : null,
    [canReply, threadModeOpen, parentSavedId, savedItems]
  );

  const parentParts = useMemo(() => {
    if (!selectedParentSaved) return [];
    const savedForm = {
      ...defaultFormFromCfg(cfg),
      ...(selectedParentSaved.f || {}),
      replyTo: '',
      parentLink: '',
    };
    const savedMentionArg = selectedParentSaved.mentions
      ? cfg?.mentionTypes || DEFAULT_MENTION_TYPES
      : false;
    const itemSplitOpts = {
      ...DEFAULT_SPLIT,
      ...(cfg?.split || {}),
      maxParts: MAX_SPLIT_PARTS,
      enabled: autoSplitSetting && selectedParentSaved.splitEnabled !== false,
    };
    return buildMessages(
      selectedParentSaved.type || 'Plain',
      savedForm,
      savedMentionArg,
      [],
      itemSplitOpts,
      emojis
    );
  }, [selectedParentSaved, cfg, autoSplitSetting, emojis]);

  const parentInput = (f.parentLink || '').trim();
  const parentParsed =
    canReply && threadModeOpen && !selectedParentSent && !selectedParentSaved && parentInput
      ? parseMessageRef(parentInput)
      : null;
  const parentLinkValid = Boolean(
    parentParsed?.isLink && parentParsed.channelId && parentParsed.messageId
  );
  const parentRaw =
    canReply && threadModeOpen && !selectedParentSent && !selectedParentSaved ? parentInput : '';
  const parentToken =
    (selectedParentSent?.botId &&
      bots.find((b) => b.id === selectedParentSent.botId)?.token) ||
    activeBotTokenForReply;
  const parentCheckKey = selectedParentSent
    ? `thread:sent:${selectedParentSent.id} ${activeBot?.id}`
    : parentRaw
    ? `thread:${parentRaw} ${activeBot?.id}`
    : '';
  const parentCheck = useLinkCheck(
    parentCheckKey,
    async () => {
      const ref = selectedParentSent
        ? {
            guildId: selectedParentSent.guildId || '',
            channelId: selectedParentSent.channel,
            messageId: selectedParentSent.id,
          }
        : parseLink(parentRaw);
      requireToken(parentToken);
      const [msg, ch] = await Promise.all([
        readDiscord(parentToken, `/channels/${ref.channelId}/messages/${ref.messageId}`),
        readDiscord(parentToken, `/channels/${ref.channelId}`),
      ]);
      if ([10, 11, 12].includes(ch?.type)) {
        throw linkRule('You can’t start a thread inside another thread.');
      }
      if (msg?.thread || msg?.flags & 32) {
        throw linkRule('This message already has a thread.');
      }
      return { ...ref, channelName: ch?.name || '' };
    },
    {
      guildId: selectedParentSent?.guildId || parentParsed?.guildId,
      bots,
      botId: activeBot?.id,
    }
  );
  const parentAccessStatus = parentCheck.status;
  const parentAccessError = parentCheck.error;

  useEffect(() => {
    if (selectedParentSent) {
      parentCheck.confirm();
    }
  }, [parentCheckKey.startsWith('thread:sent:') ? parentCheckKey : '']);

  useEffect(() => {
    if (parentAccessStatus !== 'ok' || !parentCheck.data) return;
    if (parentCheck.data.guildId) setGuildId(parentCheck.data.guildId);
    setChannel(parentCheck.data.channelId);
  }, [parentAccessStatus]);

  const hasDestination = editing
    ? true
    : senderKind === 'webhook'
    ? !!activeHook
    : canReply && replyOpen
    ? !!activeBot
    : canReply && threadModeOpen
    ? selectedParentSaved
      ? !!(activeBot && (channel || '').trim())
      : !!activeBot
    : !!(activeBot && (channel || '').trim());
  const keptAttachments = editing?.attachments || [];
  const replyErr =
    canReply && replyOpen
      ? !replyInput
        ? 'Paste a Discord message link to reply to.'
        : replyAccessStatus === 'ok'
        ? ''
        : replyAccessStatus === 'checking'
        ? 'Checking link…'
        : replyAccessError || 'Tap ✓ to confirm.'
      : '';
  const partsErr = useMemo(
    () => checkParts(parts, effectiveMaxParts, { isEdit: !!editing }),
    [parts, effectiveMaxParts, editing]
  );
  const tooBig = oversizedFiles([{ files: effectiveFiles }], uploadTier);
  const fileErr = tooBig.length
    ? `${tooBig[0].name} is over the ${fileLimitBytes(uploadTier) / 1048576} MB limit${
        typeof uploadTier === 'number' ? ' for this server. Sync again if it was boosted recently.' : '.'
      }`
    : '';
  const threadTargetType = list.find((x) => x.id === channel)?.type;
  const emptyDraft = partsErr === 'Write a message or attach a file.';
  const hasSource = !!(selectedParentSent || selectedParentSaved || parentInput);
  const threadOnly = canThread && threadModeOpen;
  let threadModeErr = '';
  if (threadOnly) {
    if (senderKind === 'webhook' && threadTargetType !== undefined && threadTargetType !== 15) {
      threadModeErr = 'Forums only.';
    } else if (threadTargetType === 15 && hasSource) {
      threadModeErr = 'Remove the source link.';
    } else if (threadTargetType === 15 && emptyDraft) {
      threadModeErr = 'Add a message.';
    } else if (selectedParentSaved) {
      threadModeErr = checkParts(parentParts);
    } else if (hasSource && parentAccessStatus !== 'ok') {
      threadModeErr =
        parentAccessStatus === 'checking' ? 'Checking…' : parentAccessError || 'Tap ✓ to confirm.';
    }
    if (!threadModeErr && !(f.threadName || '').trim()) threadModeErr = 'Enter a thread name.';
  }
  const forumErr =
    canThread && !threadModeOpen && threadTargetType === 15 && !f.threadId
      ? 'Enable thread mode.'
      : '';
  const validationErr =
    fileErr ||
    forumErr ||
    replyErr ||
    threadModeErr ||
    (keptAttachments.length + effectiveFiles.length > 10
      ? `This message already has ${keptAttachments.length} attachments. Discord allows 10 in total.`
      : keptAttachments.length && partsErr === 'Write a message or attach a file.'
      ? ''
      : threadOnly && emptyDraft
      ? ''
      : partsErr);
  const missingDestinationText =
    senderKind === 'webhook'
      ? 'Select a webhook sender to continue.'
      : 'Select a sender and destination channel.';
  const formErrors = useMemo(
    () =>
      collectFormErrors({
        hasDestination,
        missingDestinationText,
        mode,
        jsonValid: jsonEditor.jsonValid,
        jsonDirty: jsonEditor.jsonDirty,
        validationErr,
      }),
    [
      hasDestination,
      missingDestinationText,
      mode,
      jsonEditor.jsonValid,
      jsonEditor.jsonDirty,
      validationErr,
    ]
  );
  const firstError = formErrors[0] || '';
  const canSend = !sendProgress.busy && hasDestination && !firstError;

  const getFreshParts = () =>
    buildForm === deferredBuildForm
      ? parts
      : buildMessages(type, buildForm, mentionArg, effectiveFiles, splitOpts, emojis);

  const performSend = () => {
    if (!canSend) return;
    const liveParts = getFreshParts();
    const livePartsErr = checkParts(liveParts, effectiveMaxParts, { isEdit: !!editing });
    const liveEmptyDraft = livePartsErr === 'Write a message or attach a file.';
    if (
      livePartsErr &&
      !(keptAttachments.length && liveEmptyDraft) &&
      !(threadOnly && liveEmptyDraft)
    ) {
      showToast('Check message', livePartsErr, 'error');
      return;
    }

    const activeToken =
      (editing && !editing.hook
        ? (editing.botId && bots.find((b) => b.id === editing.botId)?.token) ||
          activeBot?.token ||
          cfg.token
        : activeBot?.token) || '';

    if (senderKind !== 'webhook' && !editing?.hook && !activeToken.trim()) {
      showToast('Bot token required', 'Add a bot token in Credentials first.', 'error');
      return;
    }

    const effectiveChannel =
      canReply && replyOpen && replyLinkValid ? replyParsed.channelId : channel;
    const effectiveGuildId =
      canReply && replyOpen && replyLinkValid
        ? replyParsed.guildId || activeGuildId
        : activeGuildId;
    const effectiveForm =
      canReply && replyOpen ? { ...f, threadId: '', threadName: '' } : f;

    if (canReply && threadModeOpen && (selectedParentSaved || selectedParentSent || parentLinkValid)) {
      const parentKind = selectedParentSaved
        ? 'saved'
        : selectedParentSent
        ? 'sent'
        : 'link';
      const parentChannelId =
        parentKind === 'sent'
          ? selectedParentSent.channel
          : parentKind === 'link'
          ? parentParsed.channelId
          : channel;
      const parentMessageId =
        parentKind === 'sent'
          ? selectedParentSent.id
          : parentKind === 'link'
          ? parentParsed.messageId
          : '';
      const parentGuildId =
        parentKind === 'sent'
          ? selectedParentSent.guildId || activeGuildId || ''
          : parentKind === 'link'
          ? parentParsed.guildId || activeGuildId || ''
          : activeGuildId || '';
      const parentChannelName =
        parentKind === 'sent'
          ? selectedParentSent.channelName || ''
          : parentCheck.data?.channelName
          ? `#${parentCheck.data.channelName}`
          : '';
      const resolvedToken =
        parentKind === 'sent' && selectedParentSent?.botId
          ? bots.find((b) => b.id === selectedParentSent.botId)?.token || activeToken
          : activeToken;

      sendProgress.start({
        attachThreadJob: {
          parentKind,
          parentMessageId,
          parentChannelId,
          parentParts: parentKind === 'saved' ? parentParts : [],
          parentMentions: parentKind === 'saved' ? !!selectedParentSaved?.mentions : false,
          guildId: parentGuildId,
          channelName: parentChannelName,
          threadName: (f.threadName || '').trim(),
          threadParts: (liveEmptyDraft ? [] : liveParts).map((p) => ({
            ...p,
            _mentions: !!mentions,
          })),
          botId: activeBot?.id || selectedParentSent?.botId || '',
          senderName: activeBot?.name || selectedParentSent?.senderName || 'Bot',
        },
        activeToken: resolvedToken,
        senderKind: 'bot',
        activeBot,
        channel: parentChannelId,
        activeGuildId: parentGuildId,
        list,
        f: {},
        mentions,
        splitOpts,
      });
      return;
    }

    sendProgress.start({
      editing,
      parts: threadOnly && liveEmptyDraft ? [] : liveParts,
      keptAttachments,
      activeToken,
      senderKind,
      activeBot,
      activeHook,
      channel: effectiveChannel,
      activeGuildId: effectiveGuildId,
      list,
      f: effectiveForm,
      mentions,
      splitOpts,
    });
  };

  const handleSendPress = () => {
    const liveParts = getFreshParts();
    const isThreadMode = threadOnly;
    const action = editing ? 'Update' : isThreadMode ? 'Create' : 'Send';
    showAlert(
      isThreadMode ? 'Create thread?' : `${action} message?`,
      editing
        ? editPartLimit > 1
          ? `This updates the ${editPartLimit}-part message streak on Discord.`
          : 'This replaces the message on Discord.'
        : isThreadMode
        ? `"${(f.threadName || '').trim()}"`
        : liveParts.length > 1
        ? `This posts ${liveParts.length} messages to Discord.`
        : 'This posts the message to Discord.',
      [
        { text: 'Cancel', style: 'cancel' },
        { text: action, onPress: performSend },
      ]
    );
  };

  const editLinkParsed = useMemo(() => parseMessageRef(editLinkDraft), [editLinkDraft]);
  const editLinkValid = Boolean(
    editLinkParsed?.isLink && editLinkParsed.channelId && editLinkParsed.messageId
  );

  useEffect(() => {
    if (!editLinkModalOpen) setEditLinkError('');
  }, [editLinkModalOpen]);

  const handleEditByLinkSubmit = async () => {
    if (loadingEditLink) return;
    if (!editLinkValid) {
      setEditLinkError(BAD_LINK);
      return;
    }
    const { guildId: linkGuildId, channelId: linkChannelId, messageId: linkMessageId } =
      editLinkParsed;
    const defSender = getDefaultSender(cfg);
    const matchedBot =
      (linkGuildId &&
        bots.find((b) => Array.isArray(b.servers) && b.servers.some((s) => s.id === linkGuildId))) ||
      (defSender?.kind === 'bot' && bots.find((b) => b.id === defSender.id)) ||
      bots[0] ||
      null;
    const botToken = matchedBot?.token || (cfg?.token || '').trim();
    if (!botToken) {
      setEditLinkError(NO_TOKEN);
      return;
    }
    setEditLinkError('');
    setLoadingEditLink(true);
    try {
      const [msg, me] = await Promise.all([
        readDiscord(botToken, `/channels/${linkChannelId}/messages/${linkMessageId}`),
        readDiscord(botToken, '/users/@me'),
      ]);
      if (msg?.author?.id !== me?.id) {
        setEditLinkError('You can only edit messages sent by your bot.');
        return;
      }
      const parsed = fromMessage(msg);
      const cachedCh = list.find((x) => x.id === linkChannelId);
      setEditLinkModalOpen(false);
      setEditLinkDraft('');
      resetSession({
        kind: 'editSent',
        parsed,
        meta: {
          id: linkMessageId,
          channel: linkChannelId,
          attachments: (msg?.attachments || []).map((a) => ({
            id: a.id,
            filename: a.filename,
          })),
          channelName: cachedCh?.label || cachedCh?.name || '',
          guildId: linkGuildId || cachedCh?.guildId || '',
          senderKind: 'bot',
          botId: matchedBot?.id || '',
          senderName: matchedBot?.name || 'Bot',
          hook: false,
          hookId: '',
          hookUrl: '',
          threadId: '',
          username: '',
          avatar: '',
          mentions: true,
          silent: !!(msg?.flags & 4096),
          noPreview: !!(msg?.flags & 4),
        },
      });
    } catch (e) {
      setEditLinkError(
        linkError(e, { guildId: linkGuildId, bots, botId: matchedBot?.id })
      );
    } finally {
      setLoadingEditLink(false);
    }
  };

  const textChannels = useMemo(() => list.filter((x) => !x.isThread), [list]);
  const [live, setLive] = useState({ key: '', threads: [], failed: false, loading: false });
  const threadParent = channel || activeHook?.channelId || '';
  const threadToken = senderKind === 'bot' ? activeBot?.token || '' : '';
  const destinationOpen = pickerModal === 'to';
  useEffect(() => {
    if (!threadToken || !threadParent || !activeGuildId) return;
    let cancelled = false;
    setLive((old) => ({
      key: threadParent,
      threads: old.key === threadParent ? old.threads : [],
      failed: false,
      loading: true,
    }));
    fetchChannelThreads(threadToken, activeGuildId, threadParent).then((res) => {
      if (!cancelled) setLive({ key: threadParent, ...res, loading: false });
    });
    return () => {
      cancelled = true;
    };
  }, [threadToken, threadParent, activeGuildId, destinationOpen]);
  const threadChannels = useMemo(() => {
    const merged = new Map(list.filter((x) => x.isThread).map((x) => [x.id, x]));
    live.threads.forEach((t) => merged.set(t.id, t));
    return Array.from(merged.values());
  }, [list, live.threads]);

  const filteredChannels = useMemo(
    () =>
      guildId
        ? textChannels.filter((x) => x.guildId === guildId)
        : textChannels,
    [textChannels, guildId]
  );

  const filteredThreads = useMemo(() => {
    const targetCh = channel || activeHook?.channelId || '';
    return threadChannels.filter((t) => {
      if (targetCh && t.parentId) return t.parentId === targetCh;
      if (activeGuildId && t.guildId) return t.guildId === activeGuildId;
      return true;
    });
  }, [threadChannels, channel, activeHook, activeGuildId]);

  const selectedServerLabel = useMemo(() => {
    if (activeGuildId) {
      const srv = servers.find((sItem) => sItem.id === activeGuildId);
      if (srv) return srv.name;
    }
    return servers.length
      ? 'Select server...'
      : 'No servers added (add in Credentials)';
  }, [activeGuildId, servers]);

  const selectedChannelLabel = useMemo(() => {
    const targetCh = channel || activeHook?.channelId || '';
    if (targetCh) {
      const hit = list.find((x) => x.id === targetCh);
      if (hit) return hit.label || hit.name;
      if (editing?.channelName) return editing.channelName;
      return `Channel (${targetCh})`;
    }
    if (senderKind === 'webhook' && activeHook) {
      return 'Channel auto-detected on send';
    }
    if (!servers.length) {
      return 'Add a server in Credentials first';
    }
    return filteredChannels.length
      ? 'Select channel...'
      : 'Sync server in Credentials';
  }, [channel, activeHook, list, editing, senderKind, filteredChannels.length, servers.length]);

  const selectedThreadLabel = useMemo(() => {
    if (f.threadId) {
      const th = threadChannels.find((t) => t.id === f.threadId);
      return th ? th.label : `Thread (${f.threadId})`;
    }
    if ((f.threadName || '').trim()) {
      return `New: ${f.threadName.trim()}`;
    }
    return 'No thread';
  }, [f.threadId, f.threadName, threadChannels]);

  const collapsedToLabel = useMemo(() => {
    if (f.threadId) {
      const th = threadChannels.find((t) => t.id === f.threadId);
      return th ? th.label || th.name : `Thread (${f.threadId})`;
    }
    if ((f.threadName || '').trim()) {
      return f.threadName.trim();
    }
    const targetCh = channel || activeHook?.channelId || '';
    if (targetCh) {
      const hit = list.find((x) => x.id === targetCh);
      if (hit) return hit.label || hit.name;
      if (editing?.channelName) return editing.channelName;
      return `Channel (${targetCh})`;
    }
    return selectedChannelLabel;
  }, [
    f.threadId,
    f.threadName,
    threadChannels,
    channel,
    activeHook,
    list,
    editing,
    selectedChannelLabel,
  ]);

  const fromPickerItems = useMemo(() => {
    const def = getDefaultSender(cfg);
    const botItems = bots.map((b) => ({
      id: `bot:${b.id}`,
      icon: 'cpu',
      avatarUrl: b.avatarUrl || '',
      name: b.name || b.discordName || 'Bot',
      kindBadge: 'Bot',
      badge: def?.kind === 'bot' && def.id === b.id ? 'Default' : '',
      subtitle: b.discordName ? `@${b.discordName}` : 'Discord bot',
    }));
    const hookItems = hooks.map((h) => ({
      id: `webhook:${h.id}`,
      icon: 'link',
      avatarUrl: h.avatarUrl || '',
      name: h.name || h.discordName || 'Webhook',
      kindBadge: 'Webhook',
      badge: def?.kind === 'webhook' && def.id === h.id ? 'Default' : '',
      subtitle: h.channelId
        ? channelDisplay(list, h.channelId)
        : 'Webhook destination',
    }));
    return [...botItems, ...hookItems];
  }, [cfg, bots, hooks, list]);

  const activeFromCompositeId =
    senderKind === 'webhook' && activeHook
      ? `webhook:${activeHook.id}`
      : activeBot
      ? `bot:${activeBot.id}`
      : '';

  const value = {
    cfg,
    bots,
    hooks,
    type,
    mode,
    slideDir,
    senderKind,
    activeBot,
    activeHook,
    guildId,
    setGuildId,
    channel,
    setChannel,
    servers,
    list,
    filteredChannels,
    filteredThreads,
    roles,
    members,
    emojis,
    uploadTier,
    f,
    setF,
    files,
    effectiveFiles,
    mentions,
    setMentions,
    splitEnabled,
    setSplitEnabled,
    busy: sendProgress.busy,
    activeGuildId,
    editing,
    savedTitle,
    hookOverridesOpen,
    setHookOverridesOpen,
    replyOpen,
    setReplyOpen,
    replyAccessStatus,
    replyAccessError,
    replyLinkValid,
    confirmReply: replyCheck.confirm,
    threadModeOpen,
    setThreadModeOpen,
    parentSentId,
    setParentSentId,
    parentSavedId,
    setParentSavedId,
    selectedParentSent,
    selectedParentSaved,
    parentParts,
    parentAccessStatus,
    parentAccessError,
    parentParsed,
    parentChannelName: parentCheck.data?.channelName ? `#${parentCheck.data.channelName}` : '',
    confirmParent: parentCheck.confirm,
    setEditLinkModalOpen,
    setEditLinkDraft,
    canReply,
    canThread,
    replyParsed,
    attachmentsOpen: attachments.attachmentsOpen,
    setAttachmentsOpen: attachments.setAttachmentsOpen,
    setPickerModal,
    suggestionsEnabled,
    suggestionTypes,
    toolbarEnabled,
    toolbarButtons,
    deliveryOptionsEnabled,
    deliveryOptions,
    isDirty,
    canSave,
    resetSession,
    restoreDraft,
    clearDraft,
    splitting,
    splitOpts,
    maxLimit,
    mainText,
    counter,
    parts,
    message,
    handleModeChange,
    jsonEditor,
    selectComposeType,
    pickPhotos: attachments.pickPhotos,
    pickFiles: attachments.pickFiles,
    pasteFromClipboard: attachments.pasteFromClipboard,
    toggleFileSpoiler: attachments.toggleFileSpoiler,
    removeFile: attachments.removeFile,
    removeAttachment,
    openSaveModal,
    hasDestination,
    validationErr,
    formErrors,
    firstError,
    jsonValid: jsonEditor.jsonValid,
    jsonDirty: jsonEditor.jsonDirty,
    canSend,
    handleSendPress,
    selectedServerLabel,
    selectedChannelLabel,
    selectedThreadLabel,
    collapsedToLabel,
  };

  return (
    <ComposeContext.Provider value={value}>
      {children}

      <SearchablePickerModal
        visible={pickerModal === 'from'}
        title="Sender"
        items={fromPickerItems}
        selectedId={activeFromCompositeId}
        emptyText="No bots or webhooks configured. Add one in Credentials."
        onSelect={handleSelectSender}
        onClose={() => setPickerModal(null)}
      />

      <ParentMessagePickerModal
        visible={pickerModal === 'parentSelect'}
        sentItems={sentHistory}
        savedItems={savedItems}
        selectedSentId={parentSentId}
        selectedSavedId={parentSavedId}
        onSelectSent={(id) => {
          const hit = sentHistory.find((x) => x.id === id) || null;
          if (!hit) return;
          easeLayout();
          setParentSentId(hit.id);
          setParentSavedId('');
          setF((old) => ({ ...old, parentLink: '' }));
          if (hit.botId && bots.some((b) => b.id === hit.botId)) {
            setBotId(hit.botId);
          }
          if (hit.guildId) setGuildId(hit.guildId);
          if (hit.channel) setChannel(hit.channel);
        }}
        onSelectSaved={(id) => {
          if (!id) return;
          easeLayout();
          setParentSavedId(id);
          setParentSentId('');
          setF((old) => ({ ...old, parentLink: '' }));
        }}
        onClose={() => setPickerModal(null)}
      />

      <DestinationThreePanelModal
        visible={pickerModal === 'to'}
        servers={servers}
        selectedServerId={activeGuildId}
        selectedServerName={activeGuildId ? selectedServerLabel : ''}
        serverEmptyText="No servers linked. Add one in Credentials."
        channels={filteredChannels.map((ch) => ({
          ...ch,
          name: ch.label || ch.name,
          subtitle: '',
        }))}
        selectedChannelId={channel}
        selectedChannelName={channel ? selectedChannelLabel : ''}
        channelEmptyText="No channels synced. Sync this server in Credentials."
        threads={filteredThreads.map((th) => ({
          ...th,
          name: th.label || th.name,
          subtitle: '',
        }))}
        selectedThreadName={
          f.threadId || (f.threadName || '').trim() ? selectedThreadLabel : ''
        }
        selectedThreadId={f.threadId}
        threadName={f.threadName || ''}
        threadEmptyText={live.loading ? 'Loading…' : live.failed ? "Couldn't load threads." : 'No threads.'}
        hideThread={threadModeOpen}
        onSelectServer={(id) => {
          if (id !== guildId) {
            setGuildId(id);
            setChannel(senderKind === 'bot' ? defaultTargetFor(activeBot, id).channel : '');
            setF((old) => ({ ...old, threadId: '', threadName: '' }));
          }
        }}
        onSelectChannel={(id) => {
          const hit = textChannels.find((x) => x.id === id);
          if (hit?.guildId) setGuildId(hit.guildId);
          setChannel(id);
          setF((old) => ({ ...old, threadId: '', threadName: '' }));
        }}
        onSelectThread={(id) => setF((old) => ({ ...old, threadId: id, threadName: '' }))}
        onClose={() => setPickerModal(null)}
      />

      <CenterModal
        visible={saveModalOpen}
        onClose={() => {
          setLeaveAfterSave(false);
          setSaveModalOpen(false);
        }}
        padding={20}
      >
        <View style={styles.card}>
          <Text style={[styles.title, { marginBottom: 10 }]}>Save Message</Text>
          {files.length > 0 ? (
            <Text style={[styles.muted, { marginBottom: 10 }]}>Attachments aren’t saved.</Text>
          ) : null}
          <Field
            label="Title"
            value={saveNameDraft}
            onChangeText={setSaveNameDraft}
            placeholder="e.g. Weekly Announcement"
          />
          <View style={{ flexDirection: 'row', gap: 10, marginTop: 6 }}>
            <View style={{ flex: 1 }}>
              <Button
                quiet
                title="Cancel"
                onPress={() => {
                  setLeaveAfterSave(false);
                  setSaveModalOpen(false);
                }}
              />
            </View>
            <View style={{ flex: 1 }}>
              <Button title="Save" onPress={confirmSaveMessage} />
            </View>
          </View>
        </View>
      </CenterModal>

      <CenterModal
        visible={editLinkModalOpen}
        onClose={() => {
          if (!loadingEditLink) setEditLinkModalOpen(false);
        }}
        padding={20}
      >
        <View style={styles.card}>
          <Text style={[styles.title, { marginBottom: 4 }]}>Edit message by link</Text>
          <Text style={[styles.muted, { marginBottom: 10 }]}>
            Paste a message link to edit.
          </Text>
          <Field
            label="Discord message link"
            value={editLinkDraft}
            onChangeText={(v) => {
              setEditLinkDraft(v);
              setEditLinkError('');
            }}
            editable={!loadingEditLink}
            autoCapitalize="none"
            autoCorrect={false}
            placeholder="https://discord.com/channels/..."
          />
          <LinkStatus status={loadingEditLink ? 'checking' : 'idle'} error={editLinkError} />
          <View style={{ flexDirection: 'row', gap: 10, marginTop: 4 }}>
            <View style={{ flex: 1 }}>
              <Button
                quiet
                title="Cancel"
                disabled={loadingEditLink}
                onPress={() => setEditLinkModalOpen(false)}
              />
            </View>
            <View style={{ flex: 1 }}>
              <Button
                title={loadingEditLink ? 'Checking…' : 'Edit'}
                disabled={!editLinkDraft.trim() || loadingEditLink}
                onPress={handleEditByLinkSubmit}
              />
            </View>
          </View>
        </View>
      </CenterModal>

      <SendProgressModal
        visible={sendProgress.visible}
        title={sendProgress.title}
        status={sendProgress.status}
        cancelling={sendProgress.cancelling}
        cleaning={sendProgress.cleaning}
        logs={sendProgress.logs}
        canRetry={sendProgress.canRetry}
        canCleanup={sendProgress.canCleanup}
        partial={sendProgress.partial}
        onCancel={sendProgress.handleCancel}
        onRetry={sendProgress.handleRetry}
        onCleanup={sendProgress.handleCleanup}
        onClose={sendProgress.handleClose}
      />
    </ComposeContext.Provider>
  );
}
