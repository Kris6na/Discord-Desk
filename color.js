import { useState, useRef, useMemo, useEffect } from 'react';
import {
  View,
  Text,
  Pressable,
  ScrollView,
  TextInput,
  PanResponder,
  Animated,
  Dimensions,
} from 'react-native';
import { Feather, MaterialCommunityIcons } from '@expo/vector-icons';
import {
  Button,
  CenterModal,
  SegmentedTabs,
  SlideView,
  useTheme,
  RADIUS,
  FONT,
  SIZE,
  BTN_HEIGHT,
  BTN_SMALL,
  MOTION,
  motionDuration,
} from './ui';

export const validHex = (v) => /^[0-9a-f]{6}$/i.test(v || '');

function hslToHex(h, sat, l) {
  const sNorm = sat / 100;
  const lNorm = l / 100;
  return [0, 8, 4]
    .map((n) => {
      const k = (n + h / 30) % 12;
      const v =
        lNorm -
        sNorm * Math.min(lNorm, 1 - lNorm) * Math.max(-1, Math.min(k - 3, 9 - k, 1));
      return Math.round(Math.max(0, Math.min(1, v)) * 255)
        .toString(16)
        .padStart(2, '0');
    })
    .join('')
    .toUpperCase();
}

function hexToHsl(hex) {
  if (!validHex(hex)) return { h: 172, s: 42, l: 51 };
  const r = parseInt(hex.slice(0, 2), 16) / 255;
  const g = parseInt(hex.slice(2, 4), 16) / 255;
  const b = parseInt(hex.slice(4, 6), 16) / 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  let h = 0;
  let sat = 0;
  if (max !== min) {
    const d = max - min;
    sat = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    if (max === r) h = ((g - b) / d + (g < b ? 6 : 0)) * 60;
    else if (max === g) h = ((b - r) / d + 2) * 60;
    else h = ((r - g) / d + 4) * 60;
  }
  return {
    h: Math.round(h) % 360,
    s: Math.round(sat * 100),
    l: Math.round(l * 100),
  };
}

const PRESET_GROUPS = [
  {
    label: 'Discord Brand',
    colors: ['5865F2', '57F287', 'FEE75C', 'EB459E', 'ED4245', 'FFFFFF', '23272A', '2EA08D'],
  },
  {
    label: 'Vivid Accents',
    colors: ['FF5C5C', 'FF8A3D', 'F5B82E', '4CD964', '2DD4BF', '3B82F6', '7C3AED', 'D946EF'],
  },
  {
    label: 'Soft Pastels',
    colors: ['A7F3D0', 'BBF7D0', 'FEF08A', 'FED7AA', 'C7D2FE', 'BAE6FD', 'E9D5FF', 'FBCFE8'],
  },
];

function ColorSwatch({ hex, selected, onPress }) {
  const { colors } = useTheme();
  const pop = useRef(new Animated.Value(1)).current;

  useEffect(() => {
    if (!selected) return;
    pop.setValue(0.86);
    Animated.timing(pop, {
      toValue: 1,
      duration: motionDuration(MOTION.fast),
      easing: MOTION.easeOut,
      useNativeDriver: true,
    }).start();
  }, [selected, pop]);

  return (
    <Animated.View style={{ transform: [{ scale: pop }] }}>
      <Pressable
        accessibilityLabel={`Color ${hex}`}
        onPress={onPress}
        style={{
          width: 34,
          height: 34,
          borderRadius: 17,
          backgroundColor: '#' + hex,
          borderWidth: selected ? 3 : 1,
          borderColor: selected ? colors.text : colors.border,
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        {selected ? (
          <View
            style={{
              width: 8,
              height: 8,
              borderRadius: 4,
              backgroundColor: hex === 'FFFFFF' || hex === 'FEF08A' ? '#0D1418' : '#FFFFFF',
            }}
          />
        ) : null}
      </Pressable>
    </Animated.View>
  );
}

function GradientSlider({ label, valueLabel, value, min, max, stops, onChange }) {
  const { colors, styles } = useTheme();
  const trackWidthRef = useRef(1);
  const trackXRef = useRef(0);
  const trackRef = useRef(null);
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;

  const panResponder = useMemo(() => {
    const emitFromPageX = (pageX) => {
      const w = Math.max(1, trackWidthRef.current);
      const rel = Math.max(0, Math.min(w, pageX - trackXRef.current));
      const ratio = rel / w;
      const next = Math.round(min + ratio * (max - min));
      onChangeRef.current?.(next);
    };

    return PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: () => true,
      onPanResponderGrant: (e) => {
        const pageX = e.nativeEvent.pageX;
        if (trackRef.current && trackRef.current.measureInWindow) {
          trackRef.current.measureInWindow((x, _y, width) => {
            if (width > 0) {
              trackXRef.current = x;
              trackWidthRef.current = width;
            }
            emitFromPageX(pageX);
          });
        } else {
          emitFromPageX(pageX);
        }
      },
      onPanResponderMove: (e) => {
        emitFromPageX(e.nativeEvent.pageX);
      },
    });
  }, [min, max]);

  const pct = ((value - min) / Math.max(1, max - min)) * 100;

  return (
    <View style={{ marginBottom: 14 }}>
      <View
        style={{
          flexDirection: 'row',
          justifyContent: 'space-between',
          alignItems: 'center',
          marginBottom: 6,
        }}
      >
        <Text style={[styles.muted, { marginBottom: 0 }]}>{label}</Text>
        <Text style={[styles.muted, { marginBottom: 0 }]}>{valueLabel}</Text>
      </View>

      <View
        ref={trackRef}
        onLayout={(e) => {
          trackWidthRef.current = e.nativeEvent.layout.width;
          if (trackRef.current && trackRef.current.measureInWindow) {
            trackRef.current.measureInWindow((x, _y, width) => {
              if (width > 0) {
                trackXRef.current = x;
                trackWidthRef.current = width;
              }
            });
          }
        }}
        {...panResponder.panHandlers}
        style={{
          height: 30,
          justifyContent: 'center',
        }}
      >
        <View
          style={{
            height: 12,
            borderRadius: 6,
            overflow: 'hidden',
            flexDirection: 'row',
            borderWidth: 1,
            borderColor: colors.border,
          }}
        >
          {stops.map((col, idx) => (
            <View key={idx} style={{ flex: 1, backgroundColor: col }} />
          ))}
        </View>

        <View
          pointerEvents="none"
          style={{
            position: 'absolute',
            left: `${pct}%`,
            marginLeft: -11,
            width: 22,
            height: 22,
            borderRadius: 11,
            backgroundColor: colors.card,
            borderWidth: 3,
            borderColor: colors.text,
          }}
        />
      </View>
    </View>
  );
}

