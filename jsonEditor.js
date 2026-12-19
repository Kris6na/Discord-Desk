import { useState, useMemo } from 'react';
import { Text, View, TextInput, Share, Keyboard, Platform } from 'react-native';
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

const JSON_TOKEN_RE =
  /("(?:\\.|[^"\\])*"(?:\s*:)?|\b(?:true|false|null)\b|-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?|[{}\[\],:])/g;

function highlightJson(text, isDark) {
  if (!text) return null;
  const palette = isDark
    ? {
        key: '#7DD3FC',
        string: '#86EFAC',
        number: '#FDBA74',
        literal: '#C4B5FD',
        punct: '#9AA6B8',
      }
    : {
        key: '#0369A1',
        string: '#15803D',
        number: '#C2410C',
        literal: '#6D28D9',
        punct: '#64748B',
      };

  const spans = [];
  let lastIndex = 0;
  let match;
  JSON_TOKEN_RE.lastIndex = 0;

  while ((match = JSON_TOKEN_RE.exec(text)) !== null) {
    const idx = match.index;
    const token = match[0];
    if (idx > lastIndex) {
      spans.push(text.slice(lastIndex, idx));
    }

    if (token[0] === '"') {
      if (token.endsWith(':')) {
        const quoteEnd = token.lastIndexOf('"') + 1;
        spans.push(
          <Text key={`k-${idx}`} style={{ color: palette.key }}>
            {token.slice(0, quoteEnd)}
          </Text>
        );
        spans.push(
          <Text key={`c-${idx}`} style={{ color: palette.punct }}>
            {token.slice(quoteEnd)}
          </Text>
        );
      } else {
        spans.push(
          <Text key={`s-${idx}`} style={{ color: palette.string }}>
            {token}
          </Text>
        );
      }
    } else if (token === 'true' || token === 'false' || token === 'null') {
      spans.push(
        <Text key={`l-${idx}`} style={{ color: palette.literal }}>
          {token}
        </Text>
      );
    } else if (/^[{}\[\],:]$/.test(token)) {
      spans.push(
        <Text key={`p-${idx}`} style={{ color: palette.punct }}>
          {token}
        </Text>
      );
    } else {
      spans.push(
        <Text key={`n-${idx}`} style={{ color: palette.number }}>
          {token}
        </Text>
      );
    }

    lastIndex = idx + token.length;
  }

  if (lastIndex < text.length) {
    spans.push(text.slice(lastIndex));
  }

  return <Text>{spans}</Text>;
}

