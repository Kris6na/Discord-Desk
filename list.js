import { useState, useRef, useEffect, useCallback, memo } from 'react';
import { View, Text, Pressable, ScrollView, Animated, Dimensions } from 'react-native';
import { Feather } from '@expo/vector-icons';
import {
  Button,
  CenterModal,
  useTheme,
  RADIUS,
  easeLayout,
  showToast,
  MOTION,
  motionDuration,
  useActiveField,
  dismissFocusedInput,
} from './ui';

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

export function HeaderIconButton({ label, onPress, disabled, active, style, children }) {
  const { colors } = useTheme();
  return (
    <Pressable
      accessibilityLabel={label}
      onPress={onPress}
      disabled={disabled}
      style={({ pressed }) => [
        {
          padding: 6,
          borderRadius: 8,
          borderWidth: 1,
          borderColor: active ? colors.accentBorder : 'transparent',
          backgroundColor: active
            ? colors.accentSoft
            : pressed && !disabled
            ? colors.hoverFill
            : 'transparent',
          alignItems: 'center',
          justifyContent: 'center',
        },
        style,
      ]}
    >
      {children}
    </Pressable>
  );
}

const CardItem = memo(function CardItem({
  item,
  index,
  total,
  max,
  name,
  render,
  renderHeaderActions,
  onUpdateById,
  onMoveById,
  onDuplicateById,
  onRemoveById,
}) {
  const { colors, styles } = useTheme();
  const activeField = useActiveField();
  const [open, setOpen] = useState(true);
  const rot = useRef(new Animated.Value(1)).current;
  const didMountRef = useRef(false);

  useEffect(() => {
    if (!didMountRef.current) {
      didMountRef.current = true;
      return;
    }
    Animated.timing(rot, {
      toValue: open ? 1 : 0,
      duration: motionDuration(MOTION.fast),
      easing: MOTION.easeInOut,
      useNativeDriver: true,
    }).start();
  }, [open, rot]);

  const rotate = rot.interpolate({
    inputRange: [0, 1],
    outputRange: ['0deg', '90deg'],
  });

  const toggle = () => {
    dismissFocusedInput(activeField);
    easeLayout();
    setOpen((v) => !v);
  };

  const put = useCallback(
    (k, v) => onUpdateById(item.id, k, v),
    [onUpdateById, item.id]
  );

  const hint = item.title || item.name || item.text;
  const kindLabel = item.kind || name;
  const iconName = KIND_ICONS[item.kind] || KIND_ICONS[name] || null;
  const title = `${kindLabel} ${index + 1}${hint ? ' — ' + hint : ''}`;

  const actions = [
    ['arrow-up', 'Move up', () => onMoveById(item.id, -1), index === 0],
    ['arrow-down', 'Move down', () => onMoveById(item.id, 1), index === total - 1],
    ['copy', 'Duplicate', () => onDuplicateById(item.id), total >= max],
    ['trash-2', 'Delete', () => onRemoveById(item.id), false],
  ];

  return (
    <View
      style={{
        backgroundColor: colors.card,
        borderWidth: 1,
        borderColor: colors.border,
        borderRadius: RADIUS.field,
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
          zIndex: 10,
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
              color={open ? colors.accent : colors.muted}
            />
          </Animated.View>
          {iconName ? (
            <Feather
              name={iconName}
              size={14}
              color={open ? colors.accent : colors.muted}
            />
          ) : null}
          <Text numberOfLines={1} style={[styles.medium, { flex: 1 }]}>
            {title}
          </Text>
        </Pressable>

        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 2 }}>
          {renderHeaderActions ? renderHeaderActions(item, put) : null}
          {actions.map(([actIcon, label, go, off]) => (
            <HeaderIconButton
              key={label}
              label={label}
              onPress={go}
              disabled={off}
              style={{ opacity: off ? 0.28 : 1 }}
            >
              <Feather
                name={actIcon}
                size={15}
                color={actIcon === 'trash-2' ? colors.danger : colors.text}
              />
            </HeaderIconButton>
          ))}
        </View>
      </View>

      {open ? <View style={{ marginTop: 8 }}>{render(item, put)}</View> : null}
    </View>
  );
});

