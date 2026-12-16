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
import * as ImagePicker from 'expo-image-picker';
import * as DocumentPicker from 'expo-document-picker';
import * as Clipboard from 'expo-clipboard';
import * as FileSystem from 'expo-file-system/legacy';
import {
  Text,
  View,
  Pressable,
  TextInput,
  ScrollView,
  Share,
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
} from './ui';
import {
  SuggestionsProvider,
  SuggestTextInput,
  SuggestionsPopup,
} from './suggestions';
import { Embeds, Blocks } from './editors';
import { makeIndex, toReadable, toRaw } from './mentions';
import { fromMessage, parseDiscohookJson } from './load';
import Preview from './preview';
import {
  SearchablePickerModal,
  DestinationThreePanelModal,
  getBots,
  getWebhooks,
  getDefaultSender,
  channelDisplay,
} from './windows';
import {
  discord,
  createThread,
  fetchSingleGuildData,
  buildMessage,
  buildMessages,
  checkParts,
  webhook,
  editBody,
  DEFAULT_SPLIT,
  DEFAULT_SUGGESTION_TYPES,
  DEFAULT_TOOLBAR_BUTTONS,
  DEFAULT_DELIVERY_OPTIONS,
  CACHE_MAX_AGE_MS,
  isCacheStale,
  HARD_LIMITS,
  MAX_SPLIT_PARTS,
  sleep,
  verifyWebhookUrl,
  webhookAvatarUrl,
} from './api';

const SENT_HISTORY_KEY = 'discord_desk_sent_history_v1';
const SAVED_MESSAGES_KEY = 'discord_desk_saved_messages_v1';
const DRAFT_KEY = 'discord_desk_draft_v1';
const MAX_SENT_HISTORY = 25;

const fmtNum = (n) => Number(n || 0).toLocaleString('en-US');
const botGuildCacheKey = (botId, guildId) => `guild_cache_${botId}_${guildId}`;

function sanitizeAttachmentName(rawName, fallback = 'file') {
  const base = String(rawName || '')
    .split(/[\\/]/)
    .pop()
    .trim()
    .replace(/\s+/g, '_');
  return base || fallback;
}

function dedupeAttachmentName(cleanName, usedNames) {
  if (!usedNames.has(cleanName)) {
    usedNames.add(cleanName);
    return cleanName;
  }
  const dot = cleanName.lastIndexOf('.');
  const stem = dot > 0 ? cleanName.slice(0, dot) : cleanName;
  const ext = dot > 0 ? cleanName.slice(dot) : '';
  let n = 2;
  let candidate = `${stem}_${n}${ext}`;
  while (usedNames.has(candidate)) {
    n += 1;
    candidate = `${stem}_${n}${ext}`;
  }
  usedNames.add(candidate);
  return candidate;
}

