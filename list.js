import { useState } from 'react';
import { View, Text, Pressable } from 'react-native';
import { Button, s, c } from './ui';

const uid = () => `${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;

function cloneItem(obj) {
  const copy = { ...obj, id: uid() };
  if (Array.isArray(obj.fields)) {
    copy.fields = obj.fields.map((field) => ({ ...field, id: uid() }));
  }
  if (Array.isArray(obj.blocks)) {
    copy.blocks = obj.blocks.map(cloneItem);
  }
  return copy;
}

function Card({ item, title, actions, children }) {
  const [open, setOpen] = useState(true);
  return (
    <View
      style={{
        backgroundColor: '#1A202A',
        borderLeftWidth: 4,
        borderLeftColor: item.color ? '#' + item.color : '#35404F',
        borderRadius: 10,
        padding: 10,
        marginTop: 10,
      }}
    >
      <View style={{ flexDirection: 'row', alignItems: 'center' }}>
        <Pressable onPress={() => setOpen(!open)} style={{ flex: 1, paddingVertical: 8 }}>
          <Text numberOfLines={1} style={s.text}>
            {open ? '⌄' : '›'}  {title}
          </Text>
        </Pressable>
        {actions.map(([icon, label, go, off]) => (
          <Pressable
            key={label}
            accessibilityLabel={label}
            onPress={go}
            disabled={off}
            style={{ padding: 9, opacity: off ? 0.25 : 1 }}
          >
            <Text style={{ color: c.text, fontSize: 18 }}>{icon}</Text>
          </Pressable>
        ))}
      </View>
      {open && children}
    </View>
  );
}

export default function List({ items, onChange, name, adds, max, render }) {
  const add = (from) => onChange([...items, cloneItem(from)]);
  const duplicate = (i) => {
    const next = [...items];
    next.splice(i + 1, 0, cloneItem(items[i]));
    onChange(next);
  };
  const move = (i, to) => {
    const n = [...items];
    [n[i], n[to]] = [n[to], n[i]];
    onChange(n);
  };

  return (
    <View>
      {items.map((item, i) => {
        const hint = item.title || item.name || item.text;
        return (
          <Card
            key={item.id}
            item={item}
            title={`${item.kind || name} ${i + 1}${hint ? ' — ' + hint : ''}`}
            actions={[
              ['↑', 'Move up', () => move(i, i - 1), !i],
              ['↓', 'Move down', () => move(i, i + 1), i === items.length - 1],
              ['⧉', 'Duplicate', () => duplicate(i), items.length >= max],
              ['✕', 'Remove', () => onChange(items.filter((_, n) => n !== i))],
            ]}
          >
            {render(item, (k, v) =>
              onChange(items.map((x, n) => (n === i ? { ...x, [k]: v } : x)))
            )}
          </Card>
        );
      })}
      {items.length < max && (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 8 }}>
          {adds.map(([title, from]) => (
            <Button key={title} title={`+ ${title}`} onPress={() => add(from)} />
          ))}
        </View>
      )}
    </View>
  );
}
