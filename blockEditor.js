import { useState } from 'react';
import { View, Text } from 'react-native';
import { SegmentedTabs, useTheme, SIZE } from './ui';
import List from './list';
import { ColorPickerModal } from './color';
import {
  input,
  long,
  HeaderColorButton,
  HeaderSpoilerButton,
  HeaderSeparatorButtons,
  LinkButtonsEditor,
  GalleryEditor,
  ImageUrlField,
} from './editorControls';

const inner = [
  [
    'Text',
    { kind: 'Text' },
    { icon: 'align-left', desc: 'Markdown text with optional thumbnail or link button' },
  ],
  [
    'Gallery',
    { kind: 'Gallery' },
    { icon: 'image', desc: 'Responsive grid of up to 10 images' },
  ],
  [
    'Link Buttons',
    { kind: 'Buttons' },
    { icon: 'link', desc: 'Row of up to 5 clickable URL buttons' },
  ],
  [
    'Separator',
    { kind: 'Separator', line: true },
    { icon: 'minus', desc: 'Horizontal divider line or extra spacing' },
  ],
];

const outer = [
  [
    'Container',
    { kind: 'Container' },
    { icon: 'box', desc: 'Colored accent box that groups inner blocks' },
  ],
  ...inner,
];

const sides = [
  { value: '', label: 'None' },
  { value: 'thumb', label: 'Thumbnail' },
  { value: 'button', label: 'Link Button' },
];

export const Blocks = ({ blocks, onChange, nested, files = [], emojis = [], autoSplit = true, splitOpts }) => {
  const { colors, styles } = useTheme();
  const imageFiles = files.filter((f) => f.isImage);
  const [colorModalId, setColorModalId] = useState(null);
  const activeContainer = (blocks || []).find((b) => b.id === colorModalId) || null;

  return (
    <View>
      <List
        items={blocks}
        onChange={onChange}
        name="Block"
        max={autoSplit ? 80 : 40}
        adds={nested ? inner : outer}
        compact={!!nested}
        addMenuTitle={nested ? 'Add to container' : 'Add block'}
        addButtonLabel="Add block"
        renderHeaderActions={(x, put) =>
          x.kind === 'Container' ? (
            <>
              <HeaderColorButton color={x.color} onPress={() => setColorModalId(x.id)} />
              <HeaderSpoilerButton
                spoiler={x.spoiler}
                onPress={() => put('spoiler', !x.spoiler)}
              />
            </>
          ) : x.kind === 'Separator' ? (
            <HeaderSeparatorButtons
              line={!!x.line}
              large={!!x.large}
              onToggleLine={() => put('line', !x.line)}
              onToggleLarge={() => put('large', !x.large)}
            />
          ) : null
        }
        render={(x, put) => {
          const f = input(x, put);
          if (x.kind === 'Container') {
            return (
              <View
                style={{
                  paddingLeft: 10,
                  borderLeftWidth: 2,
                  borderLeftColor: x.color ? '#' + x.color : colors.border,
                }}
              >
                <Text style={[styles.muted, { marginBottom: 0 }]}>
                  Blocks inside container ({(x.blocks || []).length})
                </Text>
                <Blocks
                  blocks={x.blocks || []}
                  nested
                  files={files}
                  emojis={emojis}
                  autoSplit={autoSplit}
                  splitOpts={splitOpts}
                  onChange={(v) => put('blocks', v)}
                />
              </View>
            );
          }
          if (x.kind === 'Gallery') {
            return (
              <GalleryEditor
                value={x.images || ''}
                onChange={(v) => put('images', v)}
                imageFiles={imageFiles}
                max={10}
              />
            );
          }
          if (x.kind === 'Buttons') {
            return (
              <LinkButtonsEditor
                label="Buttons"
                value={x.buttons || ''}
                onChange={(v) => put('buttons', v)}
                emojis={emojis}
                max={5}
              />
            );
          }
          if (x.kind === 'Separator') {
            return (
              <Text style={[styles.muted, { marginBottom: 0 }]}>
                {x.line ? 'Divider line shown' : 'Spacing only'} ·{' '}
                {x.large ? 'Large spacing' : 'Normal spacing'}
              </Text>
            );
          }
          return (
            <View>
              {f('text', 'Content', {
                ...long,
                suggestTime: true,
                charLimit: 4000,
                showLeft: true,
                splitOpts: autoSplit ? splitOpts : null,
                ...(autoSplit ? {} : { maxLength: 4000 }),
              })}
              <Text style={styles.muted}>Side Accessory</Text>
              <SegmentedTabs
                options={sides}
                value={x.side || ''}
                onChange={(v) => put('side', v)}
                height={36}
                fontSize={SIZE.small}
                style={{ marginBottom: 10 }}
              />
              {x.side === 'thumb' && (
                <ImageUrlField
                  label="Thumbnail URL"
                  value={x.thumb || ''}
                  onChangeText={(v) => put('thumb', v)}
                  imageFiles={imageFiles}
                  onPickAttachment={(ref) => put('thumb', ref)}
                />
              )}
              {x.side === 'button' && (
                <LinkButtonsEditor
                  label="Button"
                  value={x.buttons || ''}
                  onChange={(v) => put('buttons', v)}
                  emojis={emojis}
                  max={1}
                />
              )}
            </View>
          );
        }}
      />

      <ColorPickerModal
        visible={!!activeContainer}
        value={activeContainer?.color || ''}
        onSelect={(hex) => {
          if (!activeContainer) return;
          onChange(
            (blocks || []).map((item) =>
              item.id === activeContainer.id ? { ...item, color: hex } : item
            )
          );
        }}
        onClose={() => setColorModalId(null)}
      />
    </View>
  );
};
