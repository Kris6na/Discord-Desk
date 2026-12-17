import { Text, TextInput, View, Pressable, Keyboard } from 'react-native';
import { LinkStatus } from './linkCheck';
import { Feather } from '@expo/vector-icons';
import {
  Field,
  AvatarBadge,
  useTheme,
  easeLayout,
  RADIUS,
  BTN_MEDIUM,
} from './ui';
import { useCompose } from './composeContext';

function InlineRowButton({ icon, label, tone = 'neutral', disabled = false, onPress }) {
  const { colors } = useTheme();
  const bg =
    tone === 'accent'
      ? colors.accentSoft
      : colors.cardAlt;
  const border =
    tone === 'accent'
      ? colors.accentBorder
      : colors.border;
  const iconColor =
    tone === 'accent'
      ? colors.accent
      : colors.muted;

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      disabled={disabled}
      onPress={onPress}
      hitSlop={4}
      style={({ pressed }) => ({
        width: 30,
        height: 30,
        borderRadius: RADIUS.pill,
        backgroundColor: bg,
        borderWidth: 1,
        borderColor: border,
        alignItems: 'center',
        justifyContent: 'center',
        opacity: disabled ? 0.45 : pressed ? 0.72 : 1,
      })}
    >
      <Feather name={icon} size={14} color={iconColor} />
    </Pressable>
  );
}

export function ComposeFromCard({
  isWebhookSender,
  senderDisplayName,
  senderAvatar,
  senderBadge,
}) {
  const { colors, styles } = useTheme();
  const {
    editing,
    activeBot,
    activeHook,
    f,
    setF,
    hookOverridesOpen,
    setHookOverridesOpen,
    setPickerModal,
  } = useCompose();

  return (
    <View style={{ marginBottom: 12, opacity: editing ? 0.55 : 1 }}>
      <Pressable
        disabled={!!editing}
        onPress={() => setPickerModal('from')}
        style={{
          minHeight: 54,
          borderRadius: RADIUS.card,
          backgroundColor: colors.card,
          borderWidth: 1,
          borderColor: colors.border,
          paddingHorizontal: 14,
          paddingVertical: 10,
          flexDirection: 'row',
          alignItems: 'center',
          gap: 10,
        }}
      >
        <Text style={[styles.smallMedium, { color: colors.muted, width: 46 }]}>
          From
        </Text>
        <AvatarBadge
          uri={senderAvatar}
          fallback={senderDisplayName}
          icon={isWebhookSender ? 'link' : activeBot ? 'cpu' : 'user'}
          size={28}
          accent={!!(activeBot || activeHook)}
        />
        <View style={{ flex: 1 }}>
          <Text
            numberOfLines={1}
            style={[
              styles.medium,
              {
                color: activeBot || activeHook || editing ? colors.text : colors.muted,
              },
            ]}
          >
            {senderDisplayName}
          </Text>
        </View>
        {senderBadge ? (
          <View
            style={{
              paddingHorizontal: 10,
              paddingVertical: 3,
              borderRadius: RADIUS.pill,
              backgroundColor: colors.cardAlt,
              borderWidth: 1,
              borderColor: colors.border,
            }}
          >
            <Text style={[styles.smallMedium, { color: colors.muted }]}>
              {senderBadge}
            </Text>
          </View>
        ) : null}
        <Feather
          name={editing ? 'lock' : 'chevron-down'}
          size={16}
          color={colors.muted}
        />
      </Pressable>

      {isWebhookSender && !editing ? (
        <View
          style={{
            marginTop: 8,
            backgroundColor: colors.card,
            borderWidth: 1,
            borderColor:
              hookOverridesOpen ||
              (f.username || '').trim() ||
              (f.avatar || '').trim()
                ? colors.accentBorder
                : colors.border,
            borderRadius: hookOverridesOpen ? RADIUS.card : RADIUS.pill,
            overflow: 'hidden',
          }}
        >
          <Pressable
            onPress={() => {
              easeLayout();
              setHookOverridesOpen((v) => !v);
            }}
            style={({ pressed }) => ({
              height: BTN_MEDIUM,
              flexDirection: 'row',
              alignItems: 'center',
              justifyContent: 'space-between',
              paddingHorizontal: 14,
              backgroundColor: pressed ? colors.cardAlt : 'transparent',
            })}
          >
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flex: 1 }}>
              <Feather
                name="sliders"
                size={15}
                color={
                  hookOverridesOpen ||
                  (f.username || '').trim() ||
                  (f.avatar || '').trim()
                    ? colors.accent
                    : colors.muted
                }
              />
              <Text
                numberOfLines={1}
                style={[
                  styles.medium,
                  {
                    color:
                      (f.username || '').trim() || (f.avatar || '').trim()
                        ? colors.accent
                        : colors.text,
                  },
                ]}
              >
                {(f.username || '').trim()
                  ? `Posting as "${f.username.trim()}"`
                  : 'Customize webhook name & avatar'}
              </Text>
            </View>
            <Feather
              name={hookOverridesOpen ? 'minus' : 'plus'}
              size={15}
              color={
                hookOverridesOpen ||
                (f.username || '').trim() ||
                (f.avatar || '').trim()
                  ? colors.accent
                  : colors.muted
              }
            />
          </Pressable>

          {hookOverridesOpen ? (
            <View>
              <View style={styles.divider} />
              <View style={{ paddingHorizontal: 14, paddingTop: 10, paddingBottom: 4 }}>
                <Field
                  label="Webhook username (optional)"
                  value={f.username || ''}
                  onChangeText={(v) => setF((old) => ({ ...old, username: v }))}
                  maxLength={80}
                  placeholder={
                    activeHook?.discordName ||
                    activeHook?.name ||
                    'Default webhook name'
                  }
                />
                <Field
                  label="Webhook avatar URL (optional)"
                  value={f.avatar || ''}
                  onChangeText={(v) => setF((old) => ({ ...old, avatar: v }))}
                  autoCapitalize="none"
                  autoCorrect={false}
                  placeholder={
                    activeHook?.avatarUrl
                      ? 'Using webhook Discord avatar'
                      : 'https://...'
                  }
                />
              </View>
            </View>
          ) : null}
        </View>
      ) : null}
    </View>
  );
}

