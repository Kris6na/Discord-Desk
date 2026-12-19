import { useState, useEffect, useMemo, useRef } from 'react';
import Cache from '@react-native-async-storage/async-storage';
import { Text, View, Pressable, Keyboard } from 'react-native';
import { Feather } from '@expo/vector-icons';
import {
  Field,
  Button,
  IconButton,
  ActionSheetMenu,
  CenterModal,
  SegmentedTabs,
  FocusScrollView,
  AvatarBadge,
  ScreenHeader,
  useTheme,
  RADIUS,
  BTN_SMALL,
  easeLayout,
  showAlert,
  showToast,
} from './ui';
import { SearchablePickerModal, buildSettingsState, botGuildCacheKey } from './windows';
import {
  fetchGuildsList,
  fetchSingleGuildData,
  isWebhook,
  verifyBotToken,
  verifyWebhookUrl,
  botAvatarUrl,
  webhookAvatarUrl,
} from './api';

function formatSyncedAgo(ts) {
  if (!ts) return 'Not synced';
  const diff = Math.max(0, Date.now() - Number(ts));
  if (diff < 60 * 1000) return 'Synced just now';
  if (diff < 60 * 60 * 1000) return `Synced ${Math.floor(diff / 60000)}m ago`;
  if (diff < 24 * 60 * 60 * 1000) return `Synced ${Math.floor(diff / 3600000)}h ago`;
  return `Synced ${Math.floor(diff / 86400000)}d ago`;
}

function TagBadge({ label, accent = false }) {
  const { colors, styles } = useTheme();
  return (
    <View
      style={{
        paddingHorizontal: 8,
        paddingVertical: 2,
        borderRadius: RADIUS.pill,
        backgroundColor: accent ? colors.accentSoft : colors.cardAlt,
        borderWidth: 1,
        borderColor: accent ? colors.accentBorder : colors.border,
      }}
    >
      <Text
        numberOfLines={1}
        style={[
          styles.smallMedium,
          {
            fontSize: 11,
            color: accent ? colors.accent : colors.muted,
          },
        ]}
      >
        {label}
      </Text>
    </View>
  );
}

