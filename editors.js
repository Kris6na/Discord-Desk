import { useState, useEffect, useRef } from 'react';
import { View, Text, Switch, TextInput, Pressable, ScrollView, Dimensions } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { Field, Button, Section, SegmentedTabs, CenterModal, easeLayout, showToast, s, c, FONT, SIZE, BTN_HEIGHT } from './ui';
import { SuggestTextInput } from './suggestions';
import List from './list';
import ColorField from './color';

const uid = () => `${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;

const input = (obj, set) => (k, label, { suggestTime, ...extra } = {}) =>
  suggestTime ? (
    <View>
      {label ? <Text style={s.muted}>{label}</Text> : null}
      <SuggestTextInput
        allowTime
        value={obj[k] || ''}
        onChangeText={(v) => set(k, v)}
        placeholderTextColor={c.muted}
        style={[s.input, extra.style]}
        {...extra}
      />
    </View>
  ) : (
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
      backgroundColor: c.cardAlt,
      borderRadius: 12,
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
const isCustomOrShortcodeEmoji = (v) =>
  /^<a?:\w+:\d+>$/.test((v || '').trim()) || /^:\w+:$/.test((v || '').trim());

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
  const [focusedEmojiId, setFocusedEmojiId] = useState(null);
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
    commit(filtered.length ? filtered : [{ id: uid(), label: '', url: '', emoji: '' }]);
  };

  return (
    <View style={{ marginBottom: 4 }}>
      {label ? <Text style={s.muted}>{label}</Text> : null}

      {rows.map((row, idx) => {
        const hasUrl = !!row.url.trim();
        const urlInvalid = hasUrl && !/^https?:\/\//i.test(row.url.trim());

        return (
          <View
            key={row.id}
            style={{
              marginBottom: 10,
              paddingTop: idx === 0 ? 0 : 10,
              borderTopWidth: idx === 0 ? 0 : 1,
              borderColor: c.border,
            }}
          >
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
              <TextInput
                value={row.label}
                onChangeText={(v) => updateRow(row.id, { label: v.replace(/\|/g, '') })}
                placeholder="Button Label"
                placeholderTextColor={c.muted}
                maxLength={80}
                style={{
                  flex: 1,
                  backgroundColor: c.cardAlt,
                  borderRadius: 12,
                  paddingHorizontal: 12,
                  paddingVertical: 10,
                  minHeight: 44,
                  fontFamily: FONT.regular,
                  fontSize: SIZE.body,
                  color: c.text,
                }}
              />

              <View
                style={{
                  width: 68,
                  minHeight: 44,
                  backgroundColor: c.cardAlt,
                  borderRadius: 12,
                  justifyContent: 'center',
                }}
              >
                {!row.emoji && focusedEmojiId !== row.id ? (
                  <Text
                    pointerEvents="none"
                    style={{
                      position: 'absolute',
                      left: 0,
                      right: 0,
                      textAlign: 'center',
                      fontFamily: FONT.regular,
                      fontSize: SIZE.small,
                      color: c.muted,
                    }}
                  >
                    Emoji
                  </Text>
                ) : null}
                <TextInput
                  value={row.emoji}
                  onChangeText={(v) => updateRow(row.id, { emoji: v.replace(/\|/g, '') })}
                  onFocus={() => setFocusedEmojiId(row.id)}
                  onBlur={() =>
                    setFocusedEmojiId((cur) => (cur === row.id ? null : cur))
                  }
                  placeholder=""
                  autoCapitalize="none"
                  autoCorrect={false}
                  accessibilityLabel="Button emoji"
                  style={{
                    width: '100%',
                    minHeight: 44,
                    paddingHorizontal: 8,
                    paddingVertical: 10,
                    textAlign: 'center',
                    fontFamily: FONT.regular,
                    fontSize: SIZE.body,
                    color: c.text,
                  }}
                />
              </View>

              {max > 1 && rows.length > 1 ? (
                <Pressable
                  accessibilityLabel="Remove button"
                  onPress={() => removeRow(row.id)}
                  style={{
                    width: 36,
                    height: 44,
                    borderRadius: 12,
                    alignItems: 'center',
                    justifyContent: 'center',
                    backgroundColor: c.cardAlt,
                  }}
                >
                  <Feather name="x" size={16} color={c.danger} />
                </Pressable>
              ) : null}
            </View>

            <TextInput
              value={row.url}
              onChangeText={(v) => updateRow(row.id, { url: v.replace(/\|/g, '') })}
              placeholder="Button URL (optional)"
              placeholderTextColor={c.muted}
              autoCapitalize="none"
              autoCorrect={false}
              keyboardType="url"
              style={{
                marginTop: 8,
                backgroundColor: c.cardAlt,
                borderWidth: urlInvalid ? 1 : 0,
                borderColor: c.danger,
                borderRadius: 12,
                paddingHorizontal: 12,
                paddingVertical: 10,
                minHeight: 44,
                fontFamily: FONT.regular,
                fontSize: SIZE.body,
                color: c.text,
              }}
            />
            {urlInvalid ? (
              <Text style={[s.muted, { color: '#FF9E9E', marginTop: 4, marginBottom: 0 }]}>
                Link must start with https:// or http://
              </Text>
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

function parseGalleryRows(raw, max = 10) {
  const lines = String(raw || '')
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean)
    .slice(0, max);
  if (!lines.length) {
    return [{ id: uid(), url: '' }];
  }
  return lines.map((url) => ({ id: uid(), url }));
}

function serializeGalleryRows(rows) {
  return rows
    .map((r) => r.url.trim())
    .filter(Boolean)
    .join('\n');
}

function GalleryEditor({ value, onChange, imageFiles = [], showSelect = true, max = 10 }) {
  const [rows, setRows] = useState(() => parseGalleryRows(value, max));
  const [pickerRowId, setPickerRowId] = useState(null);
  const lastEmittedRef = useRef(value || '');
  const hasAttachments = imageFiles.length > 0;

  useEffect(() => {
    const incoming = value || '';
    if (incoming !== lastEmittedRef.current) {
      lastEmittedRef.current = incoming;
      setRows(parseGalleryRows(incoming, max));
    }
  }, [value, max]);

  const commit = (nextRows) => {
    setRows(nextRows);
    const serialized = serializeGalleryRows(nextRows);
    lastEmittedRef.current = serialized;
    onChange(serialized);
  };

  const updateRow = (id, url) => {
    commit(rows.map((r) => (r.id === id ? { ...r, url } : r)));
  };

  const addRow = () => {
    if (rows.length >= max) return;
    easeLayout();
    setRows([...rows, { id: uid(), url: '' }]);
  };

  const removeRow = (id) => {
    easeLayout();
    const filtered = rows.filter((r) => r.id !== id);
    commit(filtered.length ? filtered : [{ id: uid(), url: '' }]);
  };

  const handleSelectPress = (rowId) => {
    if (!hasAttachments) {
      showToast('Add an attachment first', '', 'info');
      return;
    }
    setPickerRowId(rowId);
  };

  return (
    <View style={{ marginBottom: 4 }}>
      <Text style={s.muted}>Images</Text>

      {rows.map((row, idx) => (
        <View
          key={row.id}
          style={{
            marginBottom: 10,
            paddingTop: idx === 0 ? 0 : 10,
            borderTopWidth: idx === 0 ? 0 : 1,
            borderColor: c.border,
          }}
        >
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            <TextInput
              value={row.url}
              onChangeText={(v) => updateRow(row.id, v)}
              placeholder={`Image ${idx + 1} URL or attachment://`}
              placeholderTextColor={c.muted}
              autoCapitalize="none"
              autoCorrect={false}
              keyboardType="url"
              style={{
                flex: 1,
                backgroundColor: c.cardAlt,
                borderRadius: 12,
                paddingHorizontal: 12,
                paddingVertical: 10,
                minHeight: 44,
                fontFamily: FONT.regular,
                fontSize: SIZE.body,
                color: c.text,
              }}
            />

            {showSelect ? (
              <Pressable
                onPress={() => handleSelectPress(row.id)}
                style={({ pressed }) => ({
                  height: 44,
                  paddingHorizontal: 12,
                  borderRadius: 12,
                  backgroundColor: pressed ? '#252E38' : c.cardAlt,
                  borderWidth: 1,
                  borderColor: hasAttachments ? c.accent : c.border,
                  alignItems: 'center',
                  justifyContent: 'center',
                })}
              >
                <Text
                  style={[
                    s.smallMedium,
                    { color: hasAttachments ? c.accent : c.muted },
                  ]}
                >
                  Select
                </Text>
              </Pressable>
            ) : null}

            {rows.length > 1 ? (
              <Pressable
                accessibilityLabel="Remove image"
                onPress={() => removeRow(row.id)}
                style={{
                  width: 36,
                  height: 44,
                  borderRadius: 12,
                  alignItems: 'center',
                  justifyContent: 'center',
                  backgroundColor: c.cardAlt,
                }}
              >
                <Feather name="x" size={16} color={c.danger} />
              </Pressable>
            ) : null}
          </View>
        </View>
      ))}

      {rows.length < max ? (
        <Button
          compact
          quiet
          icon="plus"
          title="Add Image"
          onPress={addRow}
          style={{ marginTop: 2 }}
        />
      ) : null}

      <CenterModal visible={!!pickerRowId} onClose={() => setPickerRowId(null)} padding={16}>
        <View
          style={{
            backgroundColor: c.card,
            borderRadius: 18,
            borderWidth: 1,
            borderColor: c.border,
            padding: 16,
            minHeight: 180,
            maxHeight: Math.round(Dimensions.get('window').height * 0.78),
          }}
        >
          <View
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              justifyContent: 'space-between',
              marginBottom: 12,
            }}
          >
            <Text style={s.title}>Select Attachment</Text>
            <Pressable onPress={() => setPickerRowId(null)} style={{ padding: 6 }}>
              <Feather name="x" size={20} color={c.muted} />
            </Pressable>
          </View>

          <ScrollView keyboardShouldPersistTaps="handled">
            {imageFiles.map((file) => (
              <Pressable
                key={file.id}
                onPress={() => {
                  if (pickerRowId) updateRow(pickerRowId, `attachment://${file.name}`);
                  setPickerRowId(null);
                }}
                style={({ pressed }) => ({
                  minHeight: BTN_HEIGHT,
                  paddingHorizontal: 14,
                  paddingVertical: 10,
                  marginBottom: 8,
                  borderRadius: 12,
                  borderWidth: 1,
                  borderColor: c.border,
                  backgroundColor: pressed ? '#252E38' : c.cardAlt,
                  flexDirection: 'row',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                })}
              >
                <Text numberOfLines={1} style={[s.medium, { flex: 1 }]}>
                  {file.name}
                </Text>
              </Pressable>
            ))}
          </ScrollView>
        </View>
      </CenterModal>
    </View>
  );
}

