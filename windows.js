import { useState } from 'react';
import { View, Text, Pressable, ScrollView, TextInput, Image, Dimensions } from 'react-native';
import { Feather } from '@expo/vector-icons';
import {
  Button,
  AvatarBadge,
  CenterModal,
  FocusScrollView,
  ScreenHeader,
  useTheme,
  RADIUS,
  easeLayout,
  FONT,
  SIZE,
  ModalHeader,
  BTN_HEIGHT,
  BTN_MEDIUM,
} from './ui';
import { Embeds, Blocks } from './editors';
import {
  DEFAULT_CFG,
  DEFAULT_SPLIT,
  DEFAULT_SUGGESTION_TYPES,
  DEFAULT_TOOLBAR_BUTTONS,
  DEFAULT_DELIVERY_OPTIONS,
  MAX_SPLIT_PARTS,
} from './api';

export function getBots(cfg) {
  if (!cfg) return [];
  if (Array.isArray(cfg.bots) && cfg.bots.length) {
    return cfg.bots.filter((b) => b && (b.token || '').trim());
  }
  if ((cfg.token || '').trim()) {
    return [
      {
        id: 'legacy-bot-1',
        name: 'Default Bot',
        discordName: '',
        avatarUrl: '',
        servers: [],
        token: cfg.token.trim(),
      },
    ];
  }
  return [];
}

export function getWebhooks(cfg) {
  if (!cfg) return [];
  if (Array.isArray(cfg.webhooks) && cfg.webhooks.length) {
    return cfg.webhooks.filter((h) => h && h.url);
  }
  if (cfg.webhook) {
    return [{ id: 'legacy-1', name: 'Default Webhook', url: cfg.webhook, channelId: '' }];
  }
  return [];
}

export function getDefaultSender(cfg) {
  const bots = getBots(cfg);
  const hooks = getWebhooks(cfg);
  const pref = cfg?.defaultSender;
  if (pref && pref.kind === 'bot' && bots.some((b) => b.id === pref.id)) {
    return { kind: 'bot', id: pref.id };
  }
  if (pref && pref.kind === 'webhook' && hooks.some((h) => h.id === pref.id)) {
    return { kind: 'webhook', id: pref.id };
  }
  if (cfg?.defaultUseWebhook && hooks.length) {
    return { kind: 'webhook', id: hooks[0].id };
  }
  if (bots.length) return { kind: 'bot', id: bots[0].id };
  if (hooks.length) return { kind: 'webhook', id: hooks[0].id };
  return null;
}

export function buildSettingsState(src) {
  const bots = getBots(src).map((b) => {
    const srvs = (Array.isArray(b.servers) ? b.servers : []).map((sItem) => ({
      ...sItem,
      defaultChannelId:
        typeof sItem.defaultChannelId === 'string' ? sItem.defaultChannelId : '',
    }));
    const defSrvId =
      b.defaultServerId && srvs.some((sItem) => sItem.id === b.defaultServerId)
        ? b.defaultServerId
        : srvs[0]?.id || '';
    return {
      ...b,
      servers: srvs,
      defaultServerId: defSrvId,
    };
  });
  const hooks = getWebhooks(src);
  const def = getDefaultSender({ ...src, bots, webhooks: hooks });
  return {
    ...DEFAULT_CFG,
    ...src,
    themeMode:
      src.themeMode === 'light' || src.themeMode === 'dark' ? src.themeMode : 'system',
    bots,
    token: bots[0]?.token || src.token || '',
    webhooks: hooks,
    webhook: hooks[0]?.url || '',
    defaultSender: def,
    suggestionsEnabled: src.suggestionsEnabled !== false,
    suggestionTypes: { ...DEFAULT_SUGGESTION_TYPES, ...(src.suggestionTypes || {}) },
    toolbarEnabled: src.toolbarEnabled !== false,
    toolbarButtons: { ...DEFAULT_TOOLBAR_BUTTONS, ...(src.toolbarButtons || {}) },
    deliveryOptionsEnabled: src.deliveryOptionsEnabled !== false,
    deliveryOptions: { ...DEFAULT_DELIVERY_OPTIONS, ...(src.deliveryOptions || {}) },
    compressPhotos: src.compressPhotos !== false,
    split: { ...DEFAULT_SPLIT, ...(src.split || {}), maxParts: MAX_SPLIT_PARTS },
  };
}

export function channelDisplay(list, id) {
  if (!id) return '';
  const hit = (list || []).find((x) => x.id === id);
  return hit ? hit.label || hit.name : `Channel (${id})`;
}

