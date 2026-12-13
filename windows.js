import { useState, useEffect, useMemo } from 'react';
import Cache from '@react-native-async-storage/async-storage';
import { Text, View, Alert, Switch, Pressable, Image, Share } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { Field, Button, Dropdown, s, c, fonts } from './ui';
import { fromMessage, parseDiscohookJson } from './load';
import { discord, webhook, isWebhook } from './api';

export const DRAFTS_KEY = 'savedDrafts';
export const TEMPLATES_KEY = 'templates';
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

function pad2(n) {
  return String(n).padStart(2, '0');
}

function formatLocalInput(d) {
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())} ${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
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

function summarizeSavedItem(item) {
  const f = item?.f || {};
  if (item.type === 'Plain') return (f.body || '').trim() || 'Empty plain text message';
  if (item.type === 'Embed') {
    const first = (f.embeds || [])[0];
    return (
      (first?.title || first?.body || f.above || '').trim() ||
      `${(f.embeds || []).length} embed(s)`
    );
  }
  const firstBlock = (f.blocks || []).find((b) => b.text);
  return (firstBlock?.text || '').trim() || `${(f.blocks || []).length} block(s)`;
}

/* 1. Saved Drafts & Templates Window */
export function SavedLibraryWindow({ kind, type, onBack, onUseItem, onEditItem }) {
  const isDrafts = kind === 'drafts';
  const storageKey = isDrafts ? DRAFTS_KEY : TEMPLATES_KEY;
  const typeTitle = type === 'Components' ? 'Components V2' : type;
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    Cache.getItem(storageKey)
      .then((raw) => {
        const all = raw ? JSON.parse(raw) : [];
        setItems(Array.isArray(all) ? all : []);
      })
      .catch(() => setItems([]))
      .finally(() => setLoading(false));
  }, [storageKey]);

  const filtered = useMemo(
    () => items.filter((item) => (item.type || 'Plain') === type),
    [items, type]
  );

  async function removeItem(target) {
    Alert.alert(
      `Delete ${isDrafts ? 'draft' : 'template'}?`,
      `Remove "${target.name}"?`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete',
          style: 'destructive',
          onPress: async () => {
            const next = items.filter((x) => x.id !== target.id);
            setItems(next);
            await Cache.setItem(storageKey, JSON.stringify(next)).catch(() => {});
          },
        },
      ]
    );
  }

  return (
    <View>
      <WindowHeader
        title={`${typeTitle} ${isDrafts ? 'Drafts' : 'Templates'}`}
        subtitle={
          isDrafts
            ? 'Use a draft to compose, edit the draft directly, or delete it.'
            : 'Use a template as a starting point, edit the template, or delete it.'
        }
        onBack={onBack}
      />

      {loading ? (
        <Text style={s.muted}>Loading...</Text>
      ) : filtered.length === 0 ? (
        <View style={s.card}>
          <Text style={s.medium}>
            No {typeTitle} {isDrafts ? 'drafts' : 'templates'} yet
          </Text>
          <Text style={s.muted}>
            Open New {typeTitle} and choose Save {isDrafts ? 'Draft' : 'Template'} from Options to store items here.
          </Text>
        </View>
      ) : (
        filtered.map((item) => (
          <View key={item.id} style={s.card}>
            <Text style={s.heading} numberOfLines={1}>
              {item.name}
            </Text>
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
        ))
      )}
    </View>
  );
}

