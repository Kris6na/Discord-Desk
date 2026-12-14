import {
  useState,
  useEffect,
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
  Dimensions,
} from 'react-native';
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

// Strict 3-size typographic scale (Regular & Medium)
export const SIZE = {
  title: 18,
  body: 14,
  small: 12,
};

export const MOTION = {
  fast: 160,
  normal: 200,
  easeOut: Easing.out(Easing.cubic),
  easeInOut: Easing.inOut(Easing.cubic),
};

export function easeLayout(duration = 190) {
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
    borderWidth: 1,
    borderColor: c.border,
    borderRadius: 12,
    padding: 14,
    marginBottom: 12,
  },
  input: {
    fontFamily: FONT.regular,
    fontSize: SIZE.body,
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
    fontSize: SIZE.body,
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
      duration: 90,
      easing: MOTION.easeOut,
      useNativeDriver: true,
    }).start();
  };

  const handlePressOut = () => {
    Animated.spring(scale, {
      toValue: 1,
      friction: 8,
      tension: 260,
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
  height = 38,
  bg = c.card,
  radius = 12,
  innerRadius = 9,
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
  const innerWidth = Math.max(0, width - 6);
  const tabWidth = normalized.length ? innerWidth / normalized.length : 0;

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
      duration: MOTION.fast,
      easing: MOTION.easeOut,
      useNativeDriver: true,
    }).start();
  }, [activeIndex, tabWidth, slideX]);

  return (
    <View
      onLayout={(e) => setWidth(e.nativeEvent.layout.width)}
      style={[
        {
          flexDirection: 'row',
          backgroundColor: bg,
          borderRadius: radius,
          borderWidth: 1,
          borderColor: c.border,
          padding: 3,
          position: 'relative',
        },
        style,
      ]}
    >
      {tabWidth > 0 ? (
        <Animated.View
          pointerEvents="none"
          style={{
            position: 'absolute',
            left: 3,
            top: 3,
            bottom: 3,
            width: tabWidth,
            borderRadius: innerRadius,
            backgroundColor: c.accent,
            transform: [{ translateX: slideX }],
          }}
        />
      ) : null}
      {normalized.map((opt) => {
        const active = opt.value === value;
        return (
          <Pressable
            key={opt.label}
            onPress={() => onChange(opt.value)}
            style={{
              flex: 1,
              height,
              borderRadius: innerRadius,
              backgroundColor: tabWidth <= 0 && active ? c.accent : 'transparent',
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <Text
              numberOfLines={1}
              style={{
                fontFamily: FONT.medium,
                fontSize,
                color: active ? '#0D1418' : c.text,
              }}
            >
              {opt.label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

export function SlideView({
  transitionKey,
  direction = 0,
  duration = MOTION.normal,
  style,
  children,
}) {
  const anim = useRef(new Animated.Value(1)).current;
  const prevKeyRef = useRef(transitionKey);

  // Reset synchronously on key change to eliminate the 1-frame flash
  if (prevKeyRef.current !== transitionKey) {
    prevKeyRef.current = transitionKey;
    anim.setValue(0);
  }

  useEffect(() => {
    Animated.timing(anim, {
      toValue: 1,
      duration,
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
  const backdrop = useRef(new Animated.Value(0)).current;
  const slide = useRef(new Animated.Value(0)).current;
  const { keyboardHeight } = useKeyboardHeight();

  useEffect(() => {
    if (visible) {
      setMounted(true);
      backdrop.setValue(0);
      slide.setValue(0);
      Animated.parallel([
        Animated.timing(backdrop, {
          toValue: 1,
          duration: MOTION.fast,
          easing: MOTION.easeOut,
          useNativeDriver: true,
        }),
        Animated.timing(slide, {
          toValue: 1,
          duration: MOTION.normal,
          easing: MOTION.easeOut,
          useNativeDriver: true,
        }),
      ]).start();
    } else if (mounted) {
      Animated.parallel([
        Animated.timing(backdrop, {
          toValue: 0,
          duration: MOTION.fast,
          easing: MOTION.easeInOut,
          useNativeDriver: true,
        }),
        Animated.timing(slide, {
          toValue: 0,
          duration: MOTION.fast,
          easing: MOTION.easeInOut,
          useNativeDriver: true,
        }),
      ]).start(({ finished }) => {
        if (finished) setMounted(false);
      });
    }
  }, [visible, mounted, backdrop, slide]);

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
            borderLeftWidth: 1,
            borderRightWidth: 1,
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
  const anim = useRef(new Animated.Value(0)).current;
  const { keyboardHeight } = useKeyboardHeight();

  useEffect(() => {
    if (visible) {
      setMounted(true);
      anim.setValue(0);
      Animated.timing(anim, {
        toValue: 1,
        duration: MOTION.fast + 20,
        easing: MOTION.easeOut,
        useNativeDriver: true,
      }).start();
    } else if (mounted) {
      Animated.timing(anim, {
        toValue: 0,
        duration: MOTION.fast - 10,
        easing: MOTION.easeInOut,
        useNativeDriver: true,
      }).start(({ finished }) => {
        if (finished) setMounted(false);
      });
    }
  }, [visible, mounted, anim]);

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
  return (
    <PressScale
      onPress={onPress}
      disabled={disabled}
      style={({ pressed }) => [
        s.btn,
        compact && { height: BTN_SMALL },
        quiet && s.btnQuiet,
        danger && s.btnDanger,
        disabled && { opacity: 0.42 },
        pressed && !disabled && { opacity: 0.88 },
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
          borderRadius: 10,
          backgroundColor: danger ? c.dangerBg : active ? '#19292D' : c.card,
          borderWidth: 1,
          borderColor: danger ? c.danger : active ? c.accent : c.border,
          alignItems: 'center',
          justifyContent: 'center',
          opacity: disabled ? 0.38 : pressed ? 0.86 : 1,
        },
        style,
      ]}
    >
      <Feather
        name={icon}
        size={18}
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
    <View style={s.card}>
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
