import { useState, useEffect, useRef } from 'react';
import { View, Text, TextInput, Pressable, ScrollView, Dimensions, Image } from 'react-native';
import { Feather, MaterialCommunityIcons } from '@expo/vector-icons';
import {
  Field,
  Button,
  Section,
  SegmentedTabs,
  CenterModal,
  useTheme,
  RADIUS,
  easeLayout,
  showToast,
  FONT,
  SIZE,
  ModalHeader,
  CharCountdown,
  getCharCountdown,
  BTN_HEIGHT,
  BTN_MEDIUM,
  BTN_SMALL,
} from './ui';
import { SuggestTextInput } from './suggestions';
import List from './list';
import { ColorPickerModal, validHex } from './color';

const uid = () => `${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;

function SuggestField({ label, value, onChangeText, style, charLimit, ...extra }) {
  const { colors, styles } = useTheme();
  const effectiveLimit = charLimit ?? extra.maxLength;
  const currentLen = (value || '').length;
  const countdown = getCharCountdown(currentLen, effectiveLimit);
  return (
    <View>
      {label || countdown ? (
        <View
          style={{
            flexDirection: 'row',
            alignItems: 'center',
            justifyContent: 'space-between',
            marginBottom: 4,
          }}
        >
          {label ? <Text style={[styles.muted, { marginBottom: 0 }]}>{label}</Text> : <View />}
          {countdown ? <CharCountdown length={currentLen} limit={effectiveLimit} /> : null}
        </View>
      ) : null}
      <SuggestTextInput
        allowTime
        value={value}
        onChangeText={onChangeText}
        placeholderTextColor={colors.muted}
        style={[styles.input, { minHeight: BTN_HEIGHT, paddingVertical: 10 }, style]}
        {...extra}
      />
    </View>
  );
}

const input = (obj, set) => (k, label, { suggestTime, ...extra } = {}) =>
  suggestTime ? (
    <SuggestField
      label={label}
      value={obj[k] || ''}
      onChangeText={(v) => set(k, v)}
      {...extra}
    />
  ) : (
    <Field
      label={label}
      value={obj[k] || ''}
      onChangeText={(v) => set(k, v)}
      {...extra}
    />
  );

function HeaderInlineButton({ inline, onPress }) {
  const { colors } = useTheme();
  const active = !!inline;
  return (
    <Pressable
      accessibilityLabel={active ? 'Disable inline field' : 'Make field inline'}
      onPress={onPress}
      style={{
        padding: 6,
        borderRadius: 8,
        backgroundColor: active ? colors.accentSoft : 'transparent',
        alignItems: 'center',
        justifyContent: 'center',
      }}
    >
      <Feather
        name="columns"
        size={15}
        color={active ? colors.accent : colors.muted}
      />
    </Pressable>
  );
}

function HeaderSeparatorButtons({ line, large, onToggleLine, onToggleLarge }) {
  const { colors } = useTheme();
  return (
    <>
      <Pressable
        accessibilityLabel={line ? 'Hide divider line' : 'Show divider line'}
        onPress={onToggleLine}
        style={{
          padding: 6,
          borderRadius: 8,
          backgroundColor: line ? colors.accentSoft : 'transparent',
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        <Feather
          name="minus"
          size={15}
          color={line ? colors.accent : colors.muted}
        />
      </Pressable>
      <Pressable
        accessibilityLabel={large ? 'Use normal spacing' : 'Use large spacing'}
        onPress={onToggleLarge}
        style={{
          padding: 6,
          borderRadius: 8,
          backgroundColor: large ? colors.accentSoft : 'transparent',
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        <MaterialCommunityIcons
          name={large ? 'arrow-expand-vertical' : 'arrow-collapse-vertical'}
          size={16}
          color={large ? colors.accent : colors.muted}
        />
      </Pressable>
    </>
  );
}

function HeaderColorButton({ color, onPress }) {
  const { colors } = useTheme();
  const hasColor = validHex(color);
  return (
    <Pressable
      accessibilityLabel="Choose accent color"
      onPress={onPress}
      style={{
        padding: 6,
        borderRadius: 8,
        position: 'relative',
        alignItems: 'center',
        justifyContent: 'center',
      }}
    >
      <MaterialCommunityIcons
        name="palette-outline"
        size={17}
        color={hasColor ? colors.accent : colors.text}
      />
      {hasColor ? (
        <View
          style={{
            position: 'absolute',
            top: 4,
            right: 4,
            width: 7,
            height: 7,
            borderRadius: 3.5,
            backgroundColor: '#' + color,
            borderWidth: 1,
            borderColor: colors.card,
          }}
        />
      ) : null}
    </Pressable>
  );
}

function HeaderSpoilerButton({ spoiler, onPress }) {
  const { colors } = useTheme();
  const active = !!spoiler;
  return (
    <Pressable
      accessibilityLabel={active ? 'Disable spoiler' : 'Mark as spoiler'}
      onPress={onPress}
      style={{
        padding: 6,
        borderRadius: 8,
        alignItems: 'center',
        justifyContent: 'center',
      }}
    >
      <Feather
        name={active ? 'eye-off' : 'eye'}
        size={15}
        color={active ? colors.accent : colors.text}
      />
    </Pressable>
  );
}

const long = {
  multiline: true,
  autoCapitalize: 'sentences',
  style: { minHeight: BTN_HEIGHT, paddingVertical: 10 },
};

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

function parseEmojiDisplay(raw) {
  const clean = String(raw || '').trim();
  if (!clean) return { type: 'empty' };
  const custom = clean.match(/^<(a?):(\w+):(\d+)>$/);
  if (custom) {
    return {
      type: 'custom',
      animated: !!custom[1],
      name: custom[2],
      id: custom[3],
      uri: `https://cdn.discordapp.com/emojis/${custom[3]}.${custom[1] ? 'gif' : 'png'}`,
    };
  }
  return { type: 'text', value: clean };
}

