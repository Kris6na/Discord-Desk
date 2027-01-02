import { useState, useEffect, useRef, useMemo, useCallback, useContext } from 'react';
import { View, Text, TextInput, Pressable, ScrollView, Dimensions, Image } from 'react-native';
import { Feather, MaterialCommunityIcons } from '@expo/vector-icons';
import {
  Field,
  Button,
  Pill,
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
  FocusScrollContext,
  useActiveField,
  useIsFieldActive,
  useReadableSuggestPreview,
} from './ui';
import { SuggestTextInput } from './suggestions';
import { escapeButtonPart, splitButtonLine } from './buttonline';
import { splitCounter } from './messageBuilder';
import { HeaderIconButton } from './list';
import { validHex } from './color';

const uid = () => `${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;

function ActiveSuggestInput({
  value,
  onChangeText,
  style,
  tapToEdit,
  onDeactivate,
  onBlur,
  onLayout,
  ...extra
}) {
  const { colors, styles } = useTheme();
  const inputRef = useRef(null);
  const didFocusRef = useRef(false);
  const focusRafRef = useRef(null);
  const focusScroll = useContext(FocusScrollContext);

  useEffect(() => {
    return () => {
      if (focusRafRef.current != null) cancelAnimationFrame(focusRafRef.current);
      focusScroll?.clearFocus?.(inputRef.current);
    };
  }, [focusScroll]);

  return (
    <SuggestTextInput
      inputRef={inputRef}
      allowTime
      value={value}
      onChangeText={onChangeText}
      onLayout={(e) => {
        onLayout?.(e);
        if (tapToEdit && !didFocusRef.current && e.nativeEvent.layout.height > 0) {
          didFocusRef.current = true;
          focusRafRef.current = requestAnimationFrame(() => {
            focusRafRef.current = null;
            inputRef.current?.focus();
          });
        }
      }}
      onBlur={(e) => {
        focusScroll?.clearFocus?.(inputRef.current);
        onBlur?.(e);
        if (tapToEdit) onDeactivate?.();
      }}
      placeholderTextColor={colors.muted}
      style={[
        styles.input,
        { minHeight: BTN_HEIGHT, paddingVertical: 10 },
        tapToEdit && { borderColor: colors.accentBorder },
        style,
      ]}
      {...extra}
    />
  );
}

function IdleSuggestDisplay({ value, placeholder, style, multiline, editable = true, onActivate }) {
  const { colors, styles } = useTheme();
  const preview = useReadableSuggestPreview(value, true);
  const hasValue = Boolean(value);

  return (
    <Pressable
      focusable={false}
      disabled={editable === false}
      onPress={onActivate}
      style={[
        styles.input,
        { minHeight: BTN_HEIGHT, paddingVertical: 10 },
        !multiline && { justifyContent: 'center' },
        style,
      ]}
    >
      <Text
        numberOfLines={multiline ? undefined : 1}
        style={{
          fontFamily: FONT.regular,
          fontSize: SIZE.body,
          color: hasValue ? colors.text : colors.muted,
        }}
      >
        {hasValue ? preview : placeholder || ''}
      </Text>
    </Pressable>
  );
}

export function SuggestField({
  label,
  value,
  onChangeText,
  style,
  charLimit,
  splitOpts,
  showLeft,
  tapToEdit = false,
  ...extra
}) {
  const { styles } = useTheme();
  const activeField = useActiveField();
  const fieldIdRef = useRef(`sfld-${Math.random().toString(36).slice(2, 10)}`);
  const isEditing = useIsFieldActive(fieldIdRef.current, tapToEdit);

  const effectiveLimit = charLimit ?? extra.maxLength;
  const currentLen = (value || '').length;
  const countdown = getCharCountdown(currentLen, effectiveLimit);
  // Set only on fields that auto-split: past the limit they carry on into another part
  const counter = useMemo(
    () => (splitOpts ? splitCounter(value, effectiveLimit, splitOpts) : null),
    [splitOpts, value, effectiveLimit]
  );

  const handleActivate = useCallback(() => {
    activeField?.activate(fieldIdRef.current);
  }, [activeField]);

  const handleDeactivate = useCallback(() => {
    activeField?.deactivate(fieldIdRef.current);
  }, [activeField]);

  return (
    <View>
      {label || countdown || showLeft ? (
        <View
          style={{
            flexDirection: 'row',
            alignItems: 'center',
            justifyContent: 'space-between',
            marginBottom: 4,
          }}
        >
          {label ? <Text style={[styles.muted, { marginBottom: 0 }]}>{label}</Text> : <View />}
          {counter ? (
            <Text style={[styles.muted, { marginBottom: 0 }]}>
              Part {counter.part} · {counter.left} characters left
            </Text>
          ) : countdown || showLeft ? (
            <CharCountdown always={showLeft} length={currentLen} limit={effectiveLimit} />
          ) : null}
        </View>
      ) : null}
      {isEditing ? (
        <ActiveSuggestInput
          value={value}
          onChangeText={onChangeText}
          style={style}
          tapToEdit={tapToEdit}
          onDeactivate={handleDeactivate}
          {...extra}
        />
      ) : (
        <IdleSuggestDisplay
          value={value}
          placeholder={extra.placeholder}
          style={style}
          multiline={!!extra.multiline}
          editable={extra.editable}
          onActivate={handleActivate}
        />
      )}
    </View>
  );
}

export const input = (obj, set) => (k, label, { suggestTime, tapToEdit = true, ...extra } = {}) =>
  suggestTime ? (
    <SuggestField
      label={label}
      value={obj[k] || ''}
      onChangeText={(v) => set(k, v)}
      tapToEdit={tapToEdit}
      {...extra}
    />
  ) : (
    <Field
      label={label}
      value={obj[k] || ''}
      onChangeText={(v) => set(k, v)}
      tapToEdit={tapToEdit}
      {...extra}
    />
  );

export function HeaderInlineButton({ inline, onPress }) {
  const { colors } = useTheme();
  const active = !!inline;
  return (
    <HeaderIconButton
      label={active ? 'Inline: On' : 'Inline field'}
      active={active}
      onPress={onPress}
    >
      <MaterialCommunityIcons
        name="view-column-outline"
        size={17}
        color={active ? colors.accent : colors.muted}
      />
    </HeaderIconButton>
  );
}

export function HeaderSeparatorButtons({ line, large, onToggleLine, onToggleLarge }) {
  const { colors } = useTheme();
  return (
    <>
      <HeaderIconButton
        label={line ? 'Divider line: On' : 'Divider line'}
        active={line}
        onPress={onToggleLine}
      >
        <Feather
          name="minus"
          size={15}
          color={line ? colors.accent : colors.muted}
        />
      </HeaderIconButton>
      <HeaderIconButton
        label={large ? 'Spacing: Large' : 'Large spacing'}
        active={large}
        onPress={onToggleLarge}
      >
        <MaterialCommunityIcons
          name={large ? 'arrow-expand-vertical' : 'arrow-collapse-vertical'}
          size={16}
          color={large ? colors.accent : colors.muted}
        />
      </HeaderIconButton>
    </>
  );
}

export function HeaderColorButton({ color, onPress }) {
  const { colors } = useTheme();
  const hasColor = validHex(color);
  return (
    <HeaderIconButton
      label={hasColor ? `Accent #${color}` : 'Choose accent color'}
      onPress={onPress}
    >
      {hasColor ? (
        // The outline keeps white, black and near-background colours visible
        <View
          style={{
            width: 18,
            height: 18,
            borderRadius: 9,
            backgroundColor: '#' + color,
            borderWidth: 1,
            borderColor: colors.muted,
          }}
        />
      ) : (
        <MaterialCommunityIcons name="palette-outline" size={17} color={colors.text} />
      )}
    </HeaderIconButton>
  );
}

