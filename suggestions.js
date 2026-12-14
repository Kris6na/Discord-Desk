import {
  createContext,
  useContext,
  useState,
  useMemo,
  useRef,
  useCallback,
  useEffect,
} from 'react';
import {
  View,
  Text,
  TextInput,
  Pressable,
  FlatList,
  StyleSheet,
  Image,
} from 'react-native';
import { Feather } from '@expo/vector-icons';
import {
  c,
  s,
  FONT,
  SIZE,
  FocusScrollContext,
  registerSuggestHook,
} from './ui';

import { match, bareChannel, makeIndex, toReadable, toRaw, mentionSpans, trackBroken } from './mentions';

const SuggestionsContext = createContext(null);

// Detect # or @ after start, whitespace or bracket; : only after start or whitespace
function findTrigger(text, cursor) {
  if (typeof text !== 'string') return null;
  const pos =
    typeof cursor === 'number' && cursor >= 0 && cursor <= text.length
      ? cursor
      : text.length;
  const before = text.slice(0, pos);
  const match =
    before.match(/(?:^|[\s(\[>])([#@])([^\s#@]*)$/) ||
    before.match(/(?:^|\s)(:)([^\s:#@]*)$/);
  if (!match) return null;
  const trigger = match[1];
  const query = match[2] || '';
  const start = pos - trigger.length - query.length;
  return { trigger, query, start, end: pos };
}

export function SuggestionsProvider({
  enabled = true,
  channels = [],
  roles = [],
  members = [],
  emojis = [],
  activeGuildId = '',
  children,
}) {
  const [active, setActive] = useState(null);
  const [dismissedKey, setDismissedKey] = useState('');
  const activeRef = useRef(null);
  activeRef.current = active;

  const updateActive = useCallback((entry) => {
    setActive(entry);
    setDismissedKey('');
  }, []);

  const clearActive = useCallback((id) => {
    setActive((prev) => (prev && prev.id === id ? null : prev));
  }, []);

  const triggerInfo = useMemo(() => {
    if (!enabled || !active) return null;
    const { value, cursor, broken, spans = [] } = active;
    let found;
    if (broken && cursor > broken.start && cursor <= broken.end) {
      // An edited mention: search with what is left of its name, spaces included
      found = {
        trigger: value[broken.start],
        query: value.slice(broken.start + 1, broken.end).replace(/:$/, ''),
        ...broken,
      };
    } else {
      found = findTrigger(value, cursor);
      if (found && spans.some((x) => x.start === found.start)) return null;
    }
    if (!found) return null;
    const key = `${active.id}:${found.start}:${found.trigger}`;
    if (key === dismissedKey) return null;
    return { ...found, key };
  }, [enabled, active, dismissedKey]);

  const index = useMemo(
    () => makeIndex({ channels, roles, members, emojis }),
    [channels, roles, members, emojis]
  );

  const ranked = useMemo(() => {
    if (!triggerInfo) return [];
    const { trigger, query } = triggerInfo;
    const inGuild = (arr) =>
      (arr || []).filter((x) => !activeGuildId || x.guildId === activeGuildId);
    const guild = (x) => (activeGuildId ? '' : x.guild || '');
    let all = [];

    if (trigger === '#') {
      all = inGuild(channels).map((x) => ({
        key: `ch-${x.id}`,
        icon: x.isThread ? 'corner-down-right' : 'hash',
        title: x.label,
        names: [bareChannel(x.label)],
        subtitle: guild(x),
        insert: `<#${x.id}>`,
      }));
    } else if (trigger === '@') {
      const seen = new Set();
      all = [
        ...inGuild(roles).map((r) => ({
          key: `role-${r.id}`,
          icon: 'shield',
          title: `@${r.name}`,
          names: [r.name],
          subtitle: guild(r) || 'Role',
          insert: `<@&${r.id}>`,
        })),
        ...inGuild(members)
          .filter((m) => !seen.has(m.id) && seen.add(m.id))
          .map((m) => ({
            key: `member-${m.id}`,
            icon: 'user',
            title: m.name || m.username,
            names: [m.name, m.username],
            subtitle: m.username ? `@${m.username}` : 'Member',
            insert: `<@${m.id}>`,
          })),
        ...['everyone', 'here'].map((n) => ({
          key: `special-${n}`,
          icon: 'users',
          title: `@${n}`,
          names: [n],
          subtitle: n === 'here' ? 'Notify online members' : 'Notify all members',
          insert: `@${n}`,
        })),
      ];
    } else {
      all = inGuild(emojis).map((e) => ({
        key: `emoji-${e.id}`,
        emojiUrl: `https://cdn.discordapp.com/emojis/${e.id}.${e.animated ? 'gif' : 'png'}`,
        title: `:${e.name}:`,
        names: [e.name],
        subtitle: guild(e),
        insert: `<${e.animated ? 'a' : ''}:${e.name}:${e.id}>`,
      }));
    }

    const scored = [];
    all.forEach((item) => {
      const scores = item.names.map((n) => match(query, n)).filter(Boolean).map((m) => m.score);
      if (scores.length) scored.push({ ...item, score: Math.min(...scores) });
    });
    scored.sort((a, b) => a.score - b.score);
    // All emojis stay listed so they can be browsed by picture
    return trigger === ':' ? scored : scored.slice(0, 50);
  }, [triggerInfo, channels, roles, members, emojis, activeGuildId]);

  const applySuggestion = useCallback(
    (item) => {
      const cur = activeRef.current;
      if (!cur || !triggerInfo) return;
      const before = (cur.value || '').slice(0, triggerInfo.start);
      const after = (cur.value || '').slice(triggerInfo.end).replace(/^ /, '');
      const label = toReadable(item.insert, index).shown;
      const nextText = `${before}${label} ${after}`;
      const nextCursor = before.length + label.length + 1;
      cur.commit(nextText, item.insert);
      cur.cursorRef.current = nextCursor;
      setActive((prev) =>
        prev && prev.id === cur.id
          ? { ...prev, value: nextText, cursor: nextCursor, broken: null }
          : prev
      );
    },
    [triggerInfo, index]
  );

  const dismiss = useCallback(() => {
    if (triggerInfo) setDismissedKey(triggerInfo.key);
  }, [triggerInfo]);

  const ctx = useMemo(
    () => ({
      enabled,
      index,
      updateActive,
      clearActive,
      triggerInfo,
      active,
      items: ranked,
      applySuggestion,
      dismiss,
      visible: enabled && ranked.length > 0,
    }),
    [enabled, index, updateActive, clearActive, triggerInfo, active, ranked, applySuggestion, dismiss]
  );

  return (
    <SuggestionsContext.Provider value={ctx}>
      {children}
    </SuggestionsContext.Provider>
  );
}

export function useSuggestionsVisible() {
  const ctx = useContext(SuggestionsContext);
  return !!(ctx && ctx.visible);
}

function useSuggestFieldBindings({
  value,
  onChangeText,
  onFocus,
  onBlur,
  onSelectionChange,
}) {
  const ctx = useContext(SuggestionsContext);
  const idRef = useRef(`field-${Math.random().toString(36).slice(2, 9)}`);
  const cursorRef = useRef((value || '').length);
  const focusedRef = useRef(false);
  const fieldRef = useRef({});
  const valueRef = useRef(value || '');
  valueRef.current = value || '';
  const index = ctx?.enabled ? ctx.index : null;
  const { shown, map } = index
    ? toReadable(value, index)
    : { shown: value || '', map: new Map() };
  const shownRef = useRef(shown);
  shownRef.current = shown;

  // Turn what is on screen back into Discord's <@id> form before saving
  const brokenRef = useRef(null);
  const commit = (nextShown, picked) => {
    brokenRef.current = picked
      ? null
      : trackBroken(shownRef.current, nextShown, mentionSpans(shownRef.current, map), brokenRef.current);
    const next = index ? toReadable(valueRef.current, index) : { map };
    if (index && picked) toReadable(picked, index, next.map);
    const raw = toRaw(nextShown, next.map);
    valueRef.current = raw;
    shownRef.current = nextShown;
    onChangeText?.(raw);
  };

  const sync = (nextVal, nextCursor) => {
    if (!ctx || !focusedRef.current) return;
    ctx.updateActive({
      id: idRef.current,
      value: nextVal,
      cursor: nextCursor,
      commit,
      broken: brokenRef.current,
      spans: index
        ? mentionSpans(nextVal, toReadable(toRaw(nextVal, toReadable(valueRef.current, index).map), index).map)
        : [],
      cursorRef,
      ...fieldRef.current,
    });
  };

  // Styled pieces of the text, rendered as the TextInput's children
  const parts = [];
  let at = 0;
  (index ? mentionSpans(shown, map) : []).forEach((x) => {
    if (shown[x.start] === ':') return;
    parts.push(shown.slice(at, x.start));
    parts.push(
      <Text key={x.start} style={{ backgroundColor: 'rgba(88,101,242,0.35)' }}>
        {shown.slice(x.start, x.end)}
      </Text>
    );
    at = x.end;
  });
  parts.push(shown.slice(at));

  return {
    content: <Text>{parts}</Text>,
    onFocus: (e, field) => {
      fieldRef.current = field || {};
      focusedRef.current = true;
      cursorRef.current = shownRef.current.length;
      sync(shownRef.current, cursorRef.current);
      onFocus?.(e);
    },
    onBlur: (e) => {
      focusedRef.current = false;
      // Delay slightly so a tap on a suggestion row completes before clearing
      const myId = idRef.current;
      setTimeout(() => {
        if (!focusedRef.current) ctx?.clearActive(myId);
      }, 120);
      onBlur?.(e);
    },
    onChangeText: (nextText) => {
      const prevLen = shownRef.current.length;
      const diff = nextText.length - prevLen;
      const nextCursor = Math.max(
        0,
        Math.min(nextText.length, cursorRef.current + diff)
      );
      cursorRef.current = nextCursor;
      commit(nextText);
      sync(nextText, nextCursor);
    },
    onSelectionChange: (e) => {
      const start = e?.nativeEvent?.selection?.start;
      if (typeof start === 'number') {
        cursorRef.current = start;
        sync(shownRef.current, start);
      }
      onSelectionChange?.(e);
    },
  };
}

// Register hook with ui.js so <Field suggest ... /> works seamlessly
registerSuggestHook(useSuggestFieldBindings);

export function SuggestTextInput({
  value,
  onChangeText,
  onFocus,
  onBlur,
  onSelectionChange,
  ...rest
}) {
  const inputRef = useRef(null);
  const focusScroll = useContext(FocusScrollContext);
  const bindings = useSuggestFieldBindings({
    value,
    onChangeText,
    onFocus,
    onBlur,
    onSelectionChange,
  });

  return (
    <TextInput
      ref={inputRef}
      onChangeText={bindings.onChangeText}
      onFocus={(e) => {
        focusScroll?.registerFocus(inputRef.current);
        bindings.onFocus(e, {
          node: inputRef.current,
          style: rest.style,
          multiline: rest.multiline,
        });
      }}
      onBlur={bindings.onBlur}
      onSelectionChange={bindings.onSelectionChange}
      {...rest}
    >
      {bindings.content}
    </TextInput>
  );
}

function Title({ item, query }) {
  const core = item.names[0] || '';
  const offset = Math.max(0, item.title.indexOf(core));
  const hits = new Set(match(query, core)?.hits.map((i) => i + offset));
  return (
    <Text numberOfLines={1} style={[s.medium, { flexShrink: 1 }]}>
      {[...item.title].map((ch, i) => (
        <Text key={i} style={hits.has(i) ? { color: c.accent } : null}>
          {ch}
        </Text>
      ))}
    </Text>
  );
}

const ROW = 38;
const MAX_ROWS = 4;

// Floating list above the cursor line. Must be the last child of a
// flex: 1 root view, so it can position itself against that view.
export function SuggestionsPopup({ onTouch }) {
  const ctx = useContext(SuggestionsContext);
  const rootRef = useRef(null);
  const [box, setBox] = useState(null);
  const [line, setLine] = useState({ key: '', y: 0 });
  const active = ctx?.active;
  const visible = !!(ctx && ctx.visible);
  const node = active?.node;

  // Follow the field while the page scrolls or the keyboard moves
  useEffect(() => {
    if (!visible || !node) return undefined;
    const measure = () =>
      rootRef.current?.measureInWindow((rx, ry, rw, rh) =>
        node.measureInWindow?.((x, y, w) => {
          const next = { x: x - rx, y: y - ry, w, h: rh };
          setBox((old) =>
            old && ['x', 'y', 'w', 'h'].every((k) => old[k] === next[k]) ? old : next
          );
        })
      );
    measure();
    const timer = setInterval(measure, 50);
    return () => clearInterval(timer);
  }, [visible, node]);

  const flat = StyleSheet.flatten(active?.style) || {};
  const before = visible ? (active.value || '').slice(0, active.cursor) + '|' : '';
  const border = flat.borderWidth || 0;
  const padX = flat.paddingHorizontal ?? flat.padding ?? 0;
  const padTop = flat.paddingTop ?? flat.paddingVertical ?? flat.padding ?? 0;

  let popup = null;
  if (visible && box) {
    const lineY = active.multiline && line.key === before ? line.y : 0;
    const anchor = Math.min(box.y + border + padTop + lineY, box.h);
    const rows = Math.min(ctx.items.length, MAX_ROWS, Math.floor((anchor - 8) / ROW));
    if (rows > 0) {
      popup = (
        <View
          onTouchEnd={onTouch}
          style={{
            position: 'absolute',
            left: box.x,
            width: box.w,
            top: anchor - rows * ROW - 6,
            height: rows * ROW + 2,
            backgroundColor: c.card,
            borderWidth: 1,
            borderColor: c.accent,
            borderRadius: 10,
            overflow: 'hidden',
            elevation: 8,
          }}
        >
          <FlatList
            key={ctx.triggerInfo.key}
            inverted
            data={ctx.items}
            keyboardShouldPersistTaps="always"
            renderItem={({ item }) => (
              <Pressable
                onPress={() => ctx.applySuggestion(item)}
                style={({ pressed }) => ({
                  height: ROW,
                  flexDirection: 'row',
                  alignItems: 'center',
                  gap: 8,
                  paddingHorizontal: 12,
                  backgroundColor: pressed ? '#19292D' : 'transparent',
                })}
              >
                {item.emojiUrl ? (
                  <Image source={{ uri: item.emojiUrl }} style={{ width: 20, height: 20 }} />
                ) : (
                  <Feather name={item.icon || 'hash'} size={15} color={c.muted} />
                )}
                <Title item={item} query={ctx.triggerInfo.query} />
                <Text numberOfLines={1} style={[s.muted, { flex: 1, marginBottom: 0 }]}>
                  {item.subtitle}
                </Text>
              </Pressable>
            )}
          />
        </View>
      );
    }
  }

  return (
    <View ref={rootRef} collapsable={false} pointerEvents="box-none" style={StyleSheet.absoluteFill}>
      {/* Invisible copy of the text up to the cursor, to find its line */}
      {visible && box && active.multiline ? (
        <Text
          pointerEvents="none"
          onTextLayout={(e) => {
            const lines = e.nativeEvent.lines;
            const y = lines.length ? lines[lines.length - 1].y : 0;
            setLine({ key: before, y });
          }}
          style={{
            position: 'absolute',
            opacity: 0,
            width: box.w - 2 * (padX + border),
            fontFamily: flat.fontFamily,
            fontSize: flat.fontSize,
            lineHeight: flat.lineHeight,
          }}
        >
          {before}
        </Text>
      ) : null}
      {popup}
    </View>
  );
}
