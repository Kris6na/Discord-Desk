import { Text, TextInput, View, Pressable } from 'react-native';
import { LinkConfirm } from './linkCheck';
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
        <Text style={[styles.smallMedium, { color: colors.muted, width: 38 }]}>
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
    parentAccessStatus,
    parentAccessError,
    confirmParent,
    setPickerModal,
    collapsedToLabel,
  } = useCompose();

  if (canReply && threadModeOpen) {
    return (
      <View style={{ marginBottom: 12 }}>
        <View
          style={{
            borderRadius: RADIUS.card,
            backgroundColor: colors.card,
            borderWidth: 1,
            borderColor:
              parentAccessStatus === 'error'
                ? colors.dangerBorder
                : colors.accentBorder,
            overflow: 'hidden',
          }}
        >
          <View
            style={{
              minHeight: 50,
              paddingHorizontal: 14,
              paddingVertical: 10,
              flexDirection: 'row',
              alignItems: 'center',
              gap: 10,
            }}
          >
            <Text style={[styles.smallMedium, { color: colors.accent, width: 48 }]}>
              Parent
            </Text>
            <TextInput
              value={f.parentLink || ''}
              onChangeText={(v) => setF((old) => ({ ...old, parentLink: v }))}
              autoCapitalize="none"
              autoCorrect={false}
              placeholder="Paste Discord message link..."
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
            <Pressable
              onPress={() => {
                easeLayout();
                setF((old) => ({ ...old, parentLink: '', threadName: '' }));
                setThreadModeOpen(false);
              }}
              accessibilityLabel="Cancel thread mode"
              hitSlop={8}
              style={({ pressed }) => ({
                padding: 4,
                opacity: pressed ? 0.6 : 1,
              })}
            >
              <Feather name="x" size={16} color={colors.muted} />
            </Pressable>
          </View>
          <View style={styles.divider} />
          <View
            style={{
              minHeight: 48,
              paddingHorizontal: 14,
              paddingVertical: 10,
              flexDirection: 'row',
              alignItems: 'center',
              gap: 10,
            }}
          >
            <Text style={[styles.smallMedium, { color: colors.muted, width: 48 }]}>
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
        </View>
        {String(f.parentLink || '').trim() ? (
          <LinkConfirm
            status={parentAccessStatus}
            error={parentAccessError}
            onConfirm={confirmParent}
          />
        ) : null}
      </View>
    );
  }

  if (canReply && replyOpen) {
    return (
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
            gap: 10,
          }}
        >
          <Text style={[styles.smallMedium, { color: colors.accent, width: 38 }]}>
            Reply
          </Text>
          <TextInput
            value={f.replyTo || ''}
            onChangeText={(v) => {
              setF((old) => ({ ...old, replyTo: v }));
            }}
            autoCapitalize="none"
            autoCorrect={false}
            placeholder="Paste Discord message link..."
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
          <Pressable
            onPress={() => {
              easeLayout();
              setF((old) => ({ ...old, replyTo: '' }));
              setReplyOpen(false);
            }}
            accessibilityLabel="Cancel reply"
            hitSlop={8}
            style={({ pressed }) => ({
              padding: 4,
              opacity: pressed ? 0.6 : 1,
            })}
          >
            <Feather name="x" size={16} color={colors.muted} />
          </Pressable>
        </View>
        {String(f.replyTo || '').trim() ? (
          <LinkConfirm
            status={replyAccessStatus}
            error={replyAccessError}
            onConfirm={confirmReply}
          />
        ) : null}
      </View>
    );
  }

  return (
    <View style={{ marginBottom: 12, opacity: editing ? 0.55 : 1 }}>
      <Pressable
        disabled={!!editing}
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
        <Text style={[styles.smallMedium, { color: colors.muted, width: 38 }]}>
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
          name={editing ? 'lock' : 'chevron-down'}
          size={16}
          color={colors.muted}
        />
      </Pressable>
    </View>
  );
}
