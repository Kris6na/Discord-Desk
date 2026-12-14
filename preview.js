import { useState } from 'react';
import { View, Text, Image } from 'react-native';
import { s, c, FONT } from './ui';
import { formatDiscordTimestamp } from './mentions';

const white = { fontFamily: FONT.regular, color: '#DBDEE1', fontSize: 15, lineHeight: 21 };
const code = { fontFamily: FONT.mono, backgroundColor: '#1E1F22' };
const pill = { fontFamily: FONT.medium, color: '#C9CDFB', backgroundColor: '#3C4270' };
const timePill = {
  fontFamily: FONT.regular,
  color: '#DBDEE1',
  backgroundColor: 'rgba(255,255,255,0.09)',
};
const link = { color: '#00A8FC' };

const TOKEN =
  /(`[^`]+`|\|\|.+?\|\||\*\*\*.+?\*\*\*|\*\*.+?\*\*|__.+?__|~~.+?~~|\*[^*]+\*|\b_[^_]+_\b|\[[^\]]+\]\(https?:\/\/[^)\s]+\)|<a?:\w+:\d+>|<[@#][!&]?\d+>|<t:-?\d+(?::[tTdDfFR])?>|@everyone|@here|https?:\/\/\S+)/;

function groupEmbeds(embeds = []) {
  const out = [];
  for (const e of embeds) {
    const prev = out[out.length - 1];
    const isExtraImage =
      prev &&
      e.url &&
      prev.url === e.url &&
      e.image?.url &&
      !e.title &&
      !e.description &&
      !e.author &&
      !e.footer &&
      !e.thumbnail &&
      (!e.fields || e.fields.length === 0);
    if (isExtraImage) {
      prev._images.push(e.image.url);
      continue;
    }
    out.push({
      ...e,
      _images: e.image?.url ? [e.image.url] : [],
    });
  }
  return out;
}

function Spoiler({ children }) {
  const [shown, setShown] = useState(false);
  return (
    <Text
      onPress={() => setShown(!shown)}
      style={{
        backgroundColor: shown ? '#45474D' : '#1E1F22',
        color: shown ? white.color : 'transparent',
      }}
    >
      {children}
    </Text>
  );
}

function inline(line, ch, roles, members) {
  return line.split(TOKEN).map((p, i) => {
    if (i % 2 === 0) return p;
    const wrap = (n, style) => (
      <Text key={i} style={style}>
        {inline(p.slice(n, -n), ch, roles, members)}
      </Text>
    );
    let m;
    if (p[0] === '`') return <Text key={i} style={code}>{p.slice(1, -1)}</Text>;
    if (p.startsWith('||')) {
      return (
        <Spoiler key={i}>
          {inline(p.slice(2, -2), ch, roles, members)}
        </Spoiler>
      );
    }
    if (p.startsWith('***')) {
      return wrap(3, { fontFamily: FONT.medium, fontWeight: '700', fontStyle: 'italic' });
    }
    if (p.startsWith('**')) return wrap(2, { fontFamily: FONT.medium, fontWeight: '700' });
    if (p.startsWith('__')) return wrap(2, { textDecorationLine: 'underline' });
    if (p.startsWith('~~')) return wrap(2, { textDecorationLine: 'line-through' });
    if (p[0] === '*' || p[0] === '_') return wrap(1, { fontStyle: 'italic' });
    if (p[0] === '[') return <Text key={i} style={link}>{p.slice(1, p.indexOf(']'))}</Text>;
    if ((m = p.match(/^<(a?):\w+:(\d+)>$/))) {
      return (
        <Image
          key={i}
          source={{
            uri: `https://cdn.discordapp.com/emojis/${m[2]}.${m[1] ? 'gif' : 'png'}`,
          }}
          style={{ width: 20, height: 20 }}
        />
      );
    }
    if ((m = p.match(/^<t:(-?\d+)(?::([tTdDfFR]))?>$/))) {
      return (
        <Text key={i} style={timePill}>
          {' '}{formatDiscordTimestamp(Number(m[1]), m[2] || 'f')}{' '}
        </Text>
      );
    }
    if (p.startsWith('<#')) {
      const found = ch.find((x) => x.id === p.slice(2, -1))?.name?.split(' in ')[0];
      return <Text key={i} style={pill}>{found || '#channel'}</Text>;
    }
    if (p.startsWith('<@&')) {
      const role = roles.find((x) => x.id === p.slice(3, -1))?.name;
      return <Text key={i} style={pill}>{role ? `@${role}` : '@role'}</Text>;
    }
    if (p.startsWith('<@')) {
      const uid = p.replace(/^<@!?/, '').replace(/>$/, '');
      const mem = (members || []).find((x) => x.id === uid);
      return <Text key={i} style={pill}>{mem ? `@${mem.name}` : '@user'}</Text>;
    }
    if (p[0] === '@') return <Text key={i} style={pill}>{p}</Text>;
    return <Text key={i} style={link}>{p}</Text>;
  });
}

