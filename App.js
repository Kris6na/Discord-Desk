import { useEffect, useState, useCallback, useRef, useMemo } from 'react';
import {
  ScrollView,
  View,
  Text,
  KeyboardAvoidingView,
  Platform,
} from 'react-native';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import { NavigationContainer, DefaultTheme, DarkTheme } from '@react-navigation/native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import * as Store from 'expo-secure-store';
import Cache from '@react-native-async-storage/async-storage';
import { useFonts, Inter_400Regular, Inter_500Medium } from '@expo-google-fonts/inter';
import { JetBrainsMono_400Regular } from '@expo-google-fonts/jetbrains-mono';
import { Feather } from '@expo/vector-icons';
import { ComposeProvider, Compose } from './compose';
import { Credentials } from './credentials';
import { Settings } from './settings';
import { useUpdater } from './updates';
import { SavedMessagesWindow, EditHistoryWindow, getBots, getWebhooks } from './windows';
import { fromMessage } from './load';
import {
  discord,
  webhook,
  isCacheStale,
  DEFAULT_CFG,
  DEFAULT_SPLIT,
  DEFAULT_SUGGESTION_TYPES,
  DEFAULT_TOOLBAR_BUTTONS,
  DEFAULT_DELIVERY_OPTIONS,
} from './api';
import {
  ThemeProvider,
  useTheme,
  RADIUS,
  BTN_SMALL,
  PressScale,
  showAlert,
  showToast,
  AppDialogHost,
} from './ui';

const SENT_HISTORY_KEY = 'discord_desk_sent_history_v1';
const SAVED_MESSAGES_KEY = 'discord_desk_saved_messages_v1';
const LEGACY_SECRETS_KEY = 'discord_desk_secrets';
const STALE_SYNC_AGE_MS = 3 * 24 * 60 * 60 * 1000;
const botGuildCacheKey = (botId, guildId) => `guild_cache_${botId}_${guildId}`;
const sanitizeSecretKey = (prefix, id) =>
  `${prefix}${String(id || '').replace(/[^a-zA-Z0-9._-]/g, '_')}`;
const botSecretKey = (id) => sanitizeSecretKey('dd_bot_', id);
const hookSecretKey = (id) => sanitizeSecretKey('dd_hook_', id);

const Stack = createNativeStackNavigator();

function mergeCfg(secretsObj, prefsObj) {
  const sec = secretsObj || {};
  const prefs = prefsObj || {};
  const botTokens = sec.botTokens && typeof sec.botTokens === 'object' ? sec.botTokens : {};
  const webhookUrls =
    sec.webhookUrls && typeof sec.webhookUrls === 'object' ? sec.webhookUrls : {};

  let bots = Array.isArray(prefs.bots)
    ? prefs.bots
        .map((b) => ({
          ...b,
          servers: Array.isArray(b.servers) ? b.servers : [],
          defaultServerId: typeof b.defaultServerId === 'string' ? b.defaultServerId : '',
          token: (botTokens[b.id] || b.token || '').trim(),
        }))
        .filter((b) => b.token)
    : [];

  if (!bots.length && (sec.token || '').trim()) {
    bots = [
      {
        id: 'legacy-bot-1',
        name: 'Default Bot',
        discordName: '',
        avatarUrl: '',
        servers: [],
        defaultServerId: '',
        token: sec.token.trim(),
      },
    ];
  }

  let webhooks = Array.isArray(prefs.webhooks)
    ? prefs.webhooks
        .map((h) => ({
          ...h,
          url: (webhookUrls[h.id] || h.url || '').trim(),
        }))
        .filter((h) => h.url)
    : [];

  const legacyWebhook = (sec.webhook || prefs.webhook || '').trim();
  if (!webhooks.length && legacyWebhook) {
    webhooks = [
      {
        id: 'legacy-1',
        name: 'Default Webhook',
        url: legacyWebhook,
        channelId: '',
      },
    ];
  }

  const primaryToken =
    (prefs.defaultSender?.kind === 'bot'
      ? bots.find((b) => b.id === prefs.defaultSender.id)?.token
      : '') ||
    bots[0]?.token ||
    (sec.token || '').trim() ||
    '';

  const primaryWebhook =
    (prefs.defaultSender?.kind === 'webhook'
      ? webhooks.find((h) => h.id === prefs.defaultSender.id)?.url
      : '') ||
    webhooks[0]?.url ||
    legacyWebhook ||
    '';

  const merged = {
    ...DEFAULT_CFG,
    ...prefs,
    themeMode:
      prefs.themeMode === 'light' || prefs.themeMode === 'dark' ? prefs.themeMode : 'system',
    bots,
    token: primaryToken,
    webhooks,
    webhook: primaryWebhook,
  };
  merged.split = { ...DEFAULT_SPLIT, ...(prefs.split || {}) };
  merged.suggestionTypes = { ...DEFAULT_SUGGESTION_TYPES, ...(prefs.suggestionTypes || {}) };
  merged.toolbarButtons = { ...DEFAULT_TOOLBAR_BUTTONS, ...(prefs.toolbarButtons || {}) };
  merged.deliveryOptions = { ...DEFAULT_DELIVERY_OPTIONS, ...(prefs.deliveryOptions || {}) };
  return merged;
}

function resolveTokenForItem(cfg, item) {
  const bots = getBots(cfg);
  if (item?.botId) {
    const hit = bots.find((b) => b.id === item.botId);
    return hit?.token || '';
  }
  return bots[0]?.token || (cfg?.token || '').trim();
}

