import { useState, useEffect, useMemo } from 'react';
import Cache from '@react-native-async-storage/async-storage';
import { Text, View, Alert, Switch, Pressable, Share, ScrollView } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { Field, Button, s, c, fonts } from './ui';
import { Embeds, Blocks } from './editors';
import { fromMessage } from './load';
import { discord, webhook, isWebhook } from './api';

export const SAVED_MESSAGES_KEY = 'savedMessages';
export const LEGACY_DRAFTS_KEY = 'savedDrafts';
export const LEGACY_TEMPLATES_KEY = 'templates';
export const SENT_HISTORY_KEY = 'sentHistory';

export function getWebhooks(cfg) {
  if (Array.isArray(cfg.webhooks) && cfg.webhooks.length) {
    return cfg.webhooks.filter((w) => isWebhook(w.url));
  }
  if (isWebhook(cfg.webhook)) {
    return [{ id: 'default', name: 'Saved webhook', url: cfg.webhook }];
  }
  return [];
}

export function channelDisplay(item) {
  if (item.guild && item.label) {
    return { guild: item.guild, label: item.label };
  }
  const raw = item.name || '';
  const idx = raw.lastIndexOf(' in ');
  if (idx > 0) {
    return { label: raw.slice(0, idx), guild: raw.slice(idx + 4) };
  }
  return { label: raw || item.id, guild: item.guild || 'Server' };
}

export function groupByServer(items, getGuild) {
  const order = [];
  const map = new Map();
  for (const item of items) {
    const guild = getGuild(item) || 'Server';
    if (!map.has(guild)) {
      const entry = { guild, items: [] };
      map.set(guild, entry);
      order.push(entry);
    }
    map.get(guild).items.push(item);
  }
  return order;
}

export async function shareText(title, text) {
  try {
    await Share.share({ title, message: text });
  } catch (e) {
    Alert.alert('Could not open Share sheet', e.message);
  }
}

export function WindowHeader({ title, subtitle, onBack }) {
  return (
    <View style={{ marginBottom: 12 }}>
      <Pressable
        onPress={onBack}
        style={{
          alignSelf: 'flex-start',
          flexDirection: 'row',
          alignItems: 'center',
          gap: 5,
          paddingVertical: 5,
          paddingRight: 12,
          marginBottom: 4,
        }}
      >
        <Feather name="arrow-left" size={15} color={c.accent} />
        <Text style={{ color: c.accent, fontFamily: fonts.medium, fontSize: 14 }}>
          Back
        </Text>
      </Pressable>
      <Text style={[s.title, { marginBottom: subtitle ? 2 : 0 }]}>{title}</Text>
      {subtitle ? <Text style={s.muted}>{subtitle}</Text> : null}
    </View>
  );
}

export async function loadAllSavedMessages() {
  const [savedRaw, draftsRaw, tplsRaw] = await Promise.all([
    Cache.getItem(SAVED_MESSAGES_KEY).catch(() => null),
    Cache.getItem(LEGACY_DRAFTS_KEY).catch(() => null),
    Cache.getItem(LEGACY_TEMPLATES_KEY).catch(() => null),
  ]);
  const mainList = savedRaw ? JSON.parse(savedRaw) : [];
  if (Array.isArray(mainList) && mainList.length) return mainList;

  // One-time migration from legacy drafts/templates if present
  const migrated = [
    ...(Array.isArray(draftsRaw ? JSON.parse(draftsRaw) : []) ? JSON.parse(draftsRaw || '[]') : []),
    ...(Array.isArray(tplsRaw ? JSON.parse(tplsRaw) : []) ? JSON.parse(tplsRaw || '[]') : []),
  ];
  if (migrated.length) {
    await Cache.setItem(SAVED_MESSAGES_KEY, JSON.stringify(migrated)).catch(() => {});
  }
  return migrated;
}

function summarizeSavedItem(item) {
  const f = item?.f || {};
  const text = (f.body || f.above || '').trim();
  if (item.type === 'Embed') {
    const first = (f.embeds || [])[0];
    return text || (first?.title || first?.body || '').trim() || `${(f.embeds || []).length} embed(s)`;
  }
  if (item.type === 'Components') {
    const firstBlock = (f.blocks || []).find((b) => b.text);
    return text || (firstBlock?.text || '').trim() || `${(f.blocks || []).length} block(s)`;
  }
  return text || 'Empty message';
}

