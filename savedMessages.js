import { useState } from 'react';
import { View, Text, TextInput } from 'react-native';
import {
  Button,
  FocusScrollView,
  ScreenHeader,
  useTheme,
  BTN_HEIGHT,
} from './ui';

export function SavedMessagesWindow({ items, onUse, onDelete, onBack }) {
  const { colors, styles } = useTheme();
  const [search, setSearch] = useState('');
  const q = search.trim().toLowerCase();
  const filtered = q
    ? (items || []).filter(
        (x) =>
          (x.title || '').toLowerCase().includes(q) ||
          (x.snippet || '').toLowerCase().includes(q)
      )
    : items || [];

  return (
    <View style={{ flex: 1 }}>
      <ScreenHeader title="Saved Messages" onBack={onBack} />

      <FocusScrollView
        style={{ flex: 1 }}
        contentContainerStyle={{ paddingHorizontal: 18, paddingBottom: 42 }}
      >
        <TextInput
          value={search}
          onChangeText={setSearch}
          placeholder="Search saved messages..."
          placeholderTextColor={colors.muted}
          style={[styles.input, { height: BTN_HEIGHT, paddingVertical: 0 }]}
        />

        {filtered.length === 0 ? (
          <View style={styles.card}>
            <Text style={[styles.muted, { textAlign: 'center', paddingVertical: 16, marginBottom: 0 }]}>
              No saved messages yet. Tap Save inside New Message to store reusable drafts or
              templates.
            </Text>
          </View>
        ) : (
          filtered.map((item) => (
            <View key={item.id} style={styles.card}>
              <View
                style={{ flexDirection: 'row', justifyContent: 'space-between', marginBottom: 4 }}
              >
                <Text numberOfLines={1} style={[styles.medium, { flex: 1 }]}>
                  {item.title || 'Untitled Message'}
                </Text>
                <Text style={[styles.smallMedium, { color: colors.accent }]}>{item.type || 'Plain'}</Text>
              </View>
              <Text numberOfLines={2} style={[styles.muted, { marginBottom: 10 }]}>
                {item.snippet || '(No text content)'}
              </Text>
              <View style={{ flexDirection: 'row', gap: 10 }}>
                <View style={{ flex: 1 }}>
                  <Button title="Load" icon="edit-3" onPress={() => onUse(item)} />
                </View>
                <View style={{ flex: 1 }}>
                  <Button
                    danger
                    title="Delete"
                    icon="trash-2"
                    onPress={() => onDelete(item.id)}
                  />
                </View>
              </View>
            </View>
          ))
        )}
      </FocusScrollView>
    </View>
  );
}
