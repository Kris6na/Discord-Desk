import { ImportLogModal } from './importLog';
import { useState, useEffect, useRef, useMemo, useCallback, useContext, memo } from 'react';
import { Text, View, Pressable } from 'react-native';
import { Feather } from '@expo/vector-icons';
import {
  Button,
  IconButton,
  Pill,
  PressScale,
  SegmentedTabs,
  ActionSheetMenu,
  FocusScrollContext,
  FocusScrollView,
  ScreenHeader,
  useTheme,
  useKeyboardHeight,
  easeLayout,
  RADIUS,
  FONT,
  SIZE,
  CharCountdown,
  BTN_MEDIUM,
  showAlert,
  ActiveFieldProvider,
  useActiveField,
  useIsFieldActive,
  useReadableSuggestPreview,
  dismissFocusedInput,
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

const MAIN_FIELD_ID = '__compose_main_message__';
const EMPTY_ARR = [];

// Skips redrawing the embeds/blocks unless their content changes
const StableEmbeds = memo(Embeds);
const StableBlocks = memo(Blocks);

function TabScrollArea({ children, onNearEnd }) {
  return (
    <FocusScrollView
      onScroll={
        onNearEnd
          ? ({ nativeEvent: { contentOffset, contentSize, layoutMeasurement } }) => {
              if (contentOffset.y + layoutMeasurement.height > contentSize.height - 600) {
                onNearEnd();
              }
            }
          : undefined
      }
      style={{ flex: 1 }}
      contentContainerStyle={{ paddingHorizontal: 18, paddingBottom: 16 }}
    >
      {children}
    </FocusScrollView>
  );
}

function ComposeBottomBar() {
  const { colors, styles } = useTheme();
  const { keyboardVisible } = useKeyboardHeight();
  const {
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

function MainMessageInput({
  value,
  onChangeText,
  inputRef,
  selectionRef,
}) {
  const { colors } = useTheme();
  const activeField = useActiveField();
  const focusScroll = useContext(FocusScrollContext);
  const isEditing = useIsFieldActive(MAIN_FIELD_ID, true);
  const preview = useReadableSuggestPreview(value, !isEditing);
  const didFocusRef = useRef(false);
  const focusRafRef = useRef(null);

  useEffect(() => {
    if (!isEditing) {
      didFocusRef.current = false;
      if (focusRafRef.current != null) {
        cancelAnimationFrame(focusRafRef.current);
        focusRafRef.current = null;
      }
      focusScroll?.clearFocus?.(inputRef.current);
    }
    return () => {
      if (focusRafRef.current != null) {
        cancelAnimationFrame(focusRafRef.current);
        focusRafRef.current = null;
      }
    };
  }, [isEditing, focusScroll, inputRef]);

  if (!isEditing) {
    const hasValue = Boolean(value);
    return (
      <Pressable
        focusable={false}
        onPress={() => activeField?.activate(MAIN_FIELD_ID)}
        style={{
          paddingHorizontal: 14,
          paddingTop: 4,
          paddingBottom: 12,
          minHeight: 112,
        }}
      >
        <Text
          style={{
            fontFamily: FONT.regular,
            fontSize: SIZE.body,
            color: hasValue ? colors.text : colors.muted,
          }}
        >
          {hasValue ? preview : 'Write a message...'}
        </Text>
      </Pressable>
    );
  }

  return (
    <SuggestTextInput
      inputRef={inputRef}
      allowTime
      value={value}
      onChangeText={onChangeText}
      onLayout={(e) => {
        if (!didFocusRef.current && e.nativeEvent.layout.height > 0) {
          didFocusRef.current = true;
          focusRafRef.current = requestAnimationFrame(() => {
            focusRafRef.current = null;
            inputRef.current?.focus();
          });
        }
      }}
      onBlur={() => {
        focusScroll?.clearFocus?.(inputRef.current);
        activeField?.deactivate(MAIN_FIELD_ID);
      }}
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
  );
}

const EDITOR_DATA_KEYS = [
  'type',
  'isWebhookSender',
  'senderDisplayName',
  'senderAvatar',
  'senderBadge',
  'mainText',
  'counter',
  'maxLimit',
  'files',
  'effectiveFiles',
  'uploadTier',
  'onDiscord',
  'attachmentsOpen',
  'embedLocked',
  'componentsLocked',
  'isEditingV2',
  'embeds',
  'blocks',
  'emojis',
  'splitting',
  'splitOpts',
];

function areEditorPropsEqual(prev, next) {
  if (!next.active) return true;
  for (let i = 0; i < EDITOR_DATA_KEYS.length; i += 1) {
    const k = EDITOR_DATA_KEYS[i];
    if (prev[k] !== next[k]) return false;
  }
  return true;
}

const EditorTabContent = memo(function EditorTabContent({
  type,
  isWebhookSender,
  senderDisplayName,
  senderAvatar,
  senderBadge,
  mainText,
  setMainText,
  counter,
  maxLimit,
  msgInputRef,
  selectionRef,
  applyFormatWrap,
  applyLinePrefix,
  insertSuggestionTrigger,
  files,
  effectiveFiles,
  uploadTier,
  onDiscord,
  attachmentsOpen,
  onToggleAttachments,
  pickPhotos,
  pickFiles,
  pasteFromClipboard,
  toggleFileSpoiler,
  removeFile,
  removeAttachment,
  embedLocked,
  componentsLocked,
  isEditingV2,
  selectComposeType,
  embeds,
  changeEmbeds,
  blocks,
  changeBlocks,
  emojis,
  splitting,
  splitOpts,
}) {
  const { colors, styles } = useTheme();
  const activeField = useActiveField();
  const mainEditing = useIsFieldActive(MAIN_FIELD_ID, true);

  return (
    <View>
      {/* 1. From: Sender Card */}
      <ComposeFromCard
        isWebhookSender={isWebhookSender}
        senderDisplayName={senderDisplayName}
        senderAvatar={senderAvatar}
        senderBadge={senderBadge}
      />

      {/* 2. To: Destination Card */}
      <ComposeToCard />

      {/* 3. Message Card + Docked Toolbar */}
      {type !== 'Components' ? (
        <View style={{ marginBottom: 12 }}>
          <View
            style={{
              backgroundColor: colors.card,
              borderRadius: RADIUS.card,
              borderWidth: 1,
              borderColor: mainEditing ? colors.accentBorder : colors.border,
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

            <MainMessageInput
              value={mainText}
              onChangeText={setMainText}
              inputRef={msgInputRef}
              selectionRef={selectionRef}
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
        onToggleOpen={onToggleAttachments}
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
          onPress={() => {
            dismissFocusedInput(activeField);
            selectComposeType(type === 'Embed' ? 'Plain' : 'Embed');
          }}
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
          onPress={() => {
            dismissFocusedInput(activeField);
            selectComposeType(type === 'Components' ? 'Plain' : 'Components');
          }}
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
            <Pill
              icon="x"
              label="Remove"
              tone="danger"
              onPress={() => {
                dismissFocusedInput(activeField);
                selectComposeType('Plain');
              }}
            />
          </View>
          <StableEmbeds
            embeds={embeds}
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
              <Pill
                icon="x"
                label="Remove"
                tone="danger"
                onPress={() => {
                  dismissFocusedInput(activeField);
                  selectComposeType('Plain');
                }}
              />
            ) : null}
          </View>
          <StableBlocks
            blocks={blocks}
            onChange={changeBlocks}
            files={effectiveFiles}
            emojis={emojis}
            autoSplit={splitting}
            splitOpts={splitOpts}
          />
        </View>
      ) : null}
    </View>
  );
}, areEditorPropsEqual);

function ComposeInner({ navigation, route }) {
  const { styles } = useTheme();
  const activeField = useActiveField();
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
      activeField?.dismiss();
      resetSession(route?.params?.initialLoad || null);
      if (!route?.params?.initialLoad) restoreDraft();
    }
  }, [loadKey, route?.params?.initialLoad, resetSession, restoreDraft, activeField]);

  useEffect(() => {
    if (!navigation) return;
    const unsubBlur = navigation.addListener('blur', () => {
      dismissFocusedInput(activeField);
    });
    const unsubRemove = navigation.addListener('beforeRemove', (e) => {
      dismissFocusedInput(activeField);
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
  }, [navigation, isDirty, openSaveModal, clearDraft, activeField]);

  const setMainText = useCallback(
    (val) => {
      setF((old) => (type === 'Embed' ? { ...old, above: val } : { ...old, body: val }));
    },
    [setF, type]
  );

  const focusMainInput = useCallback(() => {
    activeField?.activate(MAIN_FIELD_ID);
    msgInputRef.current?.focus();
  }, [activeField]);

  const applyFormatWrap = useCallback(
    (prefix, suffix, placeholder) => {
      const { shown, map } = toReadable(mainText, suggestIndex);
      const len = shown.length;
      const isCurrentlyActive = activeField?.getActiveId() === MAIN_FIELD_ID;
      const selStart = isCurrentlyActive
        ? Math.max(0, Math.min(len, selectionRef.current.start ?? len))
        : len;
      const selEnd = isCurrentlyActive
        ? Math.max(selStart, Math.min(len, selectionRef.current.end ?? selStart))
        : len;
      const selected = shown.slice(selStart, selEnd);
      const innerText = selected || placeholder;
      const wrapped = `${prefix}${innerText}${suffix}`;
      const nextShown = `${shown.slice(0, selStart)}${wrapped}${shown.slice(selEnd)}`;
      selectionRef.current = {
        start: selStart + prefix.length,
        end: selStart + prefix.length + innerText.length,
      };
      setMainText(toRaw(nextShown, map));
      focusMainInput();
    },
    [mainText, suggestIndex, activeField, setMainText, focusMainInput]
  );

  const applyLinePrefix = useCallback(
    (prefix, placeholder) => {
      const { shown, map } = toReadable(mainText, suggestIndex);
      const len = shown.length;
      const isCurrentlyActive = activeField?.getActiveId() === MAIN_FIELD_ID;
      const selStart = isCurrentlyActive
        ? Math.max(0, Math.min(len, selectionRef.current.start ?? len))
        : len;
      const selEnd = isCurrentlyActive
        ? Math.max(selStart, Math.min(len, selectionRef.current.end ?? selStart))
        : len;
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
      focusMainInput();
    },
    [mainText, suggestIndex, activeField, setMainText, focusMainInput]
  );

  const insertSuggestionTrigger = useCallback(
    (trig) => {
      const { shown, map } = toReadable(mainText, suggestIndex);
      const len = shown.length;
      const isCurrentlyActive = activeField?.getActiveId() === MAIN_FIELD_ID;
      const pos = isCurrentlyActive
        ? Math.max(0, Math.min(len, selectionRef.current.start ?? len))
        : len;
      const needsSpace = pos > 0 && !/[\s(\[>]/.test(shown[pos - 1]);
      const inserted = `${needsSpace ? ' ' : ''}${trig}`;
      const nextShown = `${shown.slice(0, pos)}${inserted}${shown.slice(pos)}`;
      const nextPos = pos + inserted.length;
      selectionRef.current = { start: nextPos, end: nextPos };
      setMainText(toRaw(nextShown, map));
      focusMainInput();
    },
    [mainText, suggestIndex, activeField, setMainText, focusMainInput]
  );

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
  const onDiscord = useMemo(
    () => (type === 'Components' ? [] : editing?.attachments || []),
    [type, editing?.attachments]
  );

  const changeEmbeds = useCallback((embeds) => setF((old) => ({ ...old, embeds })), [setF]);
  const changeBlocks = useCallback((blocks) => setF((old) => ({ ...old, blocks })), [setF]);
  const toggleAttachments = useCallback(() => {
    dismissFocusedInput(activeField);
    setAttachmentsOpen((v) => !v);
  }, [activeField, setAttachmentsOpen]);

  const onTabChange = useCallback(
    (tab) => {
      dismissFocusedInput(activeField);
      handleModeChange(tab);
    },
    [activeField, handleModeChange]
  );

  // Move the tab highlight first, then draw JSON/Preview on the next frame
  const [shownMode, setShownMode] = useState(mode);
  const [previewCount, setPreviewCount] = useState(2);
  const [previewEmbedLimit, setPreviewEmbedLimit] = useState(4);
  const [jsonSectionLimit, setJsonSectionLimit] = useState(4);
  const morePreviewRef = useRef('');
  const moreJsonRef = useRef(0);

  useEffect(() => {
    setPreviewCount(2);
    setPreviewEmbedLimit(4);
    setJsonSectionLimit(4);
    morePreviewRef.current = '';
    moreJsonRef.current = 0;
    if (mode === 'Normal') {
      setShownMode('Normal');
      return undefined;
    }
    const frame = requestAnimationFrame(() => setShownMode(mode));
    return () => cancelAnimationFrame(frame);
  }, [mode]);

  const totalParts = parts?.length || 0;
  const maxVisibleEmbeds = useMemo(() => {
    const visibleSlice = (parts || []).slice(0, previewCount);
    return visibleSlice.reduce((max, p) => Math.max(max, (p?.message?.embeds || []).length), 0);
  }, [parts, previewCount]);

  const hasMorePreview = previewEmbedLimit < maxVisibleEmbeds || previewCount < totalParts;

  const showMorePreview = useCallback(() => {
    if (mode !== 'Preview' || !hasMorePreview) return;
    const token = `${previewCount}:${previewEmbedLimit}`;
    if (morePreviewRef.current === token) return;
    morePreviewRef.current = token;
    if (previewEmbedLimit < maxVisibleEmbeds) {
      setPreviewEmbedLimit((n) => n + 4);
    } else if (previewCount < totalParts) {
      setPreviewCount((n) => n + 3);
    }
  }, [mode, hasMorePreview, previewCount, previewEmbedLimit, maxVisibleEmbeds, totalParts]);

  const showMoreJsonSections = useCallback(() => {
    if (mode !== 'JSON') return;
    if (moreJsonRef.current === jsonSectionLimit) return;
    moreJsonRef.current = jsonSectionLimit;
    setJsonSectionLimit((n) => n + 4);
  }, [mode, jsonSectionLimit]);

  const embedsList = f.embeds || EMPTY_ARR;
  const blocksList = f.blocks || EMPTY_ARR;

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
                  dismissFocusedInput(activeField);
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
            onChange={onTabChange}
            height={40}
            fontSize={SIZE.body}
            style={{ marginBottom: 10 }}
          />
        </View>

        <ImportLogModal state={jsonEditor.importer} />

        {/* Dedicated Editor scroll container (0 live TextInputs while idle/hidden) */}
        <View style={{ flex: 1, display: mode === 'Normal' ? 'flex' : 'none' }}>
          <TabScrollArea>
            <EditorTabContent
              active={mode === 'Normal'}
              type={type}
              isWebhookSender={isWebhookSender}
              senderDisplayName={senderDisplayName}
              senderAvatar={senderAvatar}
              senderBadge={senderBadge}
              mainText={mainText}
              setMainText={setMainText}
              counter={counter}
              maxLimit={maxLimit}
              msgInputRef={msgInputRef}
              selectionRef={selectionRef}
              applyFormatWrap={applyFormatWrap}
              applyLinePrefix={applyLinePrefix}
              insertSuggestionTrigger={insertSuggestionTrigger}
              files={files}
              effectiveFiles={effectiveFiles}
              uploadTier={uploadTier}
              onDiscord={onDiscord}
              attachmentsOpen={attachmentsOpen}
              onToggleAttachments={toggleAttachments}
              pickPhotos={pickPhotos}
              pickFiles={pickFiles}
              pasteFromClipboard={pasteFromClipboard}
              toggleFileSpoiler={toggleFileSpoiler}
              removeFile={removeFile}
              removeAttachment={removeAttachment}
              embedLocked={embedLocked}
              componentsLocked={componentsLocked}
              isEditingV2={isEditingV2}
              selectComposeType={selectComposeType}
              embeds={embedsList}
              changeEmbeds={changeEmbeds}
              blocks={blocksList}
              changeBlocks={changeBlocks}
              emojis={emojis}
              splitting={splitting}
              splitOpts={splitOpts}
            />
          </TabScrollArea>
        </View>

        {/* Dedicated JSON scroll container */}
        {mode === 'JSON' ? (
          <TabScrollArea onNearEnd={showMoreJsonSections}>
            {shownMode !== 'JSON' ? (
              <Text style={styles.muted}>Loading…</Text>
            ) : (
              <JsonEditorPane
                jsonText={jsonEditor.jsonText}
                parsedObj={jsonEditor.parsedObj}
                jsonUndoStack={jsonEditor.jsonUndoStack}
                jsonRedoStack={jsonEditor.jsonRedoStack}
                jsonValid={jsonEditor.jsonValid}
                jsonModeTag={jsonEditor.jsonModeTag}
                sectionLimit={jsonSectionLimit}
                onShowMoreSections={showMoreJsonSections}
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
            )}
          </TabScrollArea>
        ) : null}

        {/* Dedicated Preview scroll container */}
        {mode === 'Preview' ? (
          <TabScrollArea onNearEnd={showMorePreview}>
            {shownMode !== 'Preview' ? (
              <Text style={styles.muted}>Loading…</Text>
            ) : (
              <View style={{ marginBottom: 16 }}>
                <Preview
                  message={message}
                  parts={parts}
                  limit={previewCount}
                  embedLimit={previewEmbedLimit}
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
                {hasMorePreview ? (
                  <View style={{ marginTop: 10 }}>
                    <Button compact quiet title="Show more" onPress={showMorePreview} />
                  </View>
                ) : null}
              </View>
            )}
          </TabScrollArea>
        ) : null}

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

export function Compose(props) {
  return (
    <ActiveFieldProvider>
      <ComposeInner {...props} />
    </ActiveFieldProvider>
  );
}
