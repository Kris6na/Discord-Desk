import { useState, useRef, useEffect, useContext, createContext } from 'react';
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

const CardTooltipContext = createContext(null);

export function HeaderIconButton({ label, onPress, disabled, active, style, children }) {
  const { colors, styles } = useTheme();
  const cardCtx = useContext(CardTooltipContext);
  const [localHintOpen, setLocalHintOpen] = useState(false);
  const btnRef = useRef(null);
  const timerRef = useRef(null);

  useEffect(
    () => () => {
      if (timerRef.current) clearTimeout(timerRef.current);
    },
    []
  );

  const showHint = () => {
    if (cardCtx?.showTooltip && btnRef.current?.measureInWindow) {
      btnRef.current.measureInWindow((x, _y, width) => {
        cardCtx.showTooltip({ label, x, width });
      });
      return;
    }
    if (timerRef.current) clearTimeout(timerRef.current);
    setLocalHintOpen(true);
    timerRef.current = setTimeout(() => {
      setLocalHintOpen(false);
    }, 1500);
  };

  return (
    <View
      ref={btnRef}
      collapsable={false}
      style={{ position: 'relative', alignItems: 'center', justifyContent: 'center' }}
    >
      {!cardCtx && localHintOpen ? (
        <View
          pointerEvents="none"
          style={{
            position: 'absolute',
            bottom: '100%',
            right: 0,
            minWidth: 110,
            marginBottom: 6,
            backgroundColor: colors.toastBg,
            borderWidth: 1,
            borderColor: colors.accentBorder,
            paddingHorizontal: 10,
            paddingVertical: 4,
            borderRadius: RADIUS.pill,
            elevation: 8,
            zIndex: 30,
          }}
        >
          <Text numberOfLines={1} style={[styles.smallMedium, { color: colors.text }]}>
            {label}
          </Text>
        </View>
      ) : null}
      <Pressable
        accessibilityLabel={label}
        onPress={onPress}
        onLongPress={showHint}
        delayLongPress={260}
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
    </View>
  );
}

function Card({ item, title, iconName, extraActions, actions, children }) {
  const { colors, styles } = useTheme();
  const [open, setOpen] = useState(true);
  const [tooltip, setTooltip] = useState(null);
  const [tipWidth, setTipWidth] = useState(0);
  const headerRowRef = useRef(null);
  const tipTimerRef = useRef(null);
  const rot = useRef(new Animated.Value(1)).current;

  useEffect(
    () => () => {
      if (tipTimerRef.current) clearTimeout(tipTimerRef.current);
    },
    []
  );

  const showTooltip = ({ label, x, width }) => {
    if (tipTimerRef.current) clearTimeout(tipTimerRef.current);
    if (headerRowRef.current?.measureInWindow) {
      headerRowRef.current.measureInWindow((hx, _hy, hWidth) => {
        const btnCenter = x - hx + width / 2;
        setTooltip({ label, btnCenter, headerWidth: hWidth });
      });
    } else {
      setTooltip({ label, btnCenter: null, headerWidth: 0 });
    }
    tipTimerRef.current = setTimeout(() => {
      setTooltip(null);
    }, 1500);
  };

  useEffect(() => {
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
    easeLayout();
    setOpen((v) => !v);
  };

  return (
    <CardTooltipContext.Provider value={{ showTooltip }}>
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
          ref={headerRowRef}
          collapsable={false}
          style={{
            position: 'relative',
            flexDirection: 'row',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 6,
            zIndex: 10,
          }}
        >
          {tooltip ? (
            <View
              pointerEvents="none"
              onLayout={(e) => {
                const w = e.nativeEvent.layout.width;
                if (w > 0 && w !== tipWidth) setTipWidth(w);
              }}
              style={{
                position: 'absolute',
                bottom: '100%',
                ...(tooltip.btnCenter != null
                  ? {
                      left: Math.max(
                        0,
                        Math.min(
                          Math.max(0, tooltip.headerWidth - tipWidth),
                          Math.round(tooltip.btnCenter - tipWidth / 2)
                        )
                      ),
                    }
                  : { right: 0 }),
                opacity: tooltip.btnCenter != null && tipWidth === 0 ? 0 : 1,
                marginBottom: 6,
                backgroundColor: colors.toastBg,
                borderWidth: 1,
                borderColor: colors.accentBorder,
                paddingHorizontal: 12,
                paddingVertical: 4,
                borderRadius: RADIUS.pill,
                elevation: 8,
                zIndex: 30,
              }}
            >
              <Text numberOfLines={1} style={[styles.smallMedium, { color: colors.text }]}>
                {tooltip.label}
              </Text>
            </View>
          ) : null}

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
            {extraActions}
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

        {open ? <View style={{ marginTop: 8 }}>{children}</View> : null}
      </View>
    </CardTooltipContext.Provider>
  );
}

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
  const itemsRef = useRef(items);
  itemsRef.current = items;

  const remove = (i) => {
    const removedItem = items[i];
    if (!removedItem) return;
    const label = removedItem.kind || name || 'Item';
    easeLayout();
    onChange(items.filter((_, n) => n !== i));
    showToast(`${label} deleted`, '', 'info', {
      label: 'Undo',
      onPress: () => {
        const current = itemsRef.current || [];
        if (current.some((x) => x.id === removedItem.id)) return;
        easeLayout();
        const restored = [...current];
        const insertAt = Math.min(Math.max(0, i), restored.length);
        restored.splice(insertAt, 0, removedItem);
        onChange(restored);
      },
    });
  };

  const useSheet = adds.length > 1;

  return (
    <View>
      {items.map((item, i) => {
        const hint = item.title || item.name || item.text;
        const kindLabel = item.kind || name;
        const iconName = KIND_ICONS[item.kind] || KIND_ICONS[name] || null;
        const put = (k, v) =>
          onChange(items.map((x, n) => (n === i ? { ...x, [k]: v } : x)));
        return (
          <Card
            key={item.id}
            item={item}
            iconName={iconName}
            title={`${kindLabel} ${i + 1}${hint ? ' — ' + hint : ''}`}
            extraActions={renderHeaderActions ? renderHeaderActions(item, put) : null}
            actions={[
              ['arrow-up', 'Move up', () => move(i, i - 1), !i],
              ['arrow-down', 'Move down', () => move(i, i + 1), i === items.length - 1],
              ['copy', 'Duplicate', () => duplicate(i), items.length >= max],
              ['trash-2', 'Delete', () => remove(i), false],
            ]}
          >
            {render(item, put)}
          </Card>
        );
      })}

      {!hideAdd && items.length < max ? (
        useSheet ? (
          <View style={{ marginTop: items.length ? 10 : 0 }}>
            <Button
              compact={compact}
              medium={!compact}
              quiet
              icon={addButtonIcon}
              title={addButtonLabel || `Add ${name}`}
              onPress={() => setSheetOpen(true)}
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
