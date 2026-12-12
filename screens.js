import { useState, useEffect, useRef, useMemo } from 'react';
import Cache from '@react-native-async-storage/async-storage';
import * as ImagePicker from 'expo-image-picker';
import * as DocumentPicker from 'expo-document-picker';
import { Text, View, Alert, Switch, Pressable, Image } from 'react-native';
import { Field, Button, Section, s, c } from './ui';
import { fromMessage } from './load';
import Preview from './preview';
import { Embeds, Blocks } from './editors';
import {
  RewriteModal,
  FormatModal,
  TemplatesModal,
  JsonModal,
  BackupModal,
  getWebhooks,
  channelDisplay,
  groupByServer,
} from './modals';
import {
  discord,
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
  sleep,
  GEMINI_MODELS,
  DEFAULT_GEMINI_PRIMARY,
  DEFAULT_GEMINI_FALLBACK,
  verifyBotToken,
  verifyWebhookUrl,
  verifyGeminiKey,
  fetchGeminiModels,
} from './api';

const SENT_HISTORY_KEY = 'sentHistory';
const GEMINI_MODELS_KEY = 'geminiModels';
const MAX_SENT_HISTORY = 15;

function formatBytes(bytes) {
  if (!bytes || bytes <= 0) return '';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function makeUniqueName(rawName, existingFiles, spoiler = false) {
  const clean =
    (rawName || 'file.bin')
      .replace(/^SPOILER_/i, '')
      .replace(/[^a-zA-Z0-9._-]/g, '_')
      .replace(/^_+|_+$/g, '') || 'file.bin';
  const dot = clean.lastIndexOf('.');
  const stem = dot > 0 ? clean.slice(0, dot) : clean;
  const ext = dot > 0 ? clean.slice(dot) : '';
  const used = new Set(existingFiles.map((f) => f.name.replace(/^SPOILER_/i, '').toLowerCase()));
  let candidate = `${stem}${ext}`;
  let counter = 2;
  while (used.has(candidate.toLowerCase())) {
    candidate = `${stem}_${counter}${ext}`;
    counter += 1;
  }
  return spoiler ? `SPOILER_${candidate}` : candidate;
}

function defaultFormFromCfg(cfg) {
  return {
    silent: !!cfg.defaultSilent,
    noPreview: !!cfg.defaultNoPreview,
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
    split: { ...DEFAULT_SPLIT, ...(src.split || {}) },
    geminiPrimary: src.geminiPrimary || DEFAULT_GEMINI_PRIMARY,
    geminiFallback: src.geminiFallback !== undefined ? src.geminiFallback : DEFAULT_GEMINI_FALLBACK,
  };
}

function extractMessageSnippet(msg, partFiles = []) {
  const clean = (t) => (t || '').replace(/\s+/g, ' ').trim();
  const content = clean(msg?.content);
  if (content) return content.slice(0, 72);
  if (Array.isArray(msg?.embeds) && msg.embeds.length) {
    const first = msg.embeds[0];
    const embedTxt = clean(first?.title || first?.description || first?.author?.name);
    if (embedTxt) return embedTxt.slice(0, 72);
    return `Embed (${msg.embeds.length})`;
  }
  if (Array.isArray(msg?.components) && msg.components.length) {
    const findText = (list) => {
      for (const comp of list || []) {
        if (comp.type === 10 && clean(comp.content)) return clean(comp.content);
        if (Array.isArray(comp.components)) {
          const inner = findText(comp.components);
          if (inner) return inner;
        }
      }
      return '';
    };
    const v2Txt = findText(msg.components);
    if (v2Txt) return v2Txt.slice(0, 72);
    return 'Components V2 message';
  }
  if (partFiles.length) return `${partFiles.length} attachment(s)`;
  return 'Sent message';
}

function ChannelPicker({ items, selectedId, selectedThreadId, onSelect, placeholder }) {
  const [query, setQuery] = useState('');
  const [toggled, setToggled] = useState({});

  const cleanQuery = query.trim().toLowerCase();

  const grouped = useMemo(() => {
    const filtered = !cleanQuery
      ? items
      : items.filter((x) => {
          const { guild, label } = channelDisplay(x);
          return (
            label.toLowerCase().includes(cleanQuery) ||
            guild.toLowerCase().includes(cleanQuery) ||
            (x.name || '').toLowerCase().includes(cleanQuery) ||
            (x.id || '').includes(cleanQuery)
          );
        });
    return groupByServer(filtered, (x) => channelDisplay(x).guild);
  }, [items, cleanQuery]);

  const collapseByDefault = !cleanQuery && grouped.length > 1 && items.length > 20;

  const isExpanded = (group, idx) => {
    if (cleanQuery || grouped.length <= 1) return true;
    if (toggled[group.guild] !== undefined) return toggled[group.guild];
    if (!collapseByDefault) return true;
    const hasSelected = group.items.some((x) =>
      x.isThread ? x.id === selectedThreadId : x.id === selectedId
    );
    return hasSelected || idx === 0;
  };

  if (!items.length) {
    return <Text style={s.muted}>No channels loaded yet. Tap Refresh to fetch your servers.</Text>;
  }

  return (
    <View style={{ backgroundColor: '#1A202A', borderRadius: 12, padding: 10, marginVertical: 8 }}>
      <Field
        label="Search channels or servers"
        value={query}
        onChangeText={setQuery}
        placeholder={placeholder || 'Type channel, thread, or server name...'}
      />
      {grouped.length === 0 ? (
        <Text style={s.muted}>No channels match "{query.trim()}".</Text>
      ) : (
        grouped.map((group, idx) => {
          const open = isExpanded(group, idx);
          return (
            <View key={group.guild} style={{ marginTop: idx === 0 ? 2 : 10 }}>
              <Pressable
                onPress={() =>
                  grouped.length > 1 &&
                  !cleanQuery &&
                  setToggled((old) => ({ ...old, [group.guild]: !open }))
                }
                style={{
                  flexDirection: 'row',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  paddingVertical: 6,
                  paddingHorizontal: 4,
                }}
              >
                <Text style={[s.muted, { color: c.accent, fontWeight: '700', marginVertical: 0 }]}>
                  {grouped.length > 1 && !cleanQuery ? (open ? '⌄ ' : '› ') : ''}
                  {group.guild} ({group.items.length})
                </Text>
              </Pressable>
              {open &&
                group.items.map((x) => {
                  const { label } = channelDisplay(x);
                  const active = x.isThread ? selectedThreadId === x.id : selectedId === x.id;
                  return (
                    <Button
                      key={x.id}
                      quiet={!active}
                      title={label}
                      onPress={() => onSelect(x)}
                    />
                  );
                })}
            </View>
          );
        })
      )}
    </View>
  );
}

export function Compose({ cfg }) {
  const hooks = useMemo(() => getWebhooks(cfg), [cfg]);
  const [type, setType] = useState(cfg.defaultType || 'Plain');
  const [channel, setChannel] = useState(cfg.channel || '');
  const [list, setList] = useState([]);
  const [roles, setRoles] = useState([]);
  const [emojis, setEmojis] = useState([]);
  const [liveModels, setLiveModels] = useState([]);
  const [f, setF] = useState(() => defaultFormFromCfg(cfg));
  const [files, setFiles] = useState([]);
  const [compressPhotos, setCompressPhotos] = useState(cfg.compressPhotos !== false);
  const [splitOpts, setSplitOpts] = useState(() => ({ ...DEFAULT_SPLIT, ...(cfg.split || {}) }));
  const [mentions, setMentions] = useState(!!cfg.defaultMentions);
  const [busy, setBusy] = useState(false);
  const [sendProgress, setSendProgress] = useState('');
  const [useHook, setUseHook] = useState(!!cfg.defaultUseWebhook && hooks.length > 0);
  const [hookId, setHookId] = useState(hooks[0]?.id || '');
  const [editing, setEditing] = useState(null);
  const [link, setLink] = useState('');
  const [history, setHistory] = useState([]);
  const [loadingHistoryId, setLoadingHistoryId] = useState('');
  const [undoState, setUndoState] = useState(null);
  const [formatTarget, setFormatTarget] = useState(null);
  const [view, setView] = useState('Editor');
  const [ready, setReady] = useState(false);
  const [modal, setModal] = useState(null);

  const activeHook = hooks.find((h) => h.id === hookId) || hooks[0];
  const autoSaveEnabled = cfg.autoSaveDraft !== false;

  const pendingDraftRef = useRef(null);
  const plainSelRef = useRef({ start: 0, end: 0, touched: false });
  const aboveSelRef = useRef({ start: 0, end: 0, touched: false });

  useEffect(() => {
    Cache.getItem(SENT_HISTORY_KEY)
      .then((v) => setHistory(v ? JSON.parse(v) : []))
      .catch(() => setHistory([]));
    Cache.getItem(GEMINI_MODELS_KEY)
      .then((v) => setLiveModels(v ? JSON.parse(v) : []))
      .catch(() => setLiveModels([]));
  }, []);

  useEffect(() => {
    if (!autoSaveEnabled) {
      setReady(true);
      return;
    }
    Cache.getItem('draft')
      .then((v) => {
        if (v) {
          const d = JSON.parse(v);
          if (d.type) setType(d.type);
          if (d.f) setF((old) => ({ ...old, ...d.f }));
          setEditing(d.editing || null);
          if (d.splitOpts) setSplitOpts({ ...DEFAULT_SPLIT, ...d.splitOpts });
        }
      })
      .catch(() => {})
      .finally(() => setReady(true));
  }, []);

  useEffect(() => {
    if (!ready) return;
    if (!autoSaveEnabled) {
      pendingDraftRef.current = null;
      Cache.removeItem('draft').catch(() => {});
      return;
    }
    const payload = { type, f, editing, splitOpts };
    pendingDraftRef.current = payload;
    const timer = setTimeout(() => {
      pendingDraftRef.current = null;
      Cache.setItem('draft', JSON.stringify(payload)).catch(() => {});
    }, 500);
    return () => clearTimeout(timer);
  }, [type, f, editing, splitOpts, ready, autoSaveEnabled]);

  useEffect(
    () => () => {
      if (pendingDraftRef.current && autoSaveEnabled) {
        Cache.setItem('draft', JSON.stringify(pendingDraftRef.current)).catch(() => {});
      }
    },
    [autoSaveEnabled]
  );

  const set = (k) => (v) => setF((old) => ({ ...old, [k]: v }));
  const setSplit = (patch) => setSplitOpts((old) => ({ ...old, ...patch }));

  const toggle = (k, label) => (
    <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginVertical: 8 }}>
      <Text style={s.text}>{label}</Text>
      <Switch value={!!f[k]} onValueChange={set(k)} trackColor={{ true: c.accent }} />
    </View>
  );

  const captureUndo = (label) => {
    setUndoState({ label, type, f, mentions, files, editing });
  };

  const applyUndo = () => {
    if (!undoState) return;
    setType(undoState.type);
    setF(undoState.f);
    setMentions(undoState.mentions);
    setFiles(undoState.files || []);
    setEditing(undoState.editing || null);
    setUndoState(null);
  };

  const resetEditor = (keepUndo = false) => {
    setF(defaultFormFromCfg(cfg));
    setFiles([]);
    setEditing(null);
    setMentions(!!cfg.defaultMentions);
    if (!keepUndo) setUndoState(null);
  };

  const clear = () =>
    Alert.alert('Clear this draft?', '', [
      { text: 'Cancel' },
      {
        text: 'Clear',
        onPress: () => {
          captureUndo('Clear draft');
          resetEditor(true);
        },
      },
    ]);

  const [open, setOpen] = useState(false);
  const [updated, setUpdated] = useState(null);
  const [loading, setLoading] = useState(false);
  const picked = useMemo(() => list.find((x) => x.id === channel), [list, channel]);
  const bot = (cfg.token || '').split('.')[0];

  useEffect(() => {
    Cache.getItem('channels')
      .then((v) => {
        const saved = v && JSON.parse(v);
        if (saved && saved.bot === bot) {
          setList(saved.list || []);
          setRoles(saved.roles || []);
          setEmojis(saved.emojis || []);
          setUpdated(saved.time);
        }
      })
      .catch(() => {});
  }, [bot]);

  const effectiveSplit = useMemo(
    () => (editing ? { ...splitOpts, enabled: false } : splitOpts),
    [editing, splitOpts]
  );
  const parts = useMemo(
    () => buildMessages(type, f, mentions, files, effectiveSplit),
    [type, f, mentions, files, effectiveSplit]
  );
  const message = useMemo(
    () => parts[0]?.message || buildMessage(type, f, mentions, files),
    [parts, type, f, mentions, files]
  );
  const problem = useMemo(
    () => checkParts(parts, files, effectiveSplit),
    [parts, files, effectiveSplit]
  );

  const threadId = (f.threadId || '').trim();
  const threadName = (f.threadName || '').trim();
  const hooked = editing ? editing.hook : useHook && !!activeHook;
  const effectiveThreadId = editing?.hook ? editing.threadId || threadId : threadId;
  const wrongType = editing?.v2 && type !== 'Components';

  const previewSender = useMemo(() => {
    if (!hooked) return null;
    return {
      isWebhook: true,
      name: (f.username || '').trim() || editing?.hookName || activeHook?.name || 'Webhook',
      avatar: (f.avatar || '').trim(),
    };
  }, [hooked, f.username, f.avatar, editing?.hookName, activeHook?.name]);

  const threadProblem =
    threadId && threadName
      ? 'Use either Thread ID or New thread title, not both.'
      : !editing && !hooked && picked?.type === 15 && !threadId && !threadName
        ? 'Forum channels need a New thread title (or an existing Thread ID).'
        : '';

  async function saveSentHistory(newEntries) {
    if (!newEntries.length) return;
    setHistory((prev) => {
      const seen = new Set(newEntries.map((e) => e.id));
      const next = [...newEntries, ...prev.filter((e) => !seen.has(e.id))].slice(0, MAX_SENT_HISTORY);
      Cache.setItem(SENT_HISTORY_KEY, JSON.stringify(next)).catch(() => {});
      return next;
    });
  }

  function clearHistory() {
    Alert.alert('Clear recent sent history?', 'Removes the quick-edit list from this device.', [
      { text: 'Cancel' },
      {
        text: 'Clear',
        onPress: () => {
          setHistory([]);
          Cache.removeItem(SENT_HISTORY_KEY).catch(() => {});
        },
      },
    ]);
  }

  async function pickPhotos() {
    if (files.length >= 10) return Alert.alert('Limit reached', 'Discord allows up to 10 attachments per message.');
    try {
      const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (!perm.granted) {
        return Alert.alert('Permission needed', 'Allow photo library access in Android Settings to pick images.');
      }
      const res = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['images', 'videos'],
        allowsMultipleSelection: true,
        selectionLimit: 10 - files.length,
        quality: compressPhotos ? 0.8 : 1,
      });
      if (res.canceled || !res.assets?.length) return;
      const added = [];
      for (const asset of res.assets) {
        const rawName = asset.fileName || asset.uri.split('/').pop() || 'image.jpg';
        const name = makeUniqueName(rawName, [...files, ...added]);
        const isImage = asset.type === 'image' || /\.(png|jpe?g|gif|webp)$/i.test(name);
        added.push({
          id: `${Date.now()}-${Math.random()}`,
          uri: asset.uri,
          name,
          size: asset.fileSize || 0,
          mimeType: asset.mimeType || (isImage ? 'image/jpeg' : 'video/mp4'),
          isImage,
          spoiler: false,
          description: '',
        });
      }
      setFiles((old) => [...old, ...added].slice(0, 10));
    } catch (e) {
      Alert.alert('Could not pick photos', e.message);
    }
  }

  async function pickDocuments() {
    if (files.length >= 10) return Alert.alert('Limit reached', 'Discord allows up to 10 attachments per message.');
    try {
      const res = await DocumentPicker.getDocumentAsync({
        type: '*/*',
        multiple: true,
        copyToCacheDirectory: true,
      });
      if (res.canceled || !res.assets?.length) return;
      const added = [];
      for (const asset of res.assets) {
        const name = makeUniqueName(asset.name, [...files, ...added]);
        const mime = asset.mimeType || 'application/octet-stream';
        const isImage = mime.startsWith('image/') || /\.(png|jpe?g|gif|webp)$/i.test(name);
        added.push({
          id: `${Date.now()}-${Math.random()}`,
          uri: asset.uri,
          name,
          size: asset.size || 0,
          mimeType: mime,
          isImage,
          spoiler: false,
          description: '',
        });
      }
      setFiles((old) => [...old, ...added].slice(0, 10));
    } catch (e) {
      Alert.alert('Could not pick files', e.message);
    }
  }

  function updateFile(id, patch) {
    setFiles((old) =>
      old.map((file) => {
        if (file.id !== id) return file;
        const next = { ...file, ...patch };
        if (typeof patch.spoiler === 'boolean') {
          const base = file.name.replace(/^SPOILER_/i, '');
          next.name = patch.spoiler ? `SPOILER_${base}` : base;
        }
        return next;
      })
    );
  }

  function removeFile(id) {
    setFiles((old) => old.filter((file) => file.id !== id));
  }

  function attachImageToEmbed(fileName, target) {
    const ref = `attachment://${fileName}`;
    setF((old) => {
      const embeds = [...(old.embeds || [])];
      if (!embeds.length) embeds.push({ id: `${Date.now()}` });
      const first = { ...embeds[0] };
      if (target === 'thumb') {
        first.thumb = ref;
      } else {
        first.images = first.images ? `${first.images.trim()}\n${ref}` : ref;
      }
      embeds[0] = first;
      return { ...old, embeds };
    });
    Alert.alert('Added to Embed 1', `${ref} placed in ${target === 'thumb' ? 'Thumbnail' : 'Embed Images'}.`);
  }

  function attachImageToV2Gallery(fileName) {
    const ref = `attachment://${fileName}`;
    setF((old) => {
      const blocks = [...(old.blocks || [])];
      const gIdx = blocks.findIndex((b) => b.kind === 'Gallery');
      if (gIdx >= 0) {
        const g = blocks[gIdx];
        blocks[gIdx] = { ...g, images: g.images ? `${g.images.trim()}\n${ref}` : ref };
      } else {
        blocks.push({ id: `${Date.now()}-${Math.random()}`, kind: 'Gallery', images: ref });
      }
      return { ...old, blocks };
    });
    Alert.alert('Added to V2 Gallery', `${ref} placed in Gallery block.`);
  }

  async function load() {
    setLoading(true);
    try {
      const data = await fetchServerData(cfg.token);
      setList(data.list);
      setRoles(data.roles);
      setEmojis(data.emojis);
      const time = new Date().toLocaleString();
      setUpdated(time);
      Cache.setItem('channels', JSON.stringify({ bot, time, ...data })).catch(() => {});
    } catch (e) {
      Alert.alert('Could not load channels', e.message);
    }
    setLoading(false);
  }

  async function send() {
    setBusy(true);
    let sentCount = 0;
    const sentRecords = [];
    const nowLabel = new Date().toLocaleString();
    try {
      if (editing) {
        setSendProgress('Saving…');
        const body = editBody(message);
        const editThreadId = editing.threadId || threadId || undefined;
        if (editing.hook) {
          await webhook(editing.hookUrl || activeHook.url, {
            id: editing.id,
            body,
            method: 'PATCH',
            threadId: editThreadId,
            files,
          });
        } else {
          await discord(cfg.token, `/channels/${editing.channel}/messages/${editing.id}`, body, 'PATCH', files);
        }
        sentRecords.push({
          id: editing.id,
          channel: editing.channel || '',
          threadId: editThreadId || '',
          hook: !!editing.hook,
          hookUrl: editing.hook ? editing.hookUrl || activeHook?.url : '',
          hookName: editing.hook ? editing.hookName || activeHook?.name || 'Webhook' : '',
          targetLabel: editing.hook
            ? `Webhook: ${editing.hookName || activeHook?.name || 'Saved webhook'}${editThreadId ? ' (Thread)' : ''}`
            : list.find((x) => x.id === editing.channel)?.name || `Channel ${editing.channel}`,
          snippet: extractMessageSnippet(message, files),
          type,
          sentAt: `${nowLabel} (edited)`,
        });
        sentCount = 1;
      } else {
        let activeThreadId = threadId || undefined;
        for (let idx = 0; idx < parts.length; idx += 1) {
          if (parts.length > 1) {
            setSendProgress(`Sending ${idx + 1}/${parts.length}…`);
            if (idx > 0) await sleep(splitOpts.delayMs || 1200);
          } else {
            setSendProgress('Sending…');
          }
          const part = parts[idx];
          let sentId = '';
          let sentChannel = '';
          let sentThread = activeThreadId || '';
          let targetLabel = '';

          if (hooked) {
            const res = await webhook(activeHook.url, {
              threadId: activeThreadId,
              files: part.files,
              body: {
                ...part.message,
                username: f.username || undefined,
                avatar_url: f.avatar || undefined,
                thread_name: idx === 0 && !activeThreadId && threadName ? threadName : undefined,
              },
            });
            sentId = res?.id || '';
            sentChannel = res?.channel_id || '';
            if (idx === 0 && !activeThreadId && threadName && res?.channel_id) {
              activeThreadId = res.channel_id;
              sentThread = res.channel_id;
            }
            targetLabel = `Webhook: ${activeHook.name}${sentThread ? ' (Thread)' : ''}`;
          } else if (idx === 0 && picked?.type === 15 && !activeThreadId) {
            const created = await discord(
              cfg.token,
              `/channels/${channel}/threads`,
              { name: threadName, message: part.message },
              'POST',
              part.files
            );
            if (created?.id) {
              activeThreadId = created.id;
              sentThread = created.id;
              sentChannel = created.id;
              sentId = created?.message?.id || created.id;
            }
            targetLabel = `Forum: ${threadName || picked?.label || channel}`;
          } else {
            const target = activeThreadId || channel;
            const sent = await discord(cfg.token, `/channels/${target}/messages`, part.message, 'POST', part.files);
            sentId = sent?.id || '';
            sentChannel = sent?.channel_id || target;
            if (idx === 0 && threadName && !activeThreadId && sent?.id) {
              const created = await discord(cfg.token, `/channels/${target}/messages/${sent.id}/threads`, {
                name: threadName,
              });
              if (created?.id) activeThreadId = created.id;
            }
            targetLabel =
              list.find((x) => x.id === sentChannel)?.name ||
              (activeThreadId && target === activeThreadId ? `Thread ${activeThreadId}` : picked?.name || `Channel ${sentChannel}`);
          }

          if (sentId) {
            const partTag = parts.length > 1 ? `[${idx + 1}/${parts.length}] ` : '';
            sentRecords.unshift({
              id: sentId,
              channel: sentChannel,
              threadId: sentThread,
              hook: hooked,
              hookUrl: hooked ? activeHook.url : '',
              hookName: hooked ? activeHook.name : '',
              targetLabel,
              snippet: `${partTag}${extractMessageSnippet(part.message, part.files)}`,
              type,
              sentAt: nowLabel,
            });
          }
          sentCount += 1;
        }
      }
      if (sentRecords.length) {
        await saveSentHistory(sentRecords);
      }
      resetEditor();
      Alert.alert(
        editing ? 'Message updated' : parts.length > 1 ? `Sent ${parts.length} messages` : 'Message sent'
      );
    } catch (e) {
      if (sentRecords.length) {
        await saveSentHistory(sentRecords);
      }
      const prefix =
        !editing && parts.length > 1 && sentCount > 0
          ? `Sent ${sentCount} of ${parts.length} messages before error:\n`
          : '';
      Alert.alert(editing ? 'Message not updated' : 'Message not sent', prefix + e.message);
    }
    setSendProgress('');
    setBusy(false);
  }

  async function loadMessage() {
    const ids = link.match(/\d{15,}/g) || [];
    const id = ids[ids.length - 1];
    const fromLink = ids.length > 1 ? ids[ids.length - 2] : '';
    const from = fromLink || threadId || channel;
    const hook = useHook && !!activeHook;
    if (!id || (!hook && !from)) return Alert.alert('Paste a message link');
    try {
      let msg;
      let resolvedThreadId = threadId || '';

      if (hook) {
        const knownThreadFromLink = fromLink && list.some((x) => x.id === fromLink && x.isThread);
        if (resolvedThreadId) {
          msg = await webhook(activeHook.url, { id, method: 'GET', threadId: resolvedThreadId });
        } else if (knownThreadFromLink) {
          try {
            msg = await webhook(activeHook.url, { id, method: 'GET', threadId: fromLink });
            resolvedThreadId = fromLink;
          } catch {
            msg = await webhook(activeHook.url, { id, method: 'GET' });
          }
        } else {
          try {
            msg = await webhook(activeHook.url, { id, method: 'GET' });
          } catch (firstErr) {
            if (!fromLink) throw firstErr;
            msg = await webhook(activeHook.url, { id, method: 'GET', threadId: fromLink });
            resolvedThreadId = fromLink;
          }
        }
      } else {
        msg = await discord(cfg.token, `/channels/${from}/messages/${id}`);
      }

      const d = fromMessage(msg);
      setType(d.type);
      setF({ ...d.f, threadId: resolvedThreadId });
      setFiles([]);
      setLink('');
      setUndoState(null);
      setView('Editor');
      setEditing({
        id,
        channel: from,
        hook,
        hookUrl: hook ? activeHook.url : undefined,
        hookName: hook ? activeHook.name : undefined,
        threadId: resolvedThreadId || undefined,
        v2: d.type === 'Components',
      });
    } catch (e) {
      Alert.alert('Could not load message', e.message);
    }
  }

  async function loadHistoryEntry(item) {
    if (item.hook && !item.hookUrl) {
      return Alert.alert('Webhook missing', 'This message no longer has a saved webhook URL.');
    }
    if (!item.hook && !cfg.token) {
      return Alert.alert('Bot token needed', 'Add your bot token in Settings to load bot messages.');
    }
    setLoadingHistoryId(item.id);
    try {
      const msg = item.hook
        ? await webhook(item.hookUrl, { id: item.id, method: 'GET', threadId: item.threadId || undefined })
        : await discord(cfg.token, `/channels/${item.channel}/messages/${item.id}`);
      const d = fromMessage(msg);
      setType(d.type);
      setF({ ...d.f, threadId: item.threadId || '' });
      if (!item.hook && item.channel) setChannel(item.channel);
      setFiles([]);
      setUndoState(null);
      setView('Editor');
      setEditing({
        id: item.id,
        channel: item.channel,
        hook: !!item.hook,
        hookUrl: item.hook ? item.hookUrl : undefined,
        hookName: item.hook ? item.hookName : undefined,
        threadId: item.threadId || undefined,
        v2: d.type === 'Components',
      });
    } catch (e) {
      Alert.alert('Could not load recent message', e.message);
    }
    setLoadingHistoryId('');
  }

  function askLoadHistory(item) {
    Alert.alert('Edit this sent message?', `${item.snippet}\n\nReplaces your current draft.`, [
      { text: 'Cancel' },
      { text: 'Load', onPress: () => loadHistoryEntry(item) },
    ]);
  }

  function openFormatModal() {
    if (type === 'Plain') {
      const txt = f.body || '';
      const raw = plainSelRef.current;
      const start = raw.touched ? Math.max(0, Math.min(raw.start, txt.length)) : txt.length;
      const end = raw.touched ? Math.max(start, Math.min(raw.end, txt.length)) : txt.length;
      setFormatTarget({ key: 'body', start, end, selectedText: txt.slice(start, end) });
    } else if (type === 'Embed') {
      const txt = f.above || '';
      const raw = aboveSelRef.current;
      const start = raw.touched ? Math.max(0, Math.min(raw.start, txt.length)) : txt.length;
      const end = raw.touched ? Math.max(start, Math.min(raw.end, txt.length)) : txt.length;
      setFormatTarget({ key: 'above', start, end, selectedText: txt.slice(start, end) });
    } else {
      setFormatTarget(null);
    }
    setModal('format');
  }

  function insertSnippet(snippet) {
    if (type === 'Plain' || type === 'Embed') {
      const key = type === 'Plain' ? 'body' : 'above';
      const selRef = type === 'Plain' ? plainSelRef : aboveSelRef;
      setF((old) => {
        const prev = old[key] || '';
        const target = formatTarget && formatTarget.key === key ? formatTarget : null;
        const start = target ? Math.max(0, Math.min(target.start, prev.length)) : prev.length;
        const end = target ? Math.max(start, Math.min(target.end, prev.length)) : prev.length;
        const before = prev.slice(0, start);
        const after = prev.slice(end);
        let nextText;
        let nextCursor;
        if (end > start) {
          nextText = before + snippet + after;
          nextCursor = before.length + snippet.length;
        } else {
          const padBefore = before.length > 0 && !/[\s(\[{]$/.test(before) && !/^[\s.,!?;:\])}]/.test(snippet) ? ' ' : '';
          const padAfter = after.length > 0 && !/^[\s.,!?;:\])}]/.test(after) && !/[\s(\[{]$/.test(snippet) ? ' ' : '';
          nextText = before + padBefore + snippet + padAfter + after;
          nextCursor = before.length + padBefore.length + snippet.length;
        }
        selRef.current = { start: nextCursor, end: nextCursor, touched: true };
        return { ...old, [key]: nextText };
      });
    } else {
      const blocks = [...(f.blocks || [])];
      if (blocks.length && blocks[blocks.length - 1].kind === 'Text') {
        const last = blocks[blocks.length - 1];
        blocks[blocks.length - 1] = { ...last, text: last.text ? `${last.text} ${snippet}` : snippet };
      } else {
        blocks.push({ id: `${Date.now()}-${Math.random()}`, kind: 'Text', text: snippet });
      }
      setF((old) => ({ ...old, blocks }));
    }
  }

  const askLoad = () =>
    Alert.alert('Load this message?', 'It replaces your current draft.', [
      { text: 'Cancel' },
      { text: 'Load', onPress: loadMessage },
    ]);

  const confirm = () => {
    if (!editing && cfg.confirmSend === false) {
      send();
      return;
    }
    const hookLabel = editing?.hookName || activeHook?.name || 'webhook';
    const targetDesc = hooked
      ? `Through ${hookLabel}${effectiveThreadId ? ` (Thread ${effectiveThreadId})` : ''}`
      : effectiveThreadId
        ? `Thread ${effectiveThreadId}`
        : picked?.name || `Channel ${editing?.channel || channel}`;
    Alert.alert(
      editing ? 'Save changes to this message?' : parts.length > 1 ? `Send as ${parts.length} split messages?` : 'Send this message?',
      `${targetDesc}${parts.length > 1 ? `\n${parts.length} parts • ${(splitOpts.delayMs / 1000).toFixed(1)}s pace` : ''}${files.length ? `\n${files.length} file${files.length > 1 ? 's' : ''} attached` : ''}`,
      [
        { text: 'Cancel' },
        { text: editing ? 'Save' : parts.length > 1 ? `Send ${parts.length} parts` : 'Send', onPress: send },
      ]
    );
  };

  const exportPayload = useMemo(() => {
    if (modal !== 'json') return null;
    if (parts.length > 1) return { messages: parts.map((p) => ({ data: p.message })) };
    if (hooked) {
      return {
        ...message,
        ...(f.username ? { username: f.username } : {}),
        ...(f.avatar ? { avatar_url: f.avatar } : {}),
        ...(threadName ? { thread_name: threadName } : {}),
      };
    }
    return message;
  }, [modal, parts, hooked, message, f.username, f.avatar, threadName]);

  return (
    <View>
      <View style={{ flexDirection: 'row', gap: 6, marginBottom: 8 }}>
        <View style={{ flex: 1 }}><Button quiet title="✨ Format" onPress={openFormatModal} /></View>
        <View style={{ flex: 1 }}><Button quiet title="📁 Templates" onPress={() => setModal('templates')} /></View>
        <View style={{ flex: 1 }}><Button quiet title="{ } JSON" onPress={() => setModal('json')} /></View>
      </View>

      {hooks.length > 0 && !editing && (
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginVertical: 8 }}>
          <Text style={s.text}>Use webhook</Text>
          <Switch
            value={useHook}
            onValueChange={(v) => {
              setUseHook(v);
              if (v) {
                setF((old) => ({
                  ...old,
                  username: old.username || cfg.defaultWebhookName || '',
                  avatar: old.avatar || cfg.defaultWebhookAvatar || '',
                }));
              }
            }}
            trackColor={{ true: c.accent }}
          />
        </View>
      )}

      {hooked && !editing && (
        <>
          {hooks.length > 1 && (
            <View style={{ marginBottom: 6 }}>
              <Text style={s.muted}>Choose webhook</Text>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
                {hooks.map((h) => (
                  <Button
                    key={h.id}
                    quiet={activeHook?.id !== h.id}
                    title={h.name}
                    onPress={() => setHookId(h.id)}
                  />
                ))}
              </View>
            </View>
          )}
          <Field label="Display name (optional)" value={f.username || ''} onChangeText={set('username')} maxLength={80} />
          <Field label="Avatar URL (optional)" value={f.avatar || ''} onChangeText={set('avatar')} />
        </>
      )}

      <Section title={`Edit a sent message${history.length ? ` (${history.length} recent)` : ''}`}>
        <Field label="Message link" value={link} onChangeText={setLink} />
        <Button quiet title="Load from link" disabled={!link} onPress={askLoad} />

        {history.length > 0 && (
          <View style={{ marginTop: 10 }}>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 4 }}>
              <Text style={[s.muted, { color: c.accent, fontWeight: '700', marginVertical: 0 }]}>
                Recent sent (tap to edit)
              </Text>
              <Pressable onPress={clearHistory} style={{ paddingVertical: 4, paddingHorizontal: 8 }}>
                <Text style={[s.muted, { marginVertical: 0 }]}>Clear list</Text>
              </Pressable>
            </View>
            {history.map((item) => (
              <Pressable
                key={item.id}
                disabled={loadingHistoryId === item.id}
                onPress={() => askLoadHistory(item)}
                style={[
                  s.card,
                  {
                    padding: 12,
                    marginBottom: 8,
                    opacity: loadingHistoryId === item.id ? 0.5 : 1,
                  },
                ]}
              >
                <Text style={[s.text, { fontWeight: '700' }]} numberOfLines={1}>
                  {loadingHistoryId === item.id ? 'Loading…' : item.snippet}
                </Text>
                <Text style={[s.muted, { marginVertical: 2 }]} numberOfLines={1}>
                  {item.targetLabel} • {item.sentAt}
                </Text>
              </Pressable>
            ))}
          </View>
        )}
      </Section>

      {editing && (
        <Text style={[s.muted, { color: c.accent }]}>
          Editing a sent message{editing.threadId ? ` (locked to thread ${editing.threadId})` : ''}. Use Clear all to cancel.
        </Text>
      )}

      <Field label="Channel ID" value={channel} onChangeText={setChannel} keyboardType="number-pad" />
      {picked && <Text style={s.muted}>{picked.name}</Text>}

      <View style={{ flexDirection: 'row', gap: 8 }}>
        <View style={{ flex: 2 }}>
          <Button
            quiet
            title={open ? 'Hide channels' : 'Choose channel'}
            onPress={() => {
              setOpen(!open);
              if (!open && !list.length && cfg.token) load();
            }}
          />
        </View>
        <View style={{ flex: 1 }}>
          <Button quiet title={loading ? 'Loading…' : '↻ Refresh'} onPress={load} disabled={loading || !cfg.token} />
        </View>
      </View>

      {updated && <Text style={s.muted}>Channel list updated {updated}</Text>}
      {open && (
        <ChannelPicker
          items={list}
          selectedId={channel}
          selectedThreadId={threadId}
          onSelect={(x) => {
            if (x.isThread) {
              setF((old) => ({ ...old, threadId: x.id, threadName: '' }));
            } else {
              setChannel(x.id);
            }
            setOpen(false);
          }}
        />
      )}

      <Section title="Thread & Forum Post" start={!!(threadId || threadName)}>
        <Field
          label="Thread ID (optional — post inside existing thread)"
          value={f.threadId || ''}
          onChangeText={set('threadId')}
          keyboardType="number-pad"
          placeholder="Paste thread or forum post ID"
        />
        {!editing && (
          <Field
            label="New thread / forum post title (optional)"
            value={f.threadName || ''}
            onChangeText={set('threadName')}
            maxLength={100}
            autoCapitalize="sentences"
            placeholder="Creates a new thread or forum post"
          />
        )}
      </Section>

      <Section title={`Attachments & Photos (${files.length}/10)`} start={files.length > 0}>
        <View style={{ flexDirection: 'row', gap: 8, marginBottom: 6 }}>
          <View style={{ flex: 1 }}>
            <Button quiet title="🖼️ Pick Photos" onPress={pickPhotos} disabled={files.length >= 10} />
          </View>
          <View style={{ flex: 1 }}>
            <Button quiet title="📎 Pick Files" onPress={pickDocuments} disabled={files.length >= 10} />
          </View>
        </View>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginVertical: 4 }}>
          <Text style={[s.text, { flex: 1, paddingRight: 8 }]}>Compress large photos (~80% quality)</Text>
          <Switch value={compressPhotos} onValueChange={setCompressPhotos} trackColor={{ true: c.accent }} />
        </View>
        <Text style={s.muted}>
          Attach photos or files directly from your phone (up to 10 files, 10 MB standard limit). Photos can also be placed inside Embeds or V2 Galleries.
        </Text>

        {files.map((file) => {
          const over10Mb = file.size > 10 * 1024 * 1024;
          return (
            <View key={file.id} style={[s.card, { padding: 12, marginTop: 8, marginBottom: 4 }]}>
              <View style={{ flexDirection: 'row', gap: 10, alignItems: 'center' }}>
                {file.isImage && (
                  <Image source={{ uri: file.uri }} style={{ width: 54, height: 54, borderRadius: 8 }} />
                )}
                <View style={{ flex: 1 }}>
                  <Text style={[s.text, { fontWeight: '700' }]} numberOfLines={1}>{file.name}</Text>
                  <Text style={s.muted}>
                    {formatBytes(file.size) || 'Ready to upload'}
                    {over10Mb ? ' • Over 10 MB (requires boosted server)' : ''}
                  </Text>
                </View>
                <Button quiet title="✕" onPress={() => removeFile(file.id)} />
              </View>

              <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginTop: 6 }}>
                <Text style={s.text}>Mark as spoiler</Text>
                <Switch
                  value={!!file.spoiler}
                  onValueChange={(v) => updateFile(file.id, { spoiler: v })}
                  trackColor={{ true: c.accent }}
                />
              </View>

              <Field
                label="Alt text / description (optional)"
                value={file.description || ''}
                onChangeText={(v) => updateFile(file.id, { description: v })}
                placeholder="Describe this file..."
                autoCapitalize="sentences"
                maxLength={1024}
              />

              {file.isImage && type === 'Embed' && (
                <View style={{ flexDirection: 'row', gap: 6 }}>
                  <View style={{ flex: 1 }}>
                    <Button quiet title="Use in Embed Image" onPress={() => attachImageToEmbed(file.name, 'image')} />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Button quiet title="Use as Thumbnail" onPress={() => attachImageToEmbed(file.name, 'thumb')} />
                  </View>
                </View>
              )}

              {file.isImage && type === 'Components' && (
                <Button quiet title="Add to V2 Gallery" onPress={() => attachImageToV2Gallery(file.name)} />
              )}
            </View>
          );
        })}
      </Section>

      {!editing && (
        <Section
          title={`Auto-Split Long Messages (${splitOpts.enabled ? `${parts.length}/${splitOpts.maxParts} parts` : 'Off'})`}
          start={parts.length > 1}
        >
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginVertical: 6 }}>
            <Text style={s.text}>Split automatically when over limit</Text>
            <Switch
              value={!!splitOpts.enabled}
              onValueChange={(v) => setSplit({ enabled: v })}
              trackColor={{ true: c.accent }}
            />
          </View>

          {splitOpts.enabled && (
            <>
              <Text style={s.muted}>Preferred break point</Text>
              <View style={{ flexDirection: 'row', gap: 6, marginBottom: 6 }}>
                {[
                  ['paragraph', 'Paragraph'],
                  ['line', 'Line'],
                  ['sentence', 'Sentence'],
                ].map(([val, lbl]) => (
                  <View key={val} style={{ flex: 1 }}>
                    <Button quiet={splitOpts.boundary !== val} title={lbl} onPress={() => setSplit({ boundary: val })} />
                  </View>
                ))}
              </View>

              <Text style={s.muted}>Part labels</Text>
              <View style={{ flexDirection: 'row', gap: 6, marginBottom: 6 }}>
                {[
                  ['none', 'None'],
                  ['paren', '(1/3)'],
                  ['word', 'Part 1/3'],
                ].map(([val, lbl]) => (
                  <View key={val} style={{ flex: 1 }}>
                    <Button quiet={splitOpts.label !== val} title={lbl} onPress={() => setSplit({ label: val })} />
                  </View>
                ))}
              </View>

              <Text style={s.muted}>Max messages per send (hard cap {HARD_LIMITS.maxPartsCap})</Text>
              <View style={{ flexDirection: 'row', gap: 6, marginBottom: 6 }}>
                {[5, 10, 20].map((n) => (
                  <View key={n} style={{ flex: 1 }}>
                    <Button quiet={splitOpts.maxParts !== n} title={`${n} max`} onPress={() => setSplit({ maxParts: n })} />
                  </View>
                ))}
              </View>

              <Text style={s.muted}>Send pace (rate-limit protection)</Text>
              <View style={{ flexDirection: 'row', gap: 6, marginBottom: 6 }}>
                {[
                  [600, '0.6s Fast'],
                  [1200, '1.2s Safe'],
                  [2500, '2.5s Slow'],
                ].map(([ms, lbl]) => (
                  <View key={ms} style={{ flex: 1 }}>
                    <Button quiet={splitOpts.delayMs !== ms} title={lbl} onPress={() => setSplit({ delayMs: ms })} />
                  </View>
                ))}
              </View>

              <Text style={s.muted}>
                Logical limits: up to {splitOpts.maxParts} messages and {HARD_LIMITS.maxTotalChars.toLocaleString()} total characters per send. Open ``` code blocks close and reopen cleanly across splits.
              </Text>
            </>
          )}
        </Section>
      )}

      <View style={{ flexDirection: 'row', gap: 8, marginTop: 12 }}>
        {['Plain', 'Embed', 'Components'].map((t) => (
          <View key={t} style={{ flex: 1 }}>
            <Button quiet={t !== type} title={t === 'Components' ? 'V2' : t} onPress={() => setType(t)} />
          </View>
        ))}
      </View>

      <View style={{ flexDirection: 'row', gap: 8, marginVertical: 8 }}>
        {['Editor', 'Preview'].map((v) => (
          <View key={v} style={{ flex: 1 }}>
            <Button quiet={v !== view} title={v} onPress={() => setView(v)} />
          </View>
        ))}
      </View>

      {undoState && (
        <View
          style={{
            backgroundColor: c.card,
            borderLeftWidth: 4,
            borderLeftColor: c.accent,
            borderRadius: 12,
            padding: 10,
            marginBottom: 8,
            flexDirection: 'row',
            alignItems: 'center',
            gap: 8,
          }}
        >
          <Text style={[s.text, { flex: 1, fontSize: 14 }]} numberOfLines={2}>
            Replaced by {undoState.label}
          </Text>
          <Pressable
            onPress={applyUndo}
            style={{ backgroundColor: c.accent, borderRadius: 8, paddingVertical: 8, paddingHorizontal: 12 }}
          >
            <Text style={{ color: c.bg, fontWeight: '700', fontSize: 14 }}>↶ Undo</Text>
          </Pressable>
          <Pressable onPress={() => setUndoState(null)} style={{ padding: 6 }}>
            <Text style={[s.muted, { marginVertical: 0, fontSize: 16 }]}>✕</Text>
          </Pressable>
        </View>
      )}

      {view === 'Preview' ? (
        <Preview
          message={message}
          parts={parts}
          channels={list}
          roles={roles}
          files={files}
          sender={previewSender}
        />
      ) : (
        <>
          {type === 'Plain' && (
            <>
              <Field
                label={`Content (${(f.body || '').length}${effectiveSplit.enabled ? ' chars • auto-splits at 2,000' : '/2000'})`}
                multiline
                value={f.body || ''}
                onChangeText={set('body')}
                onSelectionChange={(e) => {
                  const sel = e.nativeEvent.selection;
                  plainSelRef.current = { start: sel.start, end: sel.end, touched: true };
                }}
                autoCapitalize="sentences"
                maxLength={effectiveSplit.enabled ? HARD_LIMITS.maxTotalChars : 2000}
              />
              <Button
                quiet
                title="✨ AI Rewrite"
                onPress={() => {
                  if (!(f.body || '').trim()) {
                    return Alert.alert('Write some text first', 'Type or paste a message in Content before using AI Rewrite.');
                  }
                  setModal('rewrite');
                }}
              />
            </>
          )}
          {type === 'Embed' && (
            <>
              <Field
                label={`Content above embeds (${(f.above || '').length}${effectiveSplit.enabled ? ' chars' : '/2000'})`}
                multiline
                value={f.above || ''}
                onChangeText={set('above')}
                onSelectionChange={(e) => {
                  const sel = e.nativeEvent.selection;
                  aboveSelRef.current = { start: sel.start, end: sel.end, touched: true };
                }}
                maxLength={effectiveSplit.enabled ? HARD_LIMITS.maxTotalChars : 2000}
              />
              <Embeds embeds={f.embeds || []} onChange={set('embeds')} files={files} autoSplit={!!effectiveSplit.enabled} />
            </>
          )}
          {type === 'Components' && (
            <Blocks blocks={f.blocks || []} onChange={set('blocks')} files={files} autoSplit={!!effectiveSplit.enabled} />
          )}
          {toggle('silent', 'Send without notification')}
          {type === 'Plain' && toggle('noPreview', 'Hide link previews')}
          <Button quiet title="Clear all" onPress={clear} />
        </>
      )}

      {!editing && splitOpts.enabled && parts.length > 1 && !problem && (
        <Text style={[s.muted, { color: c.accent, fontWeight: '700' }]}>
          Ready to auto-split into {parts.length} messages ({(splitOpts.delayMs / 1000).toFixed(1)}s apart).
        </Text>
      )}
      {problem ? <Text style={s.muted}>{problem}</Text> : null}
      {threadProblem ? <Text style={s.muted}>{threadProblem}</Text> : null}

      <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginVertical: 12 }}>
        <Text style={s.text}>Allow mentions to ping</Text>
        <Switch value={mentions} onValueChange={setMentions} trackColor={{ true: c.accent }} />
      </View>

      <Button
        title={
          busy
            ? sendProgress || 'Working…'
            : editing
              ? 'Save changes'
              : parts.length > 1
                ? `Send ${parts.length} split messages`
                : 'Send message'
        }
        onPress={confirm}
        disabled={
          busy ||
          !!problem ||
          !!threadProblem ||
          wrongType ||
          (hooked ? !(editing?.hookUrl || activeHook) : !cfg.token || !(editing || channel || threadId))
        }
      />
      {wrongType && <Text style={s.muted}>A V2 message can't change to another type.</Text>}
      {!cfg.token && !hooked && <Text style={s.muted}>Add your bot token in Settings first.</Text>}

      <RewriteModal
        visible={modal === 'rewrite'}
        onClose={() => setModal(null)}
        text={f.body || ''}
        cfg={cfg}
        liveModels={liveModels}
        onApply={(rewritten) => {
          captureUndo('AI Rewrite');
          set('body')(rewritten);
        }}
      />

      <FormatModal
        visible={modal === 'format'}
        onClose={() => setModal(null)}
        channels={list}
        roles={roles}
        emojis={emojis}
        selectedText={formatTarget?.selectedText || ''}
        onInsert={insertSnippet}
      />

      <TemplatesModal
        visible={modal === 'templates'}
        onClose={() => setModal(null)}
        current={{ type, f, mentions }}
        onLoad={(tpl) => {
          captureUndo(`Template "${tpl.name}"`);
          setType(tpl.type);
          setF(tpl.f || {});
          setMentions(!!tpl.mentions);
          setFiles([]);
          setEditing(null);
          setView('Editor');
        }}
      />

      <JsonModal
        visible={modal === 'json'}
        onClose={() => setModal(null)}
        exportData={exportPayload}
        onApply={(d) => {
          captureUndo('JSON Import');
          setType(d.type);
          setF(d.f || {});
          setFiles([]);
          setEditing(null);
          setView('Editor');
        }}
      />
    </View>
  );
}

export function Settings({ cfg, save, onDirtyChange }) {
  const initialJsonRef = useRef('');
  const [d, setD] = useState(() => {
    const init = buildSettingsState(cfg);
    initialJsonRef.current = JSON.stringify(init);
    return init;
  });
  const [hookName, setHookName] = useState('');
  const [hookUrl, setHookUrl] = useState('');
  const [testingBot, setTestingBot] = useState(false);
  const [testingHookId, setTestingHookId] = useState('');
  const [testingGemini, setTestingGemini] = useState(false);
  const [fetchingModels, setFetchingModels] = useState(false);
  const [liveModels, setLiveModels] = useState([]);
  const [chOpen, setChOpen] = useState(false);
  const [chLoading, setChLoading] = useState(false);
  const [chList, setChList] = useState([]);
  const [chUpdated, setChUpdated] = useState(null);
  const [backupOpen, setBackupOpen] = useState(false);

  const isDirty = useMemo(() => JSON.stringify(d) !== initialJsonRef.current, [d]);
  const bot = (d.token || '').trim().split('.')[0];

  const availableModels = useMemo(() => {
    const seen = new Set();
    const merged = [];
    for (const m of [...GEMINI_MODELS, ...liveModels]) {
      if (!m?.id || seen.has(m.id)) continue;
      seen.add(m.id);
      merged.push(m);
    }
    return merged;
  }, [liveModels]);

  useEffect(() => {
    onDirtyChange?.(isDirty);
  }, [isDirty, onDirtyChange]);

  useEffect(() => () => onDirtyChange?.(false), [onDirtyChange]);

  useEffect(() => {
    Cache.getItem(GEMINI_MODELS_KEY)
      .then((v) => setLiveModels(v ? JSON.parse(v) : []))
      .catch(() => setLiveModels([]));
  }, []);

  useEffect(() => {
    if (!bot) {
      setChList([]);
      setChUpdated(null);
      return;
    }
    Cache.getItem('channels')
      .then((v) => {
        const saved = v && JSON.parse(v);
        if (saved && saved.bot === bot && Array.isArray(saved.list)) {
          setChList(saved.list.filter((x) => !x.isThread));
          setChUpdated(saved.time || null);
        } else {
          setChList([]);
          setChUpdated(null);
        }
      })
      .catch(() => {});
  }, [bot]);

  const field = (k, label, extra) => (
    <Field label={label} value={d[k] || ''} onChangeText={(v) => setD({ ...d, [k]: v.trim() })} {...extra} />
  );

  const textField = (k, label, extra) => (
    <Field label={label} value={d[k] || ''} onChangeText={(v) => setD({ ...d, [k]: v })} {...extra} />
  );

  const switchRow = (k, label) => (
    <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginVertical: 8 }}>
      <Text style={[s.text, { flex: 1, paddingRight: 8 }]}>{label}</Text>
      <Switch value={!!d[k]} onValueChange={(v) => setD({ ...d, [k]: v })} trackColor={{ true: c.accent }} />
    </View>
  );

  const setSplitDefault = (patch) =>
    setD({ ...d, split: { ...(d.split || DEFAULT_SPLIT), ...patch } });

  async function testBot() {
    setTestingBot(true);
    try {
      const res = await verifyBotToken(d.token);
      Alert.alert('Bot token valid', `Connected as ${res.username} across ${res.guildCount} server(s).`);
    } catch (e) {
      Alert.alert('Bot token check failed', e.message);
    }
    setTestingBot(false);
  }

  async function loadChannelsForPicker() {
    const tok = (d.token || '').trim();
    if (!tok) return Alert.alert('Bot token needed', 'Enter your bot token above first.');
    setChLoading(true);
    try {
      const data = await fetchServerData(tok);
      const time = new Date().toLocaleString();
      setChList(data.list.filter((x) => !x.isThread));
      setChUpdated(time);
      Cache.setItem('channels', JSON.stringify({ bot: tok.split('.')[0], time, ...data })).catch(() => {});
    } catch (e) {
      Alert.alert('Could not load channels', e.message);
    }
    setChLoading(false);
  }

  function addHook() {
    const cleanUrl = hookUrl.trim();
    if (!isWebhook(cleanUrl)) {
      return Alert.alert('Invalid webhook URL', 'Paste a valid Discord webhook URL.');
    }
    const next = [
      ...(d.webhooks || []),
      {
        id: `${Date.now()}-${Math.random()}`,
        name: hookName.trim() || `Webhook ${(d.webhooks || []).length + 1}`,
        url: cleanUrl,
      },
    ];
    setD({ ...d, webhooks: next, webhook: next[0]?.url || '' });
    setHookName('');
    setHookUrl('');
  }

  async function testHook(w) {
    setTestingHookId(w.id);
    try {
      const info = await verifyWebhookUrl(w.url);
      Alert.alert('Webhook valid', `"${info.name}" is active (Channel ID: ${info.channelId}).`);
    } catch (e) {
      Alert.alert('Webhook check failed', e.message);
    }
    setTestingHookId('');
  }

  function removeHook(id) {
    const next = (d.webhooks || []).filter((w) => w.id !== id);
    setD({ ...d, webhooks: next, webhook: next[0]?.url || '' });
  }

  async function testGemini() {
    setTestingGemini(true);
    try {
      const res = await verifyGeminiKey(d.geminiKey);
      if (Array.isArray(res.models) && res.models.length) {
        setLiveModels(res.models);
        Cache.setItem(GEMINI_MODELS_KEY, JSON.stringify(res.models)).catch(() => {});
      }
      Alert.alert(
        'Gemini key valid',
        `Connected to Google Gemini API (${res.count} text model${res.count === 1 ? '' : 's'} available).`
      );
    } catch (e) {
      Alert.alert('Gemini key check failed', e.message);
    }
    setTestingGemini(false);
  }

  async function loadLiveGeminiModels() {
    setFetchingModels(true);
    try {
      const models = await fetchGeminiModels(d.geminiKey);
      setLiveModels(models);
      Cache.setItem(GEMINI_MODELS_KEY, JSON.stringify(models)).catch(() => {});
      Alert.alert('Models updated', `Loaded ${models.length} live Gemini model(s) from your account.`);
    } catch (e) {
      Alert.alert('Could not fetch models', e.message);
    }
    setFetchingModels(false);
  }

  function clearChannelCache() {
    Alert.alert('Clear cached server data?', 'Removes saved channels, roles, and custom emojis until you refresh.', [
      { text: 'Cancel' },
      {
        text: 'Clear cache',
        onPress: async () => {
          await Cache.removeItem('channels').catch(() => {});
          setChList([]);
          setChUpdated(null);
          Alert.alert('Cache cleared');
        },
      },
    ]);
  }

  function clearDraftCache() {
    Alert.alert('Clear saved draft?', 'Deletes the unfinished message stored in Compose.', [
      { text: 'Cancel' },
      {
        text: 'Clear draft',
        onPress: async () => {
          await Cache.removeItem('draft').catch(() => {});
          Alert.alert('Draft cleared');
        },
      },
    ]);
  }

  function clearSentHistoryCache() {
    Alert.alert('Clear recent sent history?', 'Deletes the list of recent sent messages stored on this device.', [
      { text: 'Cancel' },
      {
        text: 'Clear history',
        onPress: async () => {
          await Cache.removeItem(SENT_HISTORY_KEY).catch(() => {});
          Alert.alert('Recent sent history cleared');
        },
      },
    ]);
  }

  function resetAllSettings() {
    Alert.alert(
      'Reset all settings?',
      'Restores default preferences, splits, and models. Your saved templates are kept.',
      [
        { text: 'Cancel' },
        {
          text: 'Reset',
          onPress: () => setD(buildSettingsState({})),
        },
      ]
    );
  }

  const pickedChannel = useMemo(() => chList.find((x) => x.id === d.channel), [chList, d.channel]);
  const sp = d.split || DEFAULT_SPLIT;

  return (
    <View>
      <Section title="1. Discord Connection & Defaults" start>
        {field('token', 'Bot token', { secureTextEntry: true })}
        <Button quiet title={testingBot ? 'Checking bot token…' : 'Test bot token'} disabled={testingBot || !(d.token || '').trim()} onPress={testBot} />

        {field('channel', 'Default channel ID', { keyboardType: 'number-pad' })}
        {pickedChannel && <Text style={s.muted}>{pickedChannel.name}</Text>}

        <View style={{ flexDirection: 'row', gap: 8 }}>
          <View style={{ flex: 2 }}>
            <Button
              quiet
              title={chOpen ? 'Hide channels' : 'Choose default channel'}
              onPress={() => {
                setChOpen(!chOpen);
                if (!chOpen && !chList.length && (d.token || '').trim()) loadChannelsForPicker();
              }}
            />
          </View>
          <View style={{ flex: 1 }}>
            <Button
              quiet
              title={chLoading ? '…' : '↻ Refresh'}
              disabled={chLoading || !(d.token || '').trim()}
              onPress={loadChannelsForPicker}
            />
          </View>
        </View>

        {chUpdated && <Text style={s.muted}>Channel list updated {chUpdated}</Text>}
        {chOpen && (
          <ChannelPicker
            items={chList}
            selectedId={d.channel}
            placeholder="Type channel or server name..."
            onSelect={(x) => {
              setD({ ...d, channel: x.id });
              setChOpen(false);
            }}
          />
        )}

        <Text style={s.muted}>Default sending mode</Text>
        <View style={{ flexDirection: 'row', gap: 8, marginBottom: 6 }}>
          <View style={{ flex: 1 }}>
            <Button
              quiet={!!d.defaultUseWebhook}
              title="Bot Token"
              onPress={() => setD({ ...d, defaultUseWebhook: false })}
            />
          </View>
          <View style={{ flex: 1 }}>
            <Button
              quiet={!d.defaultUseWebhook}
              title="Webhook"
              onPress={() => setD({ ...d, defaultUseWebhook: true })}
            />
          </View>
        </View>

        <Text style={s.muted}>Default message mode</Text>
        <View style={{ flexDirection: 'row', gap: 8, marginBottom: 6 }}>
          {[
            ['Plain', 'Plain'],
            ['Embed', 'Embed'],
            ['Components', 'V2'],
          ].map(([val, lbl]) => (
            <View key={val} style={{ flex: 1 }}>
              <Button
                quiet={(d.defaultType || 'Plain') !== val}
                title={lbl}
                onPress={() => setD({ ...d, defaultType: val })}
              />
            </View>
          ))}
        </View>
      </Section>

      <Section title={`2. Saved Webhooks & Persona (${(d.webhooks || []).length})`} start={(d.webhooks || []).length > 0}>
        {(d.webhooks || []).map((w) => (
          <View key={w.id} style={[s.card, { padding: 12, marginBottom: 8 }]}>
            <Text style={[s.text, { fontWeight: '700' }]}>{w.name}</Text>
            <Text style={s.muted}>…{w.url.slice(-22)}</Text>
            <View style={{ flexDirection: 'row', gap: 8, marginTop: 4 }}>
              <View style={{ flex: 1 }}>
                <Button
                  quiet
                  title={testingHookId === w.id ? 'Testing…' : 'Test'}
                  disabled={testingHookId === w.id}
                  onPress={() => testHook(w)}
                />
              </View>
              <View style={{ flex: 1 }}>
                <Button quiet title="Remove" onPress={() => removeHook(w.id)} />
              </View>
            </View>
          </View>
        ))}

        <Field
          label="New webhook label"
          value={hookName}
          onChangeText={setHookName}
          placeholder="e.g. Announcements"
          autoCapitalize="sentences"
        />
        <Field
          label="New webhook URL"
          value={hookUrl}
          onChangeText={setHookUrl}
          placeholder="https://discord.com/api/webhooks/..."
        />
        <Button quiet title="+ Add webhook" disabled={!hookUrl.trim()} onPress={addHook} />

        <View style={{ marginTop: 8 }}>
          {textField('defaultWebhookName', 'Default webhook display name (optional)', {
            maxLength: 80,
            autoCapitalize: 'sentences',
            placeholder: 'Leaves webhook default if blank',
          })}
          {field('defaultWebhookAvatar', 'Default webhook avatar URL (optional)', {
            placeholder: 'https://...',
          })}
        </View>
      </Section>

      <Section title="3. Sending & Safety">
        {switchRow('defaultMentions', 'Allow mentions to ping by default')}
        {switchRow('defaultSilent', 'Send without notification (@silent) by default')}
        {switchRow('defaultNoPreview', 'Hide link previews by default (Plain)')}
        {switchRow('compressPhotos', 'Compress large photos (~80% quality)')}
        {switchRow('confirmSend', 'Confirm before sending messages')}
        {switchRow('autoSaveDraft', 'Auto-save unfinished drafts')}
      </Section>

      <Section title="4. Auto-Split Long Messages (Defaults)">
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginVertical: 8 }}>
          <Text style={s.text}>Enable auto-split by default</Text>
          <Switch
            value={!!sp.enabled}
            onValueChange={(v) => setSplitDefault({ enabled: v })}
            trackColor={{ true: c.accent }}
          />
        </View>

        <Text style={s.muted}>Default break point</Text>
        <View style={{ flexDirection: 'row', gap: 6, marginBottom: 6 }}>
          {[
            ['paragraph', 'Paragraph'],
            ['line', 'Line'],
            ['sentence', 'Sentence'],
          ].map(([val, lbl]) => (
            <View key={val} style={{ flex: 1 }}>
              <Button quiet={sp.boundary !== val} title={lbl} onPress={() => setSplitDefault({ boundary: val })} />
            </View>
          ))}
        </View>

        <Text style={s.muted}>Default part labels</Text>
        <View style={{ flexDirection: 'row', gap: 6, marginBottom: 6 }}>
          {[
            ['none', 'None'],
            ['paren', '(1/3)'],
            ['word', 'Part 1/3'],
          ].map(([val, lbl]) => (
            <View key={val} style={{ flex: 1 }}>
              <Button quiet={sp.label !== val} title={lbl} onPress={() => setSplitDefault({ label: val })} />
            </View>
          ))}
        </View>

        <Text style={s.muted}>Default max messages per send</Text>
        <View style={{ flexDirection: 'row', gap: 6, marginBottom: 6 }}>
          {[5, 10, 20].map((n) => (
            <View key={n} style={{ flex: 1 }}>
              <Button quiet={sp.maxParts !== n} title={`${n} max`} onPress={() => setSplitDefault({ maxParts: n })} />
            </View>
          ))}
        </View>

        <Text style={s.muted}>Default send pace</Text>
        <View style={{ flexDirection: 'row', gap: 6, marginBottom: 6 }}>
          {[
            [600, '0.6s Fast'],
            [1200, '1.2s Safe'],
            [2500, '2.5s Slow'],
          ].map(([ms, lbl]) => (
            <View key={ms} style={{ flex: 1 }}>
              <Button quiet={sp.delayMs !== ms} title={lbl} onPress={() => setSplitDefault({ delayMs: ms })} />
            </View>
          ))}
        </View>
      </Section>

      <Section title={`5. Gemini AI Rewrite (${d.geminiKey ? 'Key saved' : 'No key yet'})`}>
        {field('geminiKey', 'Gemini API key (optional — add later)', {
          secureTextEntry: true,
          placeholder: 'AIza...',
        })}
        <View style={{ flexDirection: 'row', gap: 8 }}>
          <View style={{ flex: 1 }}>
            <Button
              quiet
              title={testingGemini ? 'Testing…' : 'Test key'}
              disabled={testingGemini || !(d.geminiKey || '').trim()}
              onPress={testGemini}
            />
          </View>
          <View style={{ flex: 1 }}>
            <Button
              quiet
              title={fetchingModels ? 'Fetching…' : '↻ Fetch live models'}
              disabled={fetchingModels || !(d.geminiKey || '').trim()}
              onPress={loadLiveGeminiModels}
            />
          </View>
        </View>

        {liveModels.length > 0 && (
          <Text style={[s.muted, { color: c.accent }]}>
            Showing built-in + {liveModels.length} live model(s) from your Gemini account.
          </Text>
        )}

        <Text style={s.muted}>Primary model (active: {d.geminiPrimary || DEFAULT_GEMINI_PRIMARY})</Text>
        {availableModels.map((m) => (
          <Button
            key={`p-${m.id}`}
            quiet={d.geminiPrimary !== m.id}
            title={`${m.label} — ${m.hint}`}
            onPress={() => setD({ ...d, geminiPrimary: m.id })}
          />
        ))}
        {field('geminiPrimary', 'Or custom primary model ID', {
          placeholder: 'e.g. gemini-4-hydrogen',
        })}

        <Text style={s.muted}>Fallback model (active: {d.geminiFallback || 'Off'})</Text>
        {availableModels.map((m) => (
          <Button
            key={`f-${m.id}`}
            quiet={d.geminiFallback !== m.id}
            title={`${m.label} — ${m.hint}`}
            onPress={() => setD({ ...d, geminiFallback: m.id })}
          />
        ))}
        <Button
          quiet={d.geminiFallback !== ''}
          title="No fallback"
          onPress={() => setD({ ...d, geminiFallback: '' })}
        />
        {field('geminiFallback', 'Or custom fallback model ID (blank = Off)', {
          placeholder: 'e.g. gemini-3.5-flash-lite',
        })}
      </Section>

      <Section title="6. Backup, Cache & Reset">
        <Button quiet title="📦 Export / Import App Backup" onPress={() => setBackupOpen(true)} />
        <Button quiet title="Clear cached channels, roles & emojis" onPress={clearChannelCache} />
        <Button quiet title="Clear saved draft" onPress={clearDraftCache} />
        <Button quiet title="Clear recent sent history" onPress={clearSentHistoryCache} />
        <Button quiet title="Reset all settings to defaults" onPress={resetAllSettings} />
      </Section>

      <View style={{ marginTop: 14 }}>
        <Button
          title={isDirty ? 'Save settings (unsaved changes)' : 'Save settings'}
          onPress={() =>
            save({
              ...d,
              token: (d.token || '').trim(),
              channel: (d.channel || '').trim(),
              webhooks: d.webhooks || [],
              webhook: (d.webhooks || [])[0]?.url || '',
              defaultWebhookName: (d.defaultWebhookName || '').trim(),
              defaultWebhookAvatar: (d.defaultWebhookAvatar || '').trim(),
              geminiKey: (d.geminiKey || '').trim(),
              geminiPrimary: (d.geminiPrimary || '').trim() || DEFAULT_GEMINI_PRIMARY,
              geminiFallback: (d.geminiFallback || '').trim(),
            })
          }
        />
      </View>

      <BackupModal
        visible={backupOpen}
        onClose={() => setBackupOpen(false)}
        currentSettings={d}
        onImportSettings={(imported) =>
          setD((old) => {
            const hasImportedHooks =
              Array.isArray(imported.webhooks) || typeof imported.webhook === 'string';
            const nextHooks = hasImportedHooks ? getWebhooks(imported) : old.webhooks;
            return {
              ...old,
              ...imported,
              webhooks: nextHooks,
              webhook: nextHooks[0]?.url || '',
              split: { ...DEFAULT_SPLIT, ...(imported.split || {}) },
            };
          })
        }
      />
    </View>
  );
}
