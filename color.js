import { View, Text, Pressable } from 'react-native';
import { s, c, fonts } from './ui';

const valid = (v) => /^[0-9a-f]{6}$/i.test(v || '');

export default function ColorField({ value, onChange, onOpenWindow }) {
  return (
    <View style={{ marginBottom: 4 }}>
      <Text style={s.muted}>Accent color</Text>
      <Pressable
        onPress={() =>
          onOpenWindow?.({
            name: 'colorPicker',
            params: { value, onChange },
          })
        }
        style={[s.input, { flexDirection: 'row', alignItems: 'center', gap: 10 }]}
      >
        <View
          style={{
            width: 22,
            height: 22,
            borderRadius: 6,
            backgroundColor: valid(value) ? '#' + value : 'transparent',
            borderWidth: 1,
            borderColor: c.muted,
          }}
        />
        <Text style={[s.text, valid(value) && { fontFamily: fonts.mono }]}>
          {value ? '#' + value : 'Pick a color'}
        </Text>
      </Pressable>
    </View>
  );
}
