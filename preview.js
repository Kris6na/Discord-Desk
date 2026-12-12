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
const Picture = ({ url, half }) => <Image source={{ uri: url }} resizeMode="cover" style={{ width: half ? '49%' : '100%', height: half ? 110 : 180, borderRadius: 8 }} />;
const Box = ({ color, children }) => (
  <View style={{ backgroundColor: '#2B2D31', borderLeftWidth: 4, borderLeftColor: '#' + color.toString(16).padStart(6, '0'), borderRadius: 8, padding: 12, marginBottom: 8, gap: 8 }}>{children}</View>
);

export default function Preview({ message, channels }) {
  const embed = message.embeds?.[0];
  const md = (text) => <Markdown text={text} ch={channels} />;
  return (
    <View>
      <Text style={s.muted}>Preview (approximate)</Text>
      <View style={{ backgroundColor: '#313338', borderRadius: 12, padding: 12 }}>
        {message.content ? <View>{md(message.content)}</View> : null}
        {embed && <Box color={embed.color}>
          {embed.title ? <Text style={[white, { fontWeight: '700' }]}>{embed.title}</Text> : null}
          <View>{md(embed.description)}</View>
          {embed.image && <Picture url={embed.image.url} />}
        </Box>}
        {message.components?.map((box, b) => <Box key={b} color={box.accent_color}>
          {box.components.map((p, i) => {
            if (p.type === 10) return <View key={i}>{md(p.content)}</View>;
            if (p.type === 12) return <View key={i} style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', gap: 4 }}>
              {p.items.map((x, n) => <Picture key={n} url={x.media.url} half={p.items.length > 1} />)}</View>;
            return <View key={i} style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
              {p.components.map((x, n) => <Text key={n} style={[white, { backgroundColor: '#4E5058', borderRadius: 8, padding: 10 }]}>{x.label} ↗</Text>)}</View>;
          })}
        </Box>)}
      </View>
    </View>
  );
}
