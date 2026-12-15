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
import { Feather } from '@expo/vector-icons';
import {
  Button,
  CenterModal,
  SegmentedTabs,
  SlideView,
  s,
  c,
  FONT,
  SIZE,
  BTN_SMALL,
  MOTION,
  motionDuration,
} from './ui';

const validHex = (v) => /^[0-9a-f]{6}$/i.test(v || '');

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
          borderColor: selected ? c.text : '#FFFFFF22',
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
              backgroundColor: hex === 'FFFFFF' ? '#0D1418' : '#FFFFFF',
            }}
          />
        ) : null}
      </Pressable>
    </Animated.View>
  );
}

function GradientSlider({ label, valueLabel, value, min, max, stops, onChange }) {
  const trackWidthRef = useRef(1);
  const trackXRef = useRef(0);
  const trackRef = useRef(null);

  const clampRatio = (pageX) => {
    const w = Math.max(1, trackWidthRef.current);
    const rel = Math.max(0, Math.min(w, pageX - trackXRef.current));
    return rel / w;
  };

  const emitFromPageX = (pageX) => {
    const ratio = clampRatio(pageX);
    const next = Math.round(min + ratio * (max - min));
    onChange(next);
  };

  const panResponder = useMemo(
    () =>
      PanResponder.create({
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
      }),
    [min, max, onChange]
  );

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
        <Text style={[s.muted, { marginBottom: 0 }]}>{label}</Text>
        <Text style={[s.muted, { marginBottom: 0 }]}>{valueLabel}</Text>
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
            borderColor: c.border,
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
            backgroundColor: c.bg,
            borderWidth: 3,
            borderColor: c.text,
          }}
        />
      </View>
    </View>
  );
}

const HUE_STOPS = Array.from({ length: 36 }, (_, i) => '#' + hslToHex(i * 10, 90, 52));

export default function ColorField({ value, onChange }) {
  const [open, setOpen] = useState(false);
  const [tab, setTab] = useState('Presets');
  const [draft, setDraft] = useState('');
  const [hsl, setHsl] = useState(() => hexToHsl(value));

  const show = () => {
    const clean = (value || '').replace('#', '').toUpperCase();
    setDraft(clean);
    setHsl(hexToHsl(clean));
    setTab('Presets');
    setOpen(true);
  };

  const done = (v) => {
    onChange(v);
    setOpen(false);
  };

  const selectHex = (hex) => {
    const clean = hex.replace('#', '').toUpperCase();
    setDraft(clean);
    if (validHex(clean)) {
      setHsl(hexToHsl(clean));
    }
  };

  const updateHsl = (patch) => {
    const next = { ...hsl, ...patch };
    setHsl(next);
    setDraft(hslToHex(next.h, next.s, next.l));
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
  const previewHex = hasValid ? '#' + draft : c.border;

  return (
    <View style={{ marginBottom: 4 }}>
      <Text style={s.muted}>Color</Text>
      <Pressable
        onPress={show}
        style={[
          s.input,
          { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
        ]}
      >
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
          <View
            style={{
              width: 24,
              height: 24,
              borderRadius: 6,
              backgroundColor: validHex(value) ? '#' + value : 'transparent',
              borderWidth: 1,
              borderColor: validHex(value) ? c.border : c.muted,
            }}
          />
          <Text style={value ? s.text : [s.text, { color: c.muted }]}>
            {value ? '#' + value : 'Pick a color'}
          </Text>
        </View>
        <Feather name="chevron-right" size={16} color={c.muted} />
      </Pressable>

      <CenterModal visible={open} onClose={() => setOpen(false)} padding={16}>
        <View
          style={{
            backgroundColor: c.card,
            borderRadius: 18,
            borderWidth: 1,
            borderColor: c.border,
            padding: 16,
            maxHeight: Math.round(Dimensions.get('window').height * 0.86),
          }}
        >
        {/* Header */}
        <View
          style={{
            flexDirection: 'row',
            alignItems: 'center',
            justifyContent: 'space-between',
            marginBottom: 12,
          }}
        >
          <Text style={s.title}>Choose Color</Text>
          <Pressable onPress={() => setOpen(false)} style={{ padding: 4 }}>
            <Feather name="x" size={20} color={c.muted} />
          </Pressable>
        </View>

        {/* Live mini embed preview + Hex input + Clear */}
        <View
          style={{
            flexDirection: 'row',
            alignItems: 'center',
            gap: 10,
            backgroundColor: c.cardAlt,
            borderLeftWidth: 5,
            borderLeftColor: previewHex,
            borderRadius: 12,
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
              borderColor: c.border,
            }}
          />
          <View
            style={{
              flex: 1,
              flexDirection: 'row',
              alignItems: 'center',
              backgroundColor: c.card,
              borderWidth: draft && !hasValid ? 1 : 0,
              borderColor: c.danger,
              borderRadius: 10,
              paddingHorizontal: 10,
              height: BTN_SMALL,
            }}
          >
            <Text style={[s.text, { color: c.muted, marginRight: 2 }]}>#</Text>
            <TextInput
              value={draft}
              onChangeText={(v) => selectHex(v.replace(/[^0-9a-f]/gi, '').slice(0, 6))}
              placeholder="4FB6A8"
              placeholderTextColor={c.muted}
              autoCapitalize="characters"
              autoCorrect={false}
              maxLength={6}
              style={{
                flex: 1,
                fontFamily: FONT.regular,
                fontSize: SIZE.body,
                color: c.text,
                paddingVertical: 0,
              }}
            />
          </View>
          <Pressable
            onPress={() => done('')}
            style={{
              height: BTN_SMALL,
              paddingHorizontal: 10,
              borderRadius: 999,
              backgroundColor: c.cardAlt,
              flexDirection: 'row',
              alignItems: 'center',
              gap: 4,
            }}
          >
            <Feather name="x-circle" size={14} color={c.muted} />
            <Text style={[s.small, { color: c.text }]}>Clear</Text>
          </Pressable>
        </View>

        {/* Sliding Segmented Tab Switcher: Presets | Custom */}
        <SegmentedTabs
          options={['Presets', 'Custom']}
          value={tab}
          onChange={setTab}
          height={34}
          bg={c.bg}
          radius={10}
          innerRadius={8}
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
                    <Text style={[s.muted, { marginBottom: 8 }]}>{group.label}</Text>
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

        {/* Action buttons */}
        <View style={{ flexDirection: 'row', gap: 10, marginTop: 12 }}>
          <View style={{ flex: 1 }}>
            <Button quiet title="Cancel" onPress={() => setOpen(false)} />
          </View>
          <View style={{ flex: 1 }}>
            <Button
              title="Apply Color"
              disabled={!hasValid}
              onPress={() => done(draft)}
            />
          </View>
        </View>
        </View>
      </CenterModal>
    </View>
  );
}
