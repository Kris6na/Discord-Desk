import { useState, useMemo } from 'react';
import { Text, View, TextInput, Share, Keyboard } from 'react-native';
import * as DocumentPicker from 'expo-document-picker';
import * as FileSystem from 'expo-file-system/legacy';
import {
  Button,
  IconButton,
  useTheme,
  RADIUS,
  FONT,
  SIZE,
  showAlert,
} from './ui';
import { fromMessage, parseDiscohookJson } from './load';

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
          showAlert(
            'Cannot change mode',
            'Components V2 messages cannot be changed to Plain/Embed while editing.'
          );
          return;
        }
        if (!wasV2 && converted.type === 'Components') {
          showAlert(
            'Cannot change mode',
            'Existing messages cannot be converted to Components V2 while editing.'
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
      showAlert('JSON Applied', 'Message fields updated from JSON.');
    } catch (e) {
      showAlert('Invalid JSON', e.message);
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
    try {
      await Share.share({ message: jsonText });
    } catch (e) {
      showAlert('Export failed', e.message);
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
        showAlert('Empty File', 'The selected JSON file is empty.');
        return;
      }
      const parsed = JSON.parse(raw);
      const formatted = JSON.stringify(parsed, null, 2);
      handleJsonChange(formatted);
    } catch (e) {
      if (e instanceof SyntaxError) {
        showAlert('Invalid JSON', 'The selected file does not contain valid JSON.');
      } else {
        showAlert('Import failed', e?.message || 'Could not read the selected JSON file.');
      }
    }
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
}) {
  const { colors, styles } = useTheme();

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

        <View style={{ flexDirection: 'row', gap: 8 }}>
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

      <View style={{ flexDirection: 'row', gap: 8, marginBottom: 16 }}>
        <View style={{ flex: 1 }}>
          <Button
            compact
            quiet
            title="Import"
            onPress={onImport}
            style={{ paddingHorizontal: 6 }}
          />
        </View>
        <View style={{ flex: 1 }}>
          <Button
            compact
            quiet
            title="Export"
            onPress={onExport}
            style={{ paddingHorizontal: 6 }}
          />
        </View>
        <View style={{ flex: 1 }}>
          <Button
            compact
            title="Apply"
            disabled={!jsonValid}
            onPress={onApply}
            style={{ paddingHorizontal: 6 }}
          />
        </View>
        <View style={{ flex: 1 }}>
          <Button
            compact
            quiet
            title="Cancel"
            onPress={onCancel}
            style={{ paddingHorizontal: 6 }}
          />
        </View>
      </View>
    </View>
  );
}