export function ComposeToCard() {
  const { colors, styles } = useTheme();
  const {
    editing,
    channel,
    f,
    setF,
    canReply,
    replyOpen,
    setReplyOpen,
    replyAccessStatus,
    replyAccessError,
    confirmReply,
    threadModeOpen,
    setThreadModeOpen,
    selectedParentSent,
    selectedParentSaved,
    setParentSentId,
    setParentSavedId,
    parentParts,
    parentAccessStatus,
    parentAccessError,
    confirmParent,
    setPickerModal,
    collapsedToLabel,
  } = useCompose();

  const replyText = String(f.replyTo || '').trim();
  const replyLocked = replyAccessStatus === 'ok';

  const parentText = String(f.parentLink || '').trim();
  const hasSelectedParent = Boolean(selectedParentSent || selectedParentSaved);
  const parentLocked = hasSelectedParent || parentAccessStatus === 'ok';

  const toLocked =
    !!editing ||
    (canReply && replyOpen && replyLocked) ||
    (canReply && threadModeOpen && (Boolean(selectedParentSent) || parentAccessStatus === 'ok'));

  const selectedParentHeader = selectedParentSent
    ? selectedParentSent.channelName || selectedParentSent.snippet || 'Sent Message'
    : selectedParentSaved
    ? selectedParentSaved.title || 'Untitled Message'
    : '';

  return (
    <View>
      {/* Always show the To bar */}
      <View style={{ marginBottom: 12, opacity: toLocked ? 0.55 : 1 }}>
        <Pressable
          disabled={toLocked}
          onPress={() => setPickerModal('to')}
          style={{
            minHeight: 54,
            borderRadius: RADIUS.card,
            backgroundColor: colors.card,
            borderWidth: 1,
            borderColor: colors.border,
            paddingHorizontal: 14,
            paddingVertical: 10,
            flexDirection: 'row',
            alignItems: 'center',
            gap: 10,
          }}
        >
          <Text style={[styles.smallMedium, { color: colors.muted, width: 46 }]}>
            To
          </Text>
          <Text
            numberOfLines={1}
            style={[
              styles.medium,
              {
                flex: 1,
                color:
                  channel || f.threadId || (f.threadName || '').trim()
                    ? colors.text
                    : colors.muted,
              },
            ]}
          >
            {collapsedToLabel}
          </Text>
          <Feather
            name={toLocked ? 'lock' : 'chevron-down'}
            size={16}
            color={colors.muted}
          />
        </Pressable>
      </View>

      {/* Reply Mode Card */}
      {canReply && replyOpen ? (
        <View style={{ marginBottom: 12 }}>
          <View
            style={{
              minHeight: 54,
              borderRadius: RADIUS.card,
              backgroundColor: colors.card,
              borderWidth: 1,
              borderColor:
                replyAccessStatus === 'error'
                  ? colors.dangerBorder
                  : colors.accentBorder,
              paddingHorizontal: 14,
              paddingVertical: 10,
              flexDirection: 'row',
              alignItems: 'center',
              gap: 8,
            }}
          >
            <Text style={[styles.smallMedium, { color: colors.accent, width: 46 }]}>
              Reply
            </Text>
            <TextInput
              value={f.replyTo || ''}
              onChangeText={(v) => setF((old) => ({ ...old, replyTo: v }))}
              editable={!replyLocked}
              autoCapitalize="none"
              autoCorrect={false}
              placeholder="Paste Discord message link..."
              placeholderTextColor={colors.muted}
              style={[
                styles.medium,
                {
                  flex: 1,
                  color: replyLocked ? colors.muted : colors.text,
                  paddingVertical: 0,
                },
              ]}
            />
            {replyText && !replyLocked ? (
              <InlineRowButton
                icon="check"
                label="Confirm reply link"
                tone="accent"
                disabled={replyAccessStatus === 'checking'}
                onPress={() => {
                  Keyboard.dismiss();
                  confirmReply();
                }}
              />
            ) : null}
            <InlineRowButton
              icon="x"
              label={replyText ? 'Clear reply link' : 'Close reply mode'}
              onPress={() => {
                easeLayout();
                if (replyText) {
                  setF((old) => ({ ...old, replyTo: '' }));
                } else {
                  setReplyOpen(false);
                }
              }}
            />
          </View>
          {replyAccessStatus === 'checking' || replyAccessError ? (
            <View style={{ marginTop: 6, paddingHorizontal: 4 }}>
              <LinkStatus status={replyAccessStatus} error={replyAccessError} />
            </View>
          ) : null}
        </View>
      ) : null}

      {/* Thread Mode Card (Separate Parent & Thread Sections) */}
      {canReply && threadModeOpen ? (
        <View style={{ marginBottom: 12, gap: 10 }}>
          <View
            style={{
              minHeight: 54,
              borderRadius: RADIUS.card,
              backgroundColor: colors.card,
              borderWidth: 1,
              borderColor:
                parentAccessStatus === 'error'
                  ? colors.dangerBorder
                  : colors.accentBorder,
              paddingHorizontal: 14,
              paddingVertical: 10,
              flexDirection: 'row',
              alignItems: 'center',
              gap: 8,
            }}
          >
            <Text style={[styles.smallMedium, { color: colors.accent, width: 46 }]}>
              Parent
            </Text>

            {hasSelectedParent ? (
              <Text
                numberOfLines={1}
                style={[styles.medium, { flex: 1, color: colors.text }]}
              >
                {selectedParentHeader}
              </Text>
            ) : (
              <TextInput
                value={f.parentLink || ''}
                onChangeText={(v) => setF((old) => ({ ...old, parentLink: v }))}
                editable={!parentLocked}
                autoCapitalize="none"
                autoCorrect={false}
                placeholder="Paste link or select..."
                placeholderTextColor={colors.muted}
                style={[
                  styles.medium,
                  {
                    flex: 1,
                    color: parentLocked ? colors.muted : colors.text,
                    paddingVertical: 0,
                  },
                ]}
              />
            )}

            {!parentText && !hasSelectedParent ? (
              <InlineRowButton
                icon="list"
                label="Select sent or saved message"
                onPress={() => {
                  Keyboard.dismiss();
                  setPickerModal('parentSelect');
                }}
              />
            ) : null}

            {parentText && !hasSelectedParent && !parentLocked ? (
              <InlineRowButton
                icon="check"
                label="Confirm parent link"
                tone="accent"
                disabled={parentAccessStatus === 'checking'}
                onPress={() => {
                  Keyboard.dismiss();
                  confirmParent();
                }}
              />
            ) : null}

            <InlineRowButton
              icon="x"
              label={parentText || hasSelectedParent ? 'Clear parent' : 'Close thread mode'}
              onPress={() => {
                easeLayout();
                if (parentText || hasSelectedParent) {
                  setF((old) => ({ ...old, parentLink: '' }));
                  setParentSentId('');
                  setParentSavedId('');
                } else {
                  setF((old) => ({ ...old, parentLink: '', threadName: '' }));
                  setThreadModeOpen(false);
                }
              }}
            />
          </View>

          <View
            style={{
              minHeight: 54,
              borderRadius: RADIUS.card,
              backgroundColor: colors.card,
              borderWidth: 1,
              borderColor: colors.border,
              paddingHorizontal: 14,
              paddingVertical: 10,
              flexDirection: 'row',
              alignItems: 'center',
              gap: 8,
            }}
          >
            <Text style={[styles.smallMedium, { color: colors.muted, width: 46 }]}>
              Thread
            </Text>
            <TextInput
              value={f.threadName || ''}
              onChangeText={(v) => setF((old) => ({ ...old, threadName: v }))}
              maxLength={100}
              placeholder="Thread name..."
              placeholderTextColor={colors.muted}
              style={[
                styles.medium,
                {
                  flex: 1,
                  color: colors.text,
                  paddingVertical: 0,
                },
              ]}
            />
          </View>

          {parentAccessStatus === 'checking' || parentAccessError ? (
            <View style={{ marginTop: 6, paddingHorizontal: 4 }}>
              <LinkStatus status={parentAccessStatus} error={parentAccessError} />
            </View>
          ) : null}

          {selectedParentSaved ? (
            <Text style={[styles.muted, { marginTop: 6, marginBottom: 0, paddingHorizontal: 4 }]}>
              {parentParts.length > 1
                ? `Will post ${parentParts.length} parts first, then attach the thread to the last part.`
                : 'Will post this saved message to the selected channel, then attach the thread.'}
            </Text>
          ) : null}
        </View>
      ) : null}
    </View>
  );
}
