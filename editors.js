import { useState, useEffect, useRef } from 'react';
import { View, Text, Switch, TextInput, Pressable } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { Field, Button, Section, SegmentedTabs, easeLayout, s, c, FONT, SIZE } from './ui';
import List from './list';
import ColorField from './color';

const uid = () => `${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;

const input = (obj, set) => (k, label, extra) => (
  <Field
    label={label}
    value={obj[k] || ''}
    onChangeText={(v) => set(k, v)}
    {...extra}
  />
);

const ToggleRow = ({ label, value, onValueChange }) => (
  <View
    style={{
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      backgroundColor: c.bg,
      borderWidth: 1,
      borderColor: c.border,
      borderRadius: 10,
      paddingHorizontal: 12,
      paddingVertical: 8,
      marginBottom: 8,
    }}
  >
    <Text style={[s.text, { flex: 1, paddingRight: 10 }]}>{label}</Text>
    <Switch
      value={!!value}
      onValueChange={onValueChange}
      trackColor={{ false: c.border, true: c.accent }}
    />
  </View>
);

const long = { multiline: true, autoCapitalize: 'sentences' };

const QUICK_EMOJIS = [
  '😀', '🎉', '🔥', '⭐', '❤️', '👍', '✅',
  '⚡', '🔗', '📢', '📌', '🎁', '🚀', '💡',
  '🎮', '🎵', '💬', '🛡️', '💎', '✨', '🔔',
  '📅', '📝', '🏆', '👀', '🙌', '🤝', 'ℹ️',
];

const isCustomEmoji = (v) => /^<a?:\w+:\d+>$/.test((v || '').trim());

function parseButtonRows(raw, max) {
  const lines = String(raw || '')
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean)
    .slice(0, max);
  if (!lines.length) {
    return [{ id: uid(), label: '', url: '', emoji: '' }];
  }
  return lines.map((line) => {
    const parts = line.split('|').map((p) => p.trim());
    return {
      id: uid(),
      label: parts[0] || '',
      url: parts[1] || '',
      emoji: parts[2] || '',
    };
  });
}

function serializeButtonRows(rows) {
  return rows
    .filter((r) => r.label.trim() || r.url.trim() || r.emoji.trim())
    .map((r) => {
      const l = r.label.replace(/\|/g, '').trim();
      const u = r.url.replace(/\|/g, '').trim();
      const e = r.emoji.replace(/\|/g, '').trim();
      if (e) return `${l} | ${u} | ${e}`;
      if (u) return `${l} | ${u}`;
      return l;
    })
    .join('\n');
}

function LinkButtonsEditor({ label, value, onChange, max = 5 }) {
  const [rows, setRows] = useState(() => parseButtonRows(value, max));
  const [activePanel, setActivePanel] = useState(null); // { id, tab: 'link' | 'emoji' } | null
  const lastEmittedRef = useRef(value || '');

  useEffect(() => {
    const incoming = value || '';
    if (incoming !== lastEmittedRef.current) {
      lastEmittedRef.current = incoming;
      setRows(parseButtonRows(incoming, max));
    }
  }, [value, max]);

  const commit = (nextRows) => {
    setRows(nextRows);
    const serialized = serializeButtonRows(nextRows);
    lastEmittedRef.current = serialized;
    onChange(serialized);
  };

  const updateRow = (id, patch) => {
    commit(rows.map((r) => (r.id === id ? { ...r, ...patch } : r)));
  };

  const addRow = () => {
    if (rows.length >= max) return;
    easeLayout();
    setRows([...rows, { id: uid(), label: '', url: '', emoji: '' }]);
  };

  const removeRow = (id) => {
    easeLayout();
    const filtered = rows.filter((r) => r.id !== id);
    if (activePanel?.id === id) setActivePanel(null);
    commit(filtered.length ? filtered : [{ id: uid(), label: '', url: '', emoji: '' }]);
  };

  const togglePanel = (id, tab) => {
    easeLayout();
    setActivePanel((prev) =>
      prev && prev.id === id && prev.tab === tab ? null : { id, tab }
    );
  };

  return (
    <View style={{ marginBottom: 4 }}>
      {label ? <Text style={s.muted}>{label}</Text> : null}

      {rows.map((row) => {
        const isLinkOpen = activePanel?.id === row.id && activePanel?.tab === 'link';
        const isEmojiOpen = activePanel?.id === row.id && activePanel?.tab === 'emoji';
        const hasUrl = !!row.url.trim();
        const urlInvalid = hasUrl && !/^https?:\/\//i.test(row.url.trim());
        const hasEmoji = !!row.emoji.trim();
        const showStandardEmoji = hasEmoji && !isCustomEmoji(row.emoji);

        return (
          <View key={row.id} style={{ marginBottom: 8 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
              <View
                style={{
                  flex: 1,
                  flexDirection: 'row',
                  alignItems: 'center',
                  backgroundColor: c.bg,
                  borderWidth: 1,
                  borderColor: isLinkOpen || isEmojiOpen ? c.accent : c.border,
                  borderRadius: 10,
                  paddingLeft: 12,
                  paddingRight: 6,
                  minHeight: 44,
                }}
              >
                <TextInput
                  value={row.label}
                  onChangeText={(v) => updateRow(row.id, { label: v.replace(/\|/g, '') })}
                  placeholder="Button name"
                  placeholderTextColor={c.muted}
                  maxLength={80}
                  style={{
                    flex: 1,
                    fontFamily: FONT.regular,
                    fontSize: SIZE.body,
                    color: c.text,
                    paddingVertical: 10,
                    paddingRight: 6,
                  }}
                />

                {/* Link icon button inside text box */}
                <Pressable
                  accessibilityLabel="Set button link"
                  onPress={() => togglePanel(row.id, 'link')}
                  style={{
                    width: 32,
                    height: 32,
                    borderRadius: 8,
                    alignItems: 'center',
                    justifyContent: 'center',
                    marginLeft: 2,
                    backgroundColor:
                      isLinkOpen || hasUrl ? '#19292D' : 'transparent',
                    borderWidth: 1,
                    borderColor: isLinkOpen
                      ? c.accent
                      : urlInvalid
                      ? c.danger
                      : hasUrl
                      ? c.accentDark
                      : 'transparent',
                  }}
                >
                  <Feather
                    name="link-2"
                    size={15}
                    color={urlInvalid ? c.danger : isLinkOpen || hasUrl ? c.accent : c.muted}
                  />
                </Pressable>

                {/* Emoji icon button inside text box */}
                <Pressable
                  accessibilityLabel="Set button emoji"
                  onPress={() => togglePanel(row.id, 'emoji')}
                  style={{
                    width: 32,
                    height: 32,
                    borderRadius: 8,
                    alignItems: 'center',
                    justifyContent: 'center',
                    marginLeft: 4,
                    backgroundColor:
                      isEmojiOpen || hasEmoji ? '#19292D' : 'transparent',
                    borderWidth: 1,
                    borderColor: isEmojiOpen
                      ? c.accent
                      : hasEmoji
                      ? c.accentDark
                      : 'transparent',
                  }}
                >
                  {showStandardEmoji ? (
                    <Text style={{ fontSize: 15 }}>{row.emoji.trim()}</Text>
                  ) : (
                    <Feather
                      name="smile"
                      size={15}
                      color={isEmojiOpen || hasEmoji ? c.accent : c.muted}
                    />
                  )}
                </Pressable>
              </View>

              {max > 1 && rows.length > 1 ? (
                <Pressable
                  accessibilityLabel="Remove button"
                  onPress={() => removeRow(row.id)}
                  style={{
                    width: 34,
                    height: 34,
                    borderRadius: 8,
                    alignItems: 'center',
                    justifyContent: 'center',
                    backgroundColor: c.bg,
                    borderWidth: 1,
                    borderColor: c.border,
                  }}
                >
                  <Feather name="x" size={15} color={c.danger} />
                </Pressable>
              ) : null}
            </View>

            {/* Inline Link Panel (inside button section) */}
            {isLinkOpen ? (
              <View
                style={{
                  marginTop: 6,
                  padding: 10,
                  borderRadius: 10,
                  backgroundColor: c.card,
                  borderWidth: 1,
                  borderColor: c.border,
                }}
              >
                <View
                  style={{
                    flexDirection: 'row',
                    alignItems: 'center',
                    backgroundColor: c.bg,
                    borderWidth: 1,
                    borderColor: urlInvalid ? c.danger : c.border,
                    borderRadius: 8,
                    paddingHorizontal: 10,
                    minHeight: 38,
                    gap: 8,
                  }}
                >
                  <Feather name="link" size={14} color={c.muted} />
                  <TextInput
                    value={row.url}
                    onChangeText={(v) => updateRow(row.id, { url: v.replace(/\|/g, '') })}
                    placeholder="https://..."
                    placeholderTextColor={c.muted}
                    autoCapitalize="none"
                    autoCorrect={false}
                    keyboardType="url"
                    style={{
                      flex: 1,
                      fontFamily: FONT.regular,
                      fontSize: SIZE.small,
                      color: c.text,
                      paddingVertical: 8,
                    }}
                  />
                  {hasUrl ? (
                    <Pressable
                      accessibilityLabel="Clear link"
                      onPress={() => updateRow(row.id, { url: '' })}
                      style={{ padding: 4 }}
                    >
                      <Feather name="x" size={14} color={c.muted} />
                    </Pressable>
                  ) : null}
                  <Pressable
                    accessibilityLabel="Close link input"
                    onPress={() => togglePanel(row.id, 'link')}
                    style={{ padding: 4 }}
                  >
                    <Feather name="check" size={15} color={c.accent} />
                  </Pressable>
                </View>
                {urlInvalid ? (
                  <Text style={[s.muted, { color: '#FF9E9E', marginTop: 4, marginBottom: 0 }]}>
                    Link must start with https:// or http://
                  </Text>
                ) : null}
              </View>
            ) : null}

            {/* Compact Inline Discord Emoji Window (inside button section) */}
            {isEmojiOpen ? (
              <View
                style={{
                  marginTop: 6,
                  padding: 10,
                  borderRadius: 10,
                  backgroundColor: c.card,
                  borderWidth: 1,
                  borderColor: c.border,
                }}
              >
                <View
                  style={{
                    flexDirection: 'row',
                    flexWrap: 'wrap',
                    justifyContent: 'space-between',
                    rowGap: 6,
                    marginBottom: 8,
                  }}
                >
                  {QUICK_EMOJIS.map((em) => {
                    const selected = row.emoji.trim() === em;
                    return (
                      <Pressable
                        key={em}
                        onPress={() => {
                          updateRow(row.id, { emoji: em });
                          togglePanel(row.id, 'emoji');
                        }}
                        style={{
                          width: '13.5%',
                          height: 34,
                          borderRadius: 8,
                          alignItems: 'center',
                          justifyContent: 'center',
                          backgroundColor: selected ? '#19292D' : c.bg,
                          borderWidth: 1,
                          borderColor: selected ? c.accent : c.border,
                        }}
                      >
                        <Text style={{ fontSize: 16 }}>{em}</Text>
                      </Pressable>
                    );
                  })}
                </View>

                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                  <View
                    style={{
                      flex: 1,
                      flexDirection: 'row',
                      alignItems: 'center',
                      backgroundColor: c.bg,
                      borderWidth: 1,
                      borderColor: c.border,
                      borderRadius: 8,
                      paddingHorizontal: 10,
                      height: 36,
                    }}
                  >
                    <TextInput
                      value={row.emoji}
                      onChangeText={(v) => updateRow(row.id, { emoji: v.replace(/\|/g, '') })}
                      placeholder="Emoji or <:name:id>"
                      placeholderTextColor={c.muted}
                      autoCapitalize="none"
                      autoCorrect={false}
                      style={{
                        flex: 1,
                        fontFamily: FONT.regular,
                        fontSize: SIZE.small,
                        color: c.text,
                        paddingVertical: 0,
                      }}
                    />
                  </View>

                  {hasEmoji ? (
                    <Pressable
                      onPress={() => updateRow(row.id, { emoji: '' })}
                      style={{
                        height: 36,
                        paddingHorizontal: 10,
                        borderRadius: 8,
                        backgroundColor: c.bg,
                        borderWidth: 1,
                        borderColor: c.border,
                        alignItems: 'center',
                        justifyContent: 'center',
                      }}
                    >
                      <Text style={[s.smallMedium, { color: c.muted }]}>Clear</Text>
                    </Pressable>
                  ) : null}

                  <Pressable
                    accessibilityLabel="Close emoji window"
                    onPress={() => togglePanel(row.id, 'emoji')}
                    style={{
                      width: 36,
                      height: 36,
                      borderRadius: 8,
                      backgroundColor: '#19292D',
                      borderWidth: 1,
                      borderColor: c.accent,
                      alignItems: 'center',
                      justifyContent: 'center',
                    }}
                  >
                    <Feather name="check" size={15} color={c.accent} />
                  </Pressable>
                </View>
              </View>
            ) : null}
          </View>
        );
      })}

      {max > 1 && rows.length < max ? (
        <Button
          compact
          quiet
          icon="plus"
          title="Add Button"
          onPress={addRow}
          style={{ marginTop: 2 }}
        />
      ) : null}
    </View>
  );
}

function AttachmentChips({ imageFiles, label, onPick }) {
  if (!imageFiles.length) return null;
  return (
    <View style={{ marginBottom: 8 }}>
      <Text style={s.muted}>{label}</Text>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
        {imageFiles.map((file) => (
          <Button
            compact
            key={file.id}
            quiet
            icon="paperclip"
            title={file.name}
            onPress={() => onPick(`attachment://${file.name}`)}
          />
        ))}
      </View>
    </View>
  );
}