export function HeaderSpoilerButton({ spoiler, onPress }) {
  const { colors } = useTheme();
  const active = !!spoiler;
  return (
    <HeaderIconButton
      label={active ? 'Spoiler: On' : 'Mark as spoiler'}
      active={active}
      onPress={onPress}
    >
      <Feather
        name={active ? 'eye-off' : 'eye'}
        size={15}
        color={active ? colors.accent : colors.text}
      />
    </HeaderIconButton>
  );
}

export const long = {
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
    const parts = splitButtonLine(line);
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
      const l = escapeButtonPart(r.label.trim());
      const u = escapeButtonPart(r.url.trim());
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

export function EmojiPickerModal({ visible, value, emojis = [], onSelect, onClose }) {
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
            <Pill
              icon="x-circle"
              label="Clear"
              accessibilityLabel="Clear emoji"
              onPress={() => done('')}
            />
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

export function LinkButtonsEditor({ label, value, onChange, emojis = [], max = 5 }) {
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
              <View style={{ flex: 1 }}>
                <Field
                  tapToEdit
                  value={row.label}
                  onChangeText={(v) => updateRow(row.id, { label: v })}
                  placeholder="Button Label"
                  maxLength={80}
                  style={{ marginBottom: 0, paddingHorizontal: 12 }}
                />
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

            <View style={{ marginTop: 8 }}>
              <Field
                tapToEdit
                value={row.url}
                onChangeText={(v) => updateRow(row.id, { url: v.replace(/\|/g, '') })}
                placeholder="Button URL (optional)"
                autoCapitalize="none"
                autoCorrect={false}
                keyboardType="url"
                style={{
                  marginBottom: 0,
                  paddingHorizontal: 12,
                  height: BTN_MEDIUM,
                  paddingVertical: 0,
                  borderColor: urlInvalid ? colors.dangerBorder : colors.inputBorder,
                }}
              />
            </View>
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

export function GalleryEditor({ value, onChange, imageFiles = [], showSelect = true, max = 10 }) {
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
            <View style={{ flex: 1 }}>
              <Field
                tapToEdit
                value={row.url}
                onChangeText={(v) => updateRow(row.id, v)}
                placeholder={`Image ${idx + 1} URL or attachment://`}
                autoCapitalize="none"
                autoCorrect={false}
                keyboardType="url"
                style={{
                  marginBottom: 0,
                  paddingHorizontal: 12,
                  height: BTN_MEDIUM,
                  paddingVertical: 0,
                }}
              />
            </View>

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

export function ImageUrlField({
  label,
  value,
  onChangeText,
  imageFiles = [],
  onPickAttachment,
  multiline = false,
  showSelect = true,
  tapToEdit = true,
}) {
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
            tapToEdit={tapToEdit}
            value={value || ''}
            onChangeText={onChangeText}
            multiline={multiline}
            placeholder="URL or attachment://"
            autoCapitalize="none"
            autoCorrect={false}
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
