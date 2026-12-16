import {
  useState,
  useEffect,
  useRef,
  useMemo,
  useCallback,
  useContext,
  createContext,
} from 'react';
import Cache from '@react-native-async-storage/async-storage';
import * as Clipboard from 'expo-clipboard';
import {
  Text,
  View,
  Pressable,
  ScrollView,
  Keyboard,
} from 'react-native';
import { Feather } from '@expo/vector-icons';
import {
  Field,
  Button,
  IconButton,
  Pill,
  PressScale,
  SegmentedTabs,
  SlideView,
  CenterModal,
  ActionSheetMenu,
  FocusScrollView,
  AvatarBadge,
  ScreenHeader,
  useTheme,
  useKeyboardHeight,
  easeLayout,
  MOTION,
  RADIUS,
  FONT,
  SIZE,
  CharCountdown,
  BTN_MEDIUM,
  BTN_SMALL,
  showAlert,
  showToast,
} from './ui';
import {
  SuggestionsProvider,
  SuggestTextInput,
  SuggestionsPopup,
} from './suggestions';
import { Embeds, Blocks } from './editors';
import { makeIndex, toReadable, toRaw } from './mentions';
import Preview from './preview';
import {
  SearchablePickerModal,
  DestinationThreePanelModal,
  getBots,
  getWebhooks,
  getDefaultSender,
  channelDisplay,
} from './windows';
import { fromMessage } from './load';
import {
  discord,
  buildMessage,
  DEFAULT_MENTION_TYPES,
  buildMessages,
  checkParts,
  parseMessageRef,
  DEFAULT_SPLIT,
  DEFAULT_SUGGESTION_TYPES,
  DEFAULT_TOOLBAR_BUTTONS,
  DEFAULT_DELIVERY_OPTIONS,
  HARD_LIMITS,
  MAX_SPLIT_PARTS,
} from './api';
import { useAttachments, AttachmentsCard } from './attachments';
import { useJsonEditor, JsonEditorPane } from './jsonEditor';
import { useSendProgress, SendProgressModal } from './sendProgress';

const SAVED_MESSAGES_KEY = 'discord_desk_saved_messages_v1';
const SENT_HISTORY_KEY = 'discord_desk_sent_history_v1';
const DRAFT_KEY = 'discord_desk_draft_v1';

const botGuildCacheKey = (botId, guildId) => `guild_cache_${botId}_${guildId}`;

function defaultFormFromCfg(cfg) {
  return {
    body: '',
    above: '',
    embeds: [],
    blocks: [],
    threadId: '',
    threadName: '',
    replyTo: '',
    silent: !!cfg.defaultSilent,
    noPreview: !!cfg.defaultNoPreview,
    spoilerImages: false,
    username: cfg.defaultWebhookName || '',
    avatar: cfg.defaultWebhookAvatar || '',
  };
}

// The server a bot opens on, and that server's saved default channel
function defaultTargetFor(bot, serverId) {
  const list = Array.isArray(bot?.servers) ? bot.servers : [];
  const srv =
    list.find((x) => x.id === serverId) ||
    list.find((x) => x.id === bot?.defaultServerId) ||
    list[0];
  return { guildId: srv?.id || '', channel: srv?.defaultChannelId || '' };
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
  if ((f.username || '').trim() !== (cfg?.defaultWebhookName || '').trim()) return true;
  if ((f.avatar || '').trim() !== (cfg?.defaultWebhookAvatar || '').trim()) return true;
  if (type === 'Plain') return !!(f.body || '').trim();
  if (type === 'Embed') return !!(f.above || '').trim() || hasEmbedContent(f);
  if (type === 'Components') return hasBlockContent(f);
  return false;
}

function ComposeScrollArea({ children }) {
  return (
    <FocusScrollView
      style={{ flex: 1 }}
      contentContainerStyle={{ paddingHorizontal: 18, paddingBottom: 16 }}
    >
      {children}
    </FocusScrollView>
  );
}

const TAB_ORDER = { Normal: 0, JSON: 1, Preview: 2 };
const ComposeContext = createContext(null);

function useCompose() {
  const ctx = useContext(ComposeContext);
  if (!ctx) throw new Error('useCompose must be used inside ComposeProvider');
  return ctx;
}

