import { useState, useEffect, useContext, createContext, useMemo } from 'react';
import {
  StyleSheet,
  Easing,
  LayoutAnimation,
  Platform,
  UIManager,
  Keyboard,
  AccessibilityInfo,
  useColorScheme,
} from 'react-native';

if (
  Platform.OS === 'android' &&
  UIManager.setLayoutAnimationEnabledExperimental &&
  !global?.nativeFabricUIManager
) {
  UIManager.setLayoutAnimationEnabledExperimental(true);
}

export const BTN_HEIGHT = 40; // primary: main actions, dialogs, tabs & input-aligned controls
export const BTN_MEDIUM = 40; // alias for primary 40pt tier
export const BTN_SMALL = 36; // compact: secondary pills, chips & toolbar controls

export const RADIUS = {
  card: 16,
  field: 12,
  chip: 10,
  pill: 999,
};

export const DARK_COLORS = {
  isDark: true,
  bg: '#0C1014',
  card: '#151B22',
  cardAlt: '#1D252F',
  border: '#27313D',
  inputBorder: '#2E3947',
  text: '#F0F4F8',
  muted: '#9AA6B8',
  accent: '#33B5A0',
  accentText: '#061412',
  accentSoft: '#132D2B',
  accentBorder: '#2B7A6E',
  accentDisabledBg: '#193532',
  accentDisabledBorder: '#244A45',
  accentDisabledText: '#8BB3AD',
  danger: '#FF8F8F',
  dangerBg: '#381B20',
  dangerBorder: '#B84444',
  dangerText: '#FF9E9E',
  overlay: 'rgba(5, 8, 12, 0.72)',
  toastBg: '#192029',
  hoverFill: '#242E3A',
};

export const LIGHT_COLORS = {
  isDark: false,
  bg: '#EEF2F6',
  card: '#FFFFFF',
  cardAlt: '#E6ECF3',
  border: '#CBD4E1',
  inputBorder: '#BCC7D6',
  text: '#0F172A',
  muted: '#475569',
  accent: '#136F63',
  accentText: '#FFFFFF',
  accentSoft: '#D5EFEA',
  accentBorder: '#5EB8AA',
  accentDisabledBg: '#CBE3DF',
  accentDisabledBorder: '#A3CEC7',
  accentDisabledText: '#47706A',
  danger: '#C53030',
  dangerBg: '#FDE4E4',
  dangerBorder: '#E59898',
  dangerText: '#9B2C2C',
  overlay: 'rgba(15, 23, 42, 0.48)',
  toastBg: '#FFFFFF',
  hoverFill: '#DCE3EC',
};

// Mutable active palette so legacy `c` references always stay in sync with current theme
export const c = { ...DARK_COLORS };

export function applyPalette(palette) {
  Object.assign(c, palette);
}

export const FONT = {
  regular: 'Inter_400Regular',
  medium: 'Inter_500Medium',
  mono: 'JetBrainsMono_400Regular',
  monoMedium: 'JetBrainsMono_400Regular',
};
export const fonts = FONT;

// Strict 3-level typographic scale (Inter Regular & Medium across all UI & fields)
export const SIZE = {
  title: 18,
  body: 14,
  small: 12,
};

export function createStyles(palette = c) {
  return StyleSheet.create({
    screen: {
      flex: 1,
      backgroundColor: palette.bg,
    },
    title: {
      fontFamily: FONT.medium,
      fontSize: SIZE.title,
      color: palette.text,
    },
    titleRegular: {
      fontFamily: FONT.regular,
      fontSize: SIZE.title,
      color: palette.text,
    },
    text: {
      fontFamily: FONT.regular,
      fontSize: SIZE.body,
      color: palette.text,
    },
    medium: {
      fontFamily: FONT.medium,
      fontSize: SIZE.body,
      color: palette.text,
    },
    muted: {
      fontFamily: FONT.regular,
      fontSize: SIZE.small,
      color: palette.muted,
      marginBottom: 4,
    },
    small: {
      fontFamily: FONT.regular,
      fontSize: SIZE.small,
      color: palette.text,
    },
    smallMedium: {
      fontFamily: FONT.medium,
      fontSize: SIZE.small,
      color: palette.text,
    },
    mono: {
      fontFamily: FONT.mono,
      fontSize: SIZE.small,
      color: palette.text,
    },
    card: {
      backgroundColor: palette.card,
      borderRadius: RADIUS.card,
      borderWidth: 1,
      borderColor: palette.border,
      padding: 14,
      marginBottom: 12,
    },
    divider: {
      height: 1,
      backgroundColor: palette.border,
    },
    input: {
      fontFamily: FONT.regular,
      fontSize: SIZE.body,
      color: palette.text,
      backgroundColor: palette.cardAlt,
      borderWidth: 1,
      borderColor: palette.inputBorder,
      borderRadius: RADIUS.field,
      paddingHorizontal: 14,
      paddingVertical: 11,
      marginBottom: 10,
    },
    btn: {
      height: BTN_HEIGHT,
      borderRadius: RADIUS.pill,
      paddingHorizontal: 16,
      backgroundColor: palette.accent,
      borderWidth: 1,
      borderColor: palette.accent,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 8,
    },
    btnQuiet: {
      backgroundColor: palette.card,
      borderColor: palette.border,
    },
    btnDanger: {
      backgroundColor: palette.dangerBg,
      borderColor: palette.dangerBorder,
    },
    btnText: {
      fontFamily: FONT.medium,
      fontSize: SIZE.body,
      color: palette.accentText,
    },
    btnQuietText: {
      color: palette.text,
    },
    btnDangerText: {
      color: palette.dangerText,
    },
    tile: {
      flex: 1,
      height: BTN_HEIGHT,
      backgroundColor: palette.card,
      borderWidth: 1,
      borderColor: palette.border,
      borderRadius: RADIUS.pill,
      paddingHorizontal: 14,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
    },
    tileActive: {
      borderColor: palette.accentBorder,
      backgroundColor: palette.accentSoft,
    },
    tileDisabled: {
      opacity: 0.42,
    },
  });
}