function Markdown({ text = '', ch, roles, members }) {
  let quoteAll = false;
  return text.split('```').map((chunk, n, all) => {
    if (n % 2 && n < all.length - 1) {
      return (
        <Text key={n} style={[white, code, { padding: 8, borderRadius: 6 }]}>
          {chunk.replace(/^\w*\n/, '').replace(/\n$/, '')}
        </Text>
      );
    }
    return chunk.split('\n').map((raw, i) => {
      let line = raw;
      let style = white;
      let quote = quoteAll;
      let m;
      if (line.startsWith('>>> ')) {
        quoteAll = true;
        quote = true;
        line = line.slice(4);
      } else if (line.startsWith('> ')) {
        quote = true;
        line = line.slice(2);
      }
      if ((m = line.match(/^(#{1,3}) (.*)/))) {
        style = [
          white,
          {
            fontFamily: FONT.medium,
            fontWeight: '700',
            fontSize: 24 - m[1].length * 3,
            lineHeight: 28,
          },
        ];
        line = m[2];
      } else if (line.startsWith('-# ')) {
        style = [white, { fontSize: 12, color: '#949BA4' }];
        line = line.slice(3);
      } else {
        line = line.replace(/^(\s*)[-*] /, '$1• ');
      }
      return (
        <View
          key={`${n}-${i}`}
          style={quote && { borderLeftWidth: 4, borderColor: '#4E5058', paddingLeft: 8 }}
        >
          <Text style={style}>{inline(line, ch, roles, members)}</Text>
        </View>
      );
    });
  });
}

const Box = ({ color, children }) => (
  <View
    style={{
      backgroundColor: '#2B2D31',
      borderLeftWidth: color == null ? 0 : 4,
      borderLeftColor:
        color == null ? undefined : '#' + Number(color).toString(16).padStart(6, '0'),
      borderRadius: 8,
      padding: 12,
      marginBottom: 8,
      gap: 8,
    }}
  >
    {children}
  </View>
);

const Row = ({ children }) => (
  <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, alignItems: 'center' }}>
    {children}
  </View>
);

const bold = [white, { fontFamily: FONT.medium, fontWeight: '700' }];

const Btn = ({ b }) => (
  <Text style={[white, { backgroundColor: '#4E5058', borderRadius: 8, padding: 10 }]}>
    {b.emoji && !b.emoji.id ? b.emoji.name + ' ' : ''}
    {b.emoji?.id ? (
      <Image
        source={{
          uri: `https://cdn.discordapp.com/emojis/${b.emoji.id}.${
            b.emoji.animated ? 'gif' : 'png'
          }`,
        }}
        style={{ width: 18, height: 18 }}
      />
    ) : null}
    {b.emoji?.id ? ' ' : ''}
    {b.label} ↗
  </Text>
);

function SenderHeader({ sender }) {
  if (!sender?.name && !sender?.isWebhook) return null;
  const displayName = (sender.name || 'Webhook').trim();
  const avatarUrl = (sender.avatar || '').trim();
  const validAvatar = /^https?:\/\/\S+$/.test(avatarUrl);
  const nowStr = new Date().toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });

  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, marginBottom: 10 }}>
      {validAvatar ? (
        <Image source={{ uri: avatarUrl }} style={{ width: 36, height: 36, borderRadius: 18 }} />
      ) : (
        <View
          style={{
            width: 36,
            height: 36,
            borderRadius: 18,
            backgroundColor: '#5865F2',
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <Text
            style={{ fontFamily: FONT.medium, color: '#FFFFFF', fontWeight: '700', fontSize: 16 }}
          >
            {(displayName[0] || 'W').toUpperCase()}
          </Text>
        </View>
      )}
      <View style={{ flex: 1 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
          <Text style={[white, { fontFamily: FONT.medium, fontWeight: '700', fontSize: 15 }]}>
            {displayName}
          </Text>
          <View
            style={{
              backgroundColor: '#5865F2',
              borderRadius: 4,
              paddingHorizontal: 5,
              paddingVertical: 1,
            }}
          >
            <Text
              style={{ fontFamily: FONT.medium, color: '#FFFFFF', fontSize: 10, fontWeight: '700' }}
            >
              APP
            </Text>
          </View>
          <Text style={{ fontFamily: FONT.regular, color: '#949BA4', fontSize: 12 }}>
            Today at {nowStr}
          </Text>
        </View>
      </View>
    </View>
  );
}

function EmbedImageCollage({ urls, Picture }) {
  const list = (urls || []).slice(0, 4);
  if (list.length === 0) return null;
  if (list.length === 1) {
    return <Picture url={list[0]} />;
  }
  if (list.length === 2) {
    return (
      <View style={{ flexDirection: 'row', gap: 4, borderRadius: 8, overflow: 'hidden' }}>
        <Picture url={list[0]} style={{ flex: 1, height: 150, borderRadius: 0 }} />
        <Picture url={list[1]} style={{ flex: 1, height: 150, borderRadius: 0 }} />
      </View>
    );
  }
  if (list.length === 3) {
    return (
      <View style={{ flexDirection: 'row', gap: 4, borderRadius: 8, overflow: 'hidden' }}>
        <Picture url={list[0]} style={{ flex: 1, height: 184, borderRadius: 0 }} />
        <View style={{ flex: 1, gap: 4 }}>
          <Picture url={list[1]} style={{ width: '100%', height: 90, borderRadius: 0 }} />
          <Picture url={list[2]} style={{ width: '100%', height: 90, borderRadius: 0 }} />
        </View>
      </View>
    );
  }
  return (
    <View style={{ gap: 4, borderRadius: 8, overflow: 'hidden' }}>
      <View style={{ flexDirection: 'row', gap: 4 }}>
        <Picture url={list[0]} style={{ flex: 1, height: 110, borderRadius: 0 }} />
        <Picture url={list[1]} style={{ flex: 1, height: 110, borderRadius: 0 }} />
      </View>
      <View style={{ flexDirection: 'row', gap: 4 }}>
        <Picture url={list[2]} style={{ flex: 1, height: 110, borderRadius: 0 }} />
        <Picture url={list[3]} style={{ flex: 1, height: 110, borderRadius: 0 }} />
      </View>
    </View>
  );
}

function MessageCard({ message, channels, roles, members, files, partFiles, sender, showHeader }) {
  const resolveUrl = (url) => {
    if (!url || !url.startsWith('attachment://')) return url;
    const name = url.slice('attachment://'.length);
    return files.find((f) => f.name === name)?.uri || url;
  };

  const Picture = ({ url, style }) => (
    <Image
      source={{ uri: resolveUrl(url) }}
      resizeMode="cover"
      style={[{ width: '100%', height: 180, borderRadius: 8 }, style]}
    />
  );
  const Icon = ({ url }) =>
    url ? <Picture url={url} style={{ width: 22, height: 22, borderRadius: 11 }} /> : null;

  const usedInBody = new Set();
  const track = (u) => {
    if (u && u.startsWith('attachment://')) usedInBody.add(u.slice('attachment://'.length));
  };
  (message.embeds || []).forEach((e) => {
    track(e.image?.url);
    track(e.thumbnail?.url);
    track(e.author?.icon_url);
    track(e.footer?.icon_url);
  });
  const walkParts = (p) => {
    if (p.type === 12) (p.items || []).forEach((x) => track(x.media?.url));
    if (p.type === 11) track(p.media?.url);
    p.components?.forEach(walkParts);
    if (p.accessory) walkParts(p.accessory);
  };
  (message.components || []).forEach(walkParts);

  const looseFiles = (partFiles || files).filter((f) => !usedInBody.has(f.name));
  const groupedEmbeds = groupEmbeds(message.embeds || []);

  const md = (text) => (
    <Markdown text={text} ch={channels} roles={roles} members={members} />
  );
  const part = (p, i) => {
    if (p.type === 10) return <View key={i}>{md(p.content)}</View>;
    if (p.type === 14) {
      return (
        <View
          key={i}
          style={{
            height: 1,
            backgroundColor: p.divider ? '#4E5058' : 'transparent',
            marginVertical: (p.spacing || 1) * 4,
          }}
        />
      );
    }
    if (p.type === 12) {
      return (
        <Row key={i}>
          {(p.items || []).map((x, n) => (
            <Picture
              key={n}
              url={x.media?.url}
              style={(p.items || []).length > 1 && { width: '48%', height: 110 }}
            />
          ))}
        </Row>
      );
    }
    if (p.type === 1) {
      return (
        <Row key={i}>
          {(p.components || []).map((b, n) => (
            <Btn key={n} b={b} />
          ))}
        </Row>
      );
    }
    const a = p.accessory;
    return (
      <View key={i} style={{ flexDirection: 'row', gap: 8 }}>
        <View style={{ flex: 1 }}>{(p.components || []).map(part)}</View>
        {a?.type === 11 ? (
          <Picture url={a.media?.url} style={{ width: 80, height: 80 }} />
        ) : a ? (
          <Btn b={a} />
        ) : null}
      </View>
    );
  };

  return (
    <View style={{ backgroundColor: '#313338', borderRadius: 12, padding: 12 }}>
      {showHeader && <SenderHeader sender={sender} />}
      {message.content ? <View style={{ marginBottom: 8 }}>{md(message.content)}</View> : null}
      {groupedEmbeds.map((e, n) => (
        <Box key={n} color={e.color}>
          <View style={{ flexDirection: 'row', gap: 8 }}>
            <View style={{ flex: 1, gap: 6 }}>
              {e.author && (
                <Row>
                  <Icon url={e.author.icon_url} />
                  <Text style={bold}>{e.author.name}</Text>
                </Row>
              )}
              {e.title && <Text style={[bold, e.url && link]}>{e.title}</Text>}
              {e.description && <View>{md(e.description)}</View>}
            </View>
            {e.thumbnail && <Picture url={e.thumbnail.url} style={{ width: 70, height: 70 }} />}
          </View>
          {e.fields && e.fields.length > 0 && (
            <Row>
              {e.fields.map((x, i) => (
                <View key={i} style={{ width: x.inline ? '30%' : '100%' }}>
                  <Text style={bold}>{x.name}</Text>
                  {md(x.value)}
                </View>
              ))}
            </Row>
          )}
          <EmbedImageCollage urls={e._images} Picture={Picture} />
          {(e.footer || e.timestamp) && (
            <Row>
              <Icon url={e.footer?.icon_url} />
              <Text style={[white, { fontSize: 12 }]}>
                {[e.footer?.text, e.timestamp && e.timestamp !== 'invalid' && !isNaN(new Date(e.timestamp).getTime()) ? new Date(e.timestamp).toLocaleString() : null]
                  .filter(Boolean)
                  .join(' • ')}
              </Text>
            </Row>
          )}
        </Box>
      ))}
      {message.components?.map((p, i) =>
        p.type !== 17 ? (
          part(p, i)
        ) : (
          <View key={i}>
            {p.spoiler && <Text style={s.muted}>Hidden as spoiler</Text>}
            <Box color={p.accent_color}>{(p.components || []).map(part)}</Box>
          </View>
        )
      )}
      {looseFiles.length > 0 && (
        <View style={{ gap: 8, marginTop: 4 }}>
          {looseFiles.map((file) =>
            file.isImage ? (
              <View key={file.id}>
                {file.spoiler && <Text style={s.muted}>SPOILER — {file.name}</Text>}
                <Image
                  source={{ uri: file.uri }}
                  resizeMode="cover"
                  style={{ width: '100%', height: 180, borderRadius: 8 }}
                />
              </View>
            ) : (
              <View
                key={file.id}
                style={{
                  backgroundColor: '#2B2D31',
                  borderRadius: 8,
                  padding: 10,
                  borderWidth: 1,
                  borderColor: '#3F4147',
                }}
              >
                <Text style={[white, { fontFamily: FONT.medium, fontWeight: '700' }]}>
                  📎 {file.name}
                </Text>
                {file.description ? (
                  <Text style={[white, { fontSize: 12, color: '#949BA4' }]}>
                    {file.description}
                  </Text>
                ) : null}
              </View>
            )
          )}
        </View>
      )}
    </View>
  );
}

export default function Preview({
  message,
  parts,
  channels = [],
  roles = [],
  members = [],
  files = [],
  sender = null,
}) {
  const list = parts && parts.length ? parts : [{ message, files }];
  return (
    <View>
      <Text style={s.muted}>
        {list.length > 1
          ? `Preview — Auto-splits into ${list.length} sequential messages`
          : 'Preview (approximate)'}
      </Text>
      {list.length > 1 && (
        <View
          style={{
            backgroundColor: c.card,
            borderLeftWidth: 4,
            borderLeftColor: c.accent,
            borderRadius: 10,
            padding: 10,
            marginBottom: 8,
          }}
        >
          <Text style={s.text}>Your message will be sent in {list.length} parts in exact order.</Text>
        </View>
      )}
      <View style={{ gap: 12 }}>
        {list.map((p, idx) => (
          <View key={idx}>
            {list.length > 1 && (
              <Text
                style={[
                  s.muted,
                  { fontFamily: FONT.medium, fontWeight: '700', color: c.accent },
                ]}
              >
                Message {idx + 1} of {list.length}
              </Text>
            )}
            <MessageCard
              message={p.message}
              channels={channels}
              roles={roles}
              members={members}
              files={files}
              partFiles={p.files}
              sender={sender}
              showHeader={idx === 0}
            />
          </View>
        ))}
      </View>
    </View>
  );
}