/* 1. Unified Saved Messages Window */
export function SavedLibraryWindow({ onBack, onUseItem, onEditItem }) {
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    loadAllSavedMessages()
      .then((all) => setItems(Array.isArray(all) ? all : []))
      .catch(() => setItems([]))
      .finally(() => setLoading(false));
  }, []);

  async function removeItem(target) {
    Alert.alert('Delete saved message?', `Remove "${target.name}"?`, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: async () => {
          const next = items.filter((x) => x.id !== target.id);
          setItems(next);
          await Cache.setItem(SAVED_MESSAGES_KEY, JSON.stringify(next)).catch(() => {});
        },
      },
    ]);
  }

  return (
    <View>
      <WindowHeader
        title="Saved Messages"
        subtitle="Use a saved message to compose, edit it directly, or delete it."
        onBack={onBack}
      />

      {loading ? (
        <Text style={s.muted}>Loading...</Text>
      ) : items.length === 0 ? (
        <View style={s.card}>
          <Text style={s.medium}>No saved messages yet</Text>
          <Text style={s.muted}>
            Tap Save in the bottom bar while composing a message to store it here.
          </Text>
        </View>
      ) : (
        items.map((item) => {
          const badge =
            item.type === 'Components'
              ? 'Components V2'
              : item.type === 'Embed'
                ? 'Embed'
                : 'Plain Text';
          return (
            <View key={item.id} style={s.card}>
              <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                <Text style={[s.heading, { flex: 1 }]} numberOfLines={1}>
                  {item.name}
                </Text>
                <View
                  style={{
                    backgroundColor: c.surface,
                    borderWidth: 1,
                    borderColor: c.border,
                    borderRadius: 6,
                    paddingHorizontal: 7,
                    paddingVertical: 2,
                  }}
                >
                  <Text style={{ color: c.accent, fontFamily: fonts.medium, fontSize: 11 }}>
                    {badge}
                  </Text>
                </View>
              </View>
              <Text style={[s.muted, { marginVertical: 2 }]}>{item.savedAt}</Text>
              <Text style={[s.text, { color: c.muted, marginTop: 4, marginBottom: 10 }]} numberOfLines={2}>
                {summarizeSavedItem(item)}
              </Text>

              <View style={{ flexDirection: 'row', gap: 6 }}>
                <View style={{ flex: 1 }}>
                  <Button compact title="Use" onPress={() => onUseItem(item)} />
                </View>
                <View style={{ flex: 1 }}>
                  <Button compact quiet title="Edit" onPress={() => onEditItem(item)} />
                </View>
                <View style={{ flex: 1 }}>
                  <Button compact quiet title="Delete" onPress={() => removeItem(item)} />
                </View>
              </View>
            </View>
          );
        })
      )}
    </View>
  );
}