function EmojiPickerModal({ visible, value, emojis = [], onSelect, onClose }) {
  const { colors, styles } = useTheme();
  const [draft, setDraft] = useState('');
  const [search, setSearch] = useState('');

  useEffect(() => {
    if (!visible) return;
    setDraft(String(value || '').trim());
    setSearch('');
  }, [visible, value]);

  const q = search.trim().toLowerCase();
  const filteredEmojis = q
    ? (emojis || []).filter((e) => (e.name || '').toLowerCase().includes(q))
    : emojis || [];

  const done = (val) => {
    onSelect(val);
    onClose();
  };

  return (
    <CenterModal visible={visible} onClose={onClose} padding={16}>
      <View
        style={{
          backgroundColor: colors.card,
          borderRadius: RADIUS.card,
          borderWidth: 1,
          borderColor: colors.border,
          padding: 16,
          maxHeight: Math.round(Dimensions.get('window').height * 0.82),
        }}
      >
        <ModalHeader title="Button Emoji" onClose={onClose} />

        {/* Standard Emoji Input + Clear */}
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 12 }}>
          <TextInput
            value={draft}
            onChangeText={(v) => setDraft(v.replace(/\|/g, ''))}
            placeholder="Type Unicode emoji or :name:"
            placeholderTextColor={colors.muted}
            autoCapitalize="none"
            autoCorrect={false}
            style={{
              flex: 1,
              height: BTN_HEIGHT,
              backgroundColor: colors.cardAlt,
              borderWidth: 1,
              borderColor: colors.inputBorder,
              borderRadius: RADIUS.field,
              paddingHorizontal: 12,
              paddingVertical: 0,
              fontFamily: FONT.regular,
              fontSize: SIZE.body,
              color: colors.text,
            }}
          />
          {draft ? (
            <Pressable
              accessibilityLabel="Clear emoji"
              onPress={() => done('')}
              style={{
                height: BTN_SMALL,
                paddingHorizontal: 12,
                borderRadius: RADIUS.pill,
                backgroundColor: colors.cardAlt,
                borderWidth: 1,
                borderColor: colors.border,
                flexDirection: 'row',
                alignItems: 'center',
                gap: 4,
              }}
            >
              <Feather name="x-circle" size={14} color={colors.muted} />
              <Text style={[styles.smallMedium, { color: colors.text }]}>Clear</Text>
            </Pressable>
          ) : null}
        </View>

        {/* Synced Server Emojis */}
        {(emojis || []).length > 0 ? (
          <View style={{ marginBottom: 12 }}>
            <Text style={[styles.muted, { marginBottom: 6 }]}>Server Emojis</Text>
            {(emojis || []).length > 8 ? (
              <TextInput
                value={search}
                onChangeText={setSearch}
                placeholder="Filter server emojis..."
                placeholderTextColor={colors.muted}
                autoCapitalize="none"
                autoCorrect={false}
                style={{
                  height: BTN_HEIGHT,
                  backgroundColor: colors.cardAlt,
                  borderWidth: 1,
                  borderColor: colors.inputBorder,
                  borderRadius: RADIUS.field,
                  paddingHorizontal: 12,
                  paddingVertical: 0,
                  marginBottom: 8,
                  fontFamily: FONT.regular,
                  fontSize: SIZE.body,
                  color: colors.text,
                }}
              />
            ) : null}

            <ScrollView
              keyboardShouldPersistTaps="handled"
              style={{
                maxHeight: 210,
                backgroundColor: colors.bg,
                borderRadius: RADIUS.field,
                borderWidth: 1,
                borderColor: colors.border,
              }}
              contentContainerStyle={{
                flexDirection: 'row',
                flexWrap: 'wrap',
                padding: 8,
                gap: 8,
              }}
            >
              {filteredEmojis.length === 0 ? (
                <Text style={[styles.muted, { padding: 8, marginBottom: 0 }]}>
                  No matching server emojis.
                </Text>
              ) : (
                filteredEmojis.map((em) => {
                  const tag = `<${em.animated ? 'a' : ''}:${em.name}:${em.id}>`;
                  const isSelected = draft === tag;
                  const uri = `https://cdn.discordapp.com/emojis/${em.id}.${
                    em.animated ? 'gif' : 'png'
                  }`;
                  return (
                    <Pressable
                      key={em.id}
                      accessibilityLabel={`:${em.name}:`}
                      onPress={() => done(tag)}
                      style={({ pressed }) => ({
                        width: 44,
                        height: 44,
                        borderRadius: RADIUS.chip,
                        backgroundColor: isSelected
                          ? colors.accentSoft
                          : pressed
                          ? colors.hoverFill
                          : colors.card,
                        borderWidth: 1,
                        borderColor: isSelected ? colors.accentBorder : colors.border,
                        alignItems: 'center',
                        justifyContent: 'center',
                      })}
                    >
                      <Image source={{ uri }} style={{ width: 24, height: 24 }} />
                    </Pressable>
                  );
                })
              )}
            </ScrollView>
          </View>
        ) : (
          <Text style={[styles.muted, { marginBottom: 12 }]}>
            Sync a server in Credentials to browse custom server emojis here, or type any standard emoji above.
          </Text>
        )}

        <View style={{ flexDirection: 'row', gap: 10 }}>
          <View style={{ flex: 1 }}>
            <Button quiet title="Cancel" onPress={onClose} />
          </View>
          <View style={{ flex: 1 }}>
            <Button title="Apply" onPress={() => done(draft.trim())} />
          </View>
        </View>
      </View>
    </CenterModal>
  );
}

