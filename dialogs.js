import { useState, useEffect, useRef, useCallback } from 'react';
import { errorHint } from './errors';
import { View, Text, Pressable, Animated, Easing, Modal } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Feather } from '@expo/vector-icons';
import {
  useTheme,
  useKeyboardHeight,
  RADIUS,
  MOTION,
  motionDuration,
} from './theme';

const TOAST_EASE_OUT = Easing.out(Easing.cubic);
const TOAST_EASE_IN_OUT = Easing.inOut(Easing.cubic);

function BottomSheetBody({ visible, onClose, onExited, maxHeight, children }) {
  const { colors } = useTheme();
  const backdrop = useRef(new Animated.Value(0)).current;
  const slide = useRef(new Animated.Value(0)).current;
  const { keyboardHeight } = useKeyboardHeight();

  useEffect(() => {
    if (visible) {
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
    } else {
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
        if (finished) onExited?.();
      });
    }
  }, [visible, backdrop, slide, onExited]);

  const translateY = slide.interpolate({
    inputRange: [0, 1],
    outputRange: [280, 0],
  });

  return (
    <Modal visible transparent animationType="none" onRequestClose={onClose}>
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

export function BottomSheet({ visible, onClose, maxHeight = '86%', children }) {
  const [mounted, setMounted] = useState(!!visible);
  if (visible && !mounted) {
    setMounted(true);
  }
  const handleExited = useCallback(() => setMounted(false), []);
  if (!visible && !mounted) return null;
  return (
    <BottomSheetBody
      visible={!!visible}
      onClose={onClose}
      onExited={handleExited}
      maxHeight={maxHeight}
    >
      {children}
    </BottomSheetBody>
  );
}

function CenterModalBody({ visible, onClose, onExited, padding, children }) {
  const { colors } = useTheme();
  const anim = useRef(new Animated.Value(0)).current;
  const { keyboardHeight } = useKeyboardHeight();

  useEffect(() => {
    if (visible) {
      anim.setValue(0);
      Animated.timing(anim, {
        toValue: 1,
        duration: motionDuration(MOTION.open),
        easing: MOTION.easeOut,
        useNativeDriver: true,
      }).start();
    } else {
      Animated.timing(anim, {
        toValue: 0,
        duration: motionDuration(MOTION.close),
        easing: MOTION.easeIn,
        useNativeDriver: true,
      }).start(({ finished }) => {
        if (finished) onExited?.();
      });
    }
  }, [visible, anim, onExited]);

  const scale = anim.interpolate({
    inputRange: [0, 1],
    outputRange: [0.94, 1],
  });

  return (
    <Modal visible transparent animationType="none" onRequestClose={onClose}>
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

export function CenterModal({ visible, onClose, padding = 18, children }) {
  const [mounted, setMounted] = useState(!!visible);
  if (visible && !mounted) {
    setMounted(true);
  }
  const handleExited = useCallback(() => setMounted(false), []);
  if (!visible && !mounted) return null;
  return (
    <CenterModalBody
      visible={!!visible}
      onClose={onClose}
      onExited={handleExited}
      padding={padding}
    >
      {children}
    </CenterModalBody>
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
  if (resolvedTone === 'error') {
    const hint = errorHint(message);
    if (hint) message = `${message}\n${hint}`;
  }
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
                const quiet = !isPrimary && !isDestructive;
                return (
                  <View
                    key={`${btn.text || 'btn'}-${idx}`}
                    style={btns.length <= 2 ? { flex: 1 } : null}
                  >
                    <Pressable
                      onPress={() => handlePress(btn)}
                      style={({ pressed }) => [
                        styles.btn,
                        quiet && styles.btnQuiet,
                        isDestructive && styles.btnDanger,
                        pressed && { opacity: 0.88 },
                      ]}
                    >
                      <Text
                        numberOfLines={1}
                        style={[
                          styles.btnText,
                          quiet && styles.btnQuietText,
                          isDestructive && styles.btnDangerText,
                        ]}
                      >
                        {btn.text || 'OK'}
                      </Text>
                    </Pressable>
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

export function ActionSheetMenu({ visible, title, subtitle, actions = [], onClose }) {
  const { colors, styles } = useTheme();
  const list = (actions || []).filter(Boolean);
  return (
    <BottomSheet visible={visible} onClose={onClose}>
      {title ? (
        <View style={{ marginBottom: 12 }}>
          <Text numberOfLines={1} style={styles.title}>
            {title}
          </Text>
          {subtitle ? (
            <Text numberOfLines={1} style={[styles.muted, { marginTop: 2, marginBottom: 0 }]}>
              {subtitle}
            </Text>
          ) : null}
        </View>
      ) : null}

      <View
        style={{
          backgroundColor: colors.bg,
          borderRadius: RADIUS.field,
          borderWidth: 1,
          borderColor: colors.border,
          overflow: 'hidden',
        }}
      >
        {list.map((act, idx) => {
          const isDanger = act.tone === 'danger';
          const isAccent = act.tone === 'accent';
          const isDisabled = !!act.disabled;
          const textColor = isDanger
            ? colors.dangerText
            : isAccent
            ? colors.accent
            : colors.text;
          const iconColor = isDanger
            ? colors.dangerText
            : isAccent
            ? colors.accent
            : colors.muted;
          return (
            <Pressable
              key={act.key || act.label}
              disabled={isDisabled}
              onPress={() => {
                onClose?.();
                if (act.onPress) {
                  setTimeout(() => act.onPress(), 40);
                }
              }}
              style={({ pressed }) => ({
                minHeight: 48,
                paddingHorizontal: 14,
                paddingVertical: 12,
                borderTopWidth: idx === 0 ? 0 : 1,
                borderColor: colors.border,
                flexDirection: 'row',
                alignItems: 'center',
                gap: 12,
                backgroundColor: pressed && !isDisabled ? colors.cardAlt : 'transparent',
                opacity: isDisabled ? 0.38 : 1,
              })}
            >
              {act.icon ? <Feather name={act.icon} size={17} color={iconColor} /> : null}
              <Text numberOfLines={1} style={[styles.medium, { color: textColor, flex: 1 }]}>
                {act.label}
              </Text>
            </Pressable>
          );
        })}
      </View>
    </BottomSheet>
  );
}
