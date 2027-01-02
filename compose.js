import { ImportLogModal } from './importLog';
import { useState, useEffect, useRef, useMemo, useCallback, memo } from 'react';
import { Text, View, Keyboard, useWindowDimensions } from 'react-native';
import { Feather } from '@expo/vector-icons';
import {
  Button,
  IconButton,
  Pill,
  PressScale,
  SegmentedTabs,
  ActionSheetMenu,
  FocusScrollView,
  ScreenHeader,
  useTheme,
  easeLayout,
  RADIUS,
  FONT,
  SIZE,
  CharCountdown,
  BTN_MEDIUM,
  showAlert,
} from './ui';
import {
  SuggestionsProvider,
  SuggestTextInput,
  SuggestionsPopup,
} from './suggestions';
import { Embeds, Blocks } from './editors';
import { makeIndex, toReadable, toRaw } from './mentions';
import Preview from './preview';
import { AttachmentsCard } from './attachments';
import { JsonEditorPane } from './jsonEditor';
import { ComposeProvider, useCompose } from './composeContext';
import { ComposeToolbar } from './composeToolbar';
import { ComposeFromCard, ComposeToCard } from './composeDestinationCards';

export { ComposeProvider };

// Skips redrawing the embeds unless their content changes
const StableEmbeds = memo(Embeds);

function ComposeScrollArea({ children, onNearEnd }) {
  return (
    <FocusScrollView
      onScroll={({ nativeEvent: { contentOffset, contentSize, layoutMeasurement } }) => {
        if (contentOffset.y + layoutMeasurement.height > contentSize.height - 600) onNearEnd?.();
      }}
      style={{ flex: 1 }}
      contentContainerStyle={{ paddingHorizontal: 18, paddingBottom: 16 }}
    >
      {children}
    </FocusScrollView>
  );
}


function ComposeBottomBar() {
  const { colors, styles } = useTheme();
  const {
    keyboardVisible,
    firstError,
    openSaveModal,
    canSave,
    busy,
    editing,
    canSend,
    handleSendPress,
  } = useCompose();

  if (keyboardVisible) return null;

  return (
    <View style={{ paddingHorizontal: 18, paddingBottom: 14 }}>
      {firstError ? (
        <Text style={[styles.muted, { color: colors.dangerText, marginBottom: 8 }]}>
          {firstError}
        </Text>
      ) : null}
      <View
        style={{
          flexDirection: 'row',
          gap: 10,
          paddingTop: 10,
          borderTopWidth: 1,
          borderColor: colors.border,
        }}
      >
        <View style={{ flex: 1 }}>
          <Button
            quiet
            title="Save"
            disabled={!canSave || busy || !!firstError}
            onPress={() => openSaveModal(null)}
          />
        </View>
        <View style={{ flex: 1 }}>
          <Button
            title={busy ? 'Sending...' : editing ? 'Update' : 'Send'}
            disabled={!canSend}
            onPress={handleSendPress}
          />
        </View>
      </View>
    </View>
  );
}

