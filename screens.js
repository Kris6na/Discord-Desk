import { useState, useEffect, useRef, useMemo } from 'react';
import Cache from '@react-native-async-storage/async-storage';
import * as ImagePicker from 'expo-image-picker';
import * as DocumentPicker from 'expo-document-picker';
import { Text, View, Alert, Switch, Pressable, Image } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { Field, Button, Section, Dropdown, s, c, fonts } from './ui';
import Preview from './preview';
import { Embeds, Blocks } from './editors';
import {
  DRAFTS_KEY,
  TEMPLATES_KEY,
  SENT_HISTORY_KEY,
  WindowHeader,
  getWebhooks,
  channelDisplay,
  groupByServer,
  shareText,
} from './windows';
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
  verifyBotToken,
  verifyWebhookUrl,
  extractMessageSnippet,
  normalizeMentionConfig,
} from './api';

const MAX_SENT_HISTORY = 15;

const OPTIONAL_SECTIONS = [
  { key: 'thread', label: 'Thread & Forum Post' },
  { key: 'attachments', label: 'Attachments & Photos' },
  { key: 'mentions', label: 'Mention Options' },
  { key: 'split', label: 'Auto-Split Long Messages' },
  { key: 'persona', label: 'Webhook Profile' },
  { key: 'flags', label: 'Message Flags' },
];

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
  };
}

