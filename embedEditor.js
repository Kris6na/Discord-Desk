import { useState, useMemo, useCallback, memo } from 'react';
import { View } from 'react-native';
import { Section } from './ui';
import List from './list';
import { ColorPickerModal } from './color';
import {
  input,
  long,
  HeaderInlineButton,
  HeaderColorButton,
  ImageUrlField,
} from './editorControls';

const EMBED_ADDS = [['Embed', {}]];
const FIELD_ADDS = [['Field', {}]];

const renderFieldHeaderActions = (x, put) => (
  <HeaderInlineButton inline={x.inline} onPress={() => put('inline', !x.inline)} />
);

const renderFieldBody = (x, put) => (
  <View>
    {input(x, put)('name', 'Name', { maxLength: 256, suggest: true })}
    {input(x, put)('value', 'Value', {
      ...long,
      suggestTime: true,
      maxLength: 1024,
    })}
  </View>
);

const EmbedCardBody = memo(function EmbedCardBody({ e, set, imageFiles, autoSplit, splitOpts }) {
  const f = input(e, set);
  const fieldList = e.fields || [];
  const onChangeFields = useCallback((v) => set('fields', v), [set]);

  return (
    <View>
      <Section title="Author" start={!!(e.author || e.authorUrl || e.authorIcon)}>
        {f('author', 'Name', { maxLength: 256, suggest: true })}
        {f('authorUrl', 'Link')}
        <ImageUrlField
          label="Icon URL"
          value={e.authorIcon || ''}
          onChangeText={(v) => set('authorIcon', v)}
          imageFiles={imageFiles}
          onPickAttachment={(ref) => set('authorIcon', ref)}
        />
      </Section>
      <Section title="Body" start>
        {f('title', 'Title', { maxLength: 256, suggest: true })}
        {f('body', 'Description', {
          ...long,
          suggestTime: true,
          charLimit: 4096,
          showLeft: true,
          splitOpts: autoSplit ? splitOpts : null,
          ...(autoSplit ? {} : { maxLength: 4096 }),
        })}
        {f('url', 'Title Link')}
      </Section>
      <Section title="Fields" start={!!fieldList.length}>
        <List
          items={fieldList}
          onChange={onChangeFields}
          name="Field"
          max={25}
          adds={FIELD_ADDS}
          compact
          addButtonLabel="Add field"
          addButtonIcon={null}
          renderHeaderActions={renderFieldHeaderActions}
          render={renderFieldBody}
        />
      </Section>
      <Section title="Images" start={!!(e.images || e.thumb)}>
        <ImageUrlField
          label="Image URLs"
          value={e.images || ''}
          onChangeText={(v) => set('images', v)}
          multiline
          imageFiles={imageFiles}
          onPickAttachment={(ref) =>
            set('images', e.images ? `${e.images.trim()}\n${ref}` : ref)
          }
        />
        <ImageUrlField
          label="Thumbnail URL"
          value={e.thumb || ''}
          onChangeText={(v) => set('thumb', v)}
          imageFiles={imageFiles}
          onPickAttachment={(ref) => set('thumb', ref)}
        />
      </Section>
      <Section title="Footer" start={!!(e.footer || e.footerIcon || e.time || e.timestamp)}>
        {f('footer', 'Footer text', {
          ...long,
          maxLength: 2048,
          suggest: true,
        })}
        <ImageUrlField
          label="Footer Icon URL"
          value={e.footerIcon || ''}
          onChangeText={(v) => set('footerIcon', v)}
          imageFiles={imageFiles}
          onPickAttachment={(ref) => set('footerIcon', ref)}
        />
        {f('time', 'Timestamp', { placeholder: 'YYYY-MM-DD hh:mm, or now' })}
      </Section>
    </View>
  );
});

export const Embeds = ({ embeds, onChange, files = [], autoSplit = true, splitOpts }) => {
  const imageFiles = useMemo(() => files.filter((f) => f.isImage), [files]);
  const [colorModalId, setColorModalId] = useState(null);
  const activeEmbed = (embeds || []).find((e) => e.id === colorModalId) || null;

  const renderHeaderActions = useCallback(
    (e) => <HeaderColorButton color={e.color} onPress={() => setColorModalId(e.id)} />,
    []
  );

  const renderEmbed = useCallback(
    (e, set) => (
      <EmbedCardBody
        e={e}
        set={set}
        imageFiles={imageFiles}
        autoSplit={autoSplit}
        splitOpts={splitOpts}
      />
    ),
    [imageFiles, autoSplit, splitOpts]
  );

  return (
    <View>
      <List
        items={embeds}
        onChange={onChange}
        name="Embed"
        max={autoSplit ? 25 : 10}
        adds={EMBED_ADDS}
        renderHeaderActions={renderHeaderActions}
        render={renderEmbed}
      />

      <ColorPickerModal
        visible={!!activeEmbed}
        value={activeEmbed?.color || ''}
        onSelect={(hex) => {
          if (!activeEmbed) return;
          onChange(
            (embeds || []).map((item) =>
              item.id === activeEmbed.id ? { ...item, color: hex } : item
            )
          );
        }}
        onClose={() => setColorModalId(null)}
      />
    </View>
  );
};
