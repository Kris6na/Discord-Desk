import { useState, useRef, useEffect } from 'react';
import { View, Text, Pressable, ScrollView, Animated, Dimensions } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { Button, CenterModal, PressScale, easeLayout, MOTION, s, c } from './ui';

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
  const rot = useRef(new Animated.Value(1)).current;

  useEffect(() => {
    Animated.timing(rot, {
      toValue: open ? 1 : 0,
      duration: MOTION.fast,
      easing: MOTION.easeOut,
      useNativeDriver: true,
    }).start();
  }, [open, rot]);

  const rotate = rot.interpolate({
    inputRange: [0, 1],
    outputRange: ['0deg', '90deg'],
  });

  const toggle = () => {
    easeLayout();
    setOpen((v) => !v);
  };

  return (
    <View
      style={{
        backgroundColor: c.card,
        borderLeftWidth: 3,
        borderLeftColor: item.color ? '#' + item.color : open ? c.accent : c.border,
        borderRadius: 14,
        padding: 12,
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
          onPress={toggle}
          style={{
            flex: 1,
            flexDirection: 'row',
            alignItems: 'center',
            gap: 6,
            paddingVertical: 4,
          }}
        >
          <Animated.View style={{ transform: [{ rotate }] }}>
            <Feather
              name="chevron-right"
              size={15}
              color={open ? c.accent : c.muted}
            />
          </Animated.View>
          {iconName ? (
            <Feather
              name={iconName}
              size={14}
              color={open ? c.accent : c.muted}
            />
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
  addButtonIcon = 'plus',
  hideAdd = false,
}) {
  const [sheetOpen, setSheetOpen] = useState(false);

  const add = (from, skipAnim = false) => {
    if (!skipAnim) easeLayout();
    onChange([...items, cloneItem(from)]);
  };
  const duplicate = (i) => {
    easeLayout();
    const next = [...items];
    next.splice(i + 1, 0, cloneItem(items[i]));
    onChange(next);
  };
  const move = (i, to) => {
    easeLayout();
    const n = [...items];
    [n[i], n[to]] = [n[to], n[i]];
    onChange(n);
  };
  const remove = (i) => {
    easeLayout();
    onChange(items.filter((_, n) => n !== i));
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
              ['trash-2', 'Delete', () => remove(i), false],
            ]}
          >
            {render(item, (k, v) =>
              onChange(items.map((x, n) => (n === i ? { ...x, [k]: v } : x)))
            )}
          </Card>
        );
      })}

      {!hideAdd && items.length < max ? (
        useSheet ? (
          <View style={{ marginTop: items.length ? 10 : 0 }}>
            <Button
              compact
              quiet
              icon={addButtonIcon}
              title={addButtonLabel || `Add ${name}`}
              onPress={() => setSheetOpen(true)}
            />
          </View>
        ) : adds.length === 1 ? (
          <View style={{ marginTop: items.length ? 10 : 0 }}>
            <Button
              compact
              quiet
              icon={addButtonIcon}
              title={addButtonLabel || `Add ${adds[0][0]}`}
              onPress={() => add(adds[0][1])}
            />
          </View>
        ) : (
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 10 }}>
            {adds.map(([title, from]) => (
              <Button
                key={title}
                compact
                quiet
                icon={addButtonIcon}
                title={`Add ${title}`}
                onPress={() => add(from)}
              />
            ))}
          </View>
        )
      ) : null}

      {useSheet ? (
        <CenterModal
          visible={sheetOpen}
          onClose={() => setSheetOpen(false)}
          padding={16}
        >
          <View
            style={{
              backgroundColor: c.card,
              borderRadius: 18,
              borderWidth: 1,
              borderColor: c.border,
              padding: 16,
              maxHeight: Math.round(Dimensions.get('window').height * 0.82),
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
              <Text style={s.title}>{addMenuTitle || `Add ${name}`}</Text>
              <Pressable onPress={() => setSheetOpen(false)} style={{ padding: 6 }}>
                <Feather name="x" size={20} color={c.muted} />
              </Pressable>
            </View>

            <ScrollView keyboardShouldPersistTaps="handled">
              {adds.map(([title, from, meta = {}], idx) => (
                <Pressable
                  key={title}
                  onPress={() => {
                    setSheetOpen(false);
                    add(from, true);
                  }}
                  style={({ pressed }) => ({
                    flexDirection: 'row',
                    alignItems: 'center',
                    gap: 12,
                    padding: 12,
                    borderRadius: 12,
                    borderWidth: 1,
                    borderColor: c.border,
                    backgroundColor: pressed ? '#252E38' : c.cardAlt,
                    marginBottom: idx === adds.length - 1 ? 0 : 8,
                  })}
                >
                  <View
                    style={{
                      width: 38,
                      height: 38,
                      borderRadius: 10,
                      backgroundColor: '#132927',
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
        </CenterModal>
      ) : null}
    </View>
  );
}