function resolveWebhookUrlForItem(cfg, item) {
  const hooks = getWebhooks(cfg);
  if (item?.hookId) {
    const hit = hooks.find((h) => h.id === item.hookId);
    if (hit?.url) return hit.url;
  }
  return (item?.hookUrl || '').trim();
}

function AppShell({
  fontsLoaded,
  cfg,
  saveCfg,
  savedItems,
  sentHistory,
  loadingHistoryId,
  loadingSavedLink,
  updater,
  refreshLists,
  handleLoadSaved,
  handleDeleteSaved,
  handleRenameSaved,
  handleDuplicateSaved,
  handleImportSaved,
  handleSaveByLink,
  handleClearAllSaved,
  handlePickSentHistory,
  handleAttachThreadFromHistory,
  handleSaveSentAsDraft,
  handleAddSentByLink,
  handleDeleteSent,
  handleClearHistoryItem,
  handleClearAllHistory,
}) {
  const { colors, styles, isDark } = useTheme();

  const navTheme = useMemo(() => {
    const base = isDark ? DarkTheme : DefaultTheme;
    return {
      ...base,
      dark: isDark,
      colors: {
        ...base.colors,
        primary: colors.accent,
        background: colors.bg,
        card: colors.bg,
        text: colors.text,
        border: colors.border,
        notification: colors.accent,
      },
    };
  }, [isDark, colors]);

  if (!fontsLoaded || !cfg) {
    return (
      <SafeAreaView style={[styles.screen, { justifyContent: 'center', alignItems: 'center' }]}>
        <StatusBar style={isDark ? 'light' : 'dark'} />
        <Text style={styles.muted}>Loading Discord Desk...</Text>
      </SafeAreaView>
    );
  }

  const navItems = [
    {
      id: 'EditHistory',
      title: 'Sent Messages',
      subtitle: 'Manage recently sent messages',
      icon: 'refresh-cw',
    },
    {
      id: 'Saved',
      title: 'Saved Messages',
      subtitle: 'Drafts and templates',
      icon: 'bookmark',
    },
    {
      id: 'Credentials',
      title: 'Credentials',
      subtitle: 'Bots, synced servers & webhooks',
      icon: 'key',
    },
    {
      id: 'Settings',
      title: 'Settings',
      subtitle: 'Appearance, autocomplete & preferences',
      icon: 'sliders',
    },
  ];

  return (
    <SafeAreaView style={styles.screen}>
      <StatusBar style={isDark ? 'light' : 'dark'} />
      <KeyboardAvoidingView
        style={{ flex: 1 }}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <ComposeProvider cfg={cfg} onSaveCfg={saveCfg} savedItems={savedItems} onRefreshLists={refreshLists}>
          <NavigationContainer
            theme={navTheme}
            onStateChange={(state) => {
              const current = state?.routes?.[state.index]?.name;
              if (current === 'Home' || current === 'Saved' || current === 'EditHistory') {
                refreshLists();
              }
            }}
          >
            <Stack.Navigator
              initialRouteName="Home"
              screenOptions={{
                headerShown: false,
                animation: 'slide_from_right',
                contentStyle: { backgroundColor: colors.bg },
              }}
            >
              <Stack.Screen name="Home">
                {({ navigation }) => (
                  <ScrollView
                    contentContainerStyle={{
                      padding: 18,
                      paddingBottom: 28,
                      flexGrow: 1,
                      justifyContent: 'space-between',
                    }}
                    keyboardShouldPersistTaps="handled"
                  >
                    <View>
                      <Text style={[styles.title, { marginBottom: 4 }]}>
                        Discord Desk
                      </Text>
                      <Text style={[styles.muted, { marginBottom: 18 }]}>
                        Bot & webhook studio for Discord
                      </Text>

                      {/* Hero Card: New Message */}
                      <PressScale
                        onPress={() =>
                          navigation.navigate('Compose', {
                            loadKey: Date.now(),
                            initialLoad: null,
                          })
                        }
                        style={({ pressed }) => ({
                          backgroundColor: colors.accentSoft,
                          borderRadius: RADIUS.card,
                          borderWidth: 1,
                          borderColor: colors.accentBorder,
                          padding: 16,
                          marginBottom: 14,
                          opacity: pressed ? 0.9 : 1,
                        })}
                      >
                        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 14 }}>
                          <View
                            style={{
                              width: 48,
                              height: 48,
                              borderRadius: RADIUS.field,
                              backgroundColor: colors.card,
                              borderWidth: 1,
                              borderColor: colors.accentBorder,
                              alignItems: 'center',
                              justifyContent: 'center',
                            }}
                          >
                            <Feather name="edit-3" size={20} color={colors.accent} />
                          </View>
                          <View style={{ flex: 1 }}>
                            <Text style={[styles.medium, { marginBottom: 2 }]}>
                              New Message
                            </Text>
                            <Text style={[styles.muted, { marginBottom: 0 }]}>
                              Plain text, embeds & Components V2
                            </Text>
                          </View>
                          <Feather name="chevron-right" size={18} color={colors.muted} />
                        </View>
                      </PressScale>

                      {/* Grouped Navigation Card */}
                      <View
                        style={{
                          backgroundColor: colors.card,
                          borderRadius: RADIUS.card,
                          borderWidth: 1,
                          borderColor: colors.border,
                          overflow: 'hidden',
                          marginBottom: 18,
                        }}
                      >
                        {navItems.map((item, idx) => (
                          <View key={item.id}>
                            {idx > 0 ? (
                              <View style={[styles.divider, { marginLeft: 56 }]} />
                            ) : null}
                            <PressScale
                              scaleTo={0.985}
                              onPress={() => navigation.navigate(item.id)}
                              style={({ pressed }) => ({
                                paddingHorizontal: 16,
                                paddingVertical: 15,
                                flexDirection: 'row',
                                alignItems: 'center',
                                gap: 14,
                                backgroundColor: pressed ? colors.cardAlt : 'transparent',
                              })}
                            >
                              <View
                                style={{
                                  width: 26,
                                  alignItems: 'center',
                                  justifyContent: 'center',
                                }}
                              >
                                <Feather name={item.icon} size={20} color={colors.muted} />
                              </View>
                              <View style={{ flex: 1 }}>
                                <Text style={[styles.medium, { marginBottom: 2 }]}>
                                  {item.title}
                                </Text>
                                <Text style={[styles.muted, { marginBottom: 0 }]}>
                                  {item.subtitle}
                                </Text>
                              </View>
                              <Feather name="chevron-right" size={18} color={colors.muted} />
                            </PressScale>
                          </View>
                        ))}
                      </View>
                    </View>

                    {/* Bottom Centered Updates Pill */}
                    <View style={{ alignItems: 'center', paddingTop: 8 }}>
                      <PressScale
                        disabled={updater.busy}
                        onPress={updater.press}
                        style={({ pressed }) => ({
                          flexDirection: 'row',
                          alignItems: 'center',
                          gap: 8,
                          height: BTN_SMALL,
                          paddingHorizontal: 16,
                          borderRadius: RADIUS.pill,
                          backgroundColor: colors.card,
                          borderWidth: 1,
                          borderColor: updater.dot ? colors.accentBorder : colors.border,
                          opacity: pressed && !updater.busy ? 0.85 : 1,
                        })}
                      >
                        <Feather
                          name="download"
                          size={14}
                          color={updater.dot ? colors.accent : colors.muted}
                        />
                        <Text
                          style={[
                            styles.small,
                            { color: updater.dot ? colors.text : colors.muted },
                          ]}
                        >
                          Updates: {updater.subtitle}
                        </Text>
                        {updater.dot ? (
                          <View
                            style={{
                              width: 8,
                              height: 8,
                              borderRadius: 4,
                              backgroundColor: colors.accent,
                            }}
                          />
                        ) : null}
                      </PressScale>
                    </View>
                  </ScrollView>
                )}
              </Stack.Screen>

              <Stack.Screen name="Compose" component={Compose} />

              <Stack.Screen name="Saved">
                {({ navigation }) => (
                  <SavedMessagesWindow
                    items={savedItems}
                    loadingLink={loadingSavedLink}
                    onUse={(item) => handleLoadSaved(item, navigation)}
                    onDelete={handleDeleteSaved}
                    onRename={handleRenameSaved}
                    onDuplicate={handleDuplicateSaved}
                    onImport={handleImportSaved}
                    onSaveByLink={handleSaveByLink}
                    onClearAll={handleClearAllSaved}
                    onBack={() => navigation.goBack()}
                  />
                )}
              </Stack.Screen>

              <Stack.Screen name="EditHistory">
                {({ navigation }) => (
                  <EditHistoryWindow
                    history={sentHistory}
                    loadingId={loadingHistoryId}
                    onPick={(item) => handlePickSentHistory(item, navigation)}
                    onAttachThread={(item) => handleAttachThreadFromHistory(item, navigation)}
                    onSaveAsDraft={handleSaveSentAsDraft}
                    onAddByLink={handleAddSentByLink}
                    onDelete={handleDeleteSent}
                    onClear={handleClearHistoryItem}
                    onClearAll={handleClearAllHistory}
                    onBack={() => navigation.goBack()}
                  />
                )}
              </Stack.Screen>

              <Stack.Screen name="Credentials">
                {({ navigation }) => (
                  <Credentials cfg={cfg} save={saveCfg} navigation={navigation} />
                )}
              </Stack.Screen>

              <Stack.Screen name="Settings">
                {({ navigation }) => (
                  <Settings cfg={cfg} save={saveCfg} navigation={navigation} />
                )}
              </Stack.Screen>
            </Stack.Navigator>
          </NavigationContainer>
        </ComposeProvider>
      </KeyboardAvoidingView>
      <AppDialogHost />
    </SafeAreaView>
  );
}

