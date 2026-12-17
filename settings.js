import { useState, useRef } from 'react';
import { Text, View, Switch, Pressable, Keyboard } from 'react-native';
import { Feather } from '@expo/vector-icons';
import {
  FocusScrollView,
  ScreenHeader,
  useTheme,
  RADIUS,
  BTN_HEIGHT,
  BTN_SMALL,
  easeLayout,
} from './ui';
import { buildSettingsState } from './windows';
import {
  DEFAULT_SPLIT,
  DEFAULT_SUGGESTION_TYPES,
  DEFAULT_TOOLBAR_BUTTONS,
  DEFAULT_DELIVERY_OPTIONS,
  DEFAULT_MENTION_TYPES,
  MAX_SPLIT_PARTS,
} from './api';

function SettingChip({ label, active, onPress, icon = null }) {
  const { colors, styles } = useTheme();
  return (
    <Pressable
      onPress={onPress}
      style={({ pressed }) => ({
        height: BTN_SMALL,
        flexDirection: 'row',
        alignItems: 'center',
        gap: 6,
        paddingHorizontal: 12,
        borderRadius: RADIUS.chip,
        backgroundColor: active
          ? colors.accentSoft
          : pressed
          ? colors.hoverFill
          : colors.cardAlt,
        borderWidth: 1,
        borderColor: active ? colors.accentBorder : colors.border,
      })}
    >
      {icon ? (
        <Feather
          name={icon}
          size={13}
          color={active ? colors.accent : colors.muted}
        />
      ) : null}
      <Text
        style={[
          styles.smallMedium,
          { color: active ? colors.accent : colors.muted },
        ]}
      >
        {label}
      </Text>
    </Pressable>
  );
}

const MENTION_TYPE_OPTIONS = [
  { key: 'users', label: 'Users' },
  { key: 'roles', label: 'Roles' },
  { key: 'everyone', label: '@everyone & @here' },
];

const APPEARANCE_OPTIONS = [
  { value: 'system', label: 'System', icon: 'smartphone' },
  { value: 'light', label: 'Light', icon: 'sun' },
  { value: 'dark', label: 'Dark', icon: 'moon' },
];

const SUGGESTION_TYPE_OPTIONS = [
  { key: 'mentions', label: 'Mentions (@)' },
  { key: 'channels', label: 'Channels (#)' },
  { key: 'emojis', label: 'Emojis (:)' },
  { key: 'timestamps', label: 'Timestamps (time:)' },
];

const SPLIT_BOUNDARY_OPTIONS = [
  { value: 'paragraph', label: 'Paragraph' },
  { value: 'line', label: 'Line' },
  { value: 'word', label: 'Word' },
];

const PART_INDICATOR_OPTIONS = [
  { value: 'none', label: 'Off' },
  { value: 'short', label: '1/3' },
];

const TOOLBAR_FORMAT_OPTIONS = [
  { key: 'bold', label: 'Bold' },
  { key: 'italic', label: 'Italic' },
  { key: 'underline', label: 'Underline' },
  { key: 'strikethrough', label: 'Strikethrough' },
  { key: 'spoiler', label: 'Spoiler' },
  { key: 'code', label: 'Code' },
  { key: 'quote', label: 'Quote' },
  { key: 'heading', label: 'Heading' },
  { key: 'link', label: 'Link' },
  { key: 'timestamp', label: 'Timestamp' },
];

const TOOLBAR_INSERT_OPTIONS = [
  { key: 'emoji', label: 'Emoji' },
  { key: 'channel', label: 'Channel' },
  { key: 'mention', label: 'Mention' },
];

const TOOLBAR_TEXT_OPTIONS = [
  { key: 'copy', label: 'Copy' },
  { key: 'paste', label: 'Paste' },
  { key: 'clear', label: 'Clear' },
];

const TOOLBAR_DELIVERY_OPTIONS = [
  { key: 'mentions', label: 'Mentions' },
  { key: 'silent', label: 'Silent' },
  { key: 'suppressEmbeds', label: 'Suppress embeds' },
];

