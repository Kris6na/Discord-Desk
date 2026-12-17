import { useState, useMemo } from 'react';
import { Text, View, TextInput, Share, Keyboard, Platform } from 'react-native';
import * as DocumentPicker from 'expo-document-picker';
import * as FileSystem from 'expo-file-system/legacy';
import * as Clipboard from 'expo-clipboard';
import {
  Button,
  IconButton,
  ActionSheetMenu,
  useTheme,
  RADIUS,
  FONT,
  SIZE,
  showAlert,
  showToast,
} from './ui';
import { fromMessage, parseDiscohookJson } from './load';

export async function exportJsonFile(baseName, jsonString) {
  if (Platform.OS === 'android' && FileSystem.StorageAccessFramework) {
    const perms =
      await FileSystem.StorageAccessFramework.requestDirectoryPermissionsAsync();
    if (!perms.granted) return false;
    const cleanName = String(baseName || 'discord-desk').replace(/\.json$/i, '');
    const fileUri = await FileSystem.StorageAccessFramework.createFileAsync(
      perms.directoryUri,
      cleanName,
      'application/json'
    );
    await FileSystem.writeAsStringAsync(fileUri, jsonString, {
      encoding: FileSystem.EncodingType.UTF8,
    });
    return `${cleanName}.json`;
  }
  await Share.share({ message: jsonString });
  return true;
}

export function useJsonEditor({
  editing,
  setType,
  setF,
  setMentions,
  setMode,
  setSlideDir,
}) {
  const [jsonText, setJsonText] = useState('');
  const [jsonUndoStack, setJsonUndoStack] = useState([]);
  const [jsonRedoStack, setJsonRedoStack] = useState([]);
  const [jsonBaseline, setJsonBaseline] = useState('');

  const resetJson = () => {
    setJsonText('');
    setJsonUndoStack([]);
    setJsonRedoStack([]);
    setJsonBaseline('');
  };

  const enterJsonMode = (payloadObject, dir = 1) => {
    const formatted = JSON.stringify(payloadObject, null, 2);
    setJsonText(formatted);
    setJsonBaseline(formatted);
    setJsonUndoStack([]);
    setJsonRedoStack([]);
    setSlideDir(dir);
    setMode('JSON');
  };

  const handleJsonChange = (nextText) => {
    setJsonUndoStack((prev) => [...prev.slice(-39), jsonText]);
    setJsonRedoStack([]);
    setJsonText(nextText);
  };

  const handleJsonUndo = () => {
    if (!jsonUndoStack.length) return;
    const prev = jsonUndoStack[jsonUndoStack.length - 1];
    setJsonRedoStack((r) => [...r, jsonText]);
    setJsonUndoStack((u) => u.slice(0, -1));
    setJsonText(prev);
  };

  const handleJsonRedo = () => {
    if (!jsonRedoStack.length) return;
    const next = jsonRedoStack[jsonRedoStack.length - 1];
    setJsonUndoStack((u) => [...u, jsonText]);
    setJsonRedoStack((r) => r.slice(0, -1));
    setJsonText(next);
  };

  const jsonValid = useMemo(() => {
    if (!jsonText.trim()) return false;
    try {
      JSON.parse(jsonText);
      return true;
    } catch {
      return false;
    }
  }, [jsonText]);

  const applyJson = () => {
    try {
      const listParsed = parseDiscohookJson(jsonText);
      const first = listParsed[0];
      const converted = fromMessage(first);
      if (editing) {
        const wasV2 = editing.parsedType === 'Components';
        if (wasV2 && converted.type !== 'Components') {
          showToast(
            'Could not change mode',
            'Components V2 messages cannot be changed to Plain/Embed while editing.', 'error'
          );
          return;
        }
        if (!wasV2 && converted.type === 'Components') {
          showToast(
            'Could not change mode',
            'Existing messages cannot be converted to Components V2 while editing.', 'error'
          );
          return;
        }
      }
      setType(converted.type);
      setF((old) => ({
        ...old,
        ...converted.f,
        embeds: converted.f.embeds || [],
        blocks: converted.f.blocks || [],
      }));
      if (first.allowed_mentions && Array.isArray(first.allowed_mentions.parse)) {
        setMentions(first.allowed_mentions.parse.length > 0);
      }
      setJsonBaseline(jsonText);
      setJsonUndoStack([]);
      setJsonRedoStack([]);
      setSlideDir(-1);
      setMode('Normal');
      showToast('JSON applied', 'Message fields updated from JSON.', 'success');
    } catch (e) {
      showToast('Invalid JSON', e.message, 'error');
    }
  };

  const handleJsonApply = () => {
    let count = 1;
    try {
      count = parseDiscohookJson(jsonText).length;
    } catch {}
    if (count < 2) return applyJson();
    showAlert(
      `${count} messages found`,
      'The editor holds one message. Applying keeps only the first.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Keep first only',
          style: 'destructive',
          onPress: () => applyJson(),
        },
      ]
    );
  };

  const handleJsonCancel = () => {
    Keyboard.dismiss();
    setJsonText(jsonBaseline);
    setJsonUndoStack([]);
    setJsonRedoStack([]);
    setSlideDir(-1);
    setMode('Normal');
  };

  const handleJsonExport = async () => {
    if (!jsonText.trim()) return;
    try {
      const saved = await exportJsonFile('discord-desk-message', jsonText);
      if (typeof saved === 'string') {
        showToast('Exported', `Saved ${saved}.`, 'success');
      }
    } catch (e) {
      showToast('Could not export', e?.message || 'Could not export JSON file.', 'error');
    }
  };

  const handleJsonImportFile = async () => {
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
        showToast('Empty file', 'The selected JSON file is empty.', 'error');
        return;
      }
      const parsed = JSON.parse(raw);
      const formatted = JSON.stringify(parsed, null, 2);
      handleJsonChange(formatted);
    } catch (e) {
      if (e instanceof SyntaxError) {
        showToast('Invalid JSON', 'The selected file does not contain valid JSON.', 'error');
      } else {
        showToast('Could not import', e?.message || 'Could not read the selected JSON file.', 'error');
      }
    }
  };

  const handleJsonCopy = async () => {
    if (!jsonText.trim()) return;
    await Clipboard.setStringAsync(jsonText);
    showToast('Copied', 'JSON copied to clipboard.', 'success');
  };

  const handleJsonPaste = async () => {
    try {
      const clip = await Clipboard.getStringAsync();
      if (!clip || !clip.trim()) {
        showToast('Clipboard empty', 'Copy JSON text first.', 'info');
        return;
      }
      let next = clip;
      try {
        next = JSON.stringify(JSON.parse(clip), null, 2);
      } catch {}
      handleJsonChange(next);
      showToast('Pasted', 'Clipboard content inserted.', 'success');
    } catch (e) {
      showToast('Could not paste', e?.message || 'Could not read clipboard.', 'error');
    }
  };

  const handleJsonClear = () => {
    if (!jsonText) return;
    handleJsonChange('');
  };

  return {
    jsonText,
    jsonUndoStack,
    jsonRedoStack,
    jsonValid,
    resetJson,
    enterJsonMode,
    handleJsonChange,
    handleJsonUndo,
    handleJsonRedo,
    handleJsonApply,
    handleJsonCancel,
    handleJsonExport,
    handleJsonImportFile,
    handleJsonCopy,
    handleJsonPaste,
    handleJsonClear,
  };
}