function defaultFormFromCfg(cfg) {
  return {
    body: '',
    above: '',
    embeds: [],
    blocks: [],
    threadId: '',
    threadName: '',
    silent: !!cfg.defaultSilent,
    noPreview: !!cfg.defaultNoPreview,
    spoilerImages: false,
    username: cfg.defaultWebhookName || '',
    avatar: cfg.defaultWebhookAvatar || '',
  };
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

export function ComposeProvider({ cfg, onSaveCfg, children }) {
  const { colors, styles } = useTheme();
  const bots = useMemo(() => getBots(cfg), [cfg]);
  const hooks = useMemo(() => getWebhooks(cfg), [cfg]);
  const cfgRef = useRef(cfg);
  cfgRef.current = cfg;
  const hooksRef = useRef(hooks);
  hooksRef.current = hooks;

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
  const [files, setFiles] = useState([]);
  const [mentions, setMentions] = useState(false);
  const [splitEnabled, setSplitEnabled] = useState(true);
  const [busy, setBusy] = useState(false);
  const [sendProgress, setSendProgress] = useState('');
  // Where a partly failed send stopped, so the next Send posts only the rest
  const resumeRef = useRef(null);

  const [editing, setEditing] = useState(null);
  const [savedTitle, setSavedTitle] = useState('');
  const [savedId, setSavedId] = useState('');

  const [hookOverridesOpen, setHookOverridesOpen] = useState(false);
  const [attachmentsOpen, setAttachmentsOpen] = useState(false);

  const [pickerModal, setPickerModal] = useState(null);
  const [attachSheetOpen, setAttachSheetOpen] = useState(false);
  const [saveModalOpen, setSaveModalOpen] = useState(false);
  const [saveNameDraft, setSaveNameDraft] = useState('');
  const [leaveAfterSave, setLeaveAfterSave] = useState(false);
  const onLeaveAfterSaveRef = useRef(null);
  const [newThreadModalOpen, setNewThreadModalOpen] = useState(false);
  const [threadNameDraft, setThreadNameDraft] = useState('');

  const [jsonText, setJsonText] = useState('');
  const [jsonUndoStack, setJsonUndoStack] = useState([]);
  const [jsonRedoStack, setJsonRedoStack] = useState([]);
  const [jsonBaseline, setJsonBaseline] = useState('');

  const [ready, setReady] = useState(false);
  const [baselineSnapshot, setBaselineSnapshot] = useState(null);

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
  const cacheBotToken = cacheBot?.token || '';
  const cacheBotServersKey = useMemo(
    () => JSON.stringify(cacheBot?.servers || []),
    [cacheBot?.servers]
  );

  useEffect(() => {
    let active = true;
    const targetBot = cacheBotId
      ? {
          id: cacheBotId,
          token: cacheBotToken,
          servers: JSON.parse(cacheBotServersKey),
        }
      : null;

    (async () => {
      await loadAddedServersCache(targetBot);
      if (!active || !targetBot?.token) return;
      for (const srv of targetBot.servers) {
        try {
          const raw = await Cache.getItem(botGuildCacheKey(targetBot.id, srv.id));
          const parsed = raw ? JSON.parse(raw) : null;
          if (!parsed || isCacheStale(parsed.time, CACHE_MAX_AGE_MS)) {
            const fresh = await fetchSingleGuildData(targetBot.token, srv);
            await Cache.setItem(botGuildCacheKey(targetBot.id, srv.id), JSON.stringify(fresh));
          }
        } catch {}
      }
      if (active) {
        await loadAddedServersCache(targetBot);
      }
    })();
    return () => {
      active = false;
    };
  }, [cacheBotId, cacheBotToken, cacheBotServersKey, loadAddedServersCache]);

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

  const autoAppliedChannelRef = useRef(false);

  const applyServerDefaultChannel = useCallback(
    (targetBot, targetGuildId, cachedItems) => {
      const srvObj = (targetBot?.servers || []).find((sItem) => sItem.id === targetGuildId);
      const defChId = srvObj?.defaultChannelId || '';
      if (!defChId) return false;
      const hit = (cachedItems || []).find((x) => x.id === defChId);
      if (hit?.isThread && hit.parentId) {
        setChannel(hit.parentId);
        setF((old) => ({ ...old, threadId: hit.id, threadName: '' }));
      } else {
        setChannel(defChId);
        setF((old) => ({ ...old, threadId: '', threadName: '' }));
      }
      autoAppliedChannelRef.current = true;
      return true;
    },
    []
  );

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
      applyServerDefaultChannel(activeBot, preferredServerId, list);
    } else if (!servers.some((srv) => srv.id === guildId)) {
      setGuildId(preferredServerId);
      if (!applyServerDefaultChannel(activeBot, preferredServerId, list)) {
        setChannel('');
      }
    } else if (!channel && !autoAppliedChannelRef.current) {
      applyServerDefaultChannel(activeBot, guildId, list);
    }
  }, [
    ready,
    editing,
    senderKind,
    activeBot,
    servers,
    guildId,
    channel,
    list,
    applyServerDefaultChannel,
  ]);

  // If cache finishes loading after guildId was set and defaultChannelId is a thread, upgrade channel -> parentId + threadId
  useEffect(() => {
    if (!ready || editing || senderKind !== 'bot' || !guildId || !channel || f.threadId) return;
    const hit = list.find((x) => x.id === channel);
    if (hit?.isThread && hit.parentId) {
      setChannel(hit.parentId);
      setF((old) => ({ ...old, threadId: hit.id, threadName: '' }));
    }
  }, [ready, editing, senderKind, guildId, channel, f.threadId, list]);

  const activeGuildId = useMemo(() => {
    if (guildId) return guildId;
    const chId = channel || activeHook?.channelId || '';
    if (!chId) return '';
    return list.find((x) => x.id === chId)?.guildId || '';
  }, [guildId, channel, activeHook, list]);

  const resetSession = useCallback(
    (initialLoad) => {
      resumeRef.current = null;
      autoAppliedChannelRef.current = !!initialLoad;
      setSavedId(initialLoad?.kind === 'saved' ? initialLoad.item.id : '');
      setMode('Normal');
      setSlideDir(0);
      setPickerModal(null);
      setAttachSheetOpen(false);
      setSaveModalOpen(false);
      setLeaveAfterSave(false);
      onLeaveAfterSaveRef.current = null;
      setNewThreadModalOpen(false);
      setHookOverridesOpen(false);
      setAttachmentsOpen(false);
      setBusy(false);
      setSendProgress('');
      setJsonText('');
      setJsonUndoStack([]);
      setJsonRedoStack([]);
      setJsonBaseline('');

      const defSender = getDefaultSender(cfg);

      if (!initialLoad) {
        setType('Plain');
        setF(defaultFormFromCfg(cfg));
        setFiles([]);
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
        }
      } else if (initialLoad.kind === 'saved') {
        const item = initialLoad.item;
        setType(item.type || 'Plain');
        setF({ ...defaultFormFromCfg(cfg), ...(item.f || {}) });
        setMentions(!!item.mentions);
        setSplitEnabled(!!item.splitEnabled);
        setSavedTitle(item.title || '');
        setEditing(null);
        setFiles([]);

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
      } else if (initialLoad.kind === 'editSent') {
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
        setSplitEnabled(false);
        setSavedTitle('');
        setFiles([]);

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
          setEditing({
            ...meta,
            hookUrl: matchedHook?.url || meta.hookUrl || '',
            parsedType: resolvedType,
          });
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
          setEditing({ ...meta, parsedType: resolvedType });
        }
      }
      setBaselineSnapshot(null);
      setReady(true);
    },
    [cfg, bots, hooks]
  );

  const formSnapshot = useMemo(
    () =>
      JSON.stringify({
        type,
        f,
        files: files.map((x) => `${x.id}:${x.spoiler ? 1 : 0}`),
        kept: editing?.attachments?.map((x) => x.id),
        mentions,
        splitEnabled,
        senderKind,
        botId,
        hookId,
        guildId,
        channel,
      }),
    [type, f, files, editing, mentions, splitEnabled, senderKind, botId, hookId, guildId, channel]
  );

  useEffect(() => {
    if (ready && baselineSnapshot === null) {
      setBaselineSnapshot(formSnapshot);
    }
  }, [ready, baselineSnapshot, formSnapshot]);

  const isDirty = ready && baselineSnapshot !== null && formSnapshot !== baselineSnapshot;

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
            // Counts as unsaved, so leaving still asks
            setBaselineSnapshot('');
          },
        },
      ]);
    } catch {}
  }, [clearDraft, resetSession]);

  useEffect(() => {
    if (!isDirty || editing || cfg.autoSaveDraft === false) return;
    const hasContent =
      !!(type === 'Embed' ? f.above : type === 'Plain' ? f.body : '')?.trim() ||
      (type === 'Embed' && hasEmbedContent(f)) ||
      (type === 'Components' && hasBlockContent(f));
    if (!hasContent) {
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
  }, [formSnapshot, isDirty, editing, savedId, savedTitle, cfg.autoSaveDraft, clearDraft]);

  const effectiveFiles = useMemo(
    () =>
      files.map((file) => {
        const cleanBase = sanitizeAttachmentName(file.name, 'file');
        const isSpoiler = !!(file.spoiler || f.spoilerImages) && file.isImage;
        if (isSpoiler) {
          const name = cleanBase.startsWith('SPOILER_')
            ? cleanBase
            : `SPOILER_${cleanBase}`;
          return { ...file, name, spoiler: true };
        }
        return { ...file, name: cleanBase, spoiler: false };
      }),
    [files, f.spoilerImages]
  );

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

  const maxSplitParts = MAX_SPLIT_PARTS;
  const maxLimit = splitting ? Math.min(maxSplitParts * 2000, HARD_LIMITS.maxTotalChars) : 2000;
  const mainText = type === 'Embed' ? f.above || '' : f.body || '';

  const parts = useMemo(
    () => buildMessages(type, f, mentions, effectiveFiles, splitOpts, emojis),
    [type, f, mentions, effectiveFiles, splitOpts, emojis]
  );
  const message =
    parts[0]?.message || buildMessage(type, f, mentions, effectiveFiles, emojis);

  const overCharLimit = mainText.length > maxLimit || (splitting && parts.length > maxSplitParts);

  const currentPayloadObject = useMemo(() => {
    const whole = buildMessage(type, f, mentions, effectiveFiles, emojis);
    if (senderKind === 'webhook' && (activeHook || editing?.hook)) {
      return {
        ...whole,
        ...(f.username ? { username: f.username } : {}),
        ...(f.avatar ? { avatar_url: f.avatar } : {}),
        ...(f.threadName ? { thread_name: f.threadName } : {}),
      };
    }
    return whole;
  }, [type, f, mentions, effectiveFiles, emojis, senderKind, activeHook, editing]);

  const enterJsonMode = (dir = 1) => {
    const formatted = JSON.stringify(currentPayloadObject, null, 2);
    setJsonText(formatted);
    setJsonBaseline(formatted);
    setJsonUndoStack([]);
    setJsonRedoStack([]);
    setSlideDir(dir);
    setMode('JSON');
  };

  const handleModeChange = (tab) => {
    if (tab === mode) return;
    Keyboard.dismiss();
    const dir = (TAB_ORDER[tab] ?? 0) >= (TAB_ORDER[mode] ?? 0) ? 1 : -1;
    if (tab === 'JSON') {
      enterJsonMode(dir);
    } else {
      setSlideDir(dir);
      setMode(tab);
    }
  };

  const handleJsonChange = (nextText) => {
    setJsonUndoStack((prev) => [...prev.slice(-39), jsonText]);
    setJsonRedoStack([]);
    setJsonText(nextText);
  };

  const handleJsonUndo = () => {
    if (!jsonUndoStack.length) return;
    const prev = jsonUndoStack[jsonUndoStack.length - 1];
    setJsonRedoStack((r) => [...r, jsonText]);
    setJsonUndoStack((u) => u.slice(0, -1));
    setJsonText(prev);
  };

  const handleJsonRedo = () => {
    if (!jsonRedoStack.length) return;
    const next = jsonRedoStack[jsonRedoStack.length - 1];
    setJsonUndoStack((u) => [...u, jsonText]);
    setJsonRedoStack((r) => r.slice(0, -1));
    setJsonText(next);
  };

  const jsonValid = useMemo(() => {
    if (!jsonText.trim()) return false;
    try {
      JSON.parse(jsonText);
      return true;
    } catch {
      return false;
    }
  }, [jsonText]);

  const applyJson = () => {
    try {
      const listParsed = parseDiscohookJson(jsonText);
      const first = listParsed[0];
      const converted = fromMessage(first);
      if (editing) {
        const wasV2 = editing.parsedType === 'Components';
        if (wasV2 && converted.type !== 'Components') {
          showAlert(
            'Cannot change mode',
            'Components V2 messages cannot be changed to Plain/Embed while editing.'
          );
          return;
        }
        if (!wasV2 && converted.type === 'Components') {
          showAlert(
            'Cannot change mode',
            'Existing messages cannot be converted to Components V2 while editing.'
          );
          return;
        }
      }
      setType(converted.type);
      setF((old) => ({
        ...old,
        ...converted.f,
        embeds: converted.f.embeds || [],
        blocks: converted.f.blocks || [],
      }));
      if (first.allowed_mentions && Array.isArray(first.allowed_mentions.parse)) {
        setMentions(first.allowed_mentions.parse.length > 0);
      }
      setJsonBaseline(jsonText);
      setJsonUndoStack([]);
      setJsonRedoStack([]);
      setSlideDir(-1);
      setMode('Normal');
      showAlert('JSON Applied', 'Message fields updated from JSON.');
    } catch (e) {
      showAlert('Invalid JSON', e.message);
    }
  };

  const handleJsonApply = () => {
    let count = 1;
    try {
      count = parseDiscohookJson(jsonText).length;
    } catch {}
    if (count < 2) return applyJson();
    showAlert(
      `${count} messages found`,
      'The editor holds one message. Applying keeps only the first.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Keep first only',
          style: 'destructive',
          onPress: () => applyJson(),
        },
      ]
    );
  };

  const handleJsonCancel = () => {
    Keyboard.dismiss();
    setJsonText(jsonBaseline);
    setJsonUndoStack([]);
    setJsonRedoStack([]);
    setSlideDir(-1);
    setMode('Normal');
  };

  const handleJsonExport = async () => {
    try {
      await Share.share({ message: jsonText });
    } catch (e) {
      showAlert('Export failed', e.message);
    }
  };

  const handleJsonImportFile = async () => {
    try {
      const res = await DocumentPicker.getDocumentAsync({
        type: ['application/json', 'text/json', 'text/plain', '*/*'],
        copyToCacheDirectory: true,
      });
      if (res.canceled || !res.assets?.length) return;
      const asset = res.assets[0];
      const raw = await FileSystem.readAsStringAsync(asset.uri, {
        encoding: FileSystem.EncodingType.UTF8,
      });
      if (!raw || !raw.trim()) {
        showAlert('Empty File', 'The selected JSON file is empty.');
        return;
      }
      const parsed = JSON.parse(raw);
      const formatted = JSON.stringify(parsed, null, 2);
      handleJsonChange(formatted);
    } catch (e) {
      if (e instanceof SyntaxError) {
        showAlert('Invalid JSON', 'The selected file does not contain valid JSON.');
      } else {
        showAlert('Import failed', e?.message || 'Could not read the selected JSON file.');
      }
    }
  };

  const handleSelectSender = async (compositeId) => {
    if (!compositeId || editing) return;
    const [kind, rawId] = compositeId.split(':');
    if (kind === 'bot') {
      const found = bots.find((b) => b.id === rawId);
      if (!found) return;
      easeLayout();
      autoAppliedChannelRef.current = false;
      setSenderKind('bot');
      setBotId(found.id);
      setHookId('');
      setHookOverridesOpen(false);
      setGuildId('');
      setChannel('');
      setF((old) => ({ ...old, threadId: '', threadName: '' }));
      return;
    }
    if (kind === 'webhook') {
      const found = hooks.find((h) => h.id === rawId);
      if (!found) return;
      easeLayout();
      setSenderKind('webhook');
      setHookId(found.id);
      setF((old) => ({ ...old, threadId: '', threadName: '' }));
      if (found.channelId) {
        setChannel(found.channelId);
        const hit = list.find((x) => x.id === found.channelId);
        setGuildId(hit?.guildId || '');
      } else {
        setChannel('');
        setGuildId('');
      }
      if (!found.channelId || !found.avatarUrl) {
        try {
          const info = await verifyWebhookUrl(found.url);
          const nextChannelId = info?.channel_id || found.channelId || '';
          const nextAvatarUrl = webhookAvatarUrl(info) || found.avatarUrl || '';
          const nextDiscordName = info?.name || found.discordName || '';
          if (nextChannelId && !found.channelId) {
            setChannel(nextChannelId);
            const hit = list.find((x) => x.id === nextChannelId);
            if (hit?.guildId) setGuildId(hit.guildId);
          }
          if (
            nextChannelId !== (found.channelId || '') ||
            nextAvatarUrl !== (found.avatarUrl || '') ||
            nextDiscordName !== (found.discordName || '')
          ) {
            const latestHooks = hooksRef.current || [];
            const updatedHooks = latestHooks.map((h) =>
              h.id === found.id
                ? {
                    ...h,
                    channelId: nextChannelId,
                    avatarUrl: nextAvatarUrl,
                    discordName: nextDiscordName,
                  }
                : h
            );
            onSaveCfg?.({ ...cfgRef.current, webhooks: updatedHooks }, { silent: true });
          }
        } catch {}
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
        setF((old) => ({ ...old, embeds: [], blocks: [] }));
      } else if (nextType === 'Embed') {
        setType('Embed');
        setF((old) => ({
          ...old,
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

  const pickPhotos = async () => {
    setAttachSheetOpen(false);
    const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!perm.granted) {
      showAlert('Permission Required', 'Allow photo library access to attach images.');
      return;
    }
    const res = await ImagePicker.launchImageLibraryAsync({
      allowsMultipleSelection: true,
      selectionLimit: Math.max(1, 10 - files.length),
      quality: compressPhotos ? 0.78 : 1,
    });
    if (res.canceled || !res.assets) return;
    easeLayout();
    setFiles((prev) => {
      const usedNames = new Set(prev.map((item) => sanitizeAttachmentName(item.name, 'file')));
      const next = res.assets.map((a, idx) => {
        const clean = sanitizeAttachmentName(
          a.fileName,
          `photo_${Date.now()}_${idx}.jpg`
        );
        return {
          id: `${Date.now()}-${idx}`,
          uri: a.uri,
          name: dedupeAttachmentName(clean, usedNames),
          mimeType: a.mimeType || 'image/jpeg',
          isImage: true,
          spoiler: false,
        };
      });
      return [...prev, ...next].slice(0, 10);
    });
    setAttachmentsOpen(true);
  };

  const pickFiles = async () => {
    setAttachSheetOpen(false);
    if (files.length >= 10) {
      showAlert('Attachment limit', 'You can attach up to 10 files per message.');
      return;
    }
    const res = await DocumentPicker.getDocumentAsync({ multiple: true });
    if (res.canceled || !res.assets) return;
    easeLayout();
    setFiles((prev) => {
      const usedNames = new Set(prev.map((item) => sanitizeAttachmentName(item.name, 'file')));
      const next = res.assets.map((a, idx) => {
        const clean = sanitizeAttachmentName(a.name, `file_${idx}`);
        return {
          id: `${Date.now()}-f-${idx}`,
          uri: a.uri,
          name: dedupeAttachmentName(clean, usedNames),
          mimeType: a.mimeType || 'application/octet-stream',
          isImage: (a.mimeType || '').startsWith('image/'),
          spoiler: false,
        };
      });
      return [...prev, ...next].slice(0, 10);
    });
    setAttachmentsOpen(true);
  };

  const pasteFromClipboard = async () => {
    if (files.length >= 10) {
      showAlert('Attachment limit', 'You can attach up to 10 files per message.');
      return;
    }
    try {
      const hasImage = await Clipboard.hasImageAsync();
      if (!hasImage) {
        showAlert('No image found', 'Copy an image or screenshot to your clipboard first.');
        return;
      }
      const img = await Clipboard.getImageAsync({ format: 'png' });
      if (!img?.data) {
        showAlert('No image found', 'Could not read an image from your clipboard.');
        return;
      }
      const base64 = img.data.replace(/^data:[^;]+;base64,/, '');
      const stamp = Date.now();
      const fileName = `clipboard_${stamp}.png`;
      const fileUri = `${FileSystem.cacheDirectory}${fileName}`;
      await FileSystem.writeAsStringAsync(fileUri, base64, {
        encoding: FileSystem.EncodingType.Base64,
      });
      easeLayout();
      setFiles((prev) => {
        const usedNames = new Set(prev.map((x) => sanitizeAttachmentName(x.name, 'file')));
        const item = {
          id: `${stamp}-clip`,
          uri: fileUri,
          name: dedupeAttachmentName(fileName, usedNames),
          mimeType: 'image/png',
          isImage: true,
          spoiler: false,
        };
        return [...prev, item].slice(0, 10);
      });
      setAttachmentsOpen(true);
    } catch (e) {
      showAlert('Paste failed', e?.message || 'Could not paste image from clipboard.');
    }
  };

  const toggleFileSpoiler = (id) => {
    setFiles((prev) =>
      prev.map((item) => (item.id === id ? { ...item, spoiler: !item.spoiler } : item))
    );
  };

  const removeAttachment = (id) => {
    easeLayout();
    setEditing((old) => ({
      ...old,
      attachments: old.attachments.filter((x) => x.id !== id),
      attachmentsChanged: true,
    }));
  };

  const removeFile = (id) => {
    easeLayout();
    setFiles((prev) => prev.filter((x) => x.id !== id));
  };

  const openSaveModal = (onLeave) => {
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
      // Same title updates the loaded entry; a new title saves a copy
      const original = existing.find((x) => x.id === savedId);
      const id = original?.title === title ? original.id : `${Date.now()}`;
      const others = existing.filter((x) => x.id !== id);
      const next = [{ id, ...fields }, ...others].slice(0, 50);

      const write = async () => {
        try {
          await Cache.setItem(SAVED_MESSAGES_KEY, JSON.stringify(next));
          clearDraft();
          setSavedId(id);
          setSavedTitle(title);
          setBaselineSnapshot(formSnapshot);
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

  const hasDestination = editing
    ? true
    : senderKind === 'webhook'
    ? !!activeHook
    : !!(activeBot && (channel || '').trim());
  const keptAttachments = editing?.attachments || [];
  const partsErr = checkParts(parts, effectiveFiles);
  const validationErr =
    keptAttachments.length + effectiveFiles.length > 10
      ? `This message already has ${keptAttachments.length} attachments. Discord allows 10 in total.`
      : keptAttachments.length && partsErr === 'Write a message or attach a file.'
      ? ''
      : partsErr;
  const canSend = !busy && hasDestination && !validationErr;
  // Resuming is only safe while the message, destination and split are unchanged
  const sendKey = JSON.stringify([formSnapshot, parts.length, cfg.split?.boundary, cfg.split?.label]);

  const performSend = async () => {
    if (!hasDestination) return;
    if (validationErr) {
      showAlert('Check message', validationErr);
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

    setBusy(true);
    const sentEntries = [];
    const resume = resumeRef.current?.key === sendKey ? resumeRef.current : null;
    const start = resume?.nextIndex || 0;
    let nextIndex = start;
    let createdThreadId = resume?.threadId || '';
    let createdNonForumThread = false;

    try {
      if (editing) {
        const body = editBody(
          parts[0].message,
          keptAttachments.map((x) => x.id),
          !!editing.attachmentsChanged
        );
        if (editing.hook) {
          await webhook(editing.hookUrl, {
            id: editing.id,
            body,
            method: 'PATCH',
            threadId: editing.threadId || undefined,
            files: parts[0].files,
          });
        } else {
          await discord(
            activeToken,
            `/channels/${editing.channel}/messages/${editing.id}`,
            body,
            'PATCH',
            parts[0].files
          );
        }
        resetSession(null);
        showAlert('Updated', 'Message updated on Discord.');
      } else {
        const newThreadName = (f.threadName || '').trim();
        const selectedCh = list.find((x) => x.id === channel);
        const isForum = selectedCh?.type === 15;
        const isAnnouncement = selectedCh?.type === 5;

        if (start === 0 && senderKind === 'bot' && newThreadName && !isForum) {
          setSendProgress('Creating thread...');
          const created = await createThread(activeToken, channel, {
            name: newThreadName,
            isForum: false,
            isAnnouncement,
          });
          createdThreadId = created?.id || '';
          createdNonForumThread = !!createdThreadId;
        }

        for (let i = start; i < parts.length; i += 1) {
          if (parts.length > 1) {
            setSendProgress(`Sending ${i + 1}/${parts.length}...`);
          }
          const part = parts[i];
          let res;
          if (senderKind === 'webhook' && activeHook) {
            const hookBody = {
              ...part.message,
              ...(f.username ? { username: f.username } : {}),
              ...(f.avatar ? { avatar_url: f.avatar } : {}),
              ...(i === 0 && newThreadName ? { thread_name: newThreadName } : {}),
            };
            res = await webhook(activeHook.url, {
              body: hookBody,
              method: 'POST',
              threadId:
                createdThreadId || (f.threadId || '').trim() || undefined,
              files: part.files,
            });
            if (i === 0 && newThreadName && res?.channel_id) {
              createdThreadId = res.channel_id;
            }
          } else if (i === 0 && newThreadName && isForum) {
            setSendProgress('Creating forum post...');
            const created = await createThread(activeToken, channel, {
              name: newThreadName,
              isForum: true,
              message: part.message,
              files: part.files,
            });
            createdThreadId = created?.id || '';
            res = {
              id: created?.message?.id || created?.id,
              channel_id: createdThreadId,
            };
          } else {
            const targetId = createdThreadId || (f.threadId || '').trim() || channel;
            res = await discord(
              activeToken,
              `/channels/${targetId}/messages`,
              part.message,
              'POST',
              part.files
            );
          }

          nextIndex = i + 1;

          if (res?.id) {
            const resolvedThreadId = createdThreadId || (f.threadId || '').trim() || '';
            const resolvedChannelId = res.channel_id || resolvedThreadId || channel;
            const resolvedSenderName =
              senderKind === 'webhook' && activeHook
                ? (f.username || '').trim() || activeHook.discordName || activeHook.name
                : activeBot?.name || 'Bot';
            sentEntries.push({
              id: res.id,
              channel: resolvedChannelId,
              guildId: activeGuildId,
              channelName: newThreadName
                ? `↳ ${newThreadName}`
                : channelDisplay(list, resolvedChannelId),
              senderKind,
              senderName: resolvedSenderName,
              botId: senderKind === 'bot' ? activeBot?.id || '' : '',
              hook: senderKind === 'webhook' && !!activeHook,
              hookId: activeHook?.id || '',
              threadId: resolvedThreadId,
              username: senderKind === 'webhook' ? (f.username || '').trim() : '',
              avatar: senderKind === 'webhook' ? (f.avatar || '').trim() : '',
              mentions,
              snippet: (
                part.message.content ||
                part.message.embeds?.[0]?.title ||
                part.message.embeds?.[0]?.description ||
                ''
              ).slice(0, 90),
              time: Date.now(),
            });
          }
          if (i < parts.length - 1) {
            await sleep(splitOpts.delayMs || 1200);
          }
        }

        resumeRef.current = null;
        clearDraft();
        setBaselineSnapshot(formSnapshot);
        showAlert(
          'Sent',
          parts.length > 1 ? `Sent in ${parts.length} parts.` : 'Message sent to Discord.'
        );
      }
    } catch (e) {
      if (createdNonForumThread && createdThreadId && nextIndex === 0) {
        await discord(activeToken, `/channels/${createdThreadId}`, undefined, 'DELETE').catch(
          () => {}
        );
      }
      if (nextIndex > 0) {
        resumeRef.current = {
          key: sendKey,
          nextIndex,
          total: parts.length,
          threadId: createdThreadId,
        };
        showAlert(
          'Partial send',
          `Sent ${nextIndex} of ${parts.length} parts before failing (${e.message}). Tap Send again to post the rest. Changing the message or leaving this screen starts over from part 1.`
        );
      } else {
        showAlert('Send failed', e.message);
      }
    } finally {
      if (sentEntries.length > 0) {
        try {
          const raw = await Cache.getItem(SENT_HISTORY_KEY);
          const prev = raw ? JSON.parse(raw) : [];
          const next = [...sentEntries, ...prev].slice(0, MAX_SENT_HISTORY);
          await Cache.setItem(SENT_HISTORY_KEY, JSON.stringify(next));
        } catch {}
      }
      setBusy(false);
      setSendProgress('');
    }
  };

  const handleSendPress = () => {
    const action = editing ? 'Update' : 'Send';
    const pending = editing ? null : resumeRef.current;
    showAlert(
      `${action} message?`,
      editing
        ? 'This replaces the message on Discord.'
        : pending?.key === sendKey
        ? `This posts the remaining ${pending.total - pending.nextIndex} of ${pending.total} parts.`
        : pending
        ? `${pending.nextIndex} parts from the failed send are already on Discord. The message has changed, so this posts it again from part 1.`
        : parts.length > 1
        ? `This posts ${parts.length} messages to Discord.`
        : 'This posts the message to Discord.',
      [
        { text: 'Cancel', style: 'cancel' },
        { text: action, onPress: performSend },
      ]
    );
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
        : 'Auto-detects channel on select',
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
    busy,
    sendProgress,
    activeGuildId,
    editing,
    savedTitle,
    hookOverridesOpen,
    setHookOverridesOpen,
    attachmentsOpen,
    setAttachmentsOpen,
    setPickerModal,
    setAttachSheetOpen,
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
    overCharLimit,
    handleModeChange,
    jsonText,
    jsonUndoStack,
    jsonRedoStack,
    jsonValid,
    handleJsonChange,
    handleJsonUndo,
    handleJsonRedo,
    handleJsonApply,
    handleJsonCancel,
    handleJsonExport,
    handleJsonImportFile,
    selectComposeType,
    pickPhotos,
    pickFiles,
    pasteFromClipboard,
    toggleFileSpoiler,
    removeFile,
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
        threadEmptyText="No active threads found."
        onSelectServer={(id) => {
          if (id !== guildId) {
            setGuildId(id);
            setF((old) => ({ ...old, threadId: '', threadName: '' }));
            if (!applyServerDefaultChannel(activeBot, id, list)) {
              setChannel('');
            }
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
        visible={attachSheetOpen}
        onClose={() => setAttachSheetOpen(false)}
        padding={20}
      >
        <View style={styles.card}>
          <Text style={[styles.title, { marginBottom: 4 }]}>Add Attachment</Text>
          <Text style={[styles.muted, { marginBottom: 12 }]}>
            Attach up to 10 photos or files ({files.length}/10 used)
          </Text>
          <View style={{ flexDirection: 'row', gap: 10, marginBottom: 10 }}>
            <View style={{ flex: 1 }}>
              <Button
                icon="image"
                title="Photos"
                disabled={files.length >= 10}
                onPress={pickPhotos}
              />
            </View>
            <View style={{ flex: 1 }}>
              <Button
                quiet
                icon="file"
                title="Files"
                disabled={files.length >= 10}
                onPress={pickFiles}
              />
            </View>
          </View>
          <Button quiet title="Cancel" onPress={() => setAttachSheetOpen(false)} />
        </View>
      </CenterModal>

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


    </ComposeContext.Provider>
  );
}

function JsonEditorPane() {
  const { colors, styles } = useTheme();
  const {
    jsonText,
    jsonUndoStack,
    jsonRedoStack,
    jsonValid,
    handleJsonChange,
    handleJsonUndo,
    handleJsonRedo,
    handleJsonApply,
    handleJsonCancel,
    handleJsonExport,
    handleJsonImportFile,
  } = useCompose();

  return (
    <View>
      <View
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'space-between',
          marginBottom: 10,
        }}
      >
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          <Text style={styles.medium}>JSON Payload</Text>
          <View
            style={{
              paddingHorizontal: 10,
              paddingVertical: 3,
              borderRadius: RADIUS.pill,
              backgroundColor: jsonValid ? colors.accentSoft : colors.dangerBg,
              borderWidth: 1,
              borderColor: jsonValid ? colors.accentBorder : colors.dangerBorder,
            }}
          >
            <Text
              style={[
                styles.smallMedium,
                { color: jsonValid ? colors.accent : colors.dangerText },
              ]}
            >
              {jsonValid ? 'Valid' : 'Syntax error'}
            </Text>
          </View>
        </View>

        <View style={{ flexDirection: 'row', gap: 8 }}>
          <IconButton
            compact
            icon="rotate-ccw"
            accessibilityLabel="Undo JSON edit"
            disabled={!jsonUndoStack.length}
            onPress={handleJsonUndo}
          />
          <IconButton
            compact
            icon="rotate-cw"
            accessibilityLabel="Redo JSON edit"
            disabled={!jsonRedoStack.length}
            onPress={handleJsonRedo}
          />
        </View>
      </View>

      <TextInput
        value={jsonText}
        onChangeText={handleJsonChange}
        multiline
        autoCapitalize="none"
        autoCorrect={false}
        textAlignVertical="top"
        style={{
          fontFamily: FONT.mono,
          fontSize: SIZE.small,
          color: colors.text,
          backgroundColor: colors.card,
          borderWidth: 1,
          borderColor: jsonValid ? colors.border : colors.dangerBorder,
          borderRadius: RADIUS.card,
          padding: 14,
          minHeight: 300,
          marginBottom: 14,
        }}
      />

      <View style={{ flexDirection: 'row', gap: 8, marginBottom: 16 }}>
        <View style={{ flex: 1 }}>
          <Button
            compact
            quiet
            title="Import"
            onPress={handleJsonImportFile}
            style={{ paddingHorizontal: 6 }}
          />
        </View>
        <View style={{ flex: 1 }}>
          <Button
            compact
            quiet
            title="Export"
            onPress={handleJsonExport}
            style={{ paddingHorizontal: 6 }}
          />
        </View>
        <View style={{ flex: 1 }}>
          <Button
            compact
            title="Apply"
            disabled={!jsonValid}
            onPress={handleJsonApply}
            style={{ paddingHorizontal: 6 }}
          />
        </View>
        <View style={{ flex: 1 }}>
          <Button
            compact
            quiet
            title="Cancel"
            onPress={handleJsonCancel}
            style={{ paddingHorizontal: 6 }}
          />
        </View>
      </View>
    </View>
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
    busy,
    sendProgress,
    editing,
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
        <View style={{ flex: 1 }}>
          <Button
            quiet
            title="Save"
            disabled={!!validationErr}
            onPress={() => openSaveModal(null)}
          />
        </View>
        <View style={{ flex: 1 }}>
          <Button
            title={busy ? sendProgress || 'Sending...' : editing ? 'Update' : 'Send'}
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
    savedTitle,
    hookOverridesOpen,
    setHookOverridesOpen,
    attachmentsOpen,
    setAttachmentsOpen,
    setPickerModal,
    setAttachSheetOpen,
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
    overCharLimit,
    handleModeChange,
    selectComposeType,
    pasteFromClipboard,
    toggleFileSpoiler,
    removeFile,
    removeAttachment,
    openSaveModal,
    collapsedToLabel,
  } = useCompose();

  const lastLoadKeyRef = useRef(null);
  const allowLeaveRef = useRef(false);
  const msgInputRef = useRef(null);
  const selectionRef = useRef({ start: 0, end: 0 });
  const loadKey = route?.params?.loadKey ?? 'default';

  const [toolToast, setToolToast] = useState(null);
  const [toolPositions, setToolPositions] = useState({});
  const [toolbarScrollX, setToolbarScrollX] = useState(0);
  const toastTimerRef = useRef(null);

  useEffect(
    () => () => {
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    },
    []
  );

  const showToolToast = (key, label) => {
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    setToolToast({ key, label });
    toastTimerRef.current = setTimeout(() => {
      setToolToast(null);
    }, 1500);
  };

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
  }, [navigation, isDirty, openSaveModal]);

  const setMainText = (val) => {
    setF((old) => (type === 'Embed' ? { ...old, above: val } : { ...old, body: val }));
  };

  const applyFormatWrap = (prefix, suffix, placeholder) => {
    const { shown, map } = toReadable(mainText, suggestIndex);
    const len = shown.length;
    const selStart = Math.max(0, Math.min(len, selectionRef.current.start ?? len));
    const selEnd = Math.max(selStart, Math.min(len, selectionRef.current.end ?? selStart));
    const selected = shown.slice(selStart, selEnd);
    const wrapped = selected
      ? `${prefix}${selected}${suffix}`
      : `${prefix}${placeholder}${suffix}`;
    const nextShown = `${shown.slice(0, selStart)}${wrapped}${shown.slice(selEnd)}`;
    setMainText(toRaw(nextShown, map));
    msgInputRef.current?.focus();
  };

  const applyLinePrefix = (prefix, placeholder) => {
    const { shown, map } = toReadable(mainText, suggestIndex);
    const len = shown.length;
    const selStart = Math.max(0, Math.min(len, selectionRef.current.start ?? len));
    const selEnd = Math.max(selStart, Math.min(len, selectionRef.current.end ?? selStart));
    const selected = shown.slice(selStart, selEnd);
    const needsNewline = selStart > 0 && shown[selStart - 1] !== '\n';
    const inserted = `${needsNewline ? '\n' : ''}${prefix}${selected || placeholder}`;
    const nextShown = `${shown.slice(0, selStart)}${inserted}${shown.slice(selEnd)}`;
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

  const headerTitle = editing ? 'Editing Message' : savedTitle || 'New Message';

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

  const toolbarItems = [
    ...formatGroup,
    ...(formatGroup.length && quickSuggestGroup.length ? [{ divider: true, key: 'div-1' }] : []),
    ...quickSuggestGroup,
    ...((formatGroup.length || quickSuggestGroup.length) && deliveryGroup.length
      ? [{ divider: true, key: 'div-2' }]
      : []),
    ...deliveryGroup,
  ];

  // Components V2 files belong to their blocks, so they aren't listed here
  const onDiscord = type === 'Components' ? [] : editing?.attachments || [];

  const activeToastPos = toolToast ? toolPositions[toolToast.key] : null;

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
        <ScreenHeader title={headerTitle} onBack={() => navigation.goBack()} />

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

        <ComposeScrollArea>
          <SlideView transitionKey={mode} direction={slideDir} duration={MOTION.open}>
            {mode === 'JSON' ? <JsonEditorPane /> : null}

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
                    isWebhookSender
                      ? {
                          isWebhook: true,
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
                <View style={{ marginBottom: 12, opacity: editing ? 0.55 : 1 }}>
                  <Pressable
                    disabled={!!editing}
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
                      name={editing ? 'lock' : 'chevron-down'}
                      size={16}
                      color={colors.muted}
                    />
                  </Pressable>
                </View>

                {/* 3. Message Card + Docked Toolbar */}
                {type !== 'Components' ? (
                  <View style={{ marginBottom: 12, position: 'relative', zIndex: 5 }}>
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
                            onScroll={(e) => setToolbarScrollX(e.nativeEvent.contentOffset.x)}
                            scrollEventThrottle={16}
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
                                  disabled={isDisabled}
                                  onLayout={(e) => {
                                    const { x, width } = e.nativeEvent.layout;
                                    setToolPositions((prev) => {
                                      const cur = prev[tool.key];
                                      if (cur && cur.x === x && cur.width === width) return prev;
                                      return { ...prev, [tool.key]: { x, width } };
                                    });
                                  }}
                                  onPress={tool.onPress}
                                  onLongPress={() => showToolToast(tool.key, tool.name)}
                                  delayLongPress={260}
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

                    {toolToast && activeToastPos ? (
                      <View
                        pointerEvents="none"
                        style={{
                          position: 'absolute',
                          bottom: '100%',
                          marginBottom: 6,
                          left: Math.max(
                            8,
                            activeToastPos.x + activeToastPos.width / 2 - toolbarScrollX - 44
                          ),
                          backgroundColor: colors.toastBg,
                          borderWidth: 1,
                          borderColor: colors.accentBorder,
                          paddingHorizontal: 12,
                          paddingVertical: 4,
                          borderRadius: RADIUS.pill,
                          elevation: 8,
                        }}
                      >
                        <Text style={[styles.smallMedium, { color: colors.text }]}>
                          {toolToast.label}
                        </Text>
                      </View>
                    ) : null}
                  </View>
                ) : null}

                {/* 4A. Collapsible Attachments Card */}
                <View
                  style={{
                    marginBottom: 12,
                    backgroundColor: colors.card,
                    borderWidth: 1,
                    borderColor:
                      files.length > 0 || attachmentsOpen
                        ? colors.accentBorder
                        : colors.border,
                    borderRadius: attachmentsOpen ? RADIUS.card : RADIUS.pill,
                    overflow: 'hidden',
                  }}
                >
                  <Pressable
                    onPress={() => {
                      easeLayout();
                      setAttachmentsOpen((v) => !v);
                    }}
                    style={({ pressed }) => ({
                      flexDirection: 'row',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      paddingHorizontal: 14,
                      height: BTN_MEDIUM,
                      backgroundColor: pressed ? colors.cardAlt : 'transparent',
                    })}
                  >
                    <Text
                      numberOfLines={1}
                      style={[
                        styles.medium,
                        { color: files.length > 0 ? colors.accent : colors.text },
                      ]}
                    >
                      Attachments ({files.length + onDiscord.length}/10)
                    </Text>
                    <Feather
                      name={attachmentsOpen ? 'minus' : 'plus'}
                      size={15}
                      color={
                        attachmentsOpen || files.length > 0 ? colors.accent : colors.muted
                      }
                    />
                  </Pressable>

                  {attachmentsOpen ? (
                    <View>
                      <View style={styles.divider} />
                      <View style={{ paddingHorizontal: 14, paddingVertical: 10 }}>
                        {onDiscord.map((file) => (
                          <View
                            key={file.id}
                            style={{
                              flexDirection: 'row',
                              alignItems: 'center',
                              gap: 8,
                              paddingVertical: 8,
                            }}
                          >
                            <Text numberOfLines={1} style={[styles.small, { flex: 1 }]}>
                              {file.filename} (on Discord)
                            </Text>
                            <Pill
                              icon="x"
                              accessibilityLabel={`Remove ${file.filename}`}
                              onPress={() => removeAttachment(file.id)}
                            />
                          </View>
                        ))}

                        {effectiveFiles.length > 0 ? (
                          <View style={{ marginBottom: 10 }}>
                            {effectiveFiles.map((file, fIdx) => (
                              <View
                                key={file.id}
                                style={{
                                  flexDirection: 'row',
                                  alignItems: 'center',
                                  justifyContent: 'space-between',
                                  gap: 8,
                                  paddingVertical: 8,
                                  borderTopWidth: fIdx === 0 ? 0 : 1,
                                  borderColor: colors.border,
                                }}
                              >
                                <Text numberOfLines={1} style={[styles.small, { flex: 1 }]}>
                                  {fIdx + 1}. {file.name}
                                </Text>
                                <Pill
                                  label="Spoiler"
                                  tone={file.spoiler ? 'accent' : 'neutral'}
                                  accessibilityLabel="Mark as spoiler"
                                  onPress={() => toggleFileSpoiler(file.id)}
                                />
                                <Pill
                                  icon="x"
                                  accessibilityLabel="Remove attachment"
                                  onPress={() => removeFile(file.id)}
                                />
                              </View>
                            ))}
                          </View>
                        ) : null}

                        <View style={{ flexDirection: 'row', gap: 8 }}>
                          <View style={{ flex: 1 }}>
                            <Button
                              compact
                              quiet
                              title="Add Files"
                              disabled={files.length >= 10}
                              onPress={() => setAttachSheetOpen(true)}
                            />
                          </View>
                          <View style={{ flex: 1 }}>
                            <Button
                              compact
                              quiet
                              title="Paste Image"
                              disabled={files.length >= 10}
                              onPress={pasteFromClipboard}
                            />
                          </View>
                        </View>
                      </View>
                    </View>
                  ) : null}
                </View>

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
          </SlideView>
        </ComposeScrollArea>

        <ComposeBottomBar />
        <SuggestionsPopup />
      </View>
    </SuggestionsProvider>
  );
}
