import { useEffect, useState, useCallback } from 'react';
import {
  ScrollView,
  View,
  Text,
  Alert,
  KeyboardAvoidingView,
  Platform,
} from 'react-native';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import { NavigationContainer, DefaultTheme } from '@react-navigation/native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import * as Store from 'expo-secure-store';
import Cache from '@react-native-async-storage/async-storage';
import { useFonts, Inter_400Regular, Inter_500Medium } from '@expo-google-fonts/inter';
import { JetBrainsMono_400Regular } from '@expo-google-fonts/jetbrains-mono';
import { Feather } from '@expo/vector-icons';
import { ComposeProvider, Compose, LayoutEditor, Settings } from './screens';
import { useUpdater } from './updates';
import { SavedMessagesWindow, EditHistoryWindow } from './windows';
import { fromMessage } from './load';
import { discord, webhook, DEFAULT_CFG, DEFAULT_SPLIT } from './api';
import { c, s, BTN_HEIGHT, PressScale } from './ui';

const SENT_HISTORY_KEY = 'discord_desk_sent_history_v1';
const SAVED_MESSAGES_KEY = 'discord_desk_saved_messages_v1';

const Stack = createNativeStackNavigator();

const navTheme = {
  ...DefaultTheme,
  dark: true,
  colors: {
    ...DefaultTheme.colors,
    primary: c.accent,
    background: c.bg,
    card: c.bg,
    text: c.text,
    border: c.border,
    notification: c.accent,
  },
};

function mergeCfg(secretsObj, prefsObj) {
  const merged = {
    ...DEFAULT_CFG,
    ...(prefsObj || {}),
    ...(secretsObj || {}),
  };
  merged.split = { ...DEFAULT_SPLIT, ...(prefsObj?.split || {}) };
  return merged;
}

