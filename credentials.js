import { useState, useEffect, useMemo, useRef } from 'react';
import Cache from '@react-native-async-storage/async-storage';
import { Text, View, Pressable } from 'react-native';
import { Feather } from '@expo/vector-icons';
import {
  Field,
  Button,
  PressScale,
  SegmentedTabs,
  FocusScrollView,
  AvatarBadge,
  easeLayout,
  s,
  c,
  BTN_HEIGHT,
  showAlert,
} from './ui';
import { SearchablePickerModal, buildSettingsState } from './windows';
import {
  fetchGuildsList,
  fetchSingleGuildData,
  isWebhook,
  verifyBotToken,
  verifyWebhookUrl,
  botAvatarUrl,
  webhookAvatarUrl,
} from './api';

const botGuildCacheKey = (botId, guildId) => `guild_cache_${botId}_${guildId}`;

export function Credentials({ cfg, save, navigation }) {
  const [tab, setTab] = useState('Bots');
  const [d, setD] = useState(() => buildSettingsState(cfg));
  const dRef = useRef(d);
  dRef.current = d;

  const [editMode, setEditMode] = useState(false);

  const [addBotOpen, setAddBotOpen] = useState(false);
  const [botNickname, setBotNickname] = useState('');
  const [botTokenDraft, setBotTokenDraft] = useState('');
  const [addingBot, setAddingBot] = useState(false);

  const [loadingGuildsBotId, setLoadingGuildsBotId] = useState('');
  const [guildPickerBot, setGuildPickerBot] = useState(null);
  const [availableGuilds, setAvailableGuilds] = useState([]);
  const [fetchingKey, setFetchingKey] = useState('');
  const [guildStats, setGuildStats] = useState({});

  const [addHookOpen, setAddHookOpen] = useState(false);
  const [hookName, setHookName] = useState('');
  const [hookUrl, setHookUrl] = useState('');
  const [addingHook, setAddingHook] = useState(false);

  // Load cached counts for each bot's added servers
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
    if (successMsg) showAlert('Updated', successMsg);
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
  };

  const addBot = async () => {
    const cleanToken = botTokenDraft.trim();
    if (!cleanToken) {
      showAlert('Bot Token Required', 'Enter a Discord bot token to continue.');
      return;
    }
    const cur = dRef.current;
    if ((cur.bots || []).some((b) => (b.token || '').trim() === cleanToken)) {
      showAlert('Bot Already Added', 'This bot is already in your list.');
      return;
    }
    setAddingBot(true);
    try {
      const info = await verifyBotToken(cleanToken);
      const discordName = info?.username || '';
      const resolvedName =
        botNickname.trim() || info?.global_name || discordName || 'Discord Bot';
      const avatarUrl = botAvatarUrl(info);
      const newId = info?.id ? `${info.id}-${Date.now()}` : `${Date.now()}`;
      const newBot = {
        id: newId,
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
    } catch (e) {
      showAlert('Invalid bot token', e.message);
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
          },
        },
      ]
    );
  };

  // Fetch accessible servers on demand when tapping Add Server
  const openSelectServer = async (botItem) => {
    if (!botItem?.token) return;
    setLoadingGuildsBotId(botItem.id);
    try {
      const guilds = await fetchGuildsList(botItem.token);
      setAvailableGuilds(guilds);
      setGuildPickerBot(botItem);
    } catch (e) {
      showAlert('Could not load servers', e.message);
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
  };

  const runFetchGuildCache = async (botItem, srv) => {
    const key = `${botItem.id}:${srv.id}`;
    setFetchingKey(key);
    try {
      const res = await fetchSingleGuildData(botItem.token, srv);
      await Cache.setItem(botGuildCacheKey(botItem.id, srv.id), JSON.stringify(res));
      setGuildStats((prev) => ({
        ...prev,
        [key]: {
          channels: res.list.length,
          members: res.members.length,
          syncedAt: res.time,
        },
      }));
      const memberHint =
        res.members.length === 0
          ? '\n\n0 members synced — enable Server Members Intent in the Discord Developer Portal if you want @member autocomplete.'
          : '';
      showAlert(
        'Server Synced',
        `Synced ${res.list.length} channels/threads, ${res.roles.length} roles, ${res.members.length} members, and ${res.emojis.length} emojis for ${srv.name}.${memberHint}`
      );
    } catch (e) {
      showAlert('Sync Failed', e.message);
    } finally {
      setFetchingKey('');
    }
  };

  const confirmFetchGuild = (botItem, srv) => {
    const key = `${botItem.id}:${srv.id}`;
    const alreadyCached = !!guildStats[key]?.syncedAt;
    showAlert(
      alreadyCached ? 'Resync Server Data?' : 'Sync Server Data?',
      alreadyCached
        ? `Resync channels, threads, roles, members, and emojis for "${srv.name}"?`
        : `Sync channels, threads, roles, members, and emojis for "${srv.name}"?`,
      [
        { text: 'Cancel', style: 'cancel' },
        { text: alreadyCached ? 'Resync' : 'Sync', onPress: () => runFetchGuildCache(botItem, srv) },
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
          },
        },
      ]
    );
  };

  const addWebhook = async () => {
    const cleanUrl = hookUrl.trim();
    const label = hookName.trim();
    if (!label || !cleanUrl) {
      showAlert('Missing fields', 'Enter both a webhook name and URL.');
      return;
    }
    if (!isWebhook(cleanUrl)) {
      showAlert('Invalid URL', 'Enter a valid Discord webhook URL.');
      return;
    }
    setAddingHook(true);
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
    setAddHookOpen(false);
    await persistHooksAndDefault(nextHooks, nextDefault);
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

  const toggleEditMode = () => {
    easeLayout();
    setEditMode((v) => !v);
  };

  return (
    <View style={{ flex: 1 }}>
      {/* Top Header with Edit / Done Toggle */}
      <View
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'space-between',
          paddingHorizontal: 18,
          paddingTop: 18,
          paddingBottom: 8,
        }}
      >
        <Pressable
          onPress={() => navigation?.goBack()}
          style={{
            height: BTN_HEIGHT,
            paddingRight: 10,
            flexDirection: 'row',
            alignItems: 'center',
            gap: 6,
          }}
        >
          <Feather name="chevron-left" size={20} color={c.accent} />
          <Text style={[s.medium, { color: c.accent }]}>Back</Text>
        </Pressable>

        <Text style={s.title}>Credentials</Text>

        <PressScale
          onPress={toggleEditMode}
          style={({ pressed }) => ({
            height: 36,
            paddingHorizontal: 14,
            borderRadius: 999,
            backgroundColor: editMode ? '#132927' : c.cardAlt,
            borderWidth: 1,
            borderColor: editMode ? 'rgba(46, 160, 141, 0.45)' : c.border,
            flexDirection: 'row',
            alignItems: 'center',
            gap: 5,
            opacity: pressed ? 0.85 : 1,
          })}
        >
          <Feather
            name={editMode ? 'check' : 'edit-2'}
            size={14}
            color={editMode ? c.accent : c.text}
          />
          <Text style={[s.smallMedium, { color: editMode ? c.accent : c.text }]}>
            {editMode ? 'Done' : 'Edit'}
          </Text>
        </PressScale>
      </View>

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
              <View style={s.card}>
                <Text style={[s.muted, { textAlign: 'center', marginBottom: 0 }]}>
                  No bots added yet. Tap + Add below to store a bot token securely.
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

                return (
                  <View key={b.id} style={[s.card, { padding: 14, marginBottom: 12 }]}>
                    {/* Bot Header with Default Pill + Edit-Mode Remove Button */}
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
                        <Text numberOfLines={1} style={[s.medium, { marginBottom: 2 }]}>
                          {b.name}
                        </Text>
                        <Text numberOfLines={1} style={[s.muted, { marginBottom: 0 }]}>
                          {[
                            b.discordName ? `@${b.discordName}` : null,
                            `${botServers.length} ${
                              botServers.length === 1 ? 'server' : 'servers'
                            }`,
                          ]
                            .filter(Boolean)
                            .join(' · ')}
                        </Text>
                      </View>

                      <Pressable
                        onPress={() => persistBotsAndDefault(d.bots || [], { kind: 'bot', id: b.id })}
                        style={{
                          height: 30,
                          paddingHorizontal: 12,
                          borderRadius: 999,
                          backgroundColor: isDef ? '#132927' : c.cardAlt,
                          borderWidth: isDef ? 1 : 0,
                          borderColor: 'rgba(46, 160, 141, 0.45)',
                          alignItems: 'center',
                          justifyContent: 'center',
                        }}
                      >
                        <Text
                          style={[
                            s.smallMedium,
                            { color: isDef ? c.accent : c.muted },
                          ]}
                        >
                          {isDef ? 'Default' : 'Set default'}
                        </Text>
                      </Pressable>

                      {editMode ? (
                        <Pressable
                          accessibilityLabel={`Remove ${b.name}`}
                          onPress={() => removeBot(b)}
                          hitSlop={8}
                          style={{
                            width: 30,
                            height: 30,
                            borderRadius: 15,
                            backgroundColor: c.dangerBg,
                            alignItems: 'center',
                            justifyContent: 'center',
                          }}
                        >
                          <Feather name="x" size={15} color={c.danger} />
                        </Pressable>
                      ) : null}
                    </View>

                    {/* Always-Open Servers Section + Add Server Below */}
                    <View
                      style={{
                        marginTop: 12,
                        borderTopWidth: 1,
                        borderColor: c.border,
                      }}
                    >
                      {botServers.length === 0 ? (
                        <Text style={[s.muted, { marginBottom: 10, paddingTop: 10 }]}>
                          No servers added yet. Tap Add Server below to add one.
                        </Text>
                      ) : (
                        botServers.map((srv, sIdx) => {
                          const statKey = `${b.id}:${srv.id}`;
                          const isFetching = fetchingKey === statKey;
                          const cachedCount = guildStats[statKey]?.channels;
                          const cachedMembers = guildStats[statKey]?.members;
                          const isSrvDef = effectiveDefServerId === srv.id;
                          return (
                            <View
                              key={srv.id}
                              style={{
                                paddingTop: 10,
                                paddingBottom: 10,
                                borderBottomWidth: sIdx === botServers.length - 1 ? 0 : 1,
                                borderColor: c.border,
                              }}
                            >
                              <View
                                style={{
                                  flexDirection: 'row',
                                  alignItems: 'center',
                                  justifyContent: 'space-between',
                                  gap: 6,
                                }}
                              >
                                <View style={{ flex: 1 }}>
                                  <Text numberOfLines={1} style={[s.medium, { marginBottom: 2 }]}>
                                    {srv.name}
                                  </Text>
                                  <Text numberOfLines={1} style={[s.muted, { marginBottom: 0 }]}>
                                    {typeof cachedCount === 'number'
                                      ? `${cachedCount} synced`
                                      : 'Not synced'}
                                  </Text>
                                </View>

                                <Pressable
                                  onPress={() => setDefaultServerForBot(b, srv.id)}
                                  style={{
                                    height: 30,
                                    paddingHorizontal: 11,
                                    borderRadius: 999,
                                    backgroundColor: isSrvDef ? '#132927' : c.cardAlt,
                                    borderWidth: isSrvDef ? 1 : 0,
                                    borderColor: 'rgba(46, 160, 141, 0.45)',
                                    alignItems: 'center',
                                    justifyContent: 'center',
                                  }}
                                >
                                  <Text
                                    style={[
                                      s.smallMedium,
                                      { color: isSrvDef ? c.accent : c.muted },
                                    ]}
                                  >
                                    {isSrvDef ? 'Default' : 'Set default'}
                                  </Text>
                                </Pressable>

                                <Pressable
                                  disabled={!!fetchingKey}
                                  onPress={() => confirmFetchGuild(b, srv)}
                                  style={{
                                    height: 30,
                                    paddingHorizontal: 11,
                                    borderRadius: 999,
                                    backgroundColor: c.cardAlt,
                                    flexDirection: 'row',
                                    alignItems: 'center',
                                    gap: 5,
                                  }}
                                >
                                  <Feather name="download" size={13} color={c.accent} />
                                  <Text style={s.smallMedium}>
                                    {isFetching ? 'Syncing…' : 'Sync'}
                                  </Text>
                                </Pressable>

                                {editMode ? (
                                  <Pressable
                                    accessibilityLabel={`Remove ${srv.name}`}
                                    onPress={() => confirmRemoveGuild(b, srv)}
                                    hitSlop={8}
                                    style={{
                                      width: 28,
                                      height: 28,
                                      borderRadius: 14,
                                      backgroundColor: c.dangerBg,
                                      alignItems: 'center',
                                      justifyContent: 'center',
                                    }}
                                  >
                                    <Feather name="x" size={14} color={c.danger} />
                                  </Pressable>
                                ) : null}
                              </View>

                              {typeof cachedCount === 'number' && cachedMembers === 0 ? (
                                <Text style={[s.muted, { marginTop: 6, marginBottom: 0 }]}>
                                  0 members synced · Enable Server Members Intent in Discord Developer Portal for @member autocomplete
                                </Text>
                              ) : null}
                            </View>
                          );
                        })
                      )}

                      <View style={{ marginTop: botServers.length > 0 ? 4 : 0 }}>
                        <Button
                          compact
                          quiet
                          icon="plus"
                          title={isLoadingGuilds ? 'Loading servers…' : 'Add Server'}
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
              <View style={s.card}>
                <View
                  style={{
                    flexDirection: 'row',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    marginBottom: 10,
                  }}
                >
                  <Text style={s.medium}>Add Bot</Text>
                  <Pressable
                    onPress={() => {
                      easeLayout();
                      setAddBotOpen(false);
                    }}
                    style={{ padding: 4 }}
                  >
                    <Feather name="x" size={16} color={c.muted} />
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
                  title={addingBot ? 'Verifying…' : 'Save Bot'}
                  disabled={addingBot}
                  onPress={addBot}
                />
              </View>
            ) : (
              <Button
                compact
                quiet
                icon="plus"
                title="Add"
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
              <View style={s.card}>
                <Text style={[s.muted, { textAlign: 'center', marginBottom: 0 }]}>
                  No webhooks added yet. Tap + Add below to save a webhook URL.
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
                      s.card,
                      {
                        padding: 14,
                        marginBottom: 12,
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
                      <Text numberOfLines={1} style={[s.medium, { marginBottom: 2 }]}>
                        {h.name}
                      </Text>
                      <Text numberOfLines={1} style={[s.muted, { marginBottom: 0 }]}>
                        {destHint}
                      </Text>
                    </View>
                    <Pressable
                      onPress={() =>
                        persistHooksAndDefault(d.webhooks || [], { kind: 'webhook', id: h.id })
                      }
                      style={{
                        height: 30,
                        paddingHorizontal: 12,
                        borderRadius: 999,
                        backgroundColor: isDef ? '#132927' : c.cardAlt,
                        borderWidth: isDef ? 1 : 0,
                        borderColor: 'rgba(46, 160, 141, 0.45)',
                        alignItems: 'center',
                        justifyContent: 'center',
                      }}
                    >
                      <Text
                        style={[
                          s.smallMedium,
                          { color: isDef ? c.accent : c.muted },
                        ]}
                      >
                        {isDef ? 'Default' : 'Set default'}
                      </Text>
                    </Pressable>
                    {editMode ? (
                      <Pressable
                        accessibilityLabel={`Remove ${h.name}`}
                        onPress={() => removeWebhook(h)}
                        hitSlop={8}
                        style={{
                          width: 30,
                          height: 30,
                          borderRadius: 15,
                          backgroundColor: c.dangerBg,
                          alignItems: 'center',
                          justifyContent: 'center',
                        }}
                      >
                        <Feather name="x" size={15} color={c.danger} />
                      </Pressable>
                    ) : null}
                  </View>
                );
              })
            )}

            {addHookOpen ? (
              <View style={s.card}>
                <View
                  style={{
                    flexDirection: 'row',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    marginBottom: 10,
                  }}
                >
                  <Text style={s.medium}>Add Webhook</Text>
                  <Pressable
                    onPress={() => {
                      easeLayout();
                      setAddHookOpen(false);
                    }}
                    style={{ padding: 4 }}
                  >
                    <Feather name="x" size={16} color={c.muted} />
                  </Pressable>
                </View>
                <Field
                  label="Webhook name"
                  value={hookName}
                  onChangeText={setHookName}
                  placeholder="e.g. Announcements"
                />
                <Field
                  label="Webhook URL"
                  value={hookUrl}
                  onChangeText={setHookUrl}
                  placeholder="https://discord.com/api/webhooks/..."
                />
                <Button
                  icon="check"
                  title={addingHook ? 'Adding…' : 'Save Webhook'}
                  disabled={addingHook}
                  onPress={addWebhook}
                />
              </View>
            ) : (
              <Button
                compact
                quiet
                icon="plus"
                title="Add"
                onPress={() => {
                  easeLayout();
                  setAddHookOpen(true);
                }}
              />
            )}
          </View>
        )}
      </FocusScrollView>

      {/* Server Picker Modal for Adding a Server Under a Bot */}
      <SearchablePickerModal
        visible={!!guildPickerBot}
        title={guildPickerBot ? `Add Server (${guildPickerBot.name})` : 'Add Server'}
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
    </View>
  );
}
