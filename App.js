import { useEffect, useState, useCallback } from 'react';
import { ScrollView, Text, Pressable, BackHandler, Alert, KeyboardAvoidingView, Platform } from 'react-native';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import * as Store from 'expo-secure-store';
import Cache from '@react-native-async-storage/async-storage';
import { Compose, Settings } from './screens';
import { DEFAULT_CFG, DEFAULT_SPLIT } from './api';
import { c, s } from './ui';

const pages = {
  compose: ['New message', 'Plain, embed or Components V2'],
  settings: ['Settings', 'Connection, webhooks, defaults, AI & backups'],
};

function mergeCfg(secretsObj, prefsObj) {
  const merged = {
    ...DEFAULT_CFG,
    ...(prefsObj || {}),
    ...(secretsObj || {}),
  };
  merged.split = {
    ...DEFAULT_SPLIT,
    ...(prefsObj?.split || {}),
  };
  return merged;
}

export default function App() {
  const [page, setPage] = useState('home');
  const [cfg, setCfg] = useState(null);
  const [settingsDirty, setSettingsDirty] = useState(false);

  useEffect(() => {
    (async () => {
      try {
        const [secRaw, legacyRaw, prefsRaw] = await Promise.all([
          Store.getItemAsync('secrets').catch(() => null),
          Store.getItemAsync('cfg').catch(() => null),
          Cache.getItem('prefs').catch(() => null),
        ]);
        const legacy = legacyRaw ? JSON.parse(legacyRaw) : {};
        const sec = secRaw
          ? JSON.parse(secRaw)
          : { token: legacy.token || '', geminiKey: legacy.geminiKey || '' };
        const prefs = prefsRaw ? JSON.parse(prefsRaw) : legacy;
        setCfg(mergeCfg(sec, prefs));
      } catch {
        setCfg(mergeCfg({}, {}));
      }
    })();
  }, []);

  const goHome = useCallback(() => {
    if (page === 'settings' && settingsDirty) {
      Alert.alert(
        'Discard unsaved settings?',
        'You have changes in Settings that have not been saved yet.',
        [
          { text: 'Keep editing', style: 'cancel' },
          {
            text: 'Discard',
            style: 'destructive',
            onPress: () => {
              setSettingsDirty(false);
              setPage('home');
            },
          },
        ]
      );
      return;
    }
    setSettingsDirty(false);
    setPage('home');
  }, [page, settingsDirty]);

  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (page === 'home') return false;
      goHome();
      return true;
    });
    return () => sub.remove();
  }, [page, goHome]);

  async function save(next) {
    try {
      const normalized = mergeCfg(
        { token: (next.token || '').trim(), geminiKey: (next.geminiKey || '').trim() },
        next
      );
      const { token, geminiKey, ...prefs } = normalized;
      await Promise.all([
        Store.setItemAsync('secrets', JSON.stringify({ token, geminiKey })),
        Cache.setItem('prefs', JSON.stringify(prefs)),
      ]);
      Store.deleteItemAsync('cfg').catch(() => {});
      setCfg(normalized);
      setSettingsDirty(false);
      setPage('home');
    } catch (e) {
      Alert.alert('Settings not saved', e.message);
    }
  }

  const Page = { compose: Compose, settings: Settings }[page];

  return (
    <SafeAreaProvider>
      <SafeAreaView style={{ flex: 1, backgroundColor: c.bg }}>
        <StatusBar style="light" />
        <KeyboardAvoidingView
          style={{ flex: 1 }}
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        >
          <ScrollView
            contentContainerStyle={{ padding: 20, paddingBottom: 48 }}
            keyboardShouldPersistTaps="handled"
          >
            {page !== 'home' && (
              <Pressable onPress={goHome} style={{ marginBottom: 8 }}>
                <Text style={[s.muted, { fontSize: 16, color: c.accent }]}>‹ Home</Text>
              </Pressable>
            )}
            <Text style={s.title}>{page === 'home' ? 'Discord Desk' : pages[page][0]}</Text>
            {cfg &&
              (Page ? (
                <Page
                  cfg={cfg}
                  save={save}
                  onDirtyChange={page === 'settings' ? setSettingsDirty : undefined}
                />
              ) : (
                Object.entries(pages).map(([id, [name, hint]]) => (
                  <Pressable
                    key={id}
                    onPress={() => setPage(id)}
                    style={[
                      s.card,
                      id === 'compose' && {
                        borderLeftWidth: 4,
                        borderLeftColor: c.accent,
                        paddingVertical: 32,
                      },
                    ]}
                  >
                    <Text style={[s.text, { fontWeight: '700', fontSize: 20, marginBottom: 4 }]}>
                      {name}
                    </Text>
                    <Text style={s.muted}>{hint}</Text>
                  </Pressable>
                ))
              ))}
          </ScrollView>
        </KeyboardAvoidingView>
      </SafeAreaView>
    </SafeAreaProvider>
  );
}
