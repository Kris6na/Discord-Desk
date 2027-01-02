import { useState, useMemo, useRef, useEffect } from 'react';
import { Text, View, TextInput, Pressable, Share, Keyboard, Platform } from 'react-native';
import * as DocumentPicker from 'expo-document-picker';
import * as FileSystem from 'expo-file-system/legacy';
import * as Clipboard from 'expo-clipboard';
import {
  Button,
  IconButton,
  Pill,
  useTheme,
  RADIUS,
  FONT,
  SIZE,
  showAlert,
  showToast,
} from './ui';
import { fromMessage, parseDiscohookJson } from './load';
import { parseJsonLenient, readMessages } from './importJson';
import { useImportLog } from './importLog';

const MAX_EDITOR_CHARS = 200000;
const LARGE_JSON_THRESHOLD = 4000;
const PREVIEW_MAX_CHARS = 650;
const PREVIEW_MAX_LINES = 12;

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

function detectModeTag(obj) {
  const first = Array.isArray(obj?.messages)
    ? obj.messages[0]?.data || obj.messages[0]
    : Array.isArray(obj)
    ? obj[0]
    : obj;
  if (first && typeof first === 'object') {
    if ('parent_message_link' in first || first.thread?.parent_message_link !== undefined) {
      return 'Thread';
    }
    if ('message_reference' in first || 'reply_to' in first) {
      return 'Reply';
    }
  }
  return '';
}

function buildJsonSections(obj) {
  if (!obj || typeof obj !== 'object') return [];
  if (Array.isArray(obj.messages)) {
    return obj.messages.map((entry, idx) => {
      const data = entry?.data || entry;
      const hint = data?.embeds?.[0]?.title || (data?.content || '').slice(0, 40);
      return {
        key: `dmsg-${idx}`,
        kind: 'discohookMsg',
        index: idx,
        label: `Message ${idx + 1}${hint ? ` — ${hint}` : ''}`,
        data,
        wrapped: Boolean(entry && typeof entry === 'object' && 'data' in entry),
      };
    });
  }
  if (Array.isArray(obj)) {
    return obj.map((data, idx) => {
      const hint = data?.embeds?.[0]?.title || (data?.content || '').slice(0, 40);
      return {
        key: `amsg-${idx}`,
        kind: 'arrayMsg',
        index: idx,
        label: `Message ${idx + 1}${hint ? ` — ${hint}` : ''}`,
        data,
      };
    });
  }

  const sections = [];
  const meta = {};
  for (const [k, v] of Object.entries(obj)) {
    if (k !== 'embeds' && k !== 'components') {
      meta[k] = v;
    }
  }
  if (Object.keys(meta).length > 0 || (!obj.embeds?.length && !obj.components?.length)) {
    const len = typeof meta.content === 'string' ? meta.content.length : 0;
    sections.push({
      key: 'meta',
      kind: 'meta',
      index: 0,
      label: len > 0 ? `Message & Options (${len.toLocaleString()} chars)` : 'Message & Options',
      data: meta,
    });
  }
  if (Array.isArray(obj.embeds)) {
    obj.embeds.forEach((emb, idx) => {
      const hint = emb?.title || emb?.author?.name || '';
      sections.push({
        key: `embed-${idx}`,
        kind: 'embed',
        index: idx,
        label: `Embed ${idx + 1}${hint ? ` — ${hint}` : ''}`,
        data: emb,
      });
    });
  }
  if (Array.isArray(obj.components)) {
    obj.components.forEach((comp, idx) => {
      sections.push({
        key: `comp-${idx}`,
        kind: 'component',
        index: idx,
        label: `Component ${idx + 1}`,
        data: comp,
      });
    });
  }
  return sections;
}

function mergeEditedSection(rootObj, section, editedValue) {
  if (section.kind === 'discohookMsg') {
    const nextMessages = [...rootObj.messages];
    const orig = nextMessages[section.index];
    nextMessages[section.index] = section.wrapped
      ? { ...orig, data: editedValue }
      : editedValue;
    return { ...rootObj, messages: nextMessages };
  }
  if (section.kind === 'arrayMsg') {
    const nextArr = [...rootObj];
    nextArr[section.index] = editedValue;
    return nextArr;
  }
  if (section.kind === 'embed') {
    const nextEmbeds = [...(rootObj.embeds || [])];
    nextEmbeds[section.index] = editedValue;
    return { ...rootObj, embeds: nextEmbeds };
  }
  if (section.kind === 'component') {
    const nextComps = [...(rootObj.components || [])];
    nextComps[section.index] = editedValue;
    return { ...rootObj, components: nextComps };
  }
  // meta section: preserve embeds and components unless user explicitly included them
  const next = { ...editedValue };
  if (Array.isArray(rootObj.embeds) && !('embeds' in editedValue)) {
    next.embeds = rootObj.embeds;
  }
  if (Array.isArray(rootObj.components) && !('components' in editedValue)) {
    next.components = rootObj.components;
  }
  return next;
}