export const Embeds = ({ embeds, onChange, files = [], autoSplit = true }) => {
  const imageFiles = files.filter((f) => f.isImage);
  return (
    <List
      items={embeds}
      onChange={onChange}
      name="Embed"
      max={autoSplit ? 25 : 10}
      adds={[['Embed', {}]]}
      render={(e, set) => {
        const f = input(e, set);
        const fieldList = e.fields || [];
        return (
          <View>
            <Section title="Author">
              {f('author', 'Name', { maxLength: 256 })}
              {f('authorUrl', 'Link')}
              {f('authorIcon', 'Icon URL')}
            </Section>
            <Section title="Body" start>
              {f('title', 'Title', { maxLength: 256 })}
              {f('body', 'Description', {
                ...long,
                ...(autoSplit ? {} : { maxLength: 4096 }),
              })}
              {f('url', 'Title link')}
              <ColorField value={e.color} onChange={(v) => set('color', v)} />
            </Section>
            <Section
              title="Fields"
              action={({ openSection }) =>
                fieldList.length < 25 ? (
                  <Button
                    compact
                    quiet
                    icon="plus"
                    title="Add"
                    onPress={() => {
                      openSection();
                      easeLayout();
                      set('fields', [...fieldList, { id: uid() }]);
                    }}
                    style={{ height: 32, paddingHorizontal: 10 }}
                  />
                ) : null
              }
            >
              <List
                items={fieldList}
                onChange={(v) => set('fields', v)}
                name="Field"
                max={25}
                adds={[['Field', {}]]}
                hideAdd
                render={(x, put) => (
                  <View>
                    {input(x, put)('name', 'Name', { maxLength: 256 })}
                    {input(x, put)('value', 'Value', { ...long, maxLength: 1024 })}
                    <ToggleRow
                      label="Inline"
                      value={x.inline}
                      onValueChange={(v) => put('inline', v)}
                    />
                  </View>
                )}
              />
            </Section>
            <Section title="Images" start={imageFiles.length > 0}>
              {f('images', 'Image URLs', { multiline: true })}
              <AttachmentChips
                imageFiles={imageFiles}
                label="Attached photos"
                onPick={(ref) =>
                  set('images', e.images ? `${e.images.trim()}\n${ref}` : ref)
                }
              />
              {f('thumb', 'Thumbnail URL')}
              <AttachmentChips
                imageFiles={imageFiles}
                label="Attached photos"
                onPick={(ref) => set('thumb', ref)}
              />
            </Section>
            <Section title="Footer">
              {f('footer', 'Footer text', { maxLength: 2048 })}
              {f('footerIcon', 'Footer icon URL')}
              {f('time', 'Timestamp', { placeholder: 'YYYY-MM-DD hh:mm, or now' })}
            </Section>
          </View>
        );
      }}
    />
  );
};

