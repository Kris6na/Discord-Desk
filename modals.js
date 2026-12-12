import { useState, useEffect, useMemo } from 'react';
import Cache from '@react-native-async-storage/async-storage';
import { Text, View, Alert, Switch, Modal, Pressable, ScrollView, Image, Share } from 'react-native';
import { Field, Button, s, c } from './ui';
import { fromMessage, parseDiscohookJson } from './load';
import {
  isWebhook,
  GEMINI_MODELS,
  DEFAULT_GEMINI_PRIMARY,
  DEFAULT_GEMINI_FALLBACK,
  rewriteWithGemini,
} from './api';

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

export function modelLabel(id, extraModels = []) {
  if (!id) return 'Off';
  return (
    extraModels.find((m) => m.id === id)?.label ||
    GEMINI_MODELS.find((m) => m.id === id)?.label ||
    id
  );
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

export function RewriteModal({ visible, onClose, text, cfg, liveModels = [], onApply }) {
  const [busy, setBusy] = useState(false);
  const [customPrompt, setCustomPrompt] = useState('');
  const [result, setResult] = useState('');
  const [meta, setMeta] = useState('');

  const hasKey = !!(cfg.geminiKey || '').trim();
  const primaryModel = cfg.geminiPrimary || DEFAULT_GEMINI_PRIMARY;
  const fallbackModel = cfg.geminiFallback !== undefined ? cfg.geminiFallback : DEFAULT_GEMINI_FALLBACK;

  useEffect(() => {
    if (visible) {
      setResult('');
      setMeta('');
    }
  }, [visible]);

  if (!visible) return null;

  const presets = [
    ['Fix Grammar & Spelling', 'Fix grammar, spelling, and punctuation while keeping the original meaning and tone.'],
    ['Professional / Announcement', 'Rewrite in a clear, polished, professional tone suitable for a Discord server announcement or rules post.'],
    ['Friendly & Casual', 'Rewrite in a warm, friendly, conversational tone suitable for a Discord community chat.'],
    ['Hype & Engaging', 'Make the message energetic, exciting, and engaging for a Discord event, launch, or giveaway.'],
    ['Format for Discord', 'Format this message cleanly for Discord using Markdown headings, bold highlights, and bullet points where helpful.'],
    ['Shorten / Summarize', 'Condense this message so it is short, punchy, and easy to skim while keeping all key details.'],
    ['Expand / Elaborate', 'Expand these notes into a clear, helpful, well-structured Discord message with complete sentences.'],
  ];

  async function run(stylePrompt) {
    if (!hasKey) {
      return Alert.alert('Gemini API key needed', 'Add your Gemini API key in Settings first.');
    }
    setBusy(true);
    setMeta('');
    try {
      const out = await rewriteWithGemini({
        apiKey: cfg.geminiKey,
        text,
        stylePrompt,
        primaryModel,
        fallbackModel,
      });
      setResult(out.text);
      setMeta(
        out.usedFallback
          ? `Generated with ${modelLabel(out.modelUsed, liveModels)} (fallback used)`
          : `Generated with ${modelLabel(out.modelUsed, liveModels)}`
      );
    } catch (e) {
      Alert.alert('AI Rewrite failed', e.message);
    }
    setBusy(false);
  }

  return (
    <Modal visible transparent animationType="fade" onRequestClose={onClose}>
      <View style={{ flex: 1, justifyContent: 'center', padding: 16, backgroundColor: '#000B' }}>
        <View style={{ backgroundColor: c.bg, borderRadius: 16, padding: 16, maxHeight: '92%' }}>
          <Text style={[s.text, { fontWeight: '700', fontSize: 20, marginBottom: 4 }]}>✨ AI Rewrite</Text>
          <Text style={s.muted}>
            Primary: {modelLabel(primaryModel, liveModels)} • Fallback: {modelLabel(fallbackModel, liveModels)}
          </Text>

          {!hasKey && (
            <View style={{ backgroundColor: c.card, borderLeftWidth: 4, borderLeftColor: c.accent, borderRadius: 10, padding: 10, marginVertical: 6 }}>
              <Text style={s.text}>No Gemini API key saved yet. Add your key in Settings whenever you're ready to enable AI rewrites.</Text>
            </View>
          )}

          <ScrollView keyboardShouldPersistTaps="handled" style={{ marginVertical: 6 }}>
            {result ? (
              <View style={{ marginBottom: 10 }}>
                {meta ? <Text style={[s.muted, { color: c.accent, fontWeight: '700' }]}>{meta}</Text> : null}
                <Field
                  label="Rewritten preview (editable before applying)"
                  multiline
                  value={result}
                  onChangeText={setResult}
                  autoCapitalize="sentences"
                />
                <View style={{ flexDirection: 'row', gap: 8 }}>
                  <View style={{ flex: 2 }}>
                    <Button
                      title="Use this text"
                      onPress={() => {
                        onApply(result);
                        onClose();
                      }}
                    />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Button quiet title="Discard" onPress={() => { setResult(''); setMeta(''); }} />
                  </View>
                </View>
              </View>
            ) : null}

            <Text style={s.muted}>{busy ? 'Rewriting with Gemini…' : 'Choose a rewrite style:'}</Text>
            {presets.map(([label, prompt]) => (
              <Button
                key={label}
                quiet
                title={label}
                disabled={busy || !hasKey || !(text || '').trim()}
                onPress={() => run(prompt)}
              />
            ))}

            <View style={{ marginTop: 8 }}>
              <Field
                label="Or custom instruction"
                value={customPrompt}
                onChangeText={setCustomPrompt}
                placeholder="e.g. Translate to Hindi, or make it sound stricter"
                autoCapitalize="sentences"
              />
              <Button
                quiet
                title={busy ? 'Working…' : 'Run custom rewrite'}
                disabled={busy || !hasKey || !customPrompt.trim() || !(text || '').trim()}
                onPress={() => run(customPrompt.trim())}
              />
            </View>
          </ScrollView>

          <Button quiet title="Close" onPress={onClose} />
        </View>
      </View>
    </Modal>
  );
}

export function FormatModal({ visible, onClose, channels, roles, emojis, selectedText = '', onInsert }) {
  const [tab, setTab] = useState('Mentions');
  const [snippet, setSnippet] = useState('');
  const [userId, setUserId] = useState('');
  const [mentionQuery, setMentionQuery] = useState('');
  const [emojiQuery, setEmojiQuery] = useState('');
  const [timeInput, setTimeInput] = useState(() => formatLocalInput(new Date()));
  const [timeStyle, setTimeStyle] = useState('R');

  useEffect(() => {
    if (visible) {
      setSnippet('');
      if (selectedText) setTab('Style');
    }
  }, [visible, selectedText]);

  const cleanMention = mentionQuery.trim().toLowerCase();

  const groupedRoles = useMemo(() => {
    if (!visible) return [];
    const filtered = !cleanMention
      ? roles
      : roles.filter(
          (r) =>
            r.name.toLowerCase().includes(cleanMention) ||
            (r.guild || '').toLowerCase().includes(cleanMention)
        );
    return groupByServer(filtered, (r) => r.guild || 'Server');
  }, [visible, roles, cleanMention]);

  const groupedChannels = useMemo(() => {
    if (!visible) return [];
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
  }, [visible, channels, cleanMention]);

  const filteredEmojis = useMemo(() => {
    if (!visible) return [];
    const q = emojiQuery.trim().toLowerCase();
    return emojis.filter((e) => !q || e.name.toLowerCase().includes(q) || (e.guild || '').toLowerCase().includes(q));
  }, [visible, emojis, emojiQuery]);

  if (!visible) return null;

  const parsedDate = new Date(timeInput.trim().replace(' ', 'T'));
  const unix = isNaN(parsedDate.getTime()) ? Math.floor(Date.now() / 1000) : Math.floor(parsedDate.getTime() / 1000);
  const timeTag = `<t:${unix}:${timeStyle}>`;

  const appendTag = (tag) => setSnippet((old) => (old.trim() ? `${old.trim()} ${tag}` : tag));

  const stylesList = [
    ['R', 'Relative (e.g. in 5 minutes)'],
    ['t', 'Short Time (e.g. 9:30 PM)'],
    ['T', 'Long Time (e.g. 9:30:00 PM)'],
    ['d', 'Short Date (e.g. 12/12/2026)'],
    ['D', 'Long Date (e.g. December 12, 2026)'],
    ['f', 'Short Date/Time'],
    ['F', 'Long Date/Time'],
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
    <Modal visible transparent animationType="fade" onRequestClose={onClose}>
      <View style={{ flex: 1, justifyContent: 'center', padding: 16, backgroundColor: '#000B' }}>
        <View style={{ backgroundColor: c.bg, borderRadius: 16, padding: 16, maxHeight: '90%' }}>
          <Text style={[s.text, { fontWeight: '700', fontSize: 20, marginBottom: 4 }]}>Format & Mentions</Text>
          {selectedText ? (
            <Text style={[s.muted, { color: c.accent }]} numberOfLines={1}>
              Highlighted: "{selectedText}" — pick a style to wrap it
            </Text>
          ) : null}
          <Field
            label="Ready to insert at cursor (tap multiple items or edit)"
            value={snippet}
            onChangeText={setSnippet}
            placeholder="Pick mentions, emojis, timestamps, or a style..."
          />
          <View style={{ flexDirection: 'row', gap: 8, marginBottom: 10 }}>
            <View style={{ flex: 2 }}>
              <Button
                title={selectedText ? 'Replace selection' : 'Insert at cursor'}
                disabled={!snippet.trim()}
                onPress={() => {
                  onInsert(snippet);
                  setSnippet('');
                  onClose();
                }}
              />
            </View>
            {snippet ? (
              <View style={{ flex: 1 }}>
                <Button quiet title="Clear" onPress={() => setSnippet('')} />
              </View>
            ) : null}
            <View style={{ flex: 1 }}>
              <Button quiet title="Close" onPress={onClose} />
            </View>
          </View>

          <View style={{ flexDirection: 'row', gap: 6, marginBottom: 10 }}>
            {['Mentions', 'Emojis', 'Time', 'Style'].map((t) => (
              <View key={t} style={{ flex: 1 }}>
                <Button quiet={tab !== t} title={t} onPress={() => setTab(t)} />
              </View>
            ))}
          </View>

          <ScrollView keyboardShouldPersistTaps="handled">
            {tab === 'Mentions' && (
              <View>
                <Text style={s.muted}>Everyone / Here</Text>
                <View style={{ flexDirection: 'row', gap: 8, marginBottom: 8 }}>
                  <View style={{ flex: 1 }}><Button quiet title="@everyone" onPress={() => appendTag('@everyone')} /></View>
                  <View style={{ flex: 1 }}><Button quiet title="@here" onPress={() => appendTag('@here')} /></View>
                </View>

                <Text style={s.muted}>User mention by ID</Text>
                <View style={{ flexDirection: 'row', gap: 8, alignItems: 'center' }}>
                  <View style={{ flex: 2 }}>
                    <Field label="User ID" value={userId} onChangeText={setUserId} keyboardType="number-pad" placeholder="123456789012345678" />
                  </View>
                  <View style={{ flex: 1, marginTop: 14 }}>
                    <Button quiet title="Add" disabled={!userId.trim()} onPress={() => appendTag(`<@${userId.trim()}>`)} />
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

                {groupedRoles.length > 0 && (
                  <>
                    <Text style={s.muted}>Server Roles</Text>
                    {groupedRoles.map((group) => (
                      <View key={`roles-${group.guild}`} style={{ marginBottom: 6 }}>
                        <Text style={[s.muted, { color: c.accent, fontWeight: '700', marginVertical: 4 }]}>
                          {group.guild}
                        </Text>
                        {group.items.map((r) => (
                          <Button
                            key={r.id}
                            quiet
                            title={`@${r.name}`}
                            onPress={() => appendTag(`<@&${r.id}>`)}
                          />
                        ))}
                      </View>
                    ))}
                  </>
                )}

                {groupedChannels.length > 0 && (
                  <>
                    <Text style={s.muted}>Server Channels & Threads</Text>
                    {groupedChannels.map((group) => (
                      <View key={`chs-${group.guild}`} style={{ marginBottom: 6 }}>
                        <Text style={[s.muted, { color: c.accent, fontWeight: '700', marginVertical: 4 }]}>
                          {group.guild}
                        </Text>
                        {group.items.map((ch) => (
                          <Button
                            key={ch.id}
                            quiet
                            title={channelDisplay(ch).label}
                            onPress={() => appendTag(`<#${ch.id}>`)}
                          />
                        ))}
                      </View>
                    ))}
                  </>
                )}

                {(roles.length > 0 || channels.length > 0) &&
                  groupedRoles.length === 0 &&
                  groupedChannels.length === 0 && (
                    <Text style={s.muted}>No roles or channels match "{mentionQuery.trim()}".</Text>
                  )}

                {!roles.length && !channels.length && (
                  <Text style={s.muted}>Tap "Refresh" on your channel list to load server roles, channels, and emojis.</Text>
                )}
              </View>
            )}

            {tab === 'Emojis' && (
              <View>
                <Field label="Filter server emojis (tap multiple to queue)" value={emojiQuery} onChangeText={setEmojiQuery} placeholder="Search emoji or server..." />
                {filteredEmojis.length === 0 ? (
                  <Text style={s.muted}>No custom emojis found. Refresh your channel list with a bot token to load server emojis.</Text>
                ) : (
                  <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                    {filteredEmojis.map((e) => (
                      <Pressable
                        key={e.id}
                        onPress={() => appendTag(`<${e.animated ? 'a' : ''}:${e.name}:${e.id}>`)}
                        style={{
                          backgroundColor: c.card,
                          borderRadius: 10,
                          padding: 10,
                          flexDirection: 'row',
                          alignItems: 'center',
                          gap: 8,
                        }}
                      >
                        <Image
                          source={{ uri: `https://cdn.discordapp.com/emojis/${e.id}.${e.animated ? 'gif' : 'png'}` }}
                          style={{ width: 22, height: 22 }}
                        />
                        <Text style={s.text}>:{e.name}:</Text>
                      </Pressable>
                    ))}
                  </View>
                )}
              </View>
            )}

            {tab === 'Time' && (
              <View>
                <Field
                  label="Date & time (YYYY-MM-DD HH:MM)"
                  value={timeInput}
                  onChangeText={setTimeInput}
                  placeholder="2026-12-12 21:30"
                />
                <View style={{ flexDirection: 'row', gap: 6, marginBottom: 8 }}>
                  <View style={{ flex: 1 }}><Button quiet title="Now" onPress={() => setTimeInput(formatLocalInput(new Date()))} /></View>
                  <View style={{ flex: 1 }}><Button quiet title="+1h" onPress={() => shiftTime(60)} /></View>
                  <View style={{ flex: 1 }}><Button quiet title="+1d" onPress={() => shiftTime(1440)} /></View>
                </View>
                <Text style={s.muted}>Timestamp style</Text>
                {stylesList.map(([code, label]) => (
                  <Button
                    key={code}
                    quiet={timeStyle !== code}
                    title={label}
                    onPress={() => {
                      setTimeStyle(code);
                      setSnippet(`<t:${unix}:${code}>`);
                    }}
                  />
                ))}
                <Button title={`Use ${timeTag}`} onPress={() => setSnippet(timeTag)} />
              </View>
            )}

            {tab === 'Style' && (
              <View>
                {markdownStyles.map(([label, prefix, suffix, placeholder]) => {
                  const preview = `${prefix}${selectedText || placeholder}${suffix}`;
                  return (
                    <Button
                      key={label}
                      quiet
                      title={`${label}   ${preview.replace(/\n/g, ' ').slice(0, 34)}`}
                      onPress={() => setSnippet(preview)}
                    />
                  );
                })}
              </View>
            )}
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}

export function TemplatesModal({ visible, onClose, current, onLoad }) {
  const [templates, setTemplates] = useState([]);
  const [name, setName] = useState('');

  useEffect(() => {
    if (visible) {
      Cache.getItem('templates')
        .then((v) => setTemplates(v ? JSON.parse(v) : []))
        .catch(() => setTemplates([]));
    }
  }, [visible]);

  if (!visible) return null;

  async function persist(next) {
    setTemplates(next);
    await Cache.setItem('templates', JSON.stringify(next)).catch(() => {});
  }

  async function saveCurrent() {
    const clean = name.trim();
    if (!clean) return;
    const item = {
      id: `${Date.now()}-${Math.random()}`,
      name: clean,
      savedAt: new Date().toLocaleString(),
      type: current.type,
      f: current.f,
      mentions: current.mentions,
    };
    const existingIdx = templates.findIndex((t) => t.name.toLowerCase() === clean.toLowerCase());
    if (existingIdx >= 0) {
      Alert.alert('Replace existing template?', `Overwrite "${templates[existingIdx].name}"?`, [
        { text: 'Cancel' },
        {
          text: 'Replace',
          onPress: async () => {
            const next = [...templates];
            next[existingIdx] = item;
            await persist(next);
            setName('');
          },
        },
      ]);
      return;
    }
    await persist([item, ...templates]);
    setName('');
  }

  function remove(item) {
    Alert.alert('Delete template?', `Remove "${item.name}"?`, [
      { text: 'Cancel' },
      {
        text: 'Delete',
        onPress: () => persist(templates.filter((t) => t.id !== item.id)),
      },
    ]);
  }

  return (
    <Modal visible transparent animationType="fade" onRequestClose={onClose}>
      <View style={{ flex: 1, justifyContent: 'center', padding: 16, backgroundColor: '#000B' }}>
        <View style={{ backgroundColor: c.bg, borderRadius: 16, padding: 16, maxHeight: '90%' }}>
          <Text style={[s.text, { fontWeight: '700', fontSize: 20, marginBottom: 8 }]}>Saved Templates</Text>
          <Field
            label="Save current draft as template"
            value={name}
            onChangeText={setName}
            placeholder="e.g. Server Rules, Welcome Post"
            autoCapitalize="sentences"
          />
          <Button title="Save template" disabled={!name.trim()} onPress={saveCurrent} />

          <ScrollView style={{ marginTop: 12 }} keyboardShouldPersistTaps="handled">
            {templates.length === 0 ? (
              <Text style={s.muted}>No saved templates yet.</Text>
            ) : (
              templates.map((t) => (
                <View key={t.id} style={[s.card, { padding: 14, marginBottom: 10 }]}>
                  <Text style={[s.text, { fontWeight: '700' }]}>{t.name}</Text>
                  <Text style={s.muted}>{t.type === 'Components' ? 'Components V2' : t.type} • {t.savedAt}</Text>
                  <View style={{ flexDirection: 'row', gap: 8, marginTop: 6 }}>
                    <View style={{ flex: 2 }}>
                      <Button
                        title="Load"
                        onPress={() => {
                          onLoad(t);
                          onClose();
                        }}
                      />
                    </View>
                    <View style={{ flex: 1 }}>
                      <Button quiet title="Delete" onPress={() => remove(t)} />
                    </View>
                  </View>
                </View>
              ))
            )}
          </ScrollView>

          <Button quiet title="Close" onPress={onClose} />
        </View>
      </View>
    </Modal>
  );
}

export function JsonModal({ visible, onClose, exportData, onApply }) {
  const [tab, setTab] = useState('Export');
  const [raw, setRaw] = useState('');
  const [choices, setChoices] = useState([]);

  useEffect(() => {
    if (visible) {
      setRaw('');
      setChoices([]);
    }
  }, [visible]);

  const exportJson = useMemo(() => {
    if (!visible || tab !== 'Export' || !exportData) return '';
    return JSON.stringify(exportData, null, 2);
  }, [visible, tab, exportData]);

  if (!visible) return null;

  function handleImport() {
    try {
      const list = parseDiscohookJson(raw);
      if (list.length > 1) {
        setChoices(list);
        return;
      }
      const parsed = fromMessage(list[0]);
      onApply(parsed);
      onClose();
    } catch (e) {
      Alert.alert('Could not import JSON', e.message);
    }
  }

  return (
    <Modal visible transparent animationType="fade" onRequestClose={onClose}>
      <View style={{ flex: 1, justifyContent: 'center', padding: 16, backgroundColor: '#000B' }}>
        <View style={{ backgroundColor: c.bg, borderRadius: 16, padding: 16, maxHeight: '90%' }}>
          <Text style={[s.text, { fontWeight: '700', fontSize: 20, marginBottom: 8 }]}>JSON Import / Export</Text>
          <View style={{ flexDirection: 'row', gap: 8, marginBottom: 10 }}>
            {['Export', 'Import'].map((t) => (
              <View key={t} style={{ flex: 1 }}>
                <Button quiet={tab !== t} title={t} onPress={() => setTab(t)} />
              </View>
            ))}
          </View>

          <ScrollView keyboardShouldPersistTaps="handled">
            {tab === 'Export' ? (
              <View>
                <Button
                  title="📤 Share / Export JSON"
                  disabled={!exportJson}
                  onPress={() => shareText('Discord Desk Message JSON', exportJson)}
                />
                <Text style={s.muted}>Or tap inside the box below to select manually:</Text>
                <Field
                  label="Discord Message JSON"
                  multiline
                  editable={false}
                  selectTextOnFocus
                  value={exportJson}
                />
              </View>
            ) : (
              <View>
                <Field
                  label="Paste Discohook or Discord message JSON"
                  multiline
                  value={raw}
                  onChangeText={(v) => {
                    setRaw(v);
                    setChoices([]);
                  }}
                  placeholder='{"content":"Hello","embeds":[...]}'
                />
                <Button title="Import JSON into editor" disabled={!raw.trim()} onPress={handleImport} />
                {choices.length > 1 && (
                  <View style={{ marginTop: 10 }}>
                    <Text style={s.muted}>This backup has {choices.length} messages. Pick one to load:</Text>
                    {choices.map((msg, idx) => (
                      <Button
                        key={idx}
                        quiet
                        title={`Load Message ${idx + 1}${msg.content ? ` — ${msg.content.slice(0, 24)}` : ''}`}
                        onPress={() => {
                          try {
                            onApply(fromMessage(msg));
                            onClose();
                          } catch (e) {
                            Alert.alert('Could not load message', e.message);
                          }
                        }}
                      />
                    ))}
                  </View>
                )}
              </View>
            )}
          </ScrollView>

          <Button quiet title="Close" onPress={onClose} />
        </View>
      </View>
    </Modal>
  );
}

export function BackupModal({ visible, onClose, currentSettings, onImportSettings }) {
  const [tab, setTab] = useState('Export');
  const [includeSecrets, setIncludeSecrets] = useState(false);
  const [templates, setTemplates] = useState([]);
  const [raw, setRaw] = useState('');

  useEffect(() => {
    if (visible) {
      setRaw('');
      setIncludeSecrets(false);
      Cache.getItem('templates')
        .then((v) => setTemplates(v ? JSON.parse(v) : []))
        .catch(() => setTemplates([]));
    }
  }, [visible]);

  const backupJson = useMemo(() => {
    if (!visible || tab !== 'Export') return '';
    const safeSettings = { ...currentSettings };
    if (!includeSecrets) {
      delete safeSettings.token;
      delete safeSettings.geminiKey;
      delete safeSettings.webhook;
      delete safeSettings.webhooks;
    }
    return JSON.stringify(
      {
        app: 'Discord Desk',
        version: 1,
        exportedAt: new Date().toISOString(),
        settings: safeSettings,
        templates,
      },
      null,
      2
    );
  }, [visible, tab, includeSecrets, currentSettings, templates]);

  if (!visible) return null;

  async function handleRestore() {
    try {
      const parsed = JSON.parse(raw);
      if (!parsed || typeof parsed !== 'object' || (!parsed.settings && !parsed.templates)) {
        throw new Error('Paste a valid Discord Desk backup JSON.');
      }
      if (Array.isArray(parsed.templates)) {
        await Cache.setItem('templates', JSON.stringify(parsed.templates));
      }
      if (parsed.settings && typeof parsed.settings === 'object') {
        onImportSettings(parsed.settings);
      }
      Alert.alert(
        'Backup restored',
        `Loaded settings${Array.isArray(parsed.templates) ? ` and ${parsed.templates.length} template(s)` : ''}. Tap Save settings to keep changes.`
      );
      onClose();
    } catch (e) {
      Alert.alert('Could not restore backup', e.message);
    }
  }

  return (
    <Modal visible transparent animationType="fade" onRequestClose={onClose}>
      <View style={{ flex: 1, justifyContent: 'center', padding: 16, backgroundColor: '#000B' }}>
        <View style={{ backgroundColor: c.bg, borderRadius: 16, padding: 16, maxHeight: '90%' }}>
          <Text style={[s.text, { fontWeight: '700', fontSize: 20, marginBottom: 8 }]}>App Backup & Restore</Text>
          <View style={{ flexDirection: 'row', gap: 8, marginBottom: 10 }}>
            {['Export', 'Import'].map((t) => (
              <View key={t} style={{ flex: 1 }}>
                <Button quiet={tab !== t} title={t} onPress={() => setTab(t)} />
              </View>
            ))}
          </View>

          <ScrollView keyboardShouldPersistTaps="handled">
            {tab === 'Export' ? (
              <View>
                <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
                  <Text style={[s.text, { flex: 1, paddingRight: 8 }]}>
                    Include secrets (bot token, Gemini key & webhook URLs)
                  </Text>
                  <Switch value={includeSecrets} onValueChange={setIncludeSecrets} trackColor={{ true: c.accent }} />
                </View>
                <Text style={s.muted}>
                  {includeSecrets
                    ? `Full export: includes preferences, bot token, Gemini key, ${getWebhooks(currentSettings).length} webhook(s), and ${templates.length} template(s). Keep this backup private.`
                    : `Safe export: includes preferences and ${templates.length} template(s). Bot token, Gemini key, and webhook URLs are excluded.`}
                </Text>
                <Button
                  title="📤 Share / Export Backup"
                  disabled={!backupJson}
                  onPress={() => shareText('Discord Desk Backup', backupJson)}
                />
                <Field
                  label="Discord Desk Backup JSON"
                  multiline
                  editable={false}
                  selectTextOnFocus
                  value={backupJson}
                />
              </View>
            ) : (
              <View>
                <Field
                  label="Paste Discord Desk Backup JSON"
                  multiline
                  value={raw}
                  onChangeText={setRaw}
                  placeholder='{"app":"Discord Desk","settings":{...},"templates":[...]}'
                />
                <Button title="Restore backup" disabled={!raw.trim()} onPress={handleRestore} />
              </View>
            )}
          </ScrollView>

          <Button quiet title="Close" onPress={onClose} />
        </View>
      </View>
    </Modal>
  );
}