/* 2. Edit Message Window (Link & Recent Sent) */
export function RecentSentWindow({ cfg, onBack, onLoadedMessage }) {
  const [link, setLink] = useState('');
  const [history, setHistory] = useState([]);
  const [busyId, setBusyId] = useState('');

  useEffect(() => {
    Cache.getItem(SENT_HISTORY_KEY)
      .then((v) => setHistory(v ? JSON.parse(v) : []))
      .catch(() => setHistory([]));
  }, []);

  async function loadFromLink() {
    const clean = link.trim();
    const m = clean.match(/channels\/(?:\d+|@me)\/(\d+)\/(\d+)/);
    if (!m) {
      return Alert.alert('Invalid message link', 'Paste a valid Discord message URL.');
    }
    if (!cfg.token) {
      return Alert.alert('Bot token needed', 'Add your bot token in Configure first.');
    }
    const [, channelId, messageId] = m;
    setBusyId('link');
    try {
      const raw = await discord(cfg.token, `/channels/${channelId}/messages/${messageId}`);
      const parsed = fromMessage(raw);
      onLoadedMessage({
        type: parsed.type,
        f: parsed.f,
        editing: {
          id: messageId,
          channel: channelId,
          hook: false,
          v2: parsed.type === 'Components',
        },
      });
    } catch (e) {
      Alert.alert('Could not load message', e.message);
    }
    setBusyId('');
  }

  async function loadHistoryEntry(item) {
    if (item.hook && !item.hookUrl) {
      return Alert.alert('Webhook missing', 'This message no longer has a saved webhook URL.');
    }
    if (!item.hook && !cfg.token) {
      return Alert.alert('Bot token needed', 'Add your bot token in Configure first.');
    }
    setBusyId(item.id);
    try {
      const raw = item.hook
        ? await webhook(item.hookUrl, {
            id: item.id,
            method: 'GET',
            threadId: item.threadId || undefined,
          })
        : await discord(cfg.token, `/channels/${item.channel}/messages/${item.id}`);
      const parsed = fromMessage(raw);
      onLoadedMessage({
        type: parsed.type,
        f: { ...parsed.f, threadId: item.threadId || '' },
        channel: !item.hook && item.channel ? item.channel : '',
        editing: {
          id: item.id,
          channel: item.channel,
          hook: !!item.hook,
          hookUrl: item.hook ? item.hookUrl : undefined,
          hookName: item.hook ? item.hookName : undefined,
          threadId: item.threadId || undefined,
          v2: parsed.type === 'Components',
        },
      });
    } catch (e) {
      Alert.alert('Could not load sent message', e.message);
    }
    setBusyId('');
  }

  function clearHistory() {
    Alert.alert('Clear recent sent history?', 'Removes the recent message list from this device.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Clear',
        style: 'destructive',
        onPress: () => {
          setHistory([]);
          Cache.removeItem(SENT_HISTORY_KEY).catch(() => {});
        },
      },
    ]);
  }

  return (
    <View>
      <WindowHeader
        title="Edit Message"
        subtitle="Load a sent message from a Discord link or pick from recent sent messages."
        onBack={onBack}
      />

      <View style={s.card}>
        <Text style={[s.heading, { marginBottom: 6 }]}>Load by Message Link</Text>
        <Field
          label="Discord message link"
          value={link}
          onChangeText={setLink}
          placeholder="https://discord.com/channels/..."
        />
        <Button
          compact
          title={busyId === 'link' ? 'Loading...' : 'Load Message'}
          disabled={!link.trim() || busyId === 'link'}
          onPress={loadFromLink}
        />
      </View>

      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginVertical: 6 }}>
        <Text style={s.heading}>Recent Sent ({history.length})</Text>
        {history.length > 0 ? (
          <Pressable onPress={clearHistory} style={{ paddingVertical: 4 }}>
            <Text style={[s.muted, { marginVertical: 0 }]}>Clear list</Text>
          </Pressable>
        ) : null}
      </View>

      {history.length === 0 ? (
        <View style={s.card}>
          <Text style={s.muted}>No recent sent messages recorded yet.</Text>
        </View>
      ) : (
        history.map((item) => (
          <View key={item.id} style={s.card}>
            <Text style={s.medium} numberOfLines={2}>
              {item.snippet}
            </Text>
            <Text style={[s.muted, { marginVertical: 4 }]} numberOfLines={1}>
              {item.targetLabel} • {item.sentAt}
            </Text>
            <Button
              compact
              quiet
              title={busyId === item.id ? 'Loading...' : 'Edit Message'}
              disabled={busyId === item.id}
              onPress={() => loadHistoryEntry(item)}
            />
          </View>
        ))
      )}
    </View>
  );
}

