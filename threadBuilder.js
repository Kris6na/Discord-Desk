import { useState, useEffect, useMemo, useCallback } from 'react';
import { View, Text, Pressable, Keyboard } from 'react-native';
import Cache from '@react-native-async-storage/async-storage';
import { Feather } from '@expo/vector-icons';
import {
  ScreenHeader,
  FocusScrollView,
  Field,
  Button,
  IconButton,
  AvatarBadge,
  useTheme,
  useKeyboardHeight,
  easeLayout,
  RADIUS,
  BTN_MEDIUM,
  BTN_SMALL,
  showAlert, showToast,
} from './ui';
import {
  SearchablePickerModal,
  DestinationThreePanelModal,
} from './pickers';
import {
  getBots,
  getDefaultSender,
  channelDisplay,
} from './configHelpers';
import {
  buildMessages,
  checkParts,
  parseMessageRef,
  DEFAULT_MENTION_TYPES,
  DEFAULT_SPLIT,
  MAX_SPLIT_PARTS,
} from './api';
import { useSendProgress, SendProgressModal } from './sendProgress';

const MAX_THREAD_MESSAGES = 10;
const SAVED_MESSAGES_KEY = 'discord_desk_saved_messages_v1';
const SENT_HISTORY_KEY = 'discord_desk_sent_history_v1';
const botGuildCacheKey = (botId, guildId) => `guild_cache_${botId}_${guildId}`;

function defaultFormFromCfg(cfg) {
  return {
    body: '',
    above: '',
    embeds: [],
    blocks: [],
    threadId: '',
    threadName: '',
    replyTo: '',
    silent: !!cfg?.defaultSilent,
    noPreview: !!cfg?.defaultNoPreview,
    spoilerImages: false,
    username: cfg?.defaultWebhookName || '',
    avatar: cfg?.defaultWebhookAvatar || '',
  };
}

function defaultTargetFor(bot, serverId) {
  const list = Array.isArray(bot?.servers) ? bot.servers : [];
  const srv =
    list.find((x) => x.id === serverId) ||
    list.find((x) => x.id === bot?.defaultServerId) ||
    list[0];
  return { guildId: srv?.id || '', channel: srv?.defaultChannelId || '' };
}