function PickerOptionList({
  items,
  selectedId,
  emptyText = 'No items available.',
  allowClear = false,
  actionLabel = '',
  actionSubtitle = '',
  actionActive = false,
  onAction,
  onSelect,
  onCloseAfterSelect = true,
  onClose,
  maxHeight = 360,
  cardMode = false,
}) {
  const { colors, styles } = useTheme();
  const listItems = items || [];
  const noneActive = !selectedId && !actionActive;

  const uniqueGroups = new Set(listItems.map((it) => it.group).filter(Boolean));
  const showGroups = uniqueGroups.size > 1;
  let lastGroup = null;
  let rowIndex = 0;

  const rowStyle = (active, pressed, isFirst) =>
    cardMode
      ? {
          minHeight: BTN_HEIGHT,
          paddingHorizontal: 14,
          paddingVertical: 10,
          marginBottom: 8,
          borderRadius: RADIUS.field,
          borderWidth: 1,
          borderColor: active ? colors.accentBorder : colors.border,
          backgroundColor: active
            ? colors.accentSoft
            : pressed
            ? colors.hoverFill
            : colors.cardAlt,
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 10,
        }
      : {
          minHeight: BTN_HEIGHT,
          paddingHorizontal: 14,
          paddingVertical: 10,
          borderTopWidth: isFirst ? 0 : 1,
          borderColor: colors.border,
          backgroundColor: active
            ? colors.accentSoft
            : pressed
            ? colors.cardAlt
            : 'transparent',
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 10,
        };

  return (
    <ScrollView
      keyboardShouldPersistTaps="handled"
      style={{ maxHeight }}
      contentContainerStyle={cardMode ? { paddingBottom: 2 } : undefined}
    >
      {allowClear ? (
        <Pressable
          onPress={() => {
            onSelect('');
            if (onCloseAfterSelect) onClose?.();
          }}
          style={({ pressed }) => rowStyle(noneActive, pressed, rowIndex++ === 0)}
        >
          <Text style={[styles.medium, { color: noneActive ? colors.accent : colors.muted }]}>
            None
          </Text>
          {noneActive ? <Feather name="check" size={16} color={colors.accent} /> : null}
        </Pressable>
      ) : null}

      {actionLabel && onAction ? (
        <Pressable
          onPress={() => {
            onAction();
          }}
          style={({ pressed }) => rowStyle(actionActive, pressed, rowIndex++ === 0)}
        >
          <View style={{ flex: 1 }}>
            <Text numberOfLines={1} style={[styles.medium, { color: colors.accent }]}>
              + {actionLabel}
            </Text>
            {actionSubtitle ? (
              <Text numberOfLines={1} style={[styles.muted, { marginBottom: 0 }]}>
                {actionSubtitle}
              </Text>
            ) : null}
          </View>
          {actionActive ? <Feather name="check" size={16} color={colors.accent} /> : null}
        </Pressable>
      ) : null}

      {listItems.length === 0 ? (
        <Text style={[styles.muted, { paddingVertical: 20, textAlign: 'center', marginBottom: 0 }]}>
          {emptyText}
        </Text>
      ) : (
        listItems.map((item) => {
          const active = item.id === selectedId;
          const showGroup = showGroups && item.group && item.group !== lastGroup;
          if (item.group) lastGroup = item.group;
          const validAvatar =
            typeof item.avatarUrl === 'string' && /^https?:\/\/\S+$/.test(item.avatarUrl);
          const isFirstRow = rowIndex++ === 0;
          return (
            <View key={item.id}>
              {showGroup ? (
                <View
                  style={
                    cardMode
                      ? {
                          paddingHorizontal: 2,
                          paddingTop: isFirstRow ? 2 : 8,
                          paddingBottom: 6,
                        }
                      : {
                          paddingHorizontal: 14,
                          paddingTop: isFirstRow ? 8 : 12,
                          paddingBottom: 6,
                          borderTopWidth: isFirstRow ? 0 : 1,
                          borderColor: colors.border,
                          backgroundColor: colors.bg,
                        }
                  }
                >
                  <Text
                    style={[
                      styles.smallMedium,
                      {
                        color: colors.muted,
                        textTransform: 'uppercase',
                        letterSpacing: 0.6,
                      },
                    ]}
                  >
                    {item.group}
                  </Text>
                </View>
              ) : null}
              <Pressable
                onPress={() => {
                  onSelect(item.id);
                  if (onCloseAfterSelect) onClose?.();
                }}
                style={({ pressed }) => rowStyle(active, pressed, isFirstRow && !showGroup)}
              >
                {validAvatar || item.icon ? (
                  <AvatarBadge
                    uri={item.avatarUrl}
                    fallback={item.name}
                    icon={item.icon}
                    size={28}
                    accent={active}
                  />
                ) : null}
                <View style={{ flex: 1 }}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                    <Text numberOfLines={1} style={[styles.medium, { flexShrink: 1 }]}>
                      {item.name}
                    </Text>
                    {item.kindBadge ? (
                      <View
                        style={{
                          paddingHorizontal: 8,
                          paddingVertical: 2,
                          borderRadius: RADIUS.pill,
                          backgroundColor: colors.cardAlt,
                          borderWidth: 1,
                          borderColor: colors.border,
                        }}
                      >
                        <Text
                          style={{
                            fontFamily: FONT.medium,
                            fontSize: SIZE.small,
                            color: colors.muted,
                          }}
                        >
                          {item.kindBadge}
                        </Text>
                      </View>
                    ) : null}
                    {item.badge ? (
                      <View
                        style={{
                          paddingHorizontal: 8,
                          paddingVertical: 2,
                          borderRadius: RADIUS.pill,
                          backgroundColor: colors.accentSoft,
                          borderWidth: 1,
                          borderColor: colors.accentBorder,
                        }}
                      >
                        <Text
                          style={{
                            fontFamily: FONT.medium,
                            fontSize: SIZE.small,
                            color: colors.accent,
                          }}
                        >
                          {item.badge}
                        </Text>
                      </View>
                    ) : null}
                  </View>
                  {item.subtitle ? (
                    <Text numberOfLines={1} style={[styles.muted, { marginBottom: 0 }]}>
                      {item.subtitle}
                    </Text>
                  ) : null}
                </View>
                {active ? <Feather name="check" size={16} color={colors.accent} /> : null}
              </Pressable>
            </View>
          );
        })
      )}
    </ScrollView>
  );
}

