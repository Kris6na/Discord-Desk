import { View, Text, Switch } from 'react-native';
import { Field, Button, Section, s, c } from './ui';
import List from './list';
import ColorField from './color';

const input = (item, set) => (k, label, extra) => (
  <Field label={label} value={item[k] || ''} onChangeText={(v) => set(k, v)} {...extra} />
);

const toggle = (item, set, k, label) => (
  <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginVertical: 8 }}>
    <Text style={s.text}>{label}</Text>
    <Switch value={!!item[k]} onValueChange={(v) => set(k, v)} trackColor={{ true: c.accent }} />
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
            key={file.id}
            quiet
            title={`📎 ${file.name}`}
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
      adds={[['Add embed', {}]]}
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
              {f('body', 'Description', { ...long, ...(autoSplit ? {} : { maxLength: 4096 }) })}
              {f('url', 'Title link')}
              <ColorField value={e.color} onChange={(v) => set('color', v)} />
            </Section>
            <Section title="Fields">
              <List
                items={e.fields || []}
                onChange={(v) => set('fields', v)}
                name="Field"
                max={25}
                adds={[['Add field', {}]]}
                render={(x, put) => (
                  <View>
                    {input(x, put)('name', 'Name', { maxLength: 256 })}
                    {input(x, put)('value', 'Value', { ...long, maxLength: 1024 })}
                    {toggle(x, put, 'inline', 'Inline')}
                  </View>
                )}
              />
            </Section>
            <Section title="Images" start={imageFiles.length > 0}>
              {f('images', 'Image URLs, one per line (up to 4)', { multiline: true })}
              <AttachmentChips
                imageFiles={imageFiles}
                label="Insert attached photo into Embed Images:"
                onPick={(ref) => set('images', e.images ? `${e.images.trim()}\n${ref}` : ref)}
              />
              {f('thumb', 'Thumbnail URL')}
              <AttachmentChips
                imageFiles={imageFiles}
                label="Use attached photo as Thumbnail:"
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

const buttonsHint = { multiline: true, placeholder: 'Label | https://… | 📰' };
const inner = [
  ['Text', { kind: 'Text' }],
  ['Gallery', { kind: 'Gallery' }],
  ['Link buttons', { kind: 'Buttons' }],
  ['Separator', { kind: 'Separator', line: true }],
];
const outer = [['Container', { kind: 'Container' }], ...inner];
const sides = [
  ['', 'None'],
  ['thumb', 'Thumbnail'],
  ['button', 'Link button'],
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
      render={(x, put) => {
        const f = input(x, put);
        if (x.kind === 'Container') {
          return (
            <View>
              <ColorField value={x.color} onChange={(v) => put('color', v)} />
              {toggle(x, put, 'spoiler', 'Mark as spoiler')}
              <Blocks
                blocks={x.blocks || []}
                nested
                files={files}
                autoSplit={autoSplit}
                onChange={(v) => put('blocks', v)}
              />
            </View>
          );
        }
        if (x.kind === 'Gallery') {
          return (
            <View>
              {f('images', 'Image URLs, one per line', { multiline: true })}
              <AttachmentChips
                imageFiles={imageFiles}
                label="Insert attached photo into Gallery:"
                onPick={(ref) => put('images', x.images ? `${x.images.trim()}\n${ref}` : ref)}
              />
            </View>
          );
        }
        if (x.kind === 'Buttons') return f('buttons', 'One button per line', buttonsHint);
        if (x.kind === 'Separator') {
          return (
            <View>
              {toggle(x, put, 'line', 'Show line')}
              {toggle(x, put, 'large', 'Large space')}
            </View>
          );
        }
        return (
          <View>
            {f('text', 'Content', { ...long, ...(autoSplit ? {} : { maxLength: 4000 }) })}
            <Text style={s.muted}>Accessory</Text>
            <View style={{ flexDirection: 'row', gap: 6, marginBottom: 8 }}>
              {sides.map(([v, label]) => (
                <View key={label} style={{ flex: 1 }}>
                  <Button quiet={(x.side || '') !== v} title={label} onPress={() => put('side', v)} />
                </View>
              ))}
            </View>
            {x.side === 'thumb' && (
              <>
                {f('thumb', 'Thumbnail URL')}
                <AttachmentChips
                  imageFiles={imageFiles}
                  label="Use attached photo as Thumbnail:"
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