const inner = [
  [
    'Text',
    { kind: 'Text' },
    { icon: 'align-left', desc: 'Markdown text with optional thumbnail or link button' },
  ],
  [
    'Gallery',
    { kind: 'Gallery' },
    { icon: 'image', desc: 'Responsive grid of up to 10 images' },
  ],
  [
    'Link Buttons',
    { kind: 'Buttons' },
    { icon: 'link', desc: 'Row of up to 5 clickable URL buttons' },
  ],
  [
    'Separator',
    { kind: 'Separator', line: true },
    { icon: 'minus', desc: 'Horizontal divider line or extra spacing' },
  ],
];

const outer = [
  [
    'Container',
    { kind: 'Container' },
    { icon: 'box', desc: 'Colored accent box that groups inner blocks' },
  ],
  ...inner,
];

const sides = [
  { value: '', label: 'None' },
  { value: 'thumb', label: 'Thumbnail' },
  { value: 'button', label: 'Link button' },
];

export const Blocks = ({ blocks, onChange, nested, files = [], autoSplit = true }) => {
  const imageFiles = files.filter((f) => f.isImage);
  return (
    <List
      items={blocks}
      onChange={onChange}
      name="Block"
      max={autoSplit ? 80 : 40}
      adds={nested ? inner : outer}
      addMenuTitle={nested ? 'Add Inside Container' : 'Add Component Block'}
      addButtonLabel={nested ? 'Add Inner Block' : 'Add Block'}
      render={(x, put) => {
        const f = input(x, put);
        if (x.kind === 'Container') {
          return (
            <View>
              <ColorField value={x.color} onChange={(v) => put('color', v)} />
              <ToggleRow
                label="Spoiler"
                value={x.spoiler}
                onValueChange={(v) => put('spoiler', v)}
              />
              <View
                style={{
                  marginTop: 4,
                  paddingLeft: 10,
                  borderLeftWidth: 2,
                  borderLeftColor: x.color ? '#' + x.color : c.border,
                }}
              >
                <Text style={[s.muted, { marginBottom: 0 }]}>
                  Blocks inside container ({(x.blocks || []).length})
                </Text>
                <Blocks
                  blocks={x.blocks || []}
                  nested
                  files={files}
                  autoSplit={autoSplit}
                  onChange={(v) => put('blocks', v)}
                />
              </View>
            </View>
          );
        }
        if (x.kind === 'Gallery') {
          return (
            <View>
              {f('images', 'Image URLs', { multiline: true })}
              <AttachmentChips
                imageFiles={imageFiles}
                label="Attached photos"
                onPick={(ref) =>
                  put('images', x.images ? `${x.images.trim()}\n${ref}` : ref)
                }
              />
            </View>
          );
        }
        if (x.kind === 'Buttons') {
          return (
            <LinkButtonsEditor
              label="Buttons"
              value={x.buttons || ''}
              onChange={(v) => put('buttons', v)}
              max={5}
            />
          );
        }
        if (x.kind === 'Separator') {
          return (
            <View>
              <ToggleRow
                label="Show divider line"
                value={x.line}
                onValueChange={(v) => put('line', v)}
              />
              <ToggleRow
                label="Large spacing"
                value={x.large}
                onValueChange={(v) => put('large', v)}
              />
            </View>
          );
        }
        return (
          <View>
            {f('text', 'Content', {
              ...long,
              ...(autoSplit ? {} : { maxLength: 4000 }),
            })}
            <Text style={s.muted}>Side Accessory</Text>
            <SegmentedTabs
              options={sides}
              value={x.side || ''}
              onChange={(v) => put('side', v)}
              height={32}
              bg={c.bg}
              radius={10}
              innerRadius={7}
              fontSize={SIZE.small}
              style={{ marginBottom: 10 }}
            />
            {x.side === 'thumb' && (
              <>
                {f('thumb', 'Thumbnail URL')}
                <AttachmentChips
                  imageFiles={imageFiles}
                  label="Attached photos"
                  onPick={(ref) => put('thumb', ref)}
                />
              </>
            )}
            {x.side === 'button' && (
              <LinkButtonsEditor
                label="Button"
                value={x.buttons || ''}
                onChange={(v) => put('buttons', v)}
                max={1}
              />
            )}
          </View>
        );
      }}
    />
  );
};
