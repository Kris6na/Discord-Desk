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
  onCreateThread,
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

  const [threadTarget, setThreadTarget] = useState(null);
  const [threadNameDraft, setThreadNameDraft] = useState('');
  const [threadFirstMsgDraft, setThreadFirstMsgDraft] = useState('');

  const parsedLink = parseMessageRef(linkDraft);
  const linkValid = Boolean(parsedLink?.isLink && parsedLink.channelId && parsedLink.messageId);

  const openThreadModal = (target) => {
    setThreadTarget(target);
    setThreadNameDraft('');
    setThreadFirstMsgDraft('');
  };

  const submitLink = (mode) => {
    if (!linkValid) return;
    const target = {
      guildId: parsedLink.guildId,
      channelId: parsedLink.channelId,
      messageId: parsedLink.messageId,
      mode,
    };
    setLinkModalOpen(false);
    setLinkDraft('');
    if (mode === 'thread') {
      openThreadModal({
        guildId: target.guildId,
        channelId: target.channelId,
        messageId: target.messageId,
        botId: '',
        channelName: '',
        snippet: '',
      });
      return;
    }
    onLoadByLink?.(target);
  };

  const submitCreateThread = async (openComposer = false) => {
    if (!threadTarget || !onCreateThread) return;
    const cleanName = threadNameDraft.trim();
    if (!cleanName) return;
    const target = threadTarget;
    const firstMessage = threadFirstMsgDraft;
    setThreadTarget(null);
    setThreadNameDraft('');
    setThreadFirstMsgDraft('');
    await onCreateThread(target, {
      threadName: cleanName,
      firstMessage,
      openComposer,
    });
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
              loadingId === item.id ||
              loadingId === `reuse:${item.id}` ||
              loadingId === `thread:${item.id}`;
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
                onCreateThread && !selectedItem.threadId
                  ? {
                      key: 'create-thread',
                      icon: 'message-square',
                      label: 'Create thread',
                      tone: 'accent',
                      onPress: () =>
                        openThreadModal({
                          guildId: selectedItem.guildId || '',
                          channelId: selectedItem.channel,
                          messageId: selectedItem.id,
                          botId: selectedItem.botId || '',
                          channelName: selectedItem.channelName || '',
                          snippet: selectedItem.snippet || '',
                        }),
                    }
                  : null,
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

      {/* Load by Message Link Modal */}
      <CenterModal
        visible={linkModalOpen}
        onClose={() => setLinkModalOpen(false)}
        padding={20}
      >
        <View style={styles.card}>
          <Text style={[styles.title, { marginBottom: 4 }]}>Load by Message Link</Text>
          <Text style={[styles.muted, { marginBottom: 10 }]}>
            Paste a Discord message link to edit, reuse, or attach a thread to it.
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
                title="Reuse"
                icon="copy"
                disabled={!linkValid || !!loadingId}
                onPress={() => submitLink('reuse')}
                style={{ paddingHorizontal: 8 }}
              />
            </View>
          </View>
          {onCreateThread ? (
            <View style={{ marginTop: 8 }}>
              <Button
                compact
                quiet
                title="Create Thread"
                icon="message-square"
                disabled={!linkValid || !!loadingId}
                onPress={() => submitLink('thread')}
              />
            </View>
          ) : null}
          <View style={{ marginTop: 8 }}>
            <Button compact quiet title="Cancel" onPress={() => setLinkModalOpen(false)} />
          </View>
        </View>
      </CenterModal>

      {/* Create Thread from Sent Message Modal */}
      <CenterModal
        visible={!!threadTarget}
        onClose={() => setThreadTarget(null)}
        padding={20}
      >
        <View style={styles.card}>
          <Text style={[styles.title, { marginBottom: 4 }]}>Create Thread</Text>
          <Text numberOfLines={2} style={[styles.muted, { marginBottom: 10 }]}>
            {threadTarget?.channelName
              ? `Attach a thread in ${threadTarget.channelName}`
              : 'Attach a public thread to this message on Discord.'}
          </Text>
          <Field
            label="Thread name"
            value={threadNameDraft}
            onChangeText={setThreadNameDraft}
            maxLength={100}
            placeholder="e.g. Full Maintenance Notes"
          />
          <Field
            label="First message (optional)"
            value={threadFirstMsgDraft}
            onChangeText={setThreadFirstMsgDraft}
            multiline
            maxLength={2000}
            placeholder="Optional text to post inside the thread right away"
          />
          <View style={{ flexDirection: 'row', gap: 8, marginTop: 4 }}>
            <View style={{ flex: 1 }}>
              <Button
                compact
                title="Create"
                icon="check"
                disabled={!threadNameDraft.trim() || !!loadingId}
                onPress={() => submitCreateThread(false)}
                style={{ paddingHorizontal: 8 }}
              />
            </View>
            <View style={{ flex: 1 }}>
              <Button
                compact
                quiet
                title="Create & Compose"
                icon="edit-3"
                disabled={!threadNameDraft.trim() || !!loadingId}
                onPress={() => submitCreateThread(true)}
                style={{ paddingHorizontal: 8 }}
              />
            </View>
          </View>
          <View style={{ marginTop: 8 }}>
            <Button compact quiet title="Cancel" onPress={() => setThreadTarget(null)} />
          </View>
        </View>
      </CenterModal>
    </View>
  );
}