function mentionSummary(mCfg) {
  if (mCfg.mode === 'none') return 'Suppress all pings';
  if (mCfg.mode === 'all') return 'Allow all mentions';
  const parts = [];
  if (mCfg.everyone) parts.push('@everyone/@here');
  if (mCfg.roles) parts.push('Roles');
  if (mCfg.users) parts.push('Users');
  return parts.length ? `Custom (${parts.join(', ')})` : 'Custom (none allowed)';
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
    <View
      style={{
        backgroundColor: c.surface,
        borderWidth: 1,
        borderColor: c.border,
        borderRadius: 10,
        padding: 10,
        marginVertical: 6,
      }}
    >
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
            <View key={group.guild} style={{ marginTop: idx === 0 ? 2 : 8 }}>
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
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                  {grouped.length > 1 && !cleanQuery ? (
                    <Feather
                      name={open ? 'chevron-down' : 'chevron-right'}
                      size={14}
                      color={c.accent}
                    />
                  ) : null}
                  <Text style={[s.muted, { color: c.accent, fontFamily: fonts.medium, marginVertical: 0 }]}>
                    {group.guild} ({group.items.length})
                  </Text>
                </View>
                {grouped.length > 1 && !cleanQuery ? (
                  <Text style={[s.muted, { marginVertical: 0 }]}>{open ? 'Open' : 'Closed'}</Text>
                ) : null}
              </Pressable>
              {open &&
                group.items.map((x) => {
                  const { label } = channelDisplay(x);
                  const active = x.isThread ? selectedThreadId === x.id : selectedId === x.id;
                  return (
                    <Button
                      key={x.id}
                      compact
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

export function Compose({
  cfg,
  initialType = 'Plain',
  sourceMode = 'new',
  seed = null,
  headerTitle = 'New Message',
  onBack,
  onOpenWindow,
}) {
  const hooks = useMemo(() => getWebhooks(cfg), [cfg]);
  const [type, setType] = useState(seed?.type || initialType);
  const [channel, setChannel] = useState(seed?.channel || cfg.channel || '');
  const [list, setList] = useState([]);
  const [roles, setRoles] = useState([]);
  const [emojis, setEmojis] = useState([]);

  const [f, setF] = useState(() => {
    const base = defaultFormFromCfg(cfg);
    return seed?.f ? { ...base, ...seed.f } : base;
  });

  const [files, setFiles] = useState([]);
  const [compressPhotos, setCompressPhotos] = useState(cfg.compressPhotos !== false);
  const [splitOpts, setSplitOpts] = useState(() => ({
    ...DEFAULT_SPLIT,
    ...(cfg.split || {}),
    ...(seed?.splitOpts || {}),
  }));
  const [mentionCfg, setMentionCfg] = useState(() =>
    normalizeMentionConfig(seed?.mentions !== undefined ? seed.mentions : !!cfg.defaultMentions)
  );
  const [busy, setBusy] = useState(false);
  const [sendProgress, setSendProgress] = useState('');
  const [useHook, setUseHook] = useState(
    seed?.editing ? !!seed.editing.hook : !!cfg.defaultUseWebhook && hooks.length > 0
  );
  const [hookId, setHookId] = useState(hooks[0]?.id || '');
  const [editing, setEditing] = useState(seed?.editing || null);
  const [savedRecordId, setSavedRecordId] = useState(
    sourceMode === 'editDraft' || sourceMode === 'editTemplate' ? seed?.id || null : null
  );
  const [savedRecordName, setSavedRecordName] = useState(seed?.name || '');
  const [savingTitleMode, setSavingTitleMode] = useState(null);
  const [saveTitleInput, setSaveTitleInput] = useState(seed?.name || '');

  const [view, setView] = useState('Editor');
  const [optionsOpen, setOptionsOpen] = useState(false);
  const [addMenuOpen, setAddMenuOpen] = useState(false);
  const [visibleExtras, setVisibleExtras] = useState(() => {
    const sf = seed?.f || {};
    return {
      thread: !!(sf.threadId || sf.threadName),
      attachments: false,
      mentions: seed?.mentions !== undefined,
      split: false,
      persona: !!(sf.username || sf.avatar),
      flags: !!(sf.silent || sf.noPreview),
    };
  });

  const activeHook = hooks.find((h) => h.id === hookId) || hooks[0];
  const plainSelRef = useRef({ start: 0, end: 0, touched: false });
  const aboveSelRef = useRef({ start: 0, end: 0, touched: false });

  const set = (k) => (v) => setF((old) => ({ ...old, [k]: v }));
  const setSplit = (patch) => setSplitOpts((old) => ({ ...old, ...patch }));

  const revealExtra = (key) => {
    setVisibleExtras((old) => ({ ...old, [key]: true }));
    setAddMenuOpen(false);
  };

  const hideExtra = (key) => {
    setVisibleExtras((old) => ({ ...old, [key]: false }));
  };

  const resetEmpty = () => {
    setF(defaultFormFromCfg(cfg));
    setFiles([]);
    setEditing(null);
    setMentionCfg(normalizeMentionConfig(!!cfg.defaultMentions));
    setSavedRecordId(null);
    setSavedRecordName('');
  };

  const [chPickerOpen, setChPickerOpen] = useState(false);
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
    () => buildMessages(type, f, mentionCfg, files, effectiveSplit),
    [type, f, mentionCfg, files, effectiveSplit]
  );
  const message = useMemo(
    () => parts[0]?.message || buildMessage(type, f, mentionCfg, files),
    [parts, type, f, mentionCfg, files]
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

  async function persistLibraryRecord(kind, customName) {
    const isDraft = kind === 'draft';
    const storageKey = isDraft ? DRAFTS_KEY : TEMPLATES_KEY;
    const raw = await Cache.getItem(storageKey).catch(() => null);
    const listItems = raw ? JSON.parse(raw) : [];
    const cleanName =
      (customName || '').trim() ||
      savedRecordName ||
      `${type === 'Components' ? 'Components V2' : type} ${new Date().toLocaleDateString()}`;

    const isUpdatingSameKind =
      (isDraft && sourceMode === 'editDraft' && savedRecordId) ||
      (!isDraft && sourceMode === 'editTemplate' && savedRecordId);

    const recordId = isUpdatingSameKind ? savedRecordId : `${Date.now()}-${Math.random()}`;
    const entry = {
      id: recordId,
      name: cleanName,
      savedAt: new Date().toLocaleString(),
      type,
      f,
      mentions: mentionCfg,
      splitOpts,
    };

    const next = isUpdatingSameKind
      ? listItems.map((x) => (x.id === recordId ? entry : x))
      : [entry, ...listItems];

    await Cache.setItem(storageKey, JSON.stringify(next));
    setSavedRecordId(recordId);
    setSavedRecordName(cleanName);
    setSavingTitleMode(null);
    Alert.alert(
      isDraft ? 'Draft saved' : 'Template saved',
      `"${cleanName}" is available in ${isDraft ? 'Drafts' : 'Templates'}.`
    );
  }

  async function saveSentHistory(newEntries) {
    if (!newEntries.length) return;
    const prevRaw = await Cache.getItem(SENT_HISTORY_KEY).catch(() => null);
    const prev = prevRaw ? JSON.parse(prevRaw) : [];
    const seen = new Set(newEntries.map((e) => e.id));
    const next = [...newEntries, ...prev.filter((e) => !seen.has(e.id))].slice(0, MAX_SENT_HISTORY);
    await Cache.setItem(SENT_HISTORY_KEY, JSON.stringify(next)).catch(() => {});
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

  async function loadChannels() {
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
        setSendProgress('Saving...');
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
          await discord(
            cfg.token,
            `/channels/${editing.channel}/messages/${editing.id}`,
            body,
            'PATCH',
            files
          );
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
            setSendProgress(`Sending ${idx + 1}/${parts.length}...`);
            if (idx > 0) await sleep(splitOpts.delayMs || 1200);
          } else {
            setSendProgress('Sending...');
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
            const sent = await discord(
              cfg.token,
              `/channels/${target}/messages`,
              part.message,
              'POST',
              part.files
            );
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
              (activeThreadId && target === activeThreadId
                ? `Thread ${activeThreadId}`
                : picked?.name || `Channel ${sentChannel}`);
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
      resetEmpty();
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

  function openFormatWindow() {
    let target = null;
    if (type === 'Plain') {
      const txt = f.body || '';
      const raw = plainSelRef.current;
      const start = raw.touched ? Math.max(0, Math.min(raw.start, txt.length)) : txt.length;
      const end = raw.touched ? Math.max(start, Math.min(raw.end, txt.length)) : txt.length;
      target = { key: 'body', start, end, selectedText: txt.slice(start, end) };
    } else if (type === 'Embed') {
      const txt = f.above || '';
      const raw = aboveSelRef.current;
      const start = raw.touched ? Math.max(0, Math.min(raw.start, txt.length)) : txt.length;
      const end = raw.touched ? Math.max(start, Math.min(raw.end, txt.length)) : txt.length;
      target = { key: 'above', start, end, selectedText: txt.slice(start, end) };
    }

    onOpenWindow({
      name: 'format',
      params: {
        channels: list,
        roles,
        emojis,
        selectedText: target?.selectedText || '',
        onInsert: (snippet) => {
          if (type === 'Plain' || type === 'Embed') {
            const key = type === 'Plain' ? 'body' : 'above';
            const selRef = type === 'Plain' ? plainSelRef : aboveSelRef;
            setF((old) => {
              const prev = old[key] || '';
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
                const padBefore =
                  before.length > 0 && !/[\s([{]$/.test(before) && !/^[\s.,!?;:)\]}]/.test(snippet)
                    ? ' '
                    : '';
                const padAfter =
                  after.length > 0 && !/^[\s.,!?;:)\]}]/.test(after) && !/[\s([{]$/.test(snippet)
                    ? ' '
                    : '';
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
              blocks[blocks.length - 1] = {
                ...last,
                text: last.text ? `${last.text} ${snippet}` : snippet,
              };
            } else {
              blocks.push({ id: `${Date.now()}-${Math.random()}`, kind: 'Text', text: snippet });
            }
            setF((old) => ({ ...old, blocks }));
          }
        },
      },
    });
  }

  const exportPayload = useMemo(() => {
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
  }, [parts, hooked, message, f.username, f.avatar, threadName]);

  const confirmSend = () => {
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
      editing
        ? 'Save changes to this message?'
        : parts.length > 1
          ? `Send as ${parts.length} split messages?`
          : 'Send this message?',
      `${targetDesc}${parts.length > 1 ? `\n${parts.length} parts • ${(splitOpts.delayMs / 1000).toFixed(1)}s pace` : ''}${files.length ? `\n${files.length} file${files.length > 1 ? 's' : ''} attached` : ''}`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: editing ? 'Save' : parts.length > 1 ? `Send ${parts.length} parts` : 'Send',
          onPress: send,
        },
      ]
    );
  };

  const availableOptionalItems = OPTIONAL_SECTIONS.filter((item) => {
    if (item.key === 'split' && editing) return false;
    return !visibleExtras[item.key];
  });

  const destinationSummary = hooked
    ? `Webhook: ${activeHook?.name || 'Selected'}`
    : picked?.name || (channel ? `Channel ${channel}` : 'No destination selected');

  const canSend =
    !busy &&
    !problem &&
    !threadProblem &&
    !wrongType &&
    (hooked
      ? !!(editing?.hookUrl || activeHook)
      : !!cfg.token && !!(editing || channel || threadId));

  return (
    <View>
      <WindowHeader
        title={headerTitle}
        subtitle={
          sourceMode === 'editDraft' && savedRecordName
            ? `Editing draft: ${savedRecordName}`
            : sourceMode === 'editTemplate' && savedRecordName
              ? `Editing template: ${savedRecordName}`
              : editing
                ? `Editing sent message${editing.threadId ? ` in thread ${editing.threadId}` : ''}`
                : undefined
        }
        onBack={onBack}
      />

      {/* Discohook-style Compact Top Action Strip */}
      <View style={{ flexDirection: 'row', gap: 6, marginBottom: 6 }}>
        <View style={{ flex: 1 }}>
          <Button
            compact
            quiet
            title="Share"
            onPress={() => shareText('Discord Desk Message JSON', JSON.stringify(exportPayload, null, 2))}
          />
        </View>
        <View style={{ flex: 1 }}>
          <Button
            compact
            quiet
            title="JSON"
            onPress={() =>
              onOpenWindow({
                name: 'json',
                params: {
                  exportData: exportPayload,
                  onApply: (parsed) => {
                    setType(parsed.type);
                    setF(parsed.f || {});
                    setFiles([]);
                    setEditing(null);
                    setView('Editor');
                  },
                },
              })
            }
          />
        </View>
        <View style={{ flex: 1 }}>
          <Button
            compact
            quiet
            title="Clear"
            onPress={() =>
              Alert.alert('Clear message fields?', '', [
                { text: 'Cancel', style: 'cancel' },
                { text: 'Clear', style: 'destructive', onPress: resetEmpty },
              ])
            }
          />
        </View>
        <View style={{ flex: 1 }}>
          <Button
            compact
            quiet={view !== 'Preview'}
            title={view === 'Preview' ? 'Editor' : 'Preview'}
            onPress={() => setView(view === 'Preview' ? 'Editor' : 'Preview')}
          />
        </View>
      </View>

      {/* Primary Send + Destination Bar */}
      <View style={{ flexDirection: 'row', gap: 6, marginBottom: 10 }}>
        <View style={{ flex: 1 }}>
          <Button
            compact
            quiet
            title="Format"
            onPress={openFormatWindow}
          />
        </View>
        <View style={{ flex: 2 }}>
          <Button
            compact
            title={
              busy
                ? sendProgress || 'Working...'
                : editing
                  ? 'Save Changes'
                  : parts.length > 1
                    ? `Send (${parts.length} parts)`
                    : 'Send'
            }
            disabled={!canSend}
            onPress={confirmSend}
          />
        </View>
      </View>

      {savingTitleMode ? (
        <View style={[s.card, { borderColor: c.accent }]}>
          <Field
            label={savingTitleMode === 'draft' ? 'Draft name' : 'Template name'}
            value={saveTitleInput}
            onChangeText={setSaveTitleInput}
            placeholder={
              savingTitleMode === 'draft' ? 'e.g. Weekend Event Draft' : 'e.g. Server Rules'
            }
            autoCapitalize="sentences"
          />
          <View style={{ flexDirection: 'row', gap: 8 }}>
            <View style={{ flex: 1 }}>
              <Button
                compact
                title="Save"
                onPress={() => persistLibraryRecord(savingTitleMode, saveTitleInput)}
              />
            </View>
            <View style={{ flex: 1 }}>
              <Button compact quiet title="Cancel" onPress={() => setSavingTitleMode(null)} />
            </View>
          </View>
        </View>
      ) : null}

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
        <View>
          {/* Core Section 1: Destination */}
          <Section title="Destination" summary={destinationSummary} start={!channel && !hooked}>
            {hooks.length > 0 && !editing ? (
              <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
                <Text style={s.text}>Send via webhook</Text>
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
            ) : null}

            {hooked && !editing && hooks.length > 1 ? (
              <Dropdown
                label="Choose webhook"
                value={activeHook?.id || ''}
                options={hooks.map((h) => ({ value: h.id, label: h.name }))}
                onSelect={setHookId}
              />
            ) : null}

            <Field
              label="Channel ID"
              mono
              value={channel}
              onChangeText={setChannel}
              keyboardType="number-pad"
              placeholder="Paste channel ID or choose below"
            />
            {picked ? <Text style={s.muted}>{picked.name}</Text> : null}

            <View style={{ flexDirection: 'row', gap: 8 }}>
              <View style={{ flex: 2 }}>
                <Button
                  compact
                  quiet
                  title={chPickerOpen ? 'Hide Channels' : 'Choose Channel'}
                  onPress={() => {
                    setChPickerOpen(!chPickerOpen);
                    if (!chPickerOpen && !list.length && cfg.token) loadChannels();
                  }}
                />
              </View>
              <View style={{ flex: 1 }}>
                <Button
                  compact
                  quiet
                  title={loading ? 'Loading...' : 'Refresh'}
                  onPress={loadChannels}
                  disabled={loading || !cfg.token}
                />
              </View>
            </View>

            {updated ? <Text style={s.muted}>Channel list updated {updated}</Text> : null}
            {chPickerOpen ? (
              <ChannelPicker
                items={list}
                selectedId={channel}
                selectedThreadId={threadId}
                onSelect={(x) => {
                  if (x.isThread) {
                    setF((old) => ({ ...old, threadId: x.id, threadName: '' }));
                    revealExtra('thread');
                  } else {
                    setChannel(x.id);
                  }
                  setChPickerOpen(false);
                }}
              />
            ) : null}
          </Section>

          {/* Core Section 2: Message Content */}
          {type === 'Plain' ? (
            <Section
              title="Message 1"
              summary={
                (f.body || '').trim()
                  ? `${(f.body || '').length} characters`
                  : 'Empty plain text message'
              }
              start
            >
              <Field
                label="Content"
                multiline
                meterSoft={2000}
                meterMax={effectiveSplit.enabled ? HARD_LIMITS.maxTotalChars : 2000}
                value={f.body || ''}
                onChangeText={set('body')}
                onSelectionChange={(e) => {
                  const sel = e.nativeEvent.selection;
                  plainSelRef.current = { start: sel.start, end: sel.end, touched: true };
                }}
                autoCapitalize="sentences"
                placeholder="Write your Discord message..."
              />
            </Section>
          ) : null}

          {type === 'Embed' ? (
            <Section
              title="Embed Content"
              summary={`${(f.embeds || []).length} embed(s)`}
              start
            >
              <Field
                label="Content above embeds (optional)"
                multiline
                meterSoft={2000}
                meterMax={effectiveSplit.enabled ? HARD_LIMITS.maxTotalChars : 2000}
                value={f.above || ''}
                onChangeText={set('above')}
                onSelectionChange={(e) => {
                  const sel = e.nativeEvent.selection;
                  aboveSelRef.current = { start: sel.start, end: sel.end, touched: true };
                }}
                autoCapitalize="sentences"
                placeholder="Optional text shown above the embed card..."
              />
              <Embeds
                embeds={f.embeds || []}
                onChange={set('embeds')}
                files={files}
                autoSplit={!!effectiveSplit.enabled}
                onOpenWindow={onOpenWindow}
              />
            </Section>
          ) : null}

          {type === 'Components' ? (
            <Section
              title="Components V2 Layout"
              summary={`${(f.blocks || []).length} block(s)`}
              start
            >
              <Blocks
                blocks={f.blocks || []}
                onChange={set('blocks')}
                files={files}
                autoSplit={!!effectiveSplit.enabled}
                onOpenWindow={onOpenWindow}
              />
            </Section>
          ) : null}

          {/* Optional Sections revealed via Add + */}
          {visibleExtras.thread ? (
            <Section
              title="Thread"
              summary={threadName || (threadId ? `Thread ${threadId}` : 'Not set')}
              start
            >
              <Field
                label="Forum Thread Name (optional)"
                value={f.threadName || ''}
                onChangeText={set('threadName')}
                maxLength={100}
                autoCapitalize="sentences"
                placeholder="Creates a new thread or forum post"
              />
              <Field
                label="Thread ID (optional)"
                mono
                value={f.threadId || ''}
                onChangeText={set('threadId')}
                keyboardType="number-pad"
                placeholder="Paste existing thread or forum post ID"
              />
              <Button compact quiet title="Remove Section" onPress={() => hideExtra('thread')} />
            </Section>
          ) : null}

          {visibleExtras.persona ? (
            <Section
              title="Profile"
              summary={f.username || 'Default webhook identity'}
              start
            >
              <Field
                label="Name"
                value={f.username || ''}
                onChangeText={set('username')}
                maxLength={80}
                autoCapitalize="sentences"
              />
              <Field
                label="Avatar URL"
                value={f.avatar || ''}
                onChangeText={set('avatar')}
                placeholder="https://..."
              />
              <Button compact quiet title="Remove Section" onPress={() => hideExtra('persona')} />
            </Section>
          ) : null}

          {visibleExtras.attachments ? (
            <Section
              title={`Attachments (${files.length}/10)`}
              summary={files.length ? `${files.length} attached` : 'No files attached'}
              start
            >
              <View style={{ flexDirection: 'row', gap: 8, marginBottom: 6 }}>
                <View style={{ flex: 1 }}>
                  <Button
                    compact
                    quiet
                    title="Pick Photos"
                    onPress={pickPhotos}
                    disabled={files.length >= 10}
                  />
                </View>
                <View style={{ flex: 1 }}>
                  <Button
                    compact
                    quiet
                    title="Pick Files"
                    onPress={pickDocuments}
                    disabled={files.length >= 10}
                  />
                </View>
              </View>
              <View
                style={{
                  flexDirection: 'row',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  marginVertical: 4,
                }}
              >
                <Text style={[s.text, { flex: 1, paddingRight: 8 }]}>
                  Compress large photos (~80% quality)
                </Text>
                <Switch
                  value={compressPhotos}
                  onValueChange={setCompressPhotos}
                  trackColor={{ true: c.accent }}
                />
              </View>

              {files.map((file) => {
                const over10Mb = file.size > 10 * 1024 * 1024;
                return (
                  <View key={file.id} style={[s.card, { marginTop: 8, marginBottom: 4 }]}>
                    <View style={{ flexDirection: 'row', gap: 10, alignItems: 'center' }}>
                      {file.isImage ? (
                        <Image
                          source={{ uri: file.uri }}
                          style={{ width: 44, height: 44, borderRadius: 8 }}
                        />
                      ) : null}
                      <View style={{ flex: 1 }}>
                        <Text style={s.medium} numberOfLines={1}>
                          {file.name}
                        </Text>
                        <Text style={s.muted}>
                          {formatBytes(file.size) || 'Ready to upload'}
                          {over10Mb ? ' • Over 10 MB' : ''}
                        </Text>
                      </View>
                      <Button compact quiet title="Remove" onPress={() => removeFile(file.id)} />
                    </View>

                    <View
                      style={{
                        flexDirection: 'row',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        marginTop: 6,
                      }}
                    >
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

                    {file.isImage && type === 'Embed' ? (
                      <View style={{ flexDirection: 'row', gap: 6 }}>
                        <View style={{ flex: 1 }}>
                          <Button
                            compact
                            quiet
                            title="Use in Embed Image"
                            onPress={() => attachImageToEmbed(file.name, 'image')}
                          />
                        </View>
                        <View style={{ flex: 1 }}>
                          <Button
                            compact
                            quiet
                            title="Use as Thumbnail"
                            onPress={() => attachImageToEmbed(file.name, 'thumb')}
                          />
                        </View>
                      </View>
                    ) : null}

                    {file.isImage && type === 'Components' ? (
                      <Button
                        compact
                        quiet
                        title="Add to V2 Gallery"
                        onPress={() => attachImageToV2Gallery(file.name)}
                      />
                    ) : null}
                  </View>
                );
              })}

              <Button compact quiet title="Remove Section" onPress={() => hideExtra('attachments')} />
            </Section>
          ) : null}

          {visibleExtras.mentions ? (
            <Section
              title="Mention Options"
              summary={mentionSummary(mentionCfg)}
              start
            >
              <Dropdown
                label="Ping policy"
                value={mentionCfg.mode}
                options={[
                  { value: 'none', label: 'Suppress all pings', hint: 'No notifications are sent' },
                  { value: 'all', label: 'Allow all mentions', hint: 'Users, roles, @everyone, and @here can ping' },
                  { value: 'custom', label: 'Custom rules', hint: 'Choose which mention types can notify' },
                ]}
                onSelect={(mode) => setMentionCfg((old) => ({ ...old, mode }))}
              />

              {mentionCfg.mode === 'custom' ? (
                <View style={{ marginTop: 4 }}>
                  <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginVertical: 5 }}>
                    <Text style={s.text}>Allow @everyone and @here</Text>
                    <Switch
                      value={!!mentionCfg.everyone}
                      onValueChange={(v) => setMentionCfg((old) => ({ ...old, everyone: v }))}
                      trackColor={{ true: c.accent }}
                    />
                  </View>
                  <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginVertical: 5 }}>
                    <Text style={s.text}>Allow Role mentions</Text>
                    <Switch
                      value={!!mentionCfg.roles}
                      onValueChange={(v) => setMentionCfg((old) => ({ ...old, roles: v }))}
                      trackColor={{ true: c.accent }}
                    />
                  </View>
                  <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginVertical: 5 }}>
                    <Text style={s.text}>Allow User mentions</Text>
                    <Switch
                      value={!!mentionCfg.users}
                      onValueChange={(v) => setMentionCfg((old) => ({ ...old, users: v }))}
                      trackColor={{ true: c.accent }}
                    />
                  </View>
                </View>
              ) : null}

              <View style={{ flexDirection: 'row', gap: 8, marginTop: 6 }}>
                <View style={{ flex: 1 }}>
                  <Button compact quiet title="Insert Mention" onPress={openFormatWindow} />
                </View>
                <View style={{ flex: 1 }}>
                  <Button compact quiet title="Remove Section" onPress={() => hideExtra('mentions')} />
                </View>
              </View>
            </Section>
          ) : null}

          {visibleExtras.split && !editing ? (
            <Section
              title="Auto-Split Long Messages"
              summary={splitOpts.enabled ? `${parts.length} part(s) active` : 'Disabled'}
              start
            >
              <View
                style={{
                  flexDirection: 'row',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  marginBottom: 8,
                }}
              >
                <Text style={s.text}>Split automatically when over limit</Text>
                <Switch
                  value={!!splitOpts.enabled}
                  onValueChange={(v) => setSplit({ enabled: v })}
                  trackColor={{ true: c.accent }}
                />
              </View>

              {splitOpts.enabled ? (
                <>
                  <Dropdown
                    label="Preferred break point"
                    value={splitOpts.boundary}
                    options={[
                      { value: 'paragraph', label: 'Paragraph' },
                      { value: 'line', label: 'Line break' },
                      { value: 'sentence', label: 'Sentence' },
                    ]}
                    onSelect={(v) => setSplit({ boundary: v })}
                  />

                  <Dropdown
                    label="Part labels"
                    value={splitOpts.label}
                    options={[
                      { value: 'none', label: 'None' },
                      { value: 'paren', label: '(1/3)' },
                      { value: 'word', label: 'Part 1/3' },
                    ]}
                    onSelect={(v) => setSplit({ label: v })}
                  />

                  <Dropdown
                    label={`Max messages per send (cap ${HARD_LIMITS.maxPartsCap})`}
                    value={splitOpts.maxParts}
                    options={[
                      { value: 5, label: '5 messages max' },
                      { value: 10, label: '10 messages max' },
                      { value: 20, label: '20 messages max' },
                    ]}
                    onSelect={(v) => setSplit({ maxParts: v })}
                  />

                  <Dropdown
                    label="Send pace (rate-limit protection)"
                    value={splitOpts.delayMs}
                    options={[
                      { value: 600, label: '0.6s Fast' },
                      { value: 1200, label: '1.2s Safe' },
                      { value: 2500, label: '2.5s Slow' },
                    ]}
                    onSelect={(v) => setSplit({ delayMs: v })}
                  />
                </>
              ) : null}

              <Button compact quiet title="Remove Section" onPress={() => hideExtra('split')} />
            </Section>
          ) : null}

          {visibleExtras.flags ? (
            <Section
              title="Message Flags"
              summary={f.silent || f.noPreview ? 'Active' : 'Default'}
              start
            >
              <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginVertical: 5 }}>
                <View style={{ flex: 1, paddingRight: 8 }}>
                  <Text style={s.text}>Silent</Text>
                  <Text style={s.muted}>Mentions will not deliver push notifications</Text>
                </View>
                <Switch value={!!f.silent} onValueChange={set('silent')} trackColor={{ true: c.accent }} />
              </View>
              {type === 'Plain' ? (
                <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginVertical: 5 }}>
                  <View style={{ flex: 1, paddingRight: 8 }}>
                    <Text style={s.text}>Hide embeds / link previews</Text>
                    <Text style={s.muted}>Suppress automatic URL preview cards</Text>
                  </View>
                  <Switch
                    value={!!f.noPreview}
                    onValueChange={set('noPreview')}
                    trackColor={{ true: c.accent }}
                  />
                </View>
              ) : null}
              <Button compact quiet title="Remove Section" onPress={() => hideExtra('flags')} />
            </Section>
          ) : null}

          {/* Discohook-style Bottom Add + & Options Row */}
          <View style={{ flexDirection: 'row', gap: 8, marginTop: 4, marginBottom: 8 }}>
            {availableOptionalItems.length > 0 ? (
              <View style={{ flex: 1 }}>
                <Button
                  compact
                  title={addMenuOpen ? 'Close Add +' : 'Add +'}
                  onPress={() => {
                    setAddMenuOpen(!addMenuOpen);
                    setOptionsOpen(false);
                  }}
                />
              </View>
            ) : null}
            <View style={{ flex: 1 }}>
              <Button
                compact
                quiet
                title={optionsOpen ? 'Close Options' : 'Options'}
                onPress={() => {
                  setOptionsOpen(!optionsOpen);
                  setAddMenuOpen(false);
                }}
              />
            </View>
          </View>

          {addMenuOpen && availableOptionalItems.length > 0 ? (
            <View style={[s.card, { backgroundColor: c.surface, marginBottom: 10 }]}>
              <Text style={s.muted}>Add optional section:</Text>
              {availableOptionalItems.map((item) => (
                <Button
                  key={item.key}
                  compact
                  quiet
                  title={item.label}
                  onPress={() => revealExtra(item.key)}
                />
              ))}
            </View>
          ) : null}

          {optionsOpen ? (
            <View style={[s.card, { backgroundColor: c.surface, marginBottom: 10 }]}>
              <Button
                compact
                quiet
                title={sourceMode === 'editDraft' ? 'Update Draft' : 'Save as Draft'}
                onPress={() => {
                  setOptionsOpen(false);
                  if (sourceMode === 'editDraft' && savedRecordId) {
                    persistLibraryRecord('draft', savedRecordName);
                  } else {
                    setSaveTitleInput(savedRecordName || '');
                    setSavingTitleMode('draft');
                  }
                }}
              />
              <Button
                compact
                quiet
                title={sourceMode === 'editTemplate' ? 'Update Template' : 'Save as Template'}
                onPress={() => {
                  setOptionsOpen(false);
                  if (sourceMode === 'editTemplate' && savedRecordId) {
                    persistLibraryRecord('template', savedRecordName);
                  } else {
                    setSaveTitleInput(savedRecordName || '');
                    setSavingTitleMode('template');
                  }
                }}
              />
              <Button
                compact
                quiet
                title="JSON Editor"
                onPress={() => {
                  setOptionsOpen(false);
                  onOpenWindow({
                    name: 'json',
                    params: {
                      exportData: exportPayload,
                      onApply: (parsed) => {
                        setType(parsed.type);
                        setF(parsed.f || {});
                        setFiles([]);
                        setEditing(null);
                        setView('Editor');
                      },
                    },
                  });
                }}
              />
              <Button
                compact
                quiet
                title="Format & Mentions"
                onPress={() => {
                  setOptionsOpen(false);
                  openFormatWindow();
                }}
              />
            </View>
          ) : null}
        </View>
      )}

      {!editing && splitOpts.enabled && parts.length > 1 && !problem ? (
        <Text style={[s.muted, { color: c.accent, fontFamily: fonts.medium }]}>
          Ready to auto-split into {parts.length} messages ({(splitOpts.delayMs / 1000).toFixed(1)}s apart).
        </Text>
      ) : null}
      {problem ? <Text style={[s.muted, { color: c.danger }]}>{problem}</Text> : null}
      {threadProblem ? <Text style={[s.muted, { color: c.danger }]}>{threadProblem}</Text> : null}

      <Button
        title={
          busy
            ? sendProgress || 'Working...'
            : editing
              ? 'Save Changes'
              : parts.length > 1
                ? `Send ${parts.length} Split Messages`
                : 'Send Message'
        }
        onPress={confirmSend}
        disabled={!canSend}
      />

      {wrongType ? <Text style={s.muted}>A Components V2 message cannot change to another type.</Text> : null}
      {!cfg.token && !hooked ? (
        <Text style={s.muted}>Add your bot token in Config / Settings first.</Text>
      ) : null}
    </View>
  );
}

