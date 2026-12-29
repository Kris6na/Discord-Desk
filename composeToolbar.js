import * as Clipboard from 'expo-clipboard';
import { Text, View, Pressable, ScrollView } from 'react-native';
import { Feather } from '@expo/vector-icons';
import {
  useTheme,
  RADIUS,
  FONT,
  SIZE,
  BTN_SMALL,
  showToast,
} from './ui';
import { useCompose } from './composeContext';

export function ComposeToolbar({
  mainText,
  setMainText,
  applyFormatWrap,
  applyLinePrefix,
  insertSuggestionTrigger,
}) {
  const { colors } = useTheme();
  const {
    type,
    editing,
    f,
    setF,
    mentions,
    setMentions,
    suggestionsEnabled,
    toolbarEnabled,
    toolbarButtons,
    deliveryOptionsEnabled,
    deliveryOptions,
  } = useCompose();

  const silentLocked = !!editing;
  const noPreviewLocked = type !== 'Plain';
  const noPreviewActive = !noPreviewLocked && !!f.noPreview;

  const formatGroup = toolbarEnabled
    ? [
        toolbarButtons.bold !== false && {
          key: 'bold',
          name: 'Bold',
          label: 'B',
          medium: true,
          onPress: () => applyFormatWrap('**', '**', 'bold'),
        },
        toolbarButtons.italic !== false && {
          key: 'italic',
          name: 'Italic',
          label: 'I',
          italic: true,
          onPress: () => applyFormatWrap('*', '*', 'italic'),
        },
        toolbarButtons.underline !== false && {
          key: 'under',
          name: 'Underline',
          label: 'U',
          underline: true,
          onPress: () => applyFormatWrap('__', '__', 'underline'),
        },
        toolbarButtons.strikethrough !== false && {
          key: 'strike',
          name: 'Strikethrough',
          label: 'S',
          strike: true,
          onPress: () => applyFormatWrap('~~', '~~', 'strikethrough'),
        },
        toolbarButtons.spoiler !== false && {
          key: 'spoiler',
          name: 'Spoiler',
          label: '||',
          onPress: () => applyFormatWrap('||', '||', 'spoiler'),
        },
        toolbarButtons.code !== false && {
          key: 'code',
          name: 'Code',
          icon: 'code',
          onPress: () => applyFormatWrap('`', '`', 'code'),
        },
        toolbarButtons.quote !== false && {
          key: 'quote',
          name: 'Quote',
          label: '>',
          onPress: () => applyLinePrefix('> ', 'quote'),
        },
        toolbarButtons.heading !== false && {
          key: 'heading',
          name: 'Heading',
          label: 'H',
          medium: true,
          onPress: () => applyLinePrefix('# ', 'Heading'),
        },
        toolbarButtons.link !== false && {
          key: 'link',
          name: 'Link',
          icon: 'link-2',
          onPress: () => applyFormatWrap('[', '](https://)', 'label'),
        },
        toolbarButtons.timestamp !== false && {
          key: 'time',
          name: 'Timestamp',
          icon: 'clock',
          onPress: () => insertSuggestionTrigger('time:'),
        },
      ].filter(Boolean)
    : [];

  const quickSuggestGroup =
    toolbarEnabled && suggestionsEnabled
      ? [
          toolbarButtons.emoji !== false && {
            key: 'emoji',
            name: 'Emoji',
            icon: 'smile',
            onPress: () => insertSuggestionTrigger(':'),
          },
          toolbarButtons.channel !== false && {
            key: 'channel',
            name: 'Channel',
            icon: 'hash',
            onPress: () => insertSuggestionTrigger('#'),
          },
          toolbarButtons.mention !== false && {
            key: 'mention',
            name: 'Mention',
            icon: 'at-sign',
            onPress: () => insertSuggestionTrigger('@'),
          },
        ].filter(Boolean)
      : [];

  const deliveryGroup = deliveryOptionsEnabled
    ? [
        deliveryOptions.mentions !== false && {
          key: 'allow-mentions',
          name: mentions ? 'Mentions on' : 'Mentions off',
          icon: 'bell',
          isToggle: true,
          active: !!mentions,
          onPress: () => {
            setMentions(!mentions);
            showToast(
              mentions ? 'Mentions off' : 'Mentions on',
              mentions ? 'Nobody will be pinged.' : 'Mentions can ping, based on your settings.',
              'info'
            );
          },
        },
        deliveryOptions.silent !== false && {
          key: 'silent',
          name: f.silent ? 'Silent on' : 'Silent',
          icon: 'bell-off',
          isToggle: true,
          active: !!f.silent,
          disabled: silentLocked,
          onPress: () => {
            setF((old) => ({ ...old, silent: !f.silent }));
            showToast(
              f.silent ? 'Silent off' : 'Silent on',
              f.silent ? 'Notifications will be sent as usual.' : 'No push or desktop notification.',
              'info'
            );
          },
        },
        deliveryOptions.suppressEmbeds !== false && {
          key: 'no-preview',
          name: noPreviewActive ? 'Suppress embeds on' : 'Suppress embeds',
          icon: 'eye-off',
          isToggle: true,
          active: noPreviewActive,
          disabled: noPreviewLocked,
          onPress: () => {
            setF((old) => ({ ...old, noPreview: !f.noPreview }));
            showToast(
              f.noPreview ? 'Suppress embeds off' : 'Suppress embeds on',
              f.noPreview ? 'Link previews will show.' : 'Link previews will be hidden.',
              'info'
            );
          },
        },
      ].filter(Boolean)
    : [];

  const textActionGroup = toolbarEnabled
    ? [
        toolbarButtons.copy !== false && {
          key: 'copy',
          name: 'Copy',
          icon: 'copy',
          disabled: !mainText.trim(),
          onPress: async () => {
            if (!mainText.trim()) return;
            await Clipboard.setStringAsync(mainText);
            showToast('Copied', 'Message text copied to clipboard.', 'success');
          },
        },
        toolbarButtons.paste !== false && {
          key: 'paste',
          name: 'Paste',
          icon: 'clipboard',
          onPress: async () => {
            const clip = await Clipboard.getStringAsync();
            if (!clip) {
              showToast('Clipboard empty', 'Nothing to paste.', 'info');
              return;
            }
            setMainText(mainText ? `${mainText}${clip}` : clip);
          },
        },
        toolbarButtons.clear !== false && {
          key: 'clear',
          name: 'Clear',
          icon: 'trash-2',
          disabled: !mainText.trim(),
          onPress: () => setMainText(''),
        },
      ].filter(Boolean)
    : [];

  const toolbarItems = [
    ...formatGroup,
    ...(formatGroup.length && quickSuggestGroup.length ? [{ divider: true, key: 'div-1' }] : []),
    ...quickSuggestGroup,
    ...((formatGroup.length || quickSuggestGroup.length) && deliveryGroup.length
      ? [{ divider: true, key: 'div-2' }]
      : []),
    ...deliveryGroup,
    ...((formatGroup.length || quickSuggestGroup.length || deliveryGroup.length) &&
    textActionGroup.length
      ? [{ divider: true, key: 'div-3' }]
      : []),
    ...textActionGroup,
  ];

  if (toolbarItems.length === 0) return null;

  return (
    <View
      style={{
        borderTopWidth: 1,
        borderColor: colors.border,
        backgroundColor: colors.cardAlt,
        paddingVertical: 6,
      }}
    >
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        keyboardShouldPersistTaps="always"
        contentContainerStyle={{
          paddingHorizontal: 10,
          gap: 4,
          alignItems: 'center',
        }}
      >
        {toolbarItems.map((tool) => {
          if (tool.divider) {
            return (
              <View
                key={tool.key}
                style={{
                  width: 1,
                  height: 18,
                  backgroundColor: colors.border,
                  marginHorizontal: 4,
                }}
              />
            );
          }
          const isToggle = !!tool.isToggle;
          const isActive = !!tool.active;
          const isDisabled = !!tool.disabled;
          const iconColor = isToggle
            ? isActive
              ? colors.accent
              : colors.muted
            : colors.text;
          return (
            <Pressable
              key={tool.key}
              accessibilityLabel={tool.name}
              disabled={isDisabled}
              onPress={tool.onPress}
              style={({ pressed }) => ({
                minWidth: BTN_SMALL,
                height: BTN_SMALL,
                paddingHorizontal: 8,
                borderRadius: RADIUS.pill,
                backgroundColor:
                  isToggle && isActive
                    ? colors.accentSoft
                    : pressed
                    ? colors.hoverFill
                    : 'transparent',
                borderWidth: isToggle && isActive ? 1 : 0,
                borderColor: colors.accentBorder,
                opacity: isDisabled ? 0.35 : isToggle && !isActive ? 0.65 : 1,
                alignItems: 'center',
                justifyContent: 'center',
              })}
            >
              {tool.icon ? (
                <Feather name={tool.icon} size={15} color={iconColor} />
              ) : (
                <Text
                  style={{
                    fontFamily: tool.medium ? FONT.medium : FONT.regular,
                    fontStyle: tool.italic ? 'italic' : 'normal',
                    textDecorationLine: tool.underline
                      ? 'underline'
                      : tool.strike
                      ? 'line-through'
                      : 'none',
                    fontSize: SIZE.body,
                    color: colors.text,
                  }}
                >
                  {tool.label}
                </Text>
              )}
            </Pressable>
          );
        })}
      </ScrollView>
    </View>
  );
}