export function SearchablePickerModal({
  visible,
  title,
  items,
  selectedId,
  emptyText = 'No items available.',
  allowClear = false,
  actionLabel = '',
  actionSubtitle = '',
  actionActive = false,
  onAction,
  onSelect,
  onClose,
}) {
  const { colors } = useTheme();
  return (
    <CenterModal visible={visible} onClose={onClose} padding={16}>
      <View
        style={{
          backgroundColor: colors.card,
          borderRadius: RADIUS.card,
          borderWidth: 1,
          borderColor: colors.border,
          padding: 16,
          maxHeight: Math.round(Dimensions.get('window').height * 0.84),
        }}
      >
        <ModalHeader title={title} onClose={onClose} />

        <View
          style={{
            backgroundColor: colors.bg,
            borderRadius: RADIUS.field,
            borderWidth: 1,
            borderColor: colors.border,
            overflow: 'hidden',
          }}
        >
          <PickerOptionList
            items={items}
            selectedId={selectedId}
            emptyText={emptyText}
            allowClear={allowClear}
            actionLabel={actionLabel}
            actionSubtitle={actionSubtitle}
            actionActive={actionActive}
            onAction={onAction}
            onSelect={onSelect}
            onCloseAfterSelect
            onClose={onClose}
          />
        </View>
      </View>
    </CenterModal>
  );
}