function ImageUrlField({ label, value, onChangeText, imageFiles = [], onPickAttachment, multiline = false, showSelect = true }) {
  const [pickerOpen, setPickerOpen] = useState(false);
  const hasAttachments = imageFiles.length > 0;

  const handleSelectPress = () => {
    if (!hasAttachments) {
      showToast('Add an attachment first', '', 'info');
      return;
    }
    setPickerOpen(true);
  };

  return (
    <View>
      <View
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'space-between',
          marginBottom: 6,
          gap: 8,
        }}
      >
        <Text style={[s.muted, { marginBottom: 0 }]}>{label}</Text>
        {showSelect ? (
          <Pressable
            onPress={handleSelectPress}
            style={({ pressed }) => ({
              paddingHorizontal: 10,
              paddingVertical: 4,
              borderRadius: 8,
              backgroundColor: pressed ? '#252E38' : c.cardAlt,
              borderWidth: 1,
              borderColor: hasAttachments ? c.accent : c.border,
            })}
          >
            <Text
              style={[
                s.smallMedium,
                { color: hasAttachments ? c.accent : c.muted },
              ]}
            >
              Select
            </Text>
          </Pressable>
        ) : null}
      </View>

      <Field
        value={value || ''}
        onChangeText={onChangeText}
        multiline={multiline}
      />

      <CenterModal visible={pickerOpen} onClose={() => setPickerOpen(false)} padding={16}>
        <View
          style={{
            backgroundColor: c.card,
            borderRadius: 18,
            borderWidth: 1,
            borderColor: c.border,
            padding: 16,
            minHeight: 180,
            maxHeight: Math.round(Dimensions.get('window').height * 0.78),
          }}
        >
          <View
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              justifyContent: 'space-between',
              marginBottom: 12,
            }}
          >
            <Text style={s.title}>Select Attachment</Text>
            <Pressable onPress={() => setPickerOpen(false)} style={{ padding: 6 }}>
              <Feather name="x" size={20} color={c.muted} />
            </Pressable>
          </View>

          <ScrollView keyboardShouldPersistTaps="handled">
            {imageFiles.map((file) => (
              <Pressable
                key={file.id}
                onPress={() => {
                  onPickAttachment(`attachment://${file.name}`);
                  setPickerOpen(false);
                }}
                style={({ pressed }) => ({
                  minHeight: BTN_HEIGHT,
                  paddingHorizontal: 14,
                  paddingVertical: 10,
                  marginBottom: 8,
                  borderRadius: 12,
                  borderWidth: 1,
                  borderColor: c.border,
                  backgroundColor: pressed ? '#252E38' : c.cardAlt,
                  flexDirection: 'row',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                })}
              >
                <Text numberOfLines={1} style={[s.medium, { flex: 1 }]}>
                  {file.name}
                </Text>
              </Pressable>
            ))}
          </ScrollView>
        </View>
      </CenterModal>
    </View>
  );
}

