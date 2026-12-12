import { useState } from 'react';
import { View, Text, Image } from 'react-native';
import { s } from './ui';

const white = { color: '#DBDEE1', fontSize: 15, lineHeight: 21 };
const code = { fontFamily: 'monospace', backgroundColor: '#1E1F22' };
const pill = { color: '#C9CDFB', backgroundColor: '#3C4270' };
const link = { color: '#00A8FC' };
const TOKEN = /(`[^`]+`|\|\|.+?\|\||\*\*.+?\*\*|__.+?__|~~.+?~~|\*[^*]+\*|\b_[^_]+_\b|\[[^\]]+\]\(https?:\/\/[^)\s]+\)|<a?:\w+:\d+>|<[@#][!&]?\d+>|<t:-?\d+(?::\w)?>|@everyone|@here|https?:\/\/\S+)/;

function Spoiler({ children }) {
  const [shown, setShown] = useState(false);
  return <Text onPress={() => setShown(!shown)} style={{ backgroundColor: shown ? '#45474D' : '#1E1F22', color: shown ? white.color : '#1E1F22' }}>{children}</Text>;
}
function inline(line, ch) {
  return line.split(TOKEN).map((p, i) => {
    if (i % 2 === 0) return p;
    const wrap = (n, style) => <Text key={i} style={style}>{inline(p.slice(n, -n), ch)}</Text>;
    let m;
    if (p[0] === '`') return <Text key={i} style={code}>{p.slice(1, -1)}</Text>;
    if (p.startsWith('||')) return <Spoiler key={i}>{p.slice(2, -2)}</Spoiler>;
    if (p.startsWith('**')) return wrap(2, { fontWeight: '700' });
    if (p.startsWith('__')) return wrap(2, { textDecorationLine: 'underline' });
    if (p.startsWith('~~')) return wrap(2, { textDecorationLine: 'line-through' });
    if (p[0] === '*' || p[0] === '_') return wrap(1, { fontStyle: 'italic' });
    if (p[0] === '[') return <Text key={i} style={link}>{p.slice(1, p.indexOf(']'))}</Text>;
    if ((m = p.match(/^<(a?):\w+:(\d+)>$/))) return <Image key={i} source={{ uri: `https://cdn.discordapp.com/emojis/${m[2]}.${m[1] ? 'gif' : 'png'}` }} style={{ width: 20, height: 20 }} />;
    if ((m = p.match(/^<t:(-?\d+)/))) return <Text key={i} style={code}>{new Date(m[1] * 1000).toLocaleString()}</Text>;
    if (p.startsWith('<#')) return <Text key={i} style={pill}>{ch.find((x) => x.id === p.slice(2, -1))?.name.split(' in ')[0] || '#channel'}</Text>;
    if (p.startsWith('<@')) return <Text key={i} style={pill}>{p[2] === '&' ? '@role' : '@user'}</Text>;
    if (p[0] === '@') return <Text key={i} style={pill}>{p}</Text>;
    return <Text key={i} style={link}>{p}</Text>;
  });
}
function Markdown({ text = '', ch }) {
  let quoteAll = false;
  return text.split('```').map((chunk, n, all) => {
    if (n % 2 && n < all.length - 1) return <Text key={n} style={[white, code, { padding: 8, borderRadius: 6 }]}>{chunk.replace(/^\w*\n/, '').replace(/\n$/, '')}</Text>;
    return chunk.split('\n').map((raw, i) => {
      let line = raw, style = white, quote = quoteAll, m;
      if (line.startsWith('>>> ')) { quoteAll = quote = true; line = line.slice(4); }
      else if (line.startsWith('> ')) { quote = true; line = line.slice(2); }
      if ((m = line.match(/^(#{1,3}) (.*)/))) { style = [white, { fontWeight: '700', fontSize: 24 - m[1].length * 3, lineHeight: 28 }]; line = m[2]; }
      else if (line.startsWith('-# ')) { style = [white, { fontSize: 12, color: '#949BA4' }]; line = line.slice(3); }
      else line = line.replace(/^(\s*)[-*] /, '$1•  ');
      return (
        <View key={`${n}-${i}`} style={quote && { borderLeftWidth: 4, borderColor: '#4E5058', paddingLeft: 8 }}>
          <Text style={style}>{inline(line, ch)}</Text>
        </View>
      );
    });
  });
}
const Picture = ({ url, style }) => <Image source={{ uri: url }} resizeMode="cover" style={[{ width: '100%', height: 180, borderRadius: 8 }, style]} />;
const Box = ({ color, children }) => (
  <View style={{ backgroundColor: '#2B2D31', borderLeftWidth: color === undefined ? 0 : 4, borderLeftColor: color === undefined ? undefined : '#' + color.toString(16).padStart(6, '0'), borderRadius: 8, padding: 12, marginBottom: 8, gap: 8 }}>{children}</View>
);
const Row = ({ children }) => <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, alignItems: 'center' }}>{children}</View>;
const Icon = ({ url }) => (url ? <Picture url={url} style={{ width: 22, height: 22, borderRadius: 11 }} /> : null);
const bold = [white, { fontWeight: '700' }];
const Btn = ({ b }) => <Text style={[white, { backgroundColor: '#4E5058', borderRadius: 8, padding: 10 }]}>
  {b.emoji && !b.emoji.id ? b.emoji.name + ' ' : ''}{b.emoji?.id ? <Image source={{ uri: `https://cdn.discordapp.com/emojis/${b.emoji.id}.png` }} style={{ width: 18, height: 18 }} /> : null} {b.label} ↗</Text>;

export default function Preview({ message, channels }) {
  const md = (text) => <Markdown text={text} ch={channels} />;
  const part = (p, i) => {
    if (p.type === 10) return <View key={i}>{md(p.content)}</View>;
    if (p.type === 14) return <View key={i} style={{ height: 1, backgroundColor: p.divider ? '#4E5058' : 'transparent', marginVertical: p.spacing * 4 }} />;
    if (p.type === 12) return <Row key={i}>{p.items.map((x, n) => <Picture key={n} url={x.media.url} style={p.items.length > 1 && { width: '48%', height: 110 }} />)}</Row>;
    if (p.type === 1) return <Row key={i}>{p.components.map((b, n) => <Btn key={n} b={b} />)}</Row>;
    const a = p.accessory;
    return <View key={i} style={{ flexDirection: 'row', gap: 8 }}>
      <View style={{ flex: 1 }}>{p.components.map(part)}</View>
      {a?.type === 11 ? <Picture url={a.media.url} style={{ width: 80, height: 80 }} /> : a ? <Btn b={a} /> : null}
    </View>;
  };
  return (
    <View>
      <Text style={s.muted}>Preview (approximate)</Text>
      <View style={{ backgroundColor: '#313338', borderRadius: 12, padding: 12 }}>
        {message.content ? <View style={{ marginBottom: 8 }}>{md(message.content)}</View> : null}
        {message.embeds?.map((e, n) => <Box key={n} color={e.color}>
          <View style={{ flexDirection: 'row', gap: 8 }}>
            <View style={{ flex: 1, gap: 6 }}>
              {e.author && <Row><Icon url={e.author.icon_url} /><Text style={bold}>{e.author.name}</Text></Row>}
              {e.title && <Text style={[bold, e.url && link]}>{e.title}</Text>}
              {e.description && <View>{md(e.description)}</View>}
            </View>
            {e.thumbnail && <Picture url={e.thumbnail.url} style={{ width: 70, height: 70 }} />}
          </View>
          <Row>{e.fields.map((x, i) => <View key={i} style={{ width: x.inline ? '30%' : '100%' }}><Text style={bold}>{x.name}</Text>{md(x.value)}</View>)}</Row>
          {e.image && <Picture url={e.image.url} />}
          {(e.footer || e.timestamp) && <Row><Icon url={e.footer?.icon_url} /><Text style={[white, { fontSize: 12 }]}>
            {[e.footer?.text, e.timestamp && new Date(e.timestamp).toLocaleString()].filter(Boolean).join(' • ')}</Text></Row>}
        </Box>)}
        {message.components?.map((p, i) => (p.type !== 17 ? part(p, i) : <View key={i}>
          {p.spoiler && <Text style={s.muted}>Hidden as spoiler</Text>}
          <Box color={p.accent_color}>{p.components.map(part)}</Box>
        </View>))}
      </View>
    </View>
  );
}
