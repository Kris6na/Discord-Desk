import { useState } from 'react';
import { View, Text, TextInput, Pressable, StyleSheet } from 'react-native';
import { Feather } from '@expo/vector-icons';

export const BTN_HEIGHT = 48; // main actions and menu tiles
export const BTN_SMALL = 38; // buttons inside menus, editors and toolbars

export const c = {
  bg: '#131920',
  card: '#1B232D',
  cardAlt: '#222C38',
  border: '#2E3B4B',
  text: '#E6ECF3',
  muted: '#8E9BAE',
  accent: '#4FB6A8',
  accentDark: '#264E4A',
  danger: '#E05A5A',
  dangerBg: '#3A1F24',
};

export const FONT = {
  regular: 'Inter_400Regular',
  medium: 'Inter_500Medium',
  mono: 'JetBrainsMono_400Regular',
  monoMedium: 'JetBrainsMono_400Regular',
};

export const fonts = FONT;

export const s = StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: c.bg,
  },
  title: {
    fontFamily: FONT.medium,
    fontSize: 18,
    color: c.text,
  },
  text: {
    fontFamily: FONT.regular,
    fontSize: 14,
    color: c.text,
  },
  medium: {
    fontFamily: FONT.medium,
    fontSize: 14,
    color: c.text,
  },
  muted: {
    fontFamily: FONT.regular,
    fontSize: 12,
    color: c.muted,
    marginBottom: 4,
  },
  mono: {
    fontFamily: FONT.mono,
    fontSize: 12,
    color: c.text,
  },
  card: {
    backgroundColor: c.card,
    borderWidth: 1,
    borderColor: c.border,
    borderRadius: 12,
    padding: 14,
    marginBottom: 12,
  },
  input: {
    fontFamily: FONT.regular,
    fontSize: 14,
    color: c.text,
    backgroundColor: c.bg,
    borderWidth: 1,
    borderColor: c.border,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    marginBottom: 10,
  },
  btn: {
    height: BTN_HEIGHT,
    borderRadius: 10,
    paddingHorizontal: 14,
    backgroundColor: c.accent,
    borderWidth: 1,
    borderColor: c.accent,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  btnQuiet: {
    backgroundColor: c.card,
    borderColor: c.border,
  },
  btnDanger: {
    backgroundColor: c.dangerBg,
    borderColor: c.danger,
  },
  btnText: {
    fontFamily: FONT.medium,
    fontSize: 14,
    color: '#0D1418',
  },
  btnQuietText: {
    color: c.text,
  },
  btnDangerText: {
    color: '#FF9E9E',
  },
  tile: {
    flex: 1,
    height: BTN_HEIGHT,
    backgroundColor: c.card,
    borderWidth: 1,
    borderColor: c.border,
    borderRadius: 10,
    paddingHorizontal: 12,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  tileActive: {
    borderColor: c.accent,
    backgroundColor: '#19292D',
  },
  tileDisabled: {
    opacity: 0.38,
  },
});

export function Button({ title, onPress, quiet, danger, disabled, icon, style, textStyle, compact }) {
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      style={({ pressed }) => [
        s.btn,
        compact && { height: BTN_SMALL },
        quiet && s.btnQuiet,
        danger && s.btnDanger,
        disabled && { opacity: 0.42 },
        pressed && !disabled && { opacity: 0.82 },
        style,
      ]}
    >
      {icon ? (
        <Feather
          name={icon}
          size={16}
          color={danger ? '#FF9E9E' : quiet ? c.text : '#0D1418'}
        />
      ) : null}
      {title ? (
        <Text
          numberOfLines={1}
          style={[
            s.btnText,
            quiet && s.btnQuietText,
            danger && s.btnDangerText,
            textStyle,
          ]}
        >
          {title}
        </Text>
      ) : null}
    </Pressable>
  );
}

export function IconButton({ icon, onPress, disabled, active, danger, accessibilityLabel, style, compact }) {
  const size = compact ? BTN_SMALL : BTN_HEIGHT;
  return (
    <Pressable
      accessibilityLabel={accessibilityLabel}
      onPress={onPress}
      disabled={disabled}
      style={({ pressed }) => [
        {
          width: size,
          height: size,
          borderRadius: 10,
          backgroundColor: danger ? c.dangerBg : active ? '#19292D' : c.card,
          borderWidth: 1,
          borderColor: danger ? c.danger : active ? c.accent : c.border,
          alignItems: 'center',
          justifyContent: 'center',
          opacity: disabled ? 0.38 : pressed ? 0.8 : 1,
        },
        style,
      ]}
    >
      <Feather
        name={icon}
        size={18}
        color={danger ? '#FF9E9E' : active ? c.accent : c.text}
      />
    </Pressable>
  );
}

export function Field({ label, value, onChangeText, style, ...rest }) {
  return (
    <View style={{ marginBottom: 4 }}>
      {label ? <Text style={s.muted}>{label}</Text> : null}
      <TextInput
        value={value}
        onChangeText={onChangeText}
        placeholderTextColor={c.muted}
        style={[s.input, style]}
        {...rest}
      />
    </View>
  );
}

export function Section({ title, children, start }) {
  const [open, setOpen] = useState(!!start);
  return (
    <View style={s.card}>
      <Pressable
        onPress={() => setOpen(!open)}
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'space-between',
          paddingVertical: 2,
        }}
      >
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flex: 1 }}>
          <Feather name={open ? 'chevron-down' : 'chevron-right'} size={16} color={c.muted} />
          <Text style={s.medium}>{title}</Text>
        </View>
        <View
          style={{
            paddingHorizontal: 8,
            paddingVertical: 3,
            borderRadius: 6,
            backgroundColor: open ? c.accent : c.cardAlt,
          }}
        >
          <Text
            style={{
              fontFamily: FONT.medium,
              fontSize: 11,
              color: open ? '#0D1418' : c.muted,
            }}
          >
            {open ? 'Open' : 'Closed'}
          </Text>
        </View>
      </Pressable>
      {open ? <View style={{ marginTop: 12 }}>{children}</View> : null}
    </View>
  );
}