export function DestinationThreePanelModal({
  visible,
  servers = [],
  selectedServerId = '',
  selectedServerName = '',
  serverEmptyText = 'No servers available.',
  channels = [],
  selectedChannelId = '',
  selectedChannelName = '',
  channelEmptyText = 'No channels available.',
  threads = [],
  selectedThreadId = '',
  selectedThreadName = '',
  threadName = '',
  threadEmptyText = 'No threads available.',
  onSelectServer,
  onSelectChannel,
  onSelectThread,
  onCreateThread,
  onClose,
}) {
  const { colors, styles } = useTheme();
  const defaultSection =
    servers.length > 1 && !selectedServerId ? 'server' : 'channel';
  const [openSection, setOpenSection] = useState(defaultSection);

  const toggleSection = (key) => {
    easeLayout();
    setOpenSection((prev) => (prev === key ? '' : key));
  };

  const serverValue =
    selectedServerName ||
    servers.find((x) => x.id === selectedServerId)?.name ||
    '';
  const channelValue =
    selectedChannelName ||
    channels.find((x) => x.id === selectedChannelId)?.name ||
    '';
  const threadValue =
    selectedThreadName ||
    ((threadName || '').trim() ? (threadName || '').trim() : '') ||
    threads.find((x) => x.id === selectedThreadId)?.name ||
    '';

  const sections = [
    {
      key: 'server',
      title: 'Server',
      value: serverValue,
      render: () => (
        <PickerOptionList
          items={servers}
          selectedId={selectedServerId}
          emptyText={serverEmptyText}
          onSelect={(id) => {
            onSelectServer?.(id);
            easeLayout();
            setOpenSection('channel');
          }}
          onCloseAfterSelect={false}
          onClose={onClose}
          maxHeight={210}
        />
      ),
    },
    {
      key: 'channel',
      title: 'Channel',
      value: channelValue,
      render: () => (
        <PickerOptionList
          items={channels}
          selectedId={selectedChannelId}
          emptyText={channelEmptyText}
          onSelect={(id) => {
            onSelectChannel?.(id);
            easeLayout();
            setOpenSection('');
          }}
          onCloseAfterSelect={false}
          onClose={onClose}
          maxHeight={230}
        />
      ),
    },
    {
      key: 'thread',
      title: 'Thread (Optional)',
      value: threadValue || 'None',
      render: () => (
        <PickerOptionList
          items={threads}
          selectedId={selectedThreadId}
          emptyText={threadEmptyText}
          allowClear
          actionLabel="New Thread"
          actionActive={!!(threadName || '').trim()}
          actionSubtitle={
            (threadName || '').trim() ? (threadName || '').trim() : ''
          }
          onAction={() => {
            onClose?.();
            onCreateThread?.();
          }}
          onSelect={(id) => {
            onSelectThread?.(id);
            easeLayout();
            setOpenSection('');
          }}
          onCloseAfterSelect={false}
          onClose={onClose}
          maxHeight={230}
        />
      ),
    },
  ];

  return (
    <CenterModal visible={visible} onClose={onClose} padding={16}>
      <View
        style={{
          backgroundColor: colors.card,
          borderRadius: RADIUS.card,
          borderWidth: 1,
          borderColor: colors.border,
          padding: 16,
          maxHeight: Math.round(Dimensions.get('window').height * 0.84),
        }}
      >
        <ModalHeader title="Destination" onClose={onClose} />

        <View>
          {sections.map((sec, idx) => {
            const isOpen = openSection === sec.key;
            return (
              <View
                key={sec.key}
                style={{
                  backgroundColor: colors.cardAlt,
                  borderRadius: RADIUS.field,
                  borderWidth: 1,
                  borderColor: isOpen ? colors.accentBorder : colors.border,
                  marginBottom: idx === sections.length - 1 ? 0 : 10,
                  overflow: 'hidden',
                }}
              >
                <Pressable
                  onPress={() => toggleSection(sec.key)}
                  style={({ pressed }) => ({
                    minHeight: BTN_HEIGHT,
                    paddingHorizontal: 14,
                    paddingVertical: 10,
                    backgroundColor: pressed ? colors.hoverFill : 'transparent',
                    flexDirection: 'row',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 10,
                  })}
                >
                  <View style={{ flex: 1 }}>
                    <Text numberOfLines={1} style={styles.medium}>
                      {sec.title}
                    </Text>
                    {sec.value ? (
                      <Text
                        numberOfLines={1}
                        style={[
                          styles.small,
                          {
                            color: sec.value === 'None' ? colors.muted : colors.accent,
                            marginTop: 2,
                          },
                        ]}
                      >
                        {sec.value}
                      </Text>
                    ) : null}
                  </View>
                  <Feather
                    name={isOpen ? 'minus' : 'plus'}
                    size={16}
                    color={isOpen ? colors.accent : colors.muted}
                  />
                </Pressable>

                {isOpen ? (
                  <View>
                    <View style={styles.divider} />
                    <View style={{ backgroundColor: colors.bg }}>{sec.render()}</View>
                  </View>
                ) : null}
              </View>
            );
          })}
        </View>

        <View style={{ marginTop: 14 }}>
          <Button medium title="Done" onPress={onClose} />
        </View>
      </View>
    </CenterModal>
  );
}

export function LayoutEditorWindow({ mode, f, setF, files, autoSplit }) {
  const isEmbed = mode === 'Embed';
  return (
    <View style={{ paddingBottom: 16 }}>
      {isEmbed ? (
        <Embeds
          embeds={f.embeds || []}
          onChange={(embeds) => setF((old) => ({ ...old, embeds }))}
          files={files}
          autoSplit={autoSplit}
        />
      ) : (
        <Blocks
          blocks={f.blocks || []}
          onChange={(blocks) => setF((old) => ({ ...old, blocks }))}
          files={files}
          autoSplit={autoSplit}
        />
      )}
    </View>
  );
}

