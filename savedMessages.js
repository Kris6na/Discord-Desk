import { useState } from 'react';
import { View, Text, TextInput, Keyboard } from 'react-native';
import * as DocumentPicker from 'expo-document-picker';
import * as FileSystem from 'expo-file-system/legacy';
import {
  Button,
  Field,
  IconButton,
  ActionSheetMenu,
  CenterModal,
  FocusScrollView,
  ScreenHeader,
  useTheme,
  BTN_HEIGHT,
  showAlert,
  showToast,
} from './ui';
import { exportJsonFile } from './jsonEditor';

export function SavedMessagesWindow({
  items,
  onUse,
  onDelete,
  onRename,
  onDuplicate,
  onImport,
  onClearAll,
  onBack,
}) {
  const { colors, styles } = useTheme();
  const [search, setSearch] = useState('');
  const [headerMenuOpen, setHeaderMenuOpen] = useState(false);
  const [selectedItem, setSelectedItem] = useState(null);
  const [renameTarget, setRenameTarget] = useState(null);
  const [renameDraft, setRenameDraft] = useState('');

  const q = search.trim().toLowerCase();
  const filtered = q
    ? (items || []).filter(
        (x) =>
          (x.title || '').toLowerCase().includes(q) ||
          (x.snippet || '').toLowerCase().includes(q)
      )
    : items || [];

  const handleExportList = async (listToExport, fileName = 'discord-desk-templates') => {
    if (!listToExport || !listToExport.length) return;
    try {
      const payload = JSON.stringify(
        {
          app: 'discord-desk',
          version: 1,
          exportedAt: new Date().toISOString(),
          items: listToExport,
        },
        null,
        2
      );
      const saved = await exportJsonFile(fileName, payload);
      if (typeof saved === 'string') {
        showToast('Exported', `Saved ${saved}.`, 'success');
      }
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

  const confirmDeleteItem = (item) => {
    showAlert(
      'Delete saved message?',
      `Remove "${item.title || 'Untitled Message'}" from Saved Messages?`,
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Delete', style: 'destructive', onPress: () => onDelete(item.id) },
      ]
    );
  };

  const confirmClearAll = () => {
    if (!items || !items.length || !onClearAll) return;
    showAlert(
      'Clear all saved messages?',
      `This removes all ${items.length} saved drafts and templates from this device.`,
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Clear All', style: 'destructive', onPress: onClearAll },
      ]
    );
  };

  const submitRename = async () => {
    if (!renameTarget || !onRename) return;
    const clean = renameDraft.trim();
    if (!clean) {
      showAlert('Title Required', 'Enter a title for this saved message.');
      return;
    }
    const targetId = renameTarget.id;
    setRenameTarget(null);
    setRenameDraft('');
    await onRename(targetId, clean);
  };

  const headerMoreButton = (
    <IconButton
      compact
      icon="more-horizontal"
      accessibilityLabel="Saved messages actions"
      onPress={() => {
        Keyboard.dismiss();
        setHeaderMenuOpen(true);
      }}
    />
  );

  return (
    <View style={{ flex: 1 }}>
      <ScreenHeader title="Saved Messages" onBack={onBack} right={headerMoreButton} />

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
              <View style={{ flexDirection: 'row', gap: 8, alignItems: 'center' }}>
                <View style={{ flex: 1 }}>
                  <Button compact title="Load" icon="edit-3" onPress={() => onUse(item)} />
                </View>
                <IconButton
                  compact
                  icon="more-horizontal"
                  accessibilityLabel={`More options for ${item.title || 'saved message'}`}
                  onPress={() => setSelectedItem(item)}
                />
              </View>
            </View>
          ))
        )}
      </FocusScrollView>

      <ActionSheetMenu
        visible={headerMenuOpen}
        title="Saved Messages"
        onClose={() => setHeaderMenuOpen(false)}
        actions={[
          {
            key: 'export-all',
            icon: 'upload',
            label: 'Export all as .json',
            disabled: !items || items.length === 0,
            onPress: () => handleExportList(items, 'discord-desk-templates'),
          },
          {
            key: 'import',
            icon: 'download',
            label: 'Import .json backup',
            onPress: handleImport,
          },
          onClearAll
            ? {
                key: 'clear-all',
                icon: 'trash-2',
                label: 'Clear all saved',
                tone: 'danger',
                disabled: !items || items.length === 0,
                onPress: confirmClearAll,
              }
            : null,
        ]}
      />

      <ActionSheetMenu
        visible={!!selectedItem}
        title={selectedItem?.title || 'Saved Message'}
        subtitle={selectedItem?.type || 'Plain'}
        onClose={() => setSelectedItem(null)}
        actions={
          selectedItem
            ? [
                {
                  key: 'load',
                  icon: 'edit-3',
                  label: 'Load into Composer',
                  onPress: () => onUse(selectedItem),
                },
                onRename
                  ? {
                      key: 'rename',
                      icon: 'edit-2',
                      label: 'Rename',
                      onPress: () => {
                        setRenameTarget(selectedItem);
                        setRenameDraft(selectedItem.title || '');
                      },
                    }
                  : null,
                onDuplicate
                  ? {
                      key: 'duplicate',
                      icon: 'copy',
                      label: 'Duplicate',
                      onPress: () => onDuplicate(selectedItem),
                    }
                  : null,
                {
                  key: 'export-one',
                  icon: 'upload',
                  label: 'Export as .json',
                  onPress: () => {
                    const slug = (selectedItem.title || 'template')
                      .toLowerCase()
                      .replace(/[^a-z0-9]+/g, '-')
                      .replace(/^-|-$/g, '')
                      .slice(0, 32);
                    handleExportList([selectedItem], `discord-desk-${slug || 'template'}`);
                  },
                },
                {
                  key: 'delete',
                  icon: 'trash-2',
                  label: 'Delete',
                  tone: 'danger',
                  onPress: () => confirmDeleteItem(selectedItem),
                },
              ]
            : []
        }
      />

      <CenterModal
        visible={!!renameTarget}
        onClose={() => setRenameTarget(null)}
        padding={20}
      >
        <View style={styles.card}>
          <Text style={[styles.title, { marginBottom: 10 }]}>Rename Saved Message</Text>
          <Field
            label="Title"
            value={renameDraft}
            onChangeText={setRenameDraft}
            placeholder="Enter new title"
          />
          <View style={{ flexDirection: 'row', gap: 8, marginTop: 4 }}>
            <View style={{ flex: 1 }}>
              <Button compact quiet title="Cancel" onPress={() => setRenameTarget(null)} />
            </View>
            <View style={{ flex: 1 }}>
              <Button
                compact
                title="Save"
                disabled={!renameDraft.trim()}
                onPress={submitRename}
              />
            </View>
          </View>
        </View>
      </CenterModal>
    </View>
  );
}
