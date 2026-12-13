import { useState, useEffect, useRef, useMemo } from 'react';
import Cache from '@react-native-async-storage/async-storage';
import * as ImagePicker from 'expo-image-picker';
import * as DocumentPicker from 'expo-document-picker';
import { Text, View, Alert, Switch, Pressable, Image, ScrollView } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { Field, Button, Section, Dropdown, s, c, fonts } from './ui';
import Preview from './preview';
import { fromMessage, parseDiscohookJson } from './load';
import {
  SAVED_MESSAGES_KEY,
  SENT_HISTORY_KEY,
  WindowHeader,
  getWebhooks,
  channelDisplay,
  shareText,
  loadAllSavedMessages,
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
} from './api';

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
  };
}

function detectTrigger(text, cursor) {
  const safeCursor = Math.max(0, Math.min(cursor ?? text.length, text.length));
  const before = text.slice(0, safeCursor);
  const m = before.match(/(?:^|\s)([@#])([^\s@#]*)$/);
  if (!m) return null;
  const symbol = m[1];
  const query = m[2] || '';
  const start = safeCursor - query.length - 1;
  return { symbol, query, start, end: safeCursor };
}

export function Compose({
  cfg,
  sourceMode = 'new',
  seed = null,
  onBack,
  onOpenWindow,
}) {
  const hooks = useMemo(() => getWebhooks(cfg), [cfg]);
  const [type, setType] = useState(seed?.type || 'Plain');
  const [channel, setChannel] = useState(seed?.channel || cfg.channel || '');
  const [list, setList] = useState([]);
  const [roles, setRoles] = useState([]);
  const [members, setMembers] = useState([]);

  const [f, setF] = useState(() => {
    const base = defaultFormFromCfg(cfg);
    return seed?.f ? { ...base, ...seed.f } : base;
  });

  const [files, setFiles] = useState([]);
  const [splitEnabled, setSplitEnabled] = useState(
    seed?.splitEnabled !== undefined ? !!seed.splitEnabled : !!cfg.split?.enabled
  );
  const [mentions, setMentions] = useState(
    seed?.mentions !== undefined
      ? typeof seed.mentions === 'object'
        ? seed.mentions.mode !== 'none'
        : !!seed.mentions
      : !!cfg.defaultMentions
  );

  const [busy, setBusy] = useState(false);
  const [sendProgress, setSendProgress] = useState('');
  const [useHook, setUseHook] = useState(
    seed?.editing ? !!seed.editing.hook : !!cfg.defaultUseWebhook && hooks.length > 0
  );
  const [hookId, setHookId] = useState(hooks[0]?.id || '');
  const [editing, setEditing] = useState(seed?.editing || null);
  const [savedRecordId, setSavedRecordId] = useState(
    sourceMode === 'editSaved' ? seed?.id || null : null
  );
  const [savedRecordName, setSavedRecordName] = useState(seed?.name || '');

  // Sticky 3-mode toggle: 'Normal' | 'JSON' | 'Preview'
  const [modeTab, setModeTab] = useState('Normal');

  // Optional target panel under Channel + Refresh (+)
  const [extraTargetsOpen, setExtraTargetsOpen] = useState(
    !!(seed?.f?.threadId || seed?.f?.threadName || (seed?.editing ? seed.editing.hook : cfg.defaultUseWebhook && hooks.length > 0))
  );
  const [creatingThread, setCreatingThread] = useState(!!(seed?.f?.threadName));

  // Sub-panels for 2x2 config grid
  const [activePanel, setActivePanel] = useState(null); // 'attachments' | 'flags' | null
  const [richChooserOpen, setRichChooserOpen] = useState(false);

  // Save prompt bar
  const [savingTitleOpen, setSavingTitleOpen] = useState(false);
  const [saveTitleInput, setSaveTitleInput] = useState(seed?.name || '');

  // JSON import state inside JSON tab
  const [jsonImportRaw, setJsonImportRaw] = useState('');
  const [jsonChoices, setJsonChoices] = useState([]);

  // Inline @ / # mention autocomplete
  const [cursorPos, setCursorPos] = useState(0);

  const activeHook = hooks.find((h) => h.id === hookId) || hooks[0];
  const bot = (cfg.token || '').split('.')[0];
  const [updated, setUpdated] = useState(null);
  const [loadingChannels, setLoadingChannels] = useState(false);

  useEffect(() => {
    Cache.getItem('channels')
      .then((v) => {
        const saved = v && JSON.parse(v);
        if (saved && saved.bot === bot) {
          setList(saved.list || []);
          setRoles(saved.roles || []);
          setMembers(saved.members || []);
          setUpdated(saved.time);
        }
      })
      .catch(() => {});
  }, [bot]);

  const set = (k) => (v) => setF((old) => ({ ...old, [k]: v }));

  const textValue = type === 'Embed' ? f.above || '' : f.body || '';
  const setTextValue = (val) => {
    if (type === 'Embed') {
      setF((old) => ({ ...old, above: val }));
    } else {
      setF((old) => ({ ...old, body: val }));
    }
  };

  const picked = useMemo(() => list.find((x) => x.id === channel), [list, channel]);
  const selectedGuildId = picked?.guildId || '';

  const channelDropdownOptions = useMemo(
    () =>
      list
        .filter((x) => !x.isThread)
        .map((x) => ({
          value: x.id,
          label: x.label || x.name,
          hint: x.guild,
        })),
    [list]
  );

  const threadDropdownOptions = useMemo(() => {
    const threads = list
      .filter((x) => x.isThread && (!selectedGuildId || x.guildId === selectedGuildId))
      .map((x) => ({
        value: x.id,
        label: x.label || x.name,
        hint: x.guild,
      }));
    return [
      { value: '', label: 'None (post in main channel)' },
      { value: '__NEW__', label: 'Create new thread / forum post...' },
      ...threads,
    ];
  }, [list, selectedGuildId]);

  const webhookDropdownOptions = useMemo(
    () => [
      { value: '', label: 'None (use Bot Token)' },
      ...hooks.map((h) => ({ value: h.id, label: h.name })),
    ],
    [hooks]
  );

  const effectiveSplit = useMemo(
    () => ({
      ...DEFAULT_SPLIT,
      ...(cfg.split || {}),
      enabled: editing ? false : splitEnabled,
    }),
    [cfg.split, editing, splitEnabled]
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
      ? 'Use either an existing Thread or a New thread title, not both.'
      : !editing && !hooked && picked?.type === 15 && !threadId && !threadName
        ? 'Forum channels need a New thread title (or an existing Thread).'
        : '';

  // Inline @ and # suggestions
  const activeTrigger = useMemo(() => detectTrigger(textValue, cursorPos), [textValue, cursorPos]);

  const suggestions = useMemo(() => {
    if (!activeTrigger) return [];
    const q = activeTrigger.query.toLowerCase();
    const sortByGuild = (arr) =>
      [...arr].sort((a, b) => {
        const aMatch = selectedGuildId && a.guildId === selectedGuildId ? 0 : 1;
        const bMatch = selectedGuildId && b.guildId === selectedGuildId ? 0 : 1;
        return aMatch - bMatch;
      });

    if (activeTrigger.symbol === '#') {
      return sortByGuild(list)
        .filter((ch) => (ch.label || ch.name || '').toLowerCase().includes(q))
        .slice(0, 8)
        .map((ch) => ({
          key: `ch-${ch.id}`,
          label: ch.label || ch.name,
          hint: ch.guild,
          tag: `<#${ch.id}>`,
        }));
    }

    const special = [
      { key: 'sp-everyone', label: '@everyone', hint: 'Notify everyone', tag: '@everyone' },
      { key: 'sp-here', label: '@here', hint: 'Notify online members', tag: '@here' },
    ].filter((x) => x.label.toLowerCase().includes(`@${q}`));

    const roleMatches = sortByGuild(roles)
      .filter((r) => (r.name || '').toLowerCase().includes(q))
      .slice(0, 6)
      .map((r) => ({
        key: `role-${r.id}`,
        label: `@${r.name}`,
        hint: `Role • ${r.guild}`,
        tag: `<@&${r.id}>`,
      }));

    const memberMatches = sortByGuild(members)
      .filter(
        (m) =>
          (m.displayName || '').toLowerCase().includes(q) ||
          (m.username || '').toLowerCase().includes(q)
      )
      .slice(0, 6)
      .map((m) => ({
        key: `mem-${m.guildId}-${m.id}`,
        label: `@${m.displayName}`,
        hint: m.username && m.username !== m.displayName ? `@${m.username} • ${m.guild}` : m.guild,
        tag: `<@${m.id}>`,
      }));

    return [...special, ...roleMatches, ...memberMatches].slice(0, 8);
  }, [activeTrigger, list, roles, members, selectedGuildId]);

  function applySuggestion(item) {
    if (!activeTrigger) return;
    const before = textValue.slice(0, activeTrigger.start);
    const after = textValue.slice(activeTrigger.end);
    const needsSpace = after.length === 0 || !/^\s/.test(after);
    const insert = item.tag + (needsSpace ? ' ' : '');
    const nextText = before + insert + after;
    setTextValue(nextText);
    setCursorPos(before.length + insert.length);
  }

  function handleToggleExtraTargets() {
    if (extraTargetsOpen) {
      // Auto-collapse if left blank
      const hasThread = !!(threadId || threadName || creatingThread);
      const hasHook = !!(useHook && activeHook);
      if (!hasThread && !hasHook) {
        setExtraTargetsOpen(false);
      } else {
        setExtraTargetsOpen(false);
      }
    } else {
      setExtraTargetsOpen(true);
    }
  }

  const showExtraTargets =
    extraTargetsOpen || !!(threadId || threadName || creatingThread || (useHook && activeHook));

  async function loadChannels() {
    setLoadingChannels(true);
    try {
      const data = await fetchServerData(cfg.token);
      setList(data.list);
      setRoles(data.roles);
      setMembers(data.members || []);
      const time = new Date().toLocaleString();
      setUpdated(time);
      Cache.setItem('channels', JSON.stringify({ bot, time, ...data })).catch(() => {});
    } catch (e) {
      Alert.alert('Could not load channels', e.message);
    }
    setLoadingChannels(false);
  }

  async function persistSavedMessage(customName) {
    const existing = await loadAllSavedMessages();
    const cleanName =
      (customName || '').trim() ||
      savedRecordName ||
      `Message ${new Date().toLocaleDateString()}`;

    const isUpdating = sourceMode === 'editSaved' && !!savedRecordId;
    const recordId = isUpdating ? savedRecordId : `${Date.now()}-${Math.random()}`;
    const entry = {
      id: recordId,
      name: cleanName,
      savedAt: new Date().toLocaleString(),
      type,
      channel,
      f,
      mentions,
      splitEnabled,
    };

    const next = isUpdating
      ? existing.map((x) => (x.id === recordId ? entry : x))
      : [entry, ...existing];

    await Cache.setItem(SAVED_MESSAGES_KEY, JSON.stringify(next));
    setSavedRecordId(recordId);
    setSavedRecordName(cleanName);
    setSavingTitleOpen(false);
    Alert.alert('Saved', `"${cleanName}" is stored in Saved Messages.`);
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
    if (files.length >= 10) return Alert.alert('Limit reached', 'Discord allows up to 10 attachments.');
    try {
      const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (!perm.granted) {
        return Alert.alert('Permission needed', 'Allow photo library access in Android Settings.');
      }
      const res = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['images', 'videos'],
        allowsMultipleSelection: true,
        selectionLimit: 10 - files.length,
        quality: cfg.compressPhotos !== false ? 0.8 : 1,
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
    if (files.length >= 10) return Alert.alert('Limit reached', 'Discord allows up to 10 attachments.');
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

  const resetEmpty = () => {
    setType('Plain');
    setF(defaultFormFromCfg(cfg));
    setFiles([]);
    setEditing(null);
    setMentions(!!cfg.defaultMentions);
    setSavedRecordId(null);
    setSavedRecordName('');
  };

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
            if (idx > 0) await sleep(effectiveSplit.delayMs || 1200);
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
      `${targetDesc}${parts.length > 1 ? `\n${parts.length} parts` : ''}${files.length ? `\n${files.length} file(s) attached` : ''}`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: editing ? 'Save' : parts.length > 1 ? `Send ${parts.length} parts` : 'Send',
          onPress: send,
        },
      ]
    );
  };

  function openRichWindow(targetMode) {
    setRichChooserOpen(false);
    const currentText = type === 'Embed' ? f.above || '' : f.body || '';
    if (targetMode === 'Embed') {
      const nextEmbeds =
        type === 'Embed' && f.embeds?.length
          ? f.embeds
          : [{ id: `${Date.now()}-1`, title: '', body: '', color: '4FB6A8' }];
      setType('Embed');
      setF((old) => ({ ...old, above: currentText, embeds: nextEmbeds }));
      onOpenWindow({
        name: 'richEditor',
        params: {
          mode: 'Embed',
          embeds: nextEmbeds,
          files,
          autoSplit: !!effectiveSplit.enabled,
          onSave: ({ embeds }) => {
            setType('Embed');
            setF((old) => ({ ...old, embeds }));
          },
          onRemove: () => {
            setType('Plain');
            setF((old) => ({ ...old, body: old.above || old.body || '', embeds: [] }));
          },
        },
      });
    } else {
      const nextBlocks =
        type === 'Components' && f.blocks?.length
          ? f.blocks
          : [
              {
                id: `${Date.now()}-1`,
                kind: 'Container',
                color: '4FB6A8',
                blocks: [{ id: `${Date.now()}-2`, kind: 'Text', text: currentText }],
              },
            ];
      setType('Components');
      setF((old) => ({ ...old, blocks: nextBlocks }));
      onOpenWindow({
        name: 'richEditor',
        params: {
          mode: 'Components',
          blocks: nextBlocks,
          files,
          autoSplit: !!effectiveSplit.enabled,
          onSave: ({ blocks }) => {
            setType('Components');
            setF((old) => ({ ...old, blocks }));
          },
          onRemove: () => {
            setType('Plain');
            setF((old) => ({ ...old, blocks: [] }));
          },
        },
      });
    }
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

  const exportJsonText = useMemo(() => JSON.stringify(exportPayload, null, 2), [exportPayload]);

  function applyImportedJson() {
    try {
      const parsedList = parseDiscohookJson(jsonImportRaw);
      if (parsedList.length > 1) {
        setJsonChoices(parsedList);
        return;
      }
      const parsed = fromMessage(parsedList[0]);
      setType(parsed.type);
      setF(parsed.f || {});
      setFiles([]);
      setEditing(null);
      setJsonImportRaw('');
      setJsonChoices([]);
      setModeTab('Normal');
    } catch (e) {
      Alert.alert('Could not import JSON', e.message);
    }
  }

  const stickyTitle = editing
    ? 'Editing Message'
    : savedRecordName
      ? savedRecordName
      : 'New Message';

  const canSend =
    !busy &&
    !problem &&
    !threadProblem &&
    !wrongType &&
    (hooked
      ? !!(editing?.hookUrl || activeHook)
      : !!cfg.token && !!(editing || channel || threadId));

  const maxChars = effectiveSplit.enabled ? HARD_LIMITS.maxTotalChars : 2000;

  return (
    <View style={{ flex: 1 }}>
      {/* STICKY HEADER: Title Bar + 3-Mode Toggle */}
      <View
        style={{
          backgroundColor: c.surface,
          borderBottomWidth: 1,
          borderBottomColor: c.border,
          paddingHorizontal: 14,
          paddingTop: 8,
          paddingBottom: 10,
        }}
      >
        <View
          style={{
            flexDirection: 'row',
            alignItems: 'center',
            justifyContent: 'space-between',
            marginBottom: 8,
            gap: 10,
          }}
        >
          <Pressable
            onPress={onBack}
            style={{ flexDirection: 'row', alignItems: 'center', gap: 5, paddingVertical: 4 }}
          >
            <Feather name="arrow-left" size={16} color={c.accent} />
            <Text style={{ color: c.accent, fontFamily: fonts.medium, fontSize: 14 }}>Back</Text>
          </Pressable>

          <Text style={[s.title, { fontSize: 17, flex: 1, textAlign: 'center' }]} numberOfLines={1}>
            {stickyTitle}
          </Text>

          <View style={{ width: 48 }} />
        </View>

        {/* 3-Mode Segmented Toggle: Normal | JSON | Preview */}
        <View
          style={{
            flexDirection: 'row',
            backgroundColor: c.bg,
            borderWidth: 1,
            borderColor: c.border,
            borderRadius: 9,
            padding: 3,
            gap: 4,
          }}
        >
          {['Normal', 'JSON', 'Preview'].map((tab) => {
            const active = modeTab === tab;
            return (
              <Pressable
                key={tab}
                onPress={() => setModeTab(tab)}
                style={{
                  flex: 1,
                  paddingVertical: 7,
                  borderRadius: 7,
                  backgroundColor: active ? c.accent : 'transparent',
                  alignItems: 'center',
                }}
              >
                <Text
                  style={{
                    color: active ? c.bg : c.muted,
                    fontFamily: fonts.medium,
                    fontSize: 13,
                  }}
                >
                  {tab}
                </Text>
              </Pressable>
            );
          })}
        </View>
      </View>

      {/* BODY WORKSPACE SWITCHED BY 3-MODE TOGGLE */}
      <ScrollView
        contentContainerStyle={{ padding: 14, paddingBottom: 32 }}
        keyboardShouldPersistTaps="handled"
      >
        {modeTab === 'Preview' ? (
          <Preview
            message={message}
            parts={parts}
            channels={list}
            roles={roles}
            files={files}
            sender={previewSender}
          />
        ) : modeTab === 'JSON' ? (
          <View>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
              <Text style={s.heading}>Generated Payload</Text>
              <Button
                compact
                quiet
                title="Share JSON"
                onPress={() => shareText('Discord Desk Message JSON', exportJsonText)}
              />
            </View>
            <Field
              multiline
              mono
              editable={false}
              selectTextOnFocus
              value={exportJsonText}
              minHeight={200}
            />

            <Text style={[s.heading, { marginTop: 10, marginBottom: 4 }]}>Import JSON</Text>
            <Field
              multiline
              mono
              value={jsonImportRaw}
              onChangeText={(v) => {
                setJsonImportRaw(v);
                setJsonChoices([]);
              }}
              placeholder='Paste Discohook or Discord message JSON...'
              minHeight={130}
            />
            <Button
              compact
              title="Apply JSON to Message"
              disabled={!jsonImportRaw.trim()}
              onPress={applyImportedJson}
            />
            {jsonChoices.length > 1 ? (
              <View style={{ marginTop: 8 }}>
                <Text style={s.muted}>Select a message from this backup:</Text>
                {jsonChoices.map((msg, idx) => (
                  <Button
                    key={idx}
                    compact
                    quiet
                    title={`Load Message ${idx + 1}${msg.content ? ` — ${msg.content.slice(0, 24)}` : ''}`}
                    onPress={() => {
                      try {
                        const parsed = fromMessage(msg);
                        setType(parsed.type);
                        setF(parsed.f || {});
                        setFiles([]);
                        setEditing(null);
                        setModeTab('Normal');
                      } catch (e) {
                        Alert.alert('Could not load message', e.message);
                      }
                    }}
                  />
                ))}
              </View>
            ) : null}
          </View>
        ) : (
          /* NORMAL MODE */
          <View>
            {/* Channel Options (Only for New / Saved Messages) */}
            {!editing ? (
              <View style={{ marginBottom: 10 }}>
                <View style={{ flexDirection: 'row', gap: 8, alignItems: 'flex-start' }}>
                  <View style={{ flex: 1 }}>
                    <Dropdown
                      value={channel}
                      options={channelDropdownOptions}
                      placeholder={
                        channelDropdownOptions.length
                          ? 'Select channel...'
                          : 'Tap Refresh to load channels'
                      }
                      searchable
                      searchPlaceholder="Search channel or server..."
                      onSelect={(val) => {
                        setChannel(val);
                      }}
                      style={{ marginBottom: 4 }}
                    />
                  </View>
                  <Button
                    compact
                    quiet
                    title={loadingChannels ? '...' : 'Refresh'}
                    disabled={loadingChannels || !cfg.token}
                    onPress={loadChannels}
                    style={{ marginVertical: 0, height: 40, paddingHorizontal: 12 }}
                  />
                </View>

                {updated ? (
                  <Text style={[s.muted, { marginTop: 0, marginBottom: 4 }]}>
                    Cached {list.length} channels/threads • {updated}
                  </Text>
                ) : null}

                {/* + Button below channel + refresh */}
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 2 }}>
                  <Pressable
                    onPress={handleToggleExtraTargets}
                    style={{
                      flexDirection: 'row',
                      alignItems: 'center',
                      gap: 5,
                      backgroundColor: c.card,
                      borderWidth: 1,
                      borderColor: showExtraTargets ? c.accent : c.border,
                      borderRadius: 8,
                      paddingHorizontal: 10,
                      paddingVertical: 6,
                    }}
                  >
                    <Feather
                      name={showExtraTargets ? 'minus' : 'plus'}
                      size={14}
                      color={showExtraTargets ? c.accent : c.text}
                    />
                    <Text style={{ color: c.text, fontFamily: fonts.medium, fontSize: 12 }}>
                      Thread / Webhook
                    </Text>
                  </Pressable>
                </View>

                {showExtraTargets ? (
                  <View
                    style={{
                      backgroundColor: c.surface,
                      borderWidth: 1,
                      borderColor: c.border,
                      borderRadius: 10,
                      padding: 10,
                      marginTop: 8,
                    }}
                  >
                    <Dropdown
                      label="Thread (optional)"
                      value={creatingThread ? '__NEW__' : threadId}
                      options={threadDropdownOptions}
                      searchable
                      searchPlaceholder="Search threads..."
                      onSelect={(val) => {
                        if (val === '__NEW__') {
                          setCreatingThread(true);
                          setF((old) => ({ ...old, threadId: '' }));
                        } else {
                          setCreatingThread(false);
                          setF((old) => ({ ...old, threadId: val, threadName: '' }));
                        }
                      }}
                    />

                    {creatingThread ? (
                      <Field
                        label="New thread / forum post title"
                        value={f.threadName || ''}
                        onChangeText={set('threadName')}
                        maxLength={100}
                        autoCapitalize="sentences"
                        placeholder="Enter thread title..."
                      />
                    ) : null}

                    {hooks.length > 0 ? (
                      <Dropdown
                        label="Webhook (optional)"
                        value={useHook && activeHook ? activeHook.id : ''}
                        options={webhookDropdownOptions}
                        onSelect={(val) => {
                          if (!val) {
                            setUseHook(false);
                          } else {
                            setUseHook(true);
                            setHookId(val);
                            setF((old) => ({
                              ...old,
                              username: old.username || cfg.defaultWebhookName || '',
                              avatar: old.avatar || cfg.defaultWebhookAvatar || '',
                            }));
                          }
                        }}
                        style={{ marginBottom: 0 }}
                      />
                    ) : (
                      <Text style={s.muted}>No webhooks saved in Configure.</Text>
                    )}
                  </View>
                ) : null}
              </View>
            ) : null}

            {/* Inline @ and # Suggestion Strip */}
            {suggestions.length > 0 ? (
              <View
                style={{
                  backgroundColor: c.surface,
                  borderWidth: 1,
                  borderColor: c.accent,
                  borderRadius: 9,
                  padding: 6,
                  marginBottom: 6,
                }}
              >
                <ScrollView horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="always">
                  <View style={{ flexDirection: 'row', gap: 6 }}>
                    {suggestions.map((item) => (
                      <Pressable
                        key={item.key}
                        onPress={() => applySuggestion(item)}
                        style={{
                          backgroundColor: c.card,
                          borderWidth: 1,
                          borderColor: c.border,
                          borderRadius: 7,
                          paddingHorizontal: 10,
                          paddingVertical: 6,
                        }}
                      >
                        <Text style={{ color: c.text, fontFamily: fonts.medium, fontSize: 13 }}>
                          {item.label}
                        </Text>
                        {item.hint ? (
                          <Text style={{ color: c.muted, fontFamily: fonts.regular, fontSize: 10 }}>
                            {item.hint}
                          </Text>
                        ) : null}
                      </Pressable>
                    ))}
                  </View>
                </ScrollView>
              </View>
            ) : null}

            {/* Scaling Text Panel */}
            {type !== 'Components' ? (
              <Field
                label={type === 'Embed' ? 'Message text above embeds' : 'Message'}
                multiline
                minHeight={120}
                meterSoft={2000}
                meterMax={maxChars}
                value={textValue}
                onChangeText={setTextValue}
                onSelectionChange={(e) => {
                  setCursorPos(e.nativeEvent.selection.start);
                }}
                autoCapitalize="sentences"
                placeholder="Write a message... Type @ or # for suggestions"
              />
            ) : (
              <View style={s.card}>
                <Text style={s.medium}>Components V2 Mode Active</Text>
                <Text style={s.muted}>
                  Text and layout blocks are managed inside Edit Components below.
                </Text>
              </View>
            )}

            {/* 2-Column Tabular Configurations */}
            <View style={{ marginTop: 4, marginBottom: 8 }}>
              <View style={{ flexDirection: 'row', gap: 8, marginBottom: 8 }}>
                <Pressable
                  onPress={() =>
                    setActivePanel(activePanel === 'attachments' ? null : 'attachments')
                  }
                  style={{
                    flex: 1,
                    backgroundColor: activePanel === 'attachments' || files.length > 0 ? c.cardOpen : c.card,
                    borderWidth: 1,
                    borderColor: activePanel === 'attachments' || files.length > 0 ? c.accent : c.border,
                    borderRadius: 10,
                    padding: 11,
                  }}
                >
                  <Text style={s.medium}>Attachments</Text>
                  <Text style={[s.muted, { marginVertical: 1 }]}>
                    {files.length}/10 attached
                  </Text>
                </Pressable>

                <Pressable
                  onPress={() => setMentions(!mentions)}
                  style={{
                    flex: 1,
                    backgroundColor: mentions ? c.cardOpen : c.card,
                    borderWidth: 1,
                    borderColor: mentions ? c.accent : c.border,
                    borderRadius: 10,
                    padding: 11,
                  }}
                >
                  <Text style={s.medium}>Mentions</Text>
                  <Text style={[s.muted, { marginVertical: 1, color: mentions ? c.accent : c.muted }]}>
                    {mentions ? 'On' : 'Off'}
                  </Text>
                </Pressable>
              </View>

              <View style={{ flexDirection: 'row', gap: 8 }}>
                <Pressable
                  disabled={!!editing}
                  onPress={() => setSplitEnabled(!splitEnabled)}
                  style={{
                    flex: 1,
                    backgroundColor: !editing && splitEnabled ? c.cardOpen : c.card,
                    borderWidth: 1,
                    borderColor: !editing && splitEnabled ? c.accent : c.border,
                    borderRadius: 10,
                    padding: 11,
                    opacity: editing ? 0.5 : 1,
                  }}
                >
                  <Text style={s.medium}>Split</Text>
                  <Text
                    style={[
                      s.muted,
                      { marginVertical: 1, color: !editing && splitEnabled ? c.accent : c.muted },
                    ]}
                  >
                    {editing ? 'Disabled on edit' : splitEnabled ? 'On (100k limit)' : 'Off (2k limit)'}
                  </Text>
                </Pressable>

                <Pressable
                  onPress={() => setActivePanel(activePanel === 'flags' ? null : 'flags')}
                  style={{
                    flex: 1,
                    backgroundColor:
                      activePanel === 'flags' || f.silent || f.noPreview ? c.cardOpen : c.card,
                    borderWidth: 1,
                    borderColor:
                      activePanel === 'flags' || f.silent || f.noPreview ? c.accent : c.border,
                    borderRadius: 10,
                    padding: 11,
                  }}
                >
                  <Text style={s.medium}>Flags</Text>
                  <Text style={[s.muted, { marginVertical: 1 }]}>
                    {f.silent || f.noPreview ? 'Active' : 'Default'}
                  </Text>
                </Pressable>
              </View>
            </View>

            {/* Attachments Expandable Panel */}
            {activePanel === 'attachments' ? (
              <View style={[s.card, { borderColor: c.accent }]}>
                <View style={{ flexDirection: 'row', gap: 8, marginBottom: 8 }}>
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

                {files.length === 0 ? (
                  <Text style={s.muted}>No files attached yet (up to 10 files).</Text>
                ) : (
                  files.map((file) => (
                    <View
                      key={file.id}
                      style={{
                        backgroundColor: c.surface,
                        borderWidth: 1,
                        borderColor: c.border,
                        borderRadius: 9,
                        padding: 10,
                        marginTop: 6,
                      }}
                    >
                      <View style={{ flexDirection: 'row', gap: 10, alignItems: 'center' }}>
                        {file.isImage ? (
                          <Image
                            source={{ uri: file.uri }}
                            style={{ width: 42, height: 42, borderRadius: 7 }}
                          />
                        ) : null}
                        <View style={{ flex: 1 }}>
                          <Text style={s.medium} numberOfLines={1}>
                            {file.name}
                          </Text>
                          <Text style={s.muted}>{formatBytes(file.size) || 'Ready'}</Text>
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
                    </View>
                  ))
                )}
              </View>
            ) : null}

            {/* Flags Expandable Panel */}
            {activePanel === 'flags' ? (
              <View style={[s.card, { borderColor: c.accent }]}>
                <View
                  style={{
                    flexDirection: 'row',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    marginVertical: 4,
                  }}
                >
                  <View style={{ flex: 1, paddingRight: 8 }}>
                    <Text style={s.text}>Silent notification</Text>
                    <Text style={s.muted}>Mentions will not deliver push notifications</Text>
                  </View>
                  <Switch
                    value={!!f.silent}
                    onValueChange={set('silent')}
                    trackColor={{ true: c.accent }}
                  />
                </View>

                {type === 'Plain' ? (
                  <View
                    style={{
                      flexDirection: 'row',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      marginVertical: 4,
                    }}
                  >
                    <View style={{ flex: 1, paddingRight: 8 }}>
                      <Text style={s.text}>Hide link previews</Text>
                      <Text style={s.muted}>Suppress automatic URL preview cards</Text>
                    </View>
                    <Switch
                      value={!!f.noPreview}
                      onValueChange={set('noPreview')}
                      trackColor={{ true: c.accent }}
                    />
                  </View>
                ) : null}
              </View>
            ) : null}

            {/* Full-Width Embed / Components Button */}
            {type === 'Embed' ? (
              <Button
                quiet
                title={`Edit Embed (${(f.embeds || []).length})`}
                onPress={() => openRichWindow('Embed')}
              />
            ) : type === 'Components' ? (
              <Button
                quiet
                title={`Edit Components (${(f.blocks || []).length})`}
                onPress={() => openRichWindow('Components')}
              />
            ) : (
              <View>
                <Button
                  quiet
                  title={richChooserOpen ? 'Close Layout Options' : 'Enable Embed or Components'}
                  onPress={() => setRichChooserOpen(!richChooserOpen)}
                />
                {richChooserOpen ? (
                  <View style={{ flexDirection: 'row', gap: 8, marginTop: 4 }}>
                    <View style={{ flex: 1 }}>
                      <Button
                        compact
                        quiet
                        title="Enable Embed"
                        onPress={() => openRichWindow('Embed')}
                      />
                    </View>
                    <View style={{ flex: 1 }}>
                      <Button
                        compact
                        quiet
                        title="Enable Components"
                        onPress={() => openRichWindow('Components')}
                      />
                    </View>
                  </View>
                ) : null}
              </View>
            )}

            {/* Save Title Input Drawer */}
            {savingTitleOpen ? (
              <View style={[s.card, { borderColor: c.accent, marginTop: 8 }]}>
                <Field
                  label="Saved message title"
                  value={saveTitleInput}
                  onChangeText={setSaveTitleInput}
                  placeholder="e.g. Server Rules, Event Announcement"
                  autoCapitalize="sentences"
                />
                <View style={{ flexDirection: 'row', gap: 8 }}>
                  <View style={{ flex: 1 }}>
                    <Button
                      compact
                      title="Save"
                      onPress={() => persistSavedMessage(saveTitleInput)}
                    />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Button compact quiet title="Cancel" onPress={() => setSavingTitleOpen(false)} />
                  </View>
                </View>
              </View>
            ) : null}

            {!editing && splitEnabled && parts.length > 1 && !problem ? (
              <Text style={[s.muted, { color: c.accent, fontFamily: fonts.medium, marginTop: 6 }]}>
                Will auto-split into {parts.length} messages.
              </Text>
            ) : null}
            {problem ? <Text style={[s.muted, { color: c.danger, marginTop: 6 }]}>{problem}</Text> : null}
            {threadProblem ? (
              <Text style={[s.muted, { color: c.danger, marginTop: 4 }]}>{threadProblem}</Text>
            ) : null}
            {wrongType ? (
              <Text style={[s.muted, { color: c.danger }]}>
                A Components V2 message cannot change to another type.
              </Text>
            ) : null}
            {!cfg.token && !hooked ? (
              <Text style={s.muted}>Add your bot token in Configure first.</Text>
            ) : null}
          </View>
        )}
      </ScrollView>

      {/* STICKY BOTTOM BAR: Save & Send */}
      <View
        style={{
          backgroundColor: c.surface,
          borderTopWidth: 1,
          borderTopColor: c.border,
          paddingHorizontal: 14,
          paddingVertical: 10,
          flexDirection: 'row',
          gap: 10,
        }}
      >
        <View style={{ flex: 1 }}>
          <Button
            quiet
            title={sourceMode === 'editSaved' ? 'Update Saved' : 'Save'}
            onPress={() => {
              if (sourceMode === 'editSaved' && savedRecordId) {
                persistSavedMessage(savedRecordName);
              } else {
                setSaveTitleInput(savedRecordName || '');
                setSavingTitleOpen(true);
                setModeTab('Normal');
              }
            }}
            style={{ marginVertical: 0 }}
          />
        </View>
        <View style={{ flex: 2 }}>
          <Button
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
            style={{ marginVertical: 0 }}
          />
        </View>
      </View>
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
      Alert.alert('Clear cached server data?', 'Removes saved channels, roles, members, and emojis until you refresh.', [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Clear',
          style: 'destructive',
          onPress: async () => {
            await Cache.removeItem('channels').catch(() => {});
            setChList([]);
            setChUpdated(null);
            Alert.alert('Server cache cleared');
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
        'Restores default preferences. Your saved messages are kept.',
        [
          { text: 'Cancel', style: 'cancel' },
          { text: 'Reset', style: 'destructive', onPress: () => setD(buildSettingsState({})) },
        ]
      );
    }
  }

  const channelOptions = useMemo(
    () => [
      { value: '', label: 'None' },
      ...chList.map((x) => ({ value: x.id, label: x.label || x.name, hint: x.guild })),
    ],
    [chList]
  );

  return (
    <View>
      <WindowHeader
        title="Configure"
        subtitle="Bot token, default channel, webhooks, and backups"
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

        <View style={{ flexDirection: 'row', gap: 8, alignItems: 'flex-end', marginTop: 4 }}>
          <View style={{ flex: 1 }}>
            <Dropdown
              label="Default channel"
              value={d.channel || ''}
              options={channelOptions}
              searchable
              searchPlaceholder="Search channels..."
              onSelect={(v) => setD({ ...d, channel: v })}
            />
          </View>
          <Button
            compact
            quiet
            title={chLoading ? '...' : 'Refresh'}
            disabled={chLoading || !(d.token || '').trim()}
            onPress={loadChannelsForPicker}
            style={{ marginBottom: 8, height: 40, paddingHorizontal: 12 }}
          />
        </View>
        {chUpdated ? <Text style={s.muted}>Server cache updated {chUpdated}</Text> : null}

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

      <Section title="Sending & Media Defaults" summary="Mentions, split, compression, and confirmation">
        {switchRow('defaultMentions', 'Allow mentions to ping by default')}
        {switchRow('defaultSilent', 'Send without notification (@silent) by default')}
        {switchRow('defaultNoPreview', 'Hide link previews by default')}
        {switchRow('compressPhotos', 'Compress large photos (~80% quality)')}
        {switchRow('confirmSend', 'Confirm before sending messages')}
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginVertical: 5 }}>
          <Text style={[s.text, { flex: 1, paddingRight: 8 }]}>Enable auto-split by default</Text>
          <Switch
            value={!!d.split?.enabled}
            onValueChange={(v) => setD({ ...d, split: { ...(d.split || DEFAULT_SPLIT), enabled: v } })}
            trackColor={{ true: c.accent }}
          />
        </View>
      </Section>

      <Section title="Backup, Cache & Reset" summary="Export backups or clear stored data">
        <Dropdown
          label="Maintenance action"
          value=""
          placeholder="Choose backup or cache action..."
          options={[
            { value: 'backup', label: 'Open App Backup & Restore Window' },
            { value: 'clearChannels', label: 'Clear cached channels, roles & members' },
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
