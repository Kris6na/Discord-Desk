import { View, Text, Switch } from 'react-native';
import { Field, Button, Section, s, c } from './ui';
import List from './list';
import ColorField from './color';

const input = (item, set) => (k, label, extra) =>
  <Field label={label} value={item[k] || ''} onChangeText={(v) => set(k, v)} {...extra} />;
const toggle = (item, set, k, label) => (
  <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginVertical: 8 }}>
    <Text style={s.text}>{label}</Text>
    <Switch value={!!item[k]} onValueChange={(v) => set(k, v)} trackColor={{ true: c.accent }} />
  </View>
);
const long = { multiline: true, autoCapitalize: 'sentences' };

export const Embeds = ({ embeds, onChange }) => (
  <List items={embeds} onChange={onChange} name="Embed" max={10} adds={[['Add embed', {}]]} render={(e, set) => {
    const f = input(e, set);
    return <View>
      <Section title="Author">{f('author', 'Name', { maxLength: 256 })}{f('authorUrl', 'Link')}{f('authorIcon', 'Icon URL')}</Section>
      <Section title="Body" start>
        {f('title', 'Title', { maxLength: 256 })}{f('body', 'Description', { ...long, maxLength: 4096 })}{f('url', 'Title link')}
        <ColorField value={e.color} onChange={(v) => set('color', v)} />
      </Section>
      <Section title="Fields">
        <List items={e.fields || []} onChange={(v) => set('fields', v)} name="Field" max={25} adds={[['Add field', {}]]}
          render={(x, put) => <View>{input(x, put)('name', 'Name', { maxLength: 256 })}{input(x, put)('value', 'Value', { ...long, maxLength: 1024 })}{toggle(x, put, 'inline', 'Inline')}</View>} />
      </Section>
      <Section title="Images">{f('images', 'Image URLs, one per line (up to 4)', { multiline: true })}{f('thumb', 'Thumbnail URL')}</Section>
      <Section title="Footer">
        {f('footer', 'Footer text', { maxLength: 2048 })}{f('footerIcon', 'Footer icon URL')}
        {f('time', 'Timestamp', { placeholder: 'YYYY-MM-DD hh:mm, or now' })}
      </Section>
    </View>;
  }} />
);

const buttonsHint = { multiline: true, placeholder: 'Label | https://… | 📰' };
const inner = [['Text', { kind: 'Text' }], ['Gallery', { kind: 'Gallery' }], ['Link buttons', { kind: 'Buttons' }], ['Separator', { kind: 'Separator', line: true }]];
const outer = [['Container', { kind: 'Container' }], ...inner];
const sides = [['', 'None'], ['thumb', 'Thumbnail'], ['button', 'Link button']];

export const Blocks = ({ blocks, onChange, nested }) => (
  <List items={blocks} onChange={onChange} name="Block" max={30} adds={nested ? inner : outer} render={(x, put) => {
    const f = input(x, put);
    if (x.kind === 'Container') return <View>
      <ColorField value={x.color} onChange={(v) => put('color', v)} />
      {toggle(x, put, 'spoiler', 'Mark as spoiler')}
      <Blocks nested blocks={x.blocks || []} onChange={(v) => put('blocks', v)} />
    </View>;
    if (x.kind === 'Gallery') return f('images', 'Image URLs, one per line', { multiline: true });
    if (x.kind === 'Buttons') return f('buttons', 'One button per line', buttonsHint);
    if (x.kind === 'Separator') return <View>{toggle(x, put, 'line', 'Show line')}{toggle(x, put, 'large', 'Large space')}</View>;
    return <View>
      {f('text', 'Content', { ...long, maxLength: 4000 })}
      <Text style={s.muted}>Accessory</Text>
      <View style={{ flexDirection: 'row', gap: 6 }}>
        {sides.map(([v, label]) => <View key={label} style={{ flex: 1 }}><Button quiet={(x.side || '') !== v} title={label} onPress={() => put('side', v)} /></View>)}
      </View>
      {x.side === 'thumb' && f('thumb', 'Thumbnail URL')}
      {x.side === 'button' && f('buttons', 'Button', buttonsHint)}
    </View>;
  }} />
);
