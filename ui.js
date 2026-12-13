import { useState } from 'react';
import { Text, TextInput, Pressable, View, StyleSheet } from 'react-native';
import { Feather } from '@expo/vector-icons';

export const c = {
  bg: '#14181F',
  surface: '#1A202A',
  card: '#1E2530',
  cardOpen: '#232B38',
  border: '#323D4D',
  text: '#EEF1F6',
  muted: '#93A0B4',
  accent: '#4FB6A8',
  warn: '#E5A93B',
  danger: '#E05A5A',
};

export const fonts = {
  regular: 'Inter_400Regular',
  medium: 'Inter_500Medium',
  mono: 'JetBrainsMono_400Regular',
  monoMedium: 'JetBrainsMono_500Medium',
};

export const s = StyleSheet.create({
  title: {
    color: c.text,
    fontFamily: fonts.medium,
    fontSize: 19,
    lineHeight: 25,
  },
  heading: {
    color: c.text,
    fontFamily: fonts.medium,
    fontSize: 15,
    lineHeight: 20,
  },
  text: {
    color: c.text,
    fontFamily: fonts.regular,
    fontSize: 14,
    lineHeight: 20,
  },
  medium: {
    color: c.text,
    fontFamily: fonts.medium,
    fontSize: 14,
    lineHeight: 20,
  },
  muted: {
    color: c.muted,
    fontFamily: fonts.regular,
    fontSize: 12,
    lineHeight: 17,
    marginVertical: 3,
  },
  code: {
    color: c.text,
    fontFamily: fonts.mono,
    fontSize: 12,
    lineHeight: 18,
  },
  input: {
    backgroundColor: c.surface,
    borderWidth: 1,
    borderColor: c.border,
    color: c.text,
    fontFamily: fonts.regular,
    borderRadius: 9,
    paddingHorizontal: 11,
    paddingVertical: 9,
    fontSize: 14,
    lineHeight: 20,
    marginBottom: 8,
  },
  card: {
    backgroundColor: c.card,
    borderWidth: 1,
    borderColor: c.border,
    borderRadius: 11,
    padding: 12,
    marginBottom: 10,
  },
});

export const Button = ({ title, onPress, quiet, danger, compact, disabled, style }) => (
  <Pressable
    onPress={onPress}
    disabled={disabled}
    style={({ pressed }) => [
      {
        backgroundColor: danger ? c.danger : quiet ? c.card : c.accent,
        borderWidth: 1,
        borderColor: danger ? c.danger : quiet ? c.border : c.accent,
        borderRadius: 9,
        paddingVertical: compact ? 8 : 10,
        paddingHorizontal: compact ? 10 : 14,
        marginVertical: compact ? 2 : 3,
        opacity: disabled ? 0.45 : pressed ? 0.78 : 1,
        alignItems: 'center',
        justifyContent: 'center',
      },
      style,
    ]}
  >
    <Text
      style={{
        color: quiet ? c.text : c.bg,
        fontFamily: fonts.medium,
        fontSize: compact ? 13 : 14,
        lineHeight: compact ? 16 : 18,
      }}
      numberOfLines={1}
    >
      {title}
    </Text>
  </Pressable>
);

export function Field({
  label,
  multiline,
  mono,
  meterMax,
  meterSoft,
  minHeight = 96,
  value = '',
  style,
  onContentSizeChange,
  ...p
}) {
  const [height, setHeight] = useState(multiline ? minHeight : undefined);
  const len = (value || '').length;
  const maxForMeter = meterMax || (p.maxLength > 7 ? p.maxLength : 0);
  const softLimit = meterSoft || maxForMeter;
  const ratio = softLimit > 0 ? len / softLimit : 0;
  const overHard = maxForMeter > 0 && len > maxForMeter;
  const overSoft = softLimit > 0 && len > softLimit;
  const barColor = overHard || overSoft ? c.danger : ratio >= 0.85 ? c.warn : c.accent;

  return (
    <View style={{ marginBottom: 4 }}>
      {label ? (
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
          <Text style={[s.muted, { flex: 1, paddingRight: 8 }]} numberOfLines={1}>
            {label}
          </Text>
          {maxForMeter > 0 ? (
            <Text
              style={[
                s.muted,
                {
                  fontFamily: fonts.mono,
                  fontSize: 11,
                  color: overHard || overSoft ? c.danger : ratio >= 0.85 ? c.warn : c.muted,
                },
              ]}
            >
              {len.toLocaleString()}/{maxForMeter.toLocaleString()}
            </Text>
          ) : null}
        </View>
      ) : null}

      <TextInput
        value={value}
        multiline={multiline}
        autoCapitalize="none"
        placeholderTextColor={c.muted}
        onContentSizeChange={(e) => {
          if (multiline) {
            const nextH = Math.max(minHeight, Math.min(420, e.nativeEvent.contentSize.height + 16));
            setHeight(nextH);
          }
          onContentSizeChange?.(e);
        }}
        style={[
          s.input,
          mono && { fontFamily: fonts.mono, fontSize: 12, lineHeight: 18 },
          multiline && { height, minHeight, textAlignVertical: 'top' },
          style,
        ]}
        {...p}
      />

      {maxForMeter > 0 ? (
        <View
          style={{
            height: 3,
            backgroundColor: c.surface,
            borderRadius: 2,
            overflow: 'hidden',
            marginTop: -4,
            marginBottom: 6,
          }}
        >
          <View
            style={{
              height: 3,
              width: `${Math.min(100, Math.round(ratio * 100))}%`,
              backgroundColor: barColor,
            }}
          />
        </View>
      ) : null}
    </View>
  );
}

