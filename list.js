import { useState } from 'react';
import { View, Text, Pressable, Modal, ScrollView } from 'react-native';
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

const KIND_ICONS = {
  Container: 'box',
  Text: 'align-left',
  Gallery: 'image',
  Buttons: 'link',
  Separator: 'minus',
  Embed: 'layers',
  Field: 'list',
};

function Card({ item, title, iconName, actions, children }) {
  const [open, setOpen] = useState(true);
  return (
    <View
      style={{
        backgroundColor: open ? c.cardAlt : c.card,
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
          style={{
            flex: 1,
            flexDirection: 'row',
            alignItems: 'center',
            gap: 6,
            paddingVertical: 4,
          }}
        >
          <Feather
            name={open ? 'chevron-down' : 'chevron-right'}
            size={15}
            color={open ? c.accent : c.muted}
          />
          {iconName ? (
            <Feather name={iconName} size={14} color={open ? c.accent : c.muted} />
          ) : null}
          <Text numberOfLines={1} style={[s.medium, { flex: 1 }]}>
            {title}
          </Text>
        </Pressable>

        {/* Compact header icons */}
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 2 }}>
          {actions.map(([actIcon, label, go, off]) => (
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
              <Feather
                name={actIcon}
                size={15}
                color={actIcon === 'trash-2' ? c.danger : c.text}
              />
            </Pressable>
          ))}
        </View>
      </View>

      {open ? <View style={{ marginTop: 8 }}>{children}</View> : null}
    </View>
  );
}

export default function List({
  items,
  onChange,
  name,
  adds,
  max,
  render,
  addMenuTitle,
  addButtonLabel,
}) {
  const [sheetOpen, setSheetOpen] = useState(false);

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

  const useSheet = adds.length > 1;

  return (
    <View>
      {items.map((item, i) => {
        const hint = item.title || item.name || item.text;
        const kindLabel = item.kind || name;
        const iconName = KIND_ICONS[item.kind] || KIND_ICONS[name] || null;
        return (
          <Card
            key={item.id}
            item={item}
            iconName={iconName}
            title={`${kindLabel} ${i + 1}${hint ? ' — ' + hint : ''}`}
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
        useSheet ? (
          <View style={{ marginTop: 10 }}>
            <Button
              compact
              quiet
              icon="plus"
              title={addButtonLabel || `Add ${name}`}
              onPress={() => setSheetOpen(true)}
            />
          </View>
        ) : (
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 10 }}>
            {adds.map(([title, from]) => (
              <Button
                key={title}
                compact
                quiet
                icon="plus"
                title={`Add ${title}`}
                onPress={() => add(from)}
              />
            ))}
          </View>
        )
      ) : null}

      {useSheet ? (
        <Modal
          visible={sheetOpen}
          transparent
          animationType="slide"
          onRequestClose={() => setSheetOpen(false)}
        >
          <View style={{ flex: 1, justifyContent: 'flex-end', backgroundColor: '#000B' }}>
            <Pressable style={{ flex: 1 }} onPress={() => setSheetOpen(false)} />
            <View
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
                maxHeight: '78%',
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
              <View
                style={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  marginBottom: 12,
                }}
              >
                <Text style={s.title}>{addMenuTitle || `Add ${name}`}</Text>
                <Pressable onPress={() => setSheetOpen(false)} style={{ padding: 4 }}>
                  <Feather name="x" size={20} color={c.muted} />
                </Pressable>
              </View>

              <ScrollView keyboardShouldPersistTaps="handled">
                {adds.map(([title, from, meta = {}]) => (
                  <Pressable
                    key={title}
                    onPress={() => {
                      add(from);
                      setSheetOpen(false);
                    }}
                    style={({ pressed }) => ({
                      flexDirection: 'row',
                      alignItems: 'center',
                      gap: 12,
                      padding: 12,
                      borderRadius: 12,
                      backgroundColor: c.bg,
                      borderWidth: 1,
                      borderColor: c.border,
                      marginBottom: 8,
                      opacity: pressed ? 0.8 : 1,
                    })}
                  >
                    <View
                      style={{
                        width: 38,
                        height: 38,
                        borderRadius: 10,
                        backgroundColor: '#19292D',
                        borderWidth: 1,
                        borderColor: c.accentDark,
                        alignItems: 'center',
                        justifyContent: 'center',
                      }}
                    >
                      <Feather name={meta.icon || 'plus'} size={18} color={c.accent} />
                    </View>
                    <View style={{ flex: 1 }}>
                      <Text style={s.medium}>{title}</Text>
                      {meta.desc ? (
                        <Text style={[s.muted, { marginBottom: 0 }]}>{meta.desc}</Text>
                      ) : null}
                    </View>
                    <Feather name="plus" size={16} color={c.muted} />
                  </Pressable>
                ))}
              </ScrollView>
            </View>
          </View>
        </Modal>
      ) : null}
    </View>
  );
}
