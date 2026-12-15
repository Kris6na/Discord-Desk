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
  Alert,
  Switch,
  Pressable,
  TextInput,
  ScrollView,
  Image,
  Share,
  Keyboard,
} from 'react-native';
import { Feather } from '@expo/vector-icons';
import {
  Field,
  Button,
  IconButton,
  PressScale,
  SegmentedTabs,
  SlideView,
  CenterModal,
  FocusScrollView,
  useKeyboardHeight,
  easeLayout,
  MOTION,
  s,
  c,
  FONT,
  SIZE,
  BTN_HEIGHT,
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
  fetchGuildsList,
  fetchSingleGuildData,
  buildMessage,
  buildMessages,
  checkParts,
  webhook,
  editBody,
  isWebhook,
  DEFAULT_CFG,
  DEFAULT_SPLIT,
  DEFAULT_SUGGESTION_TYPES,
  DEFAULT_TOOLBAR_BUTTONS,
  DEFAULT_DELIVERY_OPTIONS,
  CACHE_MAX_AGE_MS,
  isCacheStale,
  HARD_LIMITS,
  MAX_SPLIT_PARTS,
  sleep,
  verifyBotToken,
  verifyWebhookUrl,
  botPrefix,
  botAvatarUrl,
  webhookAvatarUrl,
} from './api';

const SENT_HISTORY_KEY = 'discord_desk_sent_history_v1';
const SAVED_MESSAGES_KEY = 'discord_desk_saved_messages_v1';
const MAX_SENT_HISTORY = 25;

const fmtNum = (n) => Number(n || 0).toLocaleString('en-US');
const botGuildCacheKey = (botId, guildId) => `guild_cache_${botId}_${guildId}`;
const legacyBotCacheKey = (token) => `channels_bot_${botPrefix(token)}`;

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

