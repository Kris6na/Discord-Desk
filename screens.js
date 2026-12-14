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
import { fromMessage, parseDiscohookJson } from './load';
import Preview from './preview';
import {
  SearchablePickerModal,
  LayoutEditorWindow,
  getWebhooks,
  channelDisplay,
} from './windows';
import {
  discord,
  createThread,
  fetchServerData,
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
  verifyWebhookUrl,
  webhookAvatarUrl,
} from './api';

const SENT_HISTORY_KEY = 'discord_desk_sent_history_v1';
const SAVED_MESSAGES_KEY = 'discord_desk_saved_messages_v1';
const MAX_SENT_HISTORY = 25;

const fmtNum = (n) => Number(n || 0).toLocaleString('en-US');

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
  const hooks = getWebhooks(src);
  return {
    ...DEFAULT_CFG,
    ...src,
    webhooks: hooks,
    webhook: hooks[0]?.url || '',
    suggestionsEnabled: src.suggestionsEnabled !== false,
    split: { ...DEFAULT_SPLIT, ...(src.split || {}), maxParts: MAX_SPLIT_PARTS },
  };
}

function ComposeScrollArea({ children }) {
  return (
    <FocusScrollView
      style={{ flex: 1 }}
      contentContainerStyle={{ paddingHorizontal: 18, paddingBottom: 12 }}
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
  const hooks = useMemo(() => getWebhooks(cfg), [cfg]);
  const { keyboardVisible } = useKeyboardHeight();
  const [type, setType] = useState('Plain');
  const [composeMode, setComposeMode] = useState('Normal'); // 'Normal' | 'JSON' | 'Preview'
  const [composeSlideDir, setComposeSlideDir] = useState(0);
  const [editorMode, setEditorMode] = useState('Normal'); // 'Normal' | 'JSON' | 'Preview'
  const [editorSlideDir, setEditorSlideDir] = useState(0);
  const jsonScopeRef = useRef('compose');

  const [channel, setChannel] = useState('');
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

  const [useHook, setUseHook] = useState(false);
  const [hookId, setHookId] = useState('');
  const [editing, setEditing] = useState(null);
  const [savedTitle, setSavedTitle] = useState('');

  // Collapsible option cards on New Message: null | 'attachments' | 'flags' | 'dest'
  const [openOption, setOpenOption] = useState(null);
  const insidePanelTapRef = useRef(false);
  const touchStartRef = useRef({ x: 0, y: 0 });

  // Picker & action modals
  const [pickerModal, setPickerModal] = useState(null); // null | 'channel' | 'thread' | 'webhook'
  const [saveModalOpen, setSaveModalOpen] = useState(false);
  const [saveNameDraft, setSaveNameDraft] = useState('');
  const [leaveAfterSave, setLeaveAfterSave] = useState(false);
  const onLeaveAfterSaveRef = useRef(null);
  const [newThreadModalOpen, setNewThreadModalOpen] = useState(false);
  const [threadNameDraft, setThreadNameDraft] = useState('');

  // JSON window state (direct editor + undo/redo + import/export/apply/cancel)
  const [jsonText, setJsonText] = useState('');
  const [jsonUndoStack, setJsonUndoStack] = useState([]);
  const [jsonRedoStack, setJsonRedoStack] = useState([]);
  const [jsonBaseline, setJsonBaseline] = useState('');
  const [importModalOpen, setImportModalOpen] = useState(false);
  const [importDraft, setImportDraft] = useState('');

  const [ready, setReady] = useState(false);
  const [baselineSnapshot, setBaselineSnapshot] = useState(null);

  const bot = (cfg.token || '').trim().split('.')[0];
  const compressPhotos = cfg.compressPhotos !== false;
  const suggestionsEnabled = cfg.suggestionsEnabled !== false;
  const activeHook = useMemo(
    () => (useHook ? hooks.find((h) => h.id === hookId) || null : null),
    [useHook, hooks, hookId]
  );

  const activeGuildId = useMemo(() => {
    const chId = channel || activeHook?.channelId || '';
    if (!chId) return '';
    return list.find((x) => x.id === chId)?.guildId || '';
  }, [channel, activeHook, list]);

  const toggleOption = (key) => {
    easeLayout();
    setOpenOption((prev) => (prev === key ? null : key));
  };

  const loadServerCache = useCallback(() => {
    if (!bot) {
      setList([]);
      setRoles([]);
      setMembers([]);
      setEmojis([]);
      return;
    }
    Cache.getItem('channels')
      .then((v) => {
        const saved = v && JSON.parse(v);
        if (saved && saved.bot === bot) {
          setList(Array.isArray(saved.list) ? saved.list : []);
          setRoles(Array.isArray(saved.roles) ? saved.roles : []);
          setMembers(Array.isArray(saved.members) ? saved.members : []);
          setEmojis(Array.isArray(saved.emojis) ? saved.emojis : []);
        }
      })
      .catch(() => {});
  }, [bot]);

  useEffect(() => {
    loadServerCache();
  }, [loadServerCache]);

  // Reset or load draft session when entering New Message / Saved / Edit Sent
  const resetSession = useCallback(
    (initialLoad) => {
      loadServerCache();
      setComposeMode('Normal');
      setComposeSlideDir(0);
      setEditorMode('Normal');
      setEditorSlideDir(0);
      jsonScopeRef.current = 'compose';
      setOpenOption(null);
      setPickerModal(null);
      setSaveModalOpen(false);
      setLeaveAfterSave(false);
      onLeaveAfterSaveRef.current = null;
      setNewThreadModalOpen(false);
      setImportModalOpen(false);
      setBusy(false);
      setSendProgress('');
      setJsonText('');
      setJsonUndoStack([]);
      setJsonRedoStack([]);
      setJsonBaseline('');

      if (!initialLoad) {
        setType('Plain');
        setF(defaultFormFromCfg(cfg));
        setFiles([]);
        setMentions(false);
        setSplitEnabled(false);
        setChannel('');
        setUseHook(false);
        setHookId('');
        setEditing(null);
        setSavedTitle('');
      } else if (initialLoad.kind === 'saved') {
        const item = initialLoad.item;
        setType(item.type || 'Plain');
        setF({ ...defaultFormFromCfg(cfg), ...(item.f || {}) });
        setMentions(!!item.mentions);
        setSplitEnabled(!!item.splitEnabled);
        setChannel(item.channel || '');
        setUseHook(false);
        setHookId('');
        setSavedTitle(item.title || '');
        setEditing(null);
        setFiles([]);
      } else if (initialLoad.kind === 'editSent') {
        const { parsed, meta } = initialLoad;
        setType(parsed.type || 'Plain');
        setF({ ...defaultFormFromCfg(cfg), ...parsed.f, threadId: meta.threadId || '' });
        setMentions(false);
        setSplitEnabled(false);
        setSavedTitle('');
        if (meta.hook) {
          const matchedHook =
            hooks.find((h) => h.id === meta.hookId) ||
            hooks.find((h) => meta.hookUrl && h.url === meta.hookUrl) ||
            null;
          setUseHook(true);
          setHookId(matchedHook?.id || meta.hookId || '');
          setChannel(meta.channel || matchedHook?.channelId || '');
        } else {
          setUseHook(false);
          setHookId('');
          setChannel(meta.channel || '');
        }
        setEditing(meta);
        setFiles([]);
      }
      setBaselineSnapshot(null);
      setReady(true);
    },
    [cfg, loadServerCache]
  );

  // Track unsaved manual edits
  const formSnapshot = useMemo(
    () =>
      JSON.stringify({
        type,
        f,
        files: files.map((x) => x.id),
        mentions,
        splitEnabled,
        channel,
        useHook,
        hookId,
      }),
    [type, f, files, mentions, splitEnabled, channel, useHook, hookId]
  );

  useEffect(() => {
    if (ready && baselineSnapshot === null) {
      setBaselineSnapshot(formSnapshot);
    }
  }, [ready, baselineSnapshot, formSnapshot]);

  const isDirty = ready && baselineSnapshot !== null && formSnapshot !== baselineSnapshot;

  // Tapping outside an open option menu closes it.
  const handleContainerTouchStart = (e) => {
    const { pageX, pageY } = e.nativeEvent;
    touchStartRef.current = { x: pageX, y: pageY };
  };

  const handleContainerTouchEnd = (e) => {
    const inside = insidePanelTapRef.current;
    insidePanelTapRef.current = false;
    if (
      inside ||
      !openOption ||
      pickerModal ||
      saveModalOpen ||
      importModalOpen ||
      newThreadModalOpen
    ) {
      return;
    }
    const { pageX, pageY } = e.nativeEvent;
    const start = touchStartRef.current;
    if (Math.hypot(pageX - start.x, pageY - start.y) > 10) return;
    easeLayout();
    setOpenOption(null);
  };

  const markInsidePanel = () => {
    insidePanelTapRef.current = true;
  };

  // Apply SPOILER_ prefix to attached images when Mark as spoiler is enabled
  const effectiveFiles = useMemo(
    () =>
      files.map((file) => {
        if (f.spoilerImages && file.isImage) {
          const name = file.name.startsWith('SPOILER_')
            ? file.name
            : `SPOILER_${file.name}`;
          return { ...file, name, spoiler: true };
        }
        return { ...file, spoiler: false };
      }),
    [files, f.spoilerImages]
  );

  // An edit updates exactly one message, so never split while editing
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

  // JSON mode shows the whole, unsplit message so that Apply can't lose text
  const currentPayloadObject = useMemo(() => {
    const whole = buildMessage(type, f, mentions, effectiveFiles, emojis);
    if (activeHook) {
      return {
        ...whole,
        ...(f.username ? { username: f.username } : {}),
        ...(f.avatar ? { avatar_url: f.avatar } : {}),
        ...(f.threadName ? { thread_name: f.threadName } : {}),
      };
    }
    return whole;
  }, [type, f, mentions, effectiveFiles, emojis, activeHook]);

  const enterJsonMode = (dir = 1, scope = 'compose') => {
    const formatted = JSON.stringify(currentPayloadObject, null, 2);
    jsonScopeRef.current = scope;
    setJsonText(formatted);
    setJsonBaseline(formatted);
    setJsonUndoStack([]);
    setJsonRedoStack([]);
    if (scope === 'editor') {
      setEditorSlideDir(dir);
      setEditorMode('JSON');
    } else {
      setComposeSlideDir(dir);
      setComposeMode('JSON');
    }
  };

  const handleModeChange = (tab, scope = 'compose') => {
    const curMode = scope === 'editor' ? editorMode : composeMode;
    if (tab === curMode) return;
    Keyboard.dismiss();
    const dir = (TAB_ORDER[tab] ?? 0) >= (TAB_ORDER[curMode] ?? 0) ? 1 : -1;
    if (tab === 'JSON') {
      enterJsonMode(dir, scope);
    } else if (scope === 'editor') {
      setEditorSlideDir(dir);
      setEditorMode(tab);
    } else {
      setComposeSlideDir(dir);
      setComposeMode(tab);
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

  const applyJson = (onPlainApplied) => {
    try {
      const listParsed = parseDiscohookJson(jsonText);
      const first = listParsed[0];
      const converted = fromMessage(first);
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
      if (converted.type === 'Plain') {
        onPlainApplied?.();
      }
      Alert.alert('JSON Applied', 'Message fields updated from JSON.');
    } catch (e) {
      Alert.alert('Invalid JSON', e.message);
    }
  };

  const handleJsonApply = (onPlainApplied) => {
    let count = 1;
    try {
      count = parseDiscohookJson(jsonText).length;
    } catch {}
    if (count < 2) return applyJson(onPlainApplied);
    Alert.alert(
      `${count} messages found`,
      'The editor holds one message. Applying keeps only the first.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Keep first only',
          style: 'destructive',
          onPress: () => applyJson(onPlainApplied),
        },
      ]
    );
  };

  const handleJsonCancel = () => {
    Keyboard.dismiss();
    setJsonText(jsonBaseline);
    setJsonUndoStack([]);
    setJsonRedoStack([]);
    if (jsonScopeRef.current === 'editor') {
      setEditorSlideDir(-1);
      setEditorMode('Normal');
    } else {
      setComposeSlideDir(-1);
      setComposeMode('Normal');
    }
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

  // Select webhook and auto-fill channel name
  const handleSelectWebhook = async (selectedId) => {
    if (!selectedId) {
      setUseHook(false);
      setHookId('');
      setChannel('');
      return;
    }
    const found = hooks.find((h) => h.id === selectedId);
    if (!found) return;
    setUseHook(true);
    setHookId(found.id);
    if (found.channelId) {
      setChannel(found.channelId);
    }
    if (!found.channelId || !found.avatarUrl) {
      try {
        const info = await verifyWebhookUrl(found.url);
        const nextChannelId = info?.channel_id || found.channelId || '';
        const nextAvatarUrl = webhookAvatarUrl(info) || found.avatarUrl || '';
        const nextDiscordName = info?.name || found.discordName || '';
        if (nextChannelId && !found.channelId) {
          setChannel(nextChannelId);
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
          onSaveCfg?.({ ...cfg, webhooks: updatedHooks });
        }
      } catch {}
    }
  };

  // Attachments helpers
  const pickPhotos = async () => {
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
    }));
    easeLayout();
    setFiles((prev) => [...prev, ...next].slice(0, 10));
  };

  const pickFiles = async () => {
    const res = await DocumentPicker.getDocumentAsync({ multiple: true });
    if (res.canceled || !res.assets) return;
    const next = res.assets.map((a, idx) => ({
      id: `${Date.now()}-f-${idx}`,
      uri: a.uri,
      name: a.name || `file_${idx}`,
      mimeType: a.mimeType || 'application/octet-stream',
      isImage: (a.mimeType || '').startsWith('image/'),
    }));
    easeLayout();
    setFiles((prev) => [...prev, ...next].slice(0, 10));
  };

  // Embed & Components mutual exclusion and one-way enable
  const openEmbedWindow = (navigation) => {
    if (type === 'Components') return;
    Keyboard.dismiss();
    if (type !== 'Embed') {
      setType('Embed');
      if (!f.embeds || f.embeds.length === 0) {
        setF((old) => ({ ...old, embeds: [{ id: `${Date.now()}` }] }));
      }
    }
    setOpenOption(null);
    setEditorSlideDir(0);
    setEditorMode('Normal');
    navigation.navigate('LayoutEditor');
  };

  const openComponentsWindow = (navigation) => {
    if (type === 'Embed') return;
    Keyboard.dismiss();
    if (type !== 'Components') {
      setType('Components');
      if (!f.blocks || f.blocks.length === 0) {
        setF((old) => ({
          ...old,
          blocks: [{ id: `${Date.now()}`, kind: 'Text', text: '' }],
        }));
      }
    }
    setOpenOption(null);
    setEditorSlideDir(0);
    setEditorMode('Normal');
    navigation.navigate('LayoutEditor');
  };

  const disableLayoutMode = (navigation) => {
    Keyboard.dismiss();
    setType('Plain');
    setF((old) => ({ ...old, embeds: [], blocks: [] }));
    setEditorSlideDir(0);
    setEditorMode('Normal');
    navigation?.goBack();
  };

  const openSaveModal = (onLeave) => {
    onLeaveAfterSaveRef.current = onLeave || null;
    setLeaveAfterSave(!!onLeave);
    setSaveNameDraft(savedTitle);
    setSaveModalOpen(true);
  };

  // Save message to Saved Messages
  const confirmSaveMessage = async () => {
    const title = saveNameDraft.trim() || savedTitle || 'Saved Message';
    const snippet = (type === 'Embed' ? f.above : f.body || '').slice(0, 90);
    const entry = {
      id: `${Date.now()}`,
      title,
      type,
      snippet,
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

  // Destination readiness check: Send is grayed out unless a channel or webhook is selected
  const hasDestination = editing ? true : !!(activeHook || (channel || '').trim());
  const validationErr = checkParts(parts, effectiveFiles);
  const canSend = !busy && hasDestination && !validationErr;

  const performSend = async () => {
    if (!hasDestination) return;
    if (validationErr) {
      Alert.alert('Check message', validationErr);
      return;
    }
    if (!activeHook && !(cfg.token || '').trim()) {
      Alert.alert('Bot token needed', 'Add your bot token in Settings first.');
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
            cfg.token,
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

        // For Bot sending to a normal/announcement channel with a new thread name, create thread first
        if (!activeHook && newThreadName && !isForum) {
          setSendProgress('Creating thread...');
          const created = await createThread(cfg.token, channel, {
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
          if (activeHook) {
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
            const created = await createThread(cfg.token, channel, {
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
              cfg.token,
              `/channels/${targetId}/messages`,
              part.message,
              'POST',
              part.files
            );
          }

          if (res?.id) {
            const resolvedThreadId = createdThreadId || (f.threadId || '').trim() || '';
            sentEntries.push({
              id: res.id,
              channel: res.channel_id || resolvedThreadId || channel,
              channelName: activeHook
                ? `${activeHook.name} (${
                    newThreadName
                      ? `↳ ${newThreadName}`
                      : channelDisplay(list, res.channel_id || channel)
                  })`
                : newThreadName
                ? `↳ ${newThreadName}`
                : channelDisplay(list, resolvedThreadId || channel),
              hook: !!activeHook,
              hookId: activeHook?.id || '',
              hookUrl: activeHook?.url || '',
              threadId: resolvedThreadId,
              snippet: (part.message.content || '').slice(0, 90),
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

  const selectedChannelLabel = useMemo(() => {
    if (channel) {
      const hit = list.find((x) => x.id === channel);
      if (hit) return hit.name;
      if (activeHook) return `${activeHook.name} — Channel (${channel})`;
      return `Channel (${channel})`;
    }
    if (activeHook) return `${activeHook.name} (Webhook Channel)`;
    return list.length ? 'Select channel...' : 'No channels cached (sync in Settings)';
  }, [channel, list, activeHook]);

  const destSummary = useMemo(() => {
    const bits = [];
    if (activeHook) {
      const customName = (f.username || '').trim();
      bits.push(`Webhook: ${customName || activeHook.name}`);
    }
    if (f.threadId) {
      const th = threadChannels.find((t) => t.id === f.threadId);
      bits.push(`Thread: ${th ? th.label : f.threadId}`);
    } else if ((f.threadName || '').trim()) {
      bits.push(`New thread: ${f.threadName.trim()}`);
    }
    return bits.length ? bits.join(' · ') : 'Thread / Webhook';
  }, [activeHook, f.threadId, f.threadName, threadChannels]);

  const flagsActive = !!(f.silent || f.noPreview || f.spoilerImages);

  const value = {
    cfg,
    hooks,
    keyboardVisible,
    type,
    composeMode,
    setComposeMode,
    composeSlideDir,
    setComposeSlideDir,
    editorMode,
    setEditorMode,
    editorSlideDir,
    setEditorSlideDir,
    channel,
    list,
    roles,
    members,
    emojis,
    f,
    setF,
    files,
    setFiles,
    mentions,
    setMentions,
    splitEnabled,
    setSplitEnabled,
    busy,
    sendProgress,
    useHook,
    activeHook,
    activeGuildId,
    editing,
    savedTitle,
    openOption,
    toggleOption,
    setPickerModal,
    suggestionsEnabled,
    isDirty,
    resetSession,
    handleContainerTouchStart,
    handleContainerTouchEnd,
    markInsidePanel,
    effectiveFiles,
    splitting,
    maxLimit,
    mainText,
    parts,
    message,
    overCharLimit,
    jsonText,
    jsonUndoStack,
    jsonRedoStack,
    jsonValid,
    handleModeChange,
    handleJsonChange,
    handleJsonUndo,
    handleJsonRedo,
    handleJsonApply,
    handleJsonCancel,
    handleJsonExport,
    setImportDraft,
    setImportModalOpen,
    pickPhotos,
    pickFiles,
    openEmbedWindow,
    openComponentsWindow,
    disableLayoutMode,
    openSaveModal,
    hasDestination,
    validationErr,
    canSend,
    handleSendPress,
    selectedChannelLabel,
    destSummary,
    flagsActive,
  };

  return (
    <ComposeContext.Provider value={value}>
      {children}
        {/* Channel Picker Modal */}
        <SearchablePickerModal
          visible={pickerModal === 'channel'}
          title="Select Channel"
          items={textChannels}
          selectedId={channel}
          allowClear
          emptyText="No channels cached. Tap Sync server data in Settings."
          onSelect={(id) => {
            setUseHook(false);
            setHookId('');
            setChannel(id);
          }}
          onClose={() => setPickerModal(null)}
        />

        {/* Thread Picker Modal */}
        <SearchablePickerModal
          visible={pickerModal === 'thread'}
          title="Select Active Thread"
          items={threadChannels}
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

        {/* Webhook Picker Modal */}
        <SearchablePickerModal
          visible={pickerModal === 'webhook'}
          title="Select Saved Webhook"
          items={hooks.map((h) => ({
            id: h.id,
            name: h.name,
            subtitle: h.channelId
              ? channelDisplay(list, h.channelId)
              : 'Auto-detects channel on select',
          }))}
          selectedId={hookId}
          allowClear
          emptyText="No saved webhooks. Add one in Settings."
          onSelect={handleSelectWebhook}
          onClose={() => setPickerModal(null)}
        />

        {/* Create New Thread Modal */}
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

        {/* Save Message Title Modal */}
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

        {/* Import JSON Modal */}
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

function JsonEditorPane({ onPlainApplied }) {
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

                {/* 4-button row below the editor box: Import | Export | Apply | Cancel */}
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
                      onPress={() => handleJsonApply(onPlainApplied)}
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

function ComposeBottomBar({ mode = 'Normal' }) {
  const {
    keyboardVisible,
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

  return (
    <View style={{ paddingHorizontal: 18, paddingBottom: 12 }}>
      {mode === 'Normal' ? (
        <View>
          {!hasDestination ? (
            <Text style={[s.muted, { color: '#FF9E9E', marginBottom: 6 }]}>
              Select a channel or webhook to send.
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
    composeMode: mode,
    composeSlideDir: slideDir,
    channel,
    list,
    roles,
    members,
    emojis,
    f,
    setF,
    files,
    setFiles,
    mentions,
    setMentions,
    splitEnabled,
    setSplitEnabled,
    useHook,
    activeHook,
    activeGuildId,
    editing,
    savedTitle,
    openOption,
    toggleOption,
    setPickerModal,
    suggestionsEnabled,
    isDirty,
    resetSession,
    handleContainerTouchStart,
    handleContainerTouchEnd,
    markInsidePanel,
    effectiveFiles,
    splitting,
    maxLimit,
    mainText,
    parts,
    message,
    overCharLimit,
    handleModeChange,
    pickPhotos,
    pickFiles,
    openEmbedWindow,
    openComponentsWindow,
    openSaveModal,
    selectedChannelLabel,
    destSummary,
    flagsActive,
  } = useCompose();

  const lastLoadKeyRef = useRef(null);
  const allowLeaveRef = useRef(false);
  const loadKey = route?.params?.loadKey ?? 'default';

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

  const headerTitle = editing ? 'Editing Message' : savedTitle || 'New Message';

  return (
    <SuggestionsProvider
      enabled={suggestionsEnabled && mode === 'Normal'}
      channels={list}
      roles={roles}
      members={members}
      emojis={emojis}
      activeGuildId={activeGuildId}
    >
      <View
        style={{ flex: 1 }}
        onTouchStart={handleContainerTouchStart}
        onTouchEnd={handleContainerTouchEnd}
      >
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

          {/* 3-Mode Sliding Toggle: Normal | JSON | Preview */}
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
                    activeHook || editing?.hook
                      ? {
                          isWebhook: true,
                          name:
                            (f.username || '').trim() ||
                            activeHook?.discordName ||
                            activeHook?.name ||
                            'Webhook',
                          avatar: (f.avatar || '').trim() || activeHook?.avatarUrl || '',
                        }
                      : null
                  }
                />
              </View>
            ) : null}

            {mode === 'Normal' ? (
              <View>
                {/* Full-Width Channel Button */}
                {!editing ? (
                  <View style={{ marginBottom: 10 }}>
                    <Pressable
                      onPress={() => {
                        if (!useHook) setPickerModal('channel');
                      }}
                      style={{
                        width: '100%',
                        height: BTN_HEIGHT,
                        borderRadius: 10,
                        backgroundColor: c.card,
                        borderWidth: 1,
                        borderColor: channel ? c.accent : c.border,
                        paddingHorizontal: 14,
                        flexDirection: 'row',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                      }}
                    >
                      <Text
                        numberOfLines={1}
                        style={[
                          s.text,
                          { flex: 1, color: channel || activeHook ? c.text : c.muted },
                        ]}
                      >
                        {selectedChannelLabel}
                      </Text>
                      <Feather name="chevron-down" size={16} color={c.muted} />
                    </Pressable>

                    {/* Full-Width + Thread / Webhook Button */}
                    <Pressable
                      onTouchEnd={markInsidePanel}
                      onPress={() => toggleOption('dest')}
                      style={{
                        width: '100%',
                        height: BTN_HEIGHT,
                        borderRadius: 10,
                        backgroundColor: c.card,
                        borderWidth: 1,
                        borderColor:
                          openOption === 'dest' ||
                          activeHook ||
                          f.threadId ||
                          (f.threadName || '').trim()
                            ? c.accent
                            : c.border,
                        paddingHorizontal: 14,
                        marginTop: 8,
                        flexDirection: 'row',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                      }}
                    >
                      <View
                        style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flex: 1 }}
                      >
                        <Feather name="plus" size={16} color={c.accent} />
                        <Text numberOfLines={1} style={s.medium}>
                          {destSummary}
                        </Text>
                      </View>
                      <Feather
                        name={openOption === 'dest' ? 'chevron-up' : 'chevron-down'}
                        size={16}
                        color={c.muted}
                      />
                    </Pressable>

                    {openOption === 'dest' ? (
                      <View
                        onTouchEnd={markInsidePanel}
                        style={[s.card, { marginTop: 8, marginBottom: 0 }]}
                      >
                        <Text style={s.muted}>Webhook</Text>
                        <Button
                          compact
                          quiet
                          icon="link"
                          title={activeHook ? activeHook.name : 'Select saved webhook...'}
                          onPress={() => {
                            setPickerModal('webhook');
                          }}
                          style={{ justifyContent: 'space-between', marginBottom: 10 }}
                        />

                        {activeHook || editing?.hook ? (
                          <View style={{ marginBottom: 4 }}>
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

                        <Text style={s.muted}>Thread</Text>
                        <Button
                          compact
                          quiet
                          icon="hash"
                          title={
                            f.threadId
                              ? channelDisplay(threadChannels, f.threadId)
                              : (f.threadName || '').trim()
                              ? `New thread: ${f.threadName.trim()}`
                              : 'Select active thread...'
                          }
                          onPress={() => {
                            setPickerModal('thread');
                          }}
                          style={{ justifyContent: 'space-between' }}
                        />
                      </View>
                    ) : null}
                  </View>
                ) : null}

                {/* Message Text Box */}
                {type !== 'Components' ? (
                  <View style={{ marginBottom: 10 }}>
                    <View
                      style={{
                        flexDirection: 'row',
                        justifyContent: 'space-between',
                        marginBottom: 4,
                      }}
                    >
                      <Text style={[s.muted, { marginBottom: 0 }]}>Message</Text>
                      <Text
                        style={[
                          s.muted,
                          { marginBottom: 0 },
                          overCharLimit && { color: '#FF9E9E' },
                        ]}
                      >
                        {fmtNum(mainText.length)} / {fmtNum(maxLimit)}
                        {splitting
                          ? ` · ${parts.length} ${parts.length === 1 ? 'part' : 'parts'}`
                          : ''}
                      </Text>
                    </View>
                    <SuggestTextInput
                      allowTime
                      value={mainText}
                      onChangeText={(v) =>
                        setF((old) =>
                          type === 'Embed' ? { ...old, above: v } : { ...old, body: v }
                        )
                      }
                      multiline
                      textAlignVertical="top"
                      placeholder="Write a message..."
                      placeholderTextColor={c.muted}
                      style={[s.input, { minHeight: 112, marginBottom: 0 }]}
                    />
                  </View>
                ) : (
                  <View style={s.card}>
                    <Text style={s.medium}>Components V2 Mode Active</Text>
                    <Text style={[s.muted, { marginBottom: 0 }]}>
                      Tap the Components tile below to edit your layout blocks.
                    </Text>
                  </View>
                )}

                {/* Symmetrical 2x3 Configuration Grid */}
                <View style={{ gap: 8, marginBottom: 10 }}>
                  {/* Row 1: Attachments | Mentions */}
                  <View style={{ flexDirection: 'row', gap: 8 }}>
                    <PressScale
                      containerStyle={{ flex: 1 }}
                      onTouchEnd={markInsidePanel}
                      onPress={() => toggleOption('attachments')}
                      style={[
                        s.tile,
                        (openOption === 'attachments' || files.length > 0) && s.tileActive,
                      ]}
                    >
                      <Text style={s.medium}>Attachments</Text>
                      <Text
                        style={[
                          s.smallMedium,
                          { color: files.length > 0 ? c.accent : c.muted },
                        ]}
                      >
                        {files.length}/10
                      </Text>
                    </PressScale>

                    <PressScale
                      containerStyle={{ flex: 1 }}
                      onPress={() => setMentions((v) => !v)}
                      style={[s.tile, mentions && s.tileActive]}
                    >
                      <Text style={s.medium}>Mentions</Text>
                      <Text style={[s.smallMedium, { color: mentions ? c.accent : c.muted }]}>
                        {mentions ? 'On' : 'Off'}
                      </Text>
                    </PressScale>
                  </View>

                  {/* Row 2: Auto-Split | Flags */}
                  <View style={{ flexDirection: 'row', gap: 8 }}>
                    <PressScale
                      containerStyle={{ flex: 1 }}
                      onPress={() => setSplitEnabled((v) => !v)}
                      disabled={!!editing}
                      style={[s.tile, splitting && s.tileActive, editing && s.tileDisabled]}
                    >
                      <Text style={s.medium}>Auto-Split</Text>
                      <Text style={[s.smallMedium, { color: splitting ? c.accent : c.muted }]}>
                        {splitting ? 'On' : 'Off'}
                      </Text>
                    </PressScale>

                    <PressScale
                      containerStyle={{ flex: 1 }}
                      onTouchEnd={markInsidePanel}
                      onPress={() => toggleOption('flags')}
                      style={[s.tile, (openOption === 'flags' || flagsActive) && s.tileActive]}
                    >
                      <Text style={s.medium}>Flags</Text>
                      <Text
                        style={[s.smallMedium, { color: flagsActive ? c.accent : c.muted }]}
                      >
                        {flagsActive ? 'On' : 'Off'}
                      </Text>
                    </PressScale>
                  </View>

                  {/* Row 3: Embeds | Components */}
                  <View style={{ flexDirection: 'row', gap: 8 }}>
                    <PressScale
                      containerStyle={{ flex: 1 }}
                      disabled={type === 'Components'}
                      onPress={() => openEmbedWindow(navigation)}
                      style={[
                        s.tile,
                        type === 'Embed' && s.tileActive,
                        type === 'Components' && s.tileDisabled,
                      ]}
                    >
                      <Text style={s.medium}>Embeds</Text>
                      <Text
                        style={[
                          s.smallMedium,
                          { color: type === 'Embed' ? c.accent : c.muted },
                        ]}
                      >
                        {type === 'Embed' ? 'Enabled' : 'Off'}
                      </Text>
                    </PressScale>

                    <PressScale
                      containerStyle={{ flex: 1 }}
                      disabled={type === 'Embed'}
                      onPress={() => openComponentsWindow(navigation)}
                      style={[
                        s.tile,
                        type === 'Components' && s.tileActive,
                        type === 'Embed' && s.tileDisabled,
                      ]}
                    >
                      <Text style={s.medium}>Components</Text>
                      <Text
                        style={[
                          s.smallMedium,
                          { color: type === 'Components' ? c.accent : c.muted },
                        ]}
                      >
                        {type === 'Components' ? 'Enabled' : 'Off'}
                      </Text>
                    </PressScale>
                  </View>
                </View>

                {/* Expanded Attachments Card */}
                {openOption === 'attachments' ? (
                  <View onTouchEnd={markInsidePanel} style={s.card}>
                    <View style={{ flexDirection: 'row', gap: 8, marginBottom: 8 }}>
                      <View style={{ flex: 1 }}>
                        <Button
                          compact
                          quiet
                          icon="image"
                          title="Photos"
                          disabled={files.length >= 10}
                          onPress={() => {
                            pickPhotos();
                          }}
                        />
                      </View>
                      <View style={{ flex: 1 }}>
                        <Button
                          compact
                          quiet
                          icon="file"
                          title="Files"
                          disabled={files.length >= 10}
                          onPress={() => {
                            pickFiles();
                          }}
                        />
                      </View>
                    </View>

                    {files.length === 0 ? (
                      <Text style={[s.muted, { marginBottom: 0 }]}>
                        No files attached (up to 10).
                      </Text>
                    ) : (
                      files.map((file) => (
                        <View
                          key={file.id}
                          style={{
                            flexDirection: 'row',
                            alignItems: 'center',
                            justifyContent: 'space-between',
                            paddingVertical: 6,
                            borderTopWidth: 1,
                            borderColor: c.border,
                          }}
                        >
                          <Text
                            numberOfLines={1}
                            style={[s.text, { flex: 1, paddingRight: 8 }]}
                          >
                            {file.name}
                          </Text>
                          <Pressable
                            onPress={() => {
                              easeLayout();
                              setFiles((prev) => prev.filter((x) => x.id !== file.id));
                            }}
                            style={{ padding: 4 }}
                          >
                            <Feather name="x" size={16} color={c.danger} />
                          </Pressable>
                        </View>
                      ))
                    )}
                  </View>
                ) : null}

                {/* Expanded Flags Card */}
                {openOption === 'flags' ? (
                  <View onTouchEnd={markInsidePanel} style={s.card}>
                    <View
                      style={{
                        flexDirection: 'row',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        marginBottom: 8,
                      }}
                    >
                      <Text style={s.text}>Silent message</Text>
                      <Switch
                        value={!!f.silent}
                        onValueChange={(v) => {
                          setF((old) => ({ ...old, silent: v }));
                        }}
                        trackColor={{ true: c.accent }}
                      />
                    </View>
                    <View
                      style={{
                        flexDirection: 'row',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        marginBottom: 8,
                      }}
                    >
                      <Text style={s.text}>Hide link previews</Text>
                      <Switch
                        value={!!f.noPreview}
                        onValueChange={(v) => {
                          setF((old) => ({ ...old, noPreview: v }));
                        }}
                        trackColor={{ true: c.accent }}
                      />
                    </View>
                    <View
                      style={{
                        flexDirection: 'row',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                      }}
                    >
                      <Text style={s.text}>Mark as spoiler</Text>
                      <Switch
                        value={!!f.spoilerImages}
                        onValueChange={(v) => {
                          setF((old) => ({ ...old, spoilerImages: v }));
                        }}
                        trackColor={{ true: c.accent }}
                      />
                    </View>
                  </View>
                ) : null}
              </View>
            ) : null}
          </SlideView>
        </ComposeScrollArea>

        <ComposeBottomBar mode={mode} />
        <SuggestionsPopup onTouch={markInsidePanel} />
      </View>
    </SuggestionsProvider>
  );
}

export function LayoutEditor({ navigation }) {
  const {
    type,
    editorMode: mode,
    setEditorMode: setMode,
    editorSlideDir: slideDir,
    setEditorSlideDir: setSlideDir,
    list,
    roles,
    members,
    emojis,
    f,
    setF,
    activeHook,
    editing,
    activeGuildId,
    suggestionsEnabled,
    effectiveFiles,
    splitting,
    parts,
    message,
    handleModeChange,
    disableLayoutMode,
  } = useCompose();

  useEffect(() => {
    if (!navigation) return;
    const unsub = navigation.addListener('beforeRemove', () => {
      Keyboard.dismiss();
      setSlideDir(0);
      setMode('Normal');
    });
    return unsub;
  }, [navigation, setMode, setSlideDir]);

  const headerTitle = type === 'Embed' ? 'Embed Editor' : 'Components V2';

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

            <Button
              compact
              danger
              icon="trash-2"
              title="Disable"
              onPress={() => disableLayoutMode(navigation)}
              style={{ paddingHorizontal: 10 }}
            />
          </View>

          {/* 3-Mode Sliding Toggle: Normal | JSON | Preview */}
          <SegmentedTabs
            options={['Normal', 'JSON', 'Preview']}
            value={mode}
            onChange={(tab) => handleModeChange(tab, 'editor')}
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
            {mode === 'JSON' ? (
              <JsonEditorPane onPlainApplied={() => navigation.goBack()} />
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
                    activeHook || editing?.hook
                      ? {
                          isWebhook: true,
                          name:
                            (f.username || '').trim() ||
                            activeHook?.discordName ||
                            activeHook?.name ||
                            'Webhook',
                          avatar: (f.avatar || '').trim() || activeHook?.avatarUrl || '',
                        }
                      : null
                  }
                />
              </View>
            ) : null}

            {mode === 'Normal' ? (
              <LayoutEditorWindow
                mode={type}
                f={f}
                setF={setF}
                files={effectiveFiles}
                autoSplit={splitting}
              />
            ) : null}
          </SlideView>
        </ComposeScrollArea>

        <ComposeBottomBar mode={mode} />
        <SuggestionsPopup />
      </View>
    </SuggestionsProvider>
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

  const [hookName, setHookName] = useState('');
  const [hookUrl, setHookUrl] = useState('');
  const [addingHook, setAddingHook] = useState(false);

  const [refreshingCache, setRefreshingCache] = useState(false);
  const [cacheStats, setCacheStats] = useState(null);

  const isDirty = useMemo(() => JSON.stringify(d) !== initialJsonRef.current, [d]);
  const bot = (d.token || '').trim().split('.')[0];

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

  useEffect(() => {
    if (!bot) {
      setCacheStats(null);
      return;
    }
    Cache.getItem('channels')
      .then((v) => {
        const saved = v && JSON.parse(v);
        if (saved && saved.bot === bot) {
          setCacheStats({
            channels: (saved.list || []).length,
            roles: (saved.roles || []).length,
            emojis: (saved.emojis || []).length,
            members: (saved.members || []).length,
            time: saved.time || null,
          });
        } else {
          setCacheStats(null);
        }
      })
      .catch(() => {});
  }, [bot]);

  const refreshAllCache = async () => {
    if (!(d.token || '').trim()) {
      Alert.alert('Bot token needed', 'Enter your bot token first.');
      return;
    }
    setRefreshingCache(true);
    try {
      const res = await fetchServerData(d.token);
      const payload = {
        bot,
        list: res.list,
        roles: res.roles,
        members: res.members,
        emojis: res.emojis,
        time: Date.now(),
      };
      await Cache.setItem('channels', JSON.stringify(payload));
      setCacheStats({
        channels: res.list.length,
        roles: res.roles.length,
        emojis: res.emojis.length,
        members: res.members.length,
        time: payload.time,
      });
      Alert.alert(
        'Server Data Synced',
        `Synced ${res.list.length} channels/threads, ${res.roles.length} roles, ${res.emojis.length} emojis, and ${res.members.length} members.`
      );
    } catch (e) {
      Alert.alert('Sync Failed', e.message);
    } finally {
      setRefreshingCache(false);
    }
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
    let avatarUrl = '';
    let discordName = '';
    try {
      const info = await verifyWebhookUrl(cleanUrl);
      channelId = info?.channel_id || '';
      avatarUrl = webhookAvatarUrl(info);
      discordName = info?.name || '';
    } catch {}
    easeLayout();
    const nextHooks = [
      ...(d.webhooks || []),
      {
        id: `${Date.now()}`,
        name: label,
        url: cleanUrl,
        channelId,
        avatarUrl,
        discordName,
      },
    ];
    setD({ ...d, webhooks: nextHooks, webhook: nextHooks[0]?.url || '' });
    setHookName('');
    setHookUrl('');
    setAddingHook(false);
  };

  const removeWebhook = (id) => {
    easeLayout();
    const nextHooks = (d.webhooks || []).filter((h) => h.id !== id);
    setD({ ...d, webhooks: nextHooks, webhook: nextHooks[0]?.url || '' });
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
        <Field
          label="Bot token"
          value={d.token || ''}
          onChangeText={(v) => setD({ ...d, token: v.trim() })}
          secureTextEntry
          placeholder="Paste Discord bot token"
        />
        <Button
          quiet
          icon="refresh-cw"
          title={refreshingCache ? 'Syncing…' : 'Sync server data'}
          disabled={refreshingCache || !(d.token || '').trim()}
          onPress={refreshAllCache}
        />
        {cacheStats ? (
          <Text style={[s.muted, { marginTop: 8, marginBottom: 0 }]}>
            {cacheStats.channels} channels · {cacheStats.roles} roles · {cacheStats.emojis} emojis ·{' '}
            {cacheStats.members} members
          </Text>
        ) : null}

        <View style={{ marginTop: 20 }}>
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
            quiet
            icon="plus"
            title={addingHook ? 'Adding…' : 'Add webhook'}
            disabled={addingHook}
            onPress={addWebhook}
          />
          {(d.webhooks || []).map((h) => (
            <View key={h.id} style={{ flexDirection: 'row', alignItems: 'center', paddingVertical: 8 }}>
              <Text numberOfLines={1} style={[s.medium, { flex: 1 }]}>{h.name}</Text>
              <Pressable onPress={() => removeWebhook(h.id)} hitSlop={8} style={{ padding: 6 }}>
                <Feather name="trash-2" size={16} color={c.danger} />
              </Pressable>
            </View>
          ))}
        </View>

        <View style={{ marginTop: 12, marginBottom: 16 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingVertical: 8 }}>
            <Text style={s.text}>Typing suggestions</Text>
            <Switch
              value={d.suggestionsEnabled !== false}
              onValueChange={(v) => setD({ ...d, suggestionsEnabled: v })}
              trackColor={{ true: c.accent }}
            />
          </View>
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingVertical: 8 }}>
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
