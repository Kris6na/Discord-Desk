import { useEffect, useState, useCallback } from 'react';
import {
  ScrollView,
  Text,
  View,
  Pressable,
  BackHandler,
  Alert,
  KeyboardAvoidingView,
  Platform,
} from 'react-native';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import { Feather } from '@expo/vector-icons';
import * as Store from 'expo-secure-store';
import Cache from '@react-native-async-storage/async-storage';
import { useFonts, Inter_400Regular, Inter_500Medium } from '@expo-google-fonts/inter';
import {
  JetBrainsMono_400Regular,
  JetBrainsMono_500Medium,
} from '@expo-google-fonts/jetbrains-mono';
import { Compose, Settings } from './screens';
import {
  SavedLibraryWindow,
  RecentSentWindow,
  RichEditorWindow,
  BackupWindow,
  ColorPickerWindow,
} from './windows';
import { DEFAULT_CFG, DEFAULT_SPLIT } from './api';
import { c, s, fonts } from './ui';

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
  const [fontsLoaded] = useFonts({
    Inter_400Regular,
    Inter_500Medium,
    JetBrainsMono_400Regular,
    JetBrainsMono_500Medium,
  });

  const [cfg, setCfg] = useState(null);
  const [stack, setStack] = useState([{ name: 'home' }]);
  const [settingsDirty, setSettingsDirty] = useState(false);

  const current = stack[stack.length - 1] || { name: 'home' };

  useEffect(() => {
    (async () => {
      try {
        const [secRaw, prefsRaw, legacyRaw] = await Promise.all([
          Store.getItemAsync('secrets').catch(() => null),
          Cache.getItem('prefs').catch(() => null),
          Store.getItemAsync('cfg').catch(() => null),
        ]);

        if (secRaw || prefsRaw) {
          const sec = secRaw ? JSON.parse(secRaw) : {};
          const prefs = prefsRaw ? JSON.parse(prefsRaw) : {};
          setCfg(mergeCfg(sec, prefs));
        } else if (legacyRaw) {
          const legacy = JSON.parse(legacyRaw);
          const merged = mergeCfg({ token: legacy.token || '' }, legacy);
          const { token, ...prefs } = merged;
          await Promise.all([
            Store.setItemAsync('secrets', JSON.stringify({ token })).catch(() => {}),
            Cache.setItem('prefs', JSON.stringify(prefs)).catch(() => {}),
          ]);
          Store.deleteItemAsync('cfg').catch(() => {});
          setCfg(merged);
        } else {
          setCfg(mergeCfg({}, {}));
        }
      } catch {
        setCfg(mergeCfg({}, {}));
      }
    })();
  }, []);

  const pushWindow = useCallback((win) => {
    setStack((old) => [...old, win]);
  }, []);

  const replaceTop = useCallback((win) => {
    setStack((old) => [...old.slice(0, -1), win]);
  }, []);

  const popWindow = useCallback(() => {
    if (current.name === 'settings' && settingsDirty) {
      Alert.alert(
        'Discard unsaved settings?',
        'You have changes in Configure that have not been saved yet.',
        [
          { text: 'Keep editing', style: 'cancel' },
          {
            text: 'Discard',
            style: 'destructive',
            onPress: () => {
              setSettingsDirty(false);
              setStack((old) => (old.length > 1 ? old.slice(0, -1) : [{ name: 'home' }]));
            },
          },
        ]
      );
      return;
    }
    setSettingsDirty(false);
    setStack((old) => (old.length > 1 ? old.slice(0, -1) : [{ name: 'home' }]));
  }, [current.name, settingsDirty]);

  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (current.name === 'home') return false;
      popWindow();
      return true;
    });
    return () => sub.remove();
  }, [current.name, popWindow]);

  async function saveSettings(next) {
    try {
      const normalized = mergeCfg({ token: (next.token || '').trim() }, next);
      const { token, ...prefs } = normalized;
      await Promise.all([
        Store.setItemAsync('secrets', JSON.stringify({ token })),
        Cache.setItem('prefs', JSON.stringify(prefs)),
      ]);
      Store.deleteItemAsync('cfg').catch(() => {});
      setCfg(normalized);
      setSettingsDirty(false);
      popWindow();
    } catch (e) {
      Alert.alert('Settings not saved', e.message);
    }
  }

  if (!fontsLoaded || !cfg) {
    return (
      <SafeAreaProvider>
        <SafeAreaView style={{ flex: 1, backgroundColor: c.bg, justifyContent: 'center', alignItems: 'center' }}>
          <StatusBar style="light" />
          <Text style={s.muted}>Loading Discord Desk...</Text>
        </SafeAreaView>
      </SafeAreaProvider>
    );
  }

  const menuItems = [
    {
      key: 'new',
      icon: 'edit-3',
      title: 'New Message',
      subtitle: 'Compose and send a new message to a channel, thread, or webhook',
      accent: true,
      onPress: () =>
        pushWindow({
          name: 'compose',
          params: { sourceMode: 'new', seed: null },
        }),
    },
    {
      key: 'edit',
      icon: 'rotate-ccw',
      title: 'Edit Message',
      subtitle: 'Load a sent message from a link or recent history to edit it',
      onPress: () => pushWindow({ name: 'recent' }),
    },
    {
      key: 'saved',
      icon: 'bookmark',
      title: 'Saved Messages',
      subtitle: 'Reuse, edit, or delete saved messages and templates',
      onPress: () => pushWindow({ name: 'saved' }),
    },
    {
      key: 'settings',
      icon: 'sliders',
      title: 'Configure',
      subtitle: 'Bot token, default channel, webhooks, compression, and backups',
      onPress: () => pushWindow({ name: 'settings' }),
    },
  ];

  const renderWindow = () => {
    if (current.name === 'home') {
      return (
        <ScrollView
          contentContainerStyle={{ padding: 16, paddingBottom: 48 }}
          keyboardShouldPersistTaps="handled"
        >
          <Text style={[s.title, { fontSize: 23, marginBottom: 4 }]}>Discord Desk</Text>
          <Text style={[s.muted, { marginBottom: 16 }]}>
            Personal Discord message studio
          </Text>

          {menuItems.map((item) => (
            <Pressable
              key={item.key}
              onPress={item.onPress}
              style={[
                s.card,
                {
                  padding: 16,
                  flexDirection: 'row',
                  alignItems: 'center',
                  gap: 12,
                  borderLeftWidth: item.accent ? 4 : 1,
                  borderLeftColor: item.accent ? c.accent : c.border,
                },
              ]}
            >
              <View
                style={{
                  width: 36,
                  height: 36,
                  borderRadius: 9,
                  backgroundColor: item.accent ? c.accent : c.surface,
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                <Feather
                  name={item.icon}
                  size={17}
                  color={item.accent ? c.bg : c.text}
                />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={[s.heading, { fontSize: 16 }]}>{item.title}</Text>
                <Text style={[s.muted, { marginVertical: 2 }]}>{item.subtitle}</Text>
              </View>
              <Feather name="chevron-right" size={17} color={c.muted} />
            </Pressable>
          ))}
        </ScrollView>
      );
    }

    if (current.name === 'compose') {
      const { sourceMode, seed } = current.params || {};
      return (
        <Compose
          cfg={cfg}
          sourceMode={sourceMode || 'new'}
          seed={seed || null}
          onBack={popWindow}
          onOpenWindow={pushWindow}
        />
      );
    }

    if (current.name === 'saved') {
      return (
        <ScrollView
          contentContainerStyle={{ padding: 14, paddingBottom: 48 }}
          keyboardShouldPersistTaps="handled"
        >
          <SavedLibraryWindow
            onBack={popWindow}
            onUseItem={(item) =>
              replaceTop({
                name: 'compose',
                params: { sourceMode: 'useSaved', seed: item },
              })
            }
            onEditItem={(item) =>
              replaceTop({
                name: 'compose',
                params: { sourceMode: 'editSaved', seed: item },
              })
            }
          />
        </ScrollView>
      );
    }

    if (current.name === 'recent') {
      return (
        <ScrollView
          contentContainerStyle={{ padding: 14, paddingBottom: 48 }}
          keyboardShouldPersistTaps="handled"
        >
          <RecentSentWindow
            cfg={cfg}
            onBack={popWindow}
            onLoadedMessage={(loaded) =>
              replaceTop({
                name: 'compose',
                params: { sourceMode: 'editSent', seed: loaded },
              })
            }
          />
        </ScrollView>
      );
    }

    if (current.name === 'richEditor') {
      return (
        <RichEditorWindow
          mode={current.params?.mode || 'Embed'}
          initialEmbeds={current.params?.embeds || []}
          initialBlocks={current.params?.blocks || []}
          files={current.params?.files || []}
          autoSplit={!!current.params?.autoSplit}
          onBack={popWindow}
          onOpenWindow={pushWindow}
          onSave={(updated) => {
            current.params?.onSave?.(updated);
            popWindow();
          }}
          onRemove={() => {
            current.params?.onRemove?.();
            popWindow();
          }}
        />
      );
    }

    if (current.name === 'colorPicker') {
      return (
        <ScrollView
          contentContainerStyle={{ padding: 14, paddingBottom: 48 }}
          keyboardShouldPersistTaps="handled"
        >
          <ColorPickerWindow
            initialColor={current.params?.value || ''}
            onBack={popWindow}
            onSelect={(hexVal) => {
              current.params?.onChange?.(hexVal);
              popWindow();
            }}
          />
        </ScrollView>
      );
    }

    if (current.name === 'backup') {
      return (
        <ScrollView
          contentContainerStyle={{ padding: 14, paddingBottom: 48 }}
          keyboardShouldPersistTaps="handled"
        >
          <BackupWindow
            currentSettings={current.params?.currentSettings || cfg}
            onBack={popWindow}
            onImportSettings={(imported) => {
              current.params?.onImportSettings?.(imported);
              popWindow();
            }}
          />
        </ScrollView>
      );
    }

    if (current.name === 'settings') {
      return (
        <ScrollView
          contentContainerStyle={{ padding: 14, paddingBottom: 48 }}
          keyboardShouldPersistTaps="handled"
        >
          <Settings
            cfg={cfg}
            save={saveSettings}
            onBack={popWindow}
            onDirtyChange={setSettingsDirty}
            onOpenBackup={(currentSettings, onImportSettings) =>
              pushWindow({
                name: 'backup',
                params: { currentSettings, onImportSettings },
              })
            }
          />
        </ScrollView>
      );
    }

    return null;
  };

  return (
    <SafeAreaProvider>
      <SafeAreaView style={{ flex: 1, backgroundColor: c.bg }}>
        <StatusBar style="light" />
        <KeyboardAvoidingView
          style={{ flex: 1 }}
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        >
          {renderWindow()}
        </KeyboardAvoidingView>
      </SafeAreaView>
    </SafeAreaProvider>
  );
}