function buildSettingsState(src) {
  const bots = getBots(src).map((b) => ({
    ...b,
    servers: Array.isArray(b.servers) ? b.servers : [],
  }));
  const hooks = getWebhooks(src);
  const def = getDefaultSender({ ...src, bots, webhooks: hooks });
  return {
    ...DEFAULT_CFG,
    ...src,
    bots,
    token: bots[0]?.token || src.token || '',
    webhooks: hooks,
    webhook: hooks[0]?.url || '',
    defaultSender: def,
    suggestionsEnabled: src.suggestionsEnabled !== false,
    suggestionTypes: { ...DEFAULT_SUGGESTION_TYPES, ...(src.suggestionTypes || {}) },
    toolbarEnabled: src.toolbarEnabled !== false,
    toolbarButtons: { ...DEFAULT_TOOLBAR_BUTTONS, ...(src.toolbarButtons || {}) },
    deliveryOptionsEnabled: src.deliveryOptionsEnabled !== false,
    deliveryOptions: { ...DEFAULT_DELIVERY_OPTIONS, ...(src.deliveryOptions || {}) },
    attachmentImagePickerEnabled: src.attachmentImagePickerEnabled !== false,
    compressPhotos: src.compressPhotos !== false,
    split: { ...DEFAULT_SPLIT, ...(src.split || {}), maxParts: MAX_SPLIT_PARTS },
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

function AvatarBadge({ uri, fallback, icon, size = 28, accent = false }) {
  const valid = typeof uri === 'string' && /^https?:\/\/\S+$/.test(uri.trim());
  if (valid) {
    return (
      <Image
        source={{ uri: uri.trim() }}
        style={{ width: size, height: size, borderRadius: size / 2 }}
      />
    );
  }
  return (
    <View
      style={{
        width: size,
        height: size,
        borderRadius: size / 2,
        backgroundColor: accent ? '#132927' : c.cardAlt,
        alignItems: 'center',
        justifyContent: 'center',
      }}
    >
      {icon ? (
        <Feather name={icon} size={Math.round(size * 0.5)} color={accent ? c.accent : c.muted} />
      ) : (
        <Text
          style={{
            fontFamily: FONT.medium,
            fontSize: Math.round(size * 0.46),
            color: accent ? c.accent : c.text,
          }}
        >
          {(fallback || '?')[0].toUpperCase()}
        </Text>
      )}
    </View>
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
  const bots = useMemo(() => getBots(cfg), [cfg]);
  const hooks = useMemo(() => getWebhooks(cfg), [cfg]);
  const { keyboardVisible } = useKeyboardHeight();

  const [type, setType] = useState('Plain');
  const [mode, setMode] = useState('Normal'); // 'Normal' | 'JSON' | 'Preview'
  const [slideDir, setSlideDir] = useState(0);

  // Sender state: 'bot' | 'webhook'
  const [senderKind, setSenderKind] = useState('bot');
  const [botId, setBotId] = useState('');
  const [hookId, setHookId] = useState('');

  // Cascading destination state: Server -> Channel -> Thread
  const [guildId, setGuildId] = useState('');
  const [channel, setChannel] = useState('');

  // Cached data for the active bot's added servers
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

  const [editing, setEditing] = useState(null);
  const [savedTitle, setSavedTitle] = useState('');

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
  const [importModalOpen, setImportModalOpen] = useState(false);
  const [importDraft, setImportDraft] = useState('');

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
  const attachmentImagePickerEnabled = cfg.attachmentImagePickerEnabled !== false;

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

  // Only load cached data for servers explicitly added under this bot in Credentials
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

    let legacyPayload = null;
    try {
      const tok = (targetBot.token || '').trim();
      if (tok) {
        const rawLeg = await Cache.getItem(legacyBotCacheKey(tok));
        if (rawLeg) legacyPayload = JSON.parse(rawLeg);
      }
    } catch {}

    for (const srv of addedServers) {
      try {
        let raw = await Cache.getItem(botGuildCacheKey(targetBot.id, srv.id));
        let parsed = raw ? JSON.parse(raw) : null;
        if (!parsed && legacyPayload) {
          parsed = {
            list: (legacyPayload.list || []).filter((x) => x.guildId === srv.id),
            roles: (legacyPayload.roles || []).filter((x) => x.guildId === srv.id),
            members: (legacyPayload.members || []).filter((x) => x.guildId === srv.id),
            emojis: (legacyPayload.emojis || []).filter((x) => x.guildId === srv.id),
          };
        }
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

  useEffect(() => {
    let active = true;
    (async () => {
      await loadAddedServersCache(cacheBot);
      if (!active || !cacheBot?.token) return;
      const addedServers = Array.isArray(cacheBot.servers) ? cacheBot.servers : [];
      for (const srv of addedServers) {
        try {
          const raw = await Cache.getItem(botGuildCacheKey(cacheBot.id, srv.id));
          const parsed = raw ? JSON.parse(raw) : null;
          if (!parsed || isCacheStale(parsed.time, CACHE_MAX_AGE_MS)) {
            const fresh = await fetchSingleGuildData(cacheBot.token, srv);
            await Cache.setItem(botGuildCacheKey(cacheBot.id, srv.id), JSON.stringify(fresh));
          }
        } catch {}
      }
      if (active) {
        await loadAddedServersCache(cacheBot);
      }
    })();
    return () => {
      active = false;
    };
  }, [cacheBot, loadAddedServersCache]);

  // Servers available in Compose come strictly from the bot's added servers in Credentials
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
    if (servers.length === 1 && guildId !== servers[0].id) {
      setGuildId(servers[0].id);
    } else if (guildId && !servers.some((srv) => srv.id === guildId)) {
      setGuildId('');
      setChannel('');
    }
  }, [ready, editing, senderKind, servers, guildId, channel]);

  const activeGuildId = useMemo(() => {
    if (guildId) return guildId;
    const chId = channel || activeHook?.channelId || '';
    if (!chId) return '';
    return list.find((x) => x.id === chId)?.guildId || '';
  }, [guildId, channel, activeHook, list]);

  const resetSession = useCallback(
    (initialLoad) => {
      setMode('Normal');
      setSlideDir(0);
      setPickerModal(null);
      setAttachSheetOpen(false);
      setSaveModalOpen(false);
      setLeaveAfterSave(false);
      onLeaveAfterSaveRef.current = null;
      setNewThreadModalOpen(false);
      setImportModalOpen(false);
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
        }
        setEditing({ ...meta, parsedType: resolvedType });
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
        mentions,
        splitEnabled,
        senderKind,
        botId,
        hookId,
        guildId,
        channel,
      }),
    [type, f, files, mentions, splitEnabled, senderKind, botId, hookId, guildId, channel]
  );

  useEffect(() => {
    if (ready && baselineSnapshot === null) {
      setBaselineSnapshot(formSnapshot);
    }
  }, [ready, baselineSnapshot, formSnapshot]);

  const isDirty = ready && baselineSnapshot !== null && formSnapshot !== baselineSnapshot;

  const effectiveFiles = useMemo(
    () =>
      files.map((file) => {
        const isSpoiler = !!(file.spoiler || f.spoilerImages) && file.isImage;
        if (isSpoiler) {
          const name = file.name.startsWith('SPOILER_')
            ? file.name
            : `SPOILER_${file.name}`;
          return { ...file, name, spoiler: true };
        }
        return { ...file, spoiler: false };
      }),
    [files, f.spoilerImages]
  );

  const plainSplitEnabled = cfg.split?.enabled !== false;
  const splitting = (type === 'Plain' ? plainSplitEnabled && splitEnabled : splitEnabled) && !editing;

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

  const handleJsonImportApply = () => {
    if (!importDraft.trim()) return;
    try {
      const parsed = JSON.parse(importDraft);
      const formatted = JSON.stringify(parsed, null, 2);
      handleJsonChange(formatted);
      setImportDraft('');
      setImportModalOpen(false);
    } catch {
      showAlert('Invalid JSON', 'Check for missing brackets or quotes.');
    }
  };

  const handleSelectSender = async (compositeId) => {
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
            const updatedHooks = hooks.map((h) =>
              h.id === found.id
                ? {
                    ...h,
                    channelId: nextChannelId,
                    avatarUrl: nextAvatarUrl,
                    discordName: nextDiscordName,
                  }
                : h
            );
            onSaveCfg?.({ ...cfg, webhooks: updatedHooks }, { silent: true });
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
    const next = res.assets.map((a, idx) => ({
      id: `${Date.now()}-${idx}`,
      uri: a.uri,
      name: a.fileName || `photo_${Date.now()}_${idx}.jpg`,
      mimeType: a.mimeType || 'image/jpeg',
      isImage: true,
      spoiler: false,
    }));
    easeLayout();
    setFiles((prev) => [...prev, ...next].slice(0, 10));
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
    const next = res.assets.map((a, idx) => ({
      id: `${Date.now()}-f-${idx}`,
      uri: a.uri,
      name: a.name || `file_${idx}`,
      mimeType: a.mimeType || 'application/octet-stream',
      isImage: (a.mimeType || '').startsWith('image/'),
      spoiler: false,
    }));
    easeLayout();
    setFiles((prev) => [...prev, ...next].slice(0, 10));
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
      const item = {
        id: `${stamp}-clip`,
        uri: fileUri,
        name: fileName,
        mimeType: 'image/png',
        isImage: true,
        spoiler: false,
      };
      easeLayout();
      setFiles((prev) => [...prev, item].slice(0, 10));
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
    const entry = {
      id: `${Date.now()}`,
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
      const next = [entry, ...existing].slice(0, 50);
      await Cache.setItem(SAVED_MESSAGES_KEY, JSON.stringify(next));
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

  const hasDestination = editing
    ? true
    : senderKind === 'webhook'
    ? !!activeHook
    : !!(activeBot && (channel || '').trim());
  const validationErr = checkParts(parts, effectiveFiles);
  const canSend = !busy && hasDestination && !validationErr;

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
    try {
      const sentEntries = [];
      if (editing) {
        const body = editBody(parts[0].message);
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
        setBaselineSnapshot(formSnapshot);
        showAlert('Updated', 'Message updated on Discord.');
        setEditing(null);
      } else {
        const newThreadName = (f.threadName || '').trim();
        const selectedCh = list.find((x) => x.id === channel);
        const isForum = selectedCh?.type === 15;
        const isAnnouncement = selectedCh?.type === 5;
        let createdThreadId = '';

        if (senderKind === 'bot' && newThreadName && !isForum) {
          setSendProgress('Creating thread...');
          const created = await createThread(activeToken, channel, {
            name: newThreadName,
            isForum: false,
            isAnnouncement,
          });
          createdThreadId = created?.id || '';
        }

        for (let i = 0; i < parts.length; i += 1) {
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
              hookUrl: activeHook?.url || '',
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

        if (sentEntries.length) {
          const raw = await Cache.getItem(SENT_HISTORY_KEY);
          const prev = raw ? JSON.parse(raw) : [];
          const next = [...sentEntries, ...prev].slice(0, MAX_SENT_HISTORY);
          await Cache.setItem(SENT_HISTORY_KEY, JSON.stringify(next));
        }
        setBaselineSnapshot(formSnapshot);
        showAlert(
          'Sent',
          parts.length > 1 ? `Sent in ${parts.length} parts.` : 'Message sent to Discord.'
        );
      }
    } catch (e) {
      showAlert('Send failed', e.message);
    } finally {
      setBusy(false);
      setSendProgress('');
    }
  };

  const handleSendPress = () => {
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
      group: 'Bots',
      icon: 'cpu',
      avatarUrl: b.avatarUrl || '',
      name: b.name || b.discordName || 'Bot',
      badge: def?.kind === 'bot' && def.id === b.id ? 'Default' : '',
      subtitle: b.discordName ? `@${b.discordName}` : 'Discord Bot',
    }));
    const hookItems = hooks.map((h) => ({
      id: `webhook:${h.id}`,
      group: 'Webhooks',
      icon: 'link',
      avatarUrl: h.avatarUrl || '',
      name: h.name || h.discordName || 'Webhook',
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
    attachmentImagePickerEnabled,
    isDirty,
    resetSession,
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
    setImportDraft,
    setImportModalOpen,
    selectComposeType,
    pickPhotos,
    pickFiles,
    pasteFromClipboard,
    toggleFileSpoiler,
    removeFile,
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
            setChannel('');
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
        visible={attachSheetOpen}
        onClose={() => setAttachSheetOpen(false)}
        padding={20}
      >
        <View style={s.card}>
          <Text style={[s.title, { marginBottom: 4 }]}>Add Attachment</Text>
          <Text style={[s.muted, { marginBottom: 12 }]}>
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
        <View style={s.card}>
          <Text style={[s.title, { marginBottom: 10 }]}>New Thread</Text>
          <Field
            label="Thread name"
            value={threadNameDraft}
            onChangeText={setThreadNameDraft}
            maxLength={100}
            placeholder="e.g. Patch Notes Discussion"
          />
          <Text style={[s.muted, { marginBottom: 10 }]}>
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
        <View style={s.card}>
          <Text style={[s.title, { marginBottom: 10 }]}>Save Message</Text>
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
        visible={importModalOpen}
        onClose={() => setImportModalOpen(false)}
        padding={20}
      >
        <View style={s.card}>
          <Text style={[s.title, { marginBottom: 8 }]}>Import JSON</Text>
          <Text style={s.muted}>JSON</Text>
          <TextInput
            value={importDraft}
            onChangeText={setImportDraft}
            multiline
            autoCapitalize="none"
            autoCorrect={false}
            textAlignVertical="top"
            placeholder='{"content": "Hello"}'
            placeholderTextColor={c.muted}
            style={[s.input, { fontFamily: FONT.mono, fontSize: SIZE.small, minHeight: 160 }]}
          />
          <View style={{ flexDirection: 'row', gap: 10 }}>
            <View style={{ flex: 1 }}>
              <Button quiet title="Cancel" onPress={() => setImportModalOpen(false)} />
            </View>
            <View style={{ flex: 1 }}>
              <Button title="Load JSON" onPress={handleJsonImportApply} />
            </View>
          </View>
        </View>
      </CenterModal>
    </ComposeContext.Provider>
  );
}

function JsonEditorPane() {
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
    setImportDraft,
    setImportModalOpen,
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
          <Text style={s.medium}>JSON Payload</Text>
          <View
            style={{
              paddingHorizontal: 10,
              paddingVertical: 3,
              borderRadius: 999,
              backgroundColor: jsonValid ? '#132927' : c.dangerBg,
            }}
          >
            <Text
              style={[
                s.smallMedium,
                { color: jsonValid ? c.accent : '#FF9E9E' },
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
          color: c.text,
          backgroundColor: c.card,
          borderWidth: jsonValid ? 0 : 1,
          borderColor: c.danger,
          borderRadius: 16,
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
            onPress={() => {
              setImportDraft('');
              setImportModalOpen(true);
            }}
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
            <Text style={[s.muted, { color: '#FF9E9E', marginBottom: 8 }]}>
              {missingText}
            </Text>
          ) : validationErr ? (
            <Text style={[s.muted, { color: '#FF9E9E', marginBottom: 8 }]}>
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
          borderColor: c.border,
        }}
      >
        <View style={{ flex: 1 }}>
          <Button quiet title="Save" onPress={() => openSaveModal(null)} />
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
    splitEnabled,
    setSplitEnabled,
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
    attachmentImagePickerEnabled,
    isDirty,
    resetSession,
    splitting,
    maxLimit,
    mainText,
    parts,
    message,
    overCharLimit,
    handleModeChange,
    selectComposeType,
    pickPhotos,
    pickFiles,
    pasteFromClipboard,
    toggleFileSpoiler,
    removeFile,
    openSaveModal,
    selectedServerLabel,
    selectedChannelLabel,
    selectedThreadLabel,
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
    }
  }, [loadKey, route?.params?.initialLoad, resetSession]);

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
  const splitLocked = !!editing;
  const silentLocked = !!editing;
  const noPreviewLocked = type !== 'Plain';
  const noPreviewActive = !noPreviewLocked && !!f.noPreview;

  const formatGroup = toolbarEnabled
    ? [
        toolbarButtons.bold !== false && {
          key: 'bold',
          name: 'Bold',
          label: 'B',
          bold: true,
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
          bold: true,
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

  const showAttachmentsCard = files.length > 0 || attachmentsOpen;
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
        {/* Fixed Top Bar */}
        <View style={{ paddingHorizontal: 18, paddingTop: 4 }}>
          <View
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 8,
              marginBottom: 8,
            }}
          >
            <Pressable
              onPress={() => navigation.goBack()}
              style={{
                height: BTN_HEIGHT,
                paddingRight: 10,
                flexDirection: 'row',
                alignItems: 'center',
                gap: 6,
              }}
            >
              <Feather name="chevron-left" size={20} color={c.accent} />
              <Text style={[s.medium, { color: c.accent }]}>Back</Text>
            </Pressable>

            <Text numberOfLines={1} style={[s.title, { flex: 1, textAlign: 'center' }]}>
              {headerTitle}
            </Text>

            <View style={{ width: 64 }} />
          </View>

          <SegmentedTabs
            options={[{ value: 'Normal', label: 'Editor' }, { value: 'JSON', label: 'JSON' }, { value: 'Preview', label: 'Preview' }]}
            value={mode}
            onChange={handleModeChange}
            height={40}
            fontSize={SIZE.body}
            style={{ marginBottom: 14 }}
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
                {/* 1. From: Sender Card (Bots & Webhooks) */}
                <View style={{ marginBottom: 12, opacity: editing ? 0.55 : 1 }}>
                  <Pressable
                    disabled={!!editing}
                    onPress={() => setPickerModal('from')}
                    style={{
                      minHeight: 54,
                      borderRadius: 16,
                      backgroundColor: c.card,
                      paddingHorizontal: 14,
                      paddingVertical: 10,
                      flexDirection: 'row',
                      alignItems: 'center',
                      gap: 10,
                    }}
                  >
                    <Text style={[s.smallMedium, { color: c.muted, width: 38 }]}>From</Text>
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
                          s.medium,
                          { color: activeBot || activeHook || editing ? c.text : c.muted },
                        ]}
                      >
                        {senderDisplayName}
                      </Text>
                    </View>
                    {senderBadge ? (
                      <View
                        style={{
                          paddingHorizontal: 9,
                          paddingVertical: 3,
                          borderRadius: 999,
                          backgroundColor: c.cardAlt,
                        }}
                      >
                        <Text style={[s.smallMedium, { color: c.muted }]}>{senderBadge}</Text>
                      </View>
                    ) : null}
                    <Feather
                      name={editing ? 'lock' : 'chevron-down'}
                      size={16}
                      color={c.muted}
                    />
                  </Pressable>

                  {isWebhookSender && !editing ? (
                    <View style={{ marginTop: 8 }}>
                      <Pressable
                        onPress={() => {
                          easeLayout();
                          setHookOverridesOpen((v) => !v);
                        }}
                        style={{
                          flexDirection: 'row',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          paddingHorizontal: 14,
                          paddingVertical: 9,
                          borderRadius: 999,
                          backgroundColor:
                            hookOverridesOpen ||
                            (f.username || '').trim() ||
                            (f.avatar || '').trim()
                              ? '#132927'
                              : c.card,
                        }}
                      >
                        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                          <Feather name="sliders" size={13} color={c.accent} />
                          <Text style={s.smallMedium}>
                            {(f.username || '').trim()
                              ? `Posting as "${f.username.trim()}"`
                              : 'Customize webhook name & avatar'}
                          </Text>
                        </View>
                        <Feather
                          name={hookOverridesOpen ? 'chevron-up' : 'chevron-down'}
                          size={14}
                          color={c.muted}
                        />
                      </Pressable>

                      {hookOverridesOpen ? (
                        <View style={[s.card, { marginTop: 8, marginBottom: 0 }]}>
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
                      ) : null}
                    </View>
                  ) : null}
                </View>

                {/* 2. To: Compact Row Matching From Height */}
                <View style={{ marginBottom: 12, opacity: editing ? 0.55 : 1 }}>
                  <Pressable
                    disabled={!!editing}
                    onPress={() => setPickerModal('to')}
                    style={{
                      minHeight: 54,
                      borderRadius: 16,
                      backgroundColor: c.card,
                      paddingHorizontal: 14,
                      paddingVertical: 10,
                      flexDirection: 'row',
                      alignItems: 'center',
                      gap: 10,
                    }}
                  >
                    <Text style={[s.smallMedium, { color: c.muted, width: 38 }]}>To</Text>
                    <Text
                      numberOfLines={1}
                      style={[
                        s.medium,
                        {
                          flex: 1,
                          color:
                            channel || f.threadId || (f.threadName || '').trim()
                              ? c.text
                              : c.muted,
                        },
                      ]}
                    >
                      {collapsedToLabel}
                    </Text>
                    <Feather
                      name={editing ? 'lock' : 'chevron-down'}
                      size={16}
                      color={c.muted}
                    />
                  </Pressable>
                </View>

                {/* 3. Message Card + Docked 1-Row Tool Strip with Mentions, Silent & No Preview */}
                {type !== 'Components' ? (
                  <View style={{ marginBottom: 12, position: 'relative', zIndex: 5 }}>
                    <View
                      style={{
                        backgroundColor: c.card,
                        borderRadius: 16,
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
                        <Text style={[s.smallMedium, { color: c.muted }]}>
                          {type === 'Embed' ? 'Message Content' : 'Message'}
                        </Text>
                        <Text
                          style={[
                            s.smallMedium,
                            { color: overCharLimit ? '#FF9E9E' : c.muted },
                          ]}
                        >
                          {fmtNum(mainText.length)} / {fmtNum(maxLimit)}
                          {splitting
                            ? ` · ${parts.length} ${parts.length === 1 ? 'part' : 'parts'}`
                            : ''}
                        </Text>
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
                        placeholderTextColor={c.muted}
                        style={{
                          fontFamily: FONT.regular,
                          fontSize: SIZE.body,
                          color: c.text,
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
                          borderColor: c.border,
                          backgroundColor: c.cardAlt,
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
                                    backgroundColor: c.border,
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
                                ? c.accent
                                : c.muted
                              : c.text;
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
                                  minWidth: 34,
                                  height: 32,
                                  paddingHorizontal: 8,
                                  borderRadius: 999,
                                  backgroundColor:
                                    isToggle && isActive
                                      ? '#132927'
                                      : pressed
                                      ? '#1A242B'
                                      : 'transparent',
                                  borderWidth: isToggle && isActive ? 1 : 0,
                                  borderColor: c.accent,
                                  opacity: isDisabled ? 0.35 : isToggle && !isActive ? 0.55 : 1,
                                  alignItems: 'center',
                                  justifyContent: 'center',
                                })}
                              >
                                {tool.icon ? (
                                  <Feather name={tool.icon} size={15} color={iconColor} />
                                ) : (
                                  <Text
                                    style={{
                                      fontFamily: tool.bold ? FONT.medium : FONT.regular,
                                      fontWeight: tool.bold ? '700' : '400',
                                      fontStyle: tool.italic ? 'italic' : 'normal',
                                      textDecorationLine: tool.underline ? 'underline' : tool.strike ? 'line-through' : 'none',
                                      fontSize: 13,
                                      color: c.text,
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

                    {/* Quick Toast Under Long-Pressed Toolbar Icon */}
                    {toolToast && activeToastPos ? (
                      <View
                        pointerEvents="none"
                        style={{
                          position: 'absolute',
                          top: '100%',
                          marginTop: 6,
                          left: Math.max(
                            8,
                            activeToastPos.x + activeToastPos.width / 2 - toolbarScrollX - 44
                          ),
                          backgroundColor: c.cardAlt,
                          borderWidth: 1,
                          borderColor: c.border,
                          paddingHorizontal: 10,
                          paddingVertical: 4,
                          borderRadius: 999,
                          elevation: 6,
                        }}
                      >
                        <Text style={[s.smallMedium, { color: c.text }]}>
                          {toolToast.label}
                        </Text>
                      </View>
                    ) : null}
                  </View>
                ) : null}

                {/* 4A. Collapsible Attachments Section Above Embed & Components */}
                <View
                  style={{
                    marginBottom: 12,
                    backgroundColor: c.card,
                    borderWidth: 1,
                    borderColor: files.length > 0 || attachmentsOpen ? c.accent : c.border,
                    borderRadius: 14,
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
                      minHeight: 44,
                      backgroundColor: pressed ? c.cardAlt : 'transparent',
                    })}
                  >
                    <Text
                      numberOfLines={1}
                      style={[
                        s.medium,
                        { color: files.length > 0 ? c.accent : c.text },
                      ]}
                    >
                      Attachments ({files.length}/10)
                    </Text>
                    <Feather
                      name={attachmentsOpen ? 'minus' : 'plus'}
                      size={16}
                      color={attachmentsOpen || files.length > 0 ? c.accent : c.muted}
                    />
                  </Pressable>

                  {attachmentsOpen ? (
                    <View>
                      <View style={s.divider} />
                      <View style={{ paddingHorizontal: 14, paddingVertical: 10 }}>
                        {files.length > 0 ? (
                          <View style={{ marginBottom: 10 }}>
                            {files.map((file, fIdx) => (
                              <View
                                key={file.id}
                                style={{
                                  flexDirection: 'row',
                                  alignItems: 'center',
                                  justifyContent: 'space-between',
                                  gap: 8,
                                  paddingVertical: 8,
                                  borderTopWidth: fIdx === 0 ? 0 : 1,
                                  borderColor: c.border,
                                }}
                              >
                                <Text numberOfLines={1} style={[s.small, { flex: 1 }]}>
                                  {fIdx + 1}. {file.name}
                                </Text>
                                <Pressable
                                  accessibilityLabel="Mark as spoiler"
                                  onPress={() => toggleFileSpoiler(file.id)}
                                  hitSlop={6}
                                  style={{
                                    paddingHorizontal: 9,
                                    paddingVertical: 4,
                                    borderRadius: 8,
                                    backgroundColor: file.spoiler ? '#132927' : c.cardAlt,
                                    borderWidth: 1,
                                    borderColor: file.spoiler ? c.accent : c.border,
                                  }}
                                >
                                  <Text
                                    style={[
                                      s.smallMedium,
                                      { color: file.spoiler ? c.accent : c.muted },
                                    ]}
                                  >
                                    Spoiler
                                  </Text>
                                </Pressable>
                                <Pressable
                                  accessibilityLabel="Remove attachment"
                                  onPress={() => removeFile(file.id)}
                                  hitSlop={6}
                                  style={{
                                    width: 28,
                                    height: 28,
                                    borderRadius: 8,
                                    backgroundColor: c.cardAlt,
                                    borderWidth: 1,
                                    borderColor: c.border,
                                    alignItems: 'center',
                                    justifyContent: 'center',
                                  }}
                                >
                                  <Feather name="x" size={14} color={c.muted} />
                                </Pressable>
                              </View>
                            ))}
                          </View>
                        ) : null}

                        <View style={{ flexDirection: 'row', gap: 8 }}>
                          <View style={{ flex: 1 }}>
                            <Button
                              compact
                              quiet
                              title="Browse Files"
                              disabled={files.length >= 10}
                              onPress={pickFiles}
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

                {/* 4B. Embed & Components Controls */}
                <View style={{ flexDirection: 'row', gap: 8, marginBottom: 12 }}>
                  <PressScale
                    containerStyle={{ flex: 1 }}
                    disabled={embedLocked}
                    onPress={() => selectComposeType(type === 'Embed' ? 'Plain' : 'Embed')}
                    style={[
                      s.tile,
                      {
                        height: 40,
                        paddingHorizontal: 10,
                        justifyContent: 'center',
                        gap: 5,
                      },
                      type === 'Embed' && s.tileActive,
                      embedLocked && s.tileDisabled,
                    ]}
                  >
                    <Feather
                      name={type === 'Embed' ? 'check' : 'plus'}
                      size={14}
                      color={type === 'Embed' ? c.accent : c.muted}
                    />
                    <Text
                      numberOfLines={1}
                      style={[
                        s.smallMedium,
                        { color: type === 'Embed' ? c.accent : c.text },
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
                      s.tile,
                      {
                        height: 40,
                        paddingHorizontal: 10,
                        justifyContent: 'center',
                        gap: 5,
                      },
                      type === 'Components' && s.tileActive,
                      componentsLocked && s.tileDisabled,
                    ]}
                  >
                    <Feather
                      name={type === 'Components' ? 'check' : 'plus'}
                      size={14}
                      color={type === 'Components' ? c.accent : c.muted}
                    />
                    <Text
                      numberOfLines={1}
                      style={[
                        s.smallMedium,
                        { color: type === 'Components' ? c.accent : c.text },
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
                      <Text style={s.medium}>Embeds</Text>
                      <Pressable
                        onPress={() => selectComposeType('Plain')}
                        style={{
                          flexDirection: 'row',
                          alignItems: 'center',
                          gap: 4,
                          paddingHorizontal: 10,
                          paddingVertical: 5,
                          borderRadius: 999,
                          backgroundColor: c.dangerBg,
                        }}
                      >
                        <Feather name="x" size={13} color="#FF9E9E" />
                        <Text style={[s.smallMedium, { color: '#FF9E9E' }]}>Remove</Text>
                      </Pressable>
                    </View>
                    <Embeds
                      embeds={f.embeds || []}
                      onChange={(embeds) => setF((old) => ({ ...old, embeds }))}
                      files={effectiveFiles}
                      autoSplit={splitting}
                      showImagePicker={attachmentImagePickerEnabled}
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
                      <Text style={s.medium}>Components V2</Text>
                      {!componentsLocked && !isEditingV2 ? (
                        <Pressable
                          onPress={() => selectComposeType('Plain')}
                          style={{
                            flexDirection: 'row',
                            alignItems: 'center',
                            gap: 4,
                            paddingHorizontal: 10,
                            paddingVertical: 5,
                            borderRadius: 999,
                            backgroundColor: c.dangerBg,
                          }}
                        >
                          <Feather name="x" size={13} color="#FF9E9E" />
                          <Text style={[s.smallMedium, { color: '#FF9E9E' }]}>Remove</Text>
                        </Pressable>
                      ) : null}
                    </View>
                    <Blocks
                      blocks={f.blocks || []}
                      onChange={(blocks) => setF((old) => ({ ...old, blocks }))}
                      files={effectiveFiles}
                      autoSplit={splitting}
                      showImagePicker={attachmentImagePickerEnabled}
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

export function Credentials({ cfg, save, navigation }) {
  const [tab, setTab] = useState('Bots');
  const [d, setD] = useState(() => buildSettingsState(cfg));
  const [expandedBots, setExpandedBots] = useState({});
  const [menuTarget, setMenuTarget] = useState(null); // { kind: 'bot' | 'webhook', item, isDef }

  const [addBotOpen, setAddBotOpen] = useState(false);
  const [botNickname, setBotNickname] = useState('');
  const [botTokenDraft, setBotTokenDraft] = useState('');
  const [addingBot, setAddingBot] = useState(false);

  const [loadingGuildsBotId, setLoadingGuildsBotId] = useState('');
  const [guildPickerBot, setGuildPickerBot] = useState(null);
  const [availableGuilds, setAvailableGuilds] = useState([]);
  const [fetchingKey, setFetchingKey] = useState('');
  const [guildStats, setGuildStats] = useState({});

  const [addHookOpen, setAddHookOpen] = useState(false);
  const [hookName, setHookName] = useState('');
  const [hookUrl, setHookUrl] = useState('');
  const [addingHook, setAddingHook] = useState(false);

  // Load cached counts for each bot's added servers
  useEffect(() => {
    let cancelled = false;
    (async () => {
      const nextStats = {};
      for (const b of d.bots || []) {
        for (const srv of b.servers || []) {
          const key = `${b.id}:${srv.id}`;
          try {
            const raw = await Cache.getItem(botGuildCacheKey(b.id, srv.id));
            if (raw) {
              const parsed = JSON.parse(raw);
              nextStats[key] = {
                channels: (parsed.list || []).length,
                syncedAt: parsed.time || null,
              };
            }
          } catch {}
        }
      }
      if (!cancelled) setGuildStats(nextStats);
    })();
    return () => {
      cancelled = true;
    };
  }, [d.bots]);

  const persistBotsAndDefault = async (nextBots, nextDefault, successMsg = '') => {
    const cleaned = {
      ...d,
      bots: nextBots,
      token:
        (nextDefault?.kind === 'bot'
          ? nextBots.find((b) => b.id === nextDefault.id)?.token
          : '') ||
        nextBots[0]?.token ||
        '',
      defaultSender: nextDefault,
    };
    setD(cleaned);
    await save?.(cleaned, { silent: !successMsg });
    if (successMsg) showAlert('Updated', successMsg);
  };

  const persistHooksAndDefault = async (nextHooks, nextDefault) => {
    const cleaned = {
      ...d,
      webhooks: nextHooks,
      webhook: nextHooks[0]?.url || '',
      defaultSender: nextDefault,
    };
    setD(cleaned);
    await save?.(cleaned, { silent: true });
  };

  const addBot = async () => {
    const cleanToken = botTokenDraft.trim();
    if (!cleanToken) {
      showAlert('Bot Token Required', 'Enter a Discord bot token to continue.');
      return;
    }
    if ((d.bots || []).some((b) => (b.token || '').trim() === cleanToken)) {
      showAlert('Bot Already Added', 'This bot is already in your list.');
      return;
    }
    setAddingBot(true);
    try {
      const info = await verifyBotToken(cleanToken);
      const discordName = info?.username || '';
      const resolvedName =
        botNickname.trim() || info?.global_name || discordName || 'Discord Bot';
      const avatarUrl = botAvatarUrl(info);
      const newId = info?.id ? `${info.id}-${Date.now()}` : `${Date.now()}`;
      const newBot = {
        id: newId,
        name: resolvedName,
        discordName,
        avatarUrl,
        servers: [],
        token: cleanToken,
      };
      easeLayout();
      const nextBots = [...(d.bots || []), newBot];
      const nextDefault = d.defaultSender || { kind: 'bot', id: newId };
      setBotNickname('');
      setBotTokenDraft('');
      setAddBotOpen(false);
      await persistBotsAndDefault(nextBots, nextDefault);
    } catch (e) {
      showAlert('Invalid bot token', e.message);
    } finally {
      setAddingBot(false);
    }
  };

  const removeBot = (botItem) => {
    showAlert(
      'Remove bot?',
      `Remove "${botItem.name}" and clear its cached servers?`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Remove',
          style: 'destructive',
          onPress: async () => {
            for (const srv of botItem.servers || []) {
              await Cache.removeItem(botGuildCacheKey(botItem.id, srv.id)).catch(() => {});
            }
            easeLayout();
            const nextBots = (d.bots || []).filter((b) => b.id !== botItem.id);
            let nextDefault = d.defaultSender;
            if (nextDefault?.kind === 'bot' && nextDefault.id === botItem.id) {
              nextDefault = nextBots[0]
                ? { kind: 'bot', id: nextBots[0].id }
                : (d.webhooks || [])[0]
                ? { kind: 'webhook', id: d.webhooks[0].id }
                : null;
            }
            await persistBotsAndDefault(nextBots, nextDefault);
          },
        },
      ]
    );
  };

  // Fetch accessible servers on demand when tapping Select Server
  const openSelectServer = async (botItem) => {
    if (!botItem?.token) return;
    setLoadingGuildsBotId(botItem.id);
    try {
      const guilds = await fetchGuildsList(botItem.token);
      setAvailableGuilds(guilds);
      setGuildPickerBot(botItem);
    } catch (e) {
      showAlert('Could not load servers', e.message);
    } finally {
      setLoadingGuildsBotId('');
    }
  };

  const handlePickGuildToAdd = async (pickedGuildId) => {
    if (!pickedGuildId || !guildPickerBot) return;
    const gObj = availableGuilds.find((g) => g.id === pickedGuildId);
    if (!gObj) return;

    const currentServers = Array.isArray(guildPickerBot.servers)
      ? guildPickerBot.servers
      : [];
    if (currentServers.some((sItem) => sItem.id === gObj.id)) {
      setExpandedBots((prev) => ({ ...prev, [guildPickerBot.id]: true }));
      return;
    }

    easeLayout();
    const nextBots = (d.bots || []).map((b) =>
      b.id === guildPickerBot.id
        ? {
            ...b,
            servers: [...currentServers, { id: gObj.id, name: gObj.name, icon: gObj.icon || '' }],
          }
        : b
    );
    setExpandedBots((prev) => ({ ...prev, [guildPickerBot.id]: true }));
    await persistBotsAndDefault(nextBots, d.defaultSender);
  };

  const runFetchGuildCache = async (botItem, srv) => {
    const key = `${botItem.id}:${srv.id}`;
    setFetchingKey(key);
    try {
      const res = await fetchSingleGuildData(botItem.token, srv);
      await Cache.setItem(botGuildCacheKey(botItem.id, srv.id), JSON.stringify(res));
      setGuildStats((prev) => ({
        ...prev,
        [key]: {
          channels: res.list.length,
          syncedAt: res.time,
        },
      }));
      showAlert(
        'Server Synced',
        `Synced ${res.list.length} channels/threads, ${res.roles.length} roles, and ${res.emojis.length} emojis for ${srv.name}.`
      );
    } catch (e) {
      showAlert('Sync Failed', e.message);
    } finally {
      setFetchingKey('');
    }
  };

  const confirmFetchGuild = (botItem, srv) => {
    const key = `${botItem.id}:${srv.id}`;
    const alreadyCached = !!guildStats[key]?.syncedAt;
    showAlert(
      alreadyCached ? 'Resync Server Data?' : 'Sync Server Data?',
      alreadyCached
        ? `Resync channels, threads, roles, members, and emojis for "${srv.name}"?`
        : `Sync channels, threads, roles, members, and emojis for "${srv.name}"?`,
      [
        { text: 'Cancel', style: 'cancel' },
        { text: alreadyCached ? 'Resync' : 'Sync', onPress: () => runFetchGuildCache(botItem, srv) },
      ]
    );
  };

  const confirmRemoveGuild = (botItem, srv) => {
    showAlert(
      'Remove server?',
      `Remove "${srv.name}" from ${botItem.name} and clear its cached data?`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Remove',
          style: 'destructive',
          onPress: async () => {
            await Cache.removeItem(botGuildCacheKey(botItem.id, srv.id)).catch(() => {});
            easeLayout();
            const nextBots = (d.bots || []).map((b) =>
              b.id === botItem.id
                ? {
                    ...b,
                    servers: (b.servers || []).filter((sItem) => sItem.id !== srv.id),
                  }
                : b
            );
            setGuildStats((prev) => {
              const copy = { ...prev };
              delete copy[`${botItem.id}:${srv.id}`];
              return copy;
            });
            await persistBotsAndDefault(nextBots, d.defaultSender);
          },
        },
      ]
    );
  };

  const addWebhook = async () => {
    const cleanUrl = hookUrl.trim();
    const label = hookName.trim();
    if (!label || !cleanUrl) {
      showAlert('Missing fields', 'Enter both a webhook name and URL.');
      return;
    }
    if (!isWebhook(cleanUrl)) {
      showAlert('Invalid URL', 'Enter a valid Discord webhook URL.');
      return;
    }
    setAddingHook(true);
    let channelId = '';
    let guildIdFound = '';
    let avatarUrl = '';
    let discordName = '';
    try {
      const info = await verifyWebhookUrl(cleanUrl);
      channelId = info?.channel_id || '';
      guildIdFound = info?.guild_id || '';
      avatarUrl = webhookAvatarUrl(info);
      discordName = info?.name || '';
    } catch {}
    easeLayout();
    const newId = `${Date.now()}`;
    const nextHooks = [
      ...(d.webhooks || []),
      {
        id: newId,
        name: label,
        url: cleanUrl,
        channelId,
        guildId: guildIdFound,
        avatarUrl,
        discordName,
      },
    ];
    const nextDefault = d.defaultSender || { kind: 'webhook', id: newId };
    setHookName('');
    setHookUrl('');
    setAddHookOpen(false);
    await persistHooksAndDefault(nextHooks, nextDefault);
  };

  const removeWebhook = (hookItem) => {
    showAlert(
      'Remove webhook?',
      `Remove "${hookItem.name}"?`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Remove',
          style: 'destructive',
          onPress: async () => {
            easeLayout();
            const nextHooks = (d.webhooks || []).filter((h) => h.id !== hookItem.id);
            let nextDefault = d.defaultSender;
            if (nextDefault?.kind === 'webhook' && nextDefault.id === hookItem.id) {
              nextDefault = (d.bots || [])[0]
                ? { kind: 'bot', id: d.bots[0].id }
                : nextHooks[0]
                ? { kind: 'webhook', id: nextHooks[0].id }
                : null;
            }
            await persistHooksAndDefault(nextHooks, nextDefault);
          },
        },
      ]
    );
  };

  const addedServerIdsForPicker = useMemo(() => {
    if (!guildPickerBot) return new Set();
    return new Set((guildPickerBot.servers || []).map((sItem) => sItem.id));
  }, [guildPickerBot]);

  const handleHeaderAdd = () => {
    easeLayout();
    if (tab === 'Bots') {
      setAddBotOpen((v) => !v);
    } else {
      setAddHookOpen((v) => !v);
    }
  };

  return (
    <View style={{ flex: 1 }}>
      {/* Top Header with Compact + Add Pill */}
      <View
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'space-between',
          paddingHorizontal: 18,
          paddingTop: 18,
          paddingBottom: 8,
        }}
      >
        <Pressable
          onPress={() => navigation?.goBack()}
          style={{
            height: BTN_HEIGHT,
            paddingRight: 10,
            flexDirection: 'row',
            alignItems: 'center',
            gap: 6,
          }}
        >
          <Feather name="chevron-left" size={20} color={c.accent} />
          <Text style={[s.medium, { color: c.accent }]}>Back</Text>
        </Pressable>

        <Text style={s.title}>Credentials</Text>

        <PressScale
          onPress={handleHeaderAdd}
          style={({ pressed }) => ({
            height: 36,
            paddingHorizontal: 14,
            borderRadius: 999,
            backgroundColor: '#132927',
            borderWidth: 1,
            borderColor: 'rgba(46, 160, 141, 0.45)',
            flexDirection: 'row',
            alignItems: 'center',
            gap: 5,
            opacity: pressed ? 0.85 : 1,
          })}
        >
          <Feather name="plus" size={15} color={c.accent} />
          <Text style={[s.smallMedium, { color: c.accent }]}>Add</Text>
        </PressScale>
      </View>

      <View style={{ paddingHorizontal: 18, marginBottom: 14 }}>
        <SegmentedTabs
          options={['Bots', 'Webhooks']}
          value={tab}
          onChange={(v) => {
            easeLayout();
            setTab(v);
          }}
          height={40}
        />
      </View>

      <FocusScrollView
        style={{ flex: 1 }}
        contentContainerStyle={{ paddingHorizontal: 18, paddingBottom: 42 }}
      >
        {tab === 'Bots' ? (
          <View>
            {addBotOpen ? (
              <View style={s.card}>
                <View
                  style={{
                    flexDirection: 'row',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    marginBottom: 10,
                  }}
                >
                  <Text style={s.medium}>Add Bot</Text>
                  <Pressable
                    onPress={() => {
                      easeLayout();
                      setAddBotOpen(false);
                    }}
                    style={{ padding: 4 }}
                  >
                    <Feather name="x" size={16} color={c.muted} />
                  </Pressable>
                </View>
                <Field
                  label="Bot token"
                  value={botTokenDraft}
                  onChangeText={setBotTokenDraft}
                  secureTextEntry
                  placeholder="Paste Discord bot token"
                />
                <Field
                  label="Nickname (optional)"
                  value={botNickname}
                  onChangeText={setBotNickname}
                  placeholder="Auto-fills from Discord if blank"
                />
                <Button
                  icon="check"
                  title={addingBot ? 'Verifying…' : 'Save Bot'}
                  disabled={addingBot}
                  onPress={addBot}
                />
              </View>
            ) : null}

            {(d.bots || []).length === 0 ? (
              <View style={s.card}>
                <Text style={[s.muted, { textAlign: 'center', marginBottom: 0 }]}>
                  No bots added yet. Tap + Add in the header to store a bot token securely.
                </Text>
              </View>
            ) : (
              (d.bots || []).map((b) => {
                const isDef = d.defaultSender?.kind === 'bot' && d.defaultSender.id === b.id;
                const isExpanded = !!expandedBots[b.id];
                const botServers = Array.isArray(b.servers) ? b.servers : [];
                const isLoadingGuilds = loadingGuildsBotId === b.id;

                return (
                  <View key={b.id} style={[s.card, { padding: 14, marginBottom: 12 }]}>
                    {/* Bot Header with Default Pill + Overflow Menu */}
                    <Pressable
                      onPress={() => {
                        easeLayout();
                        setExpandedBots((prev) => ({ ...prev, [b.id]: !prev[b.id] }));
                      }}
                      style={{
                        flexDirection: 'row',
                        alignItems: 'center',
                        gap: 12,
                      }}
                    >
                      <AvatarBadge
                        uri={b.avatarUrl}
                        fallback={b.name}
                        icon="cpu"
                        size={38}
                        accent={isDef}
                      />
                      <View style={{ flex: 1 }}>
                        <Text numberOfLines={1} style={[s.medium, { marginBottom: 2 }]}>
                          {b.name}
                        </Text>
                        <Text numberOfLines={1} style={[s.muted, { marginBottom: 0 }]}>
                          {[
                            b.discordName ? `@${b.discordName}` : null,
                            `${botServers.length} ${
                              botServers.length === 1 ? 'server' : 'servers'
                            }`,
                          ]
                            .filter(Boolean)
                            .join(' · ')}
                        </Text>
                      </View>

                      <Pressable
                        onPress={() => persistBotsAndDefault(d.bots || [], { kind: 'bot', id: b.id })}
                        style={{
                          height: 30,
                          paddingHorizontal: 12,
                          borderRadius: 999,
                          backgroundColor: isDef ? '#132927' : c.cardAlt,
                          borderWidth: isDef ? 1 : 0,
                          borderColor: 'rgba(46, 160, 141, 0.45)',
                          alignItems: 'center',
                          justifyContent: 'center',
                        }}
                      >
                        <Text
                          style={[
                            s.smallMedium,
                            { color: isDef ? c.accent : c.muted },
                          ]}
                        >
                          {isDef ? 'Default' : 'Set default'}
                        </Text>
                      </Pressable>

                      <Pressable
                        accessibilityLabel="Bot actions"
                        onPress={() => setMenuTarget({ kind: 'bot', item: b, isDef })}
                        hitSlop={8}
                        style={{ padding: 6 }}
                      >
                        <Feather name="more-vertical" size={18} color={c.muted} />
                      </Pressable>
                    </Pressable>

                    {/* Select Server & Expand Row */}
                    <Pressable
                      disabled={isLoadingGuilds}
                      onPress={() => openSelectServer(b)}
                      onLongPress={() => {
                        easeLayout();
                        setExpandedBots((prev) => ({ ...prev, [b.id]: !prev[b.id] }));
                      }}
                      style={{
                        marginTop: 12,
                        height: 42,
                        borderRadius: 12,
                        backgroundColor: c.cardAlt,
                        paddingHorizontal: 12,
                        flexDirection: 'row',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: 8,
                      }}
                    >
                      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                        <Feather name="server" size={15} color={c.muted} />
                        <Text style={s.smallMedium}>
                          {isLoadingGuilds ? 'Loading servers…' : 'Select Server'}
                        </Text>
                      </View>
                      <Pressable
                        hitSlop={8}
                        onPress={() => {
                          easeLayout();
                          setExpandedBots((prev) => ({ ...prev, [b.id]: !prev[b.id] }));
                        }}
                        style={{ flexDirection: 'row', alignItems: 'center', gap: 4, paddingVertical: 4 }}
                      >
                        <Text style={[s.smallMedium, { color: c.muted }]}>
                          {botServers.length}
                        </Text>
                        <Feather
                          name={isExpanded ? 'chevron-up' : 'chevron-down'}
                          size={15}
                          color={c.muted}
                        />
                      </Pressable>
                    </Pressable>

                    {/* Expanded Section: Borderless Rows Separated by 1px Dividers */}
                    {isExpanded ? (
                      <View
                        style={{
                          marginTop: 12,
                          borderTopWidth: 1,
                          borderColor: c.border,
                        }}
                      >
                        {botServers.length === 0 ? (
                          <Text style={[s.muted, { marginBottom: 0, paddingTop: 10 }]}>
                            No servers added yet. Tap Select Server to add one.
                          </Text>
                        ) : (
                          botServers.map((srv, sIdx) => {
                            const statKey = `${b.id}:${srv.id}`;
                            const isFetching = fetchingKey === statKey;
                            const cachedCount = guildStats[statKey]?.channels;
                            return (
                              <View
                                key={srv.id}
                                style={{
                                  paddingTop: 10,
                                  paddingBottom: sIdx === botServers.length - 1 ? 2 : 10,
                                  borderBottomWidth: sIdx === botServers.length - 1 ? 0 : 1,
                                  borderColor: c.border,
                                  flexDirection: 'row',
                                  alignItems: 'center',
                                  justifyContent: 'space-between',
                                  gap: 8,
                                }}
                              >
                                <View style={{ flex: 1 }}>
                                  <Text numberOfLines={1} style={[s.medium, { marginBottom: 2 }]}>
                                    {srv.name}
                                  </Text>
                                  <Text numberOfLines={1} style={[s.muted, { marginBottom: 0 }]}>
                                    {typeof cachedCount === 'number'
                                      ? `${cachedCount} synced`
                                      : 'Not synced'}
                                  </Text>
                                </View>

                                <Pressable
                                  disabled={!!fetchingKey}
                                  onPress={() => confirmFetchGuild(b, srv)}
                                  style={{
                                    height: 32,
                                    paddingHorizontal: 12,
                                    borderRadius: 999,
                                    backgroundColor: c.cardAlt,
                                    flexDirection: 'row',
                                    alignItems: 'center',
                                    gap: 5,
                                  }}
                                >
                                  <Feather name="download" size={13} color={c.accent} />
                                  <Text style={s.smallMedium}>
                                    {isFetching ? 'Syncing…' : 'Sync'}
                                  </Text>
                                </Pressable>

                                <Pressable
                                  onPress={() => confirmRemoveGuild(b, srv)}
                                  hitSlop={8}
                                  style={{ padding: 6 }}
                                >
                                  <Feather name="x" size={16} color={c.muted} />
                                </Pressable>
                              </View>
                            );
                          })
                        )}
                      </View>
                    ) : null}
                  </View>
                );
              })
            )}
          </View>
        ) : (
          <View>
            {addHookOpen ? (
              <View style={s.card}>
                <View
                  style={{
                    flexDirection: 'row',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    marginBottom: 10,
                  }}
                >
                  <Text style={s.medium}>Add Webhook</Text>
                  <Pressable
                    onPress={() => {
                      easeLayout();
                      setAddHookOpen(false);
                    }}
                    style={{ padding: 4 }}
                  >
                    <Feather name="x" size={16} color={c.muted} />
                  </Pressable>
                </View>
                <Field
                  label="Webhook name"
                  value={hookName}
                  onChangeText={setHookName}
                  placeholder="e.g. Announcements"
                />
                <Field
                  label="Webhook URL"
                  value={hookUrl}
                  onChangeText={setHookUrl}
                  placeholder="https://discord.com/api/webhooks/..."
                />
                <Button
                  icon="check"
                  title={addingHook ? 'Adding…' : 'Save Webhook'}
                  disabled={addingHook}
                  onPress={addWebhook}
                />
              </View>
            ) : null}

            {(d.webhooks || []).length === 0 ? (
              <View style={s.card}>
                <Text style={[s.muted, { textAlign: 'center', marginBottom: 0 }]}>
                  No webhooks added yet. Tap + Add in the header to save a webhook URL.
                </Text>
              </View>
            ) : (
              (d.webhooks || []).map((h) => {
                const isDef = d.defaultSender?.kind === 'webhook' && d.defaultSender.id === h.id;
                const destHint = h.channelId
                  ? `Channel ID: ${h.channelId}`
                  : h.guildId
                  ? `Server ID: ${h.guildId}`
                  : 'Webhook URL';
                return (
                  <View
                    key={h.id}
                    style={[
                      s.card,
                      {
                        padding: 14,
                        marginBottom: 12,
                        flexDirection: 'row',
                        alignItems: 'center',
                        gap: 12,
                      },
                    ]}
                  >
                    <AvatarBadge
                      uri={h.avatarUrl}
                      fallback={h.name}
                      icon="link"
                      size={38}
                      accent={isDef}
                    />
                    <View style={{ flex: 1 }}>
                      <Text numberOfLines={1} style={[s.medium, { marginBottom: 2 }]}>
                        {h.name}
                      </Text>
                      <Text numberOfLines={1} style={[s.muted, { marginBottom: 0 }]}>
                        {destHint}
                      </Text>
                    </View>
                    <Pressable
                      onPress={() =>
                        persistHooksAndDefault(d.webhooks || [], { kind: 'webhook', id: h.id })
                      }
                      style={{
                        height: 30,
                        paddingHorizontal: 12,
                        borderRadius: 999,
                        backgroundColor: isDef ? '#132927' : c.cardAlt,
                        borderWidth: isDef ? 1 : 0,
                        borderColor: 'rgba(46, 160, 141, 0.45)',
                        alignItems: 'center',
                        justifyContent: 'center',
                      }}
                    >
                      <Text
                        style={[
                          s.smallMedium,
                          { color: isDef ? c.accent : c.muted },
                        ]}
                      >
                        {isDef ? 'Default' : 'Set default'}
                      </Text>
                    </Pressable>
                    <Pressable
                      accessibilityLabel="Webhook actions"
                      onPress={() => setMenuTarget({ kind: 'webhook', item: h, isDef })}
                      hitSlop={8}
                      style={{ padding: 6 }}
                    >
                      <Feather name="more-vertical" size={18} color={c.muted} />
                    </Pressable>
                  </View>
                );
              })
            )}
          </View>
        )}
      </FocusScrollView>

      {/* Overflow Menu Modal for Safer Destructive Actions */}
      <CenterModal
        visible={!!menuTarget}
        onClose={() => setMenuTarget(null)}
        padding={20}
      >
        {menuTarget ? (
          <View style={s.card}>
            <Text numberOfLines={1} style={[s.title, { marginBottom: 4 }]}>
              {menuTarget.item.name}
            </Text>
            <Text style={[s.muted, { marginBottom: 14 }]}>
              {menuTarget.kind === 'bot' ? 'Bot actions' : 'Webhook actions'}
            </Text>

            {!menuTarget.isDef ? (
              <Button
                quiet
                icon="check-circle"
                title="Set as Default"
                onPress={() => {
                  const target = menuTarget;
                  setMenuTarget(null);
                  if (target.kind === 'bot') {
                    persistBotsAndDefault(d.bots || [], { kind: 'bot', id: target.item.id });
                  } else {
                    persistHooksAndDefault(d.webhooks || [], { kind: 'webhook', id: target.item.id });
                  }
                }}
                style={{ marginBottom: 10 }}
              />
            ) : null}

            <Button
              danger
              icon="trash-2"
              title={menuTarget.kind === 'bot' ? 'Delete Bot' : 'Delete Webhook'}
              onPress={() => {
                const target = menuTarget;
                setMenuTarget(null);
                if (target.kind === 'bot') {
                  removeBot(target.item);
                } else {
                  removeWebhook(target.item);
                }
              }}
              style={{ marginBottom: 10 }}
            />

            <Button quiet title="Cancel" onPress={() => setMenuTarget(null)} />
          </View>
        ) : null}
      </CenterModal>

      {/* Server Picker Modal for Adding a Server Under a Bot */}
      <SearchablePickerModal
        visible={!!guildPickerBot}
        title={guildPickerBot ? `Select Server (${guildPickerBot.name})` : 'Select Server'}
        items={availableGuilds.map((g) => ({
          id: g.id,
          name: g.name,
          avatarUrl: g.icon || '',
          icon: 'server',
          badge: addedServerIdsForPicker.has(g.id) ? 'Added' : '',
        }))}
        selectedId=""
        emptyText="No servers found for this bot."
        onSelect={handlePickGuildToAdd}
        onClose={() => setGuildPickerBot(null)}
      />
    </View>
  );
}