// Mutable active stylesheet synchronized with current theme
export const s = createStyles(DARK_COLORS);

export function applyStyles(palette) {
  const next = createStyles(palette);
  Object.assign(s, next);
}

const ThemeContext = createContext({
  themeMode: 'system',
  resolvedTheme: 'dark',
  isDark: true,
  colors: DARK_COLORS,
  styles: s,
});

export function ThemeProvider({ themeMode = 'system', children }) {
  const systemScheme = useColorScheme();
  const mode = themeMode === 'light' || themeMode === 'dark' ? themeMode : 'system';
  const resolvedTheme =
    mode === 'system' ? (systemScheme === 'light' ? 'light' : 'dark') : mode;
  const isDark = resolvedTheme === 'dark';
  const colors = isDark ? DARK_COLORS : LIGHT_COLORS;

  applyPalette(colors);
  const styles = useMemo(() => {
    const created = createStyles(colors);
    Object.assign(s, created);
    return created;
  }, [colors]);

  const value = useMemo(
    () => ({
      themeMode: mode,
      resolvedTheme,
      isDark,
      colors,
      styles,
    }),
    [mode, resolvedTheme, isDark, colors, styles]
  );

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

export function useTheme() {
  return useContext(ThemeContext);
}

let reduceMotionEnabled = false;
AccessibilityInfo.isReduceMotionEnabled?.()
  .then((enabled) => {
    reduceMotionEnabled = !!enabled;
  })
  .catch(() => {});
AccessibilityInfo.addEventListener?.('reduceMotionChanged', (enabled) => {
  reduceMotionEnabled = !!enabled;
});

export function motionDuration(ms) {
  return reduceMotionEnabled ? 0 : ms;
}

export const MOTION = {
  fast: 150,
  open: 250,
  close: 200,
  normal: 250,
  easeOut: Easing.bezier(0.05, 0.7, 0.1, 1.0),
  easeIn: Easing.bezier(0.3, 0.0, 0.8, 0.15),
  easeInOut: Easing.bezier(0.2, 0.0, 0.0, 1.0),
};

export function easeLayout(duration = MOTION.open) {
  if (reduceMotionEnabled) return;
  LayoutAnimation.configureNext({
    duration,
    create: {
      type: LayoutAnimation.Types.easeInEaseOut,
      property: LayoutAnimation.Properties.opacity,
    },
    update: {
      type: LayoutAnimation.Types.easeInEaseOut,
    },
    delete: {
      type: LayoutAnimation.Types.easeInEaseOut,
      property: LayoutAnimation.Properties.opacity,
    },
  });
}

export function useKeyboardHeight() {
  const [metrics, setMetrics] = useState({ height: 0, screenY: 0 });

  useEffect(() => {
    const showEvent = Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow';
    const hideEvent = Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide';
    const showSub = Keyboard.addListener(showEvent, (e) => {
      setMetrics({
        height: e?.endCoordinates?.height || 0,
        screenY: e?.endCoordinates?.screenY || 0,
      });
    });
    const hideSub = Keyboard.addListener(hideEvent, () => {
      setMetrics({ height: 0, screenY: 0 });
    });
    return () => {
      showSub.remove();
      hideSub.remove();
    };
  }, []);

  return {
    keyboardVisible: metrics.height > 0,
    keyboardHeight: metrics.height,
    keyboardTop: metrics.screenY,
  };
}
