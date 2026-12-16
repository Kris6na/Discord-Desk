import {
  useState,
  useEffect,
  useLayoutEffect,
  useRef,
  useContext,
  createContext,
  useCallback,
  useMemo,
} from 'react';
import {
  View,
  Text,
  TextInput,
  Pressable,
  StyleSheet,
  Animated,
  Easing,
  LayoutAnimation,
  Platform,
  UIManager,
  Modal,
  Keyboard,
  ScrollView,
  Image,
  Dimensions,
  AccessibilityInfo,
  useColorScheme,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Feather } from '@expo/vector-icons';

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

const TOAST_EASE_OUT = Easing.out(Easing.cubic);
const TOAST_EASE_IN_OUT = Easing.inOut(Easing.cubic);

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

export function ScreenHeader({ title, onBack, right = null }) {
  const { colors, styles } = useTheme();
  return (
    <View
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        paddingHorizontal: 18,
        paddingTop: 4,
        paddingBottom: 6,
      }}
    >
      <View style={{ width: 84, alignItems: 'flex-start' }}>
        {onBack ? (
          <Pressable
            onPress={onBack}
            style={{
              height: BTN_MEDIUM,
              paddingRight: 10,
              flexDirection: 'row',
              alignItems: 'center',
              gap: 4,
            }}
          >
            <Feather name="chevron-left" size={20} color={colors.accent} />
            <Text style={[styles.medium, { color: colors.accent }]}>Back</Text>
          </Pressable>
        ) : null}
      </View>

      <Text numberOfLines={1} style={[styles.title, { flex: 1, textAlign: 'center' }]}>
        {title}
      </Text>

      <View style={{ width: 84, alignItems: 'flex-end' }}>{right}</View>
    </View>
  );
}