export function useJsonEditor({
  editing,
  canReply = false,
  setType,
  setF,
  setMentions,
  setReplyOpen,
  setThreadModeOpen,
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

  const parsedJson = useMemo(() => {
    if (!jsonText.trim()) return { valid: false, modeTag: '' };
    try {
      const obj = JSON.parse(jsonText);
      const first = Array.isArray(obj?.messages)
        ? obj.messages[0]?.data || obj.messages[0]
        : Array.isArray(obj)
        ? obj[0]
        : obj;
      let modeTag = '';
      if (first && typeof first === 'object') {
        if ('parent_message_link' in first || first.thread?.parent_message_link !== undefined) {
          modeTag = 'Thread';
        } else if ('message_reference' in first || 'reply_to' in first) {
          modeTag = 'Reply';
        }
      }
      return { valid: true, modeTag };
    } catch {
      return { valid: false, modeTag: '' };
    }
  }, [jsonText]);

  const jsonValid = parsedJson.valid;
  const jsonModeTag = parsedJson.modeTag;
  const jsonDirty = Boolean(jsonBaseline && jsonText !== jsonBaseline);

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
            'Components V2 messages cannot be changed to Plain/Embed while editing.',
            'error'
          );
          return;
        }
        if (!wasV2 && converted.type === 'Components') {
          showToast(
            'Could not change mode',
            'Existing messages cannot be converted to Components V2 while editing.',
            'error'
          );
          return;
        }
      }

      const hasThreadField =
        'parent_message_link' in first ||
        (first.thread && typeof first.thread === 'object');
      const hasReplyField =
        'message_reference' in first || 'reply_to' in first;

      setType(converted.type);
      setF((old) => ({
        ...old,
        ...converted.f,
        embeds: converted.f.embeds || [],
        blocks: converted.f.blocks || [],
        replyTo: canReply && !hasThreadField && hasReplyField ? converted.f.replyTo || '' : '',
        parentLink: canReply && hasThreadField ? converted.f.parentLink || '' : '',
        threadName:
          hasThreadField || converted.f.threadName
            ? converted.f.threadName || ''
            : old.threadName || '',
      }));

      if (canReply) {
        if (hasThreadField) {
          setThreadModeOpen?.(true);
          setReplyOpen?.(false);
        } else if (hasReplyField) {
          setReplyOpen?.(true);
          setThreadModeOpen?.(false);
        } else {
          setReplyOpen?.(false);
          setThreadModeOpen?.(false);
        }
      }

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
      const MAX_IMPORT_BYTES = 5 * 1024 * 1024;
      if (typeof asset.size === 'number' && asset.size > MAX_IMPORT_BYTES) {
        showToast('File too large', 'Select a JSON file under 5 MB.', 'error');
        return;
      }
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
        showToast(
          'Could not import',
          e?.message || 'Could not read the selected JSON file.',
          'error'
        );
      }
    }
  };

  return {
    jsonText,
    jsonUndoStack,
    jsonRedoStack,
    jsonValid,
    jsonDirty,
    jsonModeTag,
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
  jsonModeTag = '',
  onChange,
  onUndo,
  onRedo,
  onApply,
  onCancel,
  onExport,
  onImport,
}) {
  const { colors, styles, isDark } = useTheme();
  const hasText = Boolean((jsonText || '').trim());
  const highlighted = useMemo(() => highlightJson(jsonText, isDark), [jsonText, isDark]);

  return (
    <View>
      <View
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 8,
          marginBottom: 10,
        }}
      >
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flexShrink: 1 }}>
          <Text style={styles.medium}>JSON</Text>
          <View
            style={{
              paddingHorizontal: 9,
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
          {jsonValid && jsonModeTag ? (
            <View
              style={{
                paddingHorizontal: 9,
                paddingVertical: 3,
                borderRadius: RADIUS.pill,
                backgroundColor: colors.cardAlt,
                borderWidth: 1,
                borderColor: colors.border,
              }}
            >
              <Text style={[styles.smallMedium, { color: colors.muted }]}>
                {jsonModeTag}
              </Text>
            </View>
          ) : null}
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
            icon="download"
            accessibilityLabel="Import JSON file"
            onPress={onImport}
          />
          <IconButton
            compact
            icon="upload"
            accessibilityLabel="Export JSON file"
            disabled={!hasText}
            onPress={onExport}
          />
        </View>
      </View>

      <TextInput
        onChangeText={onChange}
        multiline
        autoCapitalize="none"
        autoCorrect={false}
        textAlignVertical="top"
        style={{
          fontFamily: FONT.mono,
          fontSize: SIZE.small,
          lineHeight: 19,
          color: colors.text,
          backgroundColor: colors.card,
          borderWidth: 1,
          borderColor: jsonValid ? colors.border : colors.dangerBorder,
          borderRadius: RADIUS.card,
          padding: 14,
          minHeight: 300,
          marginBottom: 14,
        }}
      >
        {highlighted}
      </TextInput>

      <View style={{ flexDirection: 'row', gap: 10, marginBottom: 16 }}>
        <View style={{ flex: 1 }}>
          <Button quiet title="Cancel" onPress={onCancel} />
        </View>
        <View style={{ flex: 1 }}>
          <Button title="Apply" disabled={!jsonValid} onPress={onApply} />
        </View>
      </View>
    </View>
  );
}