export function Credentials({ cfg, save, navigation }) {
  const { colors, styles } = useTheme();
  const [tab, setTab] = useState('Bots');
  const [d, setD] = useState(() => buildSettingsState(cfg));
  const dRef = useRef(d);
  dRef.current = d;

  const [addBotOpen, setAddBotOpen] = useState(false);
  const [botNickname, setBotNickname] = useState('');
  const [botTokenDraft, setBotTokenDraft] = useState('');
  const [addingBot, setAddingBot] = useState(false);

  const [loadingGuildsBotId, setLoadingGuildsBotId] = useState('');
  const [guildPickerBot, setGuildPickerBot] = useState(null);
  const [availableGuilds, setAvailableGuilds] = useState([]);
  const [fetchingKey, setFetchingKey] = useState('');
  const [syncingAllBotId, setSyncingAllBotId] = useState('');
  const [guildStats, setGuildStats] = useState({});
  const [channelPickerTarget, setChannelPickerTarget] = useState(null);

  const [addHookOpen, setAddHookOpen] = useState(false);
  const [hookName, setHookName] = useState('');
  const [hookUrl, setHookUrl] = useState('');
  const [showHookUrl, setShowHookUrl] = useState(false);
  const [addingHook, setAddingHook] = useState(false);

  const [botMenuTarget, setBotMenuTarget] = useState(null);
  const [serverMenuTarget, setServerMenuTarget] = useState(null);
  const [hookMenuTarget, setHookMenuTarget] = useState(null);
  const [renameTarget, setRenameTarget] = useState(null);
  const [renameDraft, setRenameDraft] = useState('');
  const [tokenTarget, setTokenTarget] = useState(null);
  const [tokenDraft, setTokenDraft] = useState('');
  const [showTokenDraft, setShowTokenDraft] = useState(false);
  const [updatingToken, setUpdatingToken] = useState(false);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const nextStats = {};
      for (const b of d.bots || []) {
        for (const srv of b.servers || []) {
          const key = `${b.id}:${srv.id}`;
          try {
            const raw = await Cache.getItem(botGuildCacheKey(b.id, srv.id));
            if (raw) {
              const parsed = JSON.parse(raw);
              nextStats[key] = {
                channels: (parsed.list || []).length,
                channelList: Array.isArray(parsed.list) ? parsed.list : [],
                members: Array.isArray(parsed.members) ? parsed.members.length : null,
                syncedAt: parsed.time || null,
              };
            }
          } catch {}
        }
      }
      if (!cancelled) setGuildStats(nextStats);
    })();
    return () => {
      cancelled = true;
    };
  }, [d.bots]);

  const persistBotsAndDefault = async (nextBots, nextDefault, successMsg = '') => {
    const cur = dRef.current;
    const cleaned = {
      ...cur,
      bots: nextBots,
      token:
        (nextDefault?.kind === 'bot'
          ? nextBots.find((b) => b.id === nextDefault.id)?.token
          : '') ||
        nextBots[0]?.token ||
        '',
      defaultSender: nextDefault,
    };
    setD(cleaned);
    await save?.(cleaned, { silent: !successMsg });
    if (successMsg) showToast('Updated', successMsg, 'success');
  };

  const persistHooksAndDefault = async (nextHooks, nextDefault) => {
    const cur = dRef.current;
    const cleaned = {
      ...cur,
      webhooks: nextHooks,
      webhook: nextHooks[0]?.url || '',
      defaultSender: nextDefault,
    };
    setD(cleaned);
    await save?.(cleaned, { silent: true });
  };

  const setDefaultServerForBot = async (botItem, serverId) => {
    const cur = dRef.current;
    const nextBots = (cur.bots || []).map((b) =>
      b.id === botItem.id ? { ...b, defaultServerId: serverId } : b
    );
    await persistBotsAndDefault(nextBots, cur.defaultSender);
    showToast('Default server updated', '', 'success');
  };

  const setDefaultChannelForServer = async (botId, serverId, channelId) => {
    const cur = dRef.current;
    const nextBots = (cur.bots || []).map((b) => {
      if (b.id !== botId) return b;
      const nextServers = (b.servers || []).map((sItem) =>
        sItem.id === serverId ? { ...sItem, defaultChannelId: channelId || '' } : sItem
      );
      return { ...b, servers: nextServers };
    });
    await persistBotsAndDefault(nextBots, cur.defaultSender);
    showToast(channelId ? 'Default channel updated' : 'Default channel cleared', '', 'success');
  };

  const openRenameModal = (kind, item) => {
    setRenameTarget({ kind, id: item.id, name: item.name || '' });
    setRenameDraft(item.name || '');
  };

  const openUpdateTokenModal = (botItem) => {
    setTokenTarget(botItem);
    setTokenDraft('');
    setShowTokenDraft(false);
  };

  const saveUpdatedToken = async () => {
    if (!tokenTarget || updatingToken) return;
    const cleanToken = tokenDraft.trim();
    if (!cleanToken) {
      showToast('Bot token required', 'Enter the new Discord bot token.', 'error');
      return;
    }
    const cur = dRef.current;
    if (
      (cur.bots || []).some(
        (b) => b.id !== tokenTarget.id && (b.token || '').trim() === cleanToken
      )
    ) {
      showToast('Token already in use', 'Another bot in your list already uses this token.', 'error');
      return;
    }
    setUpdatingToken(true);
    try {
      const info = await verifyBotToken(cleanToken);
      const discordName = info?.username || tokenTarget.discordName || '';
      const avatarUrl = botAvatarUrl(info) || tokenTarget.avatarUrl || '';
      const latest = dRef.current;
      const nextBots = (latest.bots || []).map((b) =>
        b.id === tokenTarget.id
          ? {
              ...b,
              token: cleanToken,
              discordId: info?.id || b.discordId || '',
              discordName,
              avatarUrl,
            }
          : b
      );
      setTokenTarget(null);
      setTokenDraft('');
      setShowTokenDraft(false);
      await persistBotsAndDefault(nextBots, latest.defaultSender);
      showToast('Token updated', `Updated token for "${tokenTarget.name}".`, 'success');
    } catch (e) {
      showToast('Invalid bot token', e.message, 'error');
    } finally {
      setUpdatingToken(false);
    }
  };

  const saveRename = async () => {
    if (!renameTarget) return;
    const clean = renameDraft.trim();
    if (!clean) {
      showToast('Name required', 'Enter a name to continue.', 'error');
      return;
    }
    const cur = dRef.current;
    if (renameTarget.kind === 'bot') {
      const nextBots = (cur.bots || []).map((b) =>
        b.id === renameTarget.id ? { ...b, name: clean } : b
      );
      setRenameTarget(null);
      await persistBotsAndDefault(nextBots, cur.defaultSender);
      showToast('Renamed', `Bot renamed to "${clean}".`, 'success');
    } else {
      const nextHooks = (cur.webhooks || []).map((h) =>
        h.id === renameTarget.id ? { ...h, name: clean } : h
      );
      setRenameTarget(null);
      await persistHooksAndDefault(nextHooks, cur.defaultSender);
      showToast('Renamed', `Webhook renamed to "${clean}".`, 'success');
    }
  };

  const addBot = async () => {
    const cleanToken = botTokenDraft.trim();
    if (!cleanToken) {
      showToast('Bot token required', 'Enter a Discord bot token to continue.', 'error');
      return;
    }
    const cur = dRef.current;
    if ((cur.bots || []).some((b) => (b.token || '').trim() === cleanToken)) {
      showToast('Bot already added', 'This bot is already in your list.', 'error');
      return;
    }
    setAddingBot(true);
    try {
      const info = await verifyBotToken(cleanToken);
      const discordName = info?.username || '';
      const resolvedName =
        botNickname.trim() || info?.global_name || discordName || 'Discord bot';
      const avatarUrl = botAvatarUrl(info);
      const newId = info?.id ? `${info.id}-${Date.now()}` : `${Date.now()}`;
      const newBot = {
        id: newId,
        discordId: info?.id || '',
        name: resolvedName,
        discordName,
        avatarUrl,
        servers: [],
        defaultServerId: '',
        token: cleanToken,
      };
      easeLayout();
      const latest = dRef.current;
      const nextBots = [...(latest.bots || []), newBot];
      const nextDefault = latest.defaultSender || { kind: 'bot', id: newId };
      setBotNickname('');
      setBotTokenDraft('');
      setAddBotOpen(false);
      await persistBotsAndDefault(nextBots, nextDefault);
      showToast('Bot added', '', 'success');
    } catch (e) {
      showToast('Invalid bot token', e.message, 'error');
    } finally {
      setAddingBot(false);
    }
  };

  const removeBot = (botItem) => {
    showAlert(
      'Remove bot?',
      `Remove "${botItem.name}" and clear its cached servers?`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Remove',
          style: 'destructive',
          onPress: async () => {
            for (const srv of botItem.servers || []) {
              await Cache.removeItem(botGuildCacheKey(botItem.id, srv.id)).catch(() => {});
            }
            easeLayout();
            const cur = dRef.current;
            const nextBots = (cur.bots || []).filter((b) => b.id !== botItem.id);
            let nextDefault = cur.defaultSender;
            if (nextDefault?.kind === 'bot' && nextDefault.id === botItem.id) {
              nextDefault = nextBots[0]
                ? { kind: 'bot', id: nextBots[0].id }
                : (cur.webhooks || [])[0]
                ? { kind: 'webhook', id: cur.webhooks[0].id }
                : null;
            }
            await persistBotsAndDefault(nextBots, nextDefault);
            showToast('Bot removed', '', 'success');
          },
        },
      ]
    );
  };

  const openSelectServer = async (botItem) => {
    if (!botItem?.token) return;
    setLoadingGuildsBotId(botItem.id);
    try {
      const guilds = await fetchGuildsList(botItem.token);
      setAvailableGuilds(guilds);
      setGuildPickerBot(botItem);
    } catch (e) {
      showToast('Could not load servers', e.message, 'error');
    } finally {
      setLoadingGuildsBotId('');
    }
  };

  const handlePickGuildToAdd = async (pickedGuildId) => {
    if (!pickedGuildId || !guildPickerBot) return;
    const gObj = availableGuilds.find((g) => g.id === pickedGuildId);
    if (!gObj) return;

    const cur = dRef.current;
    const latestBot = (cur.bots || []).find((b) => b.id === guildPickerBot.id) || guildPickerBot;
    const currentServers = Array.isArray(latestBot.servers) ? latestBot.servers : [];
    if (currentServers.some((sItem) => sItem.id === gObj.id)) {
      return;
    }

    easeLayout();
    const nextBots = (cur.bots || []).map((b) => {
      if (b.id !== guildPickerBot.id) return b;
      const nextServers = [
        ...currentServers,
        { id: gObj.id, name: gObj.name, icon: gObj.icon || '' },
      ];
      const nextDefSrv =
        b.defaultServerId && nextServers.some((sItem) => sItem.id === b.defaultServerId)
          ? b.defaultServerId
          : gObj.id;
      return {
        ...b,
        servers: nextServers,
        defaultServerId: nextDefSrv,
      };
    });
    await persistBotsAndDefault(nextBots, cur.defaultSender);
    showToast('Server added', '', 'success');
  };

  const runFetchGuildCache = async (botItem, srv, { silent = false } = {}) => {
    const key = `${botItem.id}:${srv.id}`;
    setFetchingKey(key);
    try {
      const res = await fetchSingleGuildData(botItem.token, srv);
      await Cache.setItem(botGuildCacheKey(botItem.id, srv.id), JSON.stringify(res));
      setGuildStats((prev) => ({
        ...prev,
        [key]: {
          channels: res.list.length,
          channelList: res.list,
          members: res.members.length,
          syncedAt: res.time,
        },
      }));
      if (!silent) {
        const memberHint =
          res.members.length === 0
            ? '\n\n0 members synced — enable Server Members Intent in the Discord Developer Portal if you want @member autocomplete.'
            : '';
        showToast(
          'Server synced',
          `Synced ${res.list.length} channels/threads, ${res.roles.length} roles, ${res.members.length} members, and ${res.emojis.length} emojis for ${srv.name}.${memberHint}`, 'success'
        );
      }
      return true;
    } catch (e) {
      if (!silent) showToast('Could not sync server', e.message, 'error');
      return false;
    } finally {
      setFetchingKey('');
    }
  };

  const runSyncAllServers = async (botItem) => {
    const servers = Array.isArray(botItem?.servers) ? botItem.servers : [];
    if (!servers.length || syncingAllBotId || fetchingKey) return;
    setSyncingAllBotId(botItem.id);
    let okCount = 0;
    let failCount = 0;
    try {
      for (const srv of servers) {
        const ok = await runFetchGuildCache(botItem, srv, { silent: true });
        if (ok) okCount += 1;
        else failCount += 1;
      }
      if (failCount === 0) {
        showToast(
          'Servers synced',
          `Synced ${okCount} ${okCount === 1 ? 'server' : 'servers'} for ${botItem.name}.`,
          'success'
        );
      } else {
        showToast(
          'Some servers did not sync',
          `Synced ${okCount} of ${servers.length} servers for ${botItem.name}. ${failCount} failed.`, 'error'
        );
      }
    } finally {
      setSyncingAllBotId('');
    }
  };

  const confirmFetchGuild = (botItem, srv) => {
    const key = `${botItem.id}:${srv.id}`;
    const alreadyCached = !!guildStats[key]?.syncedAt;
    showAlert(
      alreadyCached ? 'Sync server data again?' : 'Sync server data?',
      alreadyCached
        ? `Sync channels, threads, roles, members, and emojis for "${srv.name}"?`
        : `Sync channels, threads, roles, members, and emojis for "${srv.name}"?`,
      [
        { text: 'Cancel', style: 'cancel' },
        { text: alreadyCached ? 'Sync again' : 'Sync', onPress: () => runFetchGuildCache(botItem, srv) },
      ]
    );
  };

  const confirmRemoveGuild = (botItem, srv) => {
    showAlert(
      'Remove server?',
      `Remove "${srv.name}" from ${botItem.name} and clear its cached data?`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Remove',
          style: 'destructive',
          onPress: async () => {
            await Cache.removeItem(botGuildCacheKey(botItem.id, srv.id)).catch(() => {});
            easeLayout();
            const cur = dRef.current;
            const nextBots = (cur.bots || []).map((b) => {
              if (b.id !== botItem.id) return b;
              const remainingServers = (b.servers || []).filter(
                (sItem) => sItem.id !== srv.id
              );
              const nextDefSrv =
                b.defaultServerId &&
                remainingServers.some((sItem) => sItem.id === b.defaultServerId)
                  ? b.defaultServerId
                  : remainingServers[0]?.id || '';
              return {
                ...b,
                servers: remainingServers,
                defaultServerId: nextDefSrv,
              };
            });
            setGuildStats((prev) => {
              const copy = { ...prev };
              delete copy[`${botItem.id}:${srv.id}`];
              return copy;
            });
            await persistBotsAndDefault(nextBots, cur.defaultSender);
            showToast('Server removed', '', 'success');
          },
        },
      ]
    );
  };

  const addWebhook = async () => {
    const cleanUrl = hookUrl.trim();
    const label = hookName.trim();
    if (!label || !cleanUrl) {
      showToast('Missing fields', 'Enter both a webhook name and URL.', 'error');
      return;
    }
    if (!isWebhook(cleanUrl)) {
      showToast('Invalid URL', 'Enter a valid Discord webhook URL.', 'error');
      return;
    }
    setAddingHook(true);
    try {
      let channelId = '';
      let guildIdFound = '';
      let avatarUrl = '';
      let discordName = '';
      try {
        const info = await verifyWebhookUrl(cleanUrl);
        channelId = info?.channel_id || '';
        guildIdFound = info?.guild_id || '';
        avatarUrl = webhookAvatarUrl(info);
        discordName = info?.name || '';
      } catch {}
      easeLayout();
      const cur = dRef.current;
      const newId = `${Date.now()}`;
      const nextHooks = [
        ...(cur.webhooks || []),
        {
          id: newId,
          name: label,
          url: cleanUrl,
          channelId,
          guildId: guildIdFound,
          avatarUrl,
          discordName,
        },
      ];
      const nextDefault = cur.defaultSender || { kind: 'webhook', id: newId };
      setHookName('');
      setHookUrl('');
      setShowHookUrl(false);
      setAddHookOpen(false);
      await persistHooksAndDefault(nextHooks, nextDefault);
      showToast('Webhook added', '', 'success');
    } finally {
      setAddingHook(false);
    }
  };

  const removeWebhook = (hookItem) => {
    showAlert(
      'Remove webhook?',
      `Remove "${hookItem.name}"?`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Remove',
          style: 'destructive',
          onPress: async () => {
            easeLayout();
            const cur = dRef.current;
            const nextHooks = (cur.webhooks || []).filter((h) => h.id !== hookItem.id);
            let nextDefault = cur.defaultSender;
            if (nextDefault?.kind === 'webhook' && nextDefault.id === hookItem.id) {
              nextDefault = (cur.bots || [])[0]
                ? { kind: 'bot', id: cur.bots[0].id }
                : nextHooks[0]
                ? { kind: 'webhook', id: nextHooks[0].id }
                : null;
            }
            await persistHooksAndDefault(nextHooks, nextDefault);
            showToast('Webhook removed', '', 'success');
          },
        },
      ]
    );
  };

  const addedServerIdsForPicker = useMemo(() => {
    if (!guildPickerBot) return new Set();
    const latestBot =
      (d.bots || []).find((b) => b.id === guildPickerBot.id) || guildPickerBot;
    return new Set((latestBot.servers || []).map((sItem) => sItem.id));
  }, [guildPickerBot, d.bots]);

  const channelPickerData = useMemo(() => {
    if (!channelPickerTarget) return { items: [], selectedId: '' };
    const { botId, serverId } = channelPickerTarget;
    const latestBot = (d.bots || []).find((b) => b.id === botId);
    const latestSrv = (latestBot?.servers || []).find((sItem) => sItem.id === serverId);
    const statObj = guildStats[`${botId}:${serverId}`];
    const items = (statObj?.channelList || []).map((ch) => ({
      id: ch.id,
      name: ch.label || ch.name,
    }));
    return {
      items,
      selectedId: latestSrv?.defaultChannelId || '',
    };
  }, [channelPickerTarget, d.bots, guildStats]);

  const activeBotMenu = useMemo(() => {
    if (!botMenuTarget) return null;
    return (d.bots || []).find((b) => b.id === botMenuTarget.id) || botMenuTarget;
  }, [botMenuTarget, d.bots]);

  const activeServerMenu = useMemo(() => {
    if (!serverMenuTarget) return null;
    const latestBot =
      (d.bots || []).find((b) => b.id === serverMenuTarget.botId) || null;
    const latestSrv = latestBot
      ? (latestBot.servers || []).find((s) => s.id === serverMenuTarget.serverId) || null
      : null;
    if (!latestBot || !latestSrv) return null;
    return { bot: latestBot, srv: latestSrv };
  }, [serverMenuTarget, d.bots]);

  const activeHookMenu = useMemo(() => {
    if (!hookMenuTarget) return null;
    return (d.webhooks || []).find((h) => h.id === hookMenuTarget.id) || hookMenuTarget;
  }, [hookMenuTarget, d.webhooks]);

  return (
    <View style={{ flex: 1 }}>
      <ScreenHeader title="Credentials" onBack={() => navigation?.goBack()} />

      <View style={{ paddingHorizontal: 18, marginBottom: 14 }}>
        <SegmentedTabs
          options={['Bots', 'Webhooks']}
          value={tab}
          onChange={(v) => {
            easeLayout();
            setTab(v);
          }}
          height={40}
        />
      </View>

      <FocusScrollView
        style={{ flex: 1 }}
        contentContainerStyle={{ paddingHorizontal: 18, paddingBottom: 42 }}
      >
        {tab === 'Bots' ? (
          <View>
            {(d.bots || []).length === 0 ? (
              <View style={styles.card}>
                <Text style={[styles.muted, { textAlign: 'center', marginBottom: 0 }]}>
                  No bot tokens added yet
                </Text>
              </View>
            ) : (
              (d.bots || []).map((b) => {
                const isDef = d.defaultSender?.kind === 'bot' && d.defaultSender.id === b.id;
                const botServers = Array.isArray(b.servers) ? b.servers : [];
                const effectiveDefServerId =
                  (b.defaultServerId &&
                  botServers.some((sItem) => sItem.id === b.defaultServerId)
                    ? b.defaultServerId
                    : '') ||
                  botServers[0]?.id ||
                  '';
                const isLoadingGuilds = loadingGuildsBotId === b.id;
                const isSyncingAll = syncingAllBotId === b.id;

                return (
                  <View key={b.id} style={styles.card}>
                    <View
                      style={{
                        flexDirection: 'row',
                        alignItems: 'center',
                        gap: 10,
                      }}
                    >
                      <AvatarBadge
                        uri={b.avatarUrl}
                        fallback={b.name}
                        icon="cpu"
                        size={38}
                        accent={isDef}
                      />
                      <View style={{ flex: 1 }}>
                        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                          <Text
                            numberOfLines={1}
                            style={[styles.medium, { flexShrink: 1, marginBottom: 2 }]}
                          >
                            {b.name}
                          </Text>
                          {isDef ? <TagBadge label="Default" accent /> : null}
                        </View>
                        <Text numberOfLines={1} style={[styles.muted, { marginBottom: 0 }]}>
                          {[
                            b.discordName ? `@${b.discordName}` : null,
                            `${botServers.length} ${
                              botServers.length === 1 ? 'server' : 'servers'
                            }`,
                            isSyncingAll ? 'Syncing all…' : null,
                          ]
                            .filter(Boolean)
                            .join(' · ')}
                        </Text>
                      </View>

                      <IconButton
                        compact
                        icon="more-horizontal"
                        accessibilityLabel={`More options for ${b.name}`}
                        onPress={() => {
                          Keyboard.dismiss();
                          setBotMenuTarget(b);
                        }}
                      />
                    </View>

                    <View
                      style={{
                        marginTop: 12,
                        borderTopWidth: 1,
                        borderColor: colors.border,
                      }}
                    >
                      {botServers.length === 0 ? (
                        <Text style={[styles.muted, { marginBottom: 10, paddingTop: 10 }]}>
                          No servers added yet. Tap Add Server below to add one.
                        </Text>
                      ) : (
                        botServers.map((srv, sIdx) => {
                          const statKey = `${b.id}:${srv.id}`;
                          const isFetching = fetchingKey === statKey;
                          const statObj = guildStats[statKey];
                          const cachedCount = statObj?.channels;
                          const cachedList = statObj?.channelList || [];
                          const cachedMembers = statObj?.members;
                          const isSrvDef = effectiveDefServerId === srv.id;
                          const isSynced = typeof cachedCount === 'number';
                          const defChId = srv.defaultChannelId || '';
                          const defChHit = defChId
                            ? cachedList.find((ch) => ch.id === defChId)
                            : null;
                          const defChLabel = defChId
                            ? defChHit?.label || defChHit?.name || `Channel (${defChId})`
                            : 'No default channel set';
                          return (
                            <View
                              key={srv.id}
                              style={{
                                paddingTop: 12,
                                paddingBottom: 12,
                                borderBottomWidth: 1,
                                borderColor: colors.border,
                              }}
                            >
                              <View
                                style={{
                                  flexDirection: 'row',
                                  alignItems: 'flex-start',
                                  justifyContent: 'space-between',
                                  gap: 8,
                                }}
                              >
                                <View style={{ flex: 1 }}>
                                  <Text numberOfLines={1} style={[styles.medium, { marginBottom: 2 }]}>
                                    {srv.name}
                                  </Text>
                                  {isSynced ? (
                                    <Pressable
                                      onPress={() =>
                                        setChannelPickerTarget({
                                          botId: b.id,
                                          serverId: srv.id,
                                          serverName: srv.name,
                                        })
                                      }
                                      hitSlop={6}
                                      style={({ pressed }) => ({
                                        flexDirection: 'row',
                                        alignItems: 'center',
                                        alignSelf: 'flex-start',
                                        gap: 2,
                                        paddingVertical: 2,
                                        opacity: pressed ? 0.72 : 1,
                                      })}
                                    >
                                      <Text
                                        numberOfLines={1}
                                        style={[
                                          styles.smallMedium,
                                          { color: colors.accent, flexShrink: 1 },
                                        ]}
                                      >
                                        {defChLabel}
                                      </Text>
                                      <Feather
                                        name="chevron-right"
                                        size={13}
                                        color={colors.accent}
                                      />
                                    </Pressable>
                                  ) : (
                                    <Text numberOfLines={1} style={[styles.muted, { marginBottom: 0 }]}>
                                      No default channel set
                                    </Text>
                                  )}
                                </View>

                                <IconButton
                                  compact
                                  icon="more-horizontal"
                                  accessibilityLabel={`More options for ${srv.name}`}
                                  onPress={() => {
                                    Keyboard.dismiss();
                                    setServerMenuTarget({ botId: b.id, serverId: srv.id });
                                  }}
                                />
                              </View>

                              <View
                                style={{
                                  flexDirection: 'row',
                                  flexWrap: 'wrap',
                                  alignItems: 'center',
                                  gap: 6,
                                  marginTop: 6,
                                }}
                              >
                                {isSrvDef ? <TagBadge label="Default" accent /> : null}
                                <TagBadge
                                  label={
                                    isFetching
                                      ? 'Syncing…'
                                      : formatSyncedAgo(statObj?.syncedAt)
                                  }
                                />
                              </View>

                              {typeof cachedCount === 'number' && cachedMembers === 0 ? (
                                <Text style={[styles.muted, { marginTop: 6, marginBottom: 0 }]}>
                                  0 members synced · Enable Server Members Intent in Discord Developer Portal for @member autocomplete
                                </Text>
                              ) : null}
                            </View>
                          );
                        })
                      )}

                      <View style={{ marginTop: botServers.length > 0 ? 10 : 0 }}>
                        <Button
                          compact
                          quiet
                          icon="plus"
                          title={isLoadingGuilds ? 'Loading servers…' : 'Add server'}
                          disabled={isLoadingGuilds}
                          onPress={() => openSelectServer(b)}
                        />
                      </View>
                    </View>
                  </View>
                );
              })
            )}

            {addBotOpen ? (
              <View style={styles.card}>
                <View
                  style={{
                    flexDirection: 'row',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    marginBottom: 10,
                  }}
                >
                  <Text style={styles.medium}>Add Bot Token</Text>
                  <Pressable
                    onPress={() => {
                      easeLayout();
                      setAddBotOpen(false);
                    }}
                    style={{
                      width: BTN_SMALL,
                      height: BTN_SMALL,
                      borderRadius: RADIUS.pill,
                      alignItems: 'center',
                      justifyContent: 'center',
                    }}
                  >
                    <Feather name="x" size={16} color={colors.muted} />
                  </Pressable>
                </View>
                <Field
                  label="Bot token"
                  value={botTokenDraft}
                  onChangeText={setBotTokenDraft}
                  secureTextEntry
                  placeholder="Paste Discord bot token"
                />
                <Field
                  label="Nickname (optional)"
                  value={botNickname}
                  onChangeText={setBotNickname}
                  placeholder="Auto-fills from Discord if blank"
                />
                <Button
                  icon="check"
                  title={addingBot ? 'Verifying…' : 'Save bot token'}
                  disabled={addingBot}
                  onPress={addBot}
                />
              </View>
            ) : (
              <Button
                quiet
                icon="plus"
                title="Add bot token"
                onPress={() => {
                  easeLayout();
                  setAddBotOpen(true);
                }}
              />
            )}
          </View>
        ) : (
          <View>
            {(d.webhooks || []).length === 0 ? (
              <View style={styles.card}>
                <Text style={[styles.muted, { textAlign: 'center', marginBottom: 0 }]}>
                  No webhook URLs added yet
                </Text>
              </View>
            ) : (
              (d.webhooks || []).map((h) => {
                const isDef = d.defaultSender?.kind === 'webhook' && d.defaultSender.id === h.id;
                const destHint = h.channelId
                  ? `Channel ID: ${h.channelId}`
                  : h.guildId
                  ? `Server ID: ${h.guildId}`
                  : 'Webhook URL';
                return (
                  <View
                    key={h.id}
                    style={[
                      styles.card,
                      {
                        flexDirection: 'row',
                        alignItems: 'center',
                        gap: 10,
                      },
                    ]}
                  >
                    <AvatarBadge
                      uri={h.avatarUrl}
                      fallback={h.name}
                      icon="link"
                      size={38}
                      accent={isDef}
                    />
                    <View style={{ flex: 1 }}>
                      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                        <Text
                          numberOfLines={1}
                          style={[styles.medium, { flexShrink: 1, marginBottom: 2 }]}
                        >
                          {h.name}
                        </Text>
                        {isDef ? <TagBadge label="Default" accent /> : null}
                      </View>
                      <Text numberOfLines={1} style={[styles.muted, { marginBottom: 0 }]}>
                        {destHint}
                      </Text>
                    </View>
                    <IconButton
                      compact
                      icon="more-horizontal"
                      accessibilityLabel={`More options for ${h.name}`}
                      onPress={() => {
                        Keyboard.dismiss();
                        setHookMenuTarget(h);
                      }}
                    />
                  </View>
                );
              })
            )}

            {addHookOpen ? (
              <View style={styles.card}>
                <View
                  style={{
                    flexDirection: 'row',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    marginBottom: 10,
                  }}
                >
                  <Text style={styles.medium}>Add Webhook URL</Text>
                  <Pressable
                    onPress={() => {
                      easeLayout();
                      setShowHookUrl(false);
                      setAddHookOpen(false);
                    }}
                    style={{
                      width: BTN_SMALL,
                      height: BTN_SMALL,
                      borderRadius: RADIUS.pill,
                      alignItems: 'center',
                      justifyContent: 'center',
                    }}
                  >
                    <Feather name="x" size={16} color={colors.muted} />
                  </Pressable>
                </View>
                <Field
                  label="Webhook name"
                  value={hookName}
                  onChangeText={setHookName}
                  placeholder="e.g. Announcements"
                />
                <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: 8 }}>
                  <View style={{ flex: 1 }}>
                    <Field
                      label="Webhook URL"
                      value={hookUrl}
                      onChangeText={setHookUrl}
                      secureTextEntry={!showHookUrl}
                      autoCapitalize="none"
                      autoCorrect={false}
                      placeholder="https://discord.com/api/webhooks/..."
                    />
                  </View>
                  <View style={{ marginBottom: 10 }}>
                    <IconButton
                      icon={showHookUrl ? 'eye-off' : 'eye'}
                      accessibilityLabel={showHookUrl ? 'Hide webhook URL' : 'Show webhook URL'}
                      onPress={() => setShowHookUrl((v) => !v)}
                    />
                  </View>
                </View>
                <Button
                  icon="check"
                  title={addingHook ? 'Adding…' : 'Save webhook URL'}
                  disabled={addingHook}
                  onPress={addWebhook}
                />
              </View>
            ) : (
              <Button
                quiet
                icon="plus"
                title="Add webhook URL"
                onPress={() => {
                  easeLayout();
                  setAddHookOpen(true);
                }}
              />
            )}
          </View>
        )}
      </FocusScrollView>

      {/* Bot Action Sheet */}
      <ActionSheetMenu
        visible={!!activeBotMenu}
        title={activeBotMenu?.name || 'Bot'}
        subtitle={activeBotMenu?.discordName ? `@${activeBotMenu.discordName}` : 'Discord bot'}
        onClose={() => setBotMenuTarget(null)}
        actions={
          activeBotMenu
            ? (() => {
                const isDef =
                  d.defaultSender?.kind === 'bot' && d.defaultSender.id === activeBotMenu.id;
                const hasServers = (activeBotMenu.servers || []).length > 0;
                return [
                  isDef ? null : {
                    key: 'default',
                    icon: 'star',
                    label: 'Set as default sender',
                    tone: 'accent',
                    onPress: async () => {
                      await persistBotsAndDefault(dRef.current.bots || [], {
                        kind: 'bot',
                        id: activeBotMenu.id,
                      });
                      showToast('Default sender updated', '', 'success');
                    },
                  },
                  {
                    key: 'sync-all',
                    icon: 'refresh-cw',
                    label: 'Sync all servers',
                    disabled: !hasServers || !!fetchingKey || !!syncingAllBotId,
                    onPress: () => runSyncAllServers(activeBotMenu),
                  },
                  {
                    key: 'update-token',
                    icon: 'key',
                    label: 'Update token',
                    onPress: () => openUpdateTokenModal(activeBotMenu),
                  },
                  {
                    key: 'rename',
                    icon: 'edit-2',
                    label: 'Rename bot',
                    onPress: () => openRenameModal('bot', activeBotMenu),
                  },
                  {
                    key: 'delete',
                    icon: 'trash-2',
                    label: 'Remove bot',
                    tone: 'danger',
                    onPress: () => removeBot(activeBotMenu),
                  },
                ];
              })()
            : []
        }
      />

      {/* Server Action Sheet */}
      <ActionSheetMenu
        visible={!!activeServerMenu}
        title={activeServerMenu?.srv?.name || 'Server'}
        subtitle={activeServerMenu?.bot?.name || ''}
        onClose={() => setServerMenuTarget(null)}
        actions={
          activeServerMenu
            ? (() => {
                const { bot, srv } = activeServerMenu;
                const statKey = `${bot.id}:${srv.id}`;
                const statObj = guildStats[statKey];
                const isSynced = typeof statObj?.channels === 'number';
                const botServers = Array.isArray(bot.servers) ? bot.servers : [];
                const effectiveDefId =
                  (bot.defaultServerId &&
                  botServers.some((sItem) => sItem.id === bot.defaultServerId)
                    ? bot.defaultServerId
                    : '') ||
                  botServers[0]?.id ||
                  '';
                const isSrvDef = effectiveDefId === srv.id;
                return [
                  {
                    key: 'sync',
                    icon: 'download',
                    label: isSynced ? 'Sync server again' : 'Sync server',
                    tone: 'accent',
                    disabled: !!fetchingKey || !!syncingAllBotId,
                    onPress: () => confirmFetchGuild(bot, srv),
                  },
                  isSrvDef ? null : {
                    key: 'default-server',
                    icon: 'star',
                    label: 'Set as default server',
                    onPress: () => setDefaultServerForBot(bot, srv.id),
                  },
                  {
                    key: 'delete',
                    icon: 'trash-2',
                    label: 'Remove server',
                    tone: 'danger',
                    onPress: () => confirmRemoveGuild(bot, srv),
                  },
                ];
              })()
            : []
        }
      />

      {/* Webhook Action Sheet */}
      <ActionSheetMenu
        visible={!!activeHookMenu}
        title={activeHookMenu?.name || 'Webhook'}
        subtitle={
          activeHookMenu?.channelId
            ? `Channel ID: ${activeHookMenu.channelId}`
            : activeHookMenu?.guildId
            ? `Server ID: ${activeHookMenu.guildId}`
            : 'Webhook'
        }
        onClose={() => setHookMenuTarget(null)}
        actions={
          activeHookMenu
            ? (() => {
                const isDef =
                  d.defaultSender?.kind === 'webhook' &&
                  d.defaultSender.id === activeHookMenu.id;
                return [
                  isDef ? null : {
                    key: 'default',
                    icon: 'star',
                    label: 'Set as default sender',
                    tone: 'accent',
                    onPress: async () => {
                      await persistHooksAndDefault(dRef.current.webhooks || [], {
                        kind: 'webhook',
                        id: activeHookMenu.id,
                      });
                      showToast('Default sender updated', '', 'success');
                    },
                  },
                  {
                    key: 'rename',
                    icon: 'edit-2',
                    label: 'Rename webhook',
                    onPress: () => openRenameModal('webhook', activeHookMenu),
                  },
                  {
                    key: 'delete',
                    icon: 'trash-2',
                    label: 'Remove webhook',
                    tone: 'danger',
                    onPress: () => removeWebhook(activeHookMenu),
                  },
                ];
              })()
            : []
        }
      />

      {/* Update Bot Token Modal */}
      <CenterModal
        visible={!!tokenTarget}
        onClose={() => {
          if (!updatingToken) {
            setTokenTarget(null);
            setTokenDraft('');
            setShowTokenDraft(false);
          }
        }}
        padding={20}
      >
        <View style={styles.card}>
          <Text style={[styles.title, { marginBottom: 4 }]}>Update Bot Token</Text>
          <Text style={[styles.muted, { marginBottom: 10 }]}>
            Replace the token for {tokenTarget?.name || 'this bot'} without losing its saved servers or default channels.
          </Text>
          <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: 8 }}>
            <View style={{ flex: 1 }}>
              <Field
                label="New bot token"
                value={tokenDraft}
                onChangeText={setTokenDraft}
                editable={!updatingToken}
                secureTextEntry={!showTokenDraft}
                autoCapitalize="none"
                autoCorrect={false}
                placeholder="Paste new Discord bot token"
              />
            </View>
            <View style={{ marginBottom: 10 }}>
              <IconButton
                icon={showTokenDraft ? 'eye-off' : 'eye'}
                accessibilityLabel={showTokenDraft ? 'Hide bot token' : 'Show bot token'}
                disabled={updatingToken}
                onPress={() => setShowTokenDraft((v) => !v)}
              />
            </View>
          </View>
          <View style={{ flexDirection: 'row', gap: 8, marginTop: 4 }}>
            <View style={{ flex: 1 }}>
              <Button
                compact
                quiet
                title="Cancel"
                disabled={updatingToken}
                onPress={() => {
                  setTokenTarget(null);
                  setTokenDraft('');
                  setShowTokenDraft(false);
                }}
              />
            </View>
            <View style={{ flex: 1 }}>
              <Button
                compact
                title={updatingToken ? 'Verifying…' : 'Update'}
                disabled={!tokenDraft.trim() || updatingToken}
                onPress={saveUpdatedToken}
              />
            </View>
          </View>
        </View>
      </CenterModal>

      {/* Rename Bot / Webhook Modal */}
      <CenterModal
        visible={!!renameTarget}
        onClose={() => setRenameTarget(null)}
        padding={20}
      >
        <View style={styles.card}>
          <Text style={[styles.title, { marginBottom: 10 }]}>
            {renameTarget?.kind === 'webhook' ? 'Rename Webhook' : 'Rename Bot'}
          </Text>
          <Field
            label="Name"
            value={renameDraft}
            onChangeText={setRenameDraft}
            placeholder="Enter new name"
          />
          <View style={{ flexDirection: 'row', gap: 8, marginTop: 4 }}>
            <View style={{ flex: 1 }}>
              <Button compact quiet title="Cancel" onPress={() => setRenameTarget(null)} />
            </View>
            <View style={{ flex: 1 }}>
              <Button
                compact
                title="Save"
                disabled={!renameDraft.trim()}
                onPress={saveRename}
              />
            </View>
          </View>
        </View>
      </CenterModal>

      <SearchablePickerModal
        visible={!!guildPickerBot}
        title={guildPickerBot ? `Add server (${guildPickerBot.name})` : 'Add server'}
        items={availableGuilds.map((g) => ({
          id: g.id,
          name: g.name,
          avatarUrl: g.icon || '',
          icon: 'server',
          badge: addedServerIdsForPicker.has(g.id) ? 'Added' : '',
        }))}
        selectedId=""
        emptyText="No servers found for this bot."
        onSelect={handlePickGuildToAdd}
        onClose={() => setGuildPickerBot(null)}
      />

      <SearchablePickerModal
        visible={!!channelPickerTarget}
        title={
          channelPickerTarget
            ? `Default Channel (${channelPickerTarget.serverName})`
            : 'Default Channel'
        }
        items={channelPickerData.items}
        selectedId={channelPickerData.selectedId}
        allowClear
        emptyText="No synced channels found for this server."
        onSelect={(pickedChId) => {
          if (!channelPickerTarget) return;
          setDefaultChannelForServer(
            channelPickerTarget.botId,
            channelPickerTarget.serverId,
            pickedChId
          );
        }}
        onClose={() => setChannelPickerTarget(null)}
      />
    </View>
  );
}
