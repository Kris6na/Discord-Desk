import { useState } from 'react';
import { View, Text, Pressable, ScrollView, TextInput, Image, Dimensions } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { Button, CenterModal, FocusScrollView, easeLayout, s, c, FONT, BTN_HEIGHT } from './ui';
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
    const srvs = Array.isArray(b.servers) ? b.servers : [];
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

const MODAL_MIN_HEIGHT = 180;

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
          borderRadius: 12,
          borderWidth: 1,
          borderColor: active ? c.accent : c.border,
          backgroundColor: active ? '#132927' : pressed ? '#252E38' : c.cardAlt,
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
          borderColor: c.border,
          backgroundColor: active ? '#132927' : pressed ? c.cardAlt : 'transparent',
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
          <Text style={[s.medium, { color: noneActive ? c.accent : c.muted }]}>None</Text>
          {noneActive ? <Feather name="check" size={16} color={c.accent} /> : null}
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
            <Text numberOfLines={1} style={[s.medium, { color: c.accent }]}>
              + {actionLabel}
            </Text>
            {actionSubtitle ? (
              <Text numberOfLines={1} style={[s.muted, { marginBottom: 0 }]}>
                {actionSubtitle}
              </Text>
            ) : null}
          </View>
          {actionActive ? <Feather name="check" size={16} color={c.accent} /> : null}
        </Pressable>
      ) : null}

      {listItems.length === 0 ? (
        <Text style={[s.muted, { paddingVertical: 20, textAlign: 'center', marginBottom: 0 }]}>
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
                          borderColor: c.border,
                          backgroundColor: c.bg,
                        }
                  }
                >
                  <Text
                    style={[
                      s.smallMedium,
                      {
                        color: c.muted,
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
                {validAvatar ? (
                  <Image
                    source={{ uri: item.avatarUrl }}
                    style={{ width: 28, height: 28, borderRadius: 14 }}
                  />
                ) : null}
                <View style={{ flex: 1 }}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                    <Text numberOfLines={1} style={[s.medium, { flexShrink: 1 }]}>
                      {item.name}
                    </Text>
                    {item.badge ? (
                      <View
                        style={{
                          paddingHorizontal: 6,
                          paddingVertical: 1,
                          borderRadius: 5,
                          backgroundColor: '#132927',
                          borderWidth: 1,
                          borderColor: c.accent,
                        }}
                      >
                        <Text style={{ fontFamily: FONT.medium, fontSize: 10, color: c.accent }}>
                          {item.badge}
                        </Text>
                      </View>
                    ) : null}
                  </View>
                  {item.subtitle ? (
                    <Text numberOfLines={1} style={[s.muted, { marginBottom: 0 }]}>
                      {item.subtitle}
                    </Text>
                  ) : null}
                </View>
                {active ? <Feather name="check" size={16} color={c.accent} /> : null}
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
  return (
    <CenterModal visible={visible} onClose={onClose} padding={16}>
      <View
        style={{
          backgroundColor: c.card,
          borderRadius: 18,
          borderWidth: 1,
          borderColor: c.border,
          padding: 16,
          minHeight: MODAL_MIN_HEIGHT,
          maxHeight: Math.round(Dimensions.get('window').height * 0.84),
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
          <Text style={s.title}>{title}</Text>
          <Pressable onPress={onClose} style={{ padding: 6 }}>
            <Feather name="x" size={20} color={c.muted} />
          </Pressable>
        </View>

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
          cardMode
        />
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
          backgroundColor: c.card,
          borderRadius: 18,
          borderWidth: 1,
          borderColor: c.border,
          padding: 16,
          maxHeight: Math.round(Dimensions.get('window').height * 0.84),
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
          <Text style={s.title}>Destination</Text>
          <Pressable onPress={onClose} style={{ padding: 6 }}>
            <Feather name="x" size={20} color={c.muted} />
          </Pressable>
        </View>

        <View>
          {sections.map((sec, idx) => {
            const isOpen = openSection === sec.key;
            return (
              <View
                key={sec.key}
                style={{
                  backgroundColor: c.cardAlt,
                  borderRadius: 12,
                  borderWidth: 1,
                  borderColor: isOpen ? c.accent : c.border,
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
                    backgroundColor: pressed ? '#252E38' : 'transparent',
                    flexDirection: 'row',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 10,
                  })}
                >
                  <View style={{ flex: 1 }}>
                    <Text numberOfLines={1} style={s.medium}>
                      {sec.title}
                    </Text>
                    {sec.value ? (
                      <Text
                        numberOfLines={1}
                        style={[
                          s.small,
                          {
                            color: sec.value === 'None' ? c.muted : c.accent,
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
                    color={isOpen ? c.accent : c.muted}
                  />
                </Pressable>

                {isOpen ? (
                  <View>
                    <View style={s.divider} />
                    <View style={{ backgroundColor: c.bg }}>{sec.render()}</View>
                  </View>
                ) : null}
              </View>
            );
          })}
        </View>

        <View style={{ marginTop: 14 }}>
          <Button compact title="Done" onPress={onClose} />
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
      <View
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'space-between',
          paddingHorizontal: 18,
          paddingTop: 18,
          paddingBottom: 12,
        }}
      >
        <Pressable
          onPress={onBack}
          style={{
            height: BTN_HEIGHT,
            paddingRight: 10,
            flexDirection: 'row',
            alignItems: 'center',
            gap: 6,
          }}
        >
          <Feather name="arrow-left" size={16} color={c.accent} />
          <Text style={[s.medium, { color: c.accent }]}>Back</Text>
        </Pressable>
        <Text style={s.title}>Saved Messages</Text>
        <View style={{ width: 72 }} />
      </View>

      <FocusScrollView
        style={{ flex: 1 }}
        contentContainerStyle={{ paddingHorizontal: 18, paddingBottom: 42 }}
      >
        <TextInput
          value={search}
          onChangeText={setSearch}
          placeholder="Search saved messages..."
          placeholderTextColor={c.muted}
          style={s.input}
        />

        {filtered.length === 0 ? (
          <View style={s.card}>
            <Text style={[s.muted, { textAlign: 'center', paddingVertical: 16 }]}>
              No saved messages yet. Tap Save inside New Message to store reusable drafts or
              templates.
            </Text>
          </View>
        ) : (
          filtered.map((item) => (
            <View key={item.id} style={s.card}>
              <View
                style={{ flexDirection: 'row', justifyContent: 'space-between', marginBottom: 4 }}
              >
                <Text numberOfLines={1} style={[s.medium, { flex: 1 }]}>
                  {item.title || 'Untitled Message'}
                </Text>
                <Text style={[s.smallMedium, { color: c.accent }]}>{item.type || 'Plain'}</Text>
              </View>
              <Text numberOfLines={2} style={[s.muted, { marginBottom: 10 }]}>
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
  return (
    <View style={{ flex: 1 }}>
      <View
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'space-between',
          paddingHorizontal: 18,
          paddingTop: 18,
          paddingBottom: 12,
        }}
      >
        <Pressable
          onPress={onBack}
          style={{
            height: BTN_HEIGHT,
            paddingRight: 10,
            flexDirection: 'row',
            alignItems: 'center',
            gap: 6,
          }}
        >
          <Feather name="arrow-left" size={16} color={c.accent} />
          <Text style={[s.medium, { color: c.accent }]}>Back</Text>
        </Pressable>
        <Text style={s.title}>Sent Messages</Text>
        <View style={{ width: 72 }} />
      </View>

      <FocusScrollView
        style={{ flex: 1 }}
        contentContainerStyle={{ paddingHorizontal: 18, paddingBottom: 42 }}
      >
        {history.length === 0 ? (
          <View style={s.card}>
            <Text style={[s.muted, { textAlign: 'center', paddingVertical: 16 }]}>
              No recently sent messages on this device yet.
            </Text>
          </View>
        ) : (
          history.map((item) => (
            <View key={item.id} style={s.card}>
              <View
                style={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 8,
                  marginBottom: 2,
                }}
              >
                <Text numberOfLines={1} style={[s.medium, { flex: 1 }]}>
                  {item.channelName || 'Discord Channel'}
                </Text>
                {item.senderName ? (
                  <Text numberOfLines={1} style={[s.smallMedium, { color: c.accent }]}>
                    {item.senderName}
                  </Text>
                ) : null}
              </View>
              <Text numberOfLines={2} style={[s.muted, { marginBottom: 10 }]}>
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