export function SavedMessagesWindow({ items, onUse, onDelete, onBack }) {
  const { colors, styles } = useTheme();
  const [search, setSearch] = useState('');
  const q = search.trim().toLowerCase();
  const filtered = q
    ? (items || []).filter(
        (x) =>
          (x.title || '').toLowerCase().includes(q) ||
          (x.snippet || '').toLowerCase().includes(q)
      )
    : items || [];

  return (
    <View style={{ flex: 1 }}>
      <ScreenHeader title="Saved Messages" onBack={onBack} />

      <FocusScrollView
        style={{ flex: 1 }}
        contentContainerStyle={{ paddingHorizontal: 18, paddingBottom: 42 }}
      >
        <TextInput
          value={search}
          onChangeText={setSearch}
          placeholder="Search saved messages..."
          placeholderTextColor={colors.muted}
          style={[styles.input, { height: BTN_HEIGHT, paddingVertical: 0 }]}
        />

        {filtered.length === 0 ? (
          <View style={styles.card}>
            <Text style={[styles.muted, { textAlign: 'center', paddingVertical: 16, marginBottom: 0 }]}>
              No saved messages yet. Tap Save inside New Message to store reusable drafts or
              templates.
            </Text>
          </View>
        ) : (
          filtered.map((item) => (
            <View key={item.id} style={styles.card}>
              <View
                style={{ flexDirection: 'row', justifyContent: 'space-between', marginBottom: 4 }}
              >
                <Text numberOfLines={1} style={[styles.medium, { flex: 1 }]}>
                  {item.title || 'Untitled Message'}
                </Text>
                <Text style={[styles.smallMedium, { color: colors.accent }]}>{item.type || 'Plain'}</Text>
              </View>
              <Text numberOfLines={2} style={[styles.muted, { marginBottom: 10 }]}>
                {item.snippet || '(No text content)'}
              </Text>
              <View style={{ flexDirection: 'row', gap: 10 }}>
                <View style={{ flex: 1 }}>
                  <Button title="Load" icon="edit-3" onPress={() => onUse(item)} />
                </View>
                <View style={{ flex: 1 }}>
                  <Button
                    danger
                    title="Delete"
                    icon="trash-2"
                    onPress={() => onDelete(item.id)}
                  />
                </View>
              </View>
            </View>
          ))
        )}
      </FocusScrollView>
    </View>
  );
}

export function EditHistoryWindow({ history, loadingId, onPick, onDelete, onClear, onBack }) {
  const { colors, styles } = useTheme();
  return (
    <View style={{ flex: 1 }}>
      <ScreenHeader title="Sent Messages" onBack={onBack} />

      <FocusScrollView
        style={{ flex: 1 }}
        contentContainerStyle={{ paddingHorizontal: 18, paddingBottom: 42 }}
      >
        {history.length === 0 ? (
          <View style={styles.card}>
            <Text style={[styles.muted, { textAlign: 'center', paddingVertical: 16, marginBottom: 0 }]}>
              No recently sent messages on this device yet.
            </Text>
          </View>
        ) : (
          history.map((item) => (
            <View key={item.id} style={styles.card}>
              <View
                style={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 8,
                  marginBottom: 2,
                }}
              >
                <Text numberOfLines={1} style={[styles.medium, { flex: 1 }]}>
                  {item.channelName || 'Discord Channel'}
                </Text>
                {item.senderName ? (
                  <Text numberOfLines={1} style={[styles.smallMedium, { color: colors.accent }]}>
                    {item.senderName}
                  </Text>
                ) : null}
              </View>
              <Text numberOfLines={2} style={[styles.muted, { marginBottom: 10 }]}>
                {item.snippet || '(Attachment / Embed / Components)'}
              </Text>
              <View style={{ flexDirection: 'row', gap: 8 }}>
                <View style={{ flex: 1 }}>
                  <Button
                    compact
                    title={loadingId === item.id ? 'Loading...' : 'Edit'}
                    icon="edit-2"
                    disabled={!!loadingId}
                    onPress={() => onPick(item)}
                    style={{ paddingHorizontal: 8 }}
                  />
                </View>
                <View style={{ flex: 1 }}>
                  <Button
                    compact
                    danger
                    title="Delete"
                    icon="trash-2"
                    disabled={!!loadingId}
                    onPress={() => onDelete(item)}
                    style={{ paddingHorizontal: 8 }}
                  />
                </View>
                <View style={{ flex: 1 }}>
                  <Button
                    compact
                    quiet
                    title="Clear"
                    icon="x"
                    disabled={!!loadingId}
                    onPress={() => onClear(item)}
                    style={{ paddingHorizontal: 8 }}
                  />
                </View>
              </View>
            </View>
          ))
        )}
      </FocusScrollView>
    </View>
  );
}
