import { View, Text, Switch } from 'react-native';
import { Field, Button, Section, SegmentedTabs, s, c, SIZE } from './ui';
import List from './list';
import ColorField from './color';

const input = (obj, set) => (k, label, extra) => (
  <Field
    label={label}
    value={obj[k] || ''}
    onChangeText={(v) => set(k, v)}
    {...extra}
  />
);

const ToggleRow = ({ label, value, onValueChange }) => (
  <View
    style={{
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      backgroundColor: c.bg,
      borderWidth: 1,
      borderColor: c.border,
      borderRadius: 10,
      paddingHorizontal: 12,
      paddingVertical: 8,
      marginBottom: 8,
    }}
  >
    <Text style={[s.text, { flex: 1, paddingRight: 10 }]}>{label}</Text>
    <Switch
      value={!!value}
      onValueChange={onValueChange}
      trackColor={{ false: c.border, true: c.accent }}
    />
  </View>
);

const long = { multiline: true, autoCapitalize: 'sentences' };

function AttachmentChips({ imageFiles, label, onPick }) {
  if (!imageFiles.length) return null;
  return (
    <View style={{ marginBottom: 8 }}>
      <Text style={s.muted}>{label}</Text>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
        {imageFiles.map((file) => (
          <Button
            compact
            key={file.id}
            quiet
            icon="paperclip"
            title={file.name}
            onPress={() => onPick(`attachment://${file.name}`)}
          />
        ))}
      </View>
    </View>
  );
}

export const Embeds = ({ embeds, onChange, files = [], autoSplit = true }) => {
  const imageFiles = files.filter((f) => f.isImage);
  return (
    <List
      items={embeds}
      onChange={onChange}
      name="Embed"
      max={autoSplit ? 25 : 10}
      adds={[['Embed', {}]]}
      render={(e, set) => {
        const f = input(e, set);
        return (
          <View>
            <Section title="Author">
              {f('author', 'Name', { maxLength: 256 })}
              {f('authorUrl', 'Link')}
              {f('authorIcon', 'Icon URL')}
            </Section>
            <Section title="Body" start>
              {f('title', 'Title', { maxLength: 256 })}
              {f('body', 'Description', {
                ...long,
                ...(autoSplit ? {} : { maxLength: 4096 }),
              })}
              {f('url', 'Title link')}
              <ColorField value={e.color} onChange={(v) => set('color', v)} />
            </Section>
            <Section title="Fields">
              <List
                items={e.fields || []}
                onChange={(v) => set('fields', v)}
                name="Field"
                max={25}
                adds={[['Field', {}]]}
                render={(x, put) => (
                  <View>
                    {input(x, put)('name', 'Name', { maxLength: 256 })}
                    {input(x, put)('value', 'Value', { ...long, maxLength: 1024 })}
                    <ToggleRow
                      label="Inline"
                      value={x.inline}
                      onValueChange={(v) => put('inline', v)}
                    />
                  </View>
                )}
              />
            </Section>
            <Section title="Images" start={imageFiles.length > 0}>
              {f('images', 'Image URLs', { multiline: true })}
              <AttachmentChips
                imageFiles={imageFiles}
                label="Attached photos"
                onPick={(ref) =>
                  set('images', e.images ? `${e.images.trim()}\n${ref}` : ref)
                }
              />
              {f('thumb', 'Thumbnail URL')}
              <AttachmentChips
                imageFiles={imageFiles}
                label="Attached photos"
                onPick={(ref) => set('thumb', ref)}
              />
            </Section>
            <Section title="Footer">
              {f('footer', 'Footer text', { maxLength: 2048 })}
              {f('footerIcon', 'Footer icon URL')}
              {f('time', 'Timestamp', { placeholder: 'YYYY-MM-DD hh:mm, or now' })}
            </Section>
          </View>
        );
      }}
    />
  );
};

const buttonsHint = { multiline: true, placeholder: 'Label | https://… | 🎉' };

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
  { value: 'button', label: 'Link button' },
];

export const Blocks = ({ blocks, onChange, nested, files = [], autoSplit = true }) => {
  const imageFiles = files.filter((f) => f.isImage);
  return (
    <List
      items={blocks}
      onChange={onChange}
      name="Block"
      max={autoSplit ? 80 : 40}
      adds={nested ? inner : outer}
      addMenuTitle={nested ? 'Add Inside Container' : 'Add Component Block'}
      addButtonLabel={nested ? 'Add Inner Block' : 'Add Block'}
      render={(x, put) => {
        const f = input(x, put);
        if (x.kind === 'Container') {
          return (
            <View>
              <ColorField value={x.color} onChange={(v) => put('color', v)} />
              <ToggleRow
                label="Spoiler"
                value={x.spoiler}
                onValueChange={(v) => put('spoiler', v)}
              />
              <View
                style={{
                  marginTop: 4,
                  paddingLeft: 10,
                  borderLeftWidth: 2,
                  borderLeftColor: x.color ? '#' + x.color : c.border,
                }}
              >
                <Text style={[s.muted, { marginBottom: 0 }]}>
                  Blocks inside container ({(x.blocks || []).length})
                </Text>
                <Blocks
                  blocks={x.blocks || []}
                  nested
                  files={files}
                  autoSplit={autoSplit}
                  onChange={(v) => put('blocks', v)}
                />
              </View>
            </View>
          );
        }
        if (x.kind === 'Gallery') {
          return (
            <View>
              {f('images', 'Image URLs', { multiline: true })}
              <AttachmentChips
                imageFiles={imageFiles}
                label="Attached photos"
                onPick={(ref) =>
                  put('images', x.images ? `${x.images.trim()}\n${ref}` : ref)
                }
              />
            </View>
          );
        }
        if (x.kind === 'Buttons') return f('buttons', 'Buttons', buttonsHint);
        if (x.kind === 'Separator') {
          return (
            <View>
              <ToggleRow
                label="Show divider line"
                value={x.line}
                onValueChange={(v) => put('line', v)}
              />
              <ToggleRow
                label="Large spacing"
                value={x.large}
                onValueChange={(v) => put('large', v)}
              />
            </View>
          );
        }
        return (
          <View>
            {f('text', 'Content', {
              ...long,
              ...(autoSplit ? {} : { maxLength: 4000 }),
            })}
            <Text style={s.muted}>Side Accessory</Text>
            <SegmentedTabs
              options={sides}
              value={x.side || ''}
              onChange={(v) => put('side', v)}
              height={32}
              bg={c.bg}
              radius={10}
              innerRadius={7}
              fontSize={SIZE.small}
              style={{ marginBottom: 10 }}
            />
            {x.side === 'thumb' && (
              <>
                {f('thumb', 'Thumbnail URL')}
                <AttachmentChips
                  imageFiles={imageFiles}
                  label="Attached photos"
                  onPick={(ref) => put('thumb', ref)}
                />
              </>
            )}
            {x.side === 'button' && f('buttons', 'Button', buttonsHint)}
          </View>
        );
      }}
    />
  );
};