export default function App() {
  const [fontsLoaded] = useFonts({
    Inter_400Regular,
    Inter_500Medium,
    JetBrainsMono_400Regular,
  });

  const [cfg, setCfg] = useState(null);
  const cfgRef = useRef(null);
  cfgRef.current = cfg;

  const [savedItems, setSavedItems] = useState([]);
  const savedItemsRef = useRef(savedItems);
  savedItemsRef.current = savedItems;
  const [sentHistory, setSentHistory] = useState([]);
  const sentHistoryRef = useRef(sentHistory);
  sentHistoryRef.current = sentHistory;
  const [loadingHistoryId, setLoadingHistoryId] = useState('');
  const [loadingSavedLink, setLoadingSavedLink] = useState(false);
  const launchSyncCheckedRef = useRef(false);

  const updater = useUpdater();

  const saveCfg = useCallback(async (nextCfg, { silent = false } = {}) => {
    const {
      token,
      bots = [],
      webhook: legacyHook,
      webhooks = [],
      ...restPrefs
    } = nextCfg;

    const cleanBots = (Array.isArray(bots) ? bots : []).filter((b) => b && (b.token || '').trim());
    const botTokens = {};
    const sanitizedBots = cleanBots.map(({ token: bTok, ...meta }) => {
      botTokens[meta.id] = bTok.trim();
      return {
        ...meta,
        servers: Array.isArray(meta.servers) ? meta.servers : [],
        defaultServerId: typeof meta.defaultServerId === 'string' ? meta.defaultServerId : '',
      };
    });

    const cleanHooks = (Array.isArray(webhooks) ? webhooks : []).filter(
      (h) => h && (h.url || '').trim()
    );
    const webhookUrls = {};
    const sanitizedHooks = cleanHooks.map(({ url: hUrl, ...meta }) => {
      webhookUrls[meta.id] = hUrl.trim();
      return meta;
    });

    const primaryToken =
      (restPrefs.defaultSender?.kind === 'bot'
        ? botTokens[restPrefs.defaultSender.id]
        : '') ||
      cleanBots[0]?.token?.trim() ||
      (token || '').trim() ||
      '';

    const primaryWebhook =
      (restPrefs.defaultSender?.kind === 'webhook'
        ? webhookUrls[restPrefs.defaultSender.id]
        : '') ||
      cleanHooks[0]?.url?.trim() ||
      (legacyHook || '').trim() ||
      '';

    const prefsToStore = {
      ...restPrefs,
      bots: sanitizedBots,
      webhooks: sanitizedHooks,
      webhook: '',
    };

    const prevBots = Array.isArray(cfgRef.current?.bots) ? cfgRef.current.bots : [];
    const prevHooks = Array.isArray(cfgRef.current?.webhooks) ? cfgRef.current.webhooks : [];
    const nextBotIds = new Set(cleanBots.map((b) => b.id));
    const nextHookIds = new Set(cleanHooks.map((h) => h.id));

    const secretOps = [
      ...cleanBots.map((b) => Store.setItemAsync(botSecretKey(b.id), b.token.trim())),
      ...cleanHooks.map((h) => Store.setItemAsync(hookSecretKey(h.id), h.url.trim())),
      ...prevBots
        .filter((b) => b?.id && !nextBotIds.has(b.id))
        .map((b) => Store.deleteItemAsync(botSecretKey(b.id)).catch(() => {})),
      ...prevHooks
        .filter((h) => h?.id && !nextHookIds.has(h.id))
        .map((h) => Store.deleteItemAsync(hookSecretKey(h.id)).catch(() => {})),
      Store.deleteItemAsync(LEGACY_SECRETS_KEY).catch(() => {}),
    ];

    await Promise.all([
      ...secretOps,
      Cache.setItem('discord_desk_prefs', JSON.stringify(prefsToStore)),
    ]);

    setCfg({
      ...nextCfg,
      bots: cleanBots,
      token: primaryToken,
      webhooks: cleanHooks,
      webhook: primaryWebhook,
    });
    if (!silent) {
      showAlert('Saved', 'Settings saved.');
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    let errTimerId = null;
    (async () => {
      let hadCredError = false;
      let hadPrefError = false;
      try {
        const [secRaw, prefRaw] = await Promise.all([
          Store.getItemAsync(LEGACY_SECRETS_KEY).catch(() => {
            hadCredError = true;
            return null;
          }),
          Cache.getItem('discord_desk_prefs').catch(() => {
            hadPrefError = true;
            return null;
          }),
        ]);
        const legacySec = secRaw ? JSON.parse(secRaw) : {};
        const pref = prefRaw ? JSON.parse(prefRaw) : {};

        const botTokens =
          legacySec.botTokens && typeof legacySec.botTokens === 'object'
            ? { ...legacySec.botTokens }
            : {};
        const webhookUrls =
          legacySec.webhookUrls && typeof legacySec.webhookUrls === 'object'
            ? { ...legacySec.webhookUrls }
            : {};

        const prefBots = Array.isArray(pref.bots) ? pref.bots : [];
        const prefHooks = Array.isArray(pref.webhooks) ? pref.webhooks : [];

        await Promise.all([
          ...prefBots.map(async (b) => {
            if (!b?.id) return;
            const tok = await Store.getItemAsync(botSecretKey(b.id)).catch(() => {
              hadCredError = true;
              return null;
            });
            if (tok) botTokens[b.id] = tok;
          }),
          ...prefHooks.map(async (h) => {
            if (!h?.id) return;
            const url = await Store.getItemAsync(hookSecretKey(h.id)).catch(() => {
              hadCredError = true;
              return null;
            });
            if (url) webhookUrls[h.id] = url;
          }),
        ]);

        const merged = mergeCfg({ ...legacySec, botTokens, webhookUrls }, pref);
        const hadPlaintextHooks =
          Boolean((pref.webhook || '').trim()) ||
          prefHooks.some((h) => Boolean((h?.url || '').trim()));
        if (hadPlaintextHooks || Boolean(secRaw)) {
          await saveCfg(merged, { silent: true });
        } else {
          setCfg(merged);
        }
      } catch {
        hadCredError = true;
        setCfg(mergeCfg({}, {}));
      }

      if (!cancelled && (hadCredError || hadPrefError)) {
        errTimerId = setTimeout(() => {
          if (cancelled) return;
          const title = hadCredError ? 'Credentials Error' : 'Settings Error';
          const msg =
            hadCredError && hadPrefError
              ? 'Could not load saved credentials or settings. Defaults were restored.'
              : hadCredError
              ? 'Some saved bot tokens or webhooks could not be loaded.'
              : 'Could not load saved settings. Defaults were restored.';
          showToast(title, msg, 'error');
        }, 500);
      }
    })();
    return () => {
      cancelled = true;
      if (errTimerId) clearTimeout(errTimerId);
    };
  }, [saveCfg]);

  // Local 3-day / never-synced server reminder on app launch (at most one toast)
  useEffect(() => {
    if (!fontsLoaded || !cfg || launchSyncCheckedRef.current) return;
    launchSyncCheckedRef.current = true;
    let cancelled = false;
    let timerId = null;

    (async () => {
      const bots = getBots(cfg);
      let staleCount = 0;
      for (const b of bots) {
        const servers = Array.isArray(b.servers) ? b.servers : [];
        for (const srv of servers) {
          try {
            const raw = await Cache.getItem(botGuildCacheKey(b.id, srv.id));
            const parsed = raw ? JSON.parse(raw) : null;
            if (!parsed || isCacheStale(parsed.time, STALE_SYNC_AGE_MS)) {
              staleCount += 1;
            }
          } catch {
            staleCount += 1;
          }
        }
      }
      if (cancelled || staleCount === 0) return;
      timerId = setTimeout(() => {
        if (cancelled) return;
        const msg =
          staleCount === 1
            ? 'Server data unsynced or >3d old. Tap Sync in Credentials.'
            : 'Some servers unsynced or >3d old. Sync in Credentials.';
        showToast('Sync Reminder', msg, 'info');
      }, 450);
    })();

    return () => {
      cancelled = true;
      if (timerId) clearTimeout(timerId);
    };
  }, [fontsLoaded, cfg]);

  const refreshLists = useCallback(async ({ showError = false } = {}) => {
    let hadCacheError = false;
    try {
      const [sRaw, hRaw] = await Promise.all([
        Cache.getItem(SAVED_MESSAGES_KEY).catch(() => {
          hadCacheError = true;
          return null;
        }),
        Cache.getItem(SENT_HISTORY_KEY).catch(() => {
          hadCacheError = true;
          return null;
        }),
      ]);
      setSavedItems(sRaw ? JSON.parse(sRaw) : []);
      const parsedHistory = hRaw ? JSON.parse(hRaw) : [];
      if (Array.isArray(parsedHistory) && parsedHistory.some((x) => x && 'hookUrl' in x)) {
        const scrubbed = parsedHistory.map(({ hookUrl: _u, ...rest }) => rest);
        setSentHistory(scrubbed);
        await Cache.setItem(SENT_HISTORY_KEY, JSON.stringify(scrubbed)).catch(() => {});
      } else {
        setSentHistory(Array.isArray(parsedHistory) ? parsedHistory : []);
      }
    } catch {
      hadCacheError = true;
    }
    if (hadCacheError && showError) {
      setTimeout(() => {
        showToast(
          'Cache Error',
          'Could not load saved messages or sent history.',
          'error'
        );
      }, 650);
    }
  }, []);

  useEffect(() => {
    refreshLists({ showError: true });
  }, [refreshLists]);

  const handleLoadSaved = (item, navigation) => {
    navigation.replace('Compose', {
      loadKey: Date.now(),
      initialLoad: { kind: 'saved', item },
    });
  };

  const handleDeleteSaved = async (id) => {
    const next = savedItemsRef.current.filter((x) => x.id !== id);
    savedItemsRef.current = next;
    setSavedItems(next);
    await Cache.setItem(SAVED_MESSAGES_KEY, JSON.stringify(next)).catch(() => {});
  };

  const handleRenameSaved = async (id, nextTitle) => {
    const clean = String(nextTitle || '').trim();
    if (!clean) return;
    const next = savedItemsRef.current.map((x) =>
      x.id === id ? { ...x, title: clean, updatedAt: Date.now() } : x
    );
    savedItemsRef.current = next;
    setSavedItems(next);
    await Cache.setItem(SAVED_MESSAGES_KEY, JSON.stringify(next)).catch(() => {});
    showToast('Renamed', `Renamed to "${clean}".`, 'success');
  };

  const handleDuplicateSaved = async (item) => {
    if (!item) return;
    const copyTitle = `${item.title || 'Untitled Message'} (Copy)`;
    const dup = {
      ...item,
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      title: copyTitle,
      updatedAt: Date.now(),
    };
    const next = [dup, ...savedItemsRef.current].slice(0, 50);
    savedItemsRef.current = next;
    setSavedItems(next);
    await Cache.setItem(SAVED_MESSAGES_KEY, JSON.stringify(next)).catch(() => {});
    showToast('Duplicated', `Created "${copyTitle}".`, 'success');
  };

  const handleImportSaved = async (imported) => {
    const existing = savedItemsRef.current || [];
    const existingIds = new Set(existing.map((x) => x.id));
    const normalized = imported.map((item, idx) => {
      const baseId = item.id ? String(item.id) : `${Date.now()}-${idx}`;
      const id = existingIds.has(baseId) ? `${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 5)}` : baseId;
      existingIds.add(id);
      return {
        ...item,
        id,
        title: String(item.title || 'Imported Message').trim() || 'Imported Message',
        type: item.type || 'Plain',
        f: item.f && typeof item.f === 'object' ? item.f : {},
        updatedAt: item.updatedAt || Date.now(),
      };
    });
    const next = [...normalized, ...existing].slice(0, 50);
    savedItemsRef.current = next;
    setSavedItems(next);
    await Cache.setItem(SAVED_MESSAGES_KEY, JSON.stringify(next)).catch(() => {});
    showToast(
      'Backup Imported',
      `Imported ${normalized.length} saved ${normalized.length === 1 ? 'message' : 'messages'}.`,
      'success'
    );
  };

  const loadSentItem = async (item, navigation, { reuse = false } = {}) => {
    const activeCfg = cfgRef.current;
    const hookUrl = item.hook ? resolveWebhookUrlForItem(activeCfg, item) : '';
    if (item.hook && !hookUrl) {
      showAlert(
        'Webhook missing',
        'This webhook is no longer saved in Credentials, so this message cannot be loaded.'
      );
      return;
    }
    const botToken = resolveTokenForItem(activeCfg, item);
    if (!item.hook && !botToken) {
      showAlert(
        item.botId ? 'Bot missing' : 'Bot Token Required',
        item.botId
          ? 'The bot that sent this message is no longer saved in Credentials, so this message cannot be loaded.'
          : 'Add a bot token in Credentials first.'
      );
      return;
    }
    setLoadingHistoryId(reuse ? `reuse:${item.id}` : item.id);
    try {
      const msg = item.hook
        ? await webhook(hookUrl, {
            id: item.id,
            method: 'GET',
            threadId: item.threadId || undefined,
          })
        : await discord(botToken, `/channels/${item.channel}/messages/${item.id}`);
      const parsed = fromMessage(msg);
      navigation.replace('Compose', {
        loadKey: Date.now(),
        initialLoad: {
          kind: reuse ? 'reuseSent' : 'editSent',
          parsed,
          meta: {
            id: item.id,
            channel: item.channel,
            attachments: (msg?.attachments || []).map((a) => ({
              id: a.id,
              filename: a.filename,
            })),
            channelName: item.channelName || '',
            guildId: item.guildId || '',
            senderKind: item.hook ? 'webhook' : 'bot',
            botId: item.botId || '',
            senderName: item.senderName || '',
            hook: !!item.hook,
            hookId: item.hookId || '',
            hookUrl,
            threadId: item.threadId || '',
            username: item.username || msg?.author?.username || '',
            avatar: item.avatar || '',
            mentions: typeof item.mentions === 'boolean' ? item.mentions : false,
            silent: !!(msg?.flags & 4096),
            noPreview: !!(msg?.flags & 4),
          },
        },
      });
    } catch (e) {
      showAlert('Could not load message', e.message);
    } finally {
      setLoadingHistoryId('');
    }
  };

  const handlePickSentHistory = (item, navigation) =>
    loadSentItem(item, navigation, { reuse: false });

  const resolveBotForLink = async ({ guildId = '', channelId = '', botId = '' }) => {
    const activeCfg = cfgRef.current;
    const bots = getBots(activeCfg);
    let matchedBot =
      (botId && bots.find((b) => b.id === botId)) ||
      (guildId &&
        bots.find((b) => Array.isArray(b.servers) && b.servers.some((s) => s.id === guildId))) ||
      null;
    let resolvedGuildId = guildId || '';
    let resolvedChannelName = '';

    const searchBots = matchedBot ? [matchedBot, ...bots.filter((b) => b.id !== matchedBot.id)] : bots;
    if (channelId) {
      for (const b of searchBots) {
        for (const srv of b.servers || []) {
          try {
            const raw = await Cache.getItem(botGuildCacheKey(b.id, srv.id));
            const parsed = raw ? JSON.parse(raw) : null;
            const hit = Array.isArray(parsed?.list)
              ? parsed.list.find((c) => c.id === channelId)
              : null;
            if (hit) {
              if (!matchedBot) matchedBot = b;
              if (!resolvedGuildId) resolvedGuildId = srv.id;
              resolvedChannelName = hit.label || hit.name || '';
              break;
            }
          } catch {}
        }
        if (resolvedChannelName) break;
      }
    }

    if (!matchedBot) {
      matchedBot =
        (activeCfg?.defaultSender?.kind === 'bot' &&
          bots.find((b) => b.id === activeCfg.defaultSender.id)) ||
        bots[0] ||
        null;
    }

    const botToken = matchedBot?.token || (activeCfg?.token || '').trim();
    return { matchedBot, botToken, resolvedGuildId, resolvedChannelName };
  };

  const buildSavedSnippet = (parsed, rawMsg) => {
    const fObj = parsed?.f || {};
    const text =
      parsed?.type === 'Embed'
        ? fObj.above || fObj.embeds?.[0]?.title || fObj.embeds?.[0]?.body || ''
        : parsed?.type === 'Components'
        ? fObj.blocks?.[0]?.text || 'Components V2 layout'
        : fObj.body || rawMsg?.content || '';
    return String(text || '').trim().slice(0, 90);
  };

  const handleAttachThreadFromHistory = (item, navigation) => {
    if (!item) return;
    navigation.replace('Compose', {
      loadKey: Date.now(),
      initialLoad: {
        kind: 'attachThread',
        meta: {
          id: item.id,
          channel: item.channel,
          guildId: item.guildId || '',
          channelName: item.channelName || '',
          botId: item.botId || '',
          senderName: item.senderName || '',
          snippet: item.snippet || '',
        },
      },
    });
  };

  const handleSaveSentAsDraft = async (item) => {
    if (!item) return;
    const activeCfg = cfgRef.current;
    const hookUrl = item.hook ? resolveWebhookUrlForItem(activeCfg, item) : '';
    if (item.hook && !hookUrl) {
      showAlert(
        'Webhook missing',
        'This webhook is no longer saved in Credentials, so this message cannot be fetched.'
      );
      return;
    }
    const botToken = resolveTokenForItem(activeCfg, item);
    if (!item.hook && !botToken) {
      showAlert(
        item.botId ? 'Bot missing' : 'Bot Token Required',
        item.botId
          ? 'The bot that sent this message is no longer saved in Credentials.'
          : 'Add a bot token in Credentials first.'
      );
      return;
    }
    setLoadingHistoryId(`save:${item.id}`);
    try {
      const msg = item.hook
        ? await webhook(hookUrl, {
            id: item.id,
            method: 'GET',
            threadId: item.threadId || undefined,
          })
        : await discord(botToken, `/channels/${item.channel}/messages/${item.id}`);
      const parsed = fromMessage(msg);
      const snippet = buildSavedSnippet(parsed, msg) || item.snippet || '';
      const defaultTitle =
        (snippet && snippet.slice(0, 40).trim()) ||
        (item.channelName ? `${item.channelName} Draft` : 'Saved Draft');
      const savedEntry = {
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        title: defaultTitle,
        type: parsed.type || 'Plain',
        snippet,
        senderKind: item.hook ? 'webhook' : 'bot',
        botId: item.botId || '',
        hookId: item.hookId || '',
        guildId: item.guildId || '',
        channel: item.channel || '',
        mentions: !!item.mentions,
        splitEnabled: true,
        f: {
          ...(parsed.f || {}),
          silent: !!(msg?.flags & 4096),
          noPreview: !!(msg?.flags & 4),
          username: item.username || parsed.f?.username || '',
          avatar: item.avatar || parsed.f?.avatar || '',
        },
        updatedAt: Date.now(),
      };
      const next = [savedEntry, ...savedItemsRef.current].slice(0, 50);
      savedItemsRef.current = next;
      setSavedItems(next);
      await Cache.setItem(SAVED_MESSAGES_KEY, JSON.stringify(next)).catch(() => {});
      showToast('Saved as Draft', `"${defaultTitle}" added to Saved Messages.`, 'success');
    } catch (e) {
      showAlert('Could not save draft', e.message);
    } finally {
      setLoadingHistoryId('');
    }
  };

  const handleAddSentByLink = async ({ guildId, channelId, messageId }) => {
    const { matchedBot, botToken, resolvedGuildId, resolvedChannelName } =
      await resolveBotForLink({ guildId, channelId });
    if (!botToken) {
      showAlert('Bot Token Required', 'Add a bot token in Credentials first.');
      return;
    }
    setLoadingHistoryId(`add:${messageId}`);
    try {
      const msg = await discord(botToken, `/channels/${channelId}/messages/${messageId}`);
      const snippet = (
        msg?.content ||
        msg?.embeds?.[0]?.title ||
        msg?.embeds?.[0]?.description ||
        ''
      )
        .trim()
        .slice(0, 90);
      const entry = {
        id: msg?.id || messageId,
        channel: msg?.channel_id || channelId,
        guildId: resolvedGuildId || '',
        channelName: resolvedChannelName || `Channel (${channelId})`,
        senderKind: 'bot',
        senderName: matchedBot?.name || msg?.author?.username || 'Bot',
        botId: matchedBot?.id || '',
        hook: false,
        hookId: '',
        threadId: '',
        username: '',
        avatar: '',
        mentions: false,
        snippet,
        time: Date.now(),
      };
      const others = sentHistoryRef.current.filter((x) => x.id !== entry.id);
      const next = [entry, ...others].slice(0, 25);
      sentHistoryRef.current = next;
      setSentHistory(next);
      await Cache.setItem(SENT_HISTORY_KEY, JSON.stringify(next)).catch(() => {});
      showToast('Message Added', 'Added to Sent Messages.', 'success');
    } catch (e) {
      showAlert('Could not add message', e.message);
    } finally {
      setLoadingHistoryId('');
    }
  };

  const handleSaveByLink = async ({ guildId, channelId, messageId, title }) => {
    const { matchedBot, botToken, resolvedGuildId, resolvedChannelName } =
      await resolveBotForLink({ guildId, channelId });
    if (!botToken) {
      showAlert('Bot Token Required', 'Add a bot token in Credentials first.');
      return;
    }
    setLoadingSavedLink(true);
    try {
      const msg = await discord(botToken, `/channels/${channelId}/messages/${messageId}`);
      const parsed = fromMessage(msg);
      const snippet = buildSavedSnippet(parsed, msg);
      const resolvedTitle =
        String(title || '').trim() ||
        (snippet && snippet.slice(0, 40).trim()) ||
        (resolvedChannelName ? `${resolvedChannelName} Template` : 'Saved Message');
      const savedEntry = {
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        title: resolvedTitle,
        type: parsed.type || 'Plain',
        snippet,
        senderKind: 'bot',
        botId: matchedBot?.id || '',
        hookId: '',
        guildId: resolvedGuildId || '',
        channel: channelId || '',
        mentions: false,
        splitEnabled: true,
        f: {
          ...(parsed.f || {}),
          silent: !!(msg?.flags & 4096),
          noPreview: !!(msg?.flags & 4),
        },
        updatedAt: Date.now(),
      };
      const next = [savedEntry, ...savedItemsRef.current].slice(0, 50);
      savedItemsRef.current = next;
      setSavedItems(next);
      await Cache.setItem(SAVED_MESSAGES_KEY, JSON.stringify(next)).catch(() => {});
      showToast('Saved', `"${resolvedTitle}" added to Saved Messages.`, 'success');
    } catch (e) {
      showAlert('Could not save message', e.message);
    } finally {
      setLoadingSavedLink(false);
    }
  };

  const deleteSent = async (item) => {
    const activeCfg = cfgRef.current;
    setLoadingHistoryId(item.id);
    const forget = async () => {
      const next = sentHistoryRef.current.filter((x) => x.id !== item.id);
      sentHistoryRef.current = next;
      setSentHistory(next);
      await Cache.setItem(SENT_HISTORY_KEY, JSON.stringify(next)).catch(() => {});
    };
    try {
      if (item.hook) {
        const hookUrl = resolveWebhookUrlForItem(activeCfg, item);
        await webhook(hookUrl, {
          id: item.id,
          method: 'DELETE',
          threadId: item.threadId || undefined,
        });
      } else {
        const botToken = resolveTokenForItem(activeCfg, item);
        await discord(
          botToken,
          `/channels/${item.channel}/messages/${item.id}`,
          undefined,
          'DELETE'
        );
      }
      await forget();
    } catch (e) {
      if (/unknown message/i.test(e.message)) {
        await forget();
        showAlert('Already deleted', 'This message is no longer on Discord.');
      } else {
        showAlert('Could not delete message', e.message);
      }
    } finally {
      setLoadingHistoryId('');
    }
  };

  const handleDeleteSent = (item) => {
    const activeCfg = cfgRef.current;
    const hookUrl = item.hook ? resolveWebhookUrlForItem(activeCfg, item) : '';
    if (item.hook && !hookUrl) {
      showAlert(
        'Webhook missing',
        'This webhook is no longer saved in Credentials, so this message cannot be deleted on Discord.'
      );
      return;
    }
    const botToken = resolveTokenForItem(activeCfg, item);
    if (!item.hook && !botToken) {
      showAlert(
        item.botId ? 'Bot missing' : 'Bot Token Required',
        item.botId
          ? 'The bot that sent this message is no longer saved in Credentials, so this message cannot be deleted on Discord.'
          : 'Add a bot token in Credentials first.'
      );
      return;
    }
    showAlert(
      'Delete message?',
      `This permanently deletes it from ${item.channelName || 'Discord'}.

${item.snippet || ''}`,
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Delete', style: 'destructive', onPress: () => deleteSent(item) },
      ]
    );
  };

  const handleClearAllSaved = async () => {
    savedItemsRef.current = [];
    setSavedItems([]);
    await Cache.setItem(SAVED_MESSAGES_KEY, JSON.stringify([])).catch(() => {});
    showToast('Cleared', 'All saved messages removed.', 'info');
  };

  const handleClearHistoryItem = async (item) => {
    const next = sentHistoryRef.current.filter((x) => x.id !== item.id);
    sentHistoryRef.current = next;
    setSentHistory(next);
    await Cache.setItem(SENT_HISTORY_KEY, JSON.stringify(next)).catch(() => {});
  };

  const handleClearAllHistory = async () => {
    sentHistoryRef.current = [];
    setSentHistory([]);
    await Cache.setItem(SENT_HISTORY_KEY, JSON.stringify([])).catch(() => {});
    showToast('Cleared', 'Sent history cleared.', 'info');
  };

  return (
    <SafeAreaProvider>
      <ThemeProvider themeMode={cfg?.themeMode || 'system'}>
        <AppShell
          fontsLoaded={fontsLoaded}
          cfg={cfg}
          saveCfg={saveCfg}
          savedItems={savedItems}
          sentHistory={sentHistory}
          loadingHistoryId={loadingHistoryId}
          loadingSavedLink={loadingSavedLink}
          updater={updater}
          refreshLists={refreshLists}
          handleLoadSaved={handleLoadSaved}
          handleDeleteSaved={handleDeleteSaved}
          handleRenameSaved={handleRenameSaved}
          handleDuplicateSaved={handleDuplicateSaved}
          handleImportSaved={handleImportSaved}
          handleSaveByLink={handleSaveByLink}
          handleClearAllSaved={handleClearAllSaved}
          handlePickSentHistory={handlePickSentHistory}
          handleAttachThreadFromHistory={handleAttachThreadFromHistory}
          handleSaveSentAsDraft={handleSaveSentAsDraft}
          handleAddSentByLink={handleAddSentByLink}
          handleDeleteSent={handleDeleteSent}
          handleClearHistoryItem={handleClearHistoryItem}
          handleClearAllHistory={handleClearAllHistory}
        />
      </ThemeProvider>
    </SafeAreaProvider>
  );
}
