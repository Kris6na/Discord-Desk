import { Component, useEffect, useRef, useMemo, useState } from 'react';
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
import Cache from '@react-native-async-storage/async-storage';
import { useFonts, Inter_400Regular, Inter_500Medium } from '@expo-google-fonts/inter';
import { JetBrainsMono_400Regular } from '@expo-google-fonts/jetbrains-mono';
import { Feather } from '@expo/vector-icons';
import { ComposeProvider, Compose } from './compose';
import { Credentials } from './credentials';
import { Settings } from './settings';
import { useUpdater } from './updates';
import { useConfigStorage } from './useConfigStorage';
import { useMessageLists } from './useMessageLists';
import {
  SavedMessagesWindow,
  EditHistoryWindow,
  botGuildCacheKey,
  getBots,
} from './windows';
import { isCacheStale } from './api';
import {
  ThemeProvider,
  useTheme,
  RADIUS,
  BTN_SMALL,
  PressScale,
  Button,
  showToast,
  AppDialogHost,
} from './ui';

const STALE_SYNC_AGE_MS = 3 * 24 * 60 * 60 * 1000;
const Stack = createNativeStackNavigator();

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
  handleReuseSentHistory,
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
      id: 'Compose',
      title: 'New Message',
      subtitle: 'Plain text, embeds & Components V2',
      icon: 'edit-3',
      params: () => ({ loadKey: Date.now(), initialLoad: null }),
    },
    {
      id: 'EditHistory',
      title: 'Sent Messages',
      subtitle: 'Recently sent messages',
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
        <ComposeProvider
          cfg={cfg}
          onSaveCfg={saveCfg}
          savedItems={savedItems}
          sentHistory={sentHistory}
          onRefreshLists={refreshLists}
        >
          <NavigationContainer
            theme={navTheme}
            onStateChange={(state) => {
              const current = state?.routes?.[state.index]?.name;
              if (
                current === 'Home' ||
                current === 'Saved' ||
                current === 'EditHistory'
              ) {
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
                              onPress={() =>
                                navigation.navigate(item.id, item.params ? item.params() : undefined)
                              }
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
                    onReuse={(item) => handleReuseSentHistory(item, navigation)}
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

class AppErrorBoundary extends Component {
  constructor(props) {
    super(props);
    this.state = { error: null };
  }

  static getDerivedStateFromError(error) {
    return { error: error || new Error('Unexpected error') };
  }

  handleRestart = () => {
    this.setState({ error: null });
    this.props.onRestart?.();
  };

  render() {
    if (!this.state.error) return this.props.children;
    const message = String(this.state.error?.message || '').trim();
    return (
      <SafeAreaView
        style={{
          flex: 1,
          backgroundColor: '#0C1014',
          justifyContent: 'center',
          padding: 24,
        }}
      >
        <View
          style={{
            backgroundColor: '#151B22',
            borderRadius: RADIUS.card,
            borderWidth: 1,
            borderColor: '#27313D',
            padding: 20,
            gap: 12,
          }}
        >
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
            <Feather name="alert-triangle" size={20} color="#FF9E9E" />
            <Text style={{ fontSize: 18, fontWeight: '600', color: '#F0F4F8' }}>
              Something went wrong
            </Text>
          </View>
          <Text style={{ fontSize: 14, lineHeight: 20, color: '#9AA6B8' }}>
            Discord Desk ran into an unexpected error. Your draft is saved automatically. Tap Restart to reload the app.
          </Text>
          {message ? (
            <View
              style={{
                backgroundColor: '#0C1014',
                borderRadius: RADIUS.field,
                borderWidth: 1,
                borderColor: '#27313D',
                padding: 10,
              }}
            >
              <Text
                numberOfLines={4}
                style={{ fontSize: 12, color: '#9AA6B8' }}
              >
                {message}
              </Text>
            </View>
          ) : null}
          <Button icon="refresh-cw" title="Restart" onPress={this.handleRestart} />
        </View>
      </SafeAreaView>
    );
  }
}

export default function App() {
  const [restartKey, setRestartKey] = useState(0);
  const [fontsLoaded] = useFonts({
    Inter_400Regular,
    Inter_500Medium,
    JetBrainsMono_400Regular,
  });

  const { cfg, cfgRef, saveCfg } = useConfigStorage();
  const lists = useMessageLists(cfgRef);
  const updater = useUpdater();
  const launchSyncCheckedRef = useRef(false);

  // Local 3-day / never-synced server reminder on app launch (at most one toast)
  useEffect(() => {
    if (!fontsLoaded || !cfg || launchSyncCheckedRef.current) return;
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
      if (cancelled) return;
      if (staleCount === 0) {
        launchSyncCheckedRef.current = true;
        return;
      }
      timerId = setTimeout(() => {
        if (cancelled) return;
        launchSyncCheckedRef.current = true;
        const msg =
          staleCount === 1
            ? 'Server data unsynced or >3d old. Tap Sync in Credentials.'
            : 'Some servers unsynced or >3d old. Sync in Credentials.';
        showToast('Sync reminder', msg, 'info');
      }, 450);
    })();

    return () => {
      cancelled = true;
      if (timerId) clearTimeout(timerId);
    };
  }, [fontsLoaded, cfg]);

  return (
    <SafeAreaProvider>
      <ThemeProvider themeMode={cfg?.themeMode || 'system'}>
        <AppErrorBoundary onRestart={() => setRestartKey((k) => k + 1)}>
          <AppShell
            key={restartKey}
            fontsLoaded={fontsLoaded}
            cfg={cfg}
            saveCfg={saveCfg}
            updater={updater}
            {...lists}
          />
        </AppErrorBoundary>
      </ThemeProvider>
    </SafeAreaProvider>
  );
}
