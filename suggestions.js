import {
  createContext,
  useContext,
  useState,
  useMemo,
  useRef,
  useCallback,
} from 'react';
import {
  View,
  Text,
  TextInput,
  Pressable,
  ScrollView,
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

const SuggestionsContext = createContext(null);

// Detect #, @, or $ trigger at start of text or after whitespace / opening bracket
function findTrigger(text, cursor) {
  if (typeof text !== 'string') return null;
  const pos =
    typeof cursor === 'number' && cursor >= 0 && cursor <= text.length
      ? cursor
      : text.length;
  const before = text.slice(0, pos);
  const match = before.match(/(?:^|[\s(\[>])([#@$])([^\s#@$]*)$/);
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
    const found = findTrigger(active.value, active.cursor);
    if (!found) return null;
    const key = `${active.id}:${found.start}:${found.trigger}`;
    if (key === dismissedKey) return null;
    return { ...found, key };
  }, [enabled, active, dismissedKey]);

  const items = useMemo(() => {
    if (!triggerInfo) return [];
    const { trigger, query } = triggerInfo;
    const q = query.toLowerCase();
    const filterGuild = (arr) =>
      activeGuildId ? arr.filter((x) => x.guildId === activeGuildId) : arr;

    if (trigger === '#') {
      const pool = filterGuild(channels || []);
      return pool
        .filter((ch) => {
          const label = (ch.label || ch.name || '').toLowerCase();
          return !q || label.includes(q);
        })
        .slice(0, 25)
        .map((ch) => ({
          key: `ch-${ch.id}`,
          kind: 'channel',
          icon: ch.isThread ? 'corner-down-right' : 'hash',
          title: ch.label || ch.name,
          subtitle: activeGuildId ? '' : ch.guild || '',
          insert: `<#${ch.id}> `,
        }));
    }

    if (trigger === '@') {
      const out = [];
      if (!q || 'everyone'.startsWith(q)) {
        out.push({
          key: 'special-everyone',
          kind: 'special',
          icon: 'users',
          title: '@everyone',
          subtitle: 'Notify all members',
          insert: '@everyone ',
        });
      }
      if (!q || 'here'.startsWith(q)) {
        out.push({
          key: 'special-here',
          kind: 'special',
          icon: 'zap',
          title: '@here',
          subtitle: 'Notify online members',
          insert: '@here ',
        });
      }

      const rolePool = filterGuild(roles || []);
      rolePool
        .filter((r) => !q || (r.name || '').toLowerCase().includes(q))
        .slice(0, 20)
        .forEach((r) => {
          out.push({
            key: `role-${r.id}`,
            kind: 'role',
            icon: 'shield',
            title: `@${r.name}`,
            subtitle: activeGuildId ? 'Role' : `Role · ${r.guild || ''}`,
            insert: `<@&${r.id}> `,
          });
        });

      const seenMembers = new Set();
      const memberPool = filterGuild(members || []);
      memberPool
        .filter((m) => {
          if (seenMembers.has(m.id)) return false;
          const n = (m.name || '').toLowerCase();
          const u = (m.username || '').toLowerCase();
          if (!q || n.includes(q) || u.includes(q)) {
            seenMembers.add(m.id);
            return true;
          }
          return false;
        })
        .slice(0, 25)
        .forEach((m) => {
          out.push({
            key: `member-${m.id}`,
            kind: 'member',
            icon: 'user',
            title: m.name || m.username,
            subtitle:
              m.username && m.username !== m.name
                ? `@${m.username}${!activeGuildId && m.guild ? ` · ${m.guild}` : ''}`
                : !activeGuildId && m.guild
                ? m.guild
                : 'Member',
            insert: `<@${m.id}> `,
          });
        });

      return out.slice(0, 30);
    }

    if (trigger === '$') {
      const pool = filterGuild(emojis || []);
      return pool
        .filter((e) => !q || (e.name || '').toLowerCase().includes(q))
        .slice(0, 30)
        .map((e) => ({
          key: `emoji-${e.id}`,
          kind: 'emoji',
          emojiUrl: `https://cdn.discordapp.com/emojis/${e.id}.${
            e.animated ? 'gif' : 'png'
          }`,
          title: `:${e.name}:`,
          subtitle: e.animated
            ? activeGuildId
              ? 'Animated'
              : `Animated · ${e.guild || ''}`
            : activeGuildId
            ? ''
            : e.guild || '',
          insert: `<${e.animated ? 'a' : ''}:${e.name}:${e.id}> `,
        }));
    }

    return [];
  }, [triggerInfo, channels, roles, members, emojis, activeGuildId]);

  const applySuggestion = useCallback(
    (item) => {
      const cur = activeRef.current;
      if (!cur || !triggerInfo) return;
      const before = (cur.value || '').slice(0, triggerInfo.start);
      const after = (cur.value || '').slice(triggerInfo.end);
      const nextText = before + item.insert + after;
      const nextCursor = before.length + item.insert.length;
      cur.onChangeText?.(nextText);
      setActive((prev) =>
        prev && prev.id === cur.id
          ? { ...prev, value: nextText, cursor: nextCursor }
          : prev
      );
    },
    [triggerInfo]
  );

  const dismiss = useCallback(() => {
    if (triggerInfo) setDismissedKey(triggerInfo.key);
  }, [triggerInfo]);

  const ctx = useMemo(
    () => ({
      enabled,
      updateActive,
      clearActive,
      triggerInfo,
      items,
      applySuggestion,
      dismiss,
      visible: enabled && items.length > 0,
    }),
    [enabled, updateActive, clearActive, triggerInfo, items, applySuggestion, dismiss]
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

  const sync = (nextVal, nextCursor) => {
    if (!ctx || !focusedRef.current) return;
    ctx.updateActive({
      id: idRef.current,
      value: nextVal,
      cursor: nextCursor,
      onChangeText,
    });
  };

  return {
    onFocus: (e) => {
      focusedRef.current = true;
      cursorRef.current = (value || '').length;
      sync(value || '', cursorRef.current);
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
      const prevLen = (value || '').length;
      const diff = nextText.length - prevLen;
      const nextCursor = Math.max(
        0,
        Math.min(nextText.length, cursorRef.current + diff)
      );
      cursorRef.current = nextCursor;
      onChangeText?.(nextText);
      sync(nextText, nextCursor);
    },
    onSelectionChange: (e) => {
      const start = e?.nativeEvent?.selection?.start;
      if (typeof start === 'number') {
        cursorRef.current = start;
        sync(value || '', start);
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
      value={value}
      onChangeText={bindings.onChangeText}
      onFocus={(e) => {
        focusScroll?.registerFocus(inputRef.current);
        bindings.onFocus(e);
      }}
      onBlur={bindings.onBlur}
      onSelectionChange={bindings.onSelectionChange}
      {...rest}
    />
  );
}

export function SuggestionsPanel() {
  const ctx = useContext(SuggestionsContext);
  if (!ctx || !ctx.visible || !ctx.triggerInfo) return null;

  const { trigger } = ctx.triggerInfo;
  const headerLabel =
    trigger === '#'
      ? 'Channels & Threads'
      : trigger === '@'
      ? 'Roles & Members'
      : 'Server Emojis';

  return (
    <View
      style={{
        marginHorizontal: 12,
        marginBottom: 8,
        backgroundColor: c.card,
        borderWidth: 1,
        borderColor: c.accent,
        borderRadius: 12,
        maxHeight: 196,
        overflow: 'hidden',
        elevation: 8,
        shadowColor: '#000',
        shadowOpacity: 0.4,
        shadowRadius: 8,
        shadowOffset: { width: 0, height: -2 },
      }}
    >
      <View
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'space-between',
          paddingHorizontal: 12,
          paddingVertical: 6,
          backgroundColor: c.cardAlt,
          borderBottomWidth: 1,
          borderColor: c.border,
        }}
      >
        <Text style={[s.smallMedium, { color: c.accent }]}>
          {headerLabel} ({ctx.items.length})
        </Text>
        <Pressable onPress={ctx.dismiss} hitSlop={8} style={{ padding: 2 }}>
          <Feather name="x" size={14} color={c.muted} />
        </Pressable>
      </View>

      <ScrollView
        keyboardShouldPersistTaps="always"
        nestedScrollEnabled
        style={{ maxHeight: 162 }}
      >
        {ctx.items.map((item, idx) => (
          <Pressable
            key={item.key}
            onPress={() => ctx.applySuggestion(item)}
            style={({ pressed }) => ({
              flexDirection: 'row',
              alignItems: 'center',
              gap: 10,
              paddingHorizontal: 12,
              paddingVertical: 9,
              borderTopWidth: idx === 0 ? 0 : 1,
              borderColor: c.border,
              backgroundColor: pressed ? '#19292D' : 'transparent',
            })}
          >
            {item.emojiUrl ? (
              <Image
                source={{ uri: item.emojiUrl }}
                style={{ width: 20, height: 20 }}
              />
            ) : (
              <Feather
                name={item.icon || 'hash'}
                size={15}
                color={
                  item.kind === 'role' || item.kind === 'special'
                    ? c.accent
                    : c.muted
                }
              />
            )}
            <View style={{ flex: 1 }}>
              <Text numberOfLines={1} style={s.medium}>
                {item.title}
              </Text>
              {item.subtitle ? (
                <Text numberOfLines={1} style={[s.muted, { marginBottom: 0 }]}>
                  {item.subtitle}
                </Text>
              ) : null}
            </View>
            <Text style={{ fontFamily: FONT.mono, fontSize: SIZE.small, color: c.muted }}>
              Insert
            </Text>
          </Pressable>
        ))}
      </ScrollView>
    </View>
  );
}
