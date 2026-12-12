import { View, Text } from 'react-native';
import { Field, Button, s } from './ui';

export default function Boxes({ boxes, onChange }) {
  const edit = (i, key, v) => onChange(boxes.map((b, n) => (n === i ? { ...b, [key]: v } : b)));
  const add = (from = {}) => onChange([...boxes, { ...from, id: `${Date.now()}` }]);
  const up = (i) => { const next = [...boxes]; [next[i - 1], next[i]] = [next[i], next[i - 1]]; onChange(next); };
  return (
    <View>
      {boxes.map((b, i) => {
        const field = (key, label, extra) => <Field label={label} value={b[key] || ''} onChangeText={(v) => edit(i, key, v)} {...extra} />;
        const small = (title, onPress, disabled) => <View style={{ flex: 1 }}><Button quiet title={title} onPress={onPress} disabled={disabled} /></View>;
        return (
          <View key={b.id} style={{ borderTopWidth: 2, borderColor: '#2B3442', marginTop: 12, paddingTop: 12 }}>
            <Text style={s.text}>Container {i + 1}</Text>
            {field('title', 'Title (optional)', { autoCapitalize: 'sentences' })}
            {field('body', 'Text', { multiline: true, autoCapitalize: 'sentences' })}
            {field('color', 'Color (hex)', { placeholder: '4FB6A8' })}
            {field('images', 'Image URLs, one per line', { multiline: true })}
            {field('buttons', 'Link buttons, one per line', { multiline: true, placeholder: 'Read more | https://…' })}
            <View style={{ flexDirection: 'row', gap: 8 }}>
              {small('Move up', () => up(i), i === 0)}
              {small('Duplicate', () => add(b))}
              {small('Remove', () => onChange(boxes.filter((_, n) => n !== i)))}
            </View>
          </View>
        );
      })}
      <Button quiet title="+ Add container" onPress={() => add()} />
    </View>
  );
}