export default function App() {
  const [fontsLoaded] = useFonts({
    Inter_400Regular,
    Inter_500Medium,
    JetBrainsMono_400Regular,
  });

  const [cfg, setCfg] = useState(null);
  const [savedItems, setSavedItems] = useState([]);
  const [sentHistory, setSentHistory] = useState([]);
  const [loadingHistoryId, setLoadingHistoryId] = useState('');

  const updater = useUpdater();

  useEffect(() => {
    (async () => {
      try {
        const [secRaw, prefRaw] = await Promise.all([
          Store.getItemAsync('discord_desk_secrets').catch(() => null),
          Cache.getItem('discord_desk_prefs').catch(() => null),
        ]);
        const sec = secRaw ? JSON.parse(secRaw) : {};
        const pref = prefRaw ? JSON.parse(prefRaw) : {};
        setCfg(mergeCfg(sec, pref));
      } catch {
        setCfg(mergeCfg({}, {}));
      }
    })();
  }, []);

  const refreshLists = useCallback(async () => {
    try {
      const [sRaw, hRaw] = await Promise.all([
        Cache.getItem(SAVED_MESSAGES_KEY).catch(() => null),
        Cache.getItem(SENT_HISTORY_KEY).catch(() => null),
      ]);
      setSavedItems(sRaw ? JSON.parse(sRaw) : []);
      setSentHistory(hRaw ? JSON.parse(hRaw) : []);
    } catch {}
  }, []);

  useEffect(() => {
    refreshLists();
  }, [refreshLists]);

  const saveCfg = async (nextCfg) => {
    // gemini* are pulled out only to drop values left by older versions
    const { token, geminiKey, geminiPrimary, geminiFallback, ...prefs } = nextCfg;
    await Promise.all([
      Store.setItemAsync(
        'discord_desk_secrets',
        JSON.stringify({ token: token || '' })
      ),
      Cache.setItem('discord_desk_prefs', JSON.stringify(prefs)),
    ]);
    setCfg(nextCfg);
    Alert.alert('Saved', 'Settings saved.');
  };

  const handleLoadSaved = (item, navigation) => {
    navigation.replace('Compose', {
      loadKey: Date.now(),
      initialLoad: { kind: 'saved', item },
    });
  };

  const handleDeleteSaved = async (id) => {
    const next = savedItems.filter((x) => x.id !== id);
    setSavedItems(next);
    await Cache.setItem(SAVED_MESSAGES_KEY, JSON.stringify(next)).catch(() => {});
  };

  const handlePickSentHistory = async (item, navigation) => {
    if (item.hook && !item.hookUrl) {
      Alert.alert('Webhook missing', 'This message no longer has a saved webhook URL.');
      return;
    }
    if (!item.hook && !(cfg?.token || '').trim()) {
      Alert.alert('Bot token needed', 'Add your bot token in Settings first.');
      return;
    }
    setLoadingHistoryId(item.id);
    try {
      const msg = item.hook
        ? await webhook(item.hookUrl, {
            id: item.id,
            method: 'GET',
            threadId: item.threadId || undefined,
          })
        : await discord(cfg.token, `/channels/${item.channel}/messages/${item.id}`);
      const parsed = fromMessage(msg);
      navigation.replace('Compose', {
        loadKey: Date.now(),
        initialLoad: {
          kind: 'editSent',
          parsed,
          meta: {
            id: item.id,
            channel: item.channel,
            hook: !!item.hook,
            hookId: item.hookId || '',
            hookUrl: item.hookUrl || '',
            threadId: item.threadId || '',
          },
        },
      });
    } catch (e) {
      Alert.alert('Could not load message', e.message);
    } finally {
      setLoadingHistoryId('');
    }
  };

  const deleteSent = async (item) => {
    setLoadingHistoryId(item.id);
    const forget = async () => {
      const next = sentHistory.filter((x) => x.id !== item.id);
      setSentHistory(next);
      await Cache.setItem(SENT_HISTORY_KEY, JSON.stringify(next)).catch(() => {});
    };
    try {
      if (item.hook) {
        await webhook(item.hookUrl, {
          id: item.id,
          method: 'DELETE',
          threadId: item.threadId || undefined,
        });
      } else {
        await discord(
          cfg.token,
          `/channels/${item.channel}/messages/${item.id}`,
          undefined,
          'DELETE'
        );
      }
      await forget();
    } catch (e) {
      if (/unknown message/i.test(e.message)) {
        await forget();
        Alert.alert('Already deleted', 'This message is no longer on Discord.');
      } else {
        Alert.alert('Could not delete message', e.message);
      }
    } finally {
      setLoadingHistoryId('');
    }
  };

  const handleDeleteSent = (item) => {
    if (item.hook && !item.hookUrl) {
      Alert.alert('Webhook missing', 'This message no longer has a saved webhook URL.');
      return;
    }
    if (!item.hook && !(cfg?.token || '').trim()) {
      Alert.alert('Bot token needed', 'Add your bot token in Settings first.');
      return;
    }
    Alert.alert(
      'Delete message?',
      `This permanently deletes it from ${item.channelName || 'Discord'}.\n\n${item.snippet || ''}`,
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Delete', style: 'destructive', onPress: () => deleteSent(item) },
      ]
    );
  };

  const handleClearHistoryItem = async (item) => {
    const next = sentHistory.filter((x) => x.id !== item.id);
    setSentHistory(next);
    await Cache.setItem(SENT_HISTORY_KEY, JSON.stringify(next)).catch(() => {});
  };

  if (!fontsLoaded || !cfg) {
    return (
      <SafeAreaProvider>
        <SafeAreaView style={[s.screen, { justifyContent: 'center', alignItems: 'center' }]}>
          <StatusBar style="light" />
          <Text style={s.muted}>Loading Discord Desk...</Text>
        </SafeAreaView>
      </SafeAreaProvider>
    );
  }

  const menuItems = [
    {
      id: 'Compose',
      title: 'New Message',
      subtitle: 'Plain text, embeds & Components V2',
      icon: 'edit-3',
      accent: true,
    },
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
      id: 'Settings',
      title: 'Settings',
      subtitle: 'Bot token, webhooks & preferences',
      icon: 'sliders',
    },
    {
      id: 'Update',
      title: 'Updates',
      subtitle: updater.subtitle,
      icon: 'download',
      dot: updater.dot,
      onPress: updater.press,
    },
  ];

  return (
    <SafeAreaProvider>
      <SafeAreaView style={s.screen}>
        <StatusBar style="light" />
        <KeyboardAvoidingView
          style={{ flex: 1 }}
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        >
          <ComposeProvider cfg={cfg} onSaveCfg={saveCfg}>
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
                  contentStyle: { backgroundColor: c.bg },
                }}
              >
                <Stack.Screen name="Home">
                  {({ navigation }) => (
                    <ScrollView
                      contentContainerStyle={{ padding: 18, paddingBottom: 42, flexGrow: 1 }}
                      keyboardShouldPersistTaps="handled"
                    >
                      <View>
                        <Text style={[s.title, { marginBottom: 4 }]}>Discord Desk</Text>
                        <Text style={[s.muted, { marginBottom: 18 }]}>
                          Bot & webhook studio for Discord
                        </Text>

                        {menuItems.map((item) => (
                          <PressScale
                            key={item.id}
                            onPress={() => {
                              if (item.onPress) return item.onPress();
                              if (item.id === 'Compose') {
                                navigation.navigate('Compose', {
                                  loadKey: Date.now(),
                                  initialLoad: null,
                                });
                              } else {
                                navigation.navigate(item.id);
                              }
                            }}
                            style={({ pressed }) => [
                              s.card,
                              item.accent && {
                                borderLeftWidth: 4,
                                borderLeftColor: c.accent,
                              },
                              pressed && { opacity: 0.88 },
                            ]}
                          >
                            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
                              <View
                                style={{
                                  width: BTN_HEIGHT,
                                  height: BTN_HEIGHT,
                                  borderRadius: 10,
                                  backgroundColor: item.accent ? '#19292D' : c.cardAlt,
                                  alignItems: 'center',
                                  justifyContent: 'center',
                                }}
                              >
                                <Feather
                                  name={item.icon}
                                  size={20}
                                  color={item.accent ? c.accent : c.text}
                                />
                              </View>
                              <View style={{ flex: 1 }}>
                                <Text style={s.medium}>{item.title}</Text>
                                <Text style={[s.muted, { marginBottom: 0 }]}>{item.subtitle}</Text>
                              </View>
                              {item.dot ? (
                                <View
                                  style={{
                                    width: 10,
                                    height: 10,
                                    borderRadius: 5,
                                    backgroundColor: c.accent,
                                  }}
                                />
                              ) : null}
                              {item.onPress ? null : (
                                <Feather name="chevron-right" size={18} color={c.muted} />
                              )}
                            </View>
                          </PressScale>
                        ))}
                      </View>
                    </ScrollView>
                  )}
                </Stack.Screen>

                <Stack.Screen name="Compose" component={Compose} />

                <Stack.Screen name="LayoutEditor" component={LayoutEditor} />

                <Stack.Screen name="Saved">
                  {({ navigation }) => (
                    <SavedMessagesWindow
                      items={savedItems}
                      onUse={(item) => handleLoadSaved(item, navigation)}
                      onDelete={handleDeleteSaved}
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
                      onDelete={handleDeleteSent}
                      onClear={handleClearHistoryItem}
                      onBack={() => navigation.goBack()}
                    />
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
      </SafeAreaView>
    </SafeAreaProvider>
  );
}
