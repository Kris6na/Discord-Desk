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
  FormatWindow,
  JsonWindow,
  BackupWindow,
  ColorPickerWindow,
} from './windows';
import { DEFAULT_CFG, DEFAULT_SPLIT } from './api';
import { c, s, fonts } from './ui';

const MESSAGE_TYPES = [
  {
    key: 'Plain',
    title: 'Plain Text',
    subtitle: 'Standard text message with Markdown, mentions, and auto-split',
  },
  {
    key: 'Embed',
    title: 'Embed',
    subtitle: 'Rich cards with titles, fields, accent colors, thumbnails, and images',
  },
  {
    key: 'Components',
    title: 'Components V2',
    subtitle: 'Containers, text blocks, galleries, separators, and link buttons',
  },
];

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
  const [expandedType, setExpandedType] = useState(null);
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
          const merged = mergeCfg(
            { token: legacy.token || '' },
            legacy
          );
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
        'You have changes in Config / Settings that have not been saved yet.',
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

  const goHome = useCallback(() => {
    setSettingsDirty(false);
    setStack([{ name: 'home' }]);
  }, []);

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
      const normalized = mergeCfg(
        { token: (next.token || '').trim() },
        next
      );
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

  const typeLabel = (t) =>
    t === 'Components' ? 'Components V2' : t === 'Embed' ? 'Embed' : 'Plain Text';

  const renderWindow = () => {
    if (current.name === 'home') {
      return (
        <View>
          <Text style={s.title}>Discord Desk</Text>
          <Text style={[s.muted, { marginBottom: 14 }]}>
            Select a message type to compose, or open drafts, templates, and recent messages.
          </Text>

          {MESSAGE_TYPES.map((item) => {
            const isOpen = expandedType === item.key;
            return (
              <View
                key={item.key}
                style={{
                  backgroundColor: isOpen ? c.cardOpen : c.card,
                  borderWidth: 1,
                  borderColor: isOpen ? c.accent : c.border,
                  borderRadius: 12,
                  marginBottom: 10,
                  overflow: 'hidden',
                }}
              >
                <Pressable
                  onPress={() => setExpandedType(isOpen ? null : item.key)}
                  style={{
                    padding: 15,
                    flexDirection: 'row',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 10,
                  }}
                >
                  <Feather
                    name={isOpen ? 'chevron-down' : 'chevron-right'}
                    size={18}
                    color={isOpen ? c.accent : c.muted}
                  />
                  <View style={{ flex: 1 }}>
                    <Text style={[s.heading, { fontSize: 16 }]}>{item.title}</Text>
                    <Text style={[s.muted, { marginVertical: 2 }]}>{item.subtitle}</Text>
                  </View>
                  <View
                    style={{
                      paddingHorizontal: 8,
                      paddingVertical: 3,
                      borderRadius: 6,
                      backgroundColor: isOpen ? c.accent : c.surface,
                      borderWidth: 1,
                      borderColor: isOpen ? c.accent : c.border,
                    }}
                  >
                    <Text
                      style={{
                        color: isOpen ? c.bg : c.muted,
                        fontFamily: fonts.medium,
                        fontSize: 11,
                      }}
                    >
                      {isOpen ? 'Open' : 'Closed'}
                    </Text>
                  </View>
                </Pressable>

                {isOpen ? (
                  <View
                    style={{
                      borderTopWidth: 1,
                      borderTopColor: c.border,
                      padding: 12,
                      backgroundColor: c.surface,
                      gap: 6,
                    }}
                  >
                    <Pressable
                      onPress={() =>
                        pushWindow({
                          name: 'compose',
                          params: {
                            type: item.key,
                            sourceMode: 'new',
                            seed: null,
                          },
                        })
                      }
                      style={{
                        backgroundColor: c.accent,
                        borderRadius: 9,
                        paddingVertical: 10,
                        paddingHorizontal: 14,
                        flexDirection: 'row',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                      }}
                    >
                      <Text style={{ color: c.bg, fontFamily: fonts.medium, fontSize: 14 }}>
                        New {item.title}
                      </Text>
                      <Feather name="plus" size={16} color={c.bg} />
                    </Pressable>

                    <Pressable
                      onPress={() =>
                        pushWindow({
                          name: 'saved',
                          params: { kind: 'drafts', type: item.key },
                        })
                      }
                      style={{
                        backgroundColor: c.card,
                        borderWidth: 1,
                        borderColor: c.border,
                        borderRadius: 9,
                        paddingVertical: 9,
                        paddingHorizontal: 14,
                        flexDirection: 'row',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                      }}
                    >
                      <Text style={s.medium}>Drafts</Text>
                      <Feather name="chevron-right" size={15} color={c.muted} />
                    </Pressable>

                    <Pressable
                      onPress={() =>
                        pushWindow({
                          name: 'saved',
                          params: { kind: 'templates', type: item.key },
                        })
                      }
                      style={{
                        backgroundColor: c.card,
                        borderWidth: 1,
                        borderColor: c.border,
                        borderRadius: 9,
                        paddingVertical: 9,
                        paddingHorizontal: 14,
                        flexDirection: 'row',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                      }}
                    >
                      <Text style={s.medium}>Templates</Text>
                      <Feather name="chevron-right" size={15} color={c.muted} />
                    </Pressable>

                    <Pressable
                      onPress={() =>
                        pushWindow({
                          name: 'recent',
                          params: { type: item.key },
                        })
                      }
                      style={{
                        backgroundColor: c.card,
                        borderWidth: 1,
                        borderColor: c.border,
                        borderRadius: 9,
                        paddingVertical: 9,
                        paddingHorizontal: 14,
                        flexDirection: 'row',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                      }}
                    >
                      <Text style={s.medium}>Recent Sent & Edit</Text>
                      <Feather name="chevron-right" size={15} color={c.muted} />
                    </Pressable>
                  </View>
                ) : null}
              </View>
            );
          })}

          <Pressable
            onPress={() => pushWindow({ name: 'settings' })}
            style={[
              s.card,
              {
                marginTop: 4,
                padding: 15,
                flexDirection: 'row',
                justifyContent: 'space-between',
                alignItems: 'center',
                gap: 10,
              },
            ]}
          >
            <Feather name="sliders" size={17} color={c.muted} />
            <View style={{ flex: 1 }}>
              <Text style={[s.heading, { fontSize: 16 }]}>Config / Settings</Text>
              <Text style={[s.muted, { marginVertical: 2 }]}>
                Bot token, webhooks, defaults, and backups
              </Text>
            </View>
            <Feather name="chevron-right" size={16} color={c.muted} />
          </Pressable>
        </View>
      );
    }

    if (current.name === 'compose') {
      const { type, sourceMode, seed } = current.params || {};
      const headerTitle =
        sourceMode === 'editDraft'
          ? `Edit ${typeLabel(type)} Draft`
          : sourceMode === 'editTemplate'
            ? `Edit ${typeLabel(type)} Template`
            : sourceMode === 'editSent'
              ? `Edit Sent ${typeLabel(type)}`
              : `New ${typeLabel(type)}`;

      return (
        <Compose
          cfg={cfg}
          initialType={type || 'Plain'}
          sourceMode={sourceMode || 'new'}
          seed={seed || null}
          headerTitle={headerTitle}
          onBack={popWindow}
          onGoHome={goHome}
          onOpenWindow={pushWindow}
        />
      );
    }

    if (current.name === 'saved') {
      const { kind, type } = current.params;
      return (
        <SavedLibraryWindow
          kind={kind}
          type={type}
          onBack={popWindow}
          onUseItem={(item) =>
            replaceTop({
              name: 'compose',
              params: {
                type: item.type || type,
                sourceMode: 'useSaved',
                seed: item,
              },
            })
          }
          onEditItem={(item) =>
            replaceTop({
              name: 'compose',
              params: {
                type: item.type || type,
                sourceMode: kind === 'drafts' ? 'editDraft' : 'editTemplate',
                seed: item,
              },
            })
          }
        />
      );
    }

    if (current.name === 'recent') {
      const { type } = current.params || {};
      return (
        <RecentSentWindow
          cfg={cfg}
          filterType={type}
          onBack={popWindow}
          onLoadedMessage={(loaded) =>
            replaceTop({
              name: 'compose',
              params: {
                type: loaded.type,
                sourceMode: 'editSent',
                seed: loaded,
              },
            })
          }
        />
      );
    }

    if (current.name === 'format') {
      return (
        <FormatWindow
          channels={current.params?.channels || []}
          roles={current.params?.roles || []}
          emojis={current.params?.emojis || []}
          selectedText={current.params?.selectedText || ''}
          onBack={popWindow}
          onInsert={(snippet) => {
            current.params?.onInsert?.(snippet);
            popWindow();
          }}
        />
      );
    }

    if (current.name === 'json') {
      return (
        <JsonWindow
          exportData={current.params?.exportData || null}
          onBack={popWindow}
          onApply={(parsed) => {
            current.params?.onApply?.(parsed);
            popWindow();
          }}
        />
      );
    }

    if (current.name === 'colorPicker') {
      return (
        <ColorPickerWindow
          initialColor={current.params?.value || ''}
          onBack={popWindow}
          onSelect={(hexVal) => {
            current.params?.onChange?.(hexVal);
            popWindow();
          }}
        />
      );
    }

    if (current.name === 'backup') {
      return (
        <BackupWindow
          currentSettings={current.params?.currentSettings || cfg}
          onBack={popWindow}
          onImportSettings={(imported) => {
            current.params?.onImportSettings?.(imported);
            popWindow();
          }}
        />
      );
    }

    if (current.name === 'settings') {
      return (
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
          <ScrollView
            contentContainerStyle={{ padding: 14, paddingBottom: 48 }}
            keyboardShouldPersistTaps="handled"
          >
            {renderWindow()}
          </ScrollView>
        </KeyboardAvoidingView>
      </SafeAreaView>
    </SafeAreaProvider>
  );
}