function LinkButtonsEditor({ label, value, onChange, emojis = [], max = 5 }) {
  const { colors, styles } = useTheme();
  const [rows, setRows] = useState(() => parseButtonRows(value, max));
  const [emojiRowId, setEmojiRowId] = useState(null);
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
      {label ? <Text style={styles.muted}>{label}</Text> : null}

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
              borderColor: colors.border,
            }}
          >
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
              <View style={{ flex: 1, position: 'relative', justifyContent: 'center' }}>
                <TextInput
                  value={row.label}
                  onChangeText={(v) => updateRow(row.id, { label: v.replace(/\|/g, '') })}
                  placeholder="Button Label"
                  placeholderTextColor={colors.muted}
                  maxLength={80}
                  style={{
                    width: '100%',
                    backgroundColor: colors.cardAlt,
                    borderWidth: 1,
                    borderColor: colors.inputBorder,
                    borderRadius: RADIUS.field,
                    paddingHorizontal: 12,
                    paddingRight: getCharCountdown((row.label || '').length, 80) ? 40 : 12,
                    paddingVertical: 0,
                    height: BTN_HEIGHT,
                    fontFamily: FONT.regular,
                    fontSize: SIZE.body,
                    color: colors.text,
                  }}
                />
                {getCharCountdown((row.label || '').length, 80) ? (
                  <View
                    pointerEvents="none"
                    style={{
                      position: 'absolute',
                      right: 10,
                      top: 0,
                      bottom: 0,
                      justifyContent: 'center',
                    }}
                  >
                    <CharCountdown length={(row.label || '').length} limit={80} />
                  </View>
                ) : null}
              </View>

              {(() => {
                const disp = parseEmojiDisplay(row.emoji);
                const hasEmoji = disp.type !== 'empty';
                return (
                  <Pressable
                    accessibilityLabel="Choose button emoji"
                    onPress={() => setEmojiRowId(row.id)}
                    style={({ pressed }) => ({
                      width: BTN_HEIGHT,
                      height: BTN_HEIGHT,
                      borderRadius: RADIUS.field,
                      backgroundColor: pressed ? colors.hoverFill : colors.cardAlt,
                      borderWidth: 1,
                      borderColor: hasEmoji ? colors.accentBorder : colors.inputBorder,
                      alignItems: 'center',
                      justifyContent: 'center',
                    })}
                  >
                    {disp.type === 'custom' ? (
                      <Image
                        source={{ uri: disp.uri }}
                        style={{ width: 20, height: 20 }}
                      />
                    ) : disp.type === 'text' ? (
                      <Text
                        numberOfLines={1}
                        style={{
                          fontFamily: FONT.regular,
                          fontSize: SIZE.body,
                          color: colors.text,
                        }}
                      >
                        {disp.value}
                      </Text>
                    ) : (
                      <Feather name="smile" size={16} color={colors.muted} />
                    )}
                  </Pressable>
                );
              })()}

              {max > 1 && rows.length > 1 ? (
                <Pressable
                  accessibilityLabel="Remove button"
                  onPress={() => removeRow(row.id)}
                  hitSlop={6}
                  style={{
                    padding: 6,
                    borderRadius: 8,
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}
                >
                  <Feather name="x" size={16} color={colors.danger} />
                </Pressable>
              ) : null}
            </View>

            <TextInput
              value={row.url}
              onChangeText={(v) => updateRow(row.id, { url: v.replace(/\|/g, '') })}
              placeholder="Button URL (optional)"
              placeholderTextColor={colors.muted}
              autoCapitalize="none"
              autoCorrect={false}
              keyboardType="url"
              style={{
                marginTop: 8,
                backgroundColor: colors.cardAlt,
                borderWidth: 1,
                borderColor: urlInvalid ? colors.dangerBorder : colors.inputBorder,
                borderRadius: RADIUS.field,
                paddingHorizontal: 12,
                paddingVertical: 10,
                height: BTN_MEDIUM,
                fontFamily: FONT.regular,
                fontSize: SIZE.body,
                color: colors.text,
              }}
            />
            {urlInvalid ? (
              <Text style={[styles.muted, { color: colors.dangerText, marginTop: 4, marginBottom: 0 }]}>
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

      <EmojiPickerModal
        visible={!!emojiRowId}
        value={rows.find((r) => r.id === emojiRowId)?.emoji || ''}
        emojis={emojis}
        onSelect={(val) => {
          if (emojiRowId) updateRow(emojiRowId, { emoji: val });
        }}
        onClose={() => setEmojiRowId(null)}
      />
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
  const { colors, styles } = useTheme();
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
      <Text style={styles.muted}>Images</Text>

      {rows.map((row, idx) => (
        <View
          key={row.id}
          style={{
            marginBottom: 10,
            paddingTop: idx === 0 ? 0 : 10,
            borderTopWidth: idx === 0 ? 0 : 1,
            borderColor: colors.border,
          }}
        >
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            <TextInput
              value={row.url}
              onChangeText={(v) => updateRow(row.id, v)}
              placeholder={`Image ${idx + 1} URL or attachment://`}
              placeholderTextColor={colors.muted}
              autoCapitalize="none"
              autoCorrect={false}
              keyboardType="url"
              style={{
                flex: 1,
                backgroundColor: colors.cardAlt,
                borderWidth: 1,
                borderColor: colors.inputBorder,
                borderRadius: RADIUS.field,
                paddingHorizontal: 12,
                paddingVertical: 10,
                height: BTN_MEDIUM,
                fontFamily: FONT.regular,
                fontSize: SIZE.body,
                color: colors.text,
              }}
            />

            {showSelect ? (
              <Pressable
                accessibilityLabel="Select attachment"
                onPress={() => handleSelectPress(row.id)}
                style={({ pressed }) => ({
                  width: BTN_HEIGHT,
                  height: BTN_HEIGHT,
                  borderRadius: RADIUS.field,
                  backgroundColor: pressed ? colors.hoverFill : colors.cardAlt,
                  borderWidth: 1,
                  borderColor: hasAttachments ? colors.accentBorder : colors.inputBorder,
                  alignItems: 'center',
                  justifyContent: 'center',
                })}
              >
                <Feather
                  name="paperclip"
                  size={16}
                  color={hasAttachments ? colors.accent : colors.muted}
                />
              </Pressable>
            ) : null}

            {rows.length > 1 ? (
              <Pressable
                accessibilityLabel="Remove image"
                onPress={() => removeRow(row.id)}
                hitSlop={6}
                style={{
                  padding: 6,
                  borderRadius: 8,
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                <Feather name="x" size={16} color={colors.danger} />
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
            backgroundColor: colors.card,
            borderRadius: RADIUS.card,
            borderWidth: 1,
            borderColor: colors.border,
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
            <Text style={styles.title}>Select Attachment</Text>
            <Pressable onPress={() => setPickerRowId(null)} style={{ padding: 6 }}>
              <Feather name="x" size={20} color={colors.muted} />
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
                  borderRadius: RADIUS.field,
                  borderWidth: 1,
                  borderColor: colors.border,
                  backgroundColor: pressed ? colors.hoverFill : colors.cardAlt,
                  flexDirection: 'row',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                })}
              >
                <Text numberOfLines={1} style={[styles.medium, { flex: 1 }]}>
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
  const { colors, styles } = useTheme();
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
    <View style={{ marginBottom: 10 }}>
      {label ? <Text style={styles.muted}>{label}</Text> : null}

      <View
        style={{
          flexDirection: 'row',
          alignItems: multiline ? 'flex-start' : 'center',
          gap: 8,
        }}
      >
        <View style={{ flex: 1 }}>
          <Field
            value={value || ''}
            onChangeText={onChangeText}
            multiline={multiline}
            placeholder="URL or attachment://"
            style={[
              { marginBottom: 0 },
              multiline
                ? { minHeight: BTN_HEIGHT, paddingVertical: 10 }
                : { height: BTN_MEDIUM, paddingVertical: 0 },
            ]}
          />
        </View>

        {showSelect ? (
          <Pressable
            accessibilityLabel="Select attachment"
            onPress={handleSelectPress}
            style={({ pressed }) => ({
              width: BTN_HEIGHT,
              height: BTN_HEIGHT,
              borderRadius: RADIUS.field,
              backgroundColor: pressed ? colors.hoverFill : colors.cardAlt,
              borderWidth: 1,
              borderColor: hasAttachments ? colors.accentBorder : colors.inputBorder,
              alignItems: 'center',
              justifyContent: 'center',
            })}
          >
            <Feather
              name="paperclip"
              size={16}
              color={hasAttachments ? colors.accent : colors.muted}
            />
          </Pressable>
        ) : null}
      </View>

      <CenterModal visible={pickerOpen} onClose={() => setPickerOpen(false)} padding={16}>
        <View
          style={{
            backgroundColor: colors.card,
            borderRadius: RADIUS.card,
            borderWidth: 1,
            borderColor: colors.border,
            padding: 16,
            maxHeight: Math.round(Dimensions.get('window').height * 0.78),
          }}
        >
          <ModalHeader title="Select Attachment" onClose={() => setPickerOpen(false)} />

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
                  borderRadius: RADIUS.field,
                  borderWidth: 1,
                  borderColor: colors.border,
                  backgroundColor: pressed ? colors.hoverFill : colors.cardAlt,
                  flexDirection: 'row',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                })}
              >
                <Text numberOfLines={1} style={[styles.medium, { flex: 1 }]}>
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

export const Embeds = ({ embeds, onChange, files = [], autoSplit = true }) => {
  const imageFiles = files.filter((f) => f.isImage);
  const [colorModalId, setColorModalId] = useState(null);
  const activeEmbed = (embeds || []).find((e) => e.id === colorModalId) || null;

  return (
    <View>
      <List
        items={embeds}
        onChange={onChange}
        name="Embed"
        max={autoSplit ? 25 : 10}
        adds={[['Embed', {}]]}
        renderHeaderActions={(e) => (
          <HeaderColorButton color={e.color} onPress={() => setColorModalId(e.id)} />
        )}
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
                  onPickAttachment={(ref) => set('authorIcon', ref)}
                />
              </Section>
              <Section title="Body" start>
                {f('title', 'Title', { maxLength: 256, suggest: true })}
                {f('body', 'Description', {
                  ...long,
                  suggestTime: true,
                  charLimit: 4096,
                  ...(autoSplit ? {} : { maxLength: 4096 }),
                })}
                {f('url', 'Title Link')}
              </Section>
              <Section title="Fields">
                <List
                  items={fieldList}
                  onChange={(v) => set('fields', v)}
                  name="Field"
                  max={25}
                  adds={[['Field', {}]]}
                  compact
                  addButtonLabel="Add new field"
                  addButtonIcon={null}
                  renderHeaderActions={(x, put) => (
                    <HeaderInlineButton
                      inline={x.inline}
                      onPress={() => put('inline', !x.inline)}
                    />
                  )}
                  render={(x, put) => (
                    <View>
                      {input(x, put)('name', 'Name', { maxLength: 256, suggest: true })}
                      {input(x, put)('value', 'Value', {
                        ...long,
                        suggestTime: true,
                        maxLength: 1024,
                      })}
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
                  onPickAttachment={(ref) =>
                    set('images', e.images ? `${e.images.trim()}\n${ref}` : ref)
                  }
                />
                <ImageUrlField
                  label="Thumbnail URL"
                  value={e.thumb || ''}
                  onChangeText={(v) => set('thumb', v)}
                  imageFiles={imageFiles}
                  onPickAttachment={(ref) => set('thumb', ref)}
                />
              </Section>
              <Section title="Footer">
                {f('footer', 'Footer text', {
                  ...long,
                  maxLength: 2048,
                  suggest: true,
                })}
                <ImageUrlField
                  label="Footer Icon URL"
                  value={e.footerIcon || ''}
                  onChangeText={(v) => set('footerIcon', v)}
                  imageFiles={imageFiles}
                  onPickAttachment={(ref) => set('footerIcon', ref)}
                />
                {f('time', 'Timestamp', { placeholder: 'YYYY-MM-DD hh:mm, or now' })}
              </Section>
            </View>
          );
        }}
      />

      <ColorPickerModal
        visible={!!activeEmbed}
        value={activeEmbed?.color || ''}
        onSelect={(hex) => {
          if (!activeEmbed) return;
          onChange(
            (embeds || []).map((item) =>
              item.id === activeEmbed.id ? { ...item, color: hex } : item
            )
          );
        }}
        onClose={() => setColorModalId(null)}
      />
    </View>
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

export const Blocks = ({ blocks, onChange, nested, files = [], emojis = [], autoSplit = true }) => {
  const { colors, styles } = useTheme();
  const imageFiles = files.filter((f) => f.isImage);
  const [colorModalId, setColorModalId] = useState(null);
  const activeContainer = (blocks || []).find((b) => b.id === colorModalId) || null;

  return (
    <View>
      <List
        items={blocks}
        onChange={onChange}
        name="Block"
        max={autoSplit ? 80 : 40}
        adds={nested ? inner : outer}
        compact={!!nested}
        addMenuTitle={nested ? 'Add Inside Container' : 'Add Component Block'}
        addButtonLabel={nested ? 'Add Inner Block' : 'Add Block'}
        renderHeaderActions={(x, put) =>
          x.kind === 'Container' ? (
            <>
              <HeaderColorButton color={x.color} onPress={() => setColorModalId(x.id)} />
              <HeaderSpoilerButton
                spoiler={x.spoiler}
                onPress={() => put('spoiler', !x.spoiler)}
              />
            </>
          ) : x.kind === 'Separator' ? (
            <HeaderSeparatorButtons
              line={!!x.line}
              large={!!x.large}
              onToggleLine={() => put('line', !x.line)}
              onToggleLarge={() => put('large', !x.large)}
            />
          ) : null
        }
        render={(x, put) => {
          const f = input(x, put);
          if (x.kind === 'Container') {
            return (
              <View
                style={{
                  paddingLeft: 10,
                  borderLeftWidth: 2,
                  borderLeftColor: x.color ? '#' + x.color : colors.border,
                }}
              >
                <Text style={[styles.muted, { marginBottom: 0 }]}>
                  Blocks inside container ({(x.blocks || []).length})
                </Text>
                <Blocks
                  blocks={x.blocks || []}
                  nested
                  files={files}
                  emojis={emojis}
                  autoSplit={autoSplit}
                  onChange={(v) => put('blocks', v)}
                />
              </View>
            );
          }
          if (x.kind === 'Gallery') {
            return (
              <GalleryEditor
                value={x.images || ''}
                onChange={(v) => put('images', v)}
                imageFiles={imageFiles}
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
                emojis={emojis}
                max={5}
              />
            );
          }
          if (x.kind === 'Separator') {
            return (
              <Text style={[styles.muted, { marginBottom: 0 }]}>
                {x.line ? 'Divider line shown' : 'Spacing only'} ·{' '}
                {x.large ? 'Large spacing' : 'Normal spacing'}
              </Text>
            );
          }
          return (
            <View>
              {f('text', 'Content', {
                ...long,
                suggestTime: true,
                charLimit: 4000,
                ...(autoSplit ? {} : { maxLength: 4000 }),
              })}
              <Text style={styles.muted}>Side Accessory</Text>
              <SegmentedTabs
                options={sides}
                value={x.side || ''}
                onChange={(v) => put('side', v)}
                height={36}
                fontSize={SIZE.small}
                style={{ marginBottom: 10 }}
              />
              {x.side === 'thumb' && (
                <ImageUrlField
                  label="Thumbnail URL"
                  value={x.thumb || ''}
                  onChangeText={(v) => put('thumb', v)}
                  imageFiles={imageFiles}
                  onPickAttachment={(ref) => put('thumb', ref)}
                />
              )}
              {x.side === 'button' && (
                <LinkButtonsEditor
                  label="Button"
                  value={x.buttons || ''}
                  onChange={(v) => put('buttons', v)}
                  emojis={emojis}
                  max={1}
                />
              )}
            </View>
          );
        }}
      />

      <ColorPickerModal
        visible={!!activeContainer}
        value={activeContainer?.color || ''}
        onSelect={(hex) => {
          if (!activeContainer) return;
          onChange(
            (blocks || []).map((item) =>
              item.id === activeContainer.id ? { ...item, color: hex } : item
            )
          );
        }}
        onClose={() => setColorModalId(null)}
      />
    </View>
  );
};
