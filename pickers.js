import { useState, useEffect } from 'react';
import { View, Text, TextInput, Pressable, ScrollView, Dimensions } from 'react-native';
import { Feather } from '@expo/vector-icons';
import {
  Button,
  AvatarBadge,
  CenterModal,
  SegmentedTabs,
  ModalHeader,
  useTheme,
  RADIUS,
  easeLayout,
  FONT,
  SIZE,
  BTN_HEIGHT,
} from './ui';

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
  const [query, setQuery] = useState('');
  const allItems = items || [];
  const showSearch = allItems.length > 5;
  const q = showSearch ? query.trim().toLowerCase() : '';
  const listItems = q
    ? allItems.filter((it) =>
        `${it.name || ''} ${it.subtitle || ''} ${it.group || ''}`
          .toLowerCase()
          .includes(q)
      )
    : allItems;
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
    <View>
      {showSearch ? (
        <View
          style={{
            flexDirection: 'row',
            alignItems: 'center',
            gap: 8,
            paddingHorizontal: 12,
            height: BTN_HEIGHT,
            backgroundColor: colors.cardAlt,
            borderBottomWidth: 1,
            borderColor: colors.border,
          }}
        >
          <Feather name="search" size={14} color={colors.muted} />
          <TextInput
            value={query}
            onChangeText={setQuery}
            placeholder="Search..."
            placeholderTextColor={colors.muted}
            autoCapitalize="none"
            autoCorrect={false}
            style={{
              flex: 1,
              fontFamily: FONT.regular,
              fontSize: SIZE.body,
              color: colors.text,
              paddingVertical: 0,
            }}
          />
          {query ? (
            <Pressable
              accessibilityLabel="Clear search"
              onPress={() => setQuery('')}
              hitSlop={6}
              style={{ padding: 4 }}
            >
              <Feather name="x" size={14} color={colors.muted} />
            </Pressable>
          ) : null}
        </View>
      ) : null}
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
          {q ? 'No matching results.' : emptyText}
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
    </View>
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
  hideThread = false,
  onSelectServer,
  onSelectChannel,
  onSelectThread,
  onCreateThread,
  onClose,
}) {
  const { colors, styles } = useTheme();
  const [openSection, setOpenSection] = useState('');
  useEffect(() => {
    if (visible) setOpenSection(!selectedServerId ? 'server' : !selectedChannelId ? 'channel' : '');
  }, [visible]);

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
            setOpenSection(hideThread ? '' : 'thread');
          }}
          onCloseAfterSelect={false}
          onClose={onClose}
          maxHeight={230}
        />
      ),
    },
    !hideThread
      ? {
          key: 'thread',
          title: 'Thread (Optional)',
          value: threadValue || 'None',
          render: () => (
            <PickerOptionList
              items={threads}
              selectedId={selectedThreadId}
              emptyText={threadEmptyText}
              allowClear
              actionLabel={onCreateThread ? 'New Thread' : ''}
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
        }
      : null,
  ].filter(Boolean);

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
          <Button title="Done" onPress={onClose} />
        </View>
      </View>
    </CenterModal>
  );
}

export function ParentMessagePickerModal({
  visible,
  sentItems = [],
  savedItems = [],
  selectedSentId = '',
  selectedSavedId = '',
  onSelectSent,
  onSelectSaved,
  onClose,
}) {
  const { colors } = useTheme();
  const [tab, setTab] = useState('sent');

  const eligibleSent = (sentItems || [])
    .filter((item) => item && !item.threadId)
    .map((item) => ({
      id: item.id,
      icon: 'message-circle',
      name: item.channelName || 'Discord Channel',
      badge: item.senderName || '',
      subtitle: item.snippet || '(Attachment / Embed / Components)',
    }));

  const savedList = (savedItems || []).map((item) => ({
    id: item.id,
    icon: 'bookmark',
    name: item.title || 'Untitled Message',
    badge: item.type || 'Plain',
    subtitle: item.snippet || '(No text content)',
  }));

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
        <ModalHeader title="Select Parent Message" onClose={onClose} />

        <SegmentedTabs
          options={[
            { value: 'sent', label: 'Sent Messages' },
            { value: 'saved', label: 'Saved Messages' },
          ]}
          value={tab}
          onChange={(v) => {
            easeLayout();
            setTab(v);
          }}
          height={38}
          fontSize={SIZE.body}
          style={{ marginBottom: 12 }}
        />

        <View
          style={{
            backgroundColor: colors.bg,
            borderRadius: RADIUS.field,
            borderWidth: 1,
            borderColor: colors.border,
            overflow: 'hidden',
          }}
        >
          {tab === 'sent' ? (
            <PickerOptionList
              items={eligibleSent}
              selectedId={selectedSentId}
              emptyText="No eligible sent messages on this device yet."
              onSelect={(id) => onSelectSent?.(id)}
              onCloseAfterSelect
              onClose={onClose}
            />
          ) : (
            <PickerOptionList
              items={savedList}
              selectedId={selectedSavedId}
              emptyText="No saved messages on this device yet."
              onSelect={(id) => onSelectSaved?.(id)}
              onCloseAfterSelect
              onClose={onClose}
            />
          )}
        </View>
      </View>
    </CenterModal>
  );
}
