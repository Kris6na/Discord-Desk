import { useState } from 'react';
import { Modal, View, Text, Pressable, ScrollView } from 'react-native';
import { Field, Button, s, c, FONT } from './ui';

const toHex = (h, sat, l) =>
  [0, 8, 4]
    .map((n) => {
      const k = (n + h / 30) % 12;
      const v = l - sat * Math.min(l, 1 - l) * Math.max(-1, Math.min(k - 3, 9 - k, 1));
      return Math.round(v * 255).toString(16).padStart(2, '0');
    })
    .join('')
    .toUpperCase();

const discord = ['5865F2', '57F287', 'FEE75C', 'EB459E', 'ED4245', 'FFFFFF', '23272A', '4FB6A8'];
const grid = [0, 25, 45, 90, 140, 175, 200, 225, 265, 320].flatMap((h) =>
  [0.75, 0.62, 0.5, 0.38, 0.28].map((l) => toHex(h, 0.75, l))
);
const valid = (v) => /^[0-9a-f]{6}$/i.test(v || '');

export default function ColorField({ value, onChange }) {
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState('');

  const show = () => {
    setDraft(value || '');
    setOpen(true);
  };
  const done = (v) => {
    onChange(v);
    setOpen(false);
  };

  const swatch = (hex) => (
    <Pressable
      key={hex}
      accessibilityLabel={`Color ${hex}`}
      onPress={() => setDraft(hex)}
      style={{
        width: '18%',
        height: 36,
        borderRadius: 8,
        backgroundColor: '#' + hex,
        borderWidth: draft === hex ? 3 : 0,
        borderColor: c.text,
      }}
    />
  );

  const row = { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginBottom: 14 };

  return (
    <View>
      <Text style={s.muted}>Color</Text>
      <Pressable onPress={show} style={[s.input, { flexDirection: 'row', alignItems: 'center', gap: 10 }]}>
        <View
          style={{
            width: 24,
            height: 24,
            borderRadius: 6,
            backgroundColor: valid(value) ? '#' + value : 'transparent',
            borderWidth: 1,
            borderColor: c.muted,
          }}
        />
        <Text style={value ? [s.text, { fontFamily: FONT.mono }] : s.text}>
          {value ? '#' + value : 'Pick a color'}
        </Text>
      </Pressable>

      <Modal visible={open} transparent animationType="fade" onRequestClose={() => setOpen(false)}>
        <View style={{ flex: 1, justifyContent: 'center', padding: 20, backgroundColor: '#000A' }}>
          <View
            style={{
              backgroundColor: c.card,
              borderWidth: 1,
              borderColor: c.border,
              borderRadius: 16,
              padding: 16,
              maxHeight: '90%',
            }}
          >
            <ScrollView keyboardShouldPersistTaps="handled">
              <Text style={s.muted}>Discord colors</Text>
              <View style={row}>{discord.map(swatch)}</View>
              <View style={row}>{grid.map(swatch)}</View>
              <Field
                label="Hex code"
                value={draft}
                maxLength={7}
                style={{ fontFamily: FONT.mono }}
                onChangeText={(v) => setDraft(v.replace('#', '').toUpperCase())}
              />
              <View
                style={{
                  height: 32,
                  borderRadius: 8,
                  marginBottom: 8,
                  backgroundColor: valid(draft) ? '#' + draft : c.bg,
                  borderWidth: 1,
                  borderColor: c.border,
                }}
              />
              <View style={{ gap: 8 }}>
                <Button title="Use this color" disabled={!valid(draft)} onPress={() => done(draft)} />
                <Button quiet title="Clear color" onPress={() => done('')} />
                <Button quiet title="Cancel" onPress={() => setOpen(false)} />
              </View>
            </ScrollView>
          </View>
        </View>
      </Modal>
    </View>
  );
}
