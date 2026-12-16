import { useState } from 'react';
import { View, Text } from 'react-native';
import {
  Button,
  Field,
  Pill,
  CenterModal,
  FocusScrollView,
  ScreenHeader,
  useTheme,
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
  onBack,
}) {
  const { colors, styles } = useTheme();
  const [linkModalOpen, setLinkModalOpen] = useState(false);
  const [linkDraft, setLinkDraft] = useState('');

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

  const loadLinkButton = onLoadByLink ? (
    <Pill
      icon="link"
      label="Link"
      tone="accent"
      accessibilityLabel="Load message by Discord link"
      onPress={() => {
        setLinkDraft('');
        setLinkModalOpen(true);
      }}
    />
  ) : null;

  return (
    <View style={{ flex: 1 }}>
      <ScreenHeader title="Sent Messages" onBack={onBack} right={loadLinkButton} />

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
            const isLoadingEdit = loadingId === item.id;
            const isLoadingReuse = loadingId === `reuse:${item.id}`;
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
                <View style={{ gap: 8 }}>
                  <View style={{ flexDirection: 'row', gap: 8 }}>
                    <View style={{ flex: 1 }}>
                      <Button
                        compact
                        title={isLoadingEdit ? 'Loading...' : 'Edit'}
                        icon="edit-2"
                        disabled={!!loadingId}
                        onPress={() => onPick(item)}
                        style={{ paddingHorizontal: 8 }}
                      />
                    </View>
                    {onReuse ? (
                      <View style={{ flex: 1 }}>
                        <Button
                          compact
                          quiet
                          title={isLoadingReuse ? 'Loading...' : 'Reuse'}
                          icon="copy"
                          disabled={!!loadingId}
                          onPress={() => onReuse(item)}
                          style={{ paddingHorizontal: 8 }}
                        />
                      </View>
                    ) : null}
                  </View>
                  <View style={{ flexDirection: 'row', gap: 8 }}>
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
              </View>
            );
          })
        )}
      </FocusScrollView>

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