export function Settings({ cfg, save, navigation, onBackHome }) {
  const { colors, styles } = useTheme();
  const [d, setD] = useState(() => buildSettingsState(cfg));
  const dRef = useRef(d);
  dRef.current = d;

  const persistUpdate = (updater, animate = false) => {
    if (animate) easeLayout();
    const prev = dRef.current;
    const rawNext = typeof updater === 'function' ? updater(prev) : { ...prev, ...updater };
    const cleaned = {
      ...rawNext,
      themeMode:
        rawNext.themeMode === 'light' || rawNext.themeMode === 'dark'
          ? rawNext.themeMode
          : 'system',
      split: { ...DEFAULT_SPLIT, ...(rawNext.split || {}), maxParts: MAX_SPLIT_PARTS },
      suggestionTypes: { ...DEFAULT_SUGGESTION_TYPES, ...(rawNext.suggestionTypes || {}) },
      toolbarButtons: { ...DEFAULT_TOOLBAR_BUTTONS, ...(rawNext.toolbarButtons || {}) },
      deliveryOptions: { ...DEFAULT_DELIVERY_OPTIONS, ...(rawNext.deliveryOptions || {}) },
    };
    dRef.current = cleaned;
    setD(cleaned);
    save?.(cleaned, { silent: true });
  };

  const handleBack = () => {
    Keyboard.dismiss();
    if (navigation) {
      navigation.goBack();
    } else {
      onBackHome?.();
    }
  };

  const cardStyle = [
    styles.card,
    {
      paddingVertical: 4,
      marginBottom: 12,
    },
  ];

  const rowStyle = {
    minHeight: BTN_HEIGHT,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 8,
    gap: 12,
  };

  const activeThemeMode =
    d.themeMode === 'light' || d.themeMode === 'dark' ? d.themeMode : 'system';
  const sugEnabled = d.suggestionsEnabled !== false;
  const toolbarOptionsEnabled =
    d.toolbarEnabled !== false && d.deliveryOptionsEnabled !== false;
  const splitOn = d.split?.enabled !== false;

  return (
    <View style={{ flex: 1 }}>
      <ScreenHeader title="Settings" onBack={handleBack} />

      <FocusScrollView
        style={{ flex: 1 }}
        contentContainerStyle={{ paddingHorizontal: 18, paddingBottom: 42 }}
      >
        {/* 0. Appearance */}
        <View style={cardStyle}>
          <View style={{ paddingVertical: 10 }}>
            <Text style={[styles.medium, { marginBottom: 8 }]}>Appearance</Text>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
              {APPEARANCE_OPTIONS.map((opt) => (
                <SettingChip
                  key={opt.value}
                  icon={opt.icon}
                  label={opt.label}
                  active={activeThemeMode === opt.value}
                  onPress={() => persistUpdate({ themeMode: opt.value })}
                />
              ))}
            </View>
          </View>
        </View>

        {/* 1. Autocomplete */}
        <View style={cardStyle}>
          <View style={rowStyle}>
            <Text style={styles.medium}>Autocomplete</Text>
            <Switch
              value={sugEnabled}
              onValueChange={(v) => persistUpdate({ suggestionsEnabled: v }, true)}
              trackColor={{ false: colors.border, true: colors.accent }}
            />
          </View>
          {sugEnabled ? (
            <View>
              <View style={styles.divider} />
              <View style={{ paddingVertical: 10 }}>
                <Text style={[styles.muted, { marginBottom: 8 }]}>Triggers</Text>
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                  {SUGGESTION_TYPE_OPTIONS.map((opt) => {
                    const active = d.suggestionTypes?.[opt.key] !== false;
                    return (
                      <SettingChip
                        key={opt.key}
                        label={opt.label}
                        active={active}
                        onPress={() =>
                          persistUpdate((prev) => ({
                            ...prev,
                            suggestionTypes: {
                              ...prev.suggestionTypes,
                              [opt.key]: !active,
                            },
                          }))
                        }
                      />
                    );
                  })}
                </View>
              </View>
            </View>
          ) : null}
        </View>

        {/* 2. Toolbar Options */}
        <View style={cardStyle}>
          <View style={rowStyle}>
            <Text style={styles.medium}>Toolbar</Text>
            <Switch
              value={toolbarOptionsEnabled}
              onValueChange={(v) =>
                persistUpdate(
                  {
                    toolbarEnabled: v,
                    deliveryOptionsEnabled: v,
                  },
                  true
                )
              }
              trackColor={{ false: colors.border, true: colors.accent }}
            />
          </View>
          {toolbarOptionsEnabled ? (
            <View>
              <View style={styles.divider} />
              <View style={{ paddingVertical: 10, gap: 12 }}>
                <View>
                  <Text style={[styles.muted, { marginBottom: 8 }]}>Formatting</Text>
                  <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                    {TOOLBAR_FORMAT_OPTIONS.map((opt) => {
                      const active = d.toolbarButtons?.[opt.key] !== false;
                      return (
                        <SettingChip
                          key={opt.key}
                          label={opt.label}
                          active={active}
                          onPress={() =>
                            persistUpdate((prev) => ({
                              ...prev,
                              toolbarButtons: {
                                ...prev.toolbarButtons,
                                [opt.key]: !active,
                              },
                            }))
                          }
                        />
                      );
                    })}
                  </View>
                </View>

                <View>
                  <Text style={[styles.muted, { marginBottom: 8 }]}>Insert</Text>
                  {d.suggestionsEnabled === false ? (
                    <Text style={[styles.muted, { marginBottom: 8 }]}>
                      Hidden while Autocomplete is off
                    </Text>
                  ) : null}
                  <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                    {TOOLBAR_INSERT_OPTIONS.map((opt) => {
                      const active = d.toolbarButtons?.[opt.key] !== false;
                      return (
                        <SettingChip
                          key={opt.key}
                          label={opt.label}
                          active={active}
                          onPress={() =>
                            persistUpdate((prev) => ({
                              ...prev,
                              toolbarButtons: {
                                ...prev.toolbarButtons,
                                [opt.key]: !active,
                              },
                            }))
                          }
                        />
                      );
                    })}
                  </View>
                </View>

                <View>
                  <Text style={[styles.muted, { marginBottom: 8 }]}>Text actions</Text>
                  <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                    {TOOLBAR_TEXT_OPTIONS.map((opt) => {
                      const active = d.toolbarButtons?.[opt.key] !== false;
                      return (
                        <SettingChip
                          key={opt.key}
                          label={opt.label}
                          active={active}
                          onPress={() =>
                            persistUpdate((prev) => ({
                              ...prev,
                              toolbarButtons: {
                                ...prev.toolbarButtons,
                                [opt.key]: !active,
                              },
                            }))
                          }
                        />
                      );
                    })}
                  </View>
                </View>

                <View>
                  <Text style={[styles.muted, { marginBottom: 8 }]}>Delivery</Text>
                  <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                    {TOOLBAR_DELIVERY_OPTIONS.map((opt) => {
                      const active = d.deliveryOptions?.[opt.key] !== false;
                      return (
                        <SettingChip
                          key={opt.key}
                          label={opt.label}
                          active={active}
                          onPress={() =>
                            persistUpdate((prev) => ({
                              ...prev,
                              deliveryOptions: {
                                ...prev.deliveryOptions,
                                [opt.key]: !active,
                              },
                            }))
                          }
                        />
                      );
                    })}
                  </View>
                </View>
              </View>
            </View>
          ) : null}
        </View>

        {/* Mentions */}
        <View style={cardStyle}>
          <View style={{ paddingVertical: 10 }}>
            <Text style={styles.medium}>Mentions</Text>
            <Text style={styles.muted}>Who gets pinged when Mentions is on</Text>
          </View>
          {MENTION_TYPE_OPTIONS.map((opt) => (
            <View key={opt.key}>
              <View style={styles.divider} />
              <View style={rowStyle}>
                <Text style={styles.medium}>{opt.label}</Text>
                <Switch
                  value={
                    opt.key === 'everyone'
                      ? Boolean(
                          d.mentionTypes?.everyone || d.mentionTypes?.here
                        )
                      : { ...DEFAULT_MENTION_TYPES, ...d.mentionTypes }[opt.key]
                  }
                  onValueChange={(v) =>
                    persistUpdate((prev) => ({
                      ...prev,
                      mentionTypes: {
                        ...prev.mentionTypes,
                        [opt.key]: v,
                        ...(opt.key === 'everyone' ? { here: v } : {}),
                      },
                    }))
                  }
                  trackColor={{ false: colors.border, true: colors.accent }}
                />
              </View>
            </View>
          ))}
        </View>

        {/* 3. Auto-Split Long Messages */}
        <View style={cardStyle}>
          <View style={rowStyle}>
            <Text style={styles.medium}>Auto-Split Long Messages</Text>
            <Switch
              value={splitOn}
              onValueChange={(v) =>
                persistUpdate(
                  (prev) => ({
                    ...prev,
                    split: { ...prev.split, enabled: v },
                  }),
                  true
                )
              }
              trackColor={{ false: colors.border, true: colors.accent }}
            />
          </View>
          {splitOn ? (
            <View>
              <View style={styles.divider} />
              <View style={{ paddingVertical: 10, gap: 12 }}>
                <View>
                  <Text style={[styles.muted, { marginBottom: 8 }]}>Split By</Text>
                  <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                    {SPLIT_BOUNDARY_OPTIONS.map((opt) => (
                      <SettingChip
                        key={opt.value}
                        label={opt.label}
                        active={(d.split?.boundary || 'paragraph') === opt.value}
                        onPress={() =>
                          persistUpdate((prev) => ({
                            ...prev,
                            split: { ...prev.split, boundary: opt.value },
                          }))
                        }
                      />
                    ))}
                  </View>
                </View>
                <View>
                  <Text style={[styles.muted, { marginBottom: 8 }]}>Part Indicators</Text>
                  <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                    {PART_INDICATOR_OPTIONS.map((opt) => (
                      <SettingChip
                        key={opt.value}
                        label={opt.label}
                        active={(d.split?.label || 'none') === opt.value}
                        onPress={() =>
                          persistUpdate((prev) => ({
                            ...prev,
                            split: { ...prev.split, label: opt.value },
                          }))
                        }
                      />
                    ))}
                  </View>
                </View>
              </View>
            </View>
          ) : null}
        </View>

        {/* 4. Image Compression */}
        <View style={cardStyle}>
          <View style={rowStyle}>
            <Text style={styles.medium}>Image Compression</Text>
            <Switch
              value={d.compressPhotos !== false}
              onValueChange={(v) => persistUpdate({ compressPhotos: v })}
              trackColor={{ false: colors.border, true: colors.accent }}
            />
          </View>
        </View>
      </FocusScrollView>
    </View>
  );
}
