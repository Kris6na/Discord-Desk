import { useState } from 'react';
import { Text, View, Switch, Pressable, Keyboard } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { FocusScrollView, easeLayout, s, c, BTN_HEIGHT } from './ui';
import { buildSettingsState } from './windows';
import {
  DEFAULT_SPLIT,
  DEFAULT_SUGGESTION_TYPES,
  DEFAULT_TOOLBAR_BUTTONS,
  DEFAULT_DELIVERY_OPTIONS,
  MAX_SPLIT_PARTS,
} from './api';

function SettingChip({ label, active, onPress }) {
  return (
    <Pressable
      onPress={onPress}
      style={({ pressed }) => ({
        paddingHorizontal: 11,
        paddingVertical: 7,
        borderRadius: 10,
        backgroundColor: active ? '#132927' : pressed ? '#252E38' : c.cardAlt,
        borderWidth: 1,
        borderColor: active ? c.accent : c.border,
      })}
    >
      <Text
        style={[
          s.smallMedium,
          { color: active ? c.accent : c.muted },
        ]}
      >
        {label}
      </Text>
    </Pressable>
  );
}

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

const TOOLBAR_DELIVERY_OPTIONS = [
  { key: 'mentions', label: 'Mentions' },
  { key: 'silent', label: 'Silent' },
  { key: 'suppressEmbeds', label: 'Suppress Embeds' },
];

export function Settings({ cfg, save, navigation, onBackHome }) {
  const [d, setD] = useState(() => buildSettingsState(cfg));

  const persistUpdate = (updater, animate = false) => {
    if (animate) easeLayout();
    setD((prev) => {
      const rawNext = typeof updater === 'function' ? updater(prev) : { ...prev, ...updater };
      const cleaned = {
        ...rawNext,
        split: { ...DEFAULT_SPLIT, ...(rawNext.split || {}), maxParts: MAX_SPLIT_PARTS },
        suggestionTypes: { ...DEFAULT_SUGGESTION_TYPES, ...(rawNext.suggestionTypes || {}) },
        toolbarButtons: { ...DEFAULT_TOOLBAR_BUTTONS, ...(rawNext.toolbarButtons || {}) },
        deliveryOptions: { ...DEFAULT_DELIVERY_OPTIONS, ...(rawNext.deliveryOptions || {}) },
      };
      save?.(cleaned, { silent: true });
      return cleaned;
    });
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
    s.card,
    {
      borderWidth: 1,
      borderColor: c.border,
      paddingVertical: 4,
      marginBottom: 12,
    },
  ];

  const rowStyle = {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 10,
    gap: 12,
  };

  const sugEnabled = d.suggestionsEnabled !== false;
  const toolbarOptionsEnabled =
    d.toolbarEnabled !== false && d.deliveryOptionsEnabled !== false;
  const splitOn = d.split?.enabled !== false;

  return (
    <View style={{ flex: 1 }}>
      <View
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'space-between',
          paddingHorizontal: 18,
          paddingTop: 18,
          paddingBottom: 12,
        }}
      >
        <Pressable
          onPress={handleBack}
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
        <Text style={s.title}>Settings</Text>
        <View style={{ width: 64 }} />
      </View>

      <FocusScrollView
        style={{ flex: 1 }}
        contentContainerStyle={{ paddingHorizontal: 18, paddingBottom: 42 }}
      >
        {/* 1. Autocomplete */}
        <View style={cardStyle}>
          <View style={rowStyle}>
            <Text style={s.medium}>Autocomplete</Text>
            <Switch
              value={sugEnabled}
              onValueChange={(v) => persistUpdate({ suggestionsEnabled: v }, true)}
              trackColor={{ false: c.border, true: c.accent }}
            />
          </View>
          {sugEnabled ? (
            <View>
              <View style={s.divider} />
              <View style={{ paddingVertical: 10 }}>
                <Text style={[s.muted, { marginBottom: 8 }]}>Triggers</Text>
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
            <Text style={s.medium}>Toolbar Options</Text>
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
              trackColor={{ false: c.border, true: c.accent }}
            />
          </View>
          {toolbarOptionsEnabled ? (
            <View>
              <View style={s.divider} />
              <View style={{ paddingVertical: 10, gap: 12 }}>
                <View>
                  <Text style={[s.muted, { marginBottom: 8 }]}>Formatting</Text>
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
                  <Text style={[s.muted, { marginBottom: 8 }]}>Delivery</Text>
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

        {/* 3. Auto-Split Long Messages */}
        <View style={cardStyle}>
          <View style={rowStyle}>
            <Text style={s.medium}>Auto-Split Long Messages</Text>
            <Switch
              value={splitOn}
              onValueChange={(v) =>
                persistUpdate((prev) => ({
                  ...prev,
                  split: { ...prev.split, enabled: v },
                }), true)
              }
              trackColor={{ false: c.border, true: c.accent }}
            />
          </View>
          {splitOn ? (
            <View>
              <View style={s.divider} />
              <View style={{ paddingVertical: 10, gap: 12 }}>
                <View>
                  <Text style={[s.muted, { marginBottom: 8 }]}>Split By</Text>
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
                  <Text style={[s.muted, { marginBottom: 8 }]}>Part Indicators</Text>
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
            <Text style={s.medium}>Image Compression</Text>
            <Switch
              value={d.compressPhotos !== false}
              onValueChange={(v) => persistUpdate({ compressPhotos: v })}
              trackColor={{ false: c.border, true: c.accent }}
            />
          </View>
        </View>
      </FocusScrollView>
    </View>
  );
}