function formatSectionPreview(data) {
  const full = JSON.stringify(data, null, 2) || '';
  const lines = full.split('\n');
  const slicedLines = lines.slice(0, PREVIEW_MAX_LINES).join('\n');
  const truncatedByLines = lines.length > PREVIEW_MAX_LINES;
  const truncatedByChars = slicedLines.length > PREVIEW_MAX_CHARS;
  const text = truncatedByChars
    ? slicedLines.slice(0, PREVIEW_MAX_CHARS)
    : slicedLines;
  return {
    text,
    truncated: truncatedByLines || truncatedByChars,
    totalChars: full.length,
  };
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
  const parsedCacheRef = useRef({ text: '', obj: null });

  const resetJson = () => {
    parsedCacheRef.current = { text: '', obj: null };
    setJsonText('');
    setJsonUndoStack([]);
    setJsonRedoStack([]);
    setJsonBaseline('');
  };

  const enterJsonMode = (payloadObject, dir = 1) => {
    const formatted = JSON.stringify(payloadObject, null, 2);
    parsedCacheRef.current = { text: formatted, obj: payloadObject };
    setJsonText(formatted);
    setJsonBaseline(formatted);
    setJsonUndoStack([]);
    setJsonRedoStack([]);
    setSlideDir(dir);
    setMode('JSON');
  };

  const handleJsonChange = (nextText) => {
    setJsonUndoStack((prev) => [...prev.slice(jsonText.length > 50000 ? -1 : -39), jsonText]);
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
    if (!jsonText.trim()) return { valid: false, modeTag: '', obj: null };
    if (parsedCacheRef.current.text === jsonText && parsedCacheRef.current.obj) {
      const obj = parsedCacheRef.current.obj;
      return { valid: true, modeTag: detectModeTag(obj), obj };
    }
    try {
      const obj = JSON.parse(jsonText);
      parsedCacheRef.current = { text: jsonText, obj };
      return { valid: true, modeTag: detectModeTag(obj), obj };
    } catch {
      return { valid: false, modeTag: '', obj: null };
    }
  }, [jsonText]);

  const jsonValid = parsedJson.valid;
  const jsonModeTag = parsedJson.modeTag;
  const jsonDirty = Boolean(jsonBaseline && jsonText !== jsonBaseline);

  const applyJson = () => {
    try {
      const listParsed = parseDiscohookJson(jsonText);
      const first = readMessages(listParsed).messages[0] || listParsed[0];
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

  // Show Fix button whenever invalid instead of running a full-document repair scan on every keystroke
  const canFixJson = !parsedJson.valid && Boolean(jsonText.trim());

  const handleJsonFix = () => {
    try {
      const { value, fixes } = parseJsonLenient(jsonText);
      const formatted = JSON.stringify(value, null, 2);
      parsedCacheRef.current = { text: formatted, obj: value };
      handleJsonChange(formatted);
      showToast('JSON fixed', fixes.length ? `${fixes.join(', ')}.` : 'Formatted JSON.', 'success');
    } catch {
      showToast('Could not fix', 'Check for missing brackets, quotes, or commas.', 'error');
    }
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

  const importer = useImportLog();

  const handleJsonImportFile = async () => {
    const { log } = importer;
    try {
      const res = await DocumentPicker.getDocumentAsync({
        type: ['application/json', 'text/json', 'text/plain', '*/*'],
        copyToCacheDirectory: true,
      });
      if (res.canceled || !res.assets?.length) return;
      const asset = res.assets[0];
      importer.start();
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
        showToast('Empty file', 'The selected JSON file is empty.', 'error');
        return;
      }
      await log('Parsing JSON...');
      const { value, fixes } = parseJsonLenient(raw);
      if (fixes.length) await log(`Fixed: ${fixes.join(', ')}.`);
      let finalObj = value;
      let text = JSON.stringify(finalObj, null, 2);
      if (text.length > MAX_EDITOR_CHARS) {
        // The editor only applies one message anyway
        const first = readMessages(value).messages[0];
        finalObj = first ? first.data || first : null;
        text = finalObj ? JSON.stringify(finalObj, null, 2) : '';
        if (!text || text.length > MAX_EDITOR_CHARS) {
          await log('Stopped: too large for the editor.');
          return;
        }
        await log('Loaded first message only.');
      }
      parsedCacheRef.current = { text, obj: finalObj };
      handleJsonChange(text);
      await log('Done.');
    } catch (e) {
      await log(`Failed: ${e?.message || 'unknown error'}`);
      if (e instanceof SyntaxError) {
        showToast('Invalid JSON', 'The selected file does not contain valid JSON.', 'error');
      } else {
        showToast(
          'Could not import',
          e?.message || 'Could not read the selected JSON file.',
          'error'
        );
      }
    } finally {
      importer.finish();
    }
  };

  return {
    jsonText,
    parsedObj: parsedJson.obj,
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
    importer,
    canFixJson,
    handleJsonFix,
  };
}

export function JsonEditorPane({
  jsonText,
  parsedObj = null,
  jsonUndoStack,
  jsonRedoStack,
  jsonValid,
  jsonModeTag = '',
  sectionLimit = Infinity,
  onShowMoreSections,
  onChange,
  onUndo,
  onRedo,
  onApply,
  onCancel,
  onExport,
  onImport,
  canFix = false,
  onFix,
}) {
  const { colors, styles } = useTheme();
  const hasText = Boolean((jsonText || '').trim());
  const isLarge = (jsonText || '').length > LARGE_JSON_THRESHOLD;

  const [preferFull, setPreferFull] = useState(false);
  const [editingKey, setEditingKey] = useState(null);
  const [sectionDraft, setSectionDraft] = useState('');
  const [sectionErr, setSectionErr] = useState('');

  // Reset active section edit if full JSON changes externally (e.g. Undo/Redo/Import)
  useEffect(() => {
    setEditingKey(null);
    setSectionErr('');
  }, [jsonText]);

  const resolvedObj = useMemo(() => {
    if (parsedObj) return parsedObj;
    if (!jsonValid || !hasText) return null;
    try {
      return JSON.parse(jsonText);
    } catch {
      return null;
    }
  }, [parsedObj, jsonValid, hasText, jsonText]);

  const sections = useMemo(
    () => (isLarge && jsonValid && resolvedObj ? buildJsonSections(resolvedObj) : []),
    [isLarge, jsonValid, resolvedObj]
  );

  const useSectionView = isLarge && jsonValid && !preferFull && sections.length > 0;
  const visibleSections =
    sectionLimit < sections.length ? sections.slice(0, sectionLimit) : sections;

  const startEditSection = (sec) => {
    setEditingKey(sec.key);
    setSectionDraft(JSON.stringify(sec.data, null, 2));
    setSectionErr('');
  };

  const commitSectionEdit = (sec) => {
    try {
      const parsed = JSON.parse(sectionDraft);
      if (!parsed || typeof parsed !== 'object') {
        setSectionErr('Section must be a valid JSON object.');
        return;
      }
      const nextRoot = mergeEditedSection(resolvedObj, sec, parsed);
      const nextText = JSON.stringify(nextRoot, null, 2);
      setEditingKey(null);
      setSectionErr('');
      Keyboard.dismiss();
      onChange(nextText);
    } catch {
      setSectionErr('Fix the JSON syntax in this section before saving.');
    }
  };

  const handleCopyAll = async () => {
    if (!hasText) return;
    await Clipboard.setStringAsync(jsonText);
    showToast('Copied', 'Full JSON copied to clipboard.', 'success');
  };

  const handlePasteAll = async () => {
    const clip = await Clipboard.getStringAsync();
    if (!clip || !clip.trim()) {
      showToast('Clipboard empty', 'Copy JSON text to your clipboard first.', 'info');
      return;
    }
    try {
      const { value, fixes } = parseJsonLenient(clip);
      const formatted = JSON.stringify(value, null, 2);
      setPreferFull(false);
      onChange(formatted);
      showToast(
        'Pasted',
        fixes.length ? `Pasted & fixed: ${fixes.join(', ')}.` : 'JSON pasted from clipboard.',
        'success'
      );
    } catch {
      setPreferFull(true);
      onChange(clip);
      showToast('Pasted raw JSON', 'Syntax error detected — tap Fix or edit below.', 'info');
    }
  };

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
          {canFix ? <Button compact quiet title="Fix" onPress={onFix} /> : null}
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

      {/* Quick actions & section/full toggle for large JSON */}
      <View
        style={{
          flexDirection: 'row',
          flexWrap: 'wrap',
          alignItems: 'center',
          gap: 8,
          marginBottom: 10,
        }}
      >
        <Pill icon="copy" label="Copy" onPress={handleCopyAll} />
        <Pill icon="clipboard" label="Paste" onPress={handlePasteAll} />
        {isLarge && jsonValid ? (
          <Pill
            icon={useSectionView ? 'file-text' : 'layers'}
            label={useSectionView ? 'Full text' : 'Sections'}
            tone={useSectionView ? 'neutral' : 'accent'}
            onPress={() => {
              Keyboard.dismiss();
              setEditingKey(null);
              setPreferFull((v) => !v);
            }}
          />
        ) : null}
      </View>

      {useSectionView ? (
        <View style={{ marginBottom: 14, gap: 10 }}>
          <Text style={[styles.muted, { marginBottom: 0 }]}>
            Large JSON ({(jsonText.length / 1024).toFixed(1)} KB) · Tap any section to edit
          </Text>

          {visibleSections.map((sec) => {
            const isEditingThis = editingKey === sec.key;
            if (isEditingThis) {
              return (
                <View
                  key={sec.key}
                  style={{
                    backgroundColor: colors.card,
                    borderWidth: 1,
                    borderColor: sectionErr ? colors.dangerBorder : colors.accentBorder,
                    borderRadius: RADIUS.card,
                    padding: 12,
                  }}
                >
                  <Text numberOfLines={1} style={[styles.medium, { marginBottom: 8 }]}>
                    Editing: {sec.label}
                  </Text>
                  <TextInput
                    autoFocus
                    value={sectionDraft}
                    onChangeText={(v) => {
                      setSectionDraft(v);
                      if (sectionErr) setSectionErr('');
                    }}
                    multiline
                    autoCapitalize="none"
                    autoCorrect={false}
                    spellCheck={false}
                    autoComplete="off"
                    importantForAutofill="no"
                    textAlignVertical="top"
                    style={{
                      fontFamily: FONT.mono,
                      fontSize: SIZE.small,
                      lineHeight: 19,
                      color: colors.text,
                      backgroundColor: colors.bg,
                      borderWidth: 1,
                      borderColor: colors.border,
                      borderRadius: RADIUS.field,
                      padding: 12,
                      minHeight: 180,
                      marginBottom: 8,
                    }}
                  />
                  {sectionErr ? (
                    <Text style={[styles.small, { color: colors.dangerText, marginBottom: 8 }]}>
                      {sectionErr}
                    </Text>
                  ) : null}
                  <View style={{ flexDirection: 'row', gap: 8 }}>
                    <View style={{ flex: 1 }}>
                      <Button
                        compact
                        quiet
                        title="Cancel"
                        onPress={() => {
                          Keyboard.dismiss();
                          setEditingKey(null);
                          setSectionErr('');
                        }}
                      />
                    </View>
                    <View style={{ flex: 1 }}>
                      <Button
                        compact
                        title="Done"
                        onPress={() => commitSectionEdit(sec)}
                      />
                    </View>
                  </View>
                </View>
              );
            }

            const preview = formatSectionPreview(sec.data);
            return (
              <Pressable
                key={sec.key}
                onPress={() => startEditSection(sec)}
                style={({ pressed }) => ({
                  backgroundColor: pressed ? colors.cardAlt : colors.card,
                  borderWidth: 1,
                  borderColor: colors.border,
                  borderRadius: RADIUS.card,
                  padding: 12,
                })}
              >
                <View
                  style={{
                    flexDirection: 'row',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 8,
                    marginBottom: 8,
                  }}
                >
                  <Text numberOfLines={1} style={[styles.medium, { flex: 1 }]}>
                    {sec.label}
                  </Text>
                  <Text style={[styles.smallMedium, { color: colors.accent }]}>Edit</Text>
                </View>
                <Text
                  style={{
                    fontFamily: FONT.mono,
                    fontSize: SIZE.small,
                    lineHeight: 18,
                    color: colors.muted,
                  }}
                >
                  {preview.text}
                  {preview.truncated ? '\n…' : ''}
                </Text>
                {preview.truncated ? (
                  <Text style={[styles.small, { color: colors.accent, marginTop: 6 }]}>
                    Tap to view & edit full section ({preview.totalChars.toLocaleString()} chars)
                  </Text>
                ) : null}
              </Pressable>
            );
          })}

          {visibleSections.length < sections.length ? (
            <Button
              compact
              quiet
              title={`Show more sections (${sections.length - visibleSections.length} left)`}
              onPress={onShowMoreSections}
            />
          ) : null}
        </View>
      ) : (
        <TextInput
          value={jsonText}
          onChangeText={onChange}
          multiline
          autoCapitalize="none"
          autoCorrect={false}
          spellCheck={false}
          autoComplete="off"
          importantForAutofill="no"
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
        />
      )}

      <View style={{ flexDirection: 'row', gap: 10, marginBottom: 16 }}>
        <View style={{ flex: 1 }}>
          <Button quiet title="Cancel" onPress={onCancel} />
        </View>
        <View style={{ flex: 1 }}>
          <Button title="Apply" disabled={!jsonValid || !!editingKey} onPress={onApply} />
        </View>
      </View>
    </View>
  );
}
