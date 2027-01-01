import { useState } from 'react';
import { LinkStatus } from './linkCheck';
import { BAD_LINK } from './errors';
import { View, Text, TextInput, Pressable, Keyboard, ScrollView } from 'react-native';
import { Feather } from '@expo/vector-icons';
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
  RADIUS,
  FONT,
  SIZE,
  BTN_HEIGHT,
  showAlert,
  showToast,
} from './ui';
import { parseMessageRef } from './api';
import { exportJsonFile } from './jsonEditor';

export function SavedMessagesWindow({
  items,
  loadingLink = false,
  onUse,
  onDelete,
  onRename,
  onDuplicate,
  onImport,
  onSaveByLink,
  onClearAll,
  onBack,
}) {
  const { colors, styles } = useTheme();
  const [headerMenuOpen, setHeaderMenuOpen] = useState(false);
  const [selectedItem, setSelectedItem] = useState(null);
  const [renameTarget, setRenameTarget] = useState(null);
  const [renameDraft, setRenameDraft] = useState('');
  const [linkModalOpen, setLinkModalOpen] = useState(false);
  const [linkDraft, setLinkDraft] = useState('');
  const [linkError, setLinkError] = useState('');
  const [linkChecking, setLinkChecking] = useState(false);
  const [linkTitleDraft, setLinkTitleDraft] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [importLog, setImportLog] = useState(null);
  const [importing, setImporting] = useState(false);

  const parsedLink = parseMessageRef(linkDraft);
  const linkValid = Boolean(parsedLink?.isLink && parsedLink.channelId && parsedLink.messageId);

  const list = items || [];
  const q = searchQuery.trim().toLowerCase();
  const filteredList = q
    ? list.filter((it) =>
        `${it.title || ''} ${it.snippet || ''} ${it.type || ''}`
          .toLowerCase()
          .includes(q)
      )
    : list;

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
      showToast('Could not export', e?.message || 'Could not export saved messages.', 'error');
    }
  };

  const handleImport = async () => {
    if (!onImport) return;
    const started = Date.now();
    const log = async (text) => {
      const stamp = `${((Date.now() - started) / 1000).toFixed(1)}s`;
      setImportLog((prev) => [...(prev || []), `[${stamp}] ${text}`]);
      // Give the screen a moment to draw before the next step
      await new Promise((done) => setTimeout(done, 50));
    };
    try {
      const res = await DocumentPicker.getDocumentAsync({
        type: ['application/json', 'text/json', 'text/plain', '*/*'],
        copyToCacheDirectory: true,
      });
      if (res.canceled || !res.assets?.length) return;
      const asset = res.assets[0];
      setImporting(true);
      setImportLog([]);
      await log(`Selected ${asset.name || 'file'} (${Math.round((asset.size || 0) / 1024)} KB)`);
      const MAX_IMPORT_BYTES = 5 * 1024 * 1024;
      if (typeof asset.size === 'number' && asset.size > MAX_IMPORT_BYTES) {
        await log('Stopped: file is over 5 MB.');
        showToast('File too large', 'Select a JSON file under 5 MB.', 'error');
        return;
      }
      await log('Reading file...');
      const raw = await FileSystem.readAsStringAsync(asset.uri, {
        encoding: FileSystem.EncodingType.UTF8,
      });
      if (!raw || !raw.trim()) {
        await log('Stopped: file is empty.');
        showToast('Empty file', 'The selected backup file is empty.', 'error');
        return;
      }
      await log('Parsing JSON...');
      const parsed = JSON.parse(raw);
      const list = Array.isArray(parsed)
        ? parsed
        : Array.isArray(parsed?.items)
        ? parsed.items
        : null;
      if (!list || !list.length) {
        await log('Stopped: no saved messages found.');
        showToast('Invalid backup', 'No saved messages found in this file.', 'error');
        return;
      }
      const valid = list.filter(
        (x) => x && typeof x === 'object' && (typeof x.f === 'object' || typeof x.type === 'string')
      );
      if (!valid.length) {
        await log('Stopped: no valid messages found.');
        showToast('Invalid backup', 'No valid saved message templates found in this file.', 'error');
        return;
      }
      for (const [i, item] of valid.entries()) {
        await log(`${i + 1}/${valid.length}: ${item.title || 'Imported Message'} (${item.f?.embeds?.length || 0} embeds)`);
      }
      await log('Saving to device...');
      const saved = await onImport(valid);
      await log(saved === false ? 'Failed: could not save.' : 'Done.');
    } catch (e) {
      await log(`Failed: ${e?.message || 'unknown error'}`);
      if (e instanceof SyntaxError) {
        showToast('Invalid JSON', 'The selected file does not contain valid JSON.', 'error');
      } else {
        showToast('Could not import', e?.message || 'Could not read the selected backup file.', 'error');
      }
    } finally {
      setImporting(false);
    }
  };

  const submitSaveByLink = async () => {
    if (linkChecking || !onSaveByLink) return;
    if (!linkValid) {
      setLinkError(BAD_LINK);
      return;
    }
    setLinkError('');
    setLinkChecking(true);
    const error = await onSaveByLink({
      guildId: parsedLink.guildId,
      channelId: parsedLink.channelId,
      messageId: parsedLink.messageId,
      title: linkTitleDraft.trim(),
    });
    setLinkChecking(false);
    if (error) {
      setLinkError(error);
      return;
    }
    setLinkModalOpen(false);
    setLinkDraft('');
    setLinkTitleDraft('');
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
      'Delete all saved messages?',
      `This removes all ${items.length} saved drafts and templates from this device.`,
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Delete all', style: 'destructive', onPress: onClearAll },
      ]
    );
  };

  const submitRename = async () => {
    if (!renameTarget || !onRename) return;
    const clean = renameDraft.trim();
    if (!clean) {
      showToast('Title required', 'Enter a title for this saved message.', 'error');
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
      disabled={!!loadingLink}
      onPress={() => {
        Keyboard.dismiss();
        setHeaderMenuOpen(true);
      }}
    />
  );

  return (
    <View style={{ flex: 1 }}>
      <ScreenHeader title="Saved Messages" onBack={onBack} right={headerMoreButton} />

      {list.length > 0 ? (
        <View style={{ paddingHorizontal: 18, marginBottom: 10 }}>
          <View
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              gap: 8,
              height: BTN_HEIGHT,
              paddingHorizontal: 12,
              backgroundColor: colors.card,
              borderWidth: 1,
              borderColor: colors.border,
              borderRadius: RADIUS.field,
            }}
          >
            <Feather name="search" size={15} color={colors.muted} />
            <TextInput
              value={searchQuery}
              onChangeText={setSearchQuery}
              placeholder="Search saved messages..."
              placeholderTextColor={colors.muted}
              autoCapitalize="none"
              autoCorrect={false}
              style={{
                flex: 1,
                fontFamily: FONT.regular,
                fontSize: SIZE.body,
                color: colors.text,
                paddingVertical: 0,
              }}
            />
            {searchQuery ? (
              <Pressable
                accessibilityLabel="Clear search"
                onPress={() => setSearchQuery('')}
                hitSlop={6}
                style={{ padding: 4 }}
              >
                <Feather name="x" size={15} color={colors.muted} />
              </Pressable>
            ) : null}
          </View>
        </View>
      ) : null}

      <FocusScrollView
        style={{ flex: 1 }}
        contentContainerStyle={{ paddingHorizontal: 18, paddingBottom: 42 }}
      >
        {filteredList.length === 0 ? (
          <View style={styles.card}>
            <Text style={[styles.muted, { textAlign: 'center', paddingVertical: 16, marginBottom: 0 }]}>
              {q ? 'No matching saved messages.' : 'No saved messages on this device yet.'}
            </Text>
          </View>
        ) : (
          filteredList.map((item) => (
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
                  <Button compact title="Use" icon="edit-3" onPress={() => onUse(item)} />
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
          onSaveByLink
            ? {
                key: 'save-by-link',
                icon: 'link',
                label: 'Add by message link',
                tone: 'accent',
                onPress: () => {
                  setLinkDraft('');
                  setLinkTitleDraft('');
                  setLinkModalOpen(true);
                },
              }
            : null,
          {
            key: 'import',
            icon: 'download',
            label: 'Import JSON file',
            onPress: handleImport,
          },
          {
            key: 'export-all',
            icon: 'upload',
            label: 'Export all as JSON',
            disabled: !items || items.length === 0,
            onPress: () => handleExportList(items, 'discord-desk-templates'),
          },
          onClearAll
            ? {
                key: 'clear-all',
                icon: 'trash-2',
                label: 'Delete all saved messages',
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
                  label: 'Export JSON file',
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

      {/* Save by Message Link Modal */}
      <CenterModal
        visible={linkModalOpen}
        onClose={() => !linkChecking && setLinkModalOpen(false)}
        padding={20}
      >
        <View style={styles.card}>
          <Text style={[styles.title, { marginBottom: 4 }]}>Add by message link</Text>
          <Text style={[styles.muted, { marginBottom: 10 }]}>
            Paste a Discord message link to fetch it and save it as a reusable template.
          </Text>
          <Field
            label="Discord message link"
            value={linkDraft}
            onChangeText={(v) => {
              setLinkDraft(v);
              setLinkError('');
            }}
            editable={!linkChecking}
            autoCapitalize="none"
            autoCorrect={false}
            placeholder="https://discord.com/channels/..."
          />
          <LinkStatus status={linkChecking ? 'checking' : 'idle'} error={linkError} />
          <Field
            label="Title (optional)"
            value={linkTitleDraft}
            onChangeText={setLinkTitleDraft}
            placeholder="Leave blank to auto-name"
          />
          <View style={{ flexDirection: 'row', gap: 8, marginTop: 4 }}>
            <View style={{ flex: 1 }}>
              <Button compact quiet title="Cancel" onPress={() => !linkChecking && setLinkModalOpen(false)} />
            </View>
            <View style={{ flex: 1 }}>
              <Button
                compact
                title="Add"
                icon="plus"
                disabled={!linkDraft.trim() || linkChecking || !!loadingLink}
                onPress={submitSaveByLink}
              />
            </View>
          </View>
        </View>
      </CenterModal>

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

      {/* Import log */}
      <CenterModal
        visible={!!importLog}
        onClose={() => !importing && setImportLog(null)}
        padding={18}
      >
        <View
          style={{
            backgroundColor: colors.card,
            borderRadius: 16,
            borderWidth: 1,
            borderColor: colors.border,
            padding: 16,
          }}
        >
          <Text style={[styles.title, { marginBottom: 12 }]}>
            {importing ? 'Importing...' : 'Import log'}
          </Text>
          <ScrollView style={{ maxHeight: 320, marginBottom: 12 }}>
            {(importLog || []).map((line, i) => (
              <Text key={i} selectable style={{ color: colors.text, fontSize: 12, marginBottom: 4 }}>
                {line}
              </Text>
            ))}
          </ScrollView>
          <Button compact title="Close" disabled={importing} onPress={() => setImportLog(null)} />
        </View>
      </CenterModal>
    </View>
  );
}