export const Embeds = ({ embeds, onChange, files = [], autoSplit = true, showImagePicker = true }) => {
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
              {f('author', 'Name', { maxLength: 256, suggest: true })}
              {f('authorUrl', 'Link')}
              <ImageUrlField
                label="Icon URL"
                value={e.authorIcon || ''}
                onChangeText={(v) => set('authorIcon', v)}
                imageFiles={imageFiles}
                showSelect={showImagePicker}
                onPickAttachment={(ref) => set('authorIcon', ref)}
              />
            </Section>
            <Section title="Body" start>
              {f('title', 'Title', { maxLength: 256, suggest: true })}
              {f('body', 'Description', {
                ...long,
                suggestTime: true,
                ...(autoSplit ? {} : { maxLength: 4096 }),
              })}
              {f('url', 'Title Link')}
              <ColorField value={e.color} onChange={(v) => set('color', v)} />
            </Section>
            <Section title="Fields">
              <List
                items={fieldList}
                onChange={(v) => set('fields', v)}
                name="Field"
                max={25}
                adds={[['Field', {}]]}
                addButtonLabel="Add new field"
                addButtonIcon={null}
                render={(x, put) => (
                  <View>
                    {input(x, put)('name', 'Name', { maxLength: 256, suggest: true })}
                    {input(x, put)('value', 'Value', {
                      ...long,
                      suggestTime: true,
                      maxLength: 1024,
                    })}
                    <ToggleRow
                      label="Inline"
                      value={x.inline}
                      onValueChange={(v) => put('inline', v)}
                    />
                  </View>
                )}
              />
            </Section>
            <Section title="Images">
              <ImageUrlField
                label="Image URLs"
                value={e.images || ''}
                onChangeText={(v) => set('images', v)}
                multiline
                imageFiles={imageFiles}
                showSelect={showImagePicker}
                onPickAttachment={(ref) =>
                  set('images', e.images ? `${e.images.trim()}\n${ref}` : ref)
                }
              />
              <ImageUrlField
                label="Thumbnail URL"
                value={e.thumb || ''}
                onChangeText={(v) => set('thumb', v)}
                imageFiles={imageFiles}
                showSelect={showImagePicker}
                onPickAttachment={(ref) => set('thumb', ref)}
              />
            </Section>
            <Section title="Footer">
              {f('footer', 'Footer text', { maxLength: 2048, suggest: true })}
              <ImageUrlField
                label="Footer Icon URL"
                value={e.footerIcon || ''}
                onChangeText={(v) => set('footerIcon', v)}
                imageFiles={imageFiles}
                showSelect={showImagePicker}
                onPickAttachment={(ref) => set('footerIcon', ref)}
              />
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
  { value: 'button', label: 'Link Button' },
];

export const Blocks = ({ blocks, onChange, nested, files = [], autoSplit = true, showImagePicker = true }) => {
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
                  showImagePicker={showImagePicker}
                  onChange={(v) => put('blocks', v)}
                />
              </View>
            </View>
          );
        }
        if (x.kind === 'Gallery') {
          return (
            <GalleryEditor
              value={x.images || ''}
              onChange={(v) => put('images', v)}
              imageFiles={imageFiles}
              showSelect={showImagePicker}
              max={10}
            />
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
              suggestTime: true,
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
              <ImageUrlField
                label="Thumbnail URL"
                value={x.thumb || ''}
                onChangeText={(v) => put('thumb', v)}
                imageFiles={imageFiles}
                showSelect={showImagePicker}
                onPickAttachment={(ref) => put('thumb', ref)}
              />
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
