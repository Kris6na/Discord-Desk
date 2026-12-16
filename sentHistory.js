import { useState } from 'react';
import { View, Text, Keyboard } from 'react-native';
import {
  Button,
  Field,
  IconButton,
  ActionSheetMenu,
  CenterModal,
  FocusScrollView,
  ScreenHeader,
  useTheme,
  showAlert,
} from './ui';
import { parseMessageRef } from './api';

export function EditHistoryWindow({
  history,
  loadingId,
  onPick,
  onReuse,
  onLoadByLink,
  onDelete,
  onClear,
  onClearAll,
  onBack,
}) {
  const { colors, styles } = useTheme();
  const [linkModalOpen, setLinkModalOpen] = useState(false);
  const [linkDraft, setLinkDraft] = useState('');
  const [headerMenuOpen, setHeaderMenuOpen] = useState(false);
  const [selectedItem, setSelectedItem] = useState(null);

  const parsedLink = parseMessageRef(linkDraft);
  const linkValid = Boolean(parsedLink?.isLink && parsedLink.channelId && parsedLink.messageId);

  const submitLink = (mode) => {
    if (!linkValid || !onLoadByLink) return;
    setLinkModalOpen(false);
    const target = {
      guildId: parsedLink.guildId,
      channelId: parsedLink.channelId,
      messageId: parsedLink.messageId,
      mode,
    };
    setLinkDraft('');
    onLoadByLink(target);
  };

  const confirmClearAll = () => {
    if (!history || !history.length || !onClearAll) return;
    showAlert(
      'Clear sent history?',
      'This clears the local list on this device. Messages on Discord will not be deleted.',
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Clear All', style: 'destructive', onPress: onClearAll },
      ]
    );
  };

  const headerMoreButton = (
    <IconButton
      compact
      icon="more-horizontal"
      accessibilityLabel="Sent messages actions"
      disabled={!!loadingId}
      onPress={() => {
        Keyboard.dismiss();
        setHeaderMenuOpen(true);
      }}
    />
  );

  return (
    <View style={{ flex: 1 }}>
      <ScreenHeader title="Sent Messages" onBack={onBack} right={headerMoreButton} />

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
          history.map((item) => {
            const isLoadingThis =
              loadingId === item.id || loadingId === `reuse:${item.id}`;
            return (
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
                <View style={{ flexDirection: 'row', gap: 8, alignItems: 'center' }}>
                  <View style={{ flex: 1 }}>
                    <Button
                      compact
                      title={isLoadingThis ? 'Loading...' : 'Edit'}
                      icon="edit-2"
                      disabled={!!loadingId}
                      onPress={() => onPick(item)}
                    />
                  </View>
                  <IconButton
                    compact
                    icon="more-horizontal"
                    accessibilityLabel="More options for sent message"
                    disabled={!!loadingId}
                    onPress={() => setSelectedItem(item)}
                  />
                </View>
              </View>
            );
          })
        )}
      </FocusScrollView>

      <ActionSheetMenu
        visible={headerMenuOpen}
        title="Sent Messages"
        onClose={() => setHeaderMenuOpen(false)}
        actions={[
          onLoadByLink
            ? {
                key: 'load-link',
                icon: 'link',
                label: 'Load by message link',
                tone: 'accent',
                onPress: () => {
                  setLinkDraft('');
                  setLinkModalOpen(true);
                },
              }
            : null,
          onClearAll
            ? {
                key: 'clear-all',
                icon: 'trash-2',
                label: 'Clear all history',
                tone: 'danger',
                disabled: !history || history.length === 0,
                onPress: confirmClearAll,
              }
            : null,
        ]}
      />

      <ActionSheetMenu
        visible={!!selectedItem}
        title={selectedItem?.channelName || 'Sent Message'}
        subtitle={selectedItem?.senderName || ''}
        onClose={() => setSelectedItem(null)}
        actions={
          selectedItem
            ? [
                onReuse
                  ? {
                      key: 'reuse',
                      icon: 'copy',
                      label: 'Reuse as new draft',
                      onPress: () => onReuse(selectedItem),
                    }
                  : null,
                {
                  key: 'clear',
                  icon: 'x',
                  label: 'Remove from history',
                  onPress: () => onClear(selectedItem),
                },
                {
                  key: 'delete',
                  icon: 'trash-2',
                  label: 'Delete from Discord',
                  tone: 'danger',
                  onPress: () => onDelete(selectedItem),
                },
              ]
            : []
        }
      />

      <CenterModal
        visible={linkModalOpen}
        onClose={() => setLinkModalOpen(false)}
        padding={20}
      >
        <View style={styles.card}>
          <Text style={[styles.title, { marginBottom: 4 }]}>Load by Message Link</Text>
          <Text style={[styles.muted, { marginBottom: 10 }]}>
            Paste a Discord message link to edit a bot message or reuse any message as a new draft.
          </Text>
          <Field
            label="Discord message link"
            value={linkDraft}
            onChangeText={setLinkDraft}
            autoCapitalize="none"
            autoCorrect={false}
            placeholder="https://discord.com/channels/..."
          />
          {linkDraft.trim() && !linkValid ? (
            <Text style={[styles.muted, { color: colors.dangerText, marginBottom: 10 }]}>
              Paste a full Discord message link (Copy Message Link in Discord).
            </Text>
          ) : null}
          <View style={{ flexDirection: 'row', gap: 8, marginTop: 4 }}>
            <View style={{ flex: 1 }}>
              <Button
                compact
                title="Edit"
                icon="edit-2"
                disabled={!linkValid || !!loadingId}
                onPress={() => submitLink('edit')}
                style={{ paddingHorizontal: 8 }}
              />
            </View>
            <View style={{ flex: 1 }}>
              <Button
                compact
                quiet
                title="Reuse as New"
                icon="copy"
                disabled={!linkValid || !!loadingId}
                onPress={() => submitLink('reuse')}
                style={{ paddingHorizontal: 8 }}
              />
            </View>
          </View>
          <View style={{ marginTop: 8 }}>
            <Button compact quiet title="Cancel" onPress={() => setLinkModalOpen(false)} />
          </View>
        </View>
      </CenterModal>
    </View>
  );
}