/* 3. Dedicated Rich Layout Window (Embed or Components V2) */
export function RichEditorWindow({
  mode,
  initialEmbeds,
  initialBlocks,
  files,
  autoSplit,
  onBack,
  onOpenWindow,
  onSave,
  onRemove,
}) {
  const isEmbed = mode === 'Embed';
  const [embeds, setEmbeds] = useState(() =>
    initialEmbeds?.length
      ? initialEmbeds
      : [{ id: `${Date.now()}-1`, title: '', body: '', color: '4FB6A8' }]
  );
  const [blocks, setBlocks] = useState(() =>
    initialBlocks?.length
      ? initialBlocks
      : [
          {
            id: `${Date.now()}-1`,
            kind: 'Container',
            color: '4FB6A8',
            blocks: [{ id: `${Date.now()}-2`, kind: 'Text', text: '' }],
          },
        ]
  );

  function confirmRemove() {
    Alert.alert(
      `Remove ${isEmbed ? 'Embed' : 'Components V2'}?`,
      `This will clear all ${isEmbed ? 'embeds' : 'Components V2 blocks'} from this message and return to plain text.`,
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Remove', style: 'destructive', onPress: onRemove },
      ]
    );
  }

  return (
    <View style={{ flex: 1 }}>
      {/* Sticky Header */}
      <View
        style={{
          backgroundColor: c.surface,
          borderBottomWidth: 1,
          borderBottomColor: c.border,
          paddingHorizontal: 14,
          paddingVertical: 10,
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'space-between',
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
          {isEmbed ? 'Edit Embed' : 'Edit Components V2'}
        </Text>
        <View style={{ width: 48 }} />
      </View>

      <ScrollView
        contentContainerStyle={{ padding: 14, paddingBottom: 32 }}
        keyboardShouldPersistTaps="handled"
      >
        {isEmbed ? (
          <Embeds
            embeds={embeds}
            onChange={setEmbeds}
            files={files}
            autoSplit={autoSplit}
            onOpenWindow={onOpenWindow}
          />
        ) : (
          <Blocks
            blocks={blocks}
            onChange={setBlocks}
            files={files}
            autoSplit={autoSplit}
            onOpenWindow={onOpenWindow}
          />
        )}

        <View style={{ marginTop: 14 }}>
          <Button
            danger
            quiet
            title={isEmbed ? 'Remove Embed' : 'Remove Components'}
            onPress={confirmRemove}
          />
        </View>
      </ScrollView>

      {/* Sticky Bottom Bar */}
      <View
        style={{
          backgroundColor: c.surface,
          borderTopWidth: 1,
          borderTopColor: c.border,
          paddingHorizontal: 14,
          paddingVertical: 10,
        }}
      >
        <Button
          title={isEmbed ? 'Done & Apply Embed' : 'Done & Apply Components'}
          onPress={() => onSave(isEmbed ? { embeds } : { blocks })}
        />
      </View>
    </View>
  );
}

/* 4. App Backup & Restore Window */
export function BackupWindow({ currentSettings, onBack, onImportSettings }) {
  const [tab, setTab] = useState('Export');
  const [includeSecrets, setIncludeSecrets] = useState(false);
  const [savedItems, setSavedItems] = useState([]);
  const [raw, setRaw] = useState('');

  useEffect(() => {
    loadAllSavedMessages()
      .then((list) => setSavedItems(list))
      .catch(() => setSavedItems([]));
  }, []);

  const backupJson = useMemo(() => {
    const safeSettings = { ...currentSettings };
    if (!includeSecrets) {
      delete safeSettings.token;
      delete safeSettings.webhook;
      delete safeSettings.webhooks;
    }
    return JSON.stringify(
      {
        app: 'Discord Desk',
        version: 3,
        exportedAt: new Date().toISOString(),
        settings: safeSettings,
        savedMessages: savedItems,
      },
      null,
      2
    );
  }, [includeSecrets, currentSettings, savedItems]);

  async function handleRestore() {
    try {
      const parsed = JSON.parse(raw);
      if (!parsed || typeof parsed !== 'object' || (!parsed.settings && !parsed.savedMessages && !parsed.templates)) {
        throw new Error('Paste a valid Discord Desk backup JSON.');
      }
      const restoredList = Array.isArray(parsed.savedMessages)
        ? parsed.savedMessages
        : Array.isArray(parsed.templates)
          ? parsed.templates
          : null;
      if (restoredList) {
        await Cache.setItem(SAVED_MESSAGES_KEY, JSON.stringify(restoredList));
      }
      if (parsed.settings && typeof parsed.settings === 'object') {
        onImportSettings(parsed.settings);
      }
      Alert.alert('Backup restored', 'Tap Save Settings in Configure to keep restored preferences.');
    } catch (e) {
      Alert.alert('Could not restore backup', e.message);
    }
  }

  return (
    <View>
      <WindowHeader
        title="App Backup & Restore"
        subtitle="Export or restore settings and saved messages"
        onBack={onBack}
      />

      <View style={{ flexDirection: 'row', gap: 8, marginBottom: 10 }}>
        {['Export', 'Import'].map((t) => (
          <View key={t} style={{ flex: 1 }}>
            <Button compact quiet={tab !== t} title={t} onPress={() => setTab(t)} />
          </View>
        ))}
      </View>

      {tab === 'Export' ? (
        <View>
          <View style={[s.card, { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }]}>
            <View style={{ flex: 1, paddingRight: 10 }}>
              <Text style={s.text}>Include secrets (bot token & webhooks)</Text>
              <Text style={s.muted}>
                {includeSecrets
                  ? `Full export: includes credentials, ${getWebhooks(currentSettings).length} webhook(s), and ${savedItems.length} saved message(s).`
                  : `Safe export: excludes credentials; includes preferences and ${savedItems.length} saved message(s).`}
              </Text>
            </View>
            <Switch
              value={includeSecrets}
              onValueChange={setIncludeSecrets}
              trackColor={{ true: c.accent }}
            />
          </View>

          <Button
            compact
            title="Share / Export Backup"
            disabled={!backupJson}
            onPress={() => shareText('Discord Desk Backup', backupJson)}
          />

          <Field
            label="Backup JSON"
            multiline
            mono
            editable={false}
            selectTextOnFocus
            value={backupJson}
            minHeight={220}
          />
        </View>
      ) : (
        <View>
          <Field
            label="Paste Discord Desk Backup JSON"
            multiline
            mono
            value={raw}
            onChangeText={setRaw}
            placeholder='{"app":"Discord Desk","settings":{...}}'
            minHeight={200}
          />
          <Button compact title="Restore Backup" disabled={!raw.trim()} onPress={handleRestore} />
        </View>
      )}
    </View>
  );
}

/* 5. Color Picker Window */
const toHex = (h, sat, l) =>
  [0, 8, 4]
    .map((n) => {
      const k = (n + h / 30) % 12;
      const v = l - sat * Math.min(l, 1 - l) * Math.max(-1, Math.min(k - 3, 9 - k, 1));
      return Math.round(v * 255).toString(16).padStart(2, '0');
    })
    .join('')
    .toUpperCase();

const DISCORD_COLORS = ['5865F2', '57F287', 'FEE75C', 'EB459E', 'ED4245', 'FFFFFF', '23272A', '4FB6A8'];
const GRID_COLORS = [0, 25, 45, 90, 140, 175, 200, 225, 265, 320].flatMap((h) =>
  [0.75, 0.62, 0.5, 0.38, 0.28].map((l) => toHex(h, 0.75, l))
);
const validHex = (v) => /^[0-9a-f]{6}$/i.test(v || '');

export function ColorPickerWindow({ initialColor = '', onBack, onSelect }) {
  const [draft, setDraft] = useState(initialColor || '');

  const swatch = (hex) => (
    <Pressable
      key={hex}
      accessibilityLabel={`Color ${hex}`}
      onPress={() => setDraft(hex)}
      style={{
        width: '18%',
        height: 34,
        borderRadius: 8,
        backgroundColor: '#' + hex,
        borderWidth: draft === hex ? 2 : 0,
        borderColor: c.text,
      }}
    />
  );

  return (
    <View>
      <WindowHeader
        title="Accent Color"
        subtitle="Pick a swatch or enter a 6-digit hex code"
        onBack={onBack}
      />

      <Text style={s.muted}>Discord presets</Text>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginBottom: 12 }}>
        {DISCORD_COLORS.map(swatch)}
      </View>

      <Text style={s.muted}>Palette</Text>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginBottom: 12 }}>
        {GRID_COLORS.map(swatch)}
      </View>

      <Field
        label="Hex code"
        mono
        value={draft}
        maxLength={6}
        onChangeText={(v) => setDraft(v.replace('#', '').toUpperCase())}
        placeholder="4FB6A8"
      />

      <View
        style={{
          height: 34,
          borderRadius: 8,
          marginBottom: 10,
          backgroundColor: validHex(draft) ? '#' + draft : c.card,
          borderWidth: 1,
          borderColor: c.border,
        }}
      />

      <Button compact title="Use Selected Color" disabled={!validHex(draft)} onPress={() => onSelect(draft)} />
      <Button compact quiet title="Clear Color" onPress={() => onSelect('')} />
    </View>
  );
}
