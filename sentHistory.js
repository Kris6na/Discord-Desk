import { useState } from 'react';
import { LinkStatus } from './linkCheck';
import { BAD_LINK } from './errors';
import { View, Text, Keyboard } from 'react-native';
import * as Clipboard from 'expo-clipboard';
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
  showToast,
} from './ui';
import { parseMessageRef } from './api';

export function EditHistoryWindow({
  history,
  loadingId,
  onPick,
  onSaveAsDraft,
  onAddByLink,
  onDelete,
  onClear,
  onClearAll,
  onBack,
}) {
  const { colors, styles } = useTheme();
  const [addModalOpen, setAddModalOpen] = useState(false);
  const [linkDraft, setLinkDraft] = useState('');
  const [linkError, setLinkError] = useState('');
  const [linkChecking, setLinkChecking] = useState(false);
  const [headerMenuOpen, setHeaderMenuOpen] = useState(false);
  const [selectedItem, setSelectedItem] = useState(null);

  const parsedLink = parseMessageRef(linkDraft);
  const linkValid = Boolean(parsedLink?.isLink && parsedLink.channelId && parsedLink.messageId);

  const submitAddMessage = async () => {
    if (linkChecking || !onAddByLink) return;
    if (!linkValid) {
      setLinkError(BAD_LINK);
      return;
    }
    setLinkError('');
    setLinkChecking(true);
    const error = await onAddByLink({
      guildId: parsedLink.guildId,
      channelId: parsedLink.channelId,
      messageId: parsedLink.messageId,
    });
    setLinkChecking(false);
    if (error) {
      setLinkError(error);
      return;
    }
    setAddModalOpen(false);
    setLinkDraft('');
  };

  const confirmClearAll = () => {
    if (!history || !history.length || !onClearAll) return;
    showAlert(
      'Clear history?',
      'This clears the local list on this device. Messages on Discord will not be deleted.',
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Clear', style: 'destructive', onPress: onClearAll },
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
              loadingId === item.id ||
              loadingId === `save:${item.id}`;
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
                  {(item.partIds?.length || item.partCount || 1) > 1 ? (
                    <Text numberOfLines={1} style={[styles.smallMedium, { color: colors.muted }]}>
                      {item.partIds?.length || item.partCount} parts
                    </Text>
                  ) : null}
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
                      title={isLoadingThis ? 'Working...' : 'Edit'}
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
          onAddByLink
            ? {
                key: 'add-message',
                icon: 'plus',
                label: 'Add by message link',
                tone: 'accent',
                onPress: () => {
                  setLinkDraft('');
                  setAddModalOpen(true);
                },
              }
            : null,
          onClearAll
            ? {
                key: 'clear-all',
                icon: 'trash-2',
                label: 'Clear history',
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
                onSaveAsDraft
                  ? {
                      key: 'save-draft',
                      icon: 'bookmark',
                      label: 'Save to Saved Messages',
                      onPress: () => onSaveAsDraft(selectedItem),
                    }
                  : null,
                selectedItem.guildId && selectedItem.channel && selectedItem.id
                  ? {
                      key: 'copy-link',
                      icon: 'link',
                      label: 'Copy message link',
                      onPress: async () => {
                        await Clipboard.setStringAsync(
                          `https://discord.com/channels/${selectedItem.guildId}/${selectedItem.channel}/${selectedItem.id}`
                        );
                        showToast('Copied', 'Message link copied to clipboard.', 'success');
                      },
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

      {/* Add Message by Link Modal */}
      <CenterModal
        visible={addModalOpen}
        onClose={() => !linkChecking && setAddModalOpen(false)}
        padding={20}
      >
        <View style={styles.card}>
          <Text style={[styles.title, { marginBottom: 4 }]}>Add Message</Text>
          <Text style={[styles.muted, { marginBottom: 10 }]}>
            Paste a Discord message link to fetch it via your bot and add it to Sent Messages.
          </Text>
          <Field
            label="Discord message link"
            value={linkDraft}
            onChangeText={(v) => {
              setLinkDraft(v);
              setLinkError('');
            }}
            editable={!linkChecking}
            autoCapitalize="none"
            autoCorrect={false}
            placeholder="https://discord.com/channels/..."
          />
          <LinkStatus status={linkChecking ? 'checking' : 'idle'} error={linkError} />
          <View style={{ flexDirection: 'row', gap: 8, marginTop: 4 }}>
            <View style={{ flex: 1 }}>
              <Button
                compact
                quiet
                title="Cancel"
                onPress={() => !linkChecking && setAddModalOpen(false)}
              />
            </View>
            <View style={{ flex: 1 }}>
              <Button
                compact
                title="Add"
                icon="plus"
                disabled={!linkDraft.trim() || linkChecking || !!loadingId}
                onPress={submitAddMessage}
                style={{ paddingHorizontal: 8 }}
              />
            </View>
          </View>
        </View>
      </CenterModal>
    </View>
  );
}
