import {
  useState,
  useEffect,
  useLayoutEffect,
  useRef,
  useContext,
  createContext,
  useCallback,
  useMemo,
  useSyncExternalStore,
} from 'react';
import {
  View,
  Text,
  TextInput,
  Pressable,
  Animated,
  ScrollView,
  Image,
  Dimensions,
  Keyboard,
  Platform,
} from 'react-native';
import { Feather } from '@expo/vector-icons';
import {
  useTheme,
  useKeyboardHeight,
  easeLayout,
  motionDuration,
  MOTION,
  RADIUS,
  FONT,
  SIZE,
  BTN_HEIGHT,
  BTN_MEDIUM,
  BTN_SMALL,
} from './theme';

export {
  BTN_HEIGHT,
  BTN_MEDIUM,
  BTN_SMALL,
  RADIUS,
  DARK_COLORS,
  LIGHT_COLORS,
  c,
  applyPalette,
  FONT,
  fonts,
  SIZE,
  createStyles,
  s,
  applyStyles,
  ThemeProvider,
  useTheme,
  motionDuration,
  MOTION,
  easeLayout,
  useKeyboardHeight,
} from './theme';

export {
  BottomSheet,
  CenterModal,
  ActionSheetMenu,
  showToast,
  showAlert,
  AppDialogHost,
} from './dialogs';

// Subscription-based active-field store so only the 1 tapped field re-renders
const ActiveFieldContext = createContext(null);

