import { fileStatus } from './sendChecks';
import { useState, useMemo, useRef } from 'react';
import { Text, View, Pressable } from 'react-native';
import * as ImagePicker from 'expo-image-picker';
import * as DocumentPicker from 'expo-document-picker';
import * as Clipboard from 'expo-clipboard';
import * as FileSystem from 'expo-file-system/legacy';
import { Feather } from '@expo/vector-icons';
import {
  Button,
  Pill,
  useTheme,
  easeLayout,
  RADIUS,
  BTN_MEDIUM,
  showToast,
} from './ui';

export const DISCORD_FILE_LIMIT_BYTES = 20 * 1024 * 1024;

export function formatFileSize(bytes) {
  const n = Number(bytes);
  if (!Number.isFinite(n) || n <= 0) return '';
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / (1024 * 1024)).toFixed(2)} MB`;
}

export function sanitizeAttachmentName(rawName, fallback = 'file') {
  const base = String(rawName || '')
    .split(/[\\/]/)
    .pop()
    .trim()
    .replace(/\s+/g, '_');
  return base || fallback;
}

export function dedupeAttachmentName(cleanName, usedNames) {
  if (!usedNames.has(cleanName)) {
    usedNames.add(cleanName);
    return cleanName;
  }
  const dot = cleanName.lastIndexOf('.');
  const stem = dot > 0 ? cleanName.slice(0, dot) : cleanName;
  const ext = dot > 0 ? cleanName.slice(dot) : '';
  let n = 2;
  let candidate = `${stem}_${n}${ext}`;
  while (usedNames.has(candidate)) {
    n += 1;
    candidate = `${stem}_${n}${ext}`;
  }
  usedNames.add(candidate);
  return candidate;
}

export function useAttachments({
  compressPhotos = true,
  spoilerImages = false,
  existingCount = 0,
}) {
  const [files, setFiles] = useState([]);
  const filesRef = useRef(files);
  filesRef.current = files;
  const [attachmentsOpen, setAttachmentsOpen] = useState(false);

  const cleanupTempFile = (file) => {
    if (file?.isTempCache && file?.uri) {
      FileSystem.deleteAsync(file.uri, { idempotent: true }).catch(() => {});
    }
  };

  const effectiveFiles = useMemo(
    () =>
      files.map((file) => {
        const cleanBase = sanitizeAttachmentName(file.name, 'file');
        const isSpoiler = !!file.spoiler || (!!spoilerImages && file.isImage);
        if (isSpoiler) {
          const name = cleanBase.startsWith('SPOILER_')
            ? cleanBase
            : `SPOILER_${cleanBase}`;
          return { ...file, name, spoiler: true };
        }
        return { ...file, name: cleanBase, spoiler: false };
      }),
    [files, spoilerImages]
  );

  const resetAttachments = () => {
    filesRef.current.forEach(cleanupTempFile);
    setFiles([]);
    setAttachmentsOpen(false);
  };

  const maxNewFiles = Math.max(0, 10 - existingCount);

  const pickPhotos = async () => {
    if (files.length + existingCount >= 10) {
      showToast('Attachment limit', 'You can attach up to 10 files per message.', 'error');
      return;
    }
    const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!perm.granted) {
      showToast('Permission required', 'Allow photo library access to attach images.', 'error');
      return;
    }
    const res = await ImagePicker.launchImageLibraryAsync({
      allowsMultipleSelection: true,
      selectionLimit: Math.max(1, 10 - existingCount - files.length),
      quality: compressPhotos ? 0.78 : 1,
    });
    if (res.canceled || !res.assets) return;
    easeLayout();
    setFiles((prev) => {
      const usedNames = new Set(prev.map((item) => sanitizeAttachmentName(item.name, 'file')));
      const next = res.assets.map((a, idx) => {
        const clean = sanitizeAttachmentName(
          a.fileName,
          `photo_${Date.now()}_${idx}.jpg`
        );
        return {
          id: `${Date.now()}-${idx}`,
          uri: a.uri,
          name: dedupeAttachmentName(clean, usedNames),
          mimeType: a.mimeType || 'image/jpeg',
          size: typeof a.fileSize === 'number' ? a.fileSize : 0,
          isImage: true,
          spoiler: false,
        };
      });
      return [...prev, ...next].slice(0, maxNewFiles);
    });
    setAttachmentsOpen(true);
  };

  const pickFiles = async () => {
    if (files.length + existingCount >= 10) {
      showToast('Attachment limit', 'You can attach up to 10 files per message.', 'error');
      return;
    }
    const res = await DocumentPicker.getDocumentAsync({ multiple: true });
    if (res.canceled || !res.assets) return;
    easeLayout();
    setFiles((prev) => {
      const usedNames = new Set(prev.map((item) => sanitizeAttachmentName(item.name, 'file')));
      const next = res.assets.map((a, idx) => {
        const clean = sanitizeAttachmentName(a.name, `file_${idx}`);
        return {
          id: `${Date.now()}-f-${idx}`,
          uri: a.uri,
          name: dedupeAttachmentName(clean, usedNames),
          mimeType: a.mimeType || 'application/octet-stream',
          size: typeof a.size === 'number' ? a.size : 0,
          isImage: (a.mimeType || '').startsWith('image/'),
          spoiler: false,
        };
      });
      return [...prev, ...next].slice(0, maxNewFiles);
    });
    setAttachmentsOpen(true);
  };

  const pasteFromClipboard = async () => {
    if (files.length + existingCount >= 10) {
      showToast('Attachment limit', 'You can attach up to 10 files per message.', 'error');
      return;
    }
    try {
      const hasImage = await Clipboard.hasImageAsync();
      if (!hasImage) {
        showToast('No image found', 'Copy an image or screenshot to your clipboard first.', 'error');
        return;
      }
      const img = await Clipboard.getImageAsync({ format: 'png' });
      if (!img?.data) {
        showToast('No image found', 'Could not read an image from your clipboard.', 'error');
        return;
      }
      const base64 = img.data.replace(/^data:[^;]+;base64,/, '');
      const stamp = Date.now();
      const fileName = `clipboard_${stamp}.png`;
      const fileUri = `${FileSystem.cacheDirectory}${fileName}`;
      await FileSystem.writeAsStringAsync(fileUri, base64, {
        encoding: FileSystem.EncodingType.Base64,
      });
      const clipInfo = await FileSystem.getInfoAsync(fileUri).catch(() => null);
      const clipSize = typeof clipInfo?.size === 'number' ? clipInfo.size : 0;
      easeLayout();
      setFiles((prev) => {
        const usedNames = new Set(prev.map((x) => sanitizeAttachmentName(x.name, 'file')));
        const item = {
          id: `${stamp}-clip`,
          uri: fileUri,
          name: dedupeAttachmentName(fileName, usedNames),
          mimeType: 'image/png',
          size: clipSize,
          isImage: true,
          spoiler: false,
          isTempCache: true,
        };
        return [...prev, item].slice(0, maxNewFiles);
      });
      setAttachmentsOpen(true);
    } catch (e) {
      showToast('Could not paste', e?.message || 'Could not paste image from clipboard.', 'error');
    }
  };

  const toggleFileSpoiler = (id) => {
    setFiles((prev) =>
      prev.map((item) => (item.id === id ? { ...item, spoiler: !item.spoiler } : item))
    );
  };

  const removeFile = (id) => {
    const target = filesRef.current.find((x) => x.id === id);
    cleanupTempFile(target);
    easeLayout();
    setFiles((prev) => prev.filter((x) => x.id !== id));
  };

  return {
    files,
    setFiles,
    effectiveFiles,
    attachmentsOpen,
    setAttachmentsOpen,
    resetAttachments,
    pickPhotos,
    pickFiles,
    pasteFromClipboard,
    toggleFileSpoiler,
    removeFile,
  };
}

export function AttachmentsCard({
  files,
  effectiveFiles,
  uploadTier,
  onDiscord,
  open,
  onToggleOpen,
  onPickPhotos,
  onPickFiles,
  onPasteImage,
  onToggleSpoiler,
  onRemoveFile,
  onRemoveDiscordAttachment,
}) {
  const { colors, styles, isDark } = useTheme();
  const warnColor = isDark ? '#7CB8FF' : '#1D5FBF';
  const errorColor = isDark ? '#FF9E9E' : '#9B2C2C';
  const statuses = effectiveFiles.map((file) => fileStatus(file.size, uploadTier));
  const totalCount = files.length + onDiscord.length;
  return (
    <View
      style={{
        marginBottom: 12,
        backgroundColor: colors.card,
        borderWidth: 1,
        borderColor:
          totalCount > 0 || open ? colors.accentBorder : colors.border,
        borderRadius: open ? RADIUS.card : RADIUS.pill,
        overflow: 'hidden',
      }}
    >
      <Pressable
        onPress={() => {
          easeLayout();
          onToggleOpen();
        }}
        style={({ pressed }) => ({
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'space-between',
          paddingHorizontal: 14,
          height: BTN_MEDIUM,
          backgroundColor: pressed ? colors.cardAlt : 'transparent',
        })}
      >
        <Text
          numberOfLines={1}
          style={[
            styles.medium,
            { color: totalCount > 0 ? colors.accent : colors.text },
          ]}
        >
          Attachments ({totalCount}/10)
        </Text>
        <Feather
          name={open ? 'minus' : 'plus'}
          size={15}
          color={open || totalCount > 0 ? colors.accent : colors.muted}
        />
      </Pressable>

      {open ? (
        <View>
          <View style={styles.divider} />
          <View style={{ paddingHorizontal: 14, paddingVertical: 10 }}>
            {onDiscord.map((file) => (
              <View
                key={file.id}
                style={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  gap: 8,
                  paddingVertical: 8,
                }}
              >
                <Text numberOfLines={1} style={[styles.small, { flex: 1 }]}>
                  {file.filename} (on Discord)
                </Text>
                <Pill
                  icon="x"
                  accessibilityLabel={`Remove ${file.filename}`}
                  onPress={() => onRemoveDiscordAttachment(file.id)}
                />
              </View>
            ))}

            {effectiveFiles.length > 0 ? (
              <View style={{ marginBottom: 10 }}>
                {effectiveFiles.map((file, fIdx) => {
                  const sizeLabel = formatFileSize(file.size);
                  const status = statuses[fIdx];
                  return (
                    <View
                      key={file.id}
                      style={{
                        flexDirection: 'row',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: 8,
                        paddingVertical: 8,
                        borderTopWidth: fIdx === 0 ? 0 : 1,
                        borderColor: colors.border,
                      }}
                    >
                      <View style={{ flex: 1 }}>
                        <Text numberOfLines={1} style={styles.small}>
                          {fIdx + 1}. {file.name}
                        </Text>
                        {sizeLabel ? (
                          <Text
                            numberOfLines={1}
                            style={[
                              styles.muted,
                              {
                                marginBottom: 0,
                                color: status === 'error' ? errorColor : status === 'warn' ? warnColor : colors.muted,
                              },
                            ]}
                          >
                            {status === 'error'
                              ? `${sizeLabel} · Too large`
                              : status === 'warn'
                              ? `${sizeLabel} · Needs a boosted server`
                              : sizeLabel}
                          </Text>
                        ) : null}
                      </View>
                      <Pill
                        label="Spoiler"
                        tone={file.spoiler ? 'accent' : 'neutral'}
                        accessibilityLabel="Mark as spoiler"
                        onPress={() => onToggleSpoiler(file.id)}
                      />
                      <Pill
                        icon="x"
                        accessibilityLabel="Remove attachment"
                        onPress={() => onRemoveFile(file.id)}
                      />
                    </View>
                  );
                })}
                {statuses.includes('error') || statuses.includes('warn') ? (
                  <Text
                    style={[
                      styles.muted,
                      {
                        color: statuses.includes('error') ? errorColor : warnColor,
                        marginTop: 6,
                        marginBottom: 0,
                      },
                    ]}
                  >
                    {statuses.includes('error')
                      ? 'Remove the files marked too large to send.'
                      : 'Files over 20 MB may be rejected on unboosted servers.'}
                  </Text>
                ) : null}
              </View>
            ) : null}

            <View style={{ flexDirection: 'row', gap: 6 }}>
              <View style={{ flex: 1 }}>
                <Button
                  compact
                  quiet
                  title="Add images"
                  disabled={totalCount >= 10}
                  onPress={onPickPhotos}
                  style={{ paddingHorizontal: 8 }}
                />
              </View>
              <View style={{ flex: 1 }}>
                <Button
                  compact
                  quiet
                  title="Paste image"
                  disabled={totalCount >= 10}
                  onPress={onPasteImage}
                  style={{ paddingHorizontal: 8 }}
                />
              </View>
              <View style={{ flex: 1 }}>
                <Button
                  compact
                  quiet
                  title="Add files"
                  disabled={totalCount >= 10}
                  onPress={onPickFiles}
                  style={{ paddingHorizontal: 8 }}
                />
              </View>
            </View>
          </View>
        </View>
      ) : null}
    </View>
  );
}