export function ModalHeader({ title, onClose }) {
  const { colors, styles } = useTheme();
  return (
    <View
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        marginBottom: 12,
      }}
    >
      <Text numberOfLines={1} style={[styles.title, { flex: 1, paddingRight: 8 }]}>
        {title}
      </Text>
      {onClose ? (
        <Pressable
          accessibilityLabel="Close"
          onPress={onClose}
          style={{
            width: BTN_SMALL,
            height: BTN_SMALL,
            borderRadius: RADIUS.pill,
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <Feather name="x" size={18} color={colors.muted} />
        </Pressable>
      ) : null}
    </View>
  );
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

export const FocusScrollContext = createContext(null);

export function FocusScrollView({
  children,
  contentContainerStyle,
  extraBottomSpace = 0,
  style,
  ...rest
}) {
  const scrollRef = useRef(null);
  const scrollYRef = useRef(0);
  const activeInputRef = useRef(null);
  const timersRef = useRef([]);
  const { keyboardVisible, keyboardHeight, keyboardTop } = useKeyboardHeight();
  const kbHeightRef = useRef(keyboardHeight);
  const kbTopRef = useRef(keyboardTop);
  kbHeightRef.current = keyboardHeight;
  kbTopRef.current = keyboardTop;

  const clearTimers = useCallback(() => {
    timersRef.current.forEach((id) => clearTimeout(id));
    timersRef.current = [];
  }, []);

  useEffect(() => clearTimers, [clearTimers]);

  const ensureVisible = useCallback(
    (node) => {
      if (!node || !node.measureInWindow || !scrollRef.current) return;
      const measureInput = (scrollTop, scrollBottom) => {
        node.measureInWindow((_x, y, _w, h) => {
          if (typeof y !== 'number' || typeof h !== 'number') return;
          const winH = Dimensions.get('window').height;
          const kbH = kbHeightRef.current;
          const kbTop =
            kbTopRef.current > 0
              ? kbTopRef.current
              : kbH > 0
              ? winH - kbH
              : winH;
          const visibleBottom =
            Math.min(scrollBottom, kbTop) - extraBottomSpace - 28;
          const visibleTop = Math.max(scrollTop + 12, 96);
          const inputBottom = y + Math.min(h, 140);
          if (inputBottom > visibleBottom) {
            const delta = inputBottom - visibleBottom;
            scrollRef.current?.scrollTo({
              y: Math.max(0, scrollYRef.current + delta),
              animated: true,
            });
          } else if (y < visibleTop) {
            const delta = visibleTop - y;
            scrollRef.current?.scrollTo({
              y: Math.max(0, scrollYRef.current - delta),
              animated: true,
            });
          }
        });
      };

      const winH = Dimensions.get('window').height;
      if (typeof scrollRef.current.measureInWindow === 'function') {
        scrollRef.current.measureInWindow((_sx, sy, _sw, sh) => {
          const scrollTop = typeof sy === 'number' ? sy : 96;
          const scrollBottom =
            typeof sy === 'number' && typeof sh === 'number' && sh > 0
              ? sy + sh
              : winH;
          measureInput(scrollTop, scrollBottom);
        });
      } else {
        measureInput(96, winH);
      }
    },
    [extraBottomSpace]
  );

  const scheduleEnsure = useCallback(
    (node) => {
      clearTimers();
      timersRef.current = [
        setTimeout(() => ensureVisible(node), 80),
        setTimeout(() => ensureVisible(node), 220),
      ];
    },
    [clearTimers, ensureVisible]
  );

  const registerFocus = useCallback(
    (node) => {
      activeInputRef.current = node;
      scheduleEnsure(node);
    },
    [scheduleEnsure]
  );

  useEffect(() => {
    if (keyboardVisible && activeInputRef.current) {
      scheduleEnsure(activeInputRef.current);
    }
  }, [keyboardVisible, keyboardHeight, keyboardTop, extraBottomSpace, scheduleEnsure]);

  const ctx = useMemo(() => ({ registerFocus }), [registerFocus]);

  const kbPaddingBottom = keyboardVisible
    ? Math.max(keyboardHeight + 100, 180) + extraBottomSpace
    : undefined;

  return (
    <FocusScrollContext.Provider value={ctx}>
      <ScrollView
        ref={scrollRef}
        style={style}
        keyboardShouldPersistTaps="handled"
        scrollEventThrottle={16}
        onScroll={(e) => {
          scrollYRef.current = e.nativeEvent.contentOffset.y;
          rest.onScroll?.(e);
        }}
        contentContainerStyle={[
          contentContainerStyle,
          kbPaddingBottom ? { paddingBottom: kbPaddingBottom } : null,
        ]}
        {...rest}
      >
        {children}
      </ScrollView>
    </FocusScrollContext.Provider>
  );
}

export function PressScale({
  onPress,
  onTouchEnd,
  disabled,
  style,
  containerStyle,
  accessibilityLabel,
  scaleTo = 0.97,
  children,
}) {
  const scale = useRef(new Animated.Value(1)).current;

  const handlePressIn = () => {
    if (disabled) return;
    Animated.timing(scale, {
      toValue: scaleTo,
      duration: motionDuration(MOTION.fast),
      easing: MOTION.easeOut,
      useNativeDriver: true,
    }).start();
  };

  const handlePressOut = () => {
    Animated.timing(scale, {
      toValue: 1,
      duration: motionDuration(MOTION.fast),
      easing: MOTION.easeOut,
      useNativeDriver: true,
    }).start();
  };

  return (
    <Animated.View style={[containerStyle, { transform: [{ scale }] }]}>
      <Pressable
        accessibilityLabel={accessibilityLabel}
        onPress={onPress}
        onTouchEnd={onTouchEnd}
        onPressIn={handlePressIn}
        onPressOut={handlePressOut}
        disabled={disabled}
        style={style}
      >
        {children}
      </Pressable>
    </Animated.View>
  );
}

export function SegmentedTabs({
  options,
  value,
  onChange,
  height = 40,
  fontSize = SIZE.body,
  style,
}) {
  const { colors } = useTheme();
  const [width, setWidth] = useState(0);
  const slideX = useRef(new Animated.Value(0)).current;
  const initialized = useRef(false);

  const normalized = options.map((opt) =>
    typeof opt === 'string' ? { value: opt, label: opt } : opt
  );
  const activeIndex = Math.max(
    0,
    normalized.findIndex((o) => o.value === value)
  );
  const tabWidth = normalized.length ? width / normalized.length : 0;

  useEffect(() => {
    if (tabWidth <= 0) return;
    const target = activeIndex * tabWidth;
    if (!initialized.current) {
      slideX.setValue(target);
      initialized.current = true;
      return;
    }
    Animated.timing(slideX, {
      toValue: target,
      duration: motionDuration(MOTION.fast),
      easing: MOTION.easeInOut,
      useNativeDriver: true,
    }).start();
  }, [activeIndex, tabWidth, slideX]);

  return (
    <View
      onLayout={(e) => setWidth(e.nativeEvent.layout.width)}
      style={[
        {
          flexDirection: 'row',
          borderBottomWidth: 1,
          borderBottomColor: colors.border,
          position: 'relative',
        },
        style,
      ]}
    >
      {normalized.map((opt) => {
        const active = opt.value === value;
        return (
          <Pressable
            key={opt.label}
            onPress={() => onChange(opt.value)}
            style={{
              flex: 1,
              height,
              alignItems: 'center',
              justifyContent: 'center',
              borderBottomWidth: tabWidth <= 0 && active ? 2 : 0,
              borderBottomColor: colors.accent,
            }}
          >
            <Text
              numberOfLines={1}
              style={{
                fontFamily: FONT.medium,
                fontSize,
                color: active ? colors.text : colors.muted,
              }}
            >
              {opt.label}
            </Text>
          </Pressable>
        );
      })}
      {tabWidth > 0 ? (
        <Animated.View
          pointerEvents="none"
          style={{
            position: 'absolute',
            left: 0,
            bottom: -1,
            width: tabWidth,
            height: 2,
            borderRadius: 1,
            backgroundColor: colors.accent,
            transform: [{ translateX: slideX }],
          }}
        />
      ) : null}
    </View>
  );
}

export function SlideView({
  transitionKey,
  direction = 0,
  duration = MOTION.open,
  style,
  children,
}) {
  const anim = useRef(new Animated.Value(1)).current;
  const firstRenderRef = useRef(true);

  useLayoutEffect(() => {
    if (firstRenderRef.current) {
      firstRenderRef.current = false;
      return;
    }
    anim.setValue(0);
    Animated.timing(anim, {
      toValue: 1,
      duration: motionDuration(duration),
      easing: MOTION.easeOut,
      useNativeDriver: true,
    }).start();
  }, [transitionKey, duration, anim]);

  const translateX = anim.interpolate({
    inputRange: [0, 1],
    outputRange: [direction >= 0 ? 28 : -28, 0],
  });

  return (
    <Animated.View
      style={[
        style,
        {
          opacity: anim,
          transform: direction ? [{ translateX }] : [],
        },
      ]}
    >
      {children}
    </Animated.View>
  );
}

export function BottomSheet({ visible, onClose, maxHeight = '86%', children }) {
  const { colors } = useTheme();
  const [mounted, setMounted] = useState(visible);
  const mountedRef = useRef(visible);
  const backdrop = useRef(new Animated.Value(visible ? 1 : 0)).current;
  const slide = useRef(new Animated.Value(visible ? 1 : 0)).current;
  const { keyboardHeight } = useKeyboardHeight();

  useEffect(() => {
    if (visible) {
      mountedRef.current = true;
      setMounted(true);
      backdrop.setValue(0);
      slide.setValue(0);
      Animated.parallel([
        Animated.timing(backdrop, {
          toValue: 1,
          duration: motionDuration(MOTION.open),
          easing: MOTION.easeOut,
          useNativeDriver: true,
        }),
        Animated.timing(slide, {
          toValue: 1,
          duration: motionDuration(MOTION.open),
          easing: MOTION.easeOut,
          useNativeDriver: true,
        }),
      ]).start();
    } else if (mountedRef.current) {
      Animated.parallel([
        Animated.timing(backdrop, {
          toValue: 0,
          duration: motionDuration(MOTION.close),
          easing: MOTION.easeIn,
          useNativeDriver: true,
        }),
        Animated.timing(slide, {
          toValue: 0,
          duration: motionDuration(MOTION.close),
          easing: MOTION.easeIn,
          useNativeDriver: true,
        }),
      ]).start(({ finished }) => {
        if (finished) {
          mountedRef.current = false;
          setMounted(false);
        }
      });
    }
  }, [visible, backdrop, slide]);

  if (!mounted) return null;

  const translateY = slide.interpolate({
    inputRange: [0, 1],
    outputRange: [280, 0],
  });

  return (
    <Modal visible={mounted} transparent animationType="none" onRequestClose={onClose}>
      <View
        style={{
          flex: 1,
          justifyContent: 'flex-end',
          paddingBottom: keyboardHeight,
        }}
      >
        <Animated.View
          style={{
            position: 'absolute',
            top: 0,
            left: 0,
            right: 0,
            bottom: 0,
            backgroundColor: colors.overlay,
            opacity: backdrop,
          }}
        >
          <Pressable style={{ flex: 1 }} onPress={onClose} />
        </Animated.View>

        <Animated.View
          style={{
            backgroundColor: colors.card,
            borderTopLeftRadius: RADIUS.card,
            borderTopRightRadius: RADIUS.card,
            borderTopWidth: 1,
            borderColor: colors.border,
            paddingHorizontal: 18,
            paddingTop: 10,
            paddingBottom: 22,
            maxHeight,
            transform: [{ translateY }],
          }}
        >
          <View
            style={{
              width: 40,
              height: 4,
              borderRadius: 2,
              backgroundColor: colors.border,
              alignSelf: 'center',
              marginBottom: 12,
            }}
          />
          {children}
        </Animated.View>
      </View>
    </Modal>
  );
}

export function CenterModal({ visible, onClose, padding = 18, children }) {
  const { colors } = useTheme();
  const [mounted, setMounted] = useState(visible);
  const mountedRef = useRef(visible);
  const anim = useRef(new Animated.Value(visible ? 1 : 0)).current;
  const { keyboardHeight } = useKeyboardHeight();

  useEffect(() => {
    if (visible) {
      mountedRef.current = true;
      setMounted(true);
      anim.setValue(0);
      Animated.timing(anim, {
        toValue: 1,
        duration: motionDuration(MOTION.open),
        easing: MOTION.easeOut,
        useNativeDriver: true,
      }).start();
    } else if (mountedRef.current) {
      Animated.timing(anim, {
        toValue: 0,
        duration: motionDuration(MOTION.close),
        easing: MOTION.easeIn,
        useNativeDriver: true,
      }).start(({ finished }) => {
        if (finished) {
          mountedRef.current = false;
          setMounted(false);
        }
      });
    }
  }, [visible, anim]);

  if (!mounted) return null;

  const scale = anim.interpolate({
    inputRange: [0, 1],
    outputRange: [0.94, 1],
  });

  return (
    <Modal visible={mounted} transparent animationType="none" onRequestClose={onClose}>
      <View
        style={{
          flex: 1,
          justifyContent: 'center',
          padding,
          paddingBottom: padding + keyboardHeight,
        }}
      >
        <Animated.View
          style={{
            position: 'absolute',
            top: 0,
            left: 0,
            right: 0,
            bottom: 0,
            backgroundColor: colors.overlay,
            opacity: anim,
          }}
        >
          <Pressable style={{ flex: 1 }} onPress={onClose} />
        </Animated.View>

        <Animated.View style={{ opacity: anim, transform: [{ scale }] }}>
          {children}
        </Animated.View>
      </View>
    </Modal>
  );
}

export function Button({
  title,
  onPress,
  quiet,
  danger,
  disabled,
  icon,
  style,
  textStyle,
  compact,
  medium,
}) {
  const { colors, styles } = useTheme();
  const isPrimaryDisabled = disabled && !quiet && !danger;
  const iconColor = isPrimaryDisabled
    ? colors.accentDisabledText
    : danger
    ? colors.dangerText
    : quiet
    ? colors.text
    : colors.accentText;
  const iconSize = compact ? 14 : 15;

  return (
    <PressScale
      onPress={onPress}
      disabled={disabled}
      style={({ pressed }) => [
        styles.btn,
        compact && { height: BTN_SMALL, paddingHorizontal: 14 },
        quiet && styles.btnQuiet,
        danger && styles.btnDanger,
        isPrimaryDisabled && {
          backgroundColor: colors.accentDisabledBg,
          borderWidth: 1,
          borderColor: colors.accentDisabledBorder,
        },
        disabled && !isPrimaryDisabled && { opacity: 0.48 },
        pressed && !disabled && { opacity: 0.88 },
        style,
      ]}
    >
      {icon ? <Feather name={icon} size={iconSize} color={iconColor} /> : null}
      {title ? (
        <Text
          numberOfLines={1}
          style={[
            styles.btnText,
            compact && { fontSize: SIZE.small },
            quiet && styles.btnQuietText,
            danger && styles.btnDangerText,
            isPrimaryDisabled && { color: colors.accentDisabledText },
            textStyle,
          ]}
        >
          {title}
        </Text>
      ) : null}
    </PressScale>
  );
}

export function IconButton({
  icon,
  onPress,
  disabled,
  active,
  danger,
  accessibilityLabel,
  style,
  compact,
}) {
  const { colors } = useTheme();
  const size = compact ? BTN_SMALL : BTN_HEIGHT;
  return (
    <PressScale
      accessibilityLabel={accessibilityLabel}
      onPress={onPress}
      disabled={disabled}
      scaleTo={0.93}
      style={({ pressed }) => [
        {
          width: size,
          height: size,
          borderRadius: RADIUS.pill,
          backgroundColor: danger
            ? colors.dangerBg
            : active
            ? colors.accentSoft
            : colors.cardAlt,
          borderWidth: 1,
          borderColor: danger
            ? colors.dangerBorder
            : active
            ? colors.accentBorder
            : colors.border,
          alignItems: 'center',
          justifyContent: 'center',
          opacity: disabled ? 0.38 : pressed ? 0.86 : 1,
        },
        style,
      ]}
    >
      <Feather
        name={icon}
        size={17}
        color={danger ? colors.dangerText : active ? colors.accent : colors.text}
      />
    </PressScale>
  );
}

let suggestHook = null;
export function registerSuggestHook(fn) {
  suggestHook = fn;
}

export function getCharCountdown(length, limit) {
  if (!limit || limit <= 0) return null;
  const remaining = limit - (length || 0);
  const threshold = Math.max(10, Math.ceil(limit * 0.2));
  if (remaining > threshold) return null;
  return {
    remaining,
    text: String(remaining),
    isOver: remaining < 0,
    isZero: remaining === 0,
  };
}

export function CharCountdown({ length, limit, style }) {
  const { colors, isDark } = useTheme();
  const info = getCharCountdown(length, limit);
  if (!info) return null;
  const warnColor = isDark ? '#F5B82E' : '#B45309';
  return (
    <Text
      style={[
        {
          fontFamily: FONT.medium,
          fontSize: SIZE.small,
          color: info.isOver || info.isZero ? colors.dangerText : warnColor,
        },
        style,
      ]}
    >
      {info.text}
    </Text>
  );
}

export function Field({
  label,
  value,
  onChangeText,
  style,
  suggest = false,
  charLimit,
  onFocus,
  onBlur,
  onSelectionChange,
  ...rest
}) {
  const { colors, styles } = useTheme();
  const inputRef = useRef(null);
  const focusScroll = useContext(FocusScrollContext);
  const effectiveLimit = charLimit ?? rest.maxLength;
  const currentLen = (value || '').length;
  const countdown = getCharCountdown(currentLen, effectiveLimit);
  const isMultiline = !!rest.multiline;

  const suggestBindings =
    suggest && suggestHook
      ? suggestHook({ value, onChangeText, onFocus, onBlur, onSelectionChange })
      : null;

  const handleFocus = (e) => {
    focusScroll?.registerFocus(inputRef.current);
    if (suggestBindings) {
      suggestBindings.onFocus(e, {
        node: inputRef.current,
        style: [styles.input, style],
        multiline: rest.multiline,
      });
    } else {
      onFocus?.(e);
    }
  };

  return (
    <View>
      {label || (isMultiline && countdown) ? (
        <View
          style={{
            flexDirection: 'row',
            alignItems: 'center',
            justifyContent: 'space-between',
            marginBottom: 4,
          }}
        >
          {label ? <Text style={[styles.muted, { marginBottom: 0 }]}>{label}</Text> : <View />}
          {isMultiline && countdown ? (
            <CharCountdown length={currentLen} limit={effectiveLimit} />
          ) : null}
        </View>
      ) : null}

      <View style={{ position: 'relative', justifyContent: 'center' }}>
        <TextInput
          ref={inputRef}
          value={suggestBindings ? undefined : value}
          onChangeText={suggestBindings ? suggestBindings.onChangeText : onChangeText}
          onFocus={handleFocus}
          onBlur={suggestBindings ? suggestBindings.onBlur : onBlur}
          onSelectionChange={
            suggestBindings ? suggestBindings.onSelectionChange : onSelectionChange
          }
          placeholderTextColor={colors.muted}
          style={[
            styles.input,
            !isMultiline && { height: BTN_HEIGHT, paddingVertical: 0 },
            !isMultiline && countdown ? { paddingRight: 44 } : null,
            style,
          ]}
          {...rest}
        >
          {suggestBindings ? suggestBindings.content : null}
        </TextInput>

        {!isMultiline && countdown ? (
          <View
            pointerEvents="none"
            style={{
              position: 'absolute',
              right: 12,
              top: 0,
              bottom: 10,
              justifyContent: 'center',
            }}
          >
            <CharCountdown length={currentLen} limit={effectiveLimit} />
          </View>
        ) : null}
      </View>
    </View>
  );
}

export function Section({ title, children, start, action }) {
  const { colors, styles } = useTheme();
  const [open, setOpen] = useState(!!start);
  const toggle = () => {
    easeLayout();
    setOpen((v) => !v);
  };
  const openSection = () => {
    if (!open) {
      easeLayout();
      setOpen(true);
    }
  };
  return (
    <View
      style={{
        borderTopWidth: 1,
        borderColor: colors.border,
        paddingVertical: 10,
      }}
    >
      <View
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 8,
        }}
      >
        <Pressable
          onPress={toggle}
          style={{
            flex: 1,
            flexDirection: 'row',
            alignItems: 'center',
            justifyContent: 'space-between',
            paddingVertical: 4,
          }}
        >
          <Text style={styles.medium}>{title}</Text>
          <Feather
            name={open ? 'minus' : 'plus'}
            size={16}
            color={open ? colors.accent : colors.muted}
          />
        </Pressable>
        {typeof action === 'function' ? action({ open, openSection }) : action || null}
      </View>
      {open ? <View style={{ marginTop: 10 }}>{children}</View> : null}
    </View>
  );
}