function SettingChip({ label, active, onPress }) {
  return (
    <Pressable
      onPress={onPress}
      style={({ pressed }) => ({
        paddingHorizontal: 11,
        paddingVertical: 7,
        borderRadius: 10,
        backgroundColor: active ? '#132927' : pressed ? '#252E38' : c.cardAlt,
        borderWidth: 1,
        borderColor: active ? c.accent : c.border,
      })}
    >
      <Text
        style={[
          s.smallMedium,
          { color: active ? c.accent : c.muted },
        ]}
      >
        {label}
      </Text>
    </Pressable>
  );
}

const SUGGESTION_TYPE_OPTIONS = [
  { key: 'mentions', label: 'Mentions (@)' },
  { key: 'channels', label: 'Channels (#)' },
  { key: 'emojis', label: 'Emojis (:)' },
  { key: 'timestamps', label: 'Timestamps (time:)' },
];

const TOOLBAR_BUTTON_OPTIONS = [
  { key: 'bold', label: 'Bold' },
  { key: 'italic', label: 'Italic' },
  { key: 'underline', label: 'Underline' },
  { key: 'strikethrough', label: 'Strikethrough' },
  { key: 'spoiler', label: 'Spoiler' },
  { key: 'code', label: 'Code' },
  { key: 'quote', label: 'Quote' },
  { key: 'heading', label: 'Heading' },
  { key: 'link', label: 'Link' },
  { key: 'timestamp', label: 'Timestamp' },
];