function createActiveFieldStore() {
  let activeId = null;
  let lastActivateAt = 0;
  const listeners = new Set();
  const notify = () => {
    listeners.forEach((fn) => fn());
  };
  return {
    getActiveId: () => activeId,
    getLastActivateAt: () => lastActivateAt,
    subscribe: (fn) => {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    activate: (id) => {
      lastActivateAt = Date.now();
      if (activeId === id) return;
      activeId = id;
      notify();
    },
    deactivate: (id) => {
      if (id !== undefined && activeId !== id) return;
      if (activeId === null) return;
      activeId = null;
      notify();
    },
    dismiss: () => {
      TextInput.State.currentlyFocusedInput()?.blur();
      Keyboard.dismiss();
      if (activeId !== null) {
        activeId = null;
        notify();
      }
    },
  };
}

export function ActiveFieldProvider({ children }) {
  const storeRef = useRef(null);
  if (!storeRef.current) {
    storeRef.current = createActiveFieldStore();
  }
  const store = storeRef.current;

  // Exiting keyboard on Android (e.g. Back button) also exits tap-to-edit mode and removes cursor
  useEffect(() => {
    const sub = Keyboard.addListener('keyboardDidHide', () => {
      if (Date.now() - store.getLastActivateAt() < 300) return;
      TextInput.State.currentlyFocusedInput()?.blur();
      store.deactivate();
    });
    return () => sub.remove();
  }, [store]);

  return (
    <ActiveFieldContext.Provider value={store}>
      {children}
    </ActiveFieldContext.Provider>
  );
}

export function useActiveField() {
  return useContext(ActiveFieldContext);
}

const noopSubscribe = () => () => {};
const alwaysTrue = () => true;

export function useIsFieldActive(fieldId, tapToEdit = false) {
  const store = useContext(ActiveFieldContext);
  const subscribe = tapToEdit && store ? store.subscribe : noopSubscribe;
  const getSnapshot =
    tapToEdit && store ? () => store.getActiveId() === fieldId : alwaysTrue;
  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
}

export function dismissFocusedInput(activeField = null) {
  TextInput.State.currentlyFocusedInput()?.blur();
  Keyboard.dismiss();
  activeField?.deactivate?.();
}

export function ScreenHeader({ title, onBack, right = null }) {
  const { colors, styles } = useTheme();
  const activeField = useActiveField();
  return (
    <Pressable
      accessible={false}
      focusable={false}
      onPress={() => dismissFocusedInput(activeField)}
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
            onPress={() => {
              dismissFocusedInput(activeField);
              onBack();
            }}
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
    </Pressable>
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

export const FocusScrollContext = createContext(null);

const focusScrollListeners = new Set();
export function subscribeFocusScroll(fn) {
  focusScrollListeners.add(fn);
  return () => focusScrollListeners.delete(fn);
}
function notifyFocusScroll() {
  if (!focusScrollListeners.size) return;
  focusScrollListeners.forEach((fn) => fn());
}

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
  const tapStartRef = useRef(null);
  const timersRef = useRef([]);
  const activeField = useActiveField();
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
      if (!node || node !== activeInputRef.current || !node.measureInWindow || !scrollRef.current) {
        return;
      }
      const measureInput = (scrollTop, scrollBottom) => {
        if (node !== activeInputRef.current) return;
        node.measureInWindow((_x, y, _w, h) => {
          if (node !== activeInputRef.current) return;
          if (typeof y !== 'number' || typeof h !== 'number' || h <= 0) return;
          if (_x < -1000) return; // field on a tab that is moved off screen
          const winH = Dimensions.get('window').height;
          const kbH = kbHeightRef.current;
          const kbTop =
            kbTopRef.current > 0
              ? kbTopRef.current
              : kbH > 0
              ? winH - kbH
              : winH;
          const visibleBottom =
            Math.min(scrollBottom, kbTop) - extraBottomSpace - 24;
          const visibleTop = Math.max(scrollTop + 12, 96);

          // For tall multiline fields already visible on screen, let native cursor handling keep position
          if (h > 160) {
            const overlapsViewport = y < visibleBottom - 24 && y + h > visibleTop + 24;
            if (overlapsViewport) return;
            if (y >= visibleBottom - 24) {
              const delta = Math.min(y + 100 - visibleBottom, Math.max(0, y - visibleTop));
              if (delta > 4) {
                scrollRef.current?.scrollTo({
                  y: Math.max(0, scrollYRef.current + delta),
                  animated: true,
                });
              }
            }
            return;
          }

          const inputBottom = y + h;
          if (inputBottom > visibleBottom) {
            const delta = Math.min(inputBottom - visibleBottom, Math.max(0, y - visibleTop));
            if (delta > 4) {
              scrollRef.current?.scrollTo({
                y: Math.max(0, scrollYRef.current + delta),
                animated: true,
              });
            }
          } else if (y + Math.min(h, 60) < visibleTop) {
            const delta = visibleTop - y;
            if (delta > 4) {
              scrollRef.current?.scrollTo({
                y: Math.max(0, scrollYRef.current - delta),
                animated: true,
              });
            }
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
        setTimeout(() => ensureVisible(node), 120),
        setTimeout(() => ensureVisible(node), 260),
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

  const clearFocus = useCallback(
    (node) => {
      if (node !== undefined && activeInputRef.current !== node) return;
      activeInputRef.current = null;
      clearTimers();
    },
    [clearTimers]
  );

  useEffect(() => {
    if (keyboardVisible && activeInputRef.current) {
      scheduleEnsure(activeInputRef.current);
    }
  }, [keyboardVisible, keyboardHeight, keyboardTop, extraBottomSpace, scheduleEnsure]);

  const ctx = useMemo(() => ({ registerFocus, clearFocus }), [registerFocus, clearFocus]);

  const kbPaddingBottom = keyboardVisible
    ? Platform.OS === 'ios'
      ? Math.max(keyboardHeight + 100, 180) + extraBottomSpace
      : 80 + extraBottomSpace
    : undefined;

  const hasActiveInput = useCallback(
    () =>
      Boolean(
        activeField?.getActiveId?.() ||
          activeInputRef.current ||
          TextInput.State.currentlyFocusedInput?.()
      ),
    [activeField]
  );

  const syncScrollY = (e) => {
    const y = e?.nativeEvent?.contentOffset?.y;
    if (typeof y === 'number') scrollYRef.current = y;
  };

  return (
    <FocusScrollContext.Provider value={ctx}>
      <ScrollView
        ref={scrollRef}
        {...rest}
        style={style}
        keyboardShouldPersistTaps="handled"
        scrollEventThrottle={64}
        onScroll={(e) => {
          syncScrollY(e);
          notifyFocusScroll();
          rest.onScroll?.(e);
        }}
        onScrollEndDrag={(e) => {
          syncScrollY(e);
          rest.onScrollEndDrag?.(e);
        }}
        onMomentumScrollEnd={(e) => {
          syncScrollY(e);
          rest.onMomentumScrollEnd?.(e);
        }}
        onContentSizeChange={(w, h) => {
          notifyFocusScroll();
          rest.onContentSizeChange?.(w, h);
        }}
        contentContainerStyle={[
          contentContainerStyle,
          { flexGrow: 1 },
          kbPaddingBottom ? { paddingBottom: kbPaddingBottom } : null,
        ]}
      >
        <View
          accessible={false}
          focusable={false}
          style={{ flexGrow: 1 }}
          onStartShouldSetResponder={(e) => {
            if (!hasActiveInput()) return false;
            if (activeInputRef.current && e.target === activeInputRef.current) return false;
            return true;
          }}
          onMoveShouldSetResponder={() => false}
          onResponderTerminationRequest={() => true}
          onResponderGrant={(e) => {
            tapStartRef.current = {
              x: e.nativeEvent.pageX,
              y: e.nativeEvent.pageY,
            };
          }}
          onResponderRelease={(e) => {
            const start = tapStartRef.current;
            tapStartRef.current = null;
            if (!start) return;
            const dx = Math.abs((e.nativeEvent.pageX ?? start.x) - start.x);
            const dy = Math.abs((e.nativeEvent.pageY ?? start.y) - start.y);
            if (dx < 10 && dy < 10) {
              clearFocus();
              dismissFocusedInput(activeField);
            }
          }}
          onResponderTerminate={() => {
            tapStartRef.current = null;
          }}
        >
          {children}
        </View>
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

let suggestPreviewHook = null;
export function registerSuggestPreviewHook(fn) {
  suggestPreviewHook = fn;
}

export function useReadableSuggestPreview(value, enabled = true) {
  if (!suggestPreviewHook) return value || '';
  return suggestPreviewHook(value, enabled);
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

// `always` is for the long text boxes, which show the room left from the first character
export function CharCountdown({ length, limit, style, always }) {
  const { colors, isDark } = useTheme();
  const near = getCharCountdown(length, limit);
  const info = near || (always ? { text: String(limit - (length || 0)) } : null);
  if (!info) return null;
  const warnColor = isDark ? '#F5B82E' : '#B45309';
  return (
    <Text
      style={[
        {
          fontFamily: FONT.regular,
          fontSize: SIZE.small,
          color: info.isOver || info.isZero ? colors.dangerText : near ? warnColor : colors.muted,
        },
        style,
      ]}
    >
      {always ? `${info.text} characters left` : info.text}
    </Text>
  );
}

function ActiveFieldInput({
  value,
  onChangeText,
  style,
  suggest,
  isMultiline,
  countdown,
  tapToEdit,
  onDeactivate,
  onFocus,
  onBlur,
  onSelectionChange,
  onLayout,
  ...rest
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

  const handleLayout = (e) => {
    onLayout?.(e);
    if (tapToEdit && !didFocusRef.current && e.nativeEvent.layout.height > 0) {
      didFocusRef.current = true;
      focusRafRef.current = requestAnimationFrame(() => {
        focusRafRef.current = null;
        inputRef.current?.focus();
      });
    }
  };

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

  const handleBlur = (e) => {
    focusScroll?.clearFocus?.(inputRef.current);
    if (suggestBindings) {
      suggestBindings.onBlur(e);
    } else {
      onBlur?.(e);
    }
    if (tapToEdit) onDeactivate?.();
  };

  return (
    <TextInput
      ref={inputRef}
      value={suggestBindings ? undefined : value}
      onChangeText={suggestBindings ? suggestBindings.onChangeText : onChangeText}
      onFocus={handleFocus}
      onBlur={handleBlur}
      onLayout={handleLayout}
      onSelectionChange={
        suggestBindings ? suggestBindings.onSelectionChange : onSelectionChange
      }
      placeholderTextColor={colors.muted}
      style={[
        styles.input,
        !isMultiline && { height: BTN_HEIGHT, paddingVertical: 0 },
        !isMultiline && countdown ? { paddingRight: 44 } : null,
        tapToEdit && { borderColor: colors.accentBorder },
        style,
      ]}
      {...rest}
    >
      {suggestBindings ? suggestBindings.content : null}
    </TextInput>
  );
}

function IdleFieldDisplay({
  value,
  placeholder,
  style,
  suggest,
  isMultiline,
  countdown,
  editable = true,
  onActivate,
}) {
  const { colors, styles } = useTheme();
  const preview = useReadableSuggestPreview(value, !!suggest);
  const hasValue = Boolean(value);

  return (
    <Pressable
      focusable={false}
      disabled={editable === false}
      onPress={onActivate}
      style={[
        styles.input,
        !isMultiline
          ? { height: BTN_HEIGHT, paddingVertical: 0, justifyContent: 'center' }
          : { minHeight: BTN_HEIGHT, paddingVertical: 10 },
        !isMultiline && countdown ? { paddingRight: 44 } : null,
        style,
      ]}
    >
      <Text
        numberOfLines={isMultiline ? undefined : 1}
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

export function Field({
  label,
  value,
  onChangeText,
  style,
  suggest = false,
  tapToEdit = false,
  charLimit,
  onFocus,
  onBlur,
  onSelectionChange,
  ...rest
}) {
  const { styles } = useTheme();
  const activeField = useActiveField();
  const fieldIdRef = useRef(`fld-${Math.random().toString(36).slice(2, 10)}`);
  const isEditing = useIsFieldActive(fieldIdRef.current, tapToEdit);

  const effectiveLimit = charLimit ?? rest.maxLength;
  const currentLen = (value || '').length;
  const countdown = getCharCountdown(currentLen, effectiveLimit);
  const isMultiline = !!rest.multiline;

  const handleActivate = useCallback(() => {
    activeField?.activate(fieldIdRef.current);
  }, [activeField]);

  const handleDeactivate = useCallback(() => {
    activeField?.deactivate(fieldIdRef.current);
  }, [activeField]);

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
        {isEditing ? (
          <ActiveFieldInput
            value={value}
            onChangeText={onChangeText}
            style={style}
            suggest={suggest}
            isMultiline={isMultiline}
            countdown={countdown}
            tapToEdit={tapToEdit}
            onDeactivate={handleDeactivate}
            onFocus={onFocus}
            onBlur={onBlur}
            onSelectionChange={onSelectionChange}
            {...rest}
          />
        ) : (
          <IdleFieldDisplay
            value={value}
            placeholder={rest.placeholder}
            style={style}
            suggest={suggest}
            isMultiline={isMultiline}
            countdown={countdown}
            editable={rest.editable}
            onActivate={handleActivate}
          />
        )}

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
  const activeField = useActiveField();
  const [open, setOpen] = useState(!!start);
  const toggle = () => {
    dismissFocusedInput(activeField);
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
