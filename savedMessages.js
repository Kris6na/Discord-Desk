import { useState } from 'react';
import { View, Text, TextInput, Share } from 'react-native';
import * as DocumentPicker from 'expo-document-picker';
import * as FileSystem from 'expo-file-system/legacy';
import {
  Button,
  FocusScrollView,
  ScreenHeader,
  useTheme,
  BTN_HEIGHT,
  showAlert,
} from './ui';

export function SavedMessagesWindow({ items, onUse, onDelete, onImport, onBack }) {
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

  const handleExport = async () => {
    if (!items || !items.length) return;
    try {
      const payload = JSON.stringify(
        {
          app: 'discord-desk',
          version: 1,
          exportedAt: new Date().toISOString(),
          items,
        },
        null,
        2
      );
      await Share.share({ message: payload });
    } catch (e) {
      showAlert('Export failed', e?.message || 'Could not export saved messages.');
    }
  };

  const handleImport = async () => {
    if (!onImport) return;
    try {
      const res = await DocumentPicker.getDocumentAsync({
        type: ['application/json', 'text/json', 'text/plain', '*/*'],
        copyToCacheDirectory: true,
      });
      if (res.canceled || !res.assets?.length) return;
      const asset = res.assets[0];
      const raw = await FileSystem.readAsStringAsync(asset.uri, {
        encoding: FileSystem.EncodingType.UTF8,
      });
      if (!raw || !raw.trim()) {
        showAlert('Empty File', 'The selected backup file is empty.');
        return;
      }
      const parsed = JSON.parse(raw);
      const list = Array.isArray(parsed)
        ? parsed
        : Array.isArray(parsed?.items)
        ? parsed.items
        : null;
      if (!list || !list.length) {
        showAlert('Invalid Backup', 'No saved messages found in this file.');
        return;
      }
      const valid = list.filter(
        (x) => x && typeof x === 'object' && (typeof x.f === 'object' || typeof x.type === 'string')
      );
      if (!valid.length) {
        showAlert('Invalid Backup', 'No valid saved message templates found in this file.');
        return;
      }
      await onImport(valid);
    } catch (e) {
      if (e instanceof SyntaxError) {
        showAlert('Invalid JSON', 'The selected file does not contain valid JSON.');
      } else {
        showAlert('Import failed', e?.message || 'Could not read the selected backup file.');
      }
    }
  };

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

        <View style={{ flexDirection: 'row', gap: 8, marginBottom: 12 }}>
          <View style={{ flex: 1 }}>
            <Button
              compact
              quiet
              icon="upload"
              title="Export Backup"
              disabled={!items || items.length === 0}
              onPress={handleExport}
              style={{ paddingHorizontal: 8 }}
            />
          </View>
          <View style={{ flex: 1 }}>
            <Button
              compact
              quiet
              icon="download"
              title="Import Backup"
              onPress={handleImport}
              style={{ paddingHorizontal: 8 }}
            />
          </View>
        </View>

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