export function JsonEditorPane({
  jsonText,
  jsonUndoStack,
  jsonRedoStack,
  jsonValid,
  onChange,
  onUndo,
  onRedo,
  onApply,
  onCancel,
  onExport,
  onImport,
  onCopy,
  onPaste,
  onClear,
}) {
  const { colors, styles } = useTheme();
  const [menuOpen, setMenuOpen] = useState(false);
  const hasText = Boolean((jsonText || '').trim());

  return (
    <View>
      <View
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'space-between',
          marginBottom: 10,
        }}
      >
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          <Text style={styles.medium}>JSON Payload</Text>
          <View
            style={{
              paddingHorizontal: 10,
              paddingVertical: 3,
              borderRadius: RADIUS.pill,
              backgroundColor: jsonValid ? colors.accentSoft : colors.dangerBg,
              borderWidth: 1,
              borderColor: jsonValid ? colors.accentBorder : colors.dangerBorder,
            }}
          >
            <Text
              style={[
                styles.smallMedium,
                { color: jsonValid ? colors.accent : colors.dangerText },
              ]}
            >
              {jsonValid ? 'Valid' : 'Syntax error'}
            </Text>
          </View>
        </View>

        <View style={{ flexDirection: 'row', gap: 6 }}>
          <IconButton
            compact
            icon="rotate-ccw"
            accessibilityLabel="Undo JSON edit"
            disabled={!jsonUndoStack.length}
            onPress={onUndo}
          />
          <IconButton
            compact
            icon="rotate-cw"
            accessibilityLabel="Redo JSON edit"
            disabled={!jsonRedoStack.length}
            onPress={onRedo}
          />
          <IconButton
            compact
            icon="more-horizontal"
            accessibilityLabel="More JSON actions"
            onPress={() => {
              Keyboard.dismiss();
              setMenuOpen(true);
            }}
          />
        </View>
      </View>

      <TextInput
        value={jsonText}
        onChangeText={onChange}
        multiline
        autoCapitalize="none"
        autoCorrect={false}
        textAlignVertical="top"
        style={{
          fontFamily: FONT.mono,
          fontSize: SIZE.small,
          color: colors.text,
          backgroundColor: colors.card,
          borderWidth: 1,
          borderColor: jsonValid ? colors.border : colors.dangerBorder,
          borderRadius: RADIUS.card,
          padding: 14,
          minHeight: 300,
          marginBottom: 14,
        }}
      />

      <View style={{ flexDirection: 'row', gap: 10, marginBottom: 16 }}>
        <View style={{ flex: 1 }}>
          <Button quiet title="Cancel" onPress={onCancel} />
        </View>
        <View style={{ flex: 1 }}>
          <Button title="Apply" disabled={!jsonValid} onPress={onApply} />
        </View>
      </View>

      <ActionSheetMenu
        visible={menuOpen}
        title="JSON options"
        onClose={() => setMenuOpen(false)}
        actions={[
          {
            key: 'copy',
            icon: 'copy',
            label: 'Copy JSON',
            disabled: !hasText,
            onPress: onCopy,
          },
          {
            key: 'paste',
            icon: 'clipboard',
            label: 'Paste JSON',
            onPress: onPaste,
          },
          {
            key: 'import',
            icon: 'download',
            label: 'Import JSON file',
            onPress: onImport,
          },
          {
            key: 'export',
            icon: 'upload',
            label: 'Export JSON file',
            disabled: !hasText,
            onPress: onExport,
          },
          {
            key: 'clear',
            icon: 'trash-2',
            label: 'Clear JSON',
            tone: 'danger',
            disabled: !jsonText,
            onPress: onClear,
          },
        ]}
      />
    </View>
  );
}