let dialogListener = null;
let toastListener = null;

function inferToastTone(title = '', message = '') {
  const txt = `${title} ${message}`.toLowerCase();
  if (
    /(fail|invalid|error|missing|needed|required|cannot|can't|could not|limit|no image|check message|permission|already)/.test(
      txt
    )
  ) {
    return 'error';
  }
  if (/(saved|sent|updated|applied|fetched|synced|success|copied)/.test(txt)) {
    return 'success';
  }
  return 'info';
}

export function showToast(title, message = '', tone = 'auto', action = null) {
  if (!toastListener) return;
  const resolvedTone = tone === 'auto' ? inferToastTone(title, message) : tone;
  const msgLen = (message || '').length;
  const extraMs = msgLen > 0 ? Math.min(2000, Math.round(msgLen * 28)) : 0;
  const duration = 2000 + extraMs;
  toastListener({
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    title: title || '',
    message: message || '',
    tone: resolvedTone,
    duration,
    action: action && action.label && typeof action.onPress === 'function' ? action : null,
  });
}

export function showAlert(title, message = '', buttons = null) {
  const hasDecisions = Array.isArray(buttons) && buttons.length > 0;
  if (!hasDecisions) {
    showToast(title, message, 'auto');
    return;
  }
  if (dialogListener) {
    dialogListener({
      title: title || '',
      message: message || '',
      buttons,
    });
  }
}

