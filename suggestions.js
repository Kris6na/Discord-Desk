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
  ScrollView,
  Dimensions,
} from 'react-native';
import { Feather } from '@expo/vector-icons';
import {
  useTheme,
  useKeyboardHeight,
  RADIUS,
  BTN_HEIGHT,
  BTN_SMALL,
  Button,
  CenterModal,
  FocusScrollContext,
  registerSuggestHook,
  registerSuggestPreviewHook,
  subscribeFocusScroll,
} from './ui';

import {
  match,
  bareChannel,
  makeIndex,
  toReadable,
  toRaw,
  mentionSpans,
  trackBroken,
  TIMESTAMP_STYLES,
  formatDiscordTimestamp,
  parseTimeQuery,
} from './mentions';

const SuggestionsContext = createContext(null);
const EMPTY_MAP = new Map();

function findTrigger(text, cursor, allowTime = false) {
  if (typeof text !== 'string') return null;
  const pos =
    typeof cursor === 'number' && cursor >= 0 && cursor <= text.length
      ? cursor
      : text.length;
  const before = text.slice(0, pos);
  const std =
    before.match(/(?:^|[\s(\[>])([#@])([^\s#@]*)$/) ||
    before.match(/(?:^|\s)(:)([^\s:#@]*)$/);
  if (std) {
    const trigger = std[1];
    const query = std[2] || '';
    const start = pos - trigger.length - query.length;
    return { trigger, query, start, end: pos };
  }
  if (allowTime) {
    const tm = before.match(/(?:^|\s)(time:)([^\n#@:]*)$/i);
    if (tm) {
      const trigger = tm[1];
      const query = tm[2] || '';
      if (query.length <= 28 && (query.match(/ /g) || []).length <= 2) {
        const start = pos - trigger.length - query.length;
        return { trigger: 'time:', query, start, end: pos };
      }
    }
  }
  return null;
}

function pad2(n) {
  return String(n).padStart(2, '0');
}

function formatDateInput(d) {
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}

function formatTimeInput(d) {
  return `${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
}

function parseModalDateTime(dateStr, timeStr) {
  const dm = (dateStr || '').trim().match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
  if (!dm) return null;
  const y = Number(dm[1]);
  const mo = Number(dm[2]) - 1;
  const day = Number(dm[3]);
  if (mo < 0 || mo > 11 || day < 1 || day > 31) return null;

  const tm = (timeStr || '').trim().match(/^(\d{1,2})(?::(\d{2}))?(?::(\d{2}))?\s*(am|pm)?$/i);
  if (!tm) return null;
  let h = Number(tm[1]);
  const m = tm[2] !== undefined ? Number(tm[2]) : 0;
  const sec = tm[3] !== undefined ? Number(tm[3]) : 0;
  if (m < 0 || m > 59 || sec < 0 || sec > 59) return null;
  if (tm[4]) {
    if (h < 1 || h > 12) return null;
    const ap = tm[4].toLowerCase();
    if (ap === 'pm' && h < 12) h += 12;
    if (ap === 'am' && h === 12) h = 0;
  } else if (h < 0 || h > 23) {
    return null;
  }
  const dt = new Date(y, mo, day, h, m, sec, 0);
  if (
    isNaN(dt.getTime()) ||
    dt.getFullYear() !== y ||
    dt.getMonth() !== mo ||
    dt.getDate() !== day
  ) {
    return null;
  }
  return dt;
}

export function SuggestionsProvider({
  enabled = true,
  allowedTypes = { mentions: true, channels: true, emojis: true, timestamps: true },
  channels = [],
  roles = [],
  members = [],
  emojis = [],
  activeGuildId = '',
  children,
}) {
  const [active, setActive] = useState(null);
  const [dismissedKey, setDismissedKey] = useState('');
  const [customTimeSession, setCustomTimeSession] = useState(null);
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
    const { value, cursor, broken, spans = [], allowTime = false } = active;
    let found;
    if (broken && cursor > broken.start && cursor <= broken.end) {
      found = {
        trigger: value[broken.start],
        query: value.slice(broken.start + 1, broken.end).replace(/:$/, ''),
        ...broken,
      };
    } else {
      found = findTrigger(value, cursor, allowTime);
      if (found && spans.some((x) => x.start === found.start)) return null;
    }
    if (!found) return null;
    const t = found.trigger;
    if (t === '@' && allowedTypes?.mentions === false) return null;
    if (t === '#' && allowedTypes?.channels === false) return null;
    if (t === ':' && allowedTypes?.emojis === false) return null;
    if (t === 'time:' && allowedTypes?.timestamps === false) return null;
    const key = `${active.id}:${found.start}:${found.trigger}`;
    if (key === dismissedKey) return null;
    return { ...found, key };
  }, [enabled, allowedTypes, active, dismissedKey]);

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

    if (trigger === 'time:') {
      const { date, styleFilter } = parseTimeQuery(query, new Date());
      const unix = Math.floor(date.getTime() / 1000);
      const styles = TIMESTAMP_STYLES.map((st) => {
        const preview = formatDiscordTimestamp(unix, st.code);
        return {
          key: `time-${st.code}-${unix}`,
          icon: 'clock',
          title: preview,
          names: [st.name, st.code, preview],
          subtitle: `${st.name} (:${st.code})`,
          insert: `<t:${unix}:${st.code}>`,
        };
      });
      const filtered = styleFilter
        ? styles.filter((item) => item.names.some((n) => match(styleFilter, n)))
        : styles;
      const listOut = filtered.length ? filtered : styles;
      return [
        ...listOut,
        {
          key: 'time-custom-picker',
          icon: 'calendar',
          title: 'Pick custom date & time…',
          names: ['Pick custom date & time'],
          subtitle: 'Set exact date, time & format',
          isCustomTimePicker: true,
          initialDate: date,
        },
      ];
    }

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
    return trigger === ':' ? scored : scored.slice(0, 50);
  }, [triggerInfo, channels, roles, members, emojis, activeGuildId]);

  const insertIntoTarget = useCallback(
    (target, range, rawInsert) => {
      if (!target || !range) return;
      const before = (target.value || '').slice(0, range.start);
      const after = (target.value || '').slice(range.end).replace(/^ /, '');
      const label = toReadable(rawInsert, index).shown;
      const nextText = `${before}${label} ${after}`;
      const nextCursor = before.length + label.length + 1;
      target.commit(nextText, rawInsert);
      target.cursorRef.current = nextCursor;
      setActive((prev) =>
        prev && prev.id === target.id
          ? { ...prev, value: nextText, cursor: nextCursor, broken: null }
          : prev
      );
    },
    [index]
  );

  const applySuggestion = useCallback(
    (item) => {
      const cur = activeRef.current;
      if (!cur || !triggerInfo) return;
      if (item.isCustomTimePicker) {
        setCustomTimeSession({
          target: {
            id: cur.id,
            value: cur.value,
            commit: cur.commit,
            cursorRef: cur.cursorRef,
          },
          range: { start: triggerInfo.start, end: triggerInfo.end },
          initialDate: item.initialDate || new Date(),
        });
        setDismissedKey(triggerInfo.key);
        return;
      }
      insertIntoTarget(cur, triggerInfo, item.insert);
    },
    [triggerInfo, insertIntoTarget]
  );

  const confirmCustomTime = useCallback(
    (rawInsert) => {
      if (customTimeSession) {
        insertIntoTarget(customTimeSession.target, customTimeSession.range, rawInsert);
      }
      setCustomTimeSession(null);
    },
    [customTimeSession, insertIntoTarget]
  );

  const closeCustomTime = useCallback(() => {
    setCustomTimeSession(null);
  }, []);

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
      customTimeSession,
      confirmCustomTime,
      closeCustomTime,
    }),
    [
      enabled,
      index,
      updateActive,
      clearActive,
      triggerInfo,
      active,
      ranked,
      applySuggestion,
      dismiss,
      customTimeSession,
      confirmCustomTime,
      closeCustomTime,
    ]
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

function buildHighlightedParts(shown, spans) {
  if (!spans.length) return shown;
  const parts = [];
  let at = 0;
  for (let i = 0; i < spans.length; i += 1) {
    const x = spans[i];
    if (shown[x.start] === ':') continue;
    if (x.start > at) parts.push(shown.slice(at, x.start));
    parts.push(
      <Text key={x.start} style={{ backgroundColor: 'rgba(88,101,242,0.28)' }}>
        {shown.slice(x.start, x.end)}
      </Text>
    );
    at = x.end;
  }
  if (!parts.length) return shown;
  if (at < shown.length) parts.push(shown.slice(at));
  return parts;
}

// Lightweight memoized preview for idle tap-to-edit fields (no TextInput, fast-paths plain text)
export function useSuggestPreview(value, enabled = true) {
  const ctx = useContext(SuggestionsContext);
  const index = enabled && ctx?.enabled ? ctx.index : null;
  return useMemo(() => {
    const str = value || '';
    if (!str || !index) return str;
    if (str.indexOf('<') === -1 && str.indexOf('@everyone') === -1 && str.indexOf('@here') === -1) {
      return str;
    }
    const { shown, map } = toReadable(str, index);
    const spans = mentionSpans(shown, map);
    return buildHighlightedParts(shown, spans);
  }, [value, index]);
}

registerSuggestPreviewHook(useSuggestPreview);

function useSuggestFieldBindings({
  value,
  onChangeText,
  onFocus,
  onBlur,
  onSelectionChange,
  allowTime = false,
}) {
  const ctx = useContext(SuggestionsContext);
  const idRef = useRef(`field-${Math.random().toString(36).slice(2, 9)}`);
  const cursorRef = useRef((value || '').length);
  const focusedRef = useRef(false);
  const fieldRef = useRef({});
  const valueRef = useRef(value || '');
  valueRef.current = value || '';
  const index = ctx?.enabled ? ctx.index : null;

  const { shown, map, spans } = useMemo(() => {
    if (!index) return { shown: value || '', map: EMPTY_MAP, spans: [] };
    const r = toReadable(value, index);
    return { shown: r.shown, map: r.map, spans: mentionSpans(r.shown, r.map) };
  }, [value, index]);

  const shownRef = useRef(shown);
  shownRef.current = shown;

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
      allowTime,
      broken: brokenRef.current,
      spans: index
        ? mentionSpans(nextVal, toReadable(toRaw(nextVal, toReadable(valueRef.current, index).map), index).map)
        : [],
      cursorRef,
      ...fieldRef.current,
    });
  };

  useEffect(() => {
    if (!focusedRef.current) return;
    if (cursorRef.current > shown.length) {
      cursorRef.current = shown.length;
    }
    sync(shown, cursorRef.current);
  }, [shown]);

  const parts = useMemo(() => buildHighlightedParts(shown, spans), [shown, spans]);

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
      const myId = idRef.current;
      setTimeout(() => {
        if (!focusedRef.current) ctx?.clearActive(myId);
      }, 140);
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

registerSuggestHook(useSuggestFieldBindings);

export function SuggestTextInput({
  value,
  onChangeText,
  onFocus,
  onBlur,
  onSelectionChange,
  allowTime = false,
  inputRef: externalRef,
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
    allowTime,
  });

  return (
    <TextInput
      ref={(node) => {
        inputRef.current = node;
        if (typeof externalRef === 'function') externalRef(node);
        else if (externalRef && typeof externalRef === 'object') externalRef.current = node;
      }}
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
  const { colors, styles } = useTheme();
  if (item.isCustomTimePicker) {
    return (
      <Text numberOfLines={1} style={[styles.medium, { color: colors.accent, flexShrink: 1 }]}>
        {item.title}
      </Text>
    );
  }
  const core = item.names[0] || '';
  const offset = Math.max(0, item.title.indexOf(core));
  const hits = new Set(match(query, core)?.hits.map((i) => i + offset));
  return (
    <Text numberOfLines={1} style={[styles.medium, { flexShrink: 1 }]}>
      {[...item.title].map((ch, i) => (
        <Text key={i} style={hits.has(i) ? { color: colors.accent } : null}>
          {ch}
        </Text>
      ))}
    </Text>
  );
}

function CustomTimestampModal({ session, onConfirm, onClose }) {
  const { colors, styles } = useTheme();
  const [dateStr, setDateStr] = useState('');
  const [timeStr, setTimeStr] = useState('');
  const [selectedStyle, setSelectedStyle] = useState('R');

  useEffect(() => {
    if (!session) return;
    const base = session.initialDate || new Date();
    setDateStr(formatDateInput(base));
    setTimeStr(formatTimeInput(base));
    setSelectedStyle('R');
  }, [session]);

  const applyOffset = (mins) => {
    const d = new Date(Date.now() + mins * 60000);
    setDateStr(formatDateInput(d));
    setTimeStr(formatTimeInput(d));
  };

  const parsedDate = useMemo(() => parseModalDateTime(dateStr, timeStr), [dateStr, timeStr]);
  const unix = parsedDate ? Math.floor(parsedDate.getTime() / 1000) : null;

  const presets = [
    { label: 'Now', mins: 0 },
    { label: '+15m', mins: 15 },
    { label: '+1h', mins: 60 },
    { label: '+3h', mins: 180 },
    { label: '+1d', mins: 1440 },
    { label: '+7d', mins: 10080 },
  ];

  return (
    <CenterModal visible={!!session} onClose={onClose} padding={18}>
      <View style={styles.card}>
        <Text style={[styles.title, { marginBottom: 4 }]}>Insert Timestamp</Text>
        <Text style={[styles.muted, { marginBottom: 10 }]}>
          Quick presets or enter a local date & time
        </Text>

        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginBottom: 12 }}>
          {presets.map((p) => (
            <Pressable
              key={p.label}
              onPress={() => applyOffset(p.mins)}
              style={{
                height: BTN_SMALL,
                paddingHorizontal: 12,
                justifyContent: 'center',
                borderRadius: RADIUS.chip,
                backgroundColor: colors.cardAlt,
                borderWidth: 1,
                borderColor: colors.border,
              }}
            >
              <Text style={styles.smallMedium}>{p.label}</Text>
            </Pressable>
          ))}
        </View>

        <View style={{ flexDirection: 'row', gap: 10 }}>
          <View style={{ flex: 1 }}>
            <Text style={styles.muted}>Date (YYYY-MM-DD)</Text>
            <TextInput
              value={dateStr}
              onChangeText={setDateStr}
              placeholder="2026-12-25"
              placeholderTextColor={colors.muted}
              autoCapitalize="none"
              autoCorrect={false}
              style={[styles.input, { height: BTN_HEIGHT, paddingVertical: 0 }]}
            />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={styles.muted}>Time (HH:MM or 6:30 PM)</Text>
            <TextInput
              value={timeStr}
              onChangeText={setTimeStr}
              placeholder="18:30"
              placeholderTextColor={colors.muted}
              autoCapitalize="none"
              autoCorrect={false}
              style={[styles.input, { height: BTN_HEIGHT, paddingVertical: 0 }]}
            />
          </View>
        </View>

        {!parsedDate ? (
          <Text style={[styles.muted, { color: colors.dangerText, marginBottom: 8 }]}>
            Enter a valid date (YYYY-MM-DD) and time (HH:MM or 6:30 PM).
          </Text>
        ) : null}

        <Text style={styles.muted}>Discord Format</Text>
        <ScrollView
          style={{
            maxHeight: 190,
            borderWidth: 1,
            borderColor: colors.border,
            borderRadius: RADIUS.field,
            backgroundColor: colors.bg,
            marginBottom: 12,
          }}
        >
          {TIMESTAMP_STYLES.map((st, idx) => {
            const active = selectedStyle === st.code;
            const preview = unix !== null ? formatDiscordTimestamp(unix, st.code) : st.hint;
            return (
              <Pressable
                key={st.code}
                onPress={() => setSelectedStyle(st.code)}
                style={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 8,
                  paddingHorizontal: 12,
                  paddingVertical: 9,
                  backgroundColor: active ? colors.accentSoft : 'transparent',
                  borderTopWidth: idx === 0 ? 0 : 1,
                  borderColor: colors.border,
                }}
              >
                <View style={{ flex: 1 }}>
                  <Text style={[styles.medium, active && { color: colors.accent }]}>{preview}</Text>
                  <Text style={[styles.muted, { marginBottom: 0 }]}>
                    {st.name} · :{st.code}
                  </Text>
                </View>
                <Feather
                  name={active ? 'check-circle' : 'circle'}
                  size={16}
                  color={active ? colors.accent : colors.muted}
                />
              </Pressable>
            );
          })}
        </ScrollView>

        <View style={{ flexDirection: 'row', gap: 10 }}>
          <View style={{ flex: 1 }}>
            <Button quiet title="Cancel" onPress={onClose} />
          </View>
          <View style={{ flex: 1 }}>
            <Button
              title="Insert"
              disabled={unix === null}
              onPress={() => unix !== null && onConfirm(`<t:${unix}:${selectedStyle}>`)}
            />
          </View>
        </View>
      </View>
    </CenterModal>
  );
}

const ROW = 44;
const MAX_ROWS = 4;

export function SuggestionsPopup({ onTouch }) {
  const { colors, styles } = useTheme();
  const { keyboardHeight } = useKeyboardHeight();
  const ctx = useContext(SuggestionsContext);
  const rootRef = useRef(null);
  const [box, setBox] = useState(null);
  const [line, setLine] = useState({ key: '', y: 0 });
  const active = ctx?.active;
  const visible = !!(ctx && ctx.visible);
  const node = active?.node;

  useEffect(() => {
    if (!visible || !node) return undefined;
    let rafId = null;
    const measure = () =>
      rootRef.current?.measureInWindow((rx, ry, rw, rh) =>
        node.measureInWindow?.((x, y, w) => {
          const next = { x: x - rx, y: y - ry, w, h: rh };
          setBox((old) =>
            old && ['x', 'y', 'w', 'h'].every((k) => old[k] === next[k]) ? old : next
          );
        })
      );
    const scheduleMeasure = () => {
      if (rafId != null) return;
      rafId = requestAnimationFrame(() => {
        rafId = null;
        measure();
      });
    };
    measure();
    const settleTimer = setTimeout(measure, 150);
    const unsubScroll = subscribeFocusScroll(scheduleMeasure);
    const dimSub = Dimensions.addEventListener('change', scheduleMeasure);
    return () => {
      clearTimeout(settleTimer);
      if (rafId != null) cancelAnimationFrame(rafId);
      unsubScroll();
      dimSub?.remove?.();
    };
  }, [visible, node, active?.cursor, active?.value, keyboardHeight]);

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
            backgroundColor: colors.card,
            borderWidth: 1,
            borderColor: colors.accentBorder,
            borderRadius: RADIUS.field,
            overflow: 'hidden',
            elevation: 8,
          }}
        >
          <FlatList
            key={ctx.triggerInfo.key}
            inverted
            data={ctx.items}
            keyboardShouldPersistTaps="always"
            ItemSeparatorComponent={() => <View style={styles.divider} />}
            renderItem={({ item }) => (
              <Pressable
                onPress={() => ctx.applySuggestion(item)}
                style={({ pressed }) => ({
                  height: ROW,
                  flexDirection: 'row',
                  alignItems: 'center',
                  gap: 8,
                  paddingHorizontal: 14,
                  backgroundColor: pressed ? colors.accentSoft : 'transparent',
                })}
              >
                {item.emojiUrl ? (
                  <Image source={{ uri: item.emojiUrl }} style={{ width: 20, height: 20 }} />
                ) : null}
                <Title item={item} query={ctx.triggerInfo.query} />
                {item.subtitle ? (
                  <Text numberOfLines={1} style={[styles.muted, { flex: 1, marginBottom: 0 }]}>
                    {item.subtitle}
                  </Text>
                ) : null}
              </Pressable>
            )}
          />
        </View>
      );
    }
  }

  return (
    <View ref={rootRef} collapsable={false} pointerEvents="box-none" style={StyleSheet.absoluteFill}>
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
      <CustomTimestampModal
        session={ctx?.customTimeSession}
        onConfirm={ctx?.confirmCustomTime}
        onClose={ctx?.closeCustomTime}
      />
    </View>
  );
}