export function Section({
  title,
  summary,
  children,
  start,
  open: controlledOpen,
  onToggle,
  rightAction,
}) {
  const [internalOpen, setInternalOpen] = useState(!!start);
  const isOpen = controlledOpen !== undefined ? controlledOpen : internalOpen;

  const handlePress = () => {
    if (onToggle) {
      onToggle(!isOpen);
    } else {
      setInternalOpen(!isOpen);
    }
  };

  return (
    <View
      style={{
        backgroundColor: isOpen ? c.cardOpen : c.card,
        borderWidth: 1,
        borderColor: isOpen ? c.accent : c.border,
        borderRadius: 11,
        marginBottom: 9,
        overflow: 'hidden',
      }}
    >
      <View
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'space-between',
          paddingHorizontal: 12,
          paddingVertical: 10,
          gap: 8,
        }}
      >
        <Pressable
          onPress={handlePress}
          style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: 8 }}
        >
          <Feather
            name={isOpen ? 'chevron-down' : 'chevron-right'}
            size={16}
            color={isOpen ? c.accent : c.muted}
          />
          <View style={{ flex: 1 }}>
            <Text style={s.heading} numberOfLines={1}>
              {title}
            </Text>
            {!isOpen && summary ? (
              <Text style={[s.muted, { marginVertical: 1 }]} numberOfLines={1}>
                {summary}
              </Text>
            ) : null}
          </View>
        </Pressable>

        {rightAction}

        <Pressable
          onPress={handlePress}
          style={{
            paddingHorizontal: 7,
            paddingVertical: 2,
            borderRadius: 6,
            backgroundColor: isOpen ? c.accent : c.surface,
            borderWidth: 1,
            borderColor: isOpen ? c.accent : c.border,
          }}
        >
          <Text
            style={{
              color: isOpen ? c.bg : c.muted,
              fontFamily: fonts.medium,
              fontSize: 11,
              lineHeight: 14,
            }}
          >
            {isOpen ? 'Open' : 'Closed'}
          </Text>
        </Pressable>
      </View>

      {isOpen ? (
        <View
          style={{
            paddingHorizontal: 12,
            paddingBottom: 12,
            paddingTop: 8,
            borderTopWidth: 1,
            borderTopColor: c.border,
          }}
        >
          {children}
        </View>
      ) : null}
    </View>
  );
}

export function Dropdown({
  label,
  value,
  options,
  onSelect,
  placeholder = 'Select option',
  searchable = false,
  searchPlaceholder = 'Search...',
  style,
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const current = options.find((o) => o.value === value);

  const visibleOptions = searchable && query.trim()
    ? options.filter((o) => {
        const q = query.trim().toLowerCase();
        return (
          (o.label || '').toLowerCase().includes(q) ||
          (o.hint || '').toLowerCase().includes(q)
        );
      })
    : options;

  return (
    <View style={[{ marginBottom: 8 }, style]}>
      {label ? <Text style={s.muted}>{label}</Text> : null}
      <Pressable
        onPress={() => {
          setOpen(!open);
          if (open) setQuery('');
        }}
        style={{
          backgroundColor: c.card,
          borderWidth: 1,
          borderColor: open ? c.accent : c.border,
          borderRadius: 9,
          paddingHorizontal: 11,
          paddingVertical: 9,
          flexDirection: 'row',
          justifyContent: 'space-between',
          alignItems: 'center',
          gap: 8,
        }}
      >
        <View style={{ flex: 1 }}>
          <Text style={[s.text, !current && { color: c.muted }]} numberOfLines={1}>
            {current ? current.label : placeholder}
          </Text>
          {current?.hint && !open ? (
            <Text style={[s.muted, { marginVertical: 0, fontSize: 11 }]} numberOfLines={1}>
              {current.hint}
            </Text>
          ) : null}
        </View>
        <Feather
          name={open ? 'chevron-up' : 'chevron-down'}
          size={15}
          color={open ? c.accent : c.muted}
        />
      </Pressable>

      {open ? (
        <View
          style={{
            backgroundColor: c.surface,
            borderWidth: 1,
            borderColor: c.border,
            borderRadius: 9,
            marginTop: 4,
            overflow: 'hidden',
          }}
        >
          {searchable && options.length > 6 ? (
            <View style={{ padding: 8, borderBottomWidth: 1, borderBottomColor: c.border }}>
              <TextInput
                value={query}
                onChangeText={setQuery}
                placeholder={searchPlaceholder}
                placeholderTextColor={c.muted}
                autoCapitalize="none"
                style={[s.input, { marginBottom: 0, paddingVertical: 7 }]}
              />
            </View>
          ) : null}

          {visibleOptions.length === 0 ? (
            <Text style={[s.muted, { padding: 12 }]}>No matching options.</Text>
          ) : (
            visibleOptions.map((opt, idx) => {
              const active = opt.value === value;
              return (
                <Pressable
                  key={String(opt.value) + '-' + idx}
                  onPress={() => {
                    onSelect(opt.value);
                    setOpen(false);
                    setQuery('');
                  }}
                  style={{
                    paddingHorizontal: 12,
                    paddingVertical: 9,
                    backgroundColor: active ? c.cardOpen : 'transparent',
                    borderTopWidth: idx === 0 ? 0 : 1,
                    borderTopColor: c.border,
                  }}
                >
                  <Text style={[s.text, active && { color: c.accent, fontFamily: fonts.medium }]}>
                    {opt.label}
                  </Text>
                  {opt.hint ? (
                    <Text style={[s.muted, { marginVertical: 1 }]}>{opt.hint}</Text>
                  ) : null}
                </Pressable>
              );
            })
          )}
        </View>
      ) : null}
    </View>
  );
}