export function Compose({ navigation, route }) {
  const { colors, styles } = useTheme();
  const {
    type,
    mode,
    senderKind,
    activeBot,
    activeHook,
    list,
    roles,
    members,
    emojis,
    f,
    setF,
    files,
    effectiveFiles,
    uploadTier,
    activeGuildId,
    editing,
    savedTitle,
    replyOpen,
    setReplyOpen,
    threadModeOpen,
    setThreadModeOpen,
    setEditLinkModalOpen,
    setEditLinkDraft,
    canReply,
    canThread,
    replyParsed,
    parentParsed,
    parentChannelName,
    selectedParentSent,
    selectedParentSaved,
    setParentSentId,
    setParentSavedId,
    attachmentsOpen,
    setAttachmentsOpen,
    suggestionsEnabled,
    suggestionTypes,
    isDirty,
    resetSession,
    restoreDraft,
    clearDraft,
    splitting,
    splitOpts,
    maxLimit,
    mainText,
    counter,
    parts,
    message,
    handleModeChange,
    jsonEditor,
    selectComposeType,
    pickPhotos,
    pickFiles,
    pasteFromClipboard,
    toggleFileSpoiler,
    removeFile,
    removeAttachment,
    openSaveModal,
  } = useCompose();

  const [composeMenuOpen, setComposeMenuOpen] = useState(false);
  const lastLoadKeyRef = useRef(null);
  const allowLeaveRef = useRef(false);
  const msgInputRef = useRef(null);
  const selectionRef = useRef({ start: 0, end: 0 });
  const loadKey = route?.params?.loadKey ?? 'default';

  const suggestIndex = useMemo(
    () => makeIndex({ channels: list, roles, members, emojis }),
    [list, roles, members, emojis]
  );

  useEffect(() => {
    if (lastLoadKeyRef.current !== loadKey) {
      lastLoadKeyRef.current = loadKey;
      allowLeaveRef.current = false;
      resetSession(route?.params?.initialLoad || null);
      if (!route?.params?.initialLoad) restoreDraft();
    }
  }, [loadKey, route?.params?.initialLoad, resetSession, restoreDraft]);

  useEffect(() => {
    if (!navigation) return;
    const unsubBlur = navigation.addListener('blur', () => {
      Keyboard.dismiss();
    });
    const unsubRemove = navigation.addListener('beforeRemove', (e) => {
      Keyboard.dismiss();
      if (!isDirty || allowLeaveRef.current) return;
      e.preventDefault();
      showAlert(
        'Unsaved changes',
        'Do you want to save this message before leaving, or discard your changes?',
        [
          { text: 'Cancel', style: 'cancel' },
          {
            text: 'Discard',
            style: 'destructive',
            onPress: () => {
              allowLeaveRef.current = true;
              clearDraft();
              navigation.dispatch(e.data.action);
            },
          },
          {
            text: 'Save',
            onPress: () => {
              openSaveModal(() => {
                allowLeaveRef.current = true;
                navigation.dispatch(e.data.action);
              });
            },
          },
        ]
      );
    });
    return () => {
      unsubBlur();
      unsubRemove();
    };
  }, [navigation, isDirty, openSaveModal, clearDraft]);

  const setMainText = (val) => {
    setF((old) => (type === 'Embed' ? { ...old, above: val } : { ...old, body: val }));
  };

  const applyFormatWrap = (prefix, suffix, placeholder) => {
    const { shown, map } = toReadable(mainText, suggestIndex);
    const len = shown.length;
    const selStart = Math.max(0, Math.min(len, selectionRef.current.start ?? len));
    const selEnd = Math.max(selStart, Math.min(len, selectionRef.current.end ?? selStart));
    const selected = shown.slice(selStart, selEnd);
    const innerText = selected || placeholder;
    const wrapped = `${prefix}${innerText}${suffix}`;
    const nextShown = `${shown.slice(0, selStart)}${wrapped}${shown.slice(selEnd)}`;
    selectionRef.current = {
      start: selStart + prefix.length,
      end: selStart + prefix.length + innerText.length,
    };
    setMainText(toRaw(nextShown, map));
    msgInputRef.current?.focus();
  };

  const applyLinePrefix = (prefix, placeholder) => {
    const { shown, map } = toReadable(mainText, suggestIndex);
    const len = shown.length;
    const selStart = Math.max(0, Math.min(len, selectionRef.current.start ?? len));
    const selEnd = Math.max(selStart, Math.min(len, selectionRef.current.end ?? selStart));
    const selected = shown.slice(selStart, selEnd);
    const innerText = selected || placeholder;
    const needsNewline = selStart > 0 && shown[selStart - 1] !== '\n';
    const lead = `${needsNewline ? '\n' : ''}${prefix}`;
    const inserted = `${lead}${innerText}`;
    const nextShown = `${shown.slice(0, selStart)}${inserted}${shown.slice(selEnd)}`;
    selectionRef.current = {
      start: selStart + lead.length,
      end: selStart + lead.length + innerText.length,
    };
    setMainText(toRaw(nextShown, map));
    msgInputRef.current?.focus();
  };

  const insertSuggestionTrigger = (trig) => {
    const { shown, map } = toReadable(mainText, suggestIndex);
    const len = shown.length;
    const pos = Math.max(0, Math.min(len, selectionRef.current.start ?? len));
    const needsSpace = pos > 0 && !/[\s(\[>]/.test(shown[pos - 1]);
    const inserted = `${needsSpace ? ' ' : ''}${trig}`;
    const nextShown = `${shown.slice(0, pos)}${inserted}${shown.slice(pos)}`;
    const nextPos = pos + inserted.length;
    selectionRef.current = { start: nextPos, end: nextPos };
    setMainText(toRaw(nextShown, map));
    msgInputRef.current?.focus();
  };

  const headerTitle = editing ? 'Editing message' : savedTitle || 'New Message';

  const isWebhookSender = senderKind === 'webhook' || !!editing?.hook;
  const senderDisplayName = isWebhookSender
    ? (f.username || '').trim() ||
      activeHook?.discordName ||
      activeHook?.name ||
      editing?.senderName ||
      'Webhook'
    : activeBot?.name ||
      activeBot?.discordName ||
      editing?.senderName ||
      'Select bot or webhook...';
  const senderAvatar = isWebhookSender
    ? (f.avatar || '').trim() || activeHook?.avatarUrl || editing?.avatar || ''
    : activeBot?.avatarUrl || '';
  const senderBadge = isWebhookSender ? 'Webhook' : activeBot ? 'Bot' : '';

  const isEditingV2 = !!editing && editing.parsedType === 'Components';
  const embedLocked = !!editing && isEditingV2;
  const componentsLocked = !!editing && !isEditingV2;
  // Components V2 files belong to their blocks, so they aren't listed here
  const onDiscord = type === 'Components' ? [] : editing?.attachments || [];

  const { width: windowWidth } = useWindowDimensions();
  const changeEmbeds = useCallback((embeds) => setF((old) => ({ ...old, embeds })), [setF]);
  // Move the tab first, then draw its content
  const [shownMode, setShownMode] = useState(mode);
  const [previewCount, setPreviewCount] = useState(3);
  const moreRef = useRef(0);
  useEffect(() => {
    setPreviewCount(3);
    moreRef.current = 0;
    let frame = requestAnimationFrame(() => {
      frame = requestAnimationFrame(() => setShownMode(mode));
    });
    return () => cancelAnimationFrame(frame);
  }, [mode]);
  const totalParts = parts?.length || 0;
  const showMoreParts = () => {
    // One step per batch, however many scroll events arrive
    if (mode !== 'Preview' || moreRef.current === previewCount || previewCount >= totalParts) return;
    moreRef.current = previewCount;
    setPreviewCount(previewCount + 3);
  };

  return (
    <SuggestionsProvider
      enabled={suggestionsEnabled}
      allowedTypes={suggestionTypes}
      channels={list}
      roles={roles}
      members={members}
      emojis={emojis}
      activeGuildId={activeGuildId}
    >
      <View style={{ flex: 1 }}>
        <ScreenHeader
          title={headerTitle}
          onBack={() => navigation.goBack()}
          right={
            mode === 'Normal' ? (
              <IconButton
                compact
                icon="more-horizontal"
                accessibilityLabel="Message actions"
                onPress={() => {
                  Keyboard.dismiss();
                  setComposeMenuOpen(true);
                }}
              />
            ) : null
          }
        />

        <View style={{ paddingHorizontal: 18 }}>
          <SegmentedTabs
            options={[
              { value: 'Normal', label: 'Editor' },
              { value: 'JSON', label: 'JSON' },
              { value: 'Preview', label: 'Preview' },
            ]}
            value={mode}
            onChange={handleModeChange}
            height={40}
            fontSize={SIZE.body}
            style={{ marginBottom: 10 }}
          />
        </View>

        <ComposeScrollArea onNearEnd={showMoreParts}>
          <View>
            <ImportLogModal state={jsonEditor.importer} />
            {mode !== 'Normal' && shownMode !== mode ? (
              <Text style={styles.muted}>Loading…</Text>
            ) : null}

            {mode === 'JSON' && shownMode === mode ? (
              <JsonEditorPane
                jsonText={jsonEditor.jsonText}
                jsonUndoStack={jsonEditor.jsonUndoStack}
                jsonRedoStack={jsonEditor.jsonRedoStack}
                jsonValid={jsonEditor.jsonValid}
                jsonModeTag={jsonEditor.jsonModeTag}
                onChange={jsonEditor.handleJsonChange}
                onUndo={jsonEditor.handleJsonUndo}
                onRedo={jsonEditor.handleJsonRedo}
                onApply={jsonEditor.handleJsonApply}
                onCancel={jsonEditor.handleJsonCancel}
                onExport={jsonEditor.handleJsonExport}
                onImport={jsonEditor.handleJsonImportFile}
                canFix={jsonEditor.canFixJson}
                onFix={jsonEditor.handleJsonFix}
              />
            ) : null}

            {mode === 'Preview' && shownMode === mode ? (
              <View style={{ marginBottom: 16 }}>
                <Preview
                  message={message}
                  parts={parts}
                  limit={previewCount}
                  channels={list}
                  roles={roles}
                  members={members}
                  files={effectiveFiles}
                  replyInfo={
                    canReply && replyOpen
                      ? {
                          messageId: replyParsed?.messageId || '',
                          channelId: replyParsed?.channelId || '',
                        }
                      : null
                  }
                  threadInfo={
                    canThread && threadModeOpen
                      ? {
                          isNewThread: !selectedParentSent && !selectedParentSaved && !f.parentLink,
                          name: (f.threadName || '').trim(),
                          parentId: selectedParentSent?.id || parentParsed?.messageId || '',
                          parentTitle: selectedParentSaved
                            ? selectedParentSaved.title || 'Untitled Message'
                            : '',
                          channelName: selectedParentSent?.channelName || parentChannelName || '',
                        }
                      : (f.threadName || '').trim()
                      ? {
                          name: (f.threadName || '').trim(),
                          isNewThread: true,
                        }
                      : null
                  }
                  sender={
                    senderDisplayName || isWebhookSender
                      ? {
                          isWebhook: isWebhookSender,
                          name: senderDisplayName,
                          avatar: senderAvatar,
                        }
                      : null
                  }
                />
                {previewCount < totalParts ? (
                  <Button compact title="Show more" onPress={showMoreParts} />
                ) : null}
              </View>
            ) : null}

            {/* Moved off screen, not hidden, so Android does not have to lay it out again */}
            <View
              collapsable={false}
              pointerEvents={mode === 'Normal' ? 'auto' : 'none'}
              accessibilityElementsHidden={mode !== 'Normal'}
              importantForAccessibility={mode === 'Normal' ? 'auto' : 'no-hide-descendants'}
              style={
                mode === 'Normal'
                  ? null
                  : {
                      position: 'absolute',
                      left: -10000,
                      top: 0,
                      width: windowWidth - 36,
                      opacity: 0,
                    }
              }
            >
              {/* 1. From: Sender Card */}
              <ComposeFromCard
                isWebhookSender={isWebhookSender}
                senderDisplayName={senderDisplayName}
                senderAvatar={senderAvatar}
                senderBadge={senderBadge}
              />

              {/* 2. To: Destination Card (swaps with Reply Card when Reply mode is active) */}
              <ComposeToCard />

              {/* 3. Message Card + Docked Toolbar */}
              {type !== 'Components' ? (
                <View style={{ marginBottom: 12 }}>
                  <View
                    style={{
                      backgroundColor: colors.card,
                      borderRadius: RADIUS.card,
                      borderWidth: 1,
                      borderColor: colors.border,
                      overflow: 'hidden',
                    }}
                  >
                    <View
                      style={{
                        flexDirection: 'row',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        paddingHorizontal: 14,
                        paddingTop: 12,
                        paddingBottom: 4,
                      }}
                    >
                      <Text style={[styles.smallMedium, { color: colors.muted }]}>
                        {type === 'Embed' ? 'Message Content' : 'Message'}
                      </Text>
                      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                        {counter && mainText.length <= maxLimit ? (
                          <Text style={[styles.smallMedium, { color: colors.muted }]}>
                            Part {counter.part} · {counter.left} characters left
                          </Text>
                        ) : (
                          <CharCountdown
                            always
                            style={{ fontFamily: FONT.medium }}
                            length={mainText.length}
                            // With split on, count down to this part until the overall limit is passed
                            limit={mainText.length <= maxLimit ? Math.min(maxLimit, 2000) : maxLimit}
                          />
                        )}
                      </View>
                    </View>

                    <SuggestTextInput
                      inputRef={msgInputRef}
                      allowTime
                      value={mainText}
                      onChangeText={setMainText}
                      onSelectionChange={(e) => {
                        const sel = e?.nativeEvent?.selection;
                        if (sel) selectionRef.current = sel;
                      }}
                      multiline
                      textAlignVertical="top"
                      placeholder="Write a message..."
                      placeholderTextColor={colors.muted}
                      style={{
                        fontFamily: FONT.regular,
                        fontSize: SIZE.body,
                        color: colors.text,
                        paddingHorizontal: 14,
                        paddingTop: 4,
                        paddingBottom: 12,
                        minHeight: 112,
                      }}
                    />

                    <ComposeToolbar
                      mainText={mainText}
                      setMainText={setMainText}
                      applyFormatWrap={applyFormatWrap}
                      applyLinePrefix={applyLinePrefix}
                      insertSuggestionTrigger={insertSuggestionTrigger}
                    />
                  </View>
                </View>
              ) : null}

              {/* 4A. Collapsible Attachments Card */}
              <AttachmentsCard
                files={files}
                effectiveFiles={effectiveFiles}
                uploadTier={uploadTier}
                onDiscord={onDiscord}
                open={attachmentsOpen}
                onToggleOpen={() => setAttachmentsOpen((v) => !v)}
                onPickPhotos={pickPhotos}
                onPickFiles={pickFiles}
                onPasteImage={pasteFromClipboard}
                onToggleSpoiler={toggleFileSpoiler}
                onRemoveFile={removeFile}
                onRemoveDiscordAttachment={removeAttachment}
              />

              {/* 4B. Embed & Components Mode Pills */}
              <View style={{ flexDirection: 'row', gap: 8, marginBottom: 12 }}>
                <PressScale
                  containerStyle={{ flex: 1 }}
                  disabled={embedLocked}
                  onPress={() => selectComposeType(type === 'Embed' ? 'Plain' : 'Embed')}
                  style={[
                    styles.tile,
                    {
                      height: BTN_MEDIUM,
                      paddingHorizontal: 14,
                      justifyContent: 'center',
                      gap: 6,
                    },
                    type === 'Embed' && styles.tileActive,
                    embedLocked && styles.tileDisabled,
                  ]}
                >
                  <Feather
                    name={type === 'Embed' ? 'check' : 'plus'}
                    size={15}
                    color={type === 'Embed' ? colors.accent : colors.muted}
                  />
                  <Text
                    numberOfLines={1}
                    style={[
                      styles.medium,
                      { color: type === 'Embed' ? colors.accent : colors.text },
                    ]}
                  >
                    Embed
                  </Text>
                </PressScale>

                <PressScale
                  containerStyle={{ flex: 1 }}
                  disabled={componentsLocked}
                  onPress={() =>
                    selectComposeType(type === 'Components' ? 'Plain' : 'Components')
                  }
                  style={[
                    styles.tile,
                    {
                      height: BTN_MEDIUM,
                      paddingHorizontal: 14,
                      justifyContent: 'center',
                      gap: 6,
                    },
                    type === 'Components' && styles.tileActive,
                    componentsLocked && styles.tileDisabled,
                  ]}
                >
                  <Feather
                    name={type === 'Components' ? 'check' : 'plus'}
                    size={15}
                    color={type === 'Components' ? colors.accent : colors.muted}
                  />
                  <Text
                    numberOfLines={1}
                    style={[
                      styles.medium,
                      { color: type === 'Components' ? colors.accent : colors.text },
                    ]}
                  >
                    Components
                  </Text>
                </PressScale>
              </View>

              {/* 5B. Inline Embeds Editor */}
              {type === 'Embed' ? (
                <View style={{ marginBottom: 12 }}>
                  <View
                    style={{
                      flexDirection: 'row',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      marginBottom: 8,
                    }}
                  >
                    <Text style={styles.medium}>Embeds</Text>
                    <Pill icon="x" label="Remove" tone="danger" onPress={() => selectComposeType('Plain')} />
                  </View>
                  <StableEmbeds
                    embeds={f.embeds || []}
                    onChange={changeEmbeds}
                    files={effectiveFiles}
                    autoSplit={splitting}
                    splitOpts={splitOpts}
                  />
                </View>
              ) : null}

              {/* 5C. Inline Components V2 Editor */}
              {type === 'Components' ? (
                <View style={{ marginBottom: 12 }}>
                  <View
                    style={{
                      flexDirection: 'row',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      marginBottom: 8,
                    }}
                  >
                    <Text style={styles.medium}>Components V2</Text>
                    {!componentsLocked && !isEditingV2 ? (
                      <Pill icon="x" label="Remove" tone="danger" onPress={() => selectComposeType('Plain')} />
                    ) : null}
                  </View>
                  <Blocks
                    blocks={f.blocks || []}
                    onChange={(blocks) => setF((old) => ({ ...old, blocks }))}
                    files={effectiveFiles}
                    emojis={emojis}
                    autoSplit={splitting}
                    splitOpts={splitOpts}
                  />
                </View>
              ) : null}
            </View>
          </View>
        </ComposeScrollArea>

        <ComposeBottomBar />
        <SuggestionsPopup />

        <ActionSheetMenu
          visible={composeMenuOpen}
          title="Message options"
          onClose={() => setComposeMenuOpen(false)}
          actions={[
            canReply
              ? {
                  key: 'toggle-reply',
                  icon: 'corner-up-left',
                  label: replyOpen ? 'Disable reply mode' : 'Enable reply mode',
                  tone: replyOpen ? 'accent' : 'default',
                  onPress: () => {
                    easeLayout();
                    if (replyOpen) {
                      setF((old) => ({ ...old, replyTo: '' }));
                      setReplyOpen(false);
                    } else {
                      setThreadModeOpen(false);
                      setParentSentId('');
                      setParentSavedId('');
                      setF((old) => ({ ...old, threadId: '', threadName: '', parentLink: '' }));
                      setReplyOpen(true);
                    }
                  },
                }
              : null,
            canThread
              ? {
                  key: 'toggle-thread-mode',
                  icon: 'message-square',
                  label: threadModeOpen ? 'Disable thread mode' : 'Enable thread mode',
                  tone: threadModeOpen ? 'accent' : 'default',
                  onPress: () => {
                    easeLayout();
                    if (threadModeOpen) {
                      setF((old) => ({ ...old, parentLink: '', threadName: '' }));
                      setParentSentId('');
                      setParentSavedId('');
                      setThreadModeOpen(false);
                    } else {
                      setReplyOpen(false);
                      setF((old) => ({ ...old, replyTo: '', threadId: '' }));
                      setThreadModeOpen(true);
                    }
                  },
                }
              : null,
            !editing
              ? {
                  key: 'edit-by-link',
                  icon: 'link',
                  label: 'Edit message by link',
                  onPress: () => {
                    setEditLinkDraft('');
                    setEditLinkModalOpen(true);
                  },
                }
              : null,
            !editing
              ? {
                  key: 'clear-draft',
                  icon: 'trash-2',
                  label: 'Clear draft',
                  tone: 'danger',
                  disabled: !isDirty && !mainText.trim() && files.length === 0,
                  onPress: () => {
                    showAlert('Clear draft?', 'Reset the current message fields and attachments?', [
                      { text: 'Cancel', style: 'cancel' },
                      {
                        text: 'Clear',
                        style: 'destructive',
                        onPress: () => {
                          clearDraft();
                          resetSession(null);
                        },
                      },
                    ]);
                  },
                }
              : null,
          ]}
        />
      </View>
    </SuggestionsProvider>
  );
}