export function ThreadBuilderWindow({
  cfg,
  savedItems = [],
  sentHistory = [],
  onRefreshLists,
  onBack,
}) {
  const { colors, styles } = useTheme();
  const { keyboardVisible } = useKeyboardHeight();
  const bots = useMemo(() => getBots(cfg), [cfg]);

  const initialBot = useMemo(() => {
    const def = getDefaultSender(cfg);
    return (
      (def?.kind === 'bot' && bots.find((b) => b.id === def.id)) ||
      bots[0] ||
      null
    );
  }, [cfg, bots]);

  const [botId, setBotId] = useState(() => initialBot?.id || '');
  const [guildId, setGuildId] = useState(() => defaultTargetFor(initialBot).guildId);
  const [channel, setChannel] = useState(() => defaultTargetFor(initialBot).channel);

  const [list, setList] = useState([]);
  const [emojis, setEmojis] = useState([]);

  const [localSaved, setLocalSaved] = useState(() =>
    Array.isArray(savedItems) ? savedItems : []
  );
  const [localSent, setLocalSent] = useState(() =>
    Array.isArray(sentHistory) ? sentHistory : []
  );

  // Parent message state (link | sent | saved)
  const [parentLink, setParentLink] = useState('');
  const [parentSentId, setParentSentId] = useState('');
  const [parentSavedId, setParentSavedId] = useState('');

  // Thread name & queued Saved Messages (up to MAX_THREAD_MESSAGES)
  const [threadName, setThreadName] = useState('');
  const [queuedItems, setQueuedItems] = useState([]); // [{ uid, savedId }]

  // Picker modals
  const [pickerModal, setPickerModal] = useState(null); // 'from' | 'to' | 'parentSent' | 'parentSaved' | 'addThreadMsg' | null

  useEffect(() => {
    if (Array.isArray(savedItems)) setLocalSaved(savedItems);
  }, [savedItems]);

  useEffect(() => {
    if (Array.isArray(sentHistory)) setLocalSent(sentHistory);
  }, [sentHistory]);

  const refreshLocalLists = useCallback(async () => {
    try {
      const [sRaw, hRaw] = await Promise.all([
        Cache.getItem(SAVED_MESSAGES_KEY),
        Cache.getItem(SENT_HISTORY_KEY),
      ]);
      if (sRaw) {
        const parsed = JSON.parse(sRaw);
        if (Array.isArray(parsed)) setLocalSaved(parsed);
      }
      if (hRaw) {
        const parsed = JSON.parse(hRaw);
        if (Array.isArray(parsed)) setLocalSent(parsed);
      }
    } catch {}
  }, []);

  const activeBot = useMemo(
    () => bots.find((b) => b.id === botId) || bots[0] || null,
    [bots, botId]
  );

  const activeBotId = activeBot?.id || '';
  const activeBotServersKey = useMemo(
    () => JSON.stringify(activeBot?.servers || []),
    [activeBot?.servers]
  );

  useEffect(() => {
    let cancelled = false;
    (async () => {
      if (!activeBotId) {
        setList([]);
        setEmojis([]);
        return;
      }
      const addedServers = JSON.parse(activeBotServersKey);
      if (!addedServers.length) {
        setList([]);
        setEmojis([]);
        return;
      }
      const allowedIds = new Set(addedServers.map((s) => s.id));
      const mergedList = [];
      const mergedEmojis = [];
      for (const srv of addedServers) {
        try {
          const raw = await Cache.getItem(botGuildCacheKey(activeBotId, srv.id));
          const parsed = raw ? JSON.parse(raw) : null;
          if (parsed) {
            const gName = srv.name || `Server (${srv.id})`;
            (parsed.list || []).forEach((x) => {
              if (x.guildId && x.guildId !== srv.id) return;
              mergedList.push({
                ...x,
                guild: x.guild || gName,
                guildId: srv.id,
                name: `${x.label || x.name} in ${gName}`,
              });
            });
            (parsed.emojis || []).forEach((e) => {
              if (e.guildId && e.guildId !== srv.id) return;
              mergedEmojis.push({ ...e, guild: e.guild || gName, guildId: srv.id });
            });
          }
        } catch {}
      }
      if (!cancelled) {
        setList(mergedList.filter((x) => allowedIds.has(x.guildId)));
        setEmojis(mergedEmojis.filter((x) => allowedIds.has(x.guildId)));
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [activeBotId, activeBotServersKey]);

  const servers = useMemo(() => {
    const added = Array.isArray(activeBot?.servers) ? activeBot.servers : [];
    return added.map((s) => ({
      id: s.id,
      name: s.name || `Server (${s.id})`,
    }));
  }, [activeBot]);

  const textChannels = useMemo(
    () => list.filter((x) => !x.isThread && x.type !== 15),
    [list]
  );

  const activeGuildId = useMemo(() => {
    if (guildId) return guildId;
    if (!channel) return '';
    return list.find((x) => x.id === channel)?.guildId || '';
  }, [guildId, channel, list]);

  const filteredChannels = useMemo(
    () =>
      activeGuildId
        ? textChannels.filter((x) => x.guildId === activeGuildId)
        : textChannels,
    [textChannels, activeGuildId]
  );

  // Guard against Forum channel default when switching bots or servers
  useEffect(() => {
    if (!channel) return;
    const hit = list.find((x) => x.id === channel);
    if (hit?.type === 15) {
      setChannel('');
    }
  }, [channel, list]);

  const selectedParentSent = useMemo(
    () => (parentSentId ? localSent.find((x) => x.id === parentSentId) || null : null),
    [localSent, parentSentId]
  );

  const selectedParentSaved = useMemo(
    () => (parentSavedId ? localSaved.find((x) => x.id === parentSavedId) || null : null),
    [localSaved, parentSavedId]
  );

  const parentLinkParsed = useMemo(
    () => (parentLink.trim() ? parseMessageRef(parentLink) : null),
    [parentLink]
  );

  const parentLinkValid = Boolean(
    parentLinkParsed?.isLink && parentLinkParsed.channelId && parentLinkParsed.messageId
  );

  const isParentExisting = Boolean(selectedParentSent || parentLinkValid);

  const autoSplitSetting = cfg?.split?.enabled !== false;
  const splitOpts = useMemo(
    () => ({
      ...DEFAULT_SPLIT,
      ...(cfg?.split || {}),
      maxParts: MAX_SPLIT_PARTS,
      enabled: autoSplitSetting,
    }),
    [cfg?.split, autoSplitSetting]
  );

  const buildPartsFromSaved = useCallback(
    (savedItem) => {
      if (!savedItem) return [];
      const savedForm = {
        ...defaultFormFromCfg(cfg),
        ...(savedItem.f || {}),
        replyTo: '',
      };
      const savedMentionArg = savedItem.mentions
        ? cfg?.mentionTypes || DEFAULT_MENTION_TYPES
        : false;
      const itemSplitOpts = {
        ...DEFAULT_SPLIT,
        ...(cfg?.split || {}),
        maxParts: MAX_SPLIT_PARTS,
        enabled: autoSplitSetting && savedItem.splitEnabled !== false,
      };
      return buildMessages(
        savedItem.type || 'Plain',
        savedForm,
        savedMentionArg,
        [],
        itemSplitOpts,
        emojis
      );
    },
    [cfg, autoSplitSetting, emojis]
  );

  const parentParts = useMemo(
    () => buildPartsFromSaved(selectedParentSaved),
    [buildPartsFromSaved, selectedParentSaved]
  );

  const resolvedQueued = useMemo(
    () =>
      queuedItems
        .map((q) => {
          const item = localSaved.find((s) => s.id === q.savedId) || null;
          if (!item) return null;
          const parts = buildPartsFromSaved(item);
          return { uid: q.uid, item, parts, err: checkParts(parts) };
        })
        .filter(Boolean),
    [queuedItems, localSaved, buildPartsFromSaved]
  );

  const flattenedThreadParts = useMemo(() => {
    const out = [];
    for (const entry of resolvedQueued) {
      for (const p of entry.parts) {
        out.push({ ...p, _mentions: !!entry.item.mentions });
      }
    }
    return out;
  }, [resolvedQueued]);

  const syncTargetFromChannel = useCallback(
    ({ channelId: targetChId, guildId: targetGId, botId: targetBotId }) => {
      if (targetBotId && bots.some((b) => b.id === targetBotId)) {
        setBotId(targetBotId);
      }
      if (targetGId) {
        setGuildId(targetGId);
      } else if (targetChId) {
        const hit = list.find((x) => x.id === targetChId);
        if (hit?.guildId) setGuildId(hit.guildId);
      }
      if (targetChId) {
        setChannel(targetChId);
      }
    },
    [bots, list]
  );

  const sendProgress = useSendProgress({
    onSuccess: () => {
      onRefreshLists?.();
      setThreadName('');
      setParentLink('');
      setParentSentId('');
      setParentSavedId('');
      setQueuedItems([]);
    },
  });

  const hasDestination = isParentExisting
    ? !!activeBot
    : !!(activeBot && (channel || '').trim());

  const parentErr = selectedParentSaved
    ? checkParts(parentParts)
    : selectedParentSent
    ? ''
    : parentLink.trim()
    ? parentLinkValid
      ? ''
      : 'Paste a full Discord message link, or select from Sent / Saved Messages.'
    : 'Select a parent message or paste a Discord message link.';

  const queuedErr = resolvedQueued.find((q) => q.err)?.err || '';

  const validationErr = !hasDestination
    ? !activeBot
      ? 'Add a bot in Credentials first.'
      : 'Select a destination channel.'
    : parentErr || (!threadName.trim() ? 'Enter a thread name.' : queuedErr);

  const canSend = !sendProgress.busy && hasDestination && !validationErr;

  const performSend = () => {
    if (!canSend) return;
    const botToken =
      (selectedParentSent?.botId &&
        bots.find((b) => b.id === selectedParentSent.botId)?.token) ||
      activeBot?.token ||
      cfg?.token ||
      '';
    if (!botToken.trim()) {
      showToast('Bot token required', 'Add a bot token in Credentials first.', 'error');
      return;
    }

    const parentKind = selectedParentSaved
      ? 'saved'
      : selectedParentSent
      ? 'sent'
      : 'link';

    const parentChannelId =
      parentKind === 'sent'
        ? selectedParentSent.channel
        : parentKind === 'link'
        ? parentLinkParsed.channelId
        : channel;
    const parentMessageId =
      parentKind === 'sent'
        ? selectedParentSent.id
        : parentKind === 'link'
        ? parentLinkParsed.messageId
        : '';
    const parentGuildId =
      parentKind === 'sent'
        ? selectedParentSent.guildId || activeGuildId || ''
        : parentKind === 'link'
        ? parentLinkParsed.guildId || activeGuildId || ''
        : activeGuildId || '';
    const parentChannelName =
      parentKind === 'sent' ? selectedParentSent.channelName || '' : '';

    sendProgress.start({
      attachThreadJob: {
        parentKind,
        parentMessageId,
        parentChannelId,
        parentParts: parentKind === 'saved' ? parentParts : [],
        parentMentions: parentKind === 'saved' ? !!selectedParentSaved?.mentions : false,
        guildId: parentGuildId,
        channelName: parentChannelName,
        threadName: threadName.trim(),
        threadParts: flattenedThreadParts,
        botId: activeBot?.id || selectedParentSent?.botId || '',
        senderName: activeBot?.name || selectedParentSent?.senderName || 'Bot',
      },
      activeToken: botToken,
      senderKind: 'bot',
      activeBot,
      channel: parentChannelId,
      activeGuildId: parentGuildId,
      list,
      f: {},
      mentions: false,
      splitOpts,
    });
  };

  const handleSendPress = () => {
    const parentCount = selectedParentSaved ? parentParts.length : 0;
    const threadMsgCount = flattenedThreadParts.length;
    const steps = [];
    if (parentCount > 0) {
      steps.push(
        parentCount > 1
          ? `post the saved parent (${parentCount} parts) and attach thread "${threadName.trim()}" to the last part`
          : `post the saved parent and attach thread "${threadName.trim()}"`
      );
    } else {
      steps.push(`attach thread "${threadName.trim()}" to the selected message`);
    }
    if (threadMsgCount > 0) {
      steps.push(
        `send ${threadMsgCount} queued ${threadMsgCount === 1 ? 'message' : 'messages'} inside it`
      );
    }
    showAlert('Create thread?', `This will ${steps.join(', then ')}.`, [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Create', onPress: performSend },
    ]);
  };

  const moveQueued = (index, delta) => {
    const nextIdx = index + delta;
    if (nextIdx < 0 || nextIdx >= queuedItems.length) return;
    easeLayout();
    setQueuedItems((prev) => {
      const copy = [...prev];
      const [moved] = copy.splice(index, 1);
      copy.splice(nextIdx, 0, moved);
      return copy;
    });
  };

  const removeQueued = (uid) => {
    easeLayout();
    setQueuedItems((prev) => prev.filter((x) => x.uid !== uid));
  };

  const selectedServerLabel = useMemo(() => {
    if (activeGuildId) {
      const srv = servers.find((s) => s.id === activeGuildId);
      if (srv) return srv.name;
    }
    return servers.length ? 'Select server...' : 'No servers added';
  }, [activeGuildId, servers]);

  const selectedChannelLabel = useMemo(() => {
    if (selectedParentSent?.channelName) return selectedParentSent.channelName;
    if (channel) {
      const hit = list.find((x) => x.id === channel);
      if (hit) return hit.label || hit.name;
      return `Channel (${channel})`;
    }
    if (!servers.length) return 'Add a server in Credentials first';
    return filteredChannels.length ? 'Select channel...' : 'Sync server in Credentials';
  }, [selectedParentSent, channel, list, servers.length, filteredChannels.length]);

  const botPickerItems = useMemo(() => {
    const def = getDefaultSender(cfg);
    return bots.map((b) => ({
      id: b.id,
      icon: 'cpu',
      avatarUrl: b.avatarUrl || '',
      name: b.name || b.discordName || 'Bot',
      kindBadge: 'Bot',
      badge: def?.kind === 'bot' && def.id === b.id ? 'Default' : '',
      subtitle: b.discordName ? `@${b.discordName}` : 'Discord bot',
    }));
  }, [cfg, bots]);

  const hasAnyInput = Boolean(
    threadName.trim() ||
      parentLink.trim() ||
      parentSentId ||
      parentSavedId ||
      queuedItems.length > 0
  );

  const handleReset = () => {
    if (!hasAnyInput) return;
    showAlert('Clear Thread Builder?', 'Reset parent, thread name, and queued messages?', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Clear',
        style: 'destructive',
        onPress: () => {
          easeLayout();
          setThreadName('');
          setParentLink('');
          setParentSentId('');
          setParentSavedId('');
          setQueuedItems([]);
        },
      },
    ]);
  };

  return (
    <View style={{ flex: 1 }}>
      <ScreenHeader
        title="Thread Builder"
        onBack={onBack}
        right={
          hasAnyInput ? (
            <IconButton
              compact
              icon="trash-2"
              accessibilityLabel="Clear thread builder"
              disabled={sendProgress.busy}
              onPress={handleReset}
            />
          ) : null
        }
      />

      <FocusScrollView
        style={{ flex: 1 }}
        contentContainerStyle={{ paddingHorizontal: 18, paddingBottom: 24 }}
      >
        {/* 1. From: Bot Selector */}
        <View style={{ marginBottom: 12 }}>
          <Pressable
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
            <Text style={[styles.smallMedium, { color: colors.muted, width: 38 }]}>From</Text>
            <AvatarBadge
              uri={activeBot?.avatarUrl || ''}
              fallback={activeBot?.name || 'Bot'}
              icon={activeBot ? 'cpu' : 'user'}
              size={28}
              accent={!!activeBot}
            />
            <Text
              numberOfLines={1}
              style={[
                styles.medium,
                { flex: 1, color: activeBot ? colors.text : colors.muted },
              ]}
            >
              {activeBot?.name || activeBot?.discordName || 'Select a bot...'}
            </Text>
            {activeBot ? (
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
                <Text style={[styles.smallMedium, { color: colors.muted }]}>Bot</Text>
              </View>
            ) : null}
            <Feather name="chevron-down" size={16} color={colors.muted} />
          </Pressable>
        </View>

        {/* 2. To: Destination Channel */}
        <View style={{ marginBottom: 14, opacity: isParentExisting ? 0.55 : 1 }}>
          <Pressable
            disabled={isParentExisting}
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
            <Text style={[styles.smallMedium, { color: colors.muted, width: 38 }]}>To</Text>
            <Text
              numberOfLines={1}
              style={[
                styles.medium,
                {
                  flex: 1,
                  color: channel || selectedParentSent ? colors.text : colors.muted,
                },
              ]}
            >
              {selectedChannelLabel}
            </Text>
            <Feather
              name={isParentExisting ? 'lock' : 'chevron-down'}
              size={16}
              color={colors.muted}
            />
          </Pressable>
        </View>

        {/* 3. Parent Message */}
        <View style={styles.card}>
          <Text style={[styles.smallMedium, { color: colors.muted, marginBottom: 8 }]}>
            Parent message
          </Text>
          {selectedParentSent || selectedParentSaved ? (
            <View>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                <Pressable
                  onPress={() => {
                    Keyboard.dismiss();
                    refreshLocalLists();
                    setPickerModal(selectedParentSent ? 'parentSent' : 'parentSaved');
                  }}
                  style={({ pressed }) => ({
                    flex: 1,
                    minHeight: BTN_MEDIUM,
                    borderRadius: RADIUS.field,
                    borderWidth: 1,
                    borderColor: colors.accentBorder,
                    backgroundColor: pressed ? colors.hoverFill : colors.bg,
                    paddingHorizontal: 12,
                    paddingVertical: 8,
                    flexDirection: 'row',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 8,
                  })}
                >
                  <View style={{ flex: 1 }}>
                    <Text numberOfLines={1} style={styles.medium}>
                      {selectedParentSent
                        ? selectedParentSent.channelName || 'Sent Message'
                        : selectedParentSaved.title || 'Untitled Message'}
                    </Text>
                    <Text numberOfLines={1} style={[styles.small, { color: colors.muted }]}>
                      {selectedParentSent
                        ? selectedParentSent.snippet || '(Attachment / Embed / Components)'
                        : selectedParentSaved.snippet || '(No text content)'}
                    </Text>
                  </View>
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
                    <Text style={[styles.smallMedium, { color: colors.accent }]}>
                      {selectedParentSent ? 'Sent' : 'Saved'}
                    </Text>
                  </View>
                </Pressable>
                <IconButton
                  compact
                  icon="x"
                  accessibilityLabel="Clear parent message"
                  onPress={() => {
                    setParentSentId('');
                    setParentSavedId('');
                  }}
                />
              </View>
              {selectedParentSaved ? (
                <Text style={[styles.small, { color: colors.muted, marginTop: 8 }]}>
                  {parentParts.length > 1
                    ? `Will post ${parentParts.length} parts first and attach the thread to the last part.`
                    : 'Will post this saved message first, then attach the thread.'}
                </Text>
              ) : null}
            </View>
          ) : (
            <View>
              <Field
                value={parentLink}
                onChangeText={(v) => {
                  setParentLink(v);
                  const parsed = parseMessageRef(v);
                  if (parsed?.isLink && parsed.channelId && parsed.messageId) {
                    syncTargetFromChannel({
                      channelId: parsed.channelId,
                      guildId: parsed.guildId || '',
                    });
                  }
                }}
                autoCapitalize="none"
                autoCorrect={false}
                placeholder="Paste Discord message link..."
              />
              {parentLink.trim() && !parentLinkValid ? (
                <Text style={[styles.small, { color: colors.dangerText, marginBottom: 8 }]}>
                  Paste a full Discord message link (Copy Message Link in Discord).
                </Text>
              ) : null}
              <View style={{ flexDirection: 'row', gap: 8 }}>
                <View style={{ flex: 1 }}>
                  <Button
                    compact
                    quiet
                    icon="refresh-cw"
                    title="Sent Message"
                    onPress={() => {
                      Keyboard.dismiss();
                      refreshLocalLists();
                      setPickerModal('parentSent');
                    }}
                    style={{ paddingHorizontal: 8 }}
                  />
                </View>
                <View style={{ flex: 1 }}>
                  <Button
                    compact
                    quiet
                    icon="bookmark"
                    title="Saved Message"
                    onPress={() => {
                      Keyboard.dismiss();
                      refreshLocalLists();
                      setPickerModal('parentSaved');
                    }}
                    style={{ paddingHorizontal: 8 }}
                  />
                </View>
              </View>
            </View>
          )}
        </View>

        {/* 4. Thread Name */}
        <View style={styles.card}>
          <Field
            label="Thread name"
            value={threadName}
            onChangeText={setThreadName}
            maxLength={100}
            placeholder="e.g. Patch Notes Discussion"
          />
        </View>

        {/* 5. Queued Thread Messages (from Saved Messages) */}
        <View style={styles.card}>
          <View
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              justifyContent: 'space-between',
              marginBottom: 8,
            }}
          >
            <Text style={[styles.smallMedium, { color: colors.muted }]}>
              Thread messages (optional)
            </Text>
            <Text style={[styles.smallMedium, { color: colors.accent }]}>
              {resolvedQueued.length} / {MAX_THREAD_MESSAGES}
            </Text>
          </View>

          {resolvedQueued.length === 0 ? (
            <Text style={[styles.muted, { marginBottom: 10 }]}>
              Queue saved messages to post inside the thread automatically after it is created.
            </Text>
          ) : (
            <View style={{ gap: 8, marginBottom: 10 }}>
              {resolvedQueued.map((entry, idx) => (
                <View
                  key={entry.uid}
                  style={{
                    borderRadius: RADIUS.field,
                    borderWidth: 1,
                    borderColor: entry.err ? colors.dangerBorder : colors.border,
                    backgroundColor: colors.bg,
                    paddingHorizontal: 12,
                    paddingVertical: 10,
                    flexDirection: 'row',
                    alignItems: 'center',
                    gap: 8,
                  }}
                >
                  <Text
                    style={[
                      styles.smallMedium,
                      { color: colors.muted, minWidth: 18 },
                    ]}
                  >
                    {idx + 1}.
                  </Text>
                  <View style={{ flex: 1 }}>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                      <Text numberOfLines={1} style={[styles.medium, { flex: 1 }]}>
                        {entry.item.title || 'Untitled Message'}
                      </Text>
                      <Text style={[styles.smallMedium, { color: colors.accent }]}>
                        {entry.item.type || 'Plain'}
                      </Text>
                    </View>
                    <Text numberOfLines={1} style={[styles.small, { color: colors.muted }]}>
                      {entry.parts.length > 1
                        ? `${entry.parts.length} parts · ${entry.item.snippet || '(No text)'}`
                        : entry.item.snippet || '(No text content)'}
                    </Text>
                  </View>
                  {resolvedQueued.length > 1 ? (
                    <View style={{ flexDirection: 'row', gap: 4 }}>
                      <Pressable
                        disabled={idx === 0}
                        onPress={() => moveQueued(idx, -1)}
                        accessibilityLabel="Move up"
                        style={({ pressed }) => ({
                          width: BTN_SMALL - 6,
                          height: BTN_SMALL - 6,
                          borderRadius: RADIUS.chip,
                          alignItems: 'center',
                          justifyContent: 'center',
                          backgroundColor: pressed ? colors.hoverFill : colors.cardAlt,
                          opacity: idx === 0 ? 0.35 : 1,
                        })}
                      >
                        <Feather name="chevron-up" size={14} color={colors.text} />
                      </Pressable>
                      <Pressable
                        disabled={idx === resolvedQueued.length - 1}
                        onPress={() => moveQueued(idx, 1)}
                        accessibilityLabel="Move down"
                        style={({ pressed }) => ({
                          width: BTN_SMALL - 6,
                          height: BTN_SMALL - 6,
                          borderRadius: RADIUS.chip,
                          alignItems: 'center',
                          justifyContent: 'center',
                          backgroundColor: pressed ? colors.hoverFill : colors.cardAlt,
                          opacity: idx === resolvedQueued.length - 1 ? 0.35 : 1,
                        })}
                      >
                        <Feather name="chevron-down" size={14} color={colors.text} />
                      </Pressable>
                    </View>
                  ) : null}
                  <IconButton
                    compact
                    icon="x"
                    accessibilityLabel="Remove queued message"
                    onPress={() => removeQueued(entry.uid)}
                  />
                </View>
              ))}
            </View>
          )}

          <Button
            compact
            quiet
            icon="plus"
            title={
              resolvedQueued.length >= MAX_THREAD_MESSAGES
                ? `Limit reached (${MAX_THREAD_MESSAGES} messages)`
                : 'Add Saved Message'
            }
            disabled={resolvedQueued.length >= MAX_THREAD_MESSAGES}
            onPress={() => {
              Keyboard.dismiss();
              refreshLocalLists();
              setPickerModal('addThreadMsg');
            }}
          />
        </View>
      </FocusScrollView>

      {/* Bottom Action Bar */}
      {!keyboardVisible ? (
        <View style={{ paddingHorizontal: 18, paddingBottom: 14 }}>
          {validationErr ? (
            <Text style={[styles.muted, { color: colors.dangerText, marginBottom: 8 }]}>
              {validationErr}
            </Text>
          ) : null}
          <View
            style={{
              paddingTop: 10,
              borderTopWidth: 1,
              borderColor: colors.border,
            }}
          >
            <Button
              title={sendProgress.busy ? 'Working...' : 'Create thread'}
              disabled={!canSend}
              onPress={handleSendPress}
            />
          </View>
        </View>
      ) : null}

      {/* Bot Picker */}
      <SearchablePickerModal
        visible={pickerModal === 'from'}
        title="Bot sender"
        items={botPickerItems}
        selectedId={activeBot?.id || ''}
        emptyText="No bots configured. Add a bot in Credentials."
        onSelect={(id) => {
          const found = bots.find((b) => b.id === id);
          if (!found) return;
          easeLayout();
          setBotId(found.id);
          if (!isParentExisting) {
            const target = defaultTargetFor(found);
            setGuildId(target.guildId);
            setChannel(target.channel);
          }
        }}
        onClose={() => setPickerModal(null)}
      />

      {/* Destination Picker (Server + Channel only) */}
      <DestinationThreePanelModal
        visible={pickerModal === 'to'}
        servers={servers}
        selectedServerId={activeGuildId}
        selectedServerName={activeGuildId ? selectedServerLabel : ''}
        serverEmptyText="No servers linked. Add one in Credentials."
        channels={filteredChannels.map((ch) => ({
          ...ch,
          name: ch.label || ch.name,
          subtitle: '',
        }))}
        selectedChannelId={channel}
        selectedChannelName={channel ? selectedChannelLabel : ''}
        channelEmptyText="No text or announcement channels available."
        hideThread
        onSelectServer={(id) => {
          if (id !== guildId) {
            setGuildId(id);
            const nextDefault = defaultTargetFor(activeBot, id).channel;
            const nextChObj = nextDefault ? list.find((x) => x.id === nextDefault) : null;
            setChannel(nextChObj?.type === 15 ? '' : nextDefault);
          }
        }}
        onSelectChannel={(id) => {
          const hit = textChannels.find((x) => x.id === id);
          if (hit?.guildId) setGuildId(hit.guildId);
          setChannel(id);
        }}
        onClose={() => setPickerModal(null)}
      />

      {/* Parent Sent Message Picker */}
      <SearchablePickerModal
        visible={pickerModal === 'parentSent'}
        title="Parent — Sent Messages"
        items={localSent
          .filter((item) => !item.threadId)
          .map((item) => ({
            id: item.id,
            icon: 'message-circle',
            name: item.channelName || 'Discord Channel',
            badge: item.senderName || '',
            subtitle: item.snippet || '(Attachment / Embed / Components)',
          }))}
        selectedId={parentSentId}
        allowClear
        emptyText="No eligible sent messages found on this device yet."
        onSelect={(id) => {
          const hit = localSent.find((x) => x.id === id) || null;
          setParentSentId(id || '');
          if (hit) {
            setParentSavedId('');
            setParentLink('');
            syncTargetFromChannel({
              channelId: hit.channel,
              guildId: hit.guildId || '',
              botId: hit.botId || '',
            });
          }
        }}
        onClose={() => setPickerModal(null)}
      />

      {/* Parent Saved Message Picker */}
      <SearchablePickerModal
        visible={pickerModal === 'parentSaved'}
        title="Parent — Saved Messages"
        items={localSaved.map((item) => ({
          id: item.id,
          icon: 'bookmark',
          name: item.title || 'Untitled Message',
          badge: item.type || 'Plain',
          subtitle: item.snippet || '(No text content)',
        }))}
        selectedId={parentSavedId}
        allowClear
        emptyText="No saved messages yet. Save a message in New Message first."
        onSelect={(id) => {
          setParentSavedId(id || '');
          if (id) {
            setParentSentId('');
            setParentLink('');
          }
        }}
        onClose={() => setPickerModal(null)}
      />

      {/* Add Thread Message Picker (Saved Messages) */}
      <SearchablePickerModal
        visible={pickerModal === 'addThreadMsg'}
        title="Add thread message"
        items={localSaved.map((item) => ({
          id: item.id,
          icon: 'bookmark',
          name: item.title || 'Untitled Message',
          badge: item.type || 'Plain',
          subtitle: item.snippet || '(No text content)',
        }))}
        selectedId=""
        emptyText="No saved messages yet. Save a message in New Message first."
        onSelect={(id) => {
          if (!id) return;
          easeLayout();
          setQueuedItems((prev) => {
            if (prev.length >= MAX_THREAD_MESSAGES) return prev;
            return [
              ...prev,
              {
                uid: `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
                savedId: id,
              },
            ];
          });
        }}
        onClose={() => setPickerModal(null)}
      />

      <SendProgressModal
        visible={sendProgress.visible}
        title={sendProgress.title}
        status={sendProgress.status}
        cancelling={sendProgress.cancelling}
        cleaning={sendProgress.cleaning}
        logs={sendProgress.logs}
        canRetry={sendProgress.canRetry}
        canCleanup={sendProgress.canCleanup}
        onCancel={sendProgress.handleCancel}
        onRetry={sendProgress.handleRetry}
        onCleanup={sendProgress.handleCleanup}
        onClose={sendProgress.handleClose}
      />
    </View>
  );
}