export function AppDialogHost() {
  const { colors, styles, isDark } = useTheme();
  const insets = useSafeAreaInsets();
  const [dialog, setDialog] = useState(null);
  const [toast, setToast] = useState(null);
  const toastAnim = useRef(new Animated.Value(0)).current;
  const toastTimerRef = useRef(null);

  const hideToast = useCallback(() => {
    if (toastTimerRef.current) {
      clearTimeout(toastTimerRef.current);
      toastTimerRef.current = null;
    }
    Animated.timing(toastAnim, {
      toValue: 0,
      duration: 180,
      easing: TOAST_EASE_IN_OUT,
      useNativeDriver: true,
    }).start(({ finished }) => {
      if (finished) setToast(null);
    });
  }, [toastAnim]);

  useEffect(() => {
    dialogListener = (next) => setDialog(next);
    toastListener = (next) => {
      if (toastTimerRef.current) {
        clearTimeout(toastTimerRef.current);
        toastTimerRef.current = null;
      }
      setToast(next);
      toastAnim.stopAnimation();
      toastAnim.setValue(0);
      Animated.timing(toastAnim, {
        toValue: 1,
        duration: 200,
        easing: TOAST_EASE_OUT,
        useNativeDriver: true,
      }).start();
      toastTimerRef.current = setTimeout(() => {
        hideToast();
      }, next.duration || 3000);
    };
    return () => {
      if (dialogListener) dialogListener = null;
      if (toastListener) toastListener = null;
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    };
  }, [toastAnim, hideToast]);

  const dismiss = () => {
    const cancelBtn = dialog?.buttons?.find((b) => b.style === 'cancel');
    setDialog(null);
    if (cancelBtn?.onPress) cancelBtn.onPress();
  };

  const handlePress = (btn) => {
    setDialog(null);
    if (btn?.onPress) {
      setTimeout(() => btn.onPress(), 20);
    }
  };

  const btns = dialog?.buttons || [];

  const toastTone = toast?.tone || 'info';
  const toastBorder =
    toastTone === 'error'
      ? colors.dangerBorder
      : toastTone === 'success'
      ? colors.accentBorder
      : colors.border;
  const toastIconName =
    toastTone === 'error'
      ? 'alert-circle'
      : toastTone === 'success'
      ? 'check-circle'
      : 'info';
  const toastIconColor =
    toastTone === 'error'
      ? colors.dangerText
      : toastTone === 'success'
      ? colors.accent
      : colors.muted;

  const toastTranslateY = toastAnim.interpolate({
    inputRange: [0, 1],
    outputRange: [-18, 0],
  });
  const toastScale = toastAnim.interpolate({
    inputRange: [0, 1],
    outputRange: [0.96, 1],
  });

  return (
    <>
      {toast ? (
        <View
          pointerEvents="box-none"
          style={{
            position: 'absolute',
            top: Math.max(insets.top, 24) + 10,
            left: 16,
            right: 16,
            zIndex: 9999,
            elevation: 16,
            alignItems: 'center',
          }}
        >
          <Animated.View
            pointerEvents={toast.action ? 'box-none' : 'none'}
            style={{
              width: '100%',
              maxWidth: 420,
              opacity: toastAnim,
              transform: [{ translateY: toastTranslateY }, { scale: toastScale }],
            }}
          >
            <View
              pointerEvents={toast.action ? 'auto' : 'none'}
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                gap: 10,
                backgroundColor: colors.toastBg,
                borderWidth: 1,
                borderColor: toastBorder,
                borderRadius: RADIUS.card,
                paddingHorizontal: 14,
                paddingVertical: 11,
                shadowColor: '#000',
                shadowOpacity: isDark ? 0.4 : 0.14,
                shadowRadius: 12,
                shadowOffset: { width: 0, height: 6 },
                elevation: 10,
              }}
            >
              <Feather name={toastIconName} size={17} color={toastIconColor} />
              <View style={{ flex: 1 }}>
                {toast.title ? (
                  <Text
                    style={[
                      styles.medium,
                      {
                        color: toastTone === 'error' ? colors.dangerText : colors.text,
                      },
                    ]}
                  >
                    {toast.title}
                  </Text>
                ) : null}
                {toast.message ? (
                  <Text
                    style={[
                      styles.small,
                      {
                        color: colors.muted,
                        marginTop: toast.title ? 2 : 0,
                        lineHeight: 17,
                      },
                    ]}
                  >
                    {toast.message}
                  </Text>
                ) : null}
              </View>
              {toast.action ? (
                <Pressable
                  onPress={() => {
                    const fn = toast.action?.onPress;
                    hideToast();
                    if (fn) fn();
                  }}
                  style={({ pressed }) => ({
                    height: 30,
                    paddingHorizontal: 12,
                    borderRadius: RADIUS.pill,
                    backgroundColor: colors.accentSoft,
                    borderWidth: 1,
                    borderColor: colors.accentBorder,
                    alignItems: 'center',
                    justifyContent: 'center',
                    opacity: pressed ? 0.8 : 1,
                  })}
                >
                  <Text style={[styles.smallMedium, { color: colors.accent }]}>
                    {toast.action.label}
                  </Text>
                </Pressable>
              ) : null}
            </View>
          </Animated.View>
        </View>
      ) : null}

      <CenterModal visible={!!dialog} onClose={dismiss} padding={22}>
        {dialog ? (
          <View
            style={{
              backgroundColor: colors.card,
              borderRadius: RADIUS.card,
              borderWidth: 1,
              borderColor: colors.border,
              overflow: 'hidden',
            }}
          >
            <View style={{ padding: 18 }}>
              {dialog.title ? (
                <Text style={[styles.title, { marginBottom: dialog.message ? 8 : 0 }]}>
                  {dialog.title}
                </Text>
              ) : null}
              {dialog.message ? (
                <Text style={[styles.text, { color: colors.muted, lineHeight: 20 }]}>
                  {dialog.message}
                </Text>
              ) : null}
            </View>

            <View style={styles.divider} />

            <View
              style={{
                flexDirection: btns.length > 2 ? 'column' : 'row',
                padding: 12,
                gap: 8,
              }}
            >
              {btns.map((btn, idx) => {
                const isCancel = btn.style === 'cancel';
                const isDestructive = btn.style === 'destructive';
                const isPrimary =
                  !isCancel &&
                  !isDestructive &&
                  (btns.length === 1 || idx === btns.length - 1);
                return (
                  <View
                    key={`${btn.text || 'btn'}-${idx}`}
                    style={btns.length <= 2 ? { flex: 1 } : null}
                  >
                    <Button
                      quiet={!isPrimary && !isDestructive}
                      danger={isDestructive}
                      title={btn.text || 'OK'}
                      onPress={() => handlePress(btn)}
                    />
                  </View>
                );
              })}
            </View>
          </View>
        ) : null}
      </CenterModal>
    </>
  );
}

