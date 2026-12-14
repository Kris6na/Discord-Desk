import { useState } from 'react';
import { View, Text, Pressable, ScrollView, TextInput, Image } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { Button, CenterModal, FocusScrollView, s, c, FONT, BTN_HEIGHT } from './ui';
import { Embeds, Blocks } from './editors';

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

export function channelDisplay(list, id) {
  if (!id) return '';
  const hit = (list || []).find((x) => x.id === id);
  return hit ? hit.label || hit.name : `Channel (${id})`;
}

const SINGLE_ENTRY_HEIGHT = 76;

function PickerOptionList({
  items,
  selectedId,
  emptyText = 'No items available.',
  allowClear = false,
  actionLabel = '',
  actionSubtitle = '',
  actionIcon = 'plus',
  actionActive = false,
  onAction,
  onSelect,
  onCloseAfterSelect = true,
  onClose,
}) {
  const listItems = items || [];
  const singleEntry = listItems.length === 1 && !allowClear && !actionLabel;
  const rowMinHeight = singleEntry ? SINGLE_ENTRY_HEIGHT : BTN_HEIGHT;
  const noneActive = !selectedId && !actionActive;

  let lastGroup = null;

  return (
    <ScrollView keyboardShouldPersistTaps="handled" style={{ maxHeight: 460 }}>
      {allowClear ? (
        <Pressable
          onPress={() => {
            onSelect('');
            if (onCloseAfterSelect) onClose?.();
          }}
          style={{
            minHeight: rowMinHeight,
            borderRadius: 10,
            paddingHorizontal: 12,
            marginBottom: 6,
            backgroundColor: noneActive ? '#132927' : c.cardAlt,
            borderWidth: noneActive ? 1 : 0,
            borderColor: c.accent,
            flexDirection: 'row',
            alignItems: 'center',
            justifyContent: 'space-between',
          }}
        >
          <Text style={[s.muted, { marginBottom: 0 }]}>None</Text>
          {noneActive ? <Feather name="check" size={16} color={c.accent} /> : null}
        </Pressable>
      ) : null}

      {actionLabel && onAction ? (
        <Pressable
          onPress={() => {
            onAction();
          }}
          style={{
            minHeight: rowMinHeight,
            borderRadius: 10,
            paddingHorizontal: 12,
            paddingVertical: 8,
            marginBottom: 6,
            backgroundColor: actionActive ? '#132927' : c.cardAlt,
            borderWidth: 1,
            borderColor: actionActive ? c.accent : c.border,
            flexDirection: 'row',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 8,
          }}
        >
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flex: 1 }}>
            <Feather name={actionIcon} size={16} color={c.accent} />
            <View style={{ flex: 1 }}>
              <Text numberOfLines={1} style={[s.medium, { color: c.accent }]}>
                {actionLabel}
              </Text>
              {actionSubtitle ? (
                <Text numberOfLines={1} style={[s.muted, { marginBottom: 0 }]}>
                  {actionSubtitle}
                </Text>
              ) : null}
            </View>
          </View>
          {actionActive ? <Feather name="check" size={16} color={c.accent} /> : null}
        </Pressable>
      ) : null}

      {listItems.length === 0 ? (
        <Text style={[s.muted, { paddingVertical: 18, textAlign: 'center' }]}>
          {emptyText}
        </Text>
      ) : (
        listItems.map((item) => {
          const active = item.id === selectedId;
          const showGroup = item.group && item.group !== lastGroup;
          if (item.group) lastGroup = item.group;
          const validAvatar =
            typeof item.avatarUrl === 'string' && /^https?:\/\/\S+$/.test(item.avatarUrl);
          return (
            <View key={item.id}>
              {showGroup ? (
                <Text
                  style={[
                    s.smallMedium,
                    {
                      color: c.muted,
                      textTransform: 'uppercase',
                      letterSpacing: 0.6,
                      marginTop: 6,
                      marginBottom: 6,
                    },
                  ]}
                >
                  {item.group}
                </Text>
              ) : null}
              <Pressable
                onPress={() => {
                  onSelect(item.id);
                  if (onCloseAfterSelect) onClose?.();
                }}
                style={{
                  minHeight: rowMinHeight,
                  borderRadius: 10,
                  paddingHorizontal: 12,
                  paddingVertical: singleEntry ? 14 : 8,
                  marginBottom: 6,
                  backgroundColor: active ? '#132927' : c.cardAlt,
                  borderWidth: active ? 1 : 0,
                  borderColor: c.accent,
                  flexDirection: 'row',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 10,
                }}
              >
                {validAvatar ? (
                  <Image
                    source={{ uri: item.avatarUrl }}
                    style={{ width: 28, height: 28, borderRadius: 14 }}
                  />
                ) : item.icon ? (
                  <View
                    style={{
                      width: 28,
                      height: 28,
                      borderRadius: 14,
                      backgroundColor: active ? '#132927' : c.cardAlt,
                      alignItems: 'center',
                      justifyContent: 'center',
                    }}
                  >
                    <Feather
                      name={item.icon}
                      size={14}
                      color={active ? c.accent : c.muted}
                    />
                  </View>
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
  actionIcon = 'plus',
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
          padding: 16,
          maxHeight: '88%',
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
          actionIcon={actionIcon}
          actionActive={actionActive}
          onAction={onAction}
          onSelect={onSelect}
          onCloseAfterSelect
          onClose={onClose}
        />
      </View>
    </CenterModal>
  );
}

export function DestinationThreePanelModal({
  visible,
  servers = [],
  selectedServerId = '',
  serverEmptyText = 'No servers available.',
  channels = [],
  selectedChannelId = '',
  channelEmptyText = 'No channels available.',
  threads = [],
  selectedThreadId = '',
  threadName = '',
  threadEmptyText = 'No threads available.',
  onSelectServer,
  onSelectChannel,
  onSelectThread,
  onCreateThread,
  onClose,
}) {
  const [panel, setPanel] = useState('server'); // 'server' | 'channel' | 'thread'

  const panels = [
    { key: 'server', label: 'Server', icon: 'server' },
    { key: 'channel', label: 'Channel', icon: 'hash' },
    { key: 'thread', label: 'Thread', icon: 'corner-down-right' },
  ];

  return (
    <CenterModal visible={visible} onClose={onClose} padding={16}>
      <View
        style={{
          backgroundColor: c.card,
          borderRadius: 18,
          padding: 16,
          maxHeight: '88%',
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

        <View style={{ flexDirection: 'row', gap: 6, marginBottom: 12 }}>
          {panels.map((p) => {
            const active = panel === p.key;
            return (
              <Pressable
                key={p.key}
                onPress={() => setPanel(p.key)}
                style={{
                  flex: 1,
                  height: 36,
                  borderRadius: 10,
                  backgroundColor: active ? '#132927' : c.cardAlt,
                  borderWidth: 1,
                  borderColor: active ? c.accent : c.border,
                  flexDirection: 'row',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: 6,
                }}
              >
                <Feather name={p.icon} size={13} color={active ? c.accent : c.muted} />
                <Text
                  numberOfLines={1}
                  style={[s.smallMedium, { color: active ? c.accent : c.text }]}
                >
                  {p.label}
                </Text>
              </Pressable>
            );
          })}
        </View>

        {panel === 'server' ? (
          <PickerOptionList
            items={servers}
            selectedId={selectedServerId}
            emptyText={serverEmptyText}
            onSelect={(id) => {
              onSelectServer?.(id);
              setPanel('channel');
            }}
            onCloseAfterSelect={false}
            onClose={onClose}
          />
        ) : null}

        {panel === 'channel' ? (
          <PickerOptionList
            items={channels}
            selectedId={selectedChannelId}
            emptyText={channelEmptyText}
            onSelect={(id) => {
              onSelectChannel?.(id);
              setPanel('thread');
            }}
            onCloseAfterSelect={false}
            onClose={onClose}
          />
        ) : null}

        {panel === 'thread' ? (
          <PickerOptionList
            items={threads}
            selectedId={selectedThreadId}
            emptyText={threadEmptyText}
            allowClear
            actionLabel="Create New Thread"
            actionIcon="plus"
            actionActive={!!(threadName || '').trim()}
            actionSubtitle={
              (threadName || '').trim() ? `New thread: ${(threadName || '').trim()}` : ''
            }
            onAction={() => {
              onClose?.();
              onCreateThread?.();
            }}
            onSelect={(id) => {
              onSelectThread?.(id);
              onClose?.();
            }}
            onCloseAfterSelect
            onClose={onClose}
          />
        ) : null}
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