const HUE_STOPS = Array.from({ length: 36 }, (_, i) => '#' + hslToHex(i * 10, 90, 52));

export function ColorPickerModal({ visible, value, onSelect, onClose }) {
  const { colors, styles } = useTheme();
  const [tab, setTab] = useState('Presets');
  const [draft, setDraft] = useState('');
  const [hsl, setHsl] = useState(() => hexToHsl(value));

  useEffect(() => {
    if (!visible) return;
    const clean = (value || '').replace('#', '').toUpperCase();
    setDraft(clean);
    setHsl(hexToHsl(clean));
    setTab('Presets');
  }, [visible, value]);

  const done = (v) => {
    onSelect(v);
    onClose();
  };

  const selectHex = (hex) => {
    const clean = hex.replace('#', '').toUpperCase();
    setDraft(clean);
    if (validHex(clean)) {
      setHsl(hexToHsl(clean));
    }
  };

  const updateHsl = (patch) => {
    setHsl((prev) => {
      const next = { ...prev, ...patch };
      setDraft(hslToHex(next.h, next.s, next.l));
      return next;
    });
  };

  const satStops = useMemo(
    () => Array.from({ length: 16 }, (_, i) => '#' + hslToHex(hsl.h, (i / 15) * 100, hsl.l)),
    [hsl.h, hsl.l]
  );
  const lightStops = useMemo(
    () => Array.from({ length: 16 }, (_, i) => '#' + hslToHex(hsl.h, hsl.s, (i / 15) * 100)),
    [hsl.h, hsl.s]
  );

  const hasValid = validHex(draft);
  const previewHex = hasValid ? '#' + draft : colors.border;

  return (
    <CenterModal visible={visible} onClose={onClose} padding={16}>
      <View
        style={{
          backgroundColor: colors.card,
          borderRadius: RADIUS.card,
          borderWidth: 1,
          borderColor: colors.border,
          padding: 16,
          maxHeight: Math.round(Dimensions.get('window').height * 0.86),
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
          <Text style={styles.title}>Choose Color</Text>
          <Pressable onPress={onClose} style={{ padding: 4 }}>
            <Feather name="x" size={20} color={colors.muted} />
          </Pressable>
        </View>

        <View
          style={{
            flexDirection: 'row',
            alignItems: 'center',
            gap: 10,
            backgroundColor: colors.cardAlt,
            borderWidth: 1,
            borderColor: colors.border,
            borderLeftWidth: 5,
            borderLeftColor: previewHex,
            borderRadius: RADIUS.field,
            padding: 10,
            marginBottom: 14,
          }}
        >
          <View
            style={{
              width: 32,
              height: 32,
              borderRadius: 8,
              backgroundColor: hasValid ? '#' + draft : 'transparent',
              borderWidth: 1,
              borderColor: colors.border,
            }}
          />
          <View
            style={{
              flex: 1,
              flexDirection: 'row',
              alignItems: 'center',
              backgroundColor: colors.card,
              borderWidth: 1,
              borderColor: draft && !hasValid ? colors.dangerBorder : colors.inputBorder,
              borderRadius: RADIUS.field,
              paddingHorizontal: 10,
              height: BTN_SMALL,
            }}
          >
            <Text style={[styles.text, { color: colors.muted, marginRight: 2 }]}>#</Text>
            <TextInput
              value={draft}
              onChangeText={(v) => selectHex(v.replace(/[^0-9a-f]/gi, '').slice(0, 6))}
              placeholder="4FB6A8"
              placeholderTextColor={colors.muted}
              autoCapitalize="characters"
              autoCorrect={false}
              maxLength={6}
              style={{
                flex: 1,
                fontFamily: FONT.regular,
                fontSize: SIZE.body,
                color: colors.text,
                paddingVertical: 0,
              }}
            />
          </View>
          <Pressable
            onPress={() => done('')}
            style={{
              height: BTN_SMALL,
              paddingHorizontal: 12,
              borderRadius: RADIUS.pill,
              backgroundColor: colors.card,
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
        </View>

        <SegmentedTabs
          options={['Presets', 'Custom']}
          value={tab}
          onChange={setTab}
          height={36}
          fontSize={SIZE.body}
          style={{ marginBottom: 14 }}
        />

        <ScrollView
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
          style={{ maxHeight: 280 }}
        >
          <SlideView transitionKey={tab} direction={0} duration={MOTION.open}>
            {tab === 'Presets' ? (
              <View>
                {PRESET_GROUPS.map((group) => (
                  <View key={group.label} style={{ marginBottom: 14 }}>
                    <Text style={[styles.muted, { marginBottom: 8 }]}>{group.label}</Text>
                    <View
                      style={{
                        flexDirection: 'row',
                        justifyContent: 'space-between',
                        gap: 6,
                      }}
                    >
                      {group.colors.map((hex) => (
                        <ColorSwatch
                          key={hex}
                          hex={hex}
                          selected={draft === hex}
                          onPress={() => selectHex(hex)}
                        />
                      ))}
                    </View>
                  </View>
                ))}
              </View>
            ) : (
              <View style={{ paddingTop: 4 }}>
                <GradientSlider
                  label="Hue"
                  valueLabel={`${hsl.h}°`}
                  value={hsl.h}
                  min={0}
                  max={360}
                  stops={HUE_STOPS}
                  onChange={(h) => updateHsl({ h })}
                />
                <GradientSlider
                  label="Saturation"
                  valueLabel={`${hsl.s}%`}
                  value={hsl.s}
                  min={0}
                  max={100}
                  stops={satStops}
                  onChange={(sat) => updateHsl({ s: sat })}
                />
                <GradientSlider
                  label="Lightness"
                  valueLabel={`${hsl.l}%`}
                  value={hsl.l}
                  min={0}
                  max={100}
                  stops={lightStops}
                  onChange={(l) => updateHsl({ l })}
                />
              </View>
            )}
          </SlideView>
        </ScrollView>

        <View style={{ flexDirection: 'row', gap: 10, marginTop: 12 }}>
          <View style={{ flex: 1 }}>
            <Button quiet title="Cancel" onPress={onClose} />
          </View>
          <View style={{ flex: 1 }}>
            <Button
              title="Apply color"
              disabled={!hasValid}
              onPress={() => done(draft)}
            />
          </View>
        </View>
      </View>
    </CenterModal>
  );
}

export default function ColorField({ value, onChange }) {
  const { colors, styles } = useTheme();
  const [open, setOpen] = useState(false);
  const hasColor = validHex(value);

  return (
    <View style={{ marginBottom: 10 }}>
      <Text style={styles.muted}>Color</Text>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
        <Pressable
          onPress={() => setOpen(true)}
          style={[
            styles.input,
            {
              flex: 1,
              height: BTN_HEIGHT,
              paddingVertical: 0,
              marginBottom: 0,
              flexDirection: 'row',
              alignItems: 'center',
              gap: 10,
            },
          ]}
        >
          <View
            style={{
              width: 22,
              height: 22,
              borderRadius: 6,
              backgroundColor: hasColor ? '#' + value : 'transparent',
              borderWidth: 1,
              borderColor: hasColor ? colors.border : colors.muted,
            }}
          />
          <Text style={hasColor ? styles.text : [styles.text, { color: colors.muted }]}>
            {hasColor ? '#' + value : 'Pick a color'}
          </Text>
        </Pressable>

        <Pressable
          accessibilityLabel="Open color picker"
          onPress={() => setOpen(true)}
          style={({ pressed }) => ({
            width: BTN_HEIGHT,
            height: BTN_HEIGHT,
            borderRadius: RADIUS.field,
            backgroundColor: pressed ? colors.hoverFill : colors.cardAlt,
            borderWidth: 1,
            borderColor: hasColor ? colors.accentBorder : colors.inputBorder,
            alignItems: 'center',
            justifyContent: 'center',
          })}
        >
          <MaterialCommunityIcons
            name="palette-outline"
            size={19}
            color={hasColor ? colors.accent : colors.muted}
          />
          {hasColor ? (
            <View
              style={{
                position: 'absolute',
                top: 6,
                right: 6,
                width: 8,
                height: 8,
                borderRadius: 4,
                backgroundColor: '#' + value,
                borderWidth: 1,
                borderColor: colors.card,
              }}
            />
          ) : null}
        </Pressable>
      </View>

      <ColorPickerModal
        visible={open}
        value={value}
        onSelect={onChange}
        onClose={() => setOpen(false)}
      />
    </View>
  );
}