export default function List({
  items,
  onChange,
  name,
  adds,
  max,
  render,
  renderHeaderActions,
  addMenuTitle,
  addButtonLabel,
  addButtonIcon = 'plus',
  compact = false,
  hideAdd = false,
}) {
  const { colors, styles } = useTheme();
  const activeField = useActiveField();
  const [sheetOpen, setSheetOpen] = useState(false);

  const itemsRef = useRef(items);
  itemsRef.current = items;
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;
  const nameRef = useRef(name);
  nameRef.current = name;

  const add = (from, skipAnim = false) => {
    dismissFocusedInput(activeField);
    if (!skipAnim) easeLayout();
    onChangeRef.current([...(itemsRef.current || []), cloneItem(from)]);
  };

  const onUpdateById = useCallback((id, k, v) => {
    const cur = itemsRef.current || [];
    onChangeRef.current(cur.map((x) => (x.id === id ? { ...x, [k]: v } : x)));
  }, []);

  const onDuplicateById = useCallback((id) => {
    dismissFocusedInput(activeField);
    const cur = itemsRef.current || [];
    const i = cur.findIndex((x) => x.id === id);
    if (i < 0) return;
    easeLayout();
    const next = [...cur];
    next.splice(i + 1, 0, cloneItem(cur[i]));
    onChangeRef.current(next);
  }, [activeField]);

  const onMoveById = useCallback((id, delta) => {
    dismissFocusedInput(activeField);
    const cur = itemsRef.current || [];
    const i = cur.findIndex((x) => x.id === id);
    const to = i + delta;
    if (i < 0 || to < 0 || to >= cur.length) return;
    easeLayout();
    const n = [...cur];
    [n[i], n[to]] = [n[to], n[i]];
    onChangeRef.current(n);
  }, [activeField]);

  const onRemoveById = useCallback((id) => {
    dismissFocusedInput(activeField);
    const cur = itemsRef.current || [];
    const i = cur.findIndex((x) => x.id === id);
    const removedItem = cur[i];
    if (!removedItem) return;
    const label = removedItem.kind || nameRef.current || 'Item';
    easeLayout();
    onChangeRef.current(cur.filter((_, n) => n !== i));
    showToast(`${label} deleted`, '', 'info', {
      label: 'Undo',
      onPress: () => {
        const current = itemsRef.current || [];
        if (current.some((x) => x.id === removedItem.id)) return;
        easeLayout();
        const restored = [...current];
        const insertAt = Math.min(Math.max(0, i), restored.length);
        restored.splice(insertAt, 0, removedItem);
        onChangeRef.current(restored);
      },
    });
  }, [activeField]);

  const useSheet = adds.length > 1;
  const total = items.length;

  return (
    <View>
      {items.map((item, i) => (
        <CardItem
          key={item.id}
          item={item}
          index={i}
          total={total}
          max={max}
          name={name}
          render={render}
          renderHeaderActions={renderHeaderActions}
          onUpdateById={onUpdateById}
          onMoveById={onMoveById}
          onDuplicateById={onDuplicateById}
          onRemoveById={onRemoveById}
        />
      ))}

      {!hideAdd && items.length < max ? (
        useSheet ? (
          <View style={{ marginTop: items.length ? 10 : 0 }}>
            <Button
              compact={compact}
              medium={!compact}
              quiet
              icon={addButtonIcon}
              title={addButtonLabel || `Add ${name}`}
              onPress={() => {
                dismissFocusedInput(activeField);
                setSheetOpen(true);
              }}
            />
          </View>
        ) : adds.length === 1 ? (
          <View style={{ marginTop: items.length ? 10 : 0 }}>
            <Button
              compact={compact}
              medium={!compact}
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
                compact={compact}
                medium={!compact}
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
              backgroundColor: colors.card,
              borderRadius: RADIUS.card,
              borderWidth: 1,
              borderColor: colors.border,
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
              <Text style={styles.title}>{addMenuTitle || `Add ${name}`}</Text>
              <Pressable onPress={() => setSheetOpen(false)} style={{ padding: 6 }}>
                <Feather name="x" size={20} color={colors.muted} />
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
                    borderRadius: RADIUS.field,
                    borderWidth: 1,
                    borderColor: colors.border,
                    backgroundColor: pressed ? colors.hoverFill : colors.cardAlt,
                    marginBottom: idx === adds.length - 1 ? 0 : 8,
                  })}
                >
                  <View
                    style={{
                      width: 38,
                      height: 38,
                      borderRadius: RADIUS.field,
                      backgroundColor: colors.accentSoft,
                      borderWidth: 1,
                      borderColor: colors.accentBorder,
                      alignItems: 'center',
                      justifyContent: 'center',
                    }}
                  >
                    <Feather name={meta.icon || 'plus'} size={18} color={colors.accent} />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.medium}>{title}</Text>
                    {meta.desc ? (
                      <Text style={[styles.muted, { marginBottom: 0 }]}>{meta.desc}</Text>
                    ) : null}
                  </View>
                  <Feather name="plus" size={16} color={colors.muted} />
                </Pressable>
              ))}
            </ScrollView>
          </View>
        </CenterModal>
      ) : null}
    </View>
  );
}