/* 2. Recent Sent & Edit Window */
export function RecentSentWindow({ cfg, filterType, onBack, onLoadedMessage }) {
  const [link, setLink] = useState('');
  const [history, setHistory] = useState([]);
  const [busyId, setBusyId] = useState('');
  const [showAllTypes, setShowAllTypes] = useState(false);

  useEffect(() => {
    Cache.getItem(SENT_HISTORY_KEY)
      .then((v) => setHistory(v ? JSON.parse(v) : []))
      .catch(() => setHistory([]));
  }, []);

  const visibleHistory = useMemo(() => {
    if (showAllTypes || !filterType) return history;
    return history.filter((item) => !item.type || item.type === filterType);
  }, [history, filterType, showAllTypes]);

  async function loadFromLink() {
    const clean = link.trim();
    const m = clean.match(/channels\/(?:\d+|@me)\/(\d+)\/(\d+)/);
    if (!m) {
      return Alert.alert('Invalid message link', 'Paste a valid Discord message URL.');
    }
    if (!cfg.token) {
      return Alert.alert('Bot token needed', 'Add your bot token in Config / Settings first.');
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
      return Alert.alert('Bot token needed', 'Add your bot token in Config / Settings first.');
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
        title="Recent Sent & Edit"
        subtitle="Load a sent message from a link or pick from recent history to edit it."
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
        <Text style={s.heading}>Recent Sent ({visibleHistory.length})</Text>
        <View style={{ flexDirection: 'row', gap: 10 }}>
          {filterType ? (
            <Pressable onPress={() => setShowAllTypes(!showAllTypes)} style={{ paddingVertical: 4 }}>
              <Text style={{ color: c.accent, fontFamily: fonts.medium, fontSize: 12 }}>
                {showAllTypes ? `Filter: ${filterType}` : 'Show all types'}
              </Text>
            </Pressable>
          ) : null}
          {history.length > 0 ? (
            <Pressable onPress={clearHistory} style={{ paddingVertical: 4 }}>
              <Text style={[s.muted, { marginVertical: 0 }]}>Clear list</Text>
            </Pressable>
          ) : null}
        </View>
      </View>

      {visibleHistory.length === 0 ? (
        <View style={s.card}>
          <Text style={s.muted}>No recent sent messages found for this view.</Text>
        </View>
      ) : (
        visibleHistory.map((item) => (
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

/* 3. Format & Mentions Window */
export function FormatWindow({
  channels,
  roles,
  emojis,
  selectedText = '',
  onBack,
  onInsert,
}) {
  const [tab, setTab] = useState(selectedText ? 'Style' : 'Mentions');
  const [snippet, setSnippet] = useState('');
  const [userId, setUserId] = useState('');
  const [mentionQuery, setMentionQuery] = useState('');
  const [emojiQuery, setEmojiQuery] = useState('');
  const [timeInput, setTimeInput] = useState(() => formatLocalInput(new Date()));
  const [timeStyle, setTimeStyle] = useState('R');

  const cleanMention = mentionQuery.trim().toLowerCase();
  const groupedRoles = useMemo(() => {
    const filtered = !cleanMention
      ? roles
      : roles.filter(
          (r) =>
            r.name.toLowerCase().includes(cleanMention) ||
            (r.guild || '').toLowerCase().includes(cleanMention)
        );
    return groupByServer(filtered, (r) => r.guild || 'Server');
  }, [roles, cleanMention]);

  const groupedChannels = useMemo(() => {
    const filtered = !cleanMention
      ? channels
      : channels.filter((ch) => {
          const { guild, label } = channelDisplay(ch);
          return (
            label.toLowerCase().includes(cleanMention) ||
            guild.toLowerCase().includes(cleanMention) ||
            (ch.name || '').toLowerCase().includes(cleanMention)
          );
        });
    return groupByServer(filtered, (ch) => channelDisplay(ch).guild);
  }, [channels, cleanMention]);

  const filteredEmojis = useMemo(() => {
    const q = emojiQuery.trim().toLowerCase();
    return emojis.filter(
      (e) => !q || e.name.toLowerCase().includes(q) || (e.guild || '').toLowerCase().includes(q)
    );
  }, [emojis, emojiQuery]);

  const parsedDate = new Date(timeInput.trim().replace(' ', 'T'));
  const unix = isNaN(parsedDate.getTime())
    ? Math.floor(Date.now() / 1000)
    : Math.floor(parsedDate.getTime() / 1000);
  const timeTag = `<t:${unix}:${timeStyle}>`;

  const appendTag = (tag) => setSnippet((old) => (old.trim() ? `${old.trim()} ${tag}` : tag));

  const stylesList = [
    { value: 'R', label: 'Relative (e.g. in 5 minutes)' },
    { value: 't', label: 'Short Time (e.g. 9:30 PM)' },
    { value: 'T', label: 'Long Time (e.g. 9:30:00 PM)' },
    { value: 'd', label: 'Short Date (e.g. 12/12/2026)' },
    { value: 'D', label: 'Long Date (e.g. December 12, 2026)' },
    { value: 'f', label: 'Short Date/Time' },
    { value: 'F', label: 'Long Date/Time' },
  ];

  const markdownStyles = [
    ['Bold', '**', '**', 'bold text'],
    ['Italic', '*', '*', 'italic text'],
    ['Underline', '__', '__', 'underlined text'],
    ['Strikethrough', '~~', '~~', 'strikethrough'],
    ['Spoiler', '||', '||', 'hidden spoiler'],
    ['Inline code', '`', '`', 'code'],
    ['Code block', '```\n', '\n```', 'code block'],
    ['Quote', '> ', '', 'quoted line'],
    ['Subtext', '-# ', '', 'small subtext'],
    ['Heading 1', '# ', '', 'Heading'],
    ['Heading 2', '## ', '', 'Subheading'],
    ['Masked link', '[', '](https://example.com)', 'Link text'],
  ];

  const shiftTime = (mins) => {
    const base = isNaN(parsedDate.getTime()) ? new Date() : parsedDate;
    setTimeInput(formatLocalInput(new Date(base.getTime() + mins * 60000)));
  };

  return (
    <View>
      <WindowHeader
        title="Format & Mentions"
        subtitle={selectedText ? `Highlighted: "${selectedText}"` : 'Build mentions, emojis, timestamps, or Markdown tags'}
        onBack={onBack}
      />

      <View style={s.card}>
        <Field
          label="Ready to insert"
          mono
          value={snippet}
          onChangeText={setSnippet}
          placeholder="Select items below or type directly..."
        />
        <View style={{ flexDirection: 'row', gap: 8 }}>
          <View style={{ flex: 2 }}>
            <Button
              compact
              title={selectedText ? 'Replace Selection' : 'Insert into Message'}
              disabled={!snippet.trim()}
              onPress={() => onInsert(snippet)}
            />
          </View>
          {snippet ? (
            <View style={{ flex: 1 }}>
              <Button compact quiet title="Clear" onPress={() => setSnippet('')} />
            </View>
          ) : null}
        </View>
      </View>

      <Dropdown
        label="Category"
        value={tab}
        options={[
          { value: 'Mentions', label: 'Mentions & Channels' },
          { value: 'Emojis', label: 'Custom Server Emojis' },
          { value: 'Time', label: 'Dynamic Timestamps' },
          { value: 'Style', label: 'Markdown Formatting' },
        ]}
        onSelect={setTab}
      />

      {tab === 'Mentions' && (
        <View style={{ marginTop: 6 }}>
          <View style={{ flexDirection: 'row', gap: 8, marginBottom: 8 }}>
            <View style={{ flex: 1 }}>
              <Button compact quiet title="@everyone" onPress={() => appendTag('@everyone')} />
            </View>
            <View style={{ flex: 1 }}>
              <Button compact quiet title="@here" onPress={() => appendTag('@here')} />
            </View>
          </View>

          <View style={{ flexDirection: 'row', gap: 8, alignItems: 'flex-end', marginBottom: 8 }}>
            <View style={{ flex: 2 }}>
              <Field
                label="User ID"
                mono
                value={userId}
                onChangeText={setUserId}
                keyboardType="number-pad"
                placeholder="123456789012345678"
              />
            </View>
            <View style={{ flex: 1, marginBottom: 8 }}>
              <Button
                compact
                quiet
                title="Add User"
                disabled={!userId.trim()}
                onPress={() => appendTag(`<@${userId.trim()}>`)}
              />
            </View>
          </View>

          {(roles.length > 0 || channels.length > 0) && (
            <Field
              label="Filter roles, channels, or servers"
              value={mentionQuery}
              onChangeText={setMentionQuery}
              placeholder="Search role, channel, or server..."
            />
          )}

          {groupedRoles.map((group) => (
            <View key={`roles-${group.guild}`} style={{ marginBottom: 8 }}>
              <Text style={[s.muted, { color: c.accent, fontFamily: fonts.medium }]}>
                Roles • {group.guild}
              </Text>
              {group.items.map((r) => (
                <Button
                  key={r.id}
                  compact
                  quiet
                  title={`@${r.name}`}
                  onPress={() => appendTag(`<@&${r.id}>`)}
                />
              ))}
            </View>
          ))}

          {groupedChannels.map((group) => (
            <View key={`chs-${group.guild}`} style={{ marginBottom: 8 }}>
              <Text style={[s.muted, { color: c.accent, fontFamily: fonts.medium }]}>
                Channels • {group.guild}
              </Text>
              {group.items.map((ch) => (
                <Button
                  key={ch.id}
                  compact
                  quiet
                  title={channelDisplay(ch).label}
                  onPress={() => appendTag(`<#${ch.id}>`)}
                />
              ))}
            </View>
          ))}

          {!roles.length && !channels.length ? (
            <Text style={s.muted}>Refresh your channel list in Destination to load server roles and channels.</Text>
          ) : null}
        </View>
      )}

      {tab === 'Emojis' && (
        <View style={{ marginTop: 6 }}>
          <Field
            label="Filter server emojis"
            value={emojiQuery}
            onChangeText={setEmojiQuery}
            placeholder="Search emoji or server..."
          />
          {filteredEmojis.length === 0 ? (
            <Text style={s.muted}>No custom emojis cached. Refresh channels with a bot token first.</Text>
          ) : (
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
              {filteredEmojis.map((e) => (
                <Pressable
                  key={e.id}
                  onPress={() => appendTag(`<${e.animated ? 'a' : ''}:${e.name}:${e.id}>`)}
                  style={{
                    backgroundColor: c.card,
                    borderWidth: 1,
                    borderColor: c.border,
                    borderRadius: 9,
                    padding: 9,
                    flexDirection: 'row',
                    alignItems: 'center',
                    gap: 8,
                  }}
                >
                  <Image
                    source={{ uri: `https://cdn.discordapp.com/emojis/${e.id}.${e.animated ? 'gif' : 'png'}` }}
                    style={{ width: 20, height: 20 }}
                  />
                  <Text style={s.text}>:{e.name}:</Text>
                </Pressable>
              ))}
            </View>
          )}
        </View>
      )}

      {tab === 'Time' && (
        <View style={{ marginTop: 6 }}>
          <Field
            label="Date & time (YYYY-MM-DD HH:MM)"
            mono
            value={timeInput}
            onChangeText={setTimeInput}
            placeholder="2026-12-13 21:30"
          />
          <View style={{ flexDirection: 'row', gap: 6, marginBottom: 8 }}>
            <View style={{ flex: 1 }}>
              <Button compact quiet title="Now" onPress={() => setTimeInput(formatLocalInput(new Date()))} />
            </View>
            <View style={{ flex: 1 }}>
              <Button compact quiet title="+1h" onPress={() => shiftTime(60)} />
            </View>
            <View style={{ flex: 1 }}>
              <Button compact quiet title="+1d" onPress={() => shiftTime(1440)} />
            </View>
          </View>

          <Dropdown
            label="Timestamp display style"
            value={timeStyle}
            options={stylesList}
            onSelect={(code) => {
              setTimeStyle(code);
              setSnippet(`<t:${unix}:${code}>`);
            }}
          />

          <Button compact title={`Use ${timeTag}`} onPress={() => setSnippet(timeTag)} />
        </View>
      )}

      {tab === 'Style' && (
        <View style={{ marginTop: 6 }}>
          {markdownStyles.map(([label, prefix, suffix, placeholder]) => {
            const preview = `${prefix}${selectedText || placeholder}${suffix}`;
            return (
              <Button
                key={label}
                compact
                quiet
                title={`${label} — ${preview.replace(/\n/g, ' ').slice(0, 32)}`}
                onPress={() => setSnippet(preview)}
              />
            );
          })}
        </View>
      )}
    </View>
  );
}

/* 4. JSON Editor Window (JetBrains Mono) */
export function JsonWindow({ exportData, onBack, onApply }) {
  const [tab, setTab] = useState('Export');
  const [wordWrap, setWordWrap] = useState(true);
  const [raw, setRaw] = useState('');
  const [choices, setChoices] = useState([]);

  const exportJson = useMemo(() => {
    if (!exportData) return '';
    return JSON.stringify(exportData, null, 2);
  }, [exportData]);

  function prettifyImport() {
    try {
      const parsed = JSON.parse(raw);
      setRaw(JSON.stringify(parsed, null, 2));
    } catch (e) {
      Alert.alert('Invalid JSON', e.message);
    }
  }

  function handleImport() {
    try {
      const list = parseDiscohookJson(raw);
      if (list.length > 1) {
        setChoices(list);
        return;
      }
      const parsed = fromMessage(list[0]);
      onApply(parsed);
    } catch (e) {
      Alert.alert('Could not import JSON', e.message);
    }
  }

  return (
    <View>
      <WindowHeader
        title="JSON Editor"
        subtitle="Inspect, prettify, share, or import Discord and Discohook JSON payloads"
        onBack={onBack}
      />

      <View style={{ flexDirection: 'row', gap: 8, marginBottom: 10 }}>
        {['Export', 'Import'].map((t) => (
          <View key={t} style={{ flex: 1 }}>
            <Button compact quiet={tab !== t} title={t} onPress={() => setTab(t)} />
          </View>
        ))}
      </View>

      <View
        style={{
          flexDirection: 'row',
          justifyContent: 'space-between',
          alignItems: 'center',
          marginBottom: 8,
          paddingHorizontal: 4,
        }}
      >
        <Text style={s.text}>Word Wrap</Text>
        <Switch value={wordWrap} onValueChange={setWordWrap} trackColor={{ true: c.accent }} />
      </View>

      {tab === 'Export' ? (
        <View>
          <Field
            label="Discord Message JSON"
            multiline
            mono
            wordWrap={wordWrap}
            editable={false}
            selectTextOnFocus
            value={exportJson}
            style={{ minHeight: 240 }}
          />
          <Button
            compact
            title="Share / Export JSON"
            disabled={!exportJson}
            onPress={() => shareText('Discord Desk Message JSON', exportJson)}
          />
        </View>
      ) : (
        <View>
          <Field
            label="Paste Discohook or Discord message JSON"
            multiline
            mono
            wordWrap={wordWrap}
            value={raw}
            onChangeText={(v) => {
              setRaw(v);
              setChoices([]);
            }}
            placeholder='{"content":"Hello","embeds":[...]}'
            style={{ minHeight: 210 }}
          />
          <View style={{ flexDirection: 'row', gap: 8, marginBottom: 6 }}>
            <View style={{ flex: 1 }}>
              <Button compact quiet title="Prettify JSON" disabled={!raw.trim()} onPress={prettifyImport} />
            </View>
            <View style={{ flex: 1 }}>
              <Button compact title="Apply JSON" disabled={!raw.trim()} onPress={handleImport} />
            </View>
          </View>

          {choices.length > 1 ? (
            <View style={{ marginTop: 8 }}>
              <Text style={s.muted}>
                This backup contains {choices.length} messages. Choose one to load:
              </Text>
              {choices.map((msg, idx) => (
                <Button
                  key={idx}
                  compact
                  quiet
                  title={`Load Message ${idx + 1}${msg.content ? ` — ${msg.content.slice(0, 24)}` : ''}`}
                  onPress={() => {
                    try {
                      onApply(fromMessage(msg));
                    } catch (e) {
                      Alert.alert('Could not load message', e.message);
                    }
                  }}
                />
              ))}
            </View>
          ) : null}
        </View>
      )}
    </View>
  );
}

/* 5. App Backup & Restore Window (JetBrains Mono) */
export function BackupWindow({ currentSettings, onBack, onImportSettings }) {
  const [tab, setTab] = useState('Export');
  const [includeSecrets, setIncludeSecrets] = useState(false);
  const [templates, setTemplates] = useState([]);
  const [drafts, setDrafts] = useState([]);
  const [raw, setRaw] = useState('');

  useEffect(() => {
    Promise.all([
      Cache.getItem(TEMPLATES_KEY).catch(() => null),
      Cache.getItem(DRAFTS_KEY).catch(() => null),
    ]).then(([tRaw, dRaw]) => {
      setTemplates(tRaw ? JSON.parse(tRaw) : []);
      setDrafts(dRaw ? JSON.parse(dRaw) : []);
    });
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
        version: 2,
        exportedAt: new Date().toISOString(),
        settings: safeSettings,
        templates,
        drafts,
      },
      null,
      2
    );
  }, [includeSecrets, currentSettings, templates, drafts]);

  async function handleRestore() {
    try {
      const parsed = JSON.parse(raw);
      if (!parsed || typeof parsed !== 'object' || (!parsed.settings && !parsed.templates && !parsed.drafts)) {
        throw new Error('Paste a valid Discord Desk backup JSON.');
      }
      if (Array.isArray(parsed.templates)) {
        await Cache.setItem(TEMPLATES_KEY, JSON.stringify(parsed.templates));
      }
      if (Array.isArray(parsed.drafts)) {
        await Cache.setItem(DRAFTS_KEY, JSON.stringify(parsed.drafts));
      }
      if (parsed.settings && typeof parsed.settings === 'object') {
        onImportSettings(parsed.settings);
      }
      Alert.alert('Backup restored', 'Tap Save Settings in Config / Settings to keep restored preferences.');
    } catch (e) {
      Alert.alert('Could not restore backup', e.message);
    }
  }

  return (
    <View>
      <WindowHeader
        title="App Backup & Restore"
        subtitle="Export or restore settings, saved drafts, and templates"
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
                  ? `Full export: includes credentials, ${getWebhooks(currentSettings).length} webhook(s), ${templates.length} template(s), and ${drafts.length} draft(s).`
                  : `Safe export: excludes credentials; includes preferences, ${templates.length} template(s), and ${drafts.length} draft(s).`}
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
            style={{ minHeight: 220 }}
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
            style={{ minHeight: 200 }}
          />
          <Button compact title="Restore Backup" disabled={!raw.trim()} onPress={handleRestore} />
        </View>
      )}
    </View>
  );
}

/* 6. Color Picker Window */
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