export function ComposeProvider({ cfg, savedItems = [], sentHistory = [], onRefreshLists, children }) {
  const { colors, styles } = useTheme();
  const bots = useMemo(() => getBots(cfg), [cfg]);
  const hooks = useMemo(() => getWebhooks(cfg), [cfg]);

  const { keyboardVisible } = useKeyboardHeight();

  const [type, setType] = useState('Plain');
  const [mode, setMode] = useState('Normal');
  const [slideDir, setSlideDir] = useState(0);

  const [senderKind, setSenderKind] = useState('bot');
  const [botId, setBotId] = useState('');
  const [hookId, setHookId] = useState('');

  const [guildId, setGuildId] = useState('');
  const [channel, setChannel] = useState('');

  const [list, setList] = useState([]);
  const [roles, setRoles] = useState([]);
  const [members, setMembers] = useState([]);
  const [emojis, setEmojis] = useState([]);

  const [f, setF] = useState(() => defaultFormFromCfg(cfg));
  const [mentions, setMentions] = useState(false);
  const [splitEnabled, setSplitEnabled] = useState(true);

  const [editing, setEditing] = useState(null);
  const [savedTitle, setSavedTitle] = useState('');
  const [savedId, setSavedId] = useState('');

  const [hookOverridesOpen, setHookOverridesOpen] = useState(false);
  const [replyOpen, setReplyOpen] = useState(false);
  const [attachThreadOpen, setAttachThreadOpen] = useState(false);
  const [attachThreadName, setAttachThreadName] = useState('');
  const [attachParentLink, setAttachParentLink] = useState('');
  const [attachParentSentId, setAttachParentSentId] = useState('');
  const [attachParentSavedId, setAttachParentSavedId] = useState('');
  const [attachThreadSavedId, setAttachThreadSavedId] = useState('');
  const [savedPickerTarget, setSavedPickerTarget] = useState(null); // 'parent' | 'first' | null
  const [sentPickerTarget, setSentPickerTarget] = useState(null); // 'parent' | 'reply' | null
  const [localSavedItems, setLocalSavedItems] = useState(Array.isArray(savedItems) ? savedItems : []);
  const [localSentHistory, setLocalSentHistory] = useState(Array.isArray(sentHistory) ? sentHistory : []);
  const [editLinkModalOpen, setEditLinkModalOpen] = useState(false);
  const [editLinkDraft, setEditLinkDraft] = useState('');
  const [loadingEditLink, setLoadingEditLink] = useState(false);

  useEffect(() => {
    if (Array.isArray(savedItems)) {
      setLocalSavedItems(savedItems);
    }
  }, [savedItems]);

  useEffect(() => {
    if (Array.isArray(sentHistory)) {
      setLocalSentHistory(sentHistory);
    }
  }, [sentHistory]);

  const refreshSavedPickerList = useCallback(async () => {
    try {
      const raw = await Cache.getItem(SAVED_MESSAGES_KEY);
      const parsed = raw ? JSON.parse(raw) : [];
      if (Array.isArray(parsed)) setLocalSavedItems(parsed);
    } catch {}
  }, []);

  const refreshSentPickerList = useCallback(async () => {
    try {
      const raw = await Cache.getItem(SENT_HISTORY_KEY);
      const parsed = raw ? JSON.parse(raw) : [];
      if (Array.isArray(parsed)) setLocalSentHistory(parsed);
    } catch {}
  }, []);

  const [pickerModal, setPickerModal] = useState(null);
  const [saveModalOpen, setSaveModalOpen] = useState(false);
  const [saveNameDraft, setSaveNameDraft] = useState('');
  const [leaveAfterSave, setLeaveAfterSave] = useState(false);
  const onLeaveAfterSaveRef = useRef(null);
  const [newThreadModalOpen, setNewThreadModalOpen] = useState(false);
  const [threadNameDraft, setThreadNameDraft] = useState('');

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
    setType,
    setF,
    setMentions,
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

  // Local cache read only — no silent background network sync
  const loadAddedServersCache = useCallback(async (targetBot) => {
    if (!targetBot) {
      setList([]);
      setRoles([]);
      setMembers([]);
      setEmojis([]);
      return;
    }
    const addedServers = Array.isArray(targetBot.servers) ? targetBot.servers : [];
    if (!addedServers.length) {
      setList([]);
      setRoles([]);
      setMembers([]);
      setEmojis([]);
      return;
    }

    const allowedIds = new Set(addedServers.map((sItem) => sItem.id));
    const mergedList = [];
    const mergedRoles = [];
    const mergedMembers = [];
    const mergedEmojis = [];

    for (const srv of addedServers) {
      try {
        const raw = await Cache.getItem(botGuildCacheKey(targetBot.id, srv.id));
        const parsed = raw ? JSON.parse(raw) : null;
        if (parsed) {
          const gName = srv.name || `Server (${srv.id})`;
          (parsed.list || []).forEach((x) => {
            if (x.guildId && x.guildId !== srv.id) return;
            mergedList.push({
              ...x,
              guild: x.guild || gName,
              guildId: srv.id,
              name: `${x.label || x.name} in ${gName}`,
            });
          });
          (parsed.roles || []).forEach((r) => {
            if (r.guildId && r.guildId !== srv.id) return;
            mergedRoles.push({ ...r, guild: r.guild || gName, guildId: srv.id });
          });
          (parsed.members || []).forEach((m) => {
            if (m.guildId && m.guildId !== srv.id) return;
            mergedMembers.push({ ...m, guild: m.guild || gName, guildId: srv.id });
          });
          (parsed.emojis || []).forEach((e) => {
            if (e.guildId && e.guildId !== srv.id) return;
            mergedEmojis.push({ ...e, guild: e.guild || gName, guildId: srv.id });
          });
        }
      } catch {}
    }

    setList(mergedList.filter((x) => allowedIds.has(x.guildId)));
    setRoles(mergedRoles.filter((x) => allowedIds.has(x.guildId)));
    setMembers(mergedMembers.filter((x) => allowedIds.has(x.guildId)));
    setEmojis(mergedEmojis.filter((x) => allowedIds.has(x.guildId)));
  }, []);

  const cacheBotId = cacheBot?.id || '';
  const cacheBotServersKey = useMemo(
    () => JSON.stringify(cacheBot?.servers || []),
    [cacheBot?.servers]
  );

  useEffect(() => {
    const targetBot = cacheBotId
      ? { id: cacheBotId, servers: JSON.parse(cacheBotServersKey) }
      : null;
    loadAddedServersCache(targetBot);
  }, [cacheBotId, cacheBotServersKey, loadAddedServersCache]);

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

  const resetSession = useCallback(
    (initialLoad) => {
      loadedFromExistingRef.current =
        !!initialLoad && initialLoad.kind !== 'composeInThread';
      setSavedId(initialLoad?.kind === 'saved' ? initialLoad.item.id : '');
      setMode('Normal');
      setSlideDir(0);
      setPickerModal(null);
      setSaveModalOpen(false);
      setLeaveAfterSave(false);
      onLeaveAfterSaveRef.current = null;
      setNewThreadModalOpen(false);
      setHookOverridesOpen(false);
      setReplyOpen(false);
      setAttachThreadOpen(false);
      setAttachThreadName('');
      setAttachParentLink('');
      setAttachParentSentId('');
      setAttachParentSavedId('');
      setAttachThreadSavedId('');
      setSavedPickerTarget(null);
      setSentPickerTarget(null);
      setEditLinkModalOpen(false);
      setEditLinkDraft('');
      resetAttachments();
      jsonEditor.resetJson();
      refreshSavedPickerList();
      refreshSentPickerList();

      const defSender = getDefaultSender(cfg);

      if (!initialLoad) {
        setType('Plain');
        setF(defaultFormFromCfg(cfg));
        setMentions(false);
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
        setSplitEnabled(!isEdit);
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
        setMentions(false);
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

  // Tracks real content edits only — ignores passive sender/server/channel defaults
  const contentSnapshot = useMemo(
    () =>
      JSON.stringify({
        type,
        f,
        files: files.map((x) => `${x.id}:${x.spoiler ? 1 : 0}`),
        kept: editing?.attachments?.map((x) => x.id),
        mentions,
        attachThreadOpen,
        attachThreadName,
        attachParentLink,
        attachParentSentId,
        attachParentSavedId,
        attachThreadSavedId,
      }),
    [
      type,
      f,
      files,
      editing,
      mentions,
      attachThreadOpen,
      attachThreadName,
      attachParentLink,
      attachParentSentId,
      attachParentSavedId,
      attachThreadSavedId,
    ]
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
    if (contentSnapshot === baselineSnapshot) return false;
    if (attachThreadOpen) {
      return Boolean(
        attachThreadName.trim() ||
          attachParentLink.trim() ||
          attachParentSentId ||
          attachParentSavedId ||
          attachThreadSavedId
      );
    }
    // On a fresh blank message, only prompt if real message content exists
    if (!loadedFromExistingRef.current && !editing && !hasContent) {
      return false;
    }
    return true;
  }, [
    ready,
    baselineSnapshot,
    contentSnapshot,
    editing,
    attachThreadOpen,
    hasContent,
    attachThreadName,
    attachParentLink,
    attachParentSentId,
    attachParentSavedId,
    attachThreadSavedId,
  ]);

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
    if (!isDirty || editing || attachThreadOpen || cfg.autoSaveDraft === false) return;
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
  }, [contentSnapshot, isDirty, editing, savedId, savedTitle, cfg.autoSaveDraft, clearDraft]);

  const autoSplitSetting = cfg.split?.enabled !== false;
  const splitting = autoSplitSetting && splitEnabled && !editing;

  const splitOpts = useMemo(
    () => ({
      ...DEFAULT_SPLIT,
      ...(cfg.split || {}),
      maxParts: MAX_SPLIT_PARTS,
      enabled: splitting,
    }),
    [cfg.split, splitting]
  );

  const maxLimit = splitting
    ? Math.min(MAX_SPLIT_PARTS * 2000, HARD_LIMITS.maxTotalChars)
    : 2000;
  const mainText = type === 'Embed' ? f.above || '' : f.body || '';

  const selectedChObj = useMemo(() => list.find((x) => x.id === channel) || null, [list, channel]);
  const isForumChannel = selectedChObj?.type === 15;
  const canReply =
    senderKind === 'bot' && !editing && !(f.threadName || '').trim();
  const canAttachThread =
    senderKind === 'bot' &&
    !editing &&
    !isForumChannel &&
    !(f.threadId || '').trim() &&
    !(f.threadName || '').trim();

  const selectedAttachParentSent = useMemo(
    () =>
      attachParentSentId
        ? localSentHistory.find((x) => x.id === attachParentSentId) || null
        : null,
    [localSentHistory, attachParentSentId]
  );

  const selectedAttachParentSaved = useMemo(
    () =>
      attachParentSavedId
        ? localSavedItems.find((x) => x.id === attachParentSavedId) || null
        : null,
    [localSavedItems, attachParentSavedId]
  );

  const attachParentLinkParsed = useMemo(
    () => (attachParentLink.trim() ? parseMessageRef(attachParentLink) : null),
    [attachParentLink]
  );

  const attachParentLinkValid = Boolean(
    attachParentLinkParsed?.isLink &&
      attachParentLinkParsed.channelId &&
      attachParentLinkParsed.messageId
  );

  const isAttachParentExisting = Boolean(
    attachThreadOpen && (selectedAttachParentSent || attachParentLinkValid)
  );

  const buildPartsFromSaved = useCallback(
    (savedItem, { replyTo = '' } = {}) => {
      if (!savedItem) return [];
      const savedForm = {
        ...defaultFormFromCfg(cfg),
        ...(savedItem.f || {}),
        replyTo,
      };
      const savedMentionArg = savedItem.mentions
        ? cfg.mentionTypes || DEFAULT_MENTION_TYPES
        : false;
      const savedSplitOpts = {
        ...DEFAULT_SPLIT,
        ...(cfg.split || {}),
        maxParts: MAX_SPLIT_PARTS,
        enabled: autoSplitSetting && savedItem.splitEnabled !== false,
      };
      return buildMessages(
        savedItem.type || 'Plain',
        savedForm,
        savedMentionArg,
        [],
        savedSplitOpts,
        emojis
      );
    },
    [cfg, autoSplitSetting, emojis]
  );

  const attachParentParts = useMemo(
    () =>
      buildPartsFromSaved(selectedAttachParentSaved, {
        replyTo: canReply && replyOpen ? f.replyTo || '' : '',
      }),
    [buildPartsFromSaved, selectedAttachParentSaved, canReply, replyOpen, f.replyTo]
  );

  const selectedAttachSaved = useMemo(
    () =>
      attachThreadSavedId
        ? localSavedItems.find((x) => x.id === attachThreadSavedId) || null
        : null,
    [localSavedItems, attachThreadSavedId]
  );

  const attachFirstParts = useMemo(
    () => buildPartsFromSaved(selectedAttachSaved),
    [buildPartsFromSaved, selectedAttachSaved]
  );

  const syncTargetFromChannel = useCallback(
    ({ channelId: targetChId, guildId: targetGId, botId: targetBotId }) => {
      if (targetBotId && bots.some((b) => b.id === targetBotId)) {
        setBotId(targetBotId);
      }
      if (targetGId) {
        setGuildId(targetGId);
      } else if (targetChId) {
        const hit = list.find((x) => x.id === targetChId);
        if (hit?.guildId) setGuildId(hit.guildId);
      }
      if (targetChId) {
        setChannel(targetChId);
        setF((old) => ({ ...old, threadId: '', threadName: '' }));
      }
    },
    [bots, list]
  );

  const buildForm = useMemo(
    () => (canReply ? f : { ...f, replyTo: '' }),
    [canReply, f]
  );

  const mentionArg = mentions ? cfg.mentionTypes || DEFAULT_MENTION_TYPES : false;
  const parts = useMemo(
    () => buildMessages(type, buildForm, mentionArg, effectiveFiles, splitOpts, emojis),
    [type, buildForm, mentionArg, effectiveFiles, splitOpts, emojis]
  );
  const message =
    parts[0]?.message || buildMessage(type, buildForm, mentionArg, effectiveFiles, emojis);

  const currentPayloadObject = useMemo(() => {
    const whole = buildMessage(type, buildForm, mentionArg, effectiveFiles, emojis);
    if (senderKind === 'webhook' && (activeHook || editing?.hook)) {
      return {
        ...whole,
        ...(f.username ? { username: f.username } : {}),
        ...(f.avatar ? { avatar_url: f.avatar } : {}),
        ...(f.threadName ? { thread_name: f.threadName } : {}),
      };
    }
    return whole;
  }, [type, buildForm, f, mentionArg, effectiveFiles, emojis, senderKind, activeHook, editing]);

  const handleModeChange = (tab) => {
    if (tab === mode) return;
    Keyboard.dismiss();
    const dir = (TAB_ORDER[tab] ?? 0) >= (TAB_ORDER[mode] ?? 0) ? 1 : -1;
    if (tab === 'JSON') {
      jsonEditor.enterJsonMode(currentPayloadObject, dir);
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
      if (replyOpen || attachThreadOpen) {
        setReplyOpen(false);
        setAttachThreadOpen(false);
        setAttachThreadName('');
        setAttachParentLink('');
        setAttachParentSentId('');
        setAttachParentSavedId('');
        setAttachThreadSavedId('');
        showToast('Options Cleared', 'Reply and Attach Thread are only available for bots.', 'info');
      }
      setSenderKind('webhook');
      setHookId(found.id);
      setF((old) => ({ ...old, threadId: '', threadName: '', replyTo: '' }));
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
      const next = [{ id, ...fields }, ...others].slice(0, 50);

      const write = async () => {
        try {
          await Cache.setItem(SAVED_MESSAGES_KEY, JSON.stringify(next));
          setLocalSavedItems(next);
          onRefreshLists?.();
          clearDraft();
          setSavedId(id);
          setSavedTitle(title);
          setBaselineSnapshot(contentSnapshot);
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
            showAlert('Saved', `"${title}" saved to Saved Messages.`);
          }
        } catch (e) {
          showAlert('Save failed', e.message);
        }
      };

      if (others.length < 50) return write();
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
      showAlert('Save failed', e.message);
    }
  };

  const contentSnapshotRef = useRef(contentSnapshot);
  contentSnapshotRef.current = contentSnapshot;

  const sendProgress = useSendProgress({
    onSuccess: ({ editing: wasEditing, attachThreadJob: wasAttachJob }) => {
      onRefreshLists?.();
      if (wasAttachJob) {
        setAttachThreadOpen(false);
        setAttachThreadName('');
        setAttachParentLink('');
        setAttachParentSentId('');
        setAttachParentSavedId('');
        setAttachThreadSavedId('');
        setBaselineSnapshot(contentSnapshotRef.current);
      } else if (wasEditing) {
        resetSession(null);
      } else {
        clearDraft();
        setBaselineSnapshot(contentSnapshotRef.current);
      }
    },
  });

  const hasDestination = editing
    ? true
    : attachThreadOpen
    ? isAttachParentExisting
      ? !!activeBot
      : !!(activeBot && (channel || '').trim())
    : senderKind === 'webhook'
    ? !!activeHook
    : !!(activeBot && (channel || '').trim());

  const keptAttachments = editing?.attachments || [];
  const replyInput = (f.replyTo || '').trim();
  const replyParsed = canReply && replyInput ? parseMessageRef(replyInput) : null;
  const replyErr =
    canReply && replyInput && !replyParsed
      ? 'Enter a valid Discord message link or message ID to reply to.'
      : '';

  const attachParentErr = attachThreadOpen
    ? replyOpen
      ? selectedAttachParentSaved
        ? checkParts(attachParentParts)
        : 'Select a Saved Message as parent while Reply mode is active.'
      : selectedAttachParentSaved
      ? checkParts(attachParentParts)
      : selectedAttachParentSent
      ? ''
      : attachParentLink.trim()
      ? attachParentLinkValid
        ? ''
        : 'Paste a full Discord message link, or select from Sent / Saved Messages.'
      : 'Select a parent message or paste a Discord message link.'
    : '';
  const attachFirstErr =
    attachThreadOpen && selectedAttachSaved ? checkParts(attachFirstParts) : '';
  const attachThreadErr = attachThreadOpen
    ? !attachThreadName.trim()
      ? 'Enter a thread name.'
      : attachParentErr || attachFirstErr
    : '';

  const partsErr = checkParts(parts);
  const validationErr = attachThreadOpen
    ? replyErr || attachThreadErr
    : replyErr ||
      (keptAttachments.length + effectiveFiles.length > 10
        ? `This message already has ${keptAttachments.length} attachments. Discord allows 10 in total.`
        : keptAttachments.length && partsErr === 'Write a message or attach a file.'
        ? ''
        : partsErr);
  const canSend = !sendProgress.busy && hasDestination && !validationErr;

  const performSend = () => {
    if (!hasDestination) return;
    if (validationErr) {
      showAlert('Check message', validationErr);
      return;
    }

    if (attachThreadOpen) {
      const botToken =
        (selectedAttachParentSent?.botId &&
          bots.find((b) => b.id === selectedAttachParentSent.botId)?.token) ||
        activeBot?.token ||
        cfg.token ||
        '';
      if (!botToken.trim()) {
        showAlert('Bot Token Required', 'Add a bot token in Credentials first.');
        return;
      }

      const parentKind = selectedAttachParentSaved
        ? 'saved'
        : selectedAttachParentSent
        ? 'sent'
        : 'link';

      const parentChannelId =
        parentKind === 'sent'
          ? selectedAttachParentSent.channel
          : parentKind === 'link'
          ? attachParentLinkParsed.channelId
          : channel;
      const parentMessageId =
        parentKind === 'sent'
          ? selectedAttachParentSent.id
          : parentKind === 'link'
          ? attachParentLinkParsed.messageId
          : '';
      const parentGuildId =
        parentKind === 'sent'
          ? selectedAttachParentSent.guildId || activeGuildId || ''
          : parentKind === 'link'
          ? attachParentLinkParsed.guildId || activeGuildId || ''
          : activeGuildId || '';
      const parentChannelName =
        parentKind === 'sent'
          ? selectedAttachParentSent.channelName || ''
          : '';

      sendProgress.start({
        attachThreadJob: {
          parentKind,
          parentMessageId,
          parentChannelId,
          parentParts: parentKind === 'saved' ? attachParentParts : [],
          parentMentions: parentKind === 'saved' ? !!selectedAttachParentSaved?.mentions : false,
          guildId: parentGuildId,
          channelName: parentChannelName,
          threadName: attachThreadName.trim(),
          firstParts: selectedAttachSaved ? attachFirstParts : [],
          firstMentions: !!selectedAttachSaved?.mentions,
          botId: activeBot?.id || selectedAttachParentSent?.botId || '',
          senderName: activeBot?.name || selectedAttachParentSent?.senderName || 'Bot',
        },
        activeToken: botToken,
        senderKind: 'bot',
        activeBot,
        channel: parentChannelId,
        activeGuildId: parentGuildId,
        list,
        f,
        mentions: false,
        splitOpts,
      });
      return;
    }

    const activeToken =
      (editing && !editing.hook
        ? (editing.botId && bots.find((b) => b.id === editing.botId)?.token) ||
          activeBot?.token ||
          cfg.token
        : activeBot?.token) || '';

    if (senderKind !== 'webhook' && !editing?.hook && !activeToken.trim()) {
      showAlert('Bot Token Required', 'Add a bot token in Credentials first.');
      return;
    }

    sendProgress.start({
      editing,
      parts,
      keptAttachments,
      activeToken,
      senderKind,
      activeBot,
      activeHook,
      channel,
      activeGuildId,
      list,
      f,
      mentions,
      splitOpts,
    });
  };

  const handleSendPress = () => {
    if (attachThreadOpen) {
      const parentCount = selectedAttachParentSaved ? attachParentParts.length : 0;
      const firstCount = selectedAttachSaved ? attachFirstParts.length : 0;
      const partsDesc = [];
      if (parentCount > 0) {
        partsDesc.push(
          parentCount > 1
            ? `send the saved parent (${parentCount} parts) and attach thread "${attachThreadName.trim()}" to the last part`
            : `send the saved parent and attach thread "${attachThreadName.trim()}"`
        );
      } else {
        partsDesc.push(`attach thread "${attachThreadName.trim()}" to the selected message`);
      }
      if (firstCount > 0) {
        partsDesc.push(
          `post ${firstCount > 1 ? `${firstCount} parts` : 'the starting message'} inside it`
        );
      }
      showAlert('Attach thread?', `This will ${partsDesc.join(', then ')}.`, [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Attach', onPress: performSend },
      ]);
      return;
    }
    const action = editing ? 'Update' : 'Send';
    showAlert(
      `${action} message?`,
      editing
        ? 'This replaces the message on Discord.'
        : parts.length > 1
        ? `This posts ${parts.length} messages to Discord.`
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

  const handleEditByLinkSubmit = async () => {
    if (!editLinkValid || loadingEditLink) return;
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
      showAlert('Bot Token Required', 'Add a bot token in Credentials first.');
      return;
    }
    setLoadingEditLink(true);
    try {
      const msg = await discord(botToken, `/channels/${linkChannelId}/messages/${linkMessageId}`);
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
          mentions: false,
          silent: !!(msg?.flags & 4096),
          noPreview: !!(msg?.flags & 4),
        },
      });
    } catch (e) {
      showAlert('Could not load message', e.message);
    } finally {
      setLoadingEditLink(false);
    }
  };

  const textChannels = useMemo(() => list.filter((x) => !x.isThread), [list]);
  const threadChannels = useMemo(() => list.filter((x) => x.isThread), [list]);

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
      subtitle: b.discordName ? `@${b.discordName}` : 'Discord Bot',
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
    keyboardVisible,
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
    attachThreadOpen,
    setAttachThreadOpen,
    attachThreadName,
    setAttachThreadName,
    attachParentLink,
    setAttachParentLink,
    attachParentLinkParsed,
    attachParentLinkValid,
    attachParentSentId,
    setAttachParentSentId,
    attachParentSavedId,
    setAttachParentSavedId,
    selectedAttachParentSent,
    selectedAttachParentSaved,
    attachParentParts,
    isAttachParentExisting,
    attachThreadSavedId,
    setAttachThreadSavedId,
    canAttachThread,
    selectedAttachSaved,
    attachFirstParts,
    localSavedItems,
    localSentHistory,
    setSavedPickerTarget,
    setSentPickerTarget,
    refreshSavedPickerList,
    refreshSentPickerList,
    syncTargetFromChannel,
    setEditLinkModalOpen,
    setEditLinkDraft,
    savedTitle,
    hookOverridesOpen,
    setHookOverridesOpen,
    replyOpen,
    setReplyOpen,
    canReply,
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
    maxLimit,
    mainText,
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

      <DestinationThreePanelModal
        visible={pickerModal === 'to'}
        servers={servers}
        selectedServerId={activeGuildId}
        selectedServerName={activeGuildId ? selectedServerLabel : ''}
        serverEmptyText="No servers linked. Add one in Credentials."
        channels={filteredChannels
          .filter((ch) => (attachThreadOpen ? ch.type !== 15 : true))
          .map((ch) => ({
            ...ch,
            name: ch.label || ch.name,
            subtitle: '',
          }))}
        selectedChannelId={channel}
        selectedChannelName={channel ? selectedChannelLabel : ''}
        channelEmptyText={
          attachThreadOpen
            ? 'No text or announcement channels available for attaching threads.'
            : 'No channels synced. Sync this server in Credentials.'
        }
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
        threadEmptyText="No active threads found."
        hideThread={attachThreadOpen}
        onSelectServer={(id) => {
          if (id !== guildId) {
            setGuildId(id);
            const nextDefault = senderKind === 'bot' ? defaultTargetFor(activeBot, id).channel : '';
            const nextChObj = nextDefault ? list.find((x) => x.id === nextDefault) : null;
            setChannel(attachThreadOpen && nextChObj?.type === 15 ? '' : nextDefault);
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
        onCreateThread={() => {
          setThreadNameDraft(f.threadName || '');
          setNewThreadModalOpen(true);
        }}
        onClose={() => setPickerModal(null)}
      />

      <CenterModal
        visible={newThreadModalOpen}
        onClose={() => setNewThreadModalOpen(false)}
        padding={20}
      >
        <View style={styles.card}>
          <Text style={[styles.title, { marginBottom: 10 }]}>New Thread</Text>
          <Field
            label="Thread name"
            value={threadNameDraft}
            onChangeText={setThreadNameDraft}
            maxLength={100}
            placeholder="e.g. Patch Notes Discussion"
          />
          <Text style={[styles.muted, { marginBottom: 10 }]}>
            The thread will be created automatically when you tap Send.
          </Text>
          <View style={{ flexDirection: 'row', gap: 10 }}>
            <View style={{ flex: 1 }}>
              <Button
                quiet
                title="Cancel"
                onPress={() => setNewThreadModalOpen(false)}
              />
            </View>
            <View style={{ flex: 1 }}>
              <Button
                title="Set Thread"
                disabled={!threadNameDraft.trim()}
                onPress={() => {
                  setF((old) => ({
                    ...old,
                    threadId: '',
                    threadName: threadNameDraft.trim(),
                  }));
                  setNewThreadModalOpen(false);
                }}
              />
            </View>
          </View>
        </View>
      </CenterModal>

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
            <Text style={[styles.muted, { marginBottom: 10 }]}>Attachments aren't saved.</Text>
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

      <SearchablePickerModal
        visible={!!savedPickerTarget}
        title={
          savedPickerTarget === 'parent'
            ? 'Parent — Saved Messages'
            : 'Starting Message — Saved Messages'
        }
        items={localSavedItems.map((item) => ({
          id: item.id,
          icon: 'bookmark',
          name: item.title || 'Untitled Message',
          badge: item.type || 'Plain',
          subtitle: item.snippet || '(No text content)',
        }))}
        selectedId={savedPickerTarget === 'parent' ? attachParentSavedId : attachThreadSavedId}
        allowClear
        emptyText="No saved messages yet. Save a message first to pick it here."
        onSelect={(id) => {
          if (savedPickerTarget === 'parent') {
            setAttachParentSavedId(id || '');
            if (id) {
              setAttachParentSentId('');
              setAttachParentLink('');
            }
          } else {
            setAttachThreadSavedId(id || '');
          }
        }}
        onClose={() => setSavedPickerTarget(null)}
      />

      <SearchablePickerModal
        visible={!!sentPickerTarget}
        title={
          sentPickerTarget === 'parent'
            ? 'Parent — Sent Messages'
            : 'Reply — Sent Messages'
        }
        items={localSentHistory
          .filter((item) => (sentPickerTarget === 'parent' ? !item.threadId : true))
          .map((item) => ({
            id: item.id,
            icon: 'message-circle',
            name: item.channelName || 'Discord Channel',
            badge: item.senderName || '',
            subtitle: item.snippet || '(Attachment / Embed / Components)',
          }))}
        selectedId={sentPickerTarget === 'parent' ? attachParentSentId : ''}
        allowClear={sentPickerTarget === 'parent'}
        emptyText="No sent messages found on this device yet."
        onSelect={(id) => {
          const hit = localSentHistory.find((x) => x.id === id) || null;
          if (sentPickerTarget === 'parent') {
            setAttachParentSentId(id || '');
            if (hit) {
              setAttachParentSavedId('');
              setAttachParentLink('');
              syncTargetFromChannel({
                channelId: hit.channel,
                guildId: hit.guildId || '',
                botId: hit.botId || '',
              });
            }
          } else if (sentPickerTarget === 'reply' && hit) {
            const link = `https://discord.com/channels/${hit.guildId || '@me'}/${hit.channel}/${hit.id}`;
            setF((old) => ({ ...old, replyTo: link }));
            syncTargetFromChannel({
              channelId: hit.channel,
              guildId: hit.guildId || '',
              botId: hit.botId || '',
            });
          }
        }}
        onClose={() => setSentPickerTarget(null)}
      />

      <CenterModal
        visible={editLinkModalOpen}
        onClose={() => {
          if (!loadingEditLink) setEditLinkModalOpen(false);
        }}
        padding={20}
      >
        <View style={styles.card}>
          <Text style={[styles.title, { marginBottom: 4 }]}>Edit Message by Link</Text>
          <Text style={[styles.muted, { marginBottom: 10 }]}>
            Paste a Discord message link to load and edit it directly in the Editor.
          </Text>
          <Field
            label="Discord message link"
            value={editLinkDraft}
            onChangeText={setEditLinkDraft}
            autoCapitalize="none"
            autoCorrect={false}
            placeholder="https://discord.com/channels/..."
          />
          {editLinkDraft.trim() && !editLinkValid ? (
            <Text style={[styles.muted, { color: colors.dangerText, marginBottom: 10 }]}>
              Paste a full Discord message link (Copy Message Link in Discord).
            </Text>
          ) : null}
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
                title={loadingEditLink ? 'Loading...' : 'Load & Edit'}
                disabled={!editLinkValid || loadingEditLink}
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
        onCancel={sendProgress.handleCancel}
        onRetry={sendProgress.handleRetry}
        onCleanup={sendProgress.handleCleanup}
        onClose={sendProgress.handleClose}
      />
    </ComposeContext.Provider>
  );
}

function ComposeBottomBar() {
  const { colors, styles } = useTheme();
  const {
    keyboardVisible,
    mode,
    senderKind,
    hasDestination,
    validationErr,
    openSaveModal,
    canSave,
    busy,
    editing,
    attachThreadOpen,
    canSend,
    handleSendPress,
  } = useCompose();

  if (keyboardVisible) return null;

  const missingText =
    senderKind === 'webhook'
      ? 'Select a webhook sender to continue.'
      : 'Select a sender and destination channel.';

  return (
    <View style={{ paddingHorizontal: 18, paddingBottom: 14 }}>
      {mode === 'Normal' ? (
        <View>
          {!hasDestination ? (
            <Text style={[styles.muted, { color: colors.dangerText, marginBottom: 8 }]}>
              {missingText}
            </Text>
          ) : validationErr ? (
            <Text style={[styles.muted, { color: colors.dangerText, marginBottom: 8 }]}>
              {validationErr}
            </Text>
          ) : null}
        </View>
      ) : null}
      <View
        style={{
          flexDirection: 'row',
          gap: 10,
          paddingTop: 10,
          borderTopWidth: 1,
          borderColor: colors.border,
        }}
      >
        {!attachThreadOpen ? (
          <View style={{ flex: 1 }}>
            <Button
              quiet
              title="Save"
              disabled={!canSave || busy}
              onPress={() => openSaveModal(null)}
            />
          </View>
        ) : null}
        <View style={{ flex: 1 }}>
          <Button
            title={
              busy
                ? attachThreadOpen
                  ? 'Attaching...'
                  : 'Sending...'
                : attachThreadOpen
                ? 'Attach Thread'
                : editing
                ? 'Update'
                : 'Send'
            }
            disabled={!canSend}
            onPress={handleSendPress}
          />
        </View>
      </View>
    </View>
  );
}

export function Compose({ navigation, route }) {
  const { colors, styles } = useTheme();
  const {
    type,
    mode,
    slideDir,
    senderKind,
    activeBot,
    activeHook,
    channel,
    list,
    roles,
    members,
    emojis,
    f,
    setF,
    files,
    effectiveFiles,
    mentions,
    setMentions,
    activeGuildId,
    editing,
    attachThreadOpen,
    setAttachThreadOpen,
    attachThreadName,
    setAttachThreadName,
    attachParentLink,
    setAttachParentLink,
    attachParentLinkParsed,
    attachParentLinkValid,
    attachParentSentId,
    setAttachParentSentId,
    setAttachParentSavedId,
    selectedAttachParentSent,
    selectedAttachParentSaved,
    attachParentParts,
    isAttachParentExisting,
    setAttachThreadSavedId,
    canAttachThread,
    selectedAttachSaved,
    attachFirstParts,
    setSavedPickerTarget,
    setSentPickerTarget,
    refreshSavedPickerList,
    refreshSentPickerList,
    syncTargetFromChannel,
    setEditLinkModalOpen,
    setEditLinkDraft,
    savedTitle,
    hookOverridesOpen,
    setHookOverridesOpen,
    replyOpen,
    setReplyOpen,
    canReply,
    replyParsed,
    setGuildId,
    setChannel,
    attachmentsOpen,
    setAttachmentsOpen,
    setPickerModal,
    suggestionsEnabled,
    suggestionTypes,
    toolbarEnabled,
    toolbarButtons,
    deliveryOptionsEnabled,
    deliveryOptions,
    isDirty,
    resetSession,
    restoreDraft,
    clearDraft,
    splitting,
    maxLimit,
    mainText,
    parts,
    message,
    handleModeChange,
    jsonEditor,
    selectComposeType,
    pickPhotos,
    pickFiles,
    pasteFromClipboard,
    toggleFileSpoiler,
    removeFile,
    removeAttachment,
    openSaveModal,
    collapsedToLabel,
  } = useCompose();

  const [composeMenuOpen, setComposeMenuOpen] = useState(false);
  const lastLoadKeyRef = useRef(null);
  const allowLeaveRef = useRef(false);
  const msgInputRef = useRef(null);
  const selectionRef = useRef({ start: 0, end: 0 });
  const loadKey = route?.params?.loadKey ?? 'default';

  const suggestIndex = useMemo(
    () => makeIndex({ channels: list, roles, members, emojis }),
    [list, roles, members, emojis]
  );

  useEffect(() => {
    if (lastLoadKeyRef.current !== loadKey) {
      lastLoadKeyRef.current = loadKey;
      allowLeaveRef.current = false;
      resetSession(route?.params?.initialLoad || null);
      if (!route?.params?.initialLoad) restoreDraft();
    }
  }, [loadKey, route?.params?.initialLoad, resetSession, restoreDraft]);

  useEffect(() => {
    if (!navigation) return;
    const unsubBlur = navigation.addListener('blur', () => {
      Keyboard.dismiss();
    });
    const unsubRemove = navigation.addListener('beforeRemove', (e) => {
      Keyboard.dismiss();
      if (!isDirty || allowLeaveRef.current) return;
      e.preventDefault();
      showAlert(
        'Unsaved Changes',
        'Do you want to save this message before leaving, or discard your changes?',
        [
          { text: 'Cancel', style: 'cancel' },
          {
            text: 'Discard',
            style: 'destructive',
            onPress: () => {
              allowLeaveRef.current = true;
              clearDraft();
              navigation.dispatch(e.data.action);
            },
          },
          {
            text: 'Save',
            onPress: () => {
              openSaveModal(() => {
                allowLeaveRef.current = true;
                navigation.dispatch(e.data.action);
              });
            },
          },
        ]
      );
    });
    return () => {
      unsubBlur();
      unsubRemove();
    };
  }, [navigation, isDirty, openSaveModal, clearDraft]);

  const setMainText = (val) => {
    setF((old) => (type === 'Embed' ? { ...old, above: val } : { ...old, body: val }));
  };

  const applyFormatWrap = (prefix, suffix, placeholder) => {
    const { shown, map } = toReadable(mainText, suggestIndex);
    const len = shown.length;
    const selStart = Math.max(0, Math.min(len, selectionRef.current.start ?? len));
    const selEnd = Math.max(selStart, Math.min(len, selectionRef.current.end ?? selStart));
    const selected = shown.slice(selStart, selEnd);
    const innerText = selected || placeholder;
    const wrapped = `${prefix}${innerText}${suffix}`;
    const nextShown = `${shown.slice(0, selStart)}${wrapped}${shown.slice(selEnd)}`;
    selectionRef.current = {
      start: selStart + prefix.length,
      end: selStart + prefix.length + innerText.length,
    };
    setMainText(toRaw(nextShown, map));
    msgInputRef.current?.focus();
  };

  const applyLinePrefix = (prefix, placeholder) => {
    const { shown, map } = toReadable(mainText, suggestIndex);
    const len = shown.length;
    const selStart = Math.max(0, Math.min(len, selectionRef.current.start ?? len));
    const selEnd = Math.max(selStart, Math.min(len, selectionRef.current.end ?? selStart));
    const selected = shown.slice(selStart, selEnd);
    const innerText = selected || placeholder;
    const needsNewline = selStart > 0 && shown[selStart - 1] !== '\n';
    const lead = `${needsNewline ? '\n' : ''}${prefix}`;
    const inserted = `${lead}${innerText}`;
    const nextShown = `${shown.slice(0, selStart)}${inserted}${shown.slice(selEnd)}`;
    selectionRef.current = {
      start: selStart + lead.length,
      end: selStart + lead.length + innerText.length,
    };
    setMainText(toRaw(nextShown, map));
    msgInputRef.current?.focus();
  };

  const insertSuggestionTrigger = (trig) => {
    const { shown, map } = toReadable(mainText, suggestIndex);
    const len = shown.length;
    const pos = Math.max(0, Math.min(len, selectionRef.current.start ?? len));
    const needsSpace = pos > 0 && !/[\s(\[>]/.test(shown[pos - 1]);
    const inserted = `${needsSpace ? ' ' : ''}${trig}`;
    const nextShown = `${shown.slice(0, pos)}${inserted}${shown.slice(pos)}`;
    const nextPos = pos + inserted.length;
    selectionRef.current = { start: nextPos, end: nextPos };
    setMainText(toRaw(nextShown, map));
    msgInputRef.current?.focus();
  };

  const headerTitle = attachThreadOpen ? 'Attach Thread' : editing ? 'Editing Message' : savedTitle || 'New Message';

  const isWebhookSender = senderKind === 'webhook' || !!editing?.hook;
  const senderDisplayName = isWebhookSender
    ? (f.username || '').trim() ||
      activeHook?.discordName ||
      activeHook?.name ||
      editing?.senderName ||
      'Webhook'
    : activeBot?.name ||
      activeBot?.discordName ||
      editing?.senderName ||
      'Select bot or webhook...';
  const senderAvatar = isWebhookSender
    ? (f.avatar || '').trim() || activeHook?.avatarUrl || editing?.avatar || ''
    : activeBot?.avatarUrl || '';
  const senderBadge = isWebhookSender ? 'Webhook' : activeBot ? 'Bot' : '';

  const isEditingV2 = !!editing && editing.parsedType === 'Components';
  const embedLocked = !!editing && isEditingV2;
  const componentsLocked = !!editing && !isEditingV2;
  const silentLocked = !!editing;
  const noPreviewLocked = type !== 'Plain';
  const noPreviewActive = !noPreviewLocked && !!f.noPreview;

  const formatGroup = toolbarEnabled
    ? [
        toolbarButtons.bold !== false && {
          key: 'bold',
          name: 'Bold',
          label: 'B',
          medium: true,
          onPress: () => applyFormatWrap('**', '**', 'bold'),
        },
        toolbarButtons.italic !== false && {
          key: 'italic',
          name: 'Italic',
          label: 'I',
          italic: true,
          onPress: () => applyFormatWrap('*', '*', 'italic'),
        },
        toolbarButtons.underline !== false && {
          key: 'under',
          name: 'Underline',
          label: 'U',
          underline: true,
          onPress: () => applyFormatWrap('__', '__', 'underline'),
        },
        toolbarButtons.strikethrough !== false && {
          key: 'strike',
          name: 'Strikethrough',
          label: 'S',
          strike: true,
          onPress: () => applyFormatWrap('~~', '~~', 'strikethrough'),
        },
        toolbarButtons.spoiler !== false && {
          key: 'spoiler',
          name: 'Spoiler',
          label: '||',
          onPress: () => applyFormatWrap('||', '||', 'spoiler'),
        },
        toolbarButtons.code !== false && {
          key: 'code',
          name: 'Code',
          icon: 'code',
          onPress: () => applyFormatWrap('`', '`', 'code'),
        },
        toolbarButtons.quote !== false && {
          key: 'quote',
          name: 'Quote',
          label: '>',
          onPress: () => applyLinePrefix('> ', 'quote'),
        },
        toolbarButtons.heading !== false && {
          key: 'heading',
          name: 'Heading',
          label: 'H',
          medium: true,
          onPress: () => applyLinePrefix('# ', 'Heading'),
        },
        toolbarButtons.link !== false && {
          key: 'link',
          name: 'Link',
          icon: 'link-2',
          onPress: () => applyFormatWrap('[', '](https://)', 'label'),
        },
        toolbarButtons.timestamp !== false && {
          key: 'time',
          name: 'Timestamp',
          icon: 'clock',
          onPress: () => insertSuggestionTrigger('time:'),
        },
      ].filter(Boolean)
    : [];

  const quickSuggestGroup =
    toolbarEnabled && suggestionsEnabled
      ? [
          suggestionTypes.emojis !== false && {
            key: 'emoji',
            name: 'Emoji',
            icon: 'smile',
            onPress: () => insertSuggestionTrigger(':'),
          },
          suggestionTypes.channels !== false && {
            key: 'channel',
            name: 'Channel',
            icon: 'hash',
            onPress: () => insertSuggestionTrigger('#'),
          },
          suggestionTypes.mentions !== false && {
            key: 'mention',
            name: 'Mention',
            icon: 'at-sign',
            onPress: () => insertSuggestionTrigger('@'),
          },
        ].filter(Boolean)
      : [];

  const deliveryGroup = deliveryOptionsEnabled
    ? [
        deliveryOptions.mentions !== false && {
          key: 'allow-mentions',
          name: mentions ? 'Mentions On' : 'Mentions Off',
          icon: 'bell',
          isToggle: true,
          active: !!mentions,
          onPress: () => setMentions((v) => !v),
        },
        deliveryOptions.silent !== false && {
          key: 'silent',
          name: f.silent ? 'Silent On' : 'Silent',
          icon: 'bell-off',
          isToggle: true,
          active: !!f.silent,
          disabled: silentLocked,
          onPress: () => setF((old) => ({ ...old, silent: !old.silent })),
        },
        deliveryOptions.suppressEmbeds !== false && {
          key: 'no-preview',
          name: noPreviewActive ? 'Suppress Embeds On' : 'Suppress Embeds',
          icon: 'eye-off',
          isToggle: true,
          active: noPreviewActive,
          disabled: noPreviewLocked,
          onPress: () => setF((old) => ({ ...old, noPreview: !old.noPreview })),
        },
      ].filter(Boolean)
    : [];

  const textActionGroup = [
    {
      key: 'copy',
      name: 'Copy',
      icon: 'copy',
      disabled: !mainText.trim(),
      onPress: async () => {
        if (!mainText.trim()) return;
        await Clipboard.setStringAsync(mainText);
        showToast('Copied', 'Message text copied to clipboard.', 'success');
      },
    },
    {
      key: 'paste',
      name: 'Paste',
      icon: 'clipboard',
      onPress: async () => {
        const clip = await Clipboard.getStringAsync();
        if (!clip) {
          showToast('Clipboard empty', 'Nothing to paste.', 'info');
          return;
        }
        setMainText(mainText ? `${mainText}${clip}` : clip);
      },
    },
    {
      key: 'clear',
      name: 'Clear',
      icon: 'trash-2',
      disabled: !mainText.trim(),
      onPress: () => setMainText(''),
    },
  ];

  const toolbarItems = [
    ...formatGroup,
    ...(formatGroup.length && quickSuggestGroup.length ? [{ divider: true, key: 'div-1' }] : []),
    ...quickSuggestGroup,
    ...((formatGroup.length || quickSuggestGroup.length) && deliveryGroup.length
      ? [{ divider: true, key: 'div-2' }]
      : []),
    ...deliveryGroup,
    ...((formatGroup.length || quickSuggestGroup.length || deliveryGroup.length) &&
    textActionGroup.length
      ? [{ divider: true, key: 'div-3' }]
      : []),
    ...textActionGroup,
  ];

  // Components V2 files belong to their blocks, so they aren't listed here
  const onDiscord = type === 'Components' ? [] : editing?.attachments || [];

  return (
    <SuggestionsProvider
      enabled={suggestionsEnabled && mode === 'Normal'}
      allowedTypes={suggestionTypes}
      channels={list}
      roles={roles}
      members={members}
      emojis={emojis}
      activeGuildId={activeGuildId}
    >
      <View style={{ flex: 1 }}>
        <ScreenHeader
          title={headerTitle}
          onBack={() => navigation.goBack()}
          right={
            mode === 'Normal' ? (
              <IconButton
                compact
                icon="more-horizontal"
                accessibilityLabel="Advanced options"
                onPress={() => {
                  Keyboard.dismiss();
                  setComposeMenuOpen(true);
                }}
              />
            ) : null
          }
        />

        {!attachThreadOpen ? (
          <View style={{ paddingHorizontal: 18 }}>
            <SegmentedTabs
              options={[
                { value: 'Normal', label: 'Editor' },
                { value: 'JSON', label: 'JSON' },
                { value: 'Preview', label: 'Preview' },
              ]}
              value={mode}
              onChange={handleModeChange}
              height={40}
              fontSize={SIZE.body}
              style={{ marginBottom: 10 }}
            />
          </View>
        ) : null}

        <ComposeScrollArea>
          <SlideView transitionKey={mode} direction={slideDir} duration={MOTION.open}>
            {mode === 'JSON' ? (
              <JsonEditorPane
                jsonText={jsonEditor.jsonText}
                jsonUndoStack={jsonEditor.jsonUndoStack}
                jsonRedoStack={jsonEditor.jsonRedoStack}
                jsonValid={jsonEditor.jsonValid}
                onChange={jsonEditor.handleJsonChange}
                onUndo={jsonEditor.handleJsonUndo}
                onRedo={jsonEditor.handleJsonRedo}
                onApply={jsonEditor.handleJsonApply}
                onCancel={jsonEditor.handleJsonCancel}
                onExport={jsonEditor.handleJsonExport}
                onImport={jsonEditor.handleJsonImportFile}
                onCopy={jsonEditor.handleJsonCopy}
                onPaste={jsonEditor.handleJsonPaste}
                onClear={jsonEditor.handleJsonClear}
              />
            ) : null}

            {mode === 'Preview' ? (
              <View style={{ marginBottom: 16 }}>
                <Preview
                  message={message}
                  parts={parts}
                  channels={list}
                  roles={roles}
                  members={members}
                  files={effectiveFiles}
                  sender={
                    senderDisplayName || isWebhookSender
                      ? {
                          isWebhook: isWebhookSender,
                          name: senderDisplayName,
                          avatar: senderAvatar,
                        }
                      : null
                  }
                />
              </View>
            ) : null}

            {mode === 'Normal' ? (
              <View>
                {/* 1. From: Sender Card */}
                <View style={{ marginBottom: 12, opacity: editing ? 0.55 : 1 }}>
                  <Pressable
                    disabled={!!editing}
                    onPress={() => setPickerModal('from')}
                    style={{
                      minHeight: 54,
                      borderRadius: RADIUS.card,
                      backgroundColor: colors.card,
                      borderWidth: 1,
                      borderColor: colors.border,
                      paddingHorizontal: 14,
                      paddingVertical: 10,
                      flexDirection: 'row',
                      alignItems: 'center',
                      gap: 10,
                    }}
                  >
                    <Text style={[styles.smallMedium, { color: colors.muted, width: 38 }]}>
                      From
                    </Text>
                    <AvatarBadge
                      uri={senderAvatar}
                      fallback={senderDisplayName}
                      icon={isWebhookSender ? 'link' : activeBot ? 'cpu' : 'user'}
                      size={28}
                      accent={!!(activeBot || activeHook)}
                    />
                    <View style={{ flex: 1 }}>
                      <Text
                        numberOfLines={1}
                        style={[
                          styles.medium,
                          {
                            color:
                              activeBot || activeHook || editing ? colors.text : colors.muted,
                          },
                        ]}
                      >
                        {senderDisplayName}
                      </Text>
                    </View>
                    {senderBadge ? (
                      <View
                        style={{
                          paddingHorizontal: 10,
                          paddingVertical: 3,
                          borderRadius: RADIUS.pill,
                          backgroundColor: colors.cardAlt,
                          borderWidth: 1,
                          borderColor: colors.border,
                        }}
                      >
                        <Text style={[styles.smallMedium, { color: colors.muted }]}>
                          {senderBadge}
                        </Text>
                      </View>
                    ) : null}
                    <Feather
                      name={editing ? 'lock' : 'chevron-down'}
                      size={16}
                      color={colors.muted}
                    />
                  </Pressable>

                  {isWebhookSender && !editing ? (
                    <View
                      style={{
                        marginTop: 8,
                        backgroundColor: colors.card,
                        borderWidth: 1,
                        borderColor:
                          hookOverridesOpen ||
                          (f.username || '').trim() ||
                          (f.avatar || '').trim()
                            ? colors.accentBorder
                            : colors.border,
                        borderRadius: hookOverridesOpen ? RADIUS.card : RADIUS.pill,
                        overflow: 'hidden',
                      }}
                    >
                      <Pressable
                        onPress={() => {
                          easeLayout();
                          setHookOverridesOpen((v) => !v);
                        }}
                        style={({ pressed }) => ({
                          height: BTN_MEDIUM,
                          flexDirection: 'row',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          paddingHorizontal: 14,
                          backgroundColor: pressed ? colors.cardAlt : 'transparent',
                        })}
                      >
                        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flex: 1 }}>
                          <Feather
                            name="sliders"
                            size={15}
                            color={
                              hookOverridesOpen ||
                              (f.username || '').trim() ||
                              (f.avatar || '').trim()
                                ? colors.accent
                                : colors.muted
                            }
                          />
                          <Text
                            numberOfLines={1}
                            style={[
                              styles.medium,
                              {
                                color:
                                  (f.username || '').trim() || (f.avatar || '').trim()
                                    ? colors.accent
                                    : colors.text,
                              },
                            ]}
                          >
                            {(f.username || '').trim()
                              ? `Posting as "${f.username.trim()}"`
                              : 'Customize webhook name & avatar'}
                          </Text>
                        </View>
                        <Feather
                          name={hookOverridesOpen ? 'minus' : 'plus'}
                          size={15}
                          color={
                            hookOverridesOpen ||
                            (f.username || '').trim() ||
                            (f.avatar || '').trim()
                              ? colors.accent
                              : colors.muted
                          }
                        />
                      </Pressable>

                      {hookOverridesOpen ? (
                        <View>
                          <View style={styles.divider} />
                          <View style={{ paddingHorizontal: 14, paddingTop: 10, paddingBottom: 4 }}>
                            <Field
                              label="Webhook username (optional)"
                              value={f.username || ''}
                              onChangeText={(v) => setF((old) => ({ ...old, username: v }))}
                              maxLength={80}
                              placeholder={
                                activeHook?.discordName ||
                                activeHook?.name ||
                                'Default webhook name'
                              }
                            />
                            <Field
                              label="Webhook avatar URL (optional)"
                              value={f.avatar || ''}
                              onChangeText={(v) => setF((old) => ({ ...old, avatar: v }))}
                              autoCapitalize="none"
                              autoCorrect={false}
                              placeholder={
                                activeHook?.avatarUrl
                                  ? 'Using webhook Discord avatar'
                                  : 'https://...'
                              }
                            />
                          </View>
                        </View>
                      ) : null}
                    </View>
                  ) : null}
                </View>

                {/* 2. To: Destination Card */}
                <View style={{ marginBottom: 12, opacity: editing || isAttachParentExisting ? 0.55 : 1 }}>
                  <Pressable
                    disabled={!!editing || isAttachParentExisting}
                    onPress={() => setPickerModal('to')}
                    style={{
                      minHeight: 54,
                      borderRadius: RADIUS.card,
                      backgroundColor: colors.card,
                      borderWidth: 1,
                      borderColor: colors.border,
                      paddingHorizontal: 14,
                      paddingVertical: 10,
                      flexDirection: 'row',
                      alignItems: 'center',
                      gap: 10,
                    }}
                  >
                    <Text style={[styles.smallMedium, { color: colors.muted, width: 38 }]}>
                      To
                    </Text>
                    <Text
                      numberOfLines={1}
                      style={[
                        styles.medium,
                        {
                          flex: 1,
                          color:
                            channel || f.threadId || (f.threadName || '').trim()
                              ? colors.text
                              : colors.muted,
                        },
                      ]}
                    >
                      {collapsedToLabel}
                    </Text>
                    <Feather
                      name={editing || isAttachParentExisting ? 'lock' : 'chevron-down'}
                      size={16}
                      color={colors.muted}
                    />
                  </Pressable>

                </View>

                {/* Inline Reply Card (toggled from ··· Advanced Options) */}
                {canReply && replyOpen ? (
                  <View
                    style={[
                      styles.card,
                      {
                        borderColor: colors.accentBorder,
                        marginBottom: 12,
                      },
                    ]}
                  >
                    <View
                      style={{
                        flexDirection: 'row',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: 8,
                        marginBottom: 8,
                      }}
                    >
                      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flex: 1 }}>
                        <Feather name="corner-up-left" size={15} color={colors.accent} />
                        <Text style={[styles.medium, { color: colors.text }]}>
                          Reply to Message
                        </Text>
                      </View>
                      <IconButton
                        compact
                        icon="x"
                        accessibilityLabel="Dismiss reply"
                        onPress={() => {
                          easeLayout();
                          setF((old) => ({ ...old, replyTo: '' }));
                          setReplyOpen(false);
                        }}
                      />
                    </View>
                    <Field
                      label="Message link or Sent Message"
                      value={f.replyTo || ''}
                      onChangeText={(v) => {
                        setF((old) => ({ ...old, replyTo: v }));
                        const parsed = parseMessageRef(v);
                        if (parsed?.channelId) {
                          const hit = list.find((x) => x.id === parsed.channelId);
                          if (hit) {
                            if (hit.guildId) setGuildId(hit.guildId);
                            setChannel(hit.id);
                          }
                        }
                      }}
                      autoCapitalize="none"
                      autoCorrect={false}
                      placeholder="https://discord.com/channels/... or message ID"
                    />
                    <Button
                      compact
                      quiet
                      icon="refresh-cw"
                      title="Select from Sent Messages"
                      onPress={() => {
                        Keyboard.dismiss();
                        refreshSentPickerList();
                        setSentPickerTarget('reply');
                      }}
                      style={{ marginBottom: (f.replyTo || '').trim() ? 8 : 0 }}
                    />
                    {(f.replyTo || '').trim() ? (
                      <Text
                        style={[
                          styles.muted,
                          {
                            marginBottom: 0,
                            color: !replyParsed
                              ? colors.dangerText
                              : replyParsed.channelId &&
                                (f.threadId || channel) &&
                                replyParsed.channelId !== (f.threadId || channel)
                              ? colors.dangerText
                              : colors.accent,
                          },
                        ]}
                      >
                        {!replyParsed
                          ? 'Paste a valid Discord message link or 17–20 digit ID.'
                          : replyParsed.channelId &&
                            (f.threadId || channel) &&
                            replyParsed.channelId !== (f.threadId || channel)
                          ? 'Link is from a different channel — Discord requires replies in the same channel.'
                          : `Will reply to message ${replyParsed.messageId}`}
                      </Text>
                    ) : null}
                  </View>
                ) : null}

                {/* Attach Thread Mode Fields (replaces main message editor) */}
                {canAttachThread && attachThreadOpen ? (
                  <View
                    style={[
                      styles.card,
                      {
                        borderColor: colors.accentBorder,
                        marginBottom: 12,
                      },
                    ]}
                  >
                    <View
                      style={{
                        flexDirection: 'row',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: 8,
                        marginBottom: 10,
                      }}
                    >
                      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flex: 1 }}>
                        <Feather name="message-square" size={15} color={colors.accent} />
                        <Text style={[styles.medium, { color: colors.text }]}>
                          Attach Thread
                        </Text>
                      </View>
                      <IconButton
                        compact
                        icon="x"
                        accessibilityLabel="Close attach thread mode"
                        onPress={() => {
                          easeLayout();
                          setAttachThreadName('');
                          setAttachParentLink('');
                          setAttachParentSentId('');
                          setAttachParentSavedId('');
                          setAttachThreadSavedId('');
                          setAttachThreadOpen(false);
                        }}
                      />
                    </View>

                    <Field
                      label="Thread name"
                      value={attachThreadName}
                      onChangeText={setAttachThreadName}
                      maxLength={100}
                      placeholder="e.g. Discussion Thread"
                    />

                    {/* 1. Parent Message */}
                    <Text style={[styles.smallMedium, { color: colors.muted, marginBottom: 6 }]}>
                      {replyOpen ? 'Parent message (Saved Messages only)' : 'Parent message'}
                    </Text>
                    {replyOpen && !selectedAttachParentSaved ? (
                      <View style={{ marginBottom: 12 }}>
                        <Pressable
                          onPress={() => {
                            Keyboard.dismiss();
                            refreshSavedPickerList();
                            setSavedPickerTarget('parent');
                          }}
                          style={({ pressed }) => ({
                            minHeight: BTN_MEDIUM,
                            borderRadius: RADIUS.field,
                            borderWidth: 1,
                            borderColor: colors.border,
                            backgroundColor: pressed ? colors.hoverFill : colors.bg,
                            paddingHorizontal: 12,
                            paddingVertical: 8,
                            flexDirection: 'row',
                            alignItems: 'center',
                            justifyContent: 'space-between',
                            gap: 8,
                          })}
                        >
                          <Text numberOfLines={1} style={[styles.medium, { color: colors.muted, flex: 1 }]}>
                            Select from Saved Messages...
                          </Text>
                          <Feather name="chevron-down" size={15} color={colors.muted} />
                        </Pressable>
                      </View>
                    ) : selectedAttachParentSent || selectedAttachParentSaved ? (
                      <View style={{ marginBottom: 12 }}>
                        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                          <Pressable
                            onPress={() => {
                              Keyboard.dismiss();
                              if (selectedAttachParentSent) {
                                refreshSentPickerList();
                                setSentPickerTarget('parent');
                              } else {
                                refreshSavedPickerList();
                                setSavedPickerTarget('parent');
                              }
                            }}
                            style={({ pressed }) => ({
                              flex: 1,
                              minHeight: BTN_MEDIUM,
                              borderRadius: RADIUS.field,
                              borderWidth: 1,
                              borderColor: colors.accentBorder,
                              backgroundColor: pressed ? colors.hoverFill : colors.bg,
                              paddingHorizontal: 12,
                              paddingVertical: 8,
                              flexDirection: 'row',
                              alignItems: 'center',
                              justifyContent: 'space-between',
                              gap: 8,
                            })}
                          >
                            <View style={{ flex: 1 }}>
                              <Text numberOfLines={1} style={styles.medium}>
                                {selectedAttachParentSent
                                  ? selectedAttachParentSent.channelName || 'Sent Message'
                                  : selectedAttachParentSaved.title || 'Untitled Message'}
                              </Text>
                              <Text numberOfLines={1} style={[styles.small, { color: colors.muted }]}>
                                {selectedAttachParentSent
                                  ? selectedAttachParentSent.snippet || '(Attachment / Embed / Components)'
                                  : selectedAttachParentSaved.snippet || '(No text content)'}
                              </Text>
                            </View>
                            <View
                              style={{
                                paddingHorizontal: 8,
                                paddingVertical: 2,
                                borderRadius: RADIUS.pill,
                                backgroundColor: colors.accentSoft,
                                borderWidth: 1,
                                borderColor: colors.accentBorder,
                              }}
                            >
                              <Text style={[styles.smallMedium, { color: colors.accent }]}>
                                {selectedAttachParentSent ? 'Sent' : 'Saved'}
                              </Text>
                            </View>
                          </Pressable>
                          <IconButton
                            compact
                            icon="x"
                            accessibilityLabel="Clear parent message"
                            onPress={() => {
                              setAttachParentSentId('');
                              setAttachParentSavedId('');
                            }}
                          />
                        </View>
                        {selectedAttachParentSaved ? (
                          <Text style={[styles.small, { color: colors.muted, marginTop: 6 }]}>
                            {attachParentParts.length > 1
                              ? `Will send ${attachParentParts.length} parts first and attach thread to the last part.`
                              : 'Will send this saved message first, then attach the thread.'}
                          </Text>
                        ) : null}
                      </View>
                    ) : (
                      <View style={{ marginBottom: 12 }}>
                        <Field
                          value={attachParentLink}
                          onChangeText={(v) => {
                            setAttachParentLink(v);
                            const parsed = parseMessageRef(v);
                            if (parsed?.isLink && parsed.channelId && parsed.messageId) {
                              syncTargetFromChannel({
                                channelId: parsed.channelId,
                                guildId: parsed.guildId || '',
                              });
                            }
                          }}
                          autoCapitalize="none"
                          autoCorrect={false}
                          placeholder="Paste Discord message link..."
                        />
                        {attachParentLink.trim() && !attachParentLinkValid ? (
                          <Text style={[styles.small, { color: colors.dangerText, marginBottom: 8 }]}>
                            Paste a full Discord message link (Copy Message Link in Discord).
                          </Text>
                        ) : null}
                        <View style={{ flexDirection: 'row', gap: 8 }}>
                          <View style={{ flex: 1 }}>
                            <Button
                              compact
                              quiet
                              icon="refresh-cw"
                              title="Sent Message"
                              onPress={() => {
                                Keyboard.dismiss();
                                refreshSentPickerList();
                                setSentPickerTarget('parent');
                              }}
                              style={{ paddingHorizontal: 8 }}
                            />
                          </View>
                          <View style={{ flex: 1 }}>
                            <Button
                              compact
                              quiet
                              icon="bookmark"
                              title="Saved Message"
                              onPress={() => {
                                Keyboard.dismiss();
                                refreshSavedPickerList();
                                setSavedPickerTarget('parent');
                              }}
                              style={{ paddingHorizontal: 8 }}
                            />
                          </View>
                        </View>
                      </View>
                    )}

                    {/* 2. Starting Message (optional) */}
                    <Text style={[styles.smallMedium, { color: colors.muted, marginBottom: 6 }]}>
                      Starting message (optional)
                    </Text>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                      <Pressable
                        onPress={() => {
                          Keyboard.dismiss();
                          refreshSavedPickerList();
                          setSavedPickerTarget('first');
                        }}
                        style={({ pressed }) => ({
                          flex: 1,
                          minHeight: BTN_MEDIUM,
                          borderRadius: RADIUS.field,
                          borderWidth: 1,
                          borderColor: selectedAttachSaved ? colors.accentBorder : colors.border,
                          backgroundColor: pressed ? colors.hoverFill : colors.bg,
                          paddingHorizontal: 12,
                          paddingVertical: 8,
                          flexDirection: 'row',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          gap: 8,
                        })}
                      >
                        <View style={{ flex: 1 }}>
                          <Text
                            numberOfLines={1}
                            style={[
                              styles.medium,
                              { color: selectedAttachSaved ? colors.text : colors.muted },
                            ]}
                          >
                            {selectedAttachSaved
                              ? selectedAttachSaved.title || 'Untitled Message'
                              : 'Select from Saved Messages...'}
                          </Text>
                          {selectedAttachSaved?.snippet ? (
                            <Text numberOfLines={1} style={[styles.small, { color: colors.muted }]}>
                              {selectedAttachSaved.snippet}
                            </Text>
                          ) : null}
                        </View>
                        <Feather name="chevron-down" size={15} color={colors.muted} />
                      </Pressable>
                      {selectedAttachSaved ? (
                        <IconButton
                          compact
                          icon="x"
                          accessibilityLabel="Clear starting message"
                          onPress={() => setAttachThreadSavedId('')}
                        />
                      ) : null}
                    </View>
                    {selectedAttachSaved && attachFirstParts.length > 1 ? (
                      <Text style={[styles.small, { color: colors.muted, marginTop: 6 }]}>
                        Will auto-split into {attachFirstParts.length} parts inside the thread.
                      </Text>
                    ) : null}
                  </View>
                ) : null}

                {!attachThreadOpen ? (
                  <View>
                {/* 3. Message Card + Docked Toolbar */}
                {type !== 'Components' ? (
                  <View style={{ marginBottom: 12 }}>
                    <View
                      style={{
                        backgroundColor: colors.card,
                        borderRadius: RADIUS.card,
                        borderWidth: 1,
                        borderColor: colors.border,
                        overflow: 'hidden',
                      }}
                    >
                      <View
                        style={{
                          flexDirection: 'row',
                          justifyContent: 'space-between',
                          alignItems: 'center',
                          paddingHorizontal: 14,
                          paddingTop: 12,
                          paddingBottom: 4,
                        }}
                      >
                        <Text style={[styles.smallMedium, { color: colors.muted }]}>
                          {type === 'Embed' ? 'Message Content' : 'Message'}
                        </Text>
                        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                          {splitting && parts.length > 1 ? (
                            <Text style={[styles.smallMedium, { color: colors.muted }]}>
                              {parts.length} parts
                            </Text>
                          ) : null}
                          <CharCountdown length={mainText.length} limit={maxLimit} />
                        </View>
                      </View>

                      <SuggestTextInput
                        inputRef={msgInputRef}
                        allowTime
                        value={mainText}
                        onChangeText={setMainText}
                        onSelectionChange={(e) => {
                          const sel = e?.nativeEvent?.selection;
                          if (sel) selectionRef.current = sel;
                        }}
                        multiline
                        textAlignVertical="top"
                        placeholder="Write a message..."
                        placeholderTextColor={colors.muted}
                        style={{
                          fontFamily: FONT.regular,
                          fontSize: SIZE.body,
                          color: colors.text,
                          paddingHorizontal: 14,
                          paddingTop: 4,
                          paddingBottom: 12,
                          minHeight: 112,
                        }}
                      />

                      {toolbarItems.length > 0 ? (
                        <View
                          style={{
                            borderTopWidth: 1,
                            borderColor: colors.border,
                            backgroundColor: colors.cardAlt,
                            paddingVertical: 6,
                          }}
                        >
                          <ScrollView
                            horizontal
                            showsHorizontalScrollIndicator={false}
                            keyboardShouldPersistTaps="always"
                            contentContainerStyle={{
                              paddingHorizontal: 10,
                              gap: 4,
                              alignItems: 'center',
                            }}
                          >
                            {toolbarItems.map((tool) => {
                              if (tool.divider) {
                                return (
                                  <View
                                    key={tool.key}
                                    style={{
                                      width: 1,
                                      height: 18,
                                      backgroundColor: colors.border,
                                      marginHorizontal: 4,
                                    }}
                                  />
                                );
                              }
                              const isToggle = !!tool.isToggle;
                              const isActive = !!tool.active;
                              const isDisabled = !!tool.disabled;
                              const iconColor = isToggle
                                ? isActive
                                  ? colors.accent
                                  : colors.muted
                                : colors.text;
                              return (
                                <Pressable
                                  key={tool.key}
                                  accessibilityLabel={tool.name}
                                  disabled={isDisabled}
                                  onPress={tool.onPress}
                                  style={({ pressed }) => ({
                                    minWidth: BTN_SMALL,
                                    height: BTN_SMALL,
                                    paddingHorizontal: 8,
                                    borderRadius: RADIUS.pill,
                                    backgroundColor:
                                      isToggle && isActive
                                        ? colors.accentSoft
                                        : pressed
                                        ? colors.hoverFill
                                        : 'transparent',
                                    borderWidth: isToggle && isActive ? 1 : 0,
                                    borderColor: colors.accentBorder,
                                    opacity: isDisabled ? 0.35 : isToggle && !isActive ? 0.65 : 1,
                                    alignItems: 'center',
                                    justifyContent: 'center',
                                  })}
                                >
                                  {tool.icon ? (
                                    <Feather name={tool.icon} size={15} color={iconColor} />
                                  ) : (
                                    <Text
                                      style={{
                                        fontFamily: tool.medium ? FONT.medium : FONT.regular,
                                        fontStyle: tool.italic ? 'italic' : 'normal',
                                        textDecorationLine: tool.underline
                                          ? 'underline'
                                          : tool.strike
                                          ? 'line-through'
                                          : 'none',
                                        fontSize: SIZE.body,
                                        color: colors.text,
                                      }}
                                    >
                                      {tool.label}
                                    </Text>
                                  )}
                                </Pressable>
                              );
                            })}
                          </ScrollView>
                        </View>
                      ) : null}
                    </View>
                  </View>
                ) : null}

                {/* 4A. Collapsible Attachments Card */}
                <AttachmentsCard
                  files={files}
                  effectiveFiles={effectiveFiles}
                  onDiscord={onDiscord}
                  open={attachmentsOpen}
                  onToggleOpen={() => setAttachmentsOpen((v) => !v)}
                  onPickPhotos={pickPhotos}
                  onPickFiles={pickFiles}
                  onPasteImage={pasteFromClipboard}
                  onToggleSpoiler={toggleFileSpoiler}
                  onRemoveFile={removeFile}
                  onRemoveDiscordAttachment={removeAttachment}
                />

                {/* 4B. Embed & Components Mode Pills */}
                <View style={{ flexDirection: 'row', gap: 8, marginBottom: 12 }}>
                  <PressScale
                    containerStyle={{ flex: 1 }}
                    disabled={embedLocked}
                    onPress={() => selectComposeType(type === 'Embed' ? 'Plain' : 'Embed')}
                    style={[
                      styles.tile,
                      {
                        height: BTN_MEDIUM,
                        paddingHorizontal: 14,
                        justifyContent: 'center',
                        gap: 6,
                      },
                      type === 'Embed' && styles.tileActive,
                      embedLocked && styles.tileDisabled,
                    ]}
                  >
                    <Feather
                      name={type === 'Embed' ? 'check' : 'plus'}
                      size={15}
                      color={type === 'Embed' ? colors.accent : colors.muted}
                    />
                    <Text
                      numberOfLines={1}
                      style={[
                        styles.medium,
                        { color: type === 'Embed' ? colors.accent : colors.text },
                      ]}
                    >
                      Embed
                    </Text>
                  </PressScale>

                  <PressScale
                    containerStyle={{ flex: 1 }}
                    disabled={componentsLocked}
                    onPress={() =>
                      selectComposeType(type === 'Components' ? 'Plain' : 'Components')
                    }
                    style={[
                      styles.tile,
                      {
                        height: BTN_MEDIUM,
                        paddingHorizontal: 14,
                        justifyContent: 'center',
                        gap: 6,
                      },
                      type === 'Components' && styles.tileActive,
                      componentsLocked && styles.tileDisabled,
                    ]}
                  >
                    <Feather
                      name={type === 'Components' ? 'check' : 'plus'}
                      size={15}
                      color={type === 'Components' ? colors.accent : colors.muted}
                    />
                    <Text
                      numberOfLines={1}
                      style={[
                        styles.medium,
                        { color: type === 'Components' ? colors.accent : colors.text },
                      ]}
                    >
                      Components
                    </Text>
                  </PressScale>
                </View>

                {/* 5B. Inline Embeds Editor */}
                {type === 'Embed' ? (
                  <View style={{ marginBottom: 12 }}>
                    <View
                      style={{
                        flexDirection: 'row',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        marginBottom: 8,
                      }}
                    >
                      <Text style={styles.medium}>Embeds</Text>
                      <Pill icon="x" label="Remove" tone="danger" onPress={() => selectComposeType('Plain')} />
                    </View>
                    <Embeds
                      embeds={f.embeds || []}
                      onChange={(embeds) => setF((old) => ({ ...old, embeds }))}
                      files={effectiveFiles}
                      autoSplit={splitting}
                    />
                  </View>
                ) : null}

                {/* 5C. Inline Components V2 Editor */}
                {type === 'Components' ? (
                  <View style={{ marginBottom: 12 }}>
                    <View
                      style={{
                        flexDirection: 'row',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        marginBottom: 8,
                      }}
                    >
                      <Text style={styles.medium}>Components V2</Text>
                      {!componentsLocked && !isEditingV2 ? (
                        <Pill icon="x" label="Remove" tone="danger" onPress={() => selectComposeType('Plain')} />
                      ) : null}
                    </View>
                    <Blocks
                      blocks={f.blocks || []}
                      onChange={(blocks) => setF((old) => ({ ...old, blocks }))}
                      files={effectiveFiles}
                      emojis={emojis}
                      autoSplit={splitting}
                    />
                  </View>
                ) : null}
                  </View>
                ) : null}
              </View>
            ) : null}
          </SlideView>
        </ComposeScrollArea>

        <ComposeBottomBar />
        <SuggestionsPopup />

        <ActionSheetMenu
          visible={composeMenuOpen}
          title="Advanced Options"
          onClose={() => setComposeMenuOpen(false)}
          actions={[
            canReply
              ? {
                  key: 'toggle-reply',
                  icon: 'corner-up-left',
                  label: replyOpen ? 'Hide reply to message' : 'Reply to message',
                  tone: replyOpen ? 'accent' : 'default',
                  onPress: () => {
                    easeLayout();
                    if (replyOpen) {
                      setF((old) => ({ ...old, replyTo: '' }));
                      setReplyOpen(false);
                    } else {
                      refreshSentPickerList();
                      if (attachThreadOpen) {
                        const hadExistingParent = Boolean(
                          attachParentSentId || attachParentLink.trim()
                        );
                        if (hadExistingParent) {
                          setAttachParentSentId('');
                          setAttachParentLink('');
                          showToast(
                            'Parent Cleared',
                            'Only Saved Messages can be used as parent while Reply mode is active.',
                            'info'
                          );
                        } else {
                          showToast(
                            'Saved Parent Only',
                            'Parent message is restricted to Saved Messages while Reply mode is active.',
                            'info'
                          );
                        }
                      }
                      setReplyOpen(true);
                    }
                  },
                }
              : null,
            canAttachThread
              ? {
                  key: 'toggle-attach-thread',
                  icon: 'message-square',
                  label: attachThreadOpen ? 'Exit attach thread mode' : 'Attach thread',
                  tone: attachThreadOpen ? 'accent' : 'default',
                  onPress: () => {
                    easeLayout();
                    if (attachThreadOpen) {
                      setAttachThreadName('');
                      setAttachParentLink('');
                      setAttachParentSentId('');
                      setAttachParentSavedId('');
                      setAttachThreadSavedId('');
                      setAttachThreadOpen(false);
                    } else {
                      refreshSavedPickerList();
                      refreshSentPickerList();
                      if (replyOpen) {
                        showToast(
                          'Saved Parent Only',
                          'Reply applies to the Saved parent message before attaching the thread.',
                          'info'
                        );
                      }
                      setAttachThreadOpen(true);
                    }
                  },
                }
              : null,
            !editing
              ? {
                  key: 'edit-by-link',
                  icon: 'link',
                  label: 'Edit message by link',
                  onPress: () => {
                    setEditLinkDraft('');
                    setEditLinkModalOpen(true);
                  },
                }
              : null,
            !editing
              ? {
                  key: 'clear-draft',
                  icon: 'trash-2',
                  label: 'Clear draft',
                  tone: 'danger',
                  disabled:
                    !isDirty &&
                    !mainText.trim() &&
                    files.length === 0 &&
                    !attachThreadOpen,
                  onPress: () => {
                    showAlert('Clear draft?', 'Reset the current message fields and attachments?', [
                      { text: 'Cancel', style: 'cancel' },
                      {
                        text: 'Clear',
                        style: 'destructive',
                        onPress: () => {
                          clearDraft();
                          resetSession(null);
                        },
                      },
                    ]);
                  },
                }
              : null,
          ]}
        />
      </View>
    </SuggestionsProvider>
  );
}
