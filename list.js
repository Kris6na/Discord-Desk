import { useState } from 'react';
import { View, Text, Pressable } from 'react-native';
import { Feather } from '@expo/vector-icons';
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
        backgroundColor: open ? c.cardOpen : c.card,
        borderWidth: 1,
        borderColor: open ? c.accent : c.border,
        borderLeftWidth: 4,
        borderLeftColor: item.color ? '#' + item.color : open ? c.accent : c.border,
        borderRadius: 10,
        padding: 10,
        marginTop: 8,
      }}
    >
      <View
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 6,
        }}
      >
        <Pressable
          onPress={() => setOpen(!open)}
          style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: 6, paddingVertical: 4 }}
        >
          <Feather
            name={open ? 'chevron-down' : 'chevron-right'}
            size={15}
            color={open ? c.accent : c.muted}
          />
          <Text numberOfLines={1} style={[s.heading, { flex: 1 }]}>
            {title}
          </Text>
        </Pressable>

        {/* Discohook-style compact header icons */}
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 2 }}>
          {actions.map(([iconName, label, go, off]) => (
            <Pressable
              key={label}
              accessibilityLabel={label}
              onPress={go}
              disabled={off}
              style={{
                padding: 6,
                borderRadius: 6,
                opacity: off ? 0.28 : 1,
              }}
            >
              <Feather name={iconName} size={15} color={c.text} />
            </Pressable>
          ))}
        </View>
      </View>

      {open ? <View style={{ marginTop: 8 }}>{children}</View> : null}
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
              ['arrow-up', 'Move up', () => move(i, i - 1), !i],
              ['arrow-down', 'Move down', () => move(i, i + 1), i === items.length - 1],
              ['copy', 'Duplicate', () => duplicate(i), items.length >= max],
              ['trash-2', 'Delete', () => onChange(items.filter((_, n) => n !== i)), false],
            ]}
          >
            {render(item, (k, v) =>
              onChange(items.map((x, n) => (n === i ? { ...x, [k]: v } : x)))
            )}
          </Card>
        );
      })}
      {items.length < max ? (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 8 }}>
          {adds.map(([title, from]) => (
            <Button key={title} compact quiet title={`Add ${title}`} onPress={() => add(from)} />
          ))}
        </View>
      ) : null}
    </View>
  );
}
