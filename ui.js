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

export const BTN_HEIGHT = 48; // main actions and menu tiles
export const BTN_SMALL = 38; // buttons inside menus, editors and toolbars

export const c = {
  bg: '#0E1216',
  card: '#161B22',
  cardAlt: '#1E252E',
  border: '#262E38',
  text: '#E6ECF3',
  muted: '#8E9BAE',
  accent: '#2EA08D',
  accentDark: '#163834',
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

// Strict 3-size typographic scale (Regular & Medium)
export const SIZE = {
  title: 18,
  body: 14,
  small: 12,
};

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

// Unified system UI motion scale (Material 3 / Android system timing)
export const MOTION = {
  fast: 150,
  open: 250,
  close: 200,
  normal: 250,
  easeOut: Easing.bezier(0.05, 0.7, 0.1, 1.0),
  easeIn: Easing.bezier(0.3, 0.0, 0.8, 0.15),
  easeInOut: Easing.bezier(0.2, 0.0, 0.0, 1.0),
};

// Dedicated toast curves (kept independent from system UI motion)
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
          // Visible bottom edge above both the keyboard and the ScrollView viewport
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

export const s = StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: c.bg,
  },
  title: {
    fontFamily: FONT.medium,
    fontSize: SIZE.title,
    color: c.text,
  },
  titleRegular: {
    fontFamily: FONT.regular,
    fontSize: SIZE.title,
    color: c.text,
  },
  text: {
    fontFamily: FONT.regular,
    fontSize: SIZE.body,
    color: c.text,
  },
  medium: {
    fontFamily: FONT.medium,
    fontSize: SIZE.body,
    color: c.text,
  },
  muted: {
    fontFamily: FONT.regular,
    fontSize: SIZE.small,
    color: c.muted,
    marginBottom: 4,
  },
  small: {
    fontFamily: FONT.regular,
    fontSize: SIZE.small,
    color: c.text,
  },
  smallMedium: {
    fontFamily: FONT.medium,
    fontSize: SIZE.small,
    color: c.text,
  },
  mono: {
    fontFamily: FONT.mono,
    fontSize: SIZE.small,
    color: c.text,
  },
  card: {
    backgroundColor: c.card,
    borderRadius: 16,
    padding: 14,
    marginBottom: 12,
  },
  divider: {
    height: 1,
    backgroundColor: c.border,
  },
  input: {
    fontFamily: FONT.regular,
    fontSize: SIZE.body,
    color: c.text,
    backgroundColor: c.cardAlt,
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 11,
    marginBottom: 10,
  },
  btn: {
    height: BTN_HEIGHT,
    borderRadius: 999,
    paddingHorizontal: 16,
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
    fontSize: SIZE.body,
    color: '#081210',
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
    borderRadius: 999,
    paddingHorizontal: 14,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  tileActive: {
    borderColor: c.accent,
    backgroundColor: '#132927',
  },
  tileDisabled: {
    opacity: 0.38,
  },
});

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
          borderBottomColor: c.border,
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
              borderBottomColor: c.accent,
            }}
          >
            <Text
              numberOfLines={1}
              style={{
                fontFamily: FONT.medium,
                fontSize,
                color: active ? c.text : c.muted,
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
            backgroundColor: c.accent,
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
            backgroundColor: '#000B',
            opacity: backdrop,
          }}
        >
          <Pressable style={{ flex: 1 }} onPress={onClose} />
        </Animated.View>

        <Animated.View
          style={{
            backgroundColor: c.card,
            borderTopLeftRadius: 20,
            borderTopRightRadius: 20,
            borderTopWidth: 1,
            borderColor: c.border,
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
              backgroundColor: c.border,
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
            backgroundColor: '#000B',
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
}) {
  const isPrimaryDisabled = disabled && !quiet && !danger;
  const iconColor = isPrimaryDisabled
    ? '#8FB5B0'
    : danger
    ? '#FF9E9E'
    : quiet
    ? c.text
    : '#081210';

  return (
    <PressScale
      onPress={onPress}
      disabled={disabled}
      style={({ pressed }) => [
        s.btn,
        compact && { height: BTN_SMALL, paddingHorizontal: 14 },
        quiet && s.btnQuiet,
        danger && s.btnDanger,
        isPrimaryDisabled && {
          backgroundColor: '#1B3A36',
          borderWidth: 1,
          borderColor: '#254C47',
        },
        disabled && !isPrimaryDisabled && { opacity: 0.48 },
        pressed && !disabled && { opacity: 0.88 },
        style,
      ]}
    >
      {icon ? <Feather name={icon} size={16} color={iconColor} /> : null}
      {title ? (
        <Text
          numberOfLines={1}
          style={[
            s.btnText,
            quiet && s.btnQuietText,
            danger && s.btnDangerText,
            isPrimaryDisabled && { color: '#8FB5B0' },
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
          borderRadius: 999,
          backgroundColor: danger ? c.dangerBg : active ? '#132927' : c.cardAlt,
          borderWidth: active || danger ? 1 : 0,
          borderColor: danger ? c.danger : active ? c.accent : 'transparent',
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
        color={danger ? '#FF9E9E' : active ? c.accent : c.text}
      />
    </PressScale>
  );
}

// Optional hook injected by suggestions.js to avoid circular imports
let suggestHook = null;
export function registerSuggestHook(fn) {
  suggestHook = fn;
}

export function Field({
  label,
  value,
  onChangeText,
  style,
  suggest = false,
  onFocus,
  onBlur,
  onSelectionChange,
  ...rest
}) {
  const inputRef = useRef(null);
  const focusScroll = useContext(FocusScrollContext);
  const suggestBindings = suggest && suggestHook
    ? suggestHook({ value, onChangeText, onFocus, onBlur, onSelectionChange })
    : null;

  const handleFocus = (e) => {
    focusScroll?.registerFocus(inputRef.current);
    if (suggestBindings) {
      suggestBindings.onFocus(e, {
        node: inputRef.current,
        style: [s.input, style],
        multiline: rest.multiline,
      });
    } else {
      onFocus?.(e);
    }
  };

  return (
    <View>
      {label ? <Text style={s.muted}>{label}</Text> : null}
      <TextInput
        ref={inputRef}
        value={suggestBindings ? undefined : value}
        onChangeText={suggestBindings ? suggestBindings.onChangeText : onChangeText}
        onFocus={handleFocus}
        onBlur={suggestBindings ? suggestBindings.onBlur : onBlur}
        onSelectionChange={
          suggestBindings ? suggestBindings.onSelectionChange : onSelectionChange
        }
        placeholderTextColor={c.muted}
        style={[s.input, style]}
        {...rest}
      >
        {suggestBindings ? suggestBindings.content : null}
      </TextInput>
    </View>
  );
}

export function Section({ title, children, start, action }) {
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
        borderColor: c.border,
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
          <Text style={s.medium}>{title}</Text>
          <Feather name={open ? 'minus' : 'plus'} size={16} color={open ? c.accent : c.muted} />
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

export function showToast(title, message = '', tone = 'auto') {
  if (!toastListener) return;
  const resolvedTone = tone === 'auto' ? inferToastTone(title, message) : tone;
  const textLen = (title || '').length + (message || '').length;
  const duration =
    resolvedTone === 'error' || textLen > 65 ? 3800 : 2800;
  toastListener({
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    title: title || '',
    message: message || '',
    tone: resolvedTone,
    duration,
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
      ? c.danger
      : toastTone === 'success'
      ? c.accent
      : c.border;
  const toastIconName =
    toastTone === 'error'
      ? 'alert-circle'
      : toastTone === 'success'
      ? 'check-circle'
      : 'info';
  const toastIconColor =
    toastTone === 'error'
      ? '#FF9E9E'
      : toastTone === 'success'
      ? c.accent
      : c.muted;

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
            style={{
              width: '100%',
              maxWidth: 420,
              opacity: toastAnim,
              transform: [{ translateY: toastTranslateY }, { scale: toastScale }],
            }}
          >
            <Pressable
              onPress={hideToast}
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                gap: 10,
                backgroundColor: '#1B222C',
                borderWidth: 1,
                borderColor: toastBorder,
                borderRadius: 14,
                paddingHorizontal: 14,
                paddingVertical: 11,
                shadowColor: '#000',
                shadowOpacity: 0.4,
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
                      s.medium,
                      {
                        color: toastTone === 'error' ? '#FFB4B4' : c.text,
                      },
                    ]}
                  >
                    {toast.title}
                  </Text>
                ) : null}
                {toast.message ? (
                  <Text
                    style={[
                      s.small,
                      {
                        color: c.muted,
                        marginTop: toast.title ? 2 : 0,
                        lineHeight: 17,
                      },
                    ]}
                  >
                    {toast.message}
                  </Text>
                ) : null}
              </View>
            </Pressable>
          </Animated.View>
        </View>
      ) : null}

      <CenterModal visible={!!dialog} onClose={dismiss} padding={22}>
        {dialog ? (
          <View
            style={{
              backgroundColor: c.card,
              borderRadius: 18,
              borderWidth: 1,
              borderColor: c.border,
              overflow: 'hidden',
            }}
          >
            <View style={{ padding: 18 }}>
              {dialog.title ? (
                <Text style={[s.title, { marginBottom: dialog.message ? 8 : 0 }]}>
                  {dialog.title}
                </Text>
              ) : null}
              {dialog.message ? (
                <Text style={[s.text, { color: c.muted, lineHeight: 20 }]}>
                  {dialog.message}
                </Text>
              ) : null}
            </View>

            <View style={s.divider} />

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
                  <View key={`${btn.text || 'btn'}-${idx}`} style={btns.length <= 2 ? { flex: 1 } : null}>
                    <Button
                      compact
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
        backgroundColor: accent ? '#132927' : c.cardAlt,
        alignItems: 'center',
        justifyContent: 'center',
      }}
    >
      {icon ? (
        <Feather name={icon} size={Math.round(size * 0.5)} color={accent ? c.accent : c.muted} />
      ) : (
        <Text
          style={{
            fontFamily: FONT.medium,
            fontSize: Math.round(size * 0.46),
            color: accent ? c.accent : c.text,
          }}
        >
          {(fallback || '?')[0].toUpperCase()}
        </Text>
      )}
    </View>
  );
}
