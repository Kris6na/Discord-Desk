import { useEffect, useState, useCallback, useRef } from 'react';
import {
  ScrollView,
  View,
  Text,
  BackHandler,
  Alert,
  KeyboardAvoidingView,
  Platform,
} from 'react-native';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import * as Store from 'expo-secure-store';
import Cache from '@react-native-async-storage/async-storage';
import { useFonts, Inter_400Regular, Inter_500Medium } from '@expo-google-fonts/inter';
import { JetBrainsMono_400Regular } from '@expo-google-fonts/jetbrains-mono';
import { Feather } from '@expo/vector-icons';
import { Compose, Settings } from './screens';
import { useUpdater } from './updates';
import { SavedMessagesWindow, EditHistoryWindow } from './windows';
import { fromMessage } from './load';
import { discord, webhook, DEFAULT_CFG, DEFAULT_SPLIT } from './api';
import { c, s, BTN_HEIGHT, PressScale, SlideView } from './ui';

const SENT_HISTORY_KEY = 'discord_desk_sent_history_v1';
const SAVED_MESSAGES_KEY = 'discord_desk_saved_messages_v1';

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

  const [page, setPage] = useState('home'); // 'home' | 'compose' | 'edit' | 'saved' | 'settings'
  const [navDir, setNavDir] = useState(1);
  const [cfg, setCfg] = useState(null);
  const [settingsDirty, setSettingsDirty] = useState(false);
  const [initialLoad, setInitialLoad] = useState(null);
  const composeBackRef = useRef(null);

  const [savedItems, setSavedItems] = useState([]);
  const [sentHistory, setSentHistory] = useState([]);
  const [loadingHistoryId, setLoadingHistoryId] = useState('');

  const navigate = useCallback((nextPage, dir = 1) => {
    setNavDir(dir);
    setPage(nextPage);
  }, []);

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
    if (page === 'saved' || page === 'edit' || page === 'home') {
      refreshLists();
    }
  }, [page, refreshLists]);

  const goHome = useCallback(() => {
    if (page === 'settings' && settingsDirty) {
      Alert.alert(
        'Discard unsaved changes?',
        'You have unsaved changes in Settings.',
        [
          { text: 'Keep editing', style: 'cancel' },
          {
            text: 'Discard',
            style: 'destructive',
            onPress: () => {
              setSettingsDirty(false);
              navigate('home', -1);
            },
          },
        ]
      );
      return;
    }
    setSettingsDirty(false);
    navigate('home', -1);
  }, [page, settingsDirty, navigate]);

  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (page === 'compose' && composeBackRef.current) {
        composeBackRef.current();
        return true;
      }
      if (page !== 'home') {
        goHome();
        return true;
      }
      return false;
    });
    return () => sub.remove();
  }, [page, goHome]);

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
    setSettingsDirty(false);
    Alert.alert('Saved', 'Settings saved.');
  };

  const handleLoadSaved = (item) => {
    setInitialLoad({ kind: 'saved', item });
    navigate('compose', 1);
  };

  const handleDeleteSaved = async (id) => {
    const next = savedItems.filter((x) => x.id !== id);
    setSavedItems(next);
    await Cache.setItem(SAVED_MESSAGES_KEY, JSON.stringify(next)).catch(() => {});
  };

  const handlePickSentHistory = async (item) => {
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
      setInitialLoad({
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
      });
      navigate('compose', 1);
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
      id: 'compose',
      title: 'New Message',
      subtitle: 'Plain text, embeds & Components V2',
      icon: 'edit-3',
      accent: true,
    },
    {
      id: 'edit',
      title: 'Sent Messages',
      subtitle: 'Manage recently sent messages',
      icon: 'refresh-cw',
    },
    {
      id: 'saved',
      title: 'Saved Messages',
      subtitle: 'Drafts and templates',
      icon: 'bookmark',
    },
    {
      id: 'settings',
      title: 'Settings',
      subtitle: 'Bot token, webhooks & preferences',
      icon: 'sliders',
    },
    {
      id: 'update',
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
          <SlideView transitionKey={page} direction={navDir} style={{ flex: 1 }}>
            {/* Each page other than home scrolls itself so its top bar stays put */}
            {page === 'home' ? (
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
                        if (item.id === 'compose') setInitialLoad(null);
                        navigate(item.id, 1);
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
                            style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: c.accent }}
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
            ) : null}

            {page === 'compose' ? (
              <Compose
                cfg={cfg}
                onSaveCfg={saveCfg}
                onBackHome={goHome}
                initialLoad={initialLoad}
                onClearInitialLoad={() => setInitialLoad(null)}
                backHandlerRef={composeBackRef}
              />
            ) : null}

            {page === 'saved' ? (
              <SavedMessagesWindow
                items={savedItems}
                onUse={handleLoadSaved}
                onDelete={handleDeleteSaved}
                onBack={goHome}
              />
            ) : null}

            {page === 'edit' ? (
              <EditHistoryWindow
                history={sentHistory}
                loadingId={loadingHistoryId}
                onPick={handlePickSentHistory}
                onDelete={handleDeleteSent}
                onClear={handleClearHistoryItem}
                onBack={goHome}
              />
            ) : null}

            {page === 'settings' ? (
              <Settings
                cfg={cfg}
                save={saveCfg}
                onBackHome={goHome}
                onDirtyChange={setSettingsDirty}
              />
            ) : null}
          </SlideView>
        </KeyboardAvoidingView>
      </SafeAreaView>
    </SafeAreaProvider>
  );
}