const DELIVERY_OPTION_ITEMS = [
  { key: 'mentions', label: 'Mentions' },
  { key: 'silent', label: 'Silent' },
  { key: 'suppressEmbeds', label: 'Suppress Embeds' },
];

const SPLIT_BOUNDARY_OPTIONS = [
  { value: 'paragraph', label: 'Paragraph' },
  { value: 'line', label: 'Line' },
  { value: 'word', label: 'Word' },
];

const PART_INDICATOR_OPTIONS = [
  { value: 'none', label: 'Off' },
  { value: 'short', label: '1/3' },
];

export function Settings({ cfg, save, navigation, onBackHome }) {
  const [d, setD] = useState(() => buildSettingsState(cfg));

  const persistUpdate = (updater, animate = false) => {
    if (animate) easeLayout();
    setD((prev) => {
      const rawNext = typeof updater === 'function' ? updater(prev) : { ...prev, ...updater };
      const cleaned = {
        ...rawNext,
        split: { ...DEFAULT_SPLIT, ...(rawNext.split || {}), maxParts: MAX_SPLIT_PARTS },
        suggestionTypes: { ...DEFAULT_SUGGESTION_TYPES, ...(rawNext.suggestionTypes || {}) },
        toolbarButtons: { ...DEFAULT_TOOLBAR_BUTTONS, ...(rawNext.toolbarButtons || {}) },
        deliveryOptions: { ...DEFAULT_DELIVERY_OPTIONS, ...(rawNext.deliveryOptions || {}) },
      };
      save?.(cleaned, { silent: true });
      return cleaned;
    });
  };

  const handleBack = () => {
    Keyboard.dismiss();
    if (navigation) {
      navigation.goBack();
    } else {
      onBackHome?.();
    }
  };

  const cardStyle = [
    s.card,
    {
      borderWidth: 1,
      borderColor: c.border,
      paddingVertical: 4,
      marginBottom: 12,
    },
  ];

  const rowStyle = {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 10,
    gap: 12,
  };

  const sugEnabled = d.suggestionsEnabled !== false;
  const tbEnabled = d.toolbarEnabled !== false;
  const delEnabled = d.deliveryOptionsEnabled !== false;
  const splitOn = d.split?.enabled !== false;

  return (
    <View style={{ flex: 1 }}>
      <View
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'space-between',
          paddingHorizontal: 18,
          paddingTop: 18,
          paddingBottom: 12,
        }}
      >
        <Pressable
          onPress={handleBack}
          style={{
            height: BTN_HEIGHT,
            paddingRight: 10,
            flexDirection: 'row',
            alignItems: 'center',
            gap: 6,
          }}
        >
          <Feather name="chevron-left" size={20} color={c.accent} />
          <Text style={[s.medium, { color: c.accent }]}>Back</Text>
        </Pressable>
        <Text style={s.title}>Settings</Text>
        <View style={{ width: 64 }} />
      </View>

      <FocusScrollView
        style={{ flex: 1 }}
        contentContainerStyle={{ paddingHorizontal: 18, paddingBottom: 42 }}
      >
        {/* 1. Autocomplete */}
        <View style={cardStyle}>
          <View style={rowStyle}>
            <Text style={s.medium}>Autocomplete</Text>
            <Switch
              value={sugEnabled}
              onValueChange={(v) => persistUpdate({ suggestionsEnabled: v }, true)}
              trackColor={{ false: c.border, true: c.accent }}
            />
          </View>
          {sugEnabled ? (
            <View>
              <View style={s.divider} />
              <View style={{ paddingVertical: 10 }}>
                <Text style={[s.muted, { marginBottom: 8 }]}>Triggers</Text>
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                  {SUGGESTION_TYPE_OPTIONS.map((opt) => {
                    const active = d.suggestionTypes?.[opt.key] !== false;
                    return (
                      <SettingChip
                        key={opt.key}
                        label={opt.label}
                        active={active}
                        onPress={() =>
                          persistUpdate((prev) => ({
                            ...prev,
                            suggestionTypes: {
                              ...prev.suggestionTypes,
                              [opt.key]: !active,
                            },
                          }))
                        }
                      />
                    );
                  })}
                </View>
              </View>
            </View>
          ) : null}
        </View>

        {/* 2. Formatting Toolbar */}
        <View style={cardStyle}>
          <View style={rowStyle}>
            <Text style={s.medium}>Formatting Toolbar</Text>
            <Switch
              value={tbEnabled}
              onValueChange={(v) => persistUpdate({ toolbarEnabled: v }, true)}
              trackColor={{ false: c.border, true: c.accent }}
            />
          </View>
          {tbEnabled ? (
            <View>
              <View style={s.divider} />
              <View style={{ paddingVertical: 10 }}>
                <Text style={[s.muted, { marginBottom: 8 }]}>Buttons</Text>
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                  {TOOLBAR_BUTTON_OPTIONS.map((opt) => {
                    const active = d.toolbarButtons?.[opt.key] !== false;
                    return (
                      <SettingChip
                        key={opt.key}
                        label={opt.label}
                        active={active}
                        onPress={() =>
                          persistUpdate((prev) => ({
                            ...prev,
                            toolbarButtons: {
                              ...prev.toolbarButtons,
                              [opt.key]: !active,
                            },
                          }))
                        }
                      />
                    );
                  })}
                </View>
              </View>
            </View>
          ) : null}
        </View>

        {/* 3. Delivery Options */}
        <View style={cardStyle}>
          <View style={rowStyle}>
            <Text style={s.medium}>Delivery Options</Text>
            <Switch
              value={delEnabled}
              onValueChange={(v) => persistUpdate({ deliveryOptionsEnabled: v }, true)}
              trackColor={{ false: c.border, true: c.accent }}
            />
          </View>
          {delEnabled ? (
            <View>
              <View style={s.divider} />
              <View style={{ paddingVertical: 10 }}>
                <Text style={[s.muted, { marginBottom: 8 }]}>Toolbar Controls</Text>
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                  {DELIVERY_OPTION_ITEMS.map((opt) => {
                    const active = d.deliveryOptions?.[opt.key] !== false;
                    return (
                      <SettingChip
                        key={opt.key}
                        label={opt.label}
                        active={active}
                        onPress={() =>
                          persistUpdate((prev) => ({
                            ...prev,
                            deliveryOptions: {
                              ...prev.deliveryOptions,
                              [opt.key]: !active,
                            },
                          }))
                        }
                      />
                    );
                  })}
                </View>
              </View>
            </View>
          ) : null}
        </View>

        {/* 4. Auto-Split Long Messages */}
        <View style={cardStyle}>
          <View style={rowStyle}>
            <Text style={s.medium}>Auto-Split Long Messages</Text>
            <Switch
              value={splitOn}
              onValueChange={(v) =>
                persistUpdate((prev) => ({
                  ...prev,
                  split: { ...prev.split, enabled: v },
                }), true)
              }
              trackColor={{ false: c.border, true: c.accent }}
            />
          </View>
          {splitOn ? (
            <View>
              <View style={s.divider} />
              <View style={{ paddingVertical: 10, gap: 12 }}>
                <View>
                  <Text style={[s.muted, { marginBottom: 8 }]}>Split By</Text>
                  <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                    {SPLIT_BOUNDARY_OPTIONS.map((opt) => (
                      <SettingChip
                        key={opt.value}
                        label={opt.label}
                        active={(d.split?.boundary || 'paragraph') === opt.value}
                        onPress={() =>
                          persistUpdate((prev) => ({
                            ...prev,
                            split: { ...prev.split, boundary: opt.value },
                          }))
                        }
                      />
                    ))}
                  </View>
                </View>
                <View>
                  <Text style={[s.muted, { marginBottom: 8 }]}>Part Indicators</Text>
                  <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                    {PART_INDICATOR_OPTIONS.map((opt) => (
                      <SettingChip
                        key={opt.value}
                        label={opt.label}
                        active={(d.split?.label || 'none') === opt.value}
                        onPress={() =>
                          persistUpdate((prev) => ({
                            ...prev,
                            split: { ...prev.split, label: opt.value },
                          }))
                        }
                      />
                    ))}
                  </View>
                </View>
              </View>
            </View>
          ) : null}
        </View>

        {/* 5. Attachment Image Picker & Image Compression */}
        <View style={cardStyle}>
          <View style={rowStyle}>
            <Text style={s.medium}>Attachment Image Picker</Text>
            <Switch
              value={d.attachmentImagePickerEnabled !== false}
              onValueChange={(v) => persistUpdate({ attachmentImagePickerEnabled: v })}
              trackColor={{ false: c.border, true: c.accent }}
            />
          </View>
          <View style={s.divider} />
          <View style={rowStyle}>
            <Text style={s.medium}>Image Compression</Text>
            <Switch
              value={d.compressPhotos !== false}
              onValueChange={(v) => persistUpdate({ compressPhotos: v })}
              trackColor={{ false: c.border, true: c.accent }}
            />
          </View>
        </View>
      </FocusScrollView>
    </View>
  );
}