export function AvatarBadge({ uri, fallback, icon, size = 28, accent = false }) {
  const { colors } = useTheme();
  const valid = typeof uri === 'string' && /^https?:\/\/\S+$/.test(uri.trim());
  if (valid) {
    return (
      <Image
        source={{ uri: uri.trim() }}
        style={{ width: size, height: size, borderRadius: size / 2 }}
      />
    );
  }
  return (
    <View
      style={{
        width: size,
        height: size,
        borderRadius: size / 2,
        backgroundColor: accent ? colors.accentSoft : colors.cardAlt,
        borderWidth: 1,
        borderColor: accent ? colors.accentBorder : colors.border,
        alignItems: 'center',
        justifyContent: 'center',
      }}
    >
      {icon ? (
        <Feather
          name={icon}
          size={Math.round(size * 0.5)}
          color={accent ? colors.accent : colors.muted}
        />
      ) : (
        <Text
          style={{
            fontFamily: FONT.medium,
            fontSize: SIZE.small,
            color: accent ? colors.accent : colors.text,
          }}
        >
          {(fallback || '?')[0].toUpperCase()}
        </Text>
      )}
    </View>
  );
}

// Small rounded action. With no label it renders as a round icon button.
export function Pill({ label, icon, tone = 'neutral', onPress, accessibilityLabel }) {
  const { colors, styles } = useTheme();
  const look = {
    neutral: [colors.cardAlt, colors.border, colors.muted],
    accent: [colors.accentSoft, colors.accentBorder, colors.accent],
    danger: [colors.dangerBg, colors.dangerBorder, colors.dangerText],
  }[tone];
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      onPress={onPress}
      hitSlop={6}
      style={{
        height: BTN_SMALL,
        minWidth: BTN_SMALL,
        paddingHorizontal: label ? 12 : 0,
        borderRadius: RADIUS.pill,
        backgroundColor: look[0],
        borderWidth: 1,
        borderColor: look[1],
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        gap: 4,
      }}
    >
      {icon ? <Feather name={icon} size={14} color={look[2]} /> : null}
      {label ? (
        <Text style={[styles.smallMedium, { color: look[2] }]}>{label}</Text>
      ) : null}
    </Pressable>
  );
}