export function Settings({ cfg, save, onBack, onDirtyChange, onOpenBackup }) {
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
  const [chOpen, setChOpen] = useState(false);
  const [chLoading, setChLoading] = useState(false);
  const [chList, setChList] = useState([]);
  const [chUpdated, setChUpdated] = useState(null);

  const isDirty = useMemo(() => JSON.stringify(d) !== initialJsonRef.current, [d]);
  const bot = (d.token || '').trim().split('.')[0];

  useEffect(() => {
    onDirtyChange?.(isDirty);
  }, [isDirty, onDirtyChange]);

  useEffect(() => () => onDirtyChange?.(false), [onDirtyChange]);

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
    <Field
      label={label}
      value={d[k] || ''}
      onChangeText={(v) => setD({ ...d, [k]: v.trim() })}
      {...extra}
    />
  );

  const textField = (k, label, extra) => (
    <Field
      label={label}
      value={d[k] || ''}
      onChangeText={(v) => setD({ ...d, [k]: v })}
      {...extra}
    />
  );

  const switchRow = (k, label) => (
    <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginVertical: 5 }}>
      <Text style={[s.text, { flex: 1, paddingRight: 8 }]}>{label}</Text>
      <Switch
        value={!!d[k]}
        onValueChange={(v) => setD({ ...d, [k]: v })}
        trackColor={{ true: c.accent }}
      />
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

  function handleMaintenanceAction(action) {
    if (!action) return;
    if (action === 'backup') {
      onOpenBackup?.(d, (imported) =>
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
      );
      return;
    }
    if (action === 'clearChannels') {
      Alert.alert('Clear cached server data?', 'Removes saved channels, roles, and custom emojis until you refresh.', [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Clear',
          style: 'destructive',
          onPress: async () => {
            await Cache.removeItem('channels').catch(() => {});
            setChList([]);
            setChUpdated(null);
            Alert.alert('Channel cache cleared');
          },
        },
      ]);
      return;
    }
    if (action === 'clearHistory') {
      Alert.alert('Clear recent sent history?', 'Deletes the list of recent sent messages on this device.', [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Clear',
          style: 'destructive',
          onPress: async () => {
            await Cache.removeItem(SENT_HISTORY_KEY).catch(() => {});
            Alert.alert('Recent sent history cleared');
          },
        },
      ]);
      return;
    }
    if (action === 'resetSettings') {
      Alert.alert(
        'Reset all settings?',
        'Restores default preferences and split options. Your saved drafts and templates are kept.',
        [
          { text: 'Cancel', style: 'cancel' },
          { text: 'Reset', style: 'destructive', onPress: () => setD(buildSettingsState({})) },
        ]
      );
    }
  }

  const pickedChannel = useMemo(() => chList.find((x) => x.id === d.channel), [chList, d.channel]);
  const sp = d.split || DEFAULT_SPLIT;

  return (
    <View>
      <WindowHeader
        title="Config / Settings"
        subtitle="Manage credentials, defaults, and backups"
        onBack={onBack}
      />

      <Section
        title="Discord Connection & Defaults"
        summary={d.token ? 'Bot token configured' : 'No bot token set'}
        start
      >
        {field('token', 'Bot token', { secureTextEntry: true, mono: true })}
        <Button
          compact
          quiet
          title={testingBot ? 'Checking bot token...' : 'Test Bot Token'}
          disabled={testingBot || !(d.token || '').trim()}
          onPress={testBot}
        />

        {field('channel', 'Default channel ID', { keyboardType: 'number-pad', mono: true })}
        {pickedChannel ? <Text style={s.muted}>{pickedChannel.name}</Text> : null}

        <View style={{ flexDirection: 'row', gap: 8 }}>
          <View style={{ flex: 2 }}>
            <Button
              compact
              quiet
              title={chOpen ? 'Hide Channels' : 'Choose Default Channel'}
              onPress={() => {
                setChOpen(!chOpen);
                if (!chOpen && !chList.length && (d.token || '').trim()) loadChannelsForPicker();
              }}
            />
          </View>
          <View style={{ flex: 1 }}>
            <Button
              compact
              quiet
              title={chLoading ? 'Loading...' : 'Refresh'}
              disabled={chLoading || !(d.token || '').trim()}
              onPress={loadChannelsForPicker}
            />
          </View>
        </View>

        {chUpdated ? <Text style={s.muted}>Channel list updated {chUpdated}</Text> : null}
        {chOpen ? (
          <ChannelPicker
            items={chList}
            selectedId={d.channel}
            placeholder="Type channel or server name..."
            onSelect={(x) => {
              setD({ ...d, channel: x.id });
              setChOpen(false);
            }}
          />
        ) : null}

        <Dropdown
          label="Default sending mode"
          value={d.defaultUseWebhook ? 'webhook' : 'bot'}
          options={[
            { value: 'bot', label: 'Bot Token' },
            { value: 'webhook', label: 'Webhook' },
          ]}
          onSelect={(v) => setD({ ...d, defaultUseWebhook: v === 'webhook' })}
        />
      </Section>

      <Section
        title="Saved Webhooks & Profile"
        summary={`${(d.webhooks || []).length} webhook(s)`}
        start={(d.webhooks || []).length > 0}
      >
        {(d.webhooks || []).map((w) => (
          <View key={w.id} style={s.card}>
            <Text style={s.medium}>{w.name}</Text>
            <Text style={[s.muted, { fontFamily: fonts.mono }]}>...{w.url.slice(-22)}</Text>
            <View style={{ flexDirection: 'row', gap: 8, marginTop: 4 }}>
              <View style={{ flex: 1 }}>
                <Button
                  compact
                  quiet
                  title={testingHookId === w.id ? 'Testing...' : 'Test'}
                  disabled={testingHookId === w.id}
                  onPress={() => testHook(w)}
                />
              </View>
              <View style={{ flex: 1 }}>
                <Button compact quiet title="Remove" onPress={() => removeHook(w.id)} />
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
          mono
          value={hookUrl}
          onChangeText={setHookUrl}
          placeholder="https://discord.com/api/webhooks/..."
        />
        <Button compact quiet title="Add Webhook" disabled={!hookUrl.trim()} onPress={addHook} />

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

      <Section title="Sending & Safety" summary="Mentions, compression, and confirmation">
        {switchRow('defaultMentions', 'Allow mentions to ping by default')}
        {switchRow('defaultSilent', 'Send without notification (@silent) by default')}
        {switchRow('defaultNoPreview', 'Hide link previews by default (Plain)')}
        {switchRow('compressPhotos', 'Compress large photos (~80% quality)')}
        {switchRow('confirmSend', 'Confirm before sending messages')}
      </Section>

      <Section
        title="Auto-Split Defaults"
        summary={sp.enabled ? `Enabled (${sp.boundary}, max ${sp.maxParts})` : 'Disabled'}
      >
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
          <Text style={s.text}>Enable auto-split by default</Text>
          <Switch
            value={!!sp.enabled}
            onValueChange={(v) => setSplitDefault({ enabled: v })}
            trackColor={{ true: c.accent }}
          />
        </View>

        <Dropdown
          label="Default break point"
          value={sp.boundary}
          options={[
            { value: 'paragraph', label: 'Paragraph' },
            { value: 'line', label: 'Line break' },
            { value: 'sentence', label: 'Sentence' },
          ]}
          onSelect={(v) => setSplitDefault({ boundary: v })}
        />

        <Dropdown
          label="Default part labels"
          value={sp.label}
          options={[
            { value: 'none', label: 'None' },
            { value: 'paren', label: '(1/3)' },
            { value: 'word', label: 'Part 1/3' },
          ]}
          onSelect={(v) => setSplitDefault({ label: v })}
        />

        <Dropdown
          label="Default max messages per send"
          value={sp.maxParts}
          options={[
            { value: 5, label: '5 messages max' },
            { value: 10, label: '10 messages max' },
            { value: 20, label: '20 messages max' },
          ]}
          onSelect={(v) => setSplitDefault({ maxParts: v })}
        />

        <Dropdown
          label="Default send pace"
          value={sp.delayMs}
          options={[
            { value: 600, label: '0.6s Fast' },
            { value: 1200, label: '1.2s Safe' },
            { value: 2500, label: '2.5s Slow' },
          ]}
          onSelect={(v) => setSplitDefault({ delayMs: v })}
        />
      </Section>

      <Section title="Backup, Cache & Reset" summary="Export backups or clear stored data">
        <Dropdown
          label="Maintenance action"
          value=""
          placeholder="Choose backup or cache action..."
          options={[
            { value: 'backup', label: 'Open App Backup & Restore Window' },
            { value: 'clearChannels', label: 'Clear cached channels, roles & emojis' },
            { value: 'clearHistory', label: 'Clear recent sent history' },
            { value: 'resetSettings', label: 'Reset all settings to defaults' },
          ]}
          onSelect={handleMaintenanceAction}
        />
      </Section>

      <View style={{ marginTop: 10 }}>
        <Button
          title={isDirty ? 'Save Settings (Unsaved Changes)' : 'Save Settings'}
          onPress={() =>
            save({
              ...d,
              token: (d.token || '').trim(),
              channel: (d.channel || '').trim(),
              webhooks: d.webhooks || [],
              webhook: (d.webhooks || [])[0]?.url || '',
              defaultWebhookName: (d.defaultWebhookName || '').trim(),
              defaultWebhookAvatar: (d.defaultWebhookAvatar || '').trim(),
            })
          }
        />
      </View>
    </View>
  );
}
