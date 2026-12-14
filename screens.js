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
  s,
  c,
  FONT,
  SIZE,
  BTN_HEIGHT,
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
        backgroundColor: accent ? '#1F3A40' : c.cardAlt,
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
  const [splitEnabled, setSplitEnabled] = useState(false);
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
    loadAddedServersCache(cacheBot);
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
            icon: 'server',
          });
        }
      }
      return Array.from(map.values());
    }
    const added = Array.isArray(activeBot?.servers) ? activeBot.servers : [];
    return added.map((sItem) => ({
      id: sItem.id,
      name: sItem.name || `Server (${sItem.id})`,
      icon: 'server',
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
        setSplitEnabled(false);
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

  const splitting = splitEnabled && !editing;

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
          Alert.alert(
            'Cannot change mode',
            'Components V2 messages cannot be changed to Plain/Embed while editing.'
          );
          return;
        }
        if (!wasV2 && converted.type === 'Components') {
          Alert.alert(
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
      Alert.alert('JSON Applied', 'Message fields updated from JSON.');
    } catch (e) {
      Alert.alert('Invalid JSON', e.message);
    }
  };

  const handleJsonApply = () => {
    let count = 1;
    try {
      count = parseDiscohookJson(jsonText).length;
    } catch {}
    if (count < 2) return applyJson();
    Alert.alert(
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
      Alert.alert('Export failed', e.message);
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
      Alert.alert('Invalid JSON', 'Check for missing brackets or quotes.');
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
      Alert.alert(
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
      Alert.alert(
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
      Alert.alert('Permission needed', 'Allow photo library access to attach images.');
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

  const toggleFileSpoiler = (id) => {
    setFiles((prev) =>
      prev.map((item) => (item.id === id ? { ...item, spoiler: !item.spoiler } : item))
    );
  };

  const removeFile = (id) => {
    easeLayout();
    setFiles((prev) => {
      const next = prev.filter((x) => x.id !== id);
      if (next.length === 0) setAttachmentsOpen(false);
      return next;
    });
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
        Alert.alert('Saved', `"${title}" saved to Saved Messages.`);
      }
    } catch (e) {
      Alert.alert('Save failed', e.message);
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
      Alert.alert('Check message', validationErr);
      return;
    }

    const activeToken =
      (editing && !editing.hook
        ? (editing.botId && bots.find((b) => b.id === editing.botId)?.token) ||
          activeBot?.token ||
          cfg.token
        : activeBot?.token) || '';

    if (senderKind !== 'webhook' && !editing?.hook && !activeToken.trim()) {
      Alert.alert('Bot token needed', 'Add a bot token in Credentials first.');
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
        Alert.alert('Updated', 'Message updated on Discord.');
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
        Alert.alert(
          'Sent',
          parts.length > 1 ? `Sent in ${parts.length} parts.` : 'Message sent to Discord.'
        );
      }
    } catch (e) {
      Alert.alert('Send failed', e.message);
    } finally {
      setBusy(false);
      setSendProgress('');
    }
  };

  const handleSendPress = () => {
    const action = editing ? 'Update' : 'Send';
    Alert.alert(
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
      : 'Fetch server cache in Credentials';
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
  };

  return (
    <ComposeContext.Provider value={value}>
      {children}

      <SearchablePickerModal
        visible={pickerModal === 'from'}
        title="Send From"
        items={fromPickerItems}
        selectedId={activeFromCompositeId}
        emptyText="No bots or webhooks configured. Add one in Credentials."
        onSelect={handleSelectSender}
        onClose={() => setPickerModal(null)}
      />

      <SearchablePickerModal
        visible={pickerModal === 'server'}
        title="Select Server"
        items={servers}
        selectedId={activeGuildId}
        emptyText="No servers added for this bot. Add servers in Credentials."
        onSelect={(id) => {
          if (id !== guildId) {
            setGuildId(id);
            setChannel('');
            setF((old) => ({ ...old, threadId: '', threadName: '' }));
          }
        }}
        onClose={() => setPickerModal(null)}
      />

      <SearchablePickerModal
        visible={pickerModal === 'channel'}
        title="Select Channel"
        items={filteredChannels.map((ch) => ({
          ...ch,
          name: ch.label || ch.name,
          subtitle: !guildId ? ch.guild : '',
        }))}
        selectedId={channel}
        emptyText="No channels cached for this server. Tap Fetch in Credentials."
        onSelect={(id) => {
          const hit = textChannels.find((x) => x.id === id);
          if (hit?.guildId) setGuildId(hit.guildId);
          setChannel(id);
          setF((old) => ({ ...old, threadId: '', threadName: '' }));
        }}
        onClose={() => setPickerModal(null)}
      />

      <SearchablePickerModal
        visible={pickerModal === 'thread'}
        title="Select Thread"
        items={filteredThreads.map((th) => ({
          ...th,
          name: th.label || th.name,
          subtitle: th.guild || '',
        }))}
        selectedId={f.threadId}
        allowClear
        actionLabel="Create New Thread"
        actionIcon="plus"
        actionActive={!!(f.threadName || '').trim()}
        actionSubtitle={
          (f.threadName || '').trim() ? `New thread: ${f.threadName.trim()}` : ''
        }
        onAction={() => {
          setPickerModal(null);
          setThreadNameDraft(f.threadName || '');
          setNewThreadModalOpen(true);
        }}
        emptyText="No active threads cached."
        onSelect={(id) => setF((old) => ({ ...old, threadId: id, threadName: '' }))}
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
          <Text style={[s.title, { marginBottom: 10 }]}>Create New Thread</Text>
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
          marginBottom: 8,
        }}
      >
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          <Text style={s.medium}>JSON Payload</Text>
          <View
            style={{
              paddingHorizontal: 8,
              paddingVertical: 2,
              borderRadius: 6,
              backgroundColor: jsonValid ? '#19292D' : c.dangerBg,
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
          borderWidth: 1,
          borderColor: jsonValid ? c.border : c.danger,
          borderRadius: 12,
          padding: 12,
          minHeight: 300,
          marginBottom: 12,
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
      ? 'Select a webhook in From: to send.'
      : 'Select a bot and channel to send.';

  return (
    <View style={{ paddingHorizontal: 18, paddingBottom: 12 }}>
      {mode === 'Normal' ? (
        <View>
          {!hasDestination ? (
            <Text style={[s.muted, { color: '#FF9E9E', marginBottom: 6 }]}>
              {missingText}
            </Text>
          ) : validationErr ? (
            <Text style={[s.muted, { color: '#FF9E9E', marginBottom: 6 }]}>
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
    toggleFileSpoiler,
    removeFile,
    openSaveModal,
    selectedServerLabel,
    selectedChannelLabel,
    selectedThreadLabel,
  } = useCompose();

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
      Alert.alert(
        'Unsaved message',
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

  const toolbarItems = [
    { key: 'bold', label: 'B', bold: true, onPress: () => applyFormatWrap('**', '**', 'bold') },
    { key: 'italic', label: 'I', italic: true, onPress: () => applyFormatWrap('*', '*', 'italic') },
    { key: 'under', label: 'U', underline: true, onPress: () => applyFormatWrap('__', '__', 'underline') },
    { key: 'spoiler', label: '||', onPress: () => applyFormatWrap('||', '||', 'spoiler') },
    { key: 'code', icon: 'code', onPress: () => applyFormatWrap('`', '`', 'code') },
    { key: 'link', icon: 'link-2', onPress: () => applyFormatWrap('[', '](https://)', 'label') },
    { divider: true, key: 'div-1' },
    { key: 'emoji', icon: 'smile', onPress: () => insertSuggestionTrigger(':') },
    { key: 'channel', icon: 'hash', onPress: () => insertSuggestionTrigger('#') },
    { key: 'mention', icon: 'at-sign', onPress: () => insertSuggestionTrigger('@') },
    { key: 'time', icon: 'clock', onPress: () => insertSuggestionTrigger('time:') },
  ];

  const showAttachmentsCard = files.length > 0 || attachmentsOpen;

  return (
    <SuggestionsProvider
      enabled={suggestionsEnabled && mode === 'Normal'}
      channels={list}
      roles={roles}
      members={members}
      emojis={emojis}
      activeGuildId={activeGuildId}
    >
      <View style={{ flex: 1 }}>
        {/* Fixed Top Bar */}
        <View style={{ paddingHorizontal: 18, paddingTop: 18 }}>
          <View
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 8,
              marginBottom: 12,
            }}
          >
            <Pressable
              onPress={() => navigation.goBack()}
              style={{
                height: BTN_HEIGHT,
                paddingHorizontal: 10,
                flexDirection: 'row',
                alignItems: 'center',
                gap: 6,
              }}
            >
              <Feather name="arrow-left" size={18} color={c.accent} />
              <Text style={[s.medium, { color: c.accent }]}>Back</Text>
            </Pressable>

            <Text numberOfLines={1} style={[s.title, { flex: 1, textAlign: 'center' }]}>
              {headerTitle}
            </Text>

            <View style={{ width: 68 }} />
          </View>

          <SegmentedTabs
            options={['Normal', 'JSON', 'Preview']}
            value={mode}
            onChange={handleModeChange}
            height={38}
            bg={c.card}
            radius={12}
            innerRadius={9}
            fontSize={SIZE.body}
            style={{ marginBottom: 12 }}
          />
        </View>

        <ComposeScrollArea>
          <SlideView transitionKey={mode} direction={slideDir} duration={180}>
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
                <View style={{ marginBottom: 10, opacity: editing ? 0.55 : 1 }}>
                  <Pressable
                    disabled={!!editing}
                    onPress={() => setPickerModal('from')}
                    style={{
                      minHeight: BTN_HEIGHT,
                      borderRadius: 12,
                      backgroundColor: c.card,
                      borderWidth: 1,
                      borderColor:
                        !editing && (activeBot || activeHook) ? c.accent : c.border,
                      paddingHorizontal: 12,
                      paddingVertical: 8,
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
                          paddingHorizontal: 7,
                          paddingVertical: 2,
                          borderRadius: 6,
                          backgroundColor: '#19292D',
                          borderWidth: 1,
                          borderColor: c.border,
                        }}
                      >
                        <Text style={[s.smallMedium, { color: c.accent }]}>{senderBadge}</Text>
                      </View>
                    ) : null}
                    <Feather
                      name={editing ? 'lock' : 'chevron-down'}
                      size={15}
                      color={c.muted}
                    />
                  </Pressable>

                  {isWebhookSender && !editing ? (
                    <View style={{ marginTop: 6 }}>
                      <Pressable
                        onPress={() => {
                          easeLayout();
                          setHookOverridesOpen((v) => !v);
                        }}
                        style={{
                          flexDirection: 'row',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          paddingHorizontal: 12,
                          paddingVertical: 7,
                          borderRadius: 9,
                          backgroundColor: c.cardAlt,
                          borderWidth: 1,
                          borderColor:
                            hookOverridesOpen ||
                            (f.username || '').trim() ||
                            (f.avatar || '').trim()
                              ? c.accent
                              : c.border,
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
                        <View style={[s.card, { marginTop: 6, marginBottom: 0 }]}>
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

                {/* 2. To: Separate Full-Width Rows for Server, Channel, and Thread */}
                <View
                  style={[
                    s.card,
                    {
                      padding: 12,
                      marginBottom: 10,
                      opacity: editing ? 0.55 : 1,
                      borderColor:
                        !editing && (channel || activeHook) ? c.accent : c.border,
                    },
                  ]}
                >
                  <View
                    style={{
                      flexDirection: 'row',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      marginBottom: 8,
                    }}
                  >
                    <Text style={[s.smallMedium, { color: c.muted }]}>
                      {isWebhookSender ? 'To (Webhook Destination)' : 'To'}
                    </Text>
                    {editing ? <Feather name="lock" size={13} color={c.muted} /> : null}
                  </View>

                  {isWebhookSender ? (
                    <View style={{ gap: 8 }}>
                      <View
                        style={{
                          minHeight: 42,
                          borderRadius: 10,
                          backgroundColor: c.bg,
                          borderWidth: 1,
                          borderColor: c.border,
                          paddingHorizontal: 12,
                          flexDirection: 'row',
                          alignItems: 'center',
                          gap: 8,
                        }}
                      >
                        <Feather name="hash" size={15} color={c.accent} />
                        <Text numberOfLines={1} style={[s.text, { flex: 1 }]}>
                          {selectedChannelLabel}
                        </Text>
                      </View>
                      <Pressable
                        disabled={!!editing}
                        onPress={() => setPickerModal('thread')}
                        style={{
                          minHeight: 42,
                          borderRadius: 10,
                          backgroundColor: c.bg,
                          borderWidth: 1,
                          borderColor:
                            f.threadId || (f.threadName || '').trim() ? c.accent : c.border,
                          paddingHorizontal: 12,
                          flexDirection: 'row',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          gap: 8,
                        }}
                      >
                        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flex: 1 }}>
                          <Feather
                            name="corner-down-right"
                            size={15}
                            color={
                              f.threadId || (f.threadName || '').trim() ? c.accent : c.muted
                            }
                          />
                          <Text
                            numberOfLines={1}
                            style={[
                              s.text,
                              {
                                flex: 1,
                                color:
                                  f.threadId || (f.threadName || '').trim()
                                    ? c.text
                                    : c.muted,
                              },
                            ]}
                          >
                            {selectedThreadLabel}
                          </Text>
                        </View>
                        <Feather name="chevron-down" size={15} color={c.muted} />
                      </Pressable>
                    </View>
                  ) : (
                    <View style={{ gap: 8 }}>
                      {/* Row 1: Full-Width Server */}
                      <Pressable
                        disabled={!!editing}
                        onPress={() => setPickerModal('server')}
                        style={{
                          minHeight: 42,
                          borderRadius: 10,
                          backgroundColor: c.bg,
                          borderWidth: 1,
                          borderColor: activeGuildId ? c.accent : c.border,
                          paddingHorizontal: 12,
                          flexDirection: 'row',
                          alignItems: 'center',
                          gap: 8,
                        }}
                      >
                        <Feather
                          name="server"
                          size={15}
                          color={activeGuildId ? c.accent : c.muted}
                        />
                        <Text
                          numberOfLines={1}
                          style={[
                            s.text,
                            { flex: 1, color: activeGuildId ? c.text : c.muted },
                          ]}
                        >
                          {selectedServerLabel}
                        </Text>
                        <Feather name="chevron-down" size={15} color={c.muted} />
                      </Pressable>

                      {/* Row 2: Full-Width Channel */}
                      <Pressable
                        disabled={!!editing}
                        onPress={() => setPickerModal('channel')}
                        style={{
                          minHeight: 42,
                          borderRadius: 10,
                          backgroundColor: c.bg,
                          borderWidth: 1,
                          borderColor: channel ? c.accent : c.border,
                          paddingHorizontal: 12,
                          flexDirection: 'row',
                          alignItems: 'center',
                          gap: 8,
                        }}
                      >
                        <Feather name="hash" size={15} color={channel ? c.accent : c.muted} />
                        <Text
                          numberOfLines={1}
                          style={[
                            s.text,
                            { flex: 1, color: channel ? c.text : c.muted },
                          ]}
                        >
                          {selectedChannelLabel}
                        </Text>
                        <Feather name="chevron-down" size={15} color={c.muted} />
                      </Pressable>

                      {/* Row 3: Full-Width Thread */}
                      <Pressable
                        disabled={!!editing}
                        onPress={() => setPickerModal('thread')}
                        style={{
                          minHeight: 42,
                          borderRadius: 10,
                          backgroundColor: c.bg,
                          borderWidth: 1,
                          borderColor:
                            f.threadId || (f.threadName || '').trim() ? c.accent : c.border,
                          paddingHorizontal: 12,
                          flexDirection: 'row',
                          alignItems: 'center',
                          gap: 8,
                        }}
                      >
                        <Feather
                          name="corner-down-right"
                          size={15}
                          color={
                            f.threadId || (f.threadName || '').trim() ? c.accent : c.muted
                          }
                        />
                        <Text
                          numberOfLines={1}
                          style={[
                            s.text,
                            {
                              flex: 1,
                              color:
                                f.threadId || (f.threadName || '').trim()
                                  ? c.text
                                  : c.muted,
                            },
                          ]}
                        >
                          {selectedThreadLabel}
                        </Text>
                        <Feather name="chevron-down" size={15} color={c.muted} />
                      </Pressable>
                    </View>
                  )}
                </View>

                {/* 3. Message Card + Docked 1-Row Swipeable Tool Strip (Plain & Embed modes) */}
                {type !== 'Components' ? (
                  <View
                    style={{
                      backgroundColor: c.card,
                      borderRadius: 12,
                      borderWidth: 1,
                      borderColor: c.border,
                      marginBottom: 10,
                      overflow: 'hidden',
                    }}
                  >
                    <View
                      style={{
                        flexDirection: 'row',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        paddingHorizontal: 12,
                        paddingTop: 10,
                        paddingBottom: 4,
                      }}
                    >
                      <Text style={[s.smallMedium, { color: c.muted }]}>
                        {type === 'Embed' ? 'Message above embed' : 'Message'}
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
                        paddingHorizontal: 12,
                        paddingTop: 4,
                        paddingBottom: 10,
                        minHeight: 112,
                      }}
                    />

                    <View
                      style={{
                        borderTopWidth: 1,
                        borderColor: c.border,
                        backgroundColor: c.bg,
                        paddingVertical: 6,
                      }}
                    >
                      <ScrollView
                        horizontal
                        showsHorizontalScrollIndicator={false}
                        keyboardShouldPersistTaps="always"
                        contentContainerStyle={{
                          paddingHorizontal: 8,
                          gap: 4,
                          alignItems: 'center',
                        }}
                      >
                        {toolbarItems.map((tool) =>
                          tool.divider ? (
                            <View
                              key={tool.key}
                              style={{
                                width: 1,
                                height: 18,
                                backgroundColor: c.border,
                                marginHorizontal: 4,
                              }}
                            />
                          ) : (
                            <Pressable
                              key={tool.key}
                              onPress={tool.onPress}
                              style={({ pressed }) => ({
                                minWidth: 34,
                                height: 32,
                                paddingHorizontal: 8,
                                borderRadius: 8,
                                backgroundColor: pressed ? '#19292D' : c.card,
                                borderWidth: 1,
                                borderColor: pressed ? c.accent : c.border,
                                alignItems: 'center',
                                justifyContent: 'center',
                              })}
                            >
                              {tool.icon ? (
                                <Feather name={tool.icon} size={15} color={c.text} />
                              ) : (
                                <Text
                                  style={{
                                    fontFamily: tool.bold ? FONT.medium : FONT.regular,
                                    fontWeight: tool.bold ? '700' : '400',
                                    fontStyle: tool.italic ? 'italic' : 'normal',
                                    textDecorationLine: tool.underline ? 'underline' : 'none',
                                    fontSize: 13,
                                    color: c.text,
                                  }}
                                >
                                  {tool.label}
                                </Text>
                              )}
                            </Pressable>
                          )
                        )}
                      </ScrollView>
                    </View>
                  </View>
                ) : null}

                {/* 4. 3 Modular Action Pills: + Embed | + Components | + Attach */}
                <View style={{ flexDirection: 'row', gap: 8, marginBottom: 10 }}>
                  <PressScale
                    containerStyle={{ flex: 1 }}
                    disabled={embedLocked}
                    onPress={() => selectComposeType(type === 'Embed' ? 'Plain' : 'Embed')}
                    style={[
                      s.tile,
                      {
                        minHeight: 42,
                        paddingHorizontal: 10,
                        justifyContent: 'center',
                        gap: 6,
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
                        minHeight: 42,
                        paddingHorizontal: 10,
                        justifyContent: 'center',
                        gap: 6,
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

                  <PressScale
                    containerStyle={{ flex: 1 }}
                    onPress={() => {
                      if (files.length === 0) {
                        setAttachSheetOpen(true);
                      } else {
                        easeLayout();
                        setAttachmentsOpen((v) => !v);
                      }
                    }}
                    style={[
                      s.tile,
                      {
                        minHeight: 42,
                        paddingHorizontal: 10,
                        justifyContent: 'center',
                        gap: 6,
                      },
                      files.length > 0 && s.tileActive,
                    ]}
                  >
                    <Feather
                      name="paperclip"
                      size={14}
                      color={files.length > 0 ? c.accent : c.muted}
                    />
                    <Text
                      numberOfLines={1}
                      style={[
                        s.smallMedium,
                        { color: files.length > 0 ? c.accent : c.text },
                      ]}
                    >
                      {files.length > 0 ? `Attach (${files.length})` : 'Attach'}
                    </Text>
                  </PressScale>
                </View>

                {/* 5A. Modular Attachments Card */}
                {showAttachmentsCard ? (
                  <View style={[s.card, { marginBottom: 10 }]}>
                    <View
                      style={{
                        flexDirection: 'row',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        marginBottom: 8,
                      }}
                    >
                      <Text style={s.medium}>Attachments ({files.length}/10)</Text>
                      <View style={{ flexDirection: 'row', gap: 6 }}>
                        <Button
                          compact
                          quiet
                          icon="image"
                          title="Photos"
                          disabled={files.length >= 10}
                          onPress={pickPhotos}
                          style={{ paddingHorizontal: 10 }}
                        />
                        <Button
                          compact
                          quiet
                          icon="file"
                          title="Files"
                          disabled={files.length >= 10}
                          onPress={pickFiles}
                          style={{ paddingHorizontal: 10 }}
                        />
                      </View>
                    </View>

                    {files.length === 0 ? (
                      <Text style={[s.muted, { marginBottom: 0 }]}>
                        No files attached yet.
                      </Text>
                    ) : (
                      files.map((file) => (
                        <View
                          key={file.id}
                          style={{
                            flexDirection: 'row',
                            alignItems: 'center',
                            justifyContent: 'space-between',
                            gap: 8,
                            paddingVertical: 7,
                            borderTopWidth: 1,
                            borderColor: c.border,
                          }}
                        >
                          <Feather
                            name={file.isImage ? 'image' : 'file'}
                            size={15}
                            color={file.spoiler ? c.accent : c.muted}
                          />
                          <Text numberOfLines={1} style={[s.text, { flex: 1 }]}>
                            {file.name}
                          </Text>
                          {file.isImage ? (
                            <Pressable
                              onPress={() => toggleFileSpoiler(file.id)}
                              style={{
                                paddingHorizontal: 8,
                                paddingVertical: 4,
                                borderRadius: 7,
                                backgroundColor: file.spoiler ? '#19292D' : c.bg,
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
                          ) : null}
                          <Pressable
                            onPress={() => removeFile(file.id)}
                            hitSlop={8}
                            style={{ padding: 4 }}
                          >
                            <Feather name="x" size={16} color={c.danger} />
                          </Pressable>
                        </View>
                      ))
                    )}
                  </View>
                ) : null}

                {/* 5B. Inline Embeds Editor */}
                {type === 'Embed' ? (
                  <View style={{ marginBottom: 10 }}>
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
                          paddingHorizontal: 8,
                          paddingVertical: 4,
                          borderRadius: 7,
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
                    />
                  </View>
                ) : null}

                {/* 5C. Inline Components V2 Editor */}
                {type === 'Components' ? (
                  <View style={{ marginBottom: 10 }}>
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
                            paddingHorizontal: 8,
                            paddingVertical: 4,
                            borderRadius: 7,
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
                    />
                  </View>
                ) : null}

                {/* 6. 1-Row Delivery Flags Strip */}
                <View style={{ flexDirection: 'row', gap: 6, marginBottom: 8 }}>
                  <PressScale
                    containerStyle={{ flex: 1 }}
                    onPress={() => setMentions((v) => !v)}
                    style={[
                      s.tile,
                      {
                        minHeight: 38,
                        paddingHorizontal: 6,
                        justifyContent: 'center',
                      },
                      mentions && s.tileActive,
                    ]}
                  >
                    <Text
                      numberOfLines={1}
                      style={[
                        s.smallMedium,
                        { color: mentions ? c.accent : c.muted },
                      ]}
                    >
                      Mentions
                    </Text>
                  </PressScale>

                  <PressScale
                    containerStyle={{ flex: 1 }}
                    disabled={splitLocked}
                    onPress={() => setSplitEnabled((v) => !v)}
                    style={[
                      s.tile,
                      {
                        minHeight: 38,
                        paddingHorizontal: 6,
                        justifyContent: 'center',
                      },
                      splitting && s.tileActive,
                      splitLocked && s.tileDisabled,
                    ]}
                  >
                    <Text
                      numberOfLines={1}
                      style={[
                        s.smallMedium,
                        { color: splitting ? c.accent : c.muted },
                      ]}
                    >
                      Auto-Split
                    </Text>
                  </PressScale>

                  <PressScale
                    containerStyle={{ flex: 1 }}
                    disabled={silentLocked}
                    onPress={() => setF((old) => ({ ...old, silent: !old.silent }))}
                    style={[
                      s.tile,
                      {
                        minHeight: 38,
                        paddingHorizontal: 6,
                        justifyContent: 'center',
                      },
                      f.silent && s.tileActive,
                      silentLocked && s.tileDisabled,
                    ]}
                  >
                    <Text
                      numberOfLines={1}
                      style={[
                        s.smallMedium,
                        { color: f.silent ? c.accent : c.muted },
                      ]}
                    >
                      Silent
                    </Text>
                  </PressScale>

                  <PressScale
                    containerStyle={{ flex: 1 }}
                    disabled={noPreviewLocked}
                    onPress={() => setF((old) => ({ ...old, noPreview: !old.noPreview }))}
                    style={[
                      s.tile,
                      {
                        minHeight: 38,
                        paddingHorizontal: 6,
                        justifyContent: 'center',
                      },
                      !noPreviewLocked && f.noPreview && s.tileActive,
                      noPreviewLocked && s.tileDisabled,
                    ]}
                  >
                    <Text
                      numberOfLines={1}
                      style={[
                        s.smallMedium,
                        { color: !noPreviewLocked && f.noPreview ? c.accent : c.muted },
                      ]}
                    >
                      No Preview
                    </Text>
                  </PressScale>
                </View>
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
    if (successMsg) Alert.alert('Updated', successMsg);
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
      Alert.alert('Bot token needed', 'Paste a Discord bot token first.');
      return;
    }
    if ((d.bots || []).some((b) => (b.token || '').trim() === cleanToken)) {
      Alert.alert('Already added', 'This bot is already in your list.');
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
      Alert.alert('Invalid bot token', e.message);
    } finally {
      setAddingBot(false);
    }
  };

  const removeBot = (botItem) => {
    Alert.alert(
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
      Alert.alert('Could not fetch servers', e.message);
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
      Alert.alert(
        'Server Fetched',
        `Cached ${res.list.length} channels/threads, ${res.roles.length} roles, and ${res.emojis.length} emojis for ${srv.name}.`
      );
    } catch (e) {
      Alert.alert('Fetch Failed', e.message);
    } finally {
      setFetchingKey('');
    }
  };

  const confirmFetchGuild = (botItem, srv) => {
    const key = `${botItem.id}:${srv.id}`;
    const alreadyCached = !!guildStats[key]?.syncedAt;
    Alert.alert(
      alreadyCached ? 'Fetch server again?' : 'Fetch server data?',
      alreadyCached
        ? `Fetch channels, threads, roles, members, and emojis again for "${srv.name}"?`
        : `Fetch channels, threads, roles, members, and emojis for "${srv.name}"?`,
      [
        { text: 'Cancel', style: 'cancel' },
        { text: alreadyCached ? 'Fetch again' : 'Fetch', onPress: () => runFetchGuildCache(botItem, srv) },
      ]
    );
  };

  const confirmRemoveGuild = (botItem, srv) => {
    Alert.alert(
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
      Alert.alert('Missing fields', 'Enter both a webhook name and URL.');
      return;
    }
    if (!isWebhook(cleanUrl)) {
      Alert.alert('Invalid URL', 'Enter a valid Discord webhook URL.');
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
    Alert.alert(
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

  return (
    <View style={{ flex: 1 }}>
      {/* Top Header */}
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
          onPress={() => navigation?.goBack()}
          style={{
            height: BTN_HEIGHT,
            paddingHorizontal: 10,
            flexDirection: 'row',
            alignItems: 'center',
            gap: 6,
          }}
        >
          <Feather name="arrow-left" size={18} color={c.accent} />
          <Text style={[s.medium, { color: c.accent }]}>Back</Text>
        </Pressable>
        <Text style={s.title}>Credentials</Text>
        <View style={{ width: 68 }} />
      </View>

      <View style={{ paddingHorizontal: 18, marginBottom: 12 }}>
        <SegmentedTabs
          options={['Bots', 'Webhooks']}
          value={tab}
          onChange={(v) => {
            easeLayout();
            setTab(v);
          }}
          height={36}
          bg={c.card}
          radius={11}
          innerRadius={8}
        />
      </View>

      <FocusScrollView
        style={{ flex: 1 }}
        contentContainerStyle={{ paddingHorizontal: 18, paddingBottom: 42 }}
      >
        {tab === 'Bots' ? (
          <View>
            {/* Collapsible + Add Bot */}
            {!addBotOpen ? (
              <Button
                quiet
                icon="plus"
                title="Add Bot"
                onPress={() => {
                  easeLayout();
                  setAddBotOpen(true);
                }}
                style={{ marginBottom: 12 }}
              />
            ) : (
              <View style={s.card}>
                <View
                  style={{
                    flexDirection: 'row',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    marginBottom: 8,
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
            )}

            {(d.bots || []).length === 0 ? (
              <View style={s.card}>
                <Text style={[s.muted, { textAlign: 'center', marginBottom: 0 }]}>
                  No bots added yet. Tap Add Bot to store a bot token securely.
                </Text>
              </View>
            ) : (
              (d.bots || []).map((b) => {
                const isDef = d.defaultSender?.kind === 'bot' && d.defaultSender.id === b.id;
                const isExpanded = !!expandedBots[b.id];
                const botServers = Array.isArray(b.servers) ? b.servers : [];
                const isLoadingGuilds = loadingGuildsBotId === b.id;

                return (
                  <View key={b.id} style={[s.card, { padding: 12, marginBottom: 10 }]}>
                    {/* Compact Bot Header */}
                    <Pressable
                      onPress={() => {
                        easeLayout();
                        setExpandedBots((prev) => ({ ...prev, [b.id]: !prev[b.id] }));
                      }}
                      style={{
                        flexDirection: 'row',
                        alignItems: 'center',
                        gap: 10,
                      }}
                    >
                      <AvatarBadge
                        uri={b.avatarUrl}
                        fallback={b.name}
                        icon="cpu"
                        size={34}
                        accent={isDef}
                      />
                      <View style={{ flex: 1 }}>
                        <Text numberOfLines={1} style={s.medium}>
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
                          height: 28,
                          paddingHorizontal: 9,
                          borderRadius: 7,
                          backgroundColor: isDef ? '#19292D' : c.bg,
                          borderWidth: 1,
                          borderColor: isDef ? c.accent : c.border,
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
                        onPress={() => removeBot(b)}
                        hitSlop={8}
                        style={{ padding: 4 }}
                      >
                        <Feather name="trash-2" size={16} color={c.danger} />
                      </Pressable>
                    </Pressable>

                    {/* Action Strip: Select Server + Expand Toggle */}
                    <View style={{ flexDirection: 'row', gap: 8, marginTop: 10 }}>
                      <Pressable
                        disabled={isLoadingGuilds}
                        onPress={() => openSelectServer(b)}
                        style={{
                          flex: 1,
                          height: 36,
                          borderRadius: 9,
                          backgroundColor: c.bg,
                          borderWidth: 1,
                          borderColor: c.border,
                          flexDirection: 'row',
                          alignItems: 'center',
                          justifyContent: 'center',
                          gap: 6,
                        }}
                      >
                        <Feather name="server" size={14} color={c.accent} />
                        <Text style={s.smallMedium}>
                          {isLoadingGuilds ? 'Loading servers…' : 'Select Server'}
                        </Text>
                      </Pressable>

                      <Pressable
                        onPress={() => {
                          easeLayout();
                          setExpandedBots((prev) => ({ ...prev, [b.id]: !prev[b.id] }));
                        }}
                        style={{
                          height: 36,
                          paddingHorizontal: 12,
                          borderRadius: 9,
                          backgroundColor: c.bg,
                          borderWidth: 1,
                          borderColor: c.border,
                          flexDirection: 'row',
                          alignItems: 'center',
                          gap: 4,
                        }}
                      >
                        <Text style={[s.smallMedium, { color: c.muted }]}>
                          {botServers.length}
                        </Text>
                        <Feather
                          name={isExpanded ? 'chevron-up' : 'chevron-down'}
                          size={14}
                          color={c.muted}
                        />
                      </Pressable>
                    </View>

                    {/* Expanded Section: Added Servers (Server Name + Fetch + Remove) */}
                    {isExpanded ? (
                      <View
                        style={{
                          marginTop: 10,
                          paddingTop: 8,
                          borderTopWidth: 1,
                          borderColor: c.border,
                          gap: 6,
                        }}
                      >
                        {botServers.length === 0 ? (
                          <Text style={[s.muted, { marginBottom: 0, paddingVertical: 4 }]}>
                            No servers added yet. Tap Select Server to add one.
                          </Text>
                        ) : (
                          botServers.map((srv) => {
                            const statKey = `${b.id}:${srv.id}`;
                            const isFetching = fetchingKey === statKey;
                            const cachedCount = guildStats[statKey]?.channels;
                            return (
                              <View
                                key={srv.id}
                                style={{
                                  backgroundColor: c.bg,
                                  borderRadius: 9,
                                  borderWidth: 1,
                                  borderColor: c.border,
                                  paddingHorizontal: 10,
                                  paddingVertical: 8,
                                  flexDirection: 'row',
                                  alignItems: 'center',
                                  justifyContent: 'space-between',
                                  gap: 8,
                                }}
                              >
                                <View style={{ flex: 1 }}>
                                  <Text numberOfLines={1} style={s.smallMedium}>
                                    {srv.name}
                                  </Text>
                                  <Text numberOfLines={1} style={[s.muted, { marginBottom: 0 }]}>
                                    {typeof cachedCount === 'number'
                                      ? `${cachedCount} cached`
                                      : 'Not fetched'}
                                  </Text>
                                </View>

                                <Pressable
                                  disabled={!!fetchingKey}
                                  onPress={() => confirmFetchGuild(b, srv)}
                                  style={{
                                    height: 30,
                                    paddingHorizontal: 9,
                                    borderRadius: 7,
                                    backgroundColor: c.card,
                                    borderWidth: 1,
                                    borderColor: c.border,
                                    flexDirection: 'row',
                                    alignItems: 'center',
                                    gap: 4,
                                  }}
                                >
                                  <Feather name="download" size={12} color={c.accent} />
                                  <Text style={s.smallMedium}>
                                    {isFetching ? 'Fetching…' : 'Fetch'}
                                  </Text>
                                </Pressable>

                                <Pressable
                                  onPress={() => confirmRemoveGuild(b, srv)}
                                  hitSlop={6}
                                  style={{ padding: 4 }}
                                >
                                  <Feather name="x" size={15} color={c.danger} />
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
            {/* Collapsible + Add Webhook */}
            {!addHookOpen ? (
              <Button
                quiet
                icon="plus"
                title="Add Webhook"
                onPress={() => {
                  easeLayout();
                  setAddHookOpen(true);
                }}
                style={{ marginBottom: 12 }}
              />
            ) : (
              <View style={s.card}>
                <View
                  style={{
                    flexDirection: 'row',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    marginBottom: 8,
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
            )}

            {(d.webhooks || []).length === 0 ? (
              <View style={s.card}>
                <Text style={[s.muted, { textAlign: 'center', marginBottom: 0 }]}>
                  No webhooks added yet. Tap Add Webhook to save a webhook URL.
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
                        padding: 12,
                        marginBottom: 10,
                        flexDirection: 'row',
                        alignItems: 'center',
                        gap: 10,
                      },
                    ]}
                  >
                    <AvatarBadge
                      uri={h.avatarUrl}
                      fallback={h.name}
                      icon="link"
                      size={34}
                      accent={isDef}
                    />
                    <View style={{ flex: 1 }}>
                      <Text numberOfLines={1} style={s.medium}>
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
                        height: 28,
                        paddingHorizontal: 9,
                        borderRadius: 7,
                        backgroundColor: isDef ? '#19292D' : c.bg,
                        borderWidth: 1,
                        borderColor: isDef ? c.accent : c.border,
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
                      onPress={() => removeWebhook(h)}
                      hitSlop={8}
                      style={{ padding: 4 }}
                    >
                      <Feather name="trash-2" size={16} color={c.danger} />
                    </Pressable>
                  </View>
                );
              })
            )}
          </View>
        )}
      </FocusScrollView>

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

export function Settings({ cfg, save, navigation, onBackHome, onDirtyChange }) {
  const initialJsonRef = useRef('');
  const allowLeaveRef = useRef(false);
  const [d, setD] = useState(() => {
    const init = buildSettingsState(cfg);
    initialJsonRef.current = JSON.stringify(init);
    return init;
  });

  const isDirty = useMemo(() => JSON.stringify(d) !== initialJsonRef.current, [d]);

  useEffect(() => {
    onDirtyChange?.(isDirty);
  }, [isDirty, onDirtyChange]);

  useEffect(() => () => onDirtyChange?.(false), [onDirtyChange]);

  useEffect(() => {
    if (!navigation) return;
    const unsub = navigation.addListener('beforeRemove', (e) => {
      Keyboard.dismiss();
      if (!isDirty || allowLeaveRef.current) return;
      e.preventDefault();
      Alert.alert(
        'Discard unsaved changes?',
        'You have unsaved changes in Settings.',
        [
          { text: 'Keep editing', style: 'cancel' },
          {
            text: 'Discard',
            style: 'destructive',
            onPress: () => {
              allowLeaveRef.current = true;
              navigation.dispatch(e.data.action);
            },
          },
        ]
      );
    });
    return unsub;
  }, [navigation, isDirty]);

  const handleBack = () => {
    Keyboard.dismiss();
    if (navigation) {
      navigation.goBack();
    } else {
      onBackHome?.();
    }
  };

  const handleSave = async () => {
    const cleaned = {
      ...d,
      split: { ...(d.split || DEFAULT_SPLIT), maxParts: MAX_SPLIT_PARTS },
    };
    await save(cleaned);
    setD(cleaned);
    initialJsonRef.current = JSON.stringify(cleaned);
  };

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
            paddingHorizontal: 10,
            flexDirection: 'row',
            alignItems: 'center',
            gap: 6,
          }}
        >
          <Feather name="arrow-left" size={18} color={c.accent} />
          <Text style={[s.medium, { color: c.accent }]}>Back</Text>
        </Pressable>
        <Text style={s.title}>Settings</Text>
        <View style={{ width: 68 }} />
      </View>

      <FocusScrollView
        style={{ flex: 1 }}
        contentContainerStyle={{ paddingHorizontal: 18, paddingBottom: 42 }}
      >
        <View style={s.card}>
          <View
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              justifyContent: 'space-between',
              paddingVertical: 6,
            }}
          >
            <Text style={s.text}>Typing suggestions</Text>
            <Switch
              value={d.suggestionsEnabled !== false}
              onValueChange={(v) => setD({ ...d, suggestionsEnabled: v })}
              trackColor={{ true: c.accent }}
            />
          </View>
          <View
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              justifyContent: 'space-between',
              paddingVertical: 6,
            }}
          >
            <Text style={s.text}>Compress photos</Text>
            <Switch
              value={d.compressPhotos !== false}
              onValueChange={(v) => setD({ ...d, compressPhotos: v })}
              trackColor={{ true: c.accent }}
            />
          </View>
        </View>

        <Button title="Save" icon="save" onPress={handleSave} />
      </FocusScrollView>
    </View>
  );
}
