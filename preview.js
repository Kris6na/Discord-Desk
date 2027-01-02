import { useState, useMemo, memo } from 'react';
import { View, Text, Image, Pressable, Linking, StyleSheet } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { useTheme, RADIUS, FONT, showToast } from './ui';
import { formatDiscordTimestamp } from './mentions';
import { cutLabel } from './messageBuilder';

// Discord message bubble styles (preserved as Discord visual exception)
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

// Links the user chose to load, kept until the app closes
const loadedLinks = new Set();

// Remote images are not fetched until tapped. Local files show right away.
function LinkImage({ source, style, resizeMode }) {
  const uri = String(source?.uri || '');
  const [, redraw] = useState(0);
  if (!/^https?:/i.test(uri) || loadedLinks.has(uri)) {
    return <Image source={source} style={style} resizeMode={resizeMode} resizeMethod="resize" />;
  }
  const flat = StyleSheet.flatten(style) || {};
  const small = typeof flat.width === 'number' && flat.width < 60;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel="Load image"
      onPress={() => {
        loadedLinks.add(uri);
        redraw((n) => n + 1);
      }}
      style={[style, { backgroundColor: '#1E1F22', alignItems: 'center', justifyContent: 'center' }]}
    >
      <Text style={{ color: '#B5BAC1', fontSize: small ? 12 : 14 }}>{small ? '↓' : 'Load image'}</Text>
    </Pressable>
  );
}

function openPreviewUrl(url) {
  const clean = String(url || '').trim();
  if (!/^https?:\/\/\S+$/i.test(clean)) return;
  Linking.openURL(clean).catch(() => {
    showToast('Could not open link', 'Could not open this URL.', 'error');
  });
}

function isRenderableUri(uri) {
  return (
    typeof uri === 'string' &&
    /^(https?:|file:|content:|data:|ph:|assets-library:)/i.test(uri.trim())
  );
}

function classifyAttachment(file) {
  const name = String(file?.name || '').toLowerCase();
  const mime = String(file?.type || file?.mimeType || '').toLowerCase();

  if (
    file?.isImage ||
    mime.startsWith('image/') ||
    /\.(png|jpe?g|gif|webp|bmp|heic|heif)$/i.test(name)
  ) {
    return 'image';
  }
  if (
    file?.isVideo ||
    mime.startsWith('video/') ||
    /\.(mp4|mov|webm|mkv|avi|m4v)$/i.test(name)
  ) {
    return 'video';
  }
  if (
    file?.isAudio ||
    mime.startsWith('audio/') ||
    /\.(mp3|ogg|wav|m4a|flac|aac|opus)$/i.test(name)
  ) {
    return 'audio';
  }
  return 'file';
}

function formatBytes(bytes) {
  const n = Number(bytes);
  if (!Number.isFinite(n) || n <= 0) return '';
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / (1024 * 1024)).toFixed(2)} MB`;
}

function fileIconName(filename) {
  const lower = String(filename || '').toLowerCase();
  if (/\.(zip|rar|7z|tar|gz)$/i.test(lower)) return 'archive';
  if (/\.(pdf|txt|md|json|js|ts|jsx|tsx|py|html|css|csv|log|xml|yml|yaml)$/i.test(lower)) {
    return 'file-text';
  }
  return 'file';
}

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
      _cut: cutLabel(e),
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

function SpoilerMediaOverlay({ isSpoiler, children }) {
  const [revealed, setRevealed] = useState(false);
  if (!isSpoiler) return children;

  return (
    <Pressable onPress={() => setRevealed((v) => !v)} style={{ position: 'relative' }}>
      <View style={{ opacity: revealed ? 1 : 0.14 }}>{children}</View>
      {!revealed ? (
        <View
          style={{
            position: 'absolute',
            top: 0,
            right: 0,
            bottom: 0,
            left: 0,
            alignItems: 'center',
            justifyContent: 'center',
            backgroundColor: 'rgba(17, 18, 20, 0.55)',
          }}
        >
          <View
            style={{
              backgroundColor: '#111214',
              paddingHorizontal: 14,
              paddingVertical: 6,
              borderRadius: 999,
              borderWidth: 1,
              borderColor: '#3F4147',
            }}
          >
            <Text
              style={{
                fontFamily: FONT.medium,
                fontWeight: '700',
                fontSize: 12,
                color: '#DBDEE1',
                letterSpacing: 0.8,
              }}
            >
              SPOILER
            </Text>
          </View>
        </View>
      ) : null}
    </Pressable>
  );
}

function StandaloneAttachments({ files = [] }) {
  if (!files.length) return null;

  const imageFiles = files.filter(
    (f) => classifyAttachment(f) === 'image' && isRenderableUri(f.uri)
  );
  const otherFiles = files.filter(
    (f) => !(classifyAttachment(f) === 'image' && isRenderableUri(f.uri))
  );

  return (
    <View style={{ gap: 8, marginBottom: 8 }}>
      {imageFiles.length === 1 ? (
        <View
          style={{
            borderRadius: 8,
            overflow: 'hidden',
            backgroundColor: '#1E1F22',
            borderWidth: 1,
            borderColor: '#3F4147',
          }}
        >
          <SpoilerMediaOverlay
            isSpoiler={
              !!imageFiles[0].spoiler ||
              String(imageFiles[0].name || '').startsWith('SPOILER_')
            }
          >
            <LinkImage
              source={{ uri: imageFiles[0].uri }}
              resizeMode="cover"
              style={{ width: '100%', height: 190 }}
            />
          </SpoilerMediaOverlay>
        </View>
      ) : null}

      {imageFiles.length > 1 ? (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
          {imageFiles.map((file, idx) => {
            const isSpoiler =
              !!file.spoiler || String(file.name || '').startsWith('SPOILER_');
            return (
              <View
                key={file.id || `${file.name}-${idx}`}
                style={{
                  width: '48.8%',
                  borderRadius: 8,
                  overflow: 'hidden',
                  backgroundColor: '#1E1F22',
                  borderWidth: 1,
                  borderColor: '#3F4147',
                }}
              >
                <SpoilerMediaOverlay isSpoiler={isSpoiler}>
                  <LinkImage
                    source={{ uri: file.uri }}
                    resizeMode="cover"
                    style={{ width: '100%', height: 130 }}
                  />
                </SpoilerMediaOverlay>
              </View>
            );
          })}
        </View>
      ) : null}

      {otherFiles.map((file, idx) => {
        const kind = classifyAttachment(file);
        const isSpoiler = !!file.spoiler || String(file.name || '').startsWith('SPOILER_');
        const sizeLabel = formatBytes(file.size);
        const key = file.id || `${file.name}-${idx}`;

        if (kind === 'video') {
          return (
            <View
              key={key}
              style={{
                borderRadius: 8,
                overflow: 'hidden',
                backgroundColor: '#1E1F22',
                borderWidth: 1,
                borderColor: '#3F4147',
              }}
            >
              <SpoilerMediaOverlay isSpoiler={isSpoiler}>
                <View
                  style={{
                    aspectRatio: 16 / 9,
                    alignItems: 'center',
                    justifyContent: 'center',
                    padding: 12,
                  }}
                >
                  <View
                    style={{
                      width: 50,
                      height: 50,
                      borderRadius: 25,
                      backgroundColor: 'rgba(0, 0, 0, 0.72)',
                      borderWidth: 1,
                      borderColor: 'rgba(255, 255, 255, 0.2)',
                      alignItems: 'center',
                      justifyContent: 'center',
                    }}
                  >
                    <Feather name="play" size={22} color="#FFFFFF" style={{ marginLeft: 2 }} />
                  </View>

                  <View
                    style={{
                      position: 'absolute',
                      left: 10,
                      right: 10,
                      bottom: 8,
                      flexDirection: 'row',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: 8,
                    }}
                  >
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flex: 1 }}>
                      <Feather name="film" size={13} color="#949BA4" />
                      <Text
                        numberOfLines={1}
                        style={[white, { fontSize: 12, fontFamily: FONT.medium, flex: 1 }]}
                      >
                        {file.name}
                      </Text>
                    </View>
                    {sizeLabel ? (
                      <Text style={{ fontFamily: FONT.regular, fontSize: 11, color: '#949BA4' }}>
                        {sizeLabel}
                      </Text>
                    ) : null}
                  </View>
                </View>
              </SpoilerMediaOverlay>
            </View>
          );
        }

        if (kind === 'audio') {
          return (
            <View
              key={key}
              style={{
                backgroundColor: '#2B2D31',
                borderRadius: 8,
                padding: 12,
                borderWidth: 1,
                borderColor: '#3F4147',
                gap: 8,
              }}
            >
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                <View
                  style={{
                    width: 34,
                    height: 34,
                    borderRadius: 17,
                    backgroundColor: '#5865F2',
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}
                >
                  <Feather name="play" size={16} color="#FFFFFF" style={{ marginLeft: 2 }} />
                </View>
                <View style={{ flex: 1 }}>
                  <Text
                    numberOfLines={1}
                    style={[white, { fontFamily: FONT.medium, fontWeight: '700', fontSize: 14 }]}
                  >
                    {file.name}
                  </Text>
                  <Text style={{ fontFamily: FONT.regular, fontSize: 12, color: '#949BA4' }}>
                    {isSpoiler ? 'Spoiler Audio' : 'Audio'}
                    {sizeLabel ? ` • ${sizeLabel}` : ''}
                  </Text>
                </View>
              </View>
              <View
                style={{
                  height: 4,
                  borderRadius: 2,
                  backgroundColor: '#4E5058',
                  overflow: 'hidden',
                }}
              >
                <View style={{ width: '30%', height: '100%', backgroundColor: '#5865F2' }} />
              </View>
            </View>
          );
        }

        return (
          <View
            key={key}
            style={{
              backgroundColor: '#2B2D31',
              borderRadius: 8,
              padding: 10,
              borderWidth: 1,
              borderColor: '#3F4147',
              flexDirection: 'row',
              alignItems: 'center',
              gap: 10,
            }}
          >
            <View
              style={{
                width: 36,
                height: 36,
                borderRadius: 8,
                backgroundColor: '#1E1F22',
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <Feather name={fileIconName(file.name)} size={18} color="#949BA4" />
            </View>
            <View style={{ flex: 1 }}>
              <Text
                numberOfLines={1}
                style={[
                  white,
                  {
                    fontFamily: FONT.medium,
                    fontWeight: '700',
                    fontSize: 14,
                    color: isSpoiler ? '#949BA4' : '#00A8FC',
                  },
                ]}
              >
                {file.name}
              </Text>
              <Text
                numberOfLines={1}
                style={{ fontFamily: FONT.regular, fontSize: 12, color: '#949BA4' }}
              >
                {[isSpoiler ? 'SPOILER' : null, sizeLabel, file.description]
                  .filter(Boolean)
                  .join(' • ') || 'Attachment'}
              </Text>
            </View>
          </View>
        );
      })}
    </View>
  );
}

function inline(line, lookups) {
  if (!line) return '';
  return line.split(TOKEN).map((p, i) => {
    if (i % 2 === 0) return p;
    const wrap = (n, style) => (
      <Text key={i} style={style}>
        {inline(p.slice(n, -n), lookups)}
      </Text>
    );
    let m;
    if (p[0] === '`') return <Text key={i} style={code}>{p.slice(1, -1)}</Text>;
    if (p.startsWith('||')) {
      return (
        <Spoiler key={i}>
          {inline(p.slice(2, -2), lookups)}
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
    if (p[0] === '[') {
      const splitIdx = p.indexOf('](');
      const label = splitIdx > 1 ? p.slice(1, splitIdx) : p.slice(1, p.indexOf(']'));
      const url = splitIdx > 1 ? p.slice(splitIdx + 2, -1) : '';
      return (
        <Text key={i} style={link} onPress={url ? () => openPreviewUrl(url) : undefined}>
          {label}
        </Text>
      );
    }
    if ((m = p.match(/^<(a?):\w+:(\d+)>$/))) {
      return (
        <LinkImage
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
      const found = lookups.chMap.get(p.slice(2, -1))?.name?.split(' in ')[0];
      return <Text key={i} style={pill}>{found || '#channel'}</Text>;
    }
    if (p.startsWith('<@&')) {
      const role = lookups.roleMap.get(p.slice(3, -1))?.name;
      return <Text key={i} style={pill}>{role ? `@${role}` : '@role'}</Text>;
    }
    if (p.startsWith('<@')) {
      const uid = p.replace(/^<@!?/, '').replace(/>$/, '');
      const mem = lookups.memberMap.get(uid);
      return <Text key={i} style={pill}>{mem ? `@${mem.name}` : '@user'}</Text>;
    }
    if (p[0] === '@') return <Text key={i} style={pill}>{p}</Text>;
    return (
      <Text key={i} style={link} onPress={() => openPreviewUrl(p)}>
        {p}
      </Text>
    );
  });
}

function Markdown({ text = '', lookups }) {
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
      if (quote) {
        return (
          <View
            key={`${n}-${i}`}
            style={{ borderLeftWidth: 4, borderColor: '#4E5058', paddingLeft: 8 }}
          >
            <Text style={style}>{inline(line, lookups)}</Text>
          </View>
        );
      }
      return (
        <Text key={`${n}-${i}`} style={style}>
          {inline(line, lookups)}
        </Text>
      );
    });
  });
}

const CutLabel = ({ text }) =>
  text ? (
    <Text style={{ fontFamily: FONT.medium, fontSize: 12, color: '#949BA4' }}>{text}</Text>
  ) : null;

const Box = ({ color, fallbackBar, children }) => (
  <View
    style={{
      backgroundColor: '#2B2D31',
      borderLeftWidth: color == null && !fallbackBar ? 0 : 4,
      borderLeftColor:
        color == null ? fallbackBar : '#' + Number(color).toString(16).padStart(6, '0'),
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

const Btn = ({ b }) => {
  const hasUrl = Boolean(b?.url && /^https?:\/\/\S+$/i.test(String(b.url).trim()));
  const content = (
    <Text style={[white, { backgroundColor: '#4E5058', borderRadius: 8, padding: 10 }]}>
      {b.emoji && !b.emoji.id ? b.emoji.name + ' ' : ''}
      {b.emoji?.id ? (
        <LinkImage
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
  if (!hasUrl) return content;
  return (
    <Pressable
      onPress={() => openPreviewUrl(b.url)}
      style={({ pressed }) => ({ opacity: pressed ? 0.72 : 1 })}
    >
      {content}
    </Pressable>
  );
};

function ReplyBanner({ messageRef, replyInfo, chMap }) {
  const msgId = String(replyInfo?.messageId || messageRef?.message_id || '').trim();
  if (!replyInfo && !msgId) return null;
  const chHit = replyInfo?.channelId ? chMap.get(replyInfo.channelId) : null;
  const chLabel = chHit ? ` in ${chHit.label || chHit.name}` : '';
  const label = msgId
    ? `Replying to message #${msgId.slice(-6)}${chLabel}`
    : 'Replying to message (paste link in Editor)';

  return (
    <View
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        gap: 6,
        marginBottom: 8,
        paddingLeft: 14,
      }}
    >
      <View
        style={{
          width: 14,
          height: 10,
          borderLeftWidth: 2,
          borderTopWidth: 2,
          borderTopLeftRadius: 6,
          borderColor: '#4E5058',
          marginTop: 4,
        }}
      />
      <Feather name="corner-up-left" size={12} color="#949BA4" />
      <Text
        numberOfLines={1}
        style={{
          fontFamily: FONT.medium,
          fontSize: 12,
          color: '#B5BAC1',
          flex: 1,
        }}
      >
        {label}
      </Text>
    </View>
  );
}

function ThreadHeaderBanner({ threadInfo }) {
  if (!threadInfo) return null;
  const title = threadInfo.name || 'Untitled thread';
  const subtitle = threadInfo.isNewThread
    ? 'New thread'
    : threadInfo.parentTitle
    ? `Started from "${threadInfo.parentTitle}"`
    : threadInfo.parentId
    ? `Started from message #${threadInfo.parentId.slice(-6)}${
        threadInfo.channelName ? ` in ${threadInfo.channelName}` : ''
      }`
    : 'Attach to parent message (paste link or select in Editor)';

  return (
    <View
      style={{
        backgroundColor: '#2B2D31',
        borderRadius: RADIUS.field,
        borderWidth: 1,
        borderColor: '#3F4147',
        paddingHorizontal: 12,
        paddingVertical: 10,
        marginBottom: 10,
        flexDirection: 'row',
        alignItems: 'center',
        gap: 10,
      }}
    >
      <View
        style={{
          width: 32,
          height: 32,
          borderRadius: 16,
          backgroundColor: '#3C4270',
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        <Feather name="message-square" size={15} color="#C9CDFB" />
      </View>
      <View style={{ flex: 1 }}>
        <Text
          numberOfLines={1}
          style={{
            fontFamily: FONT.medium,
            fontWeight: '700',
            fontSize: 14,
            color: '#F2F3F5',
          }}
        >
          {title}
        </Text>
        <Text
          numberOfLines={1}
          style={{
            fontFamily: FONT.regular,
            fontSize: 12,
            color: '#949BA4',
            marginTop: 1,
          }}
        >
          {subtitle}
        </Text>
      </View>
    </View>
  );
}

function SenderHeader({ sender }) {
  if (!sender?.name && !sender?.isWebhook) return null;
  const displayName = (sender.name || (sender.isWebhook ? 'Webhook' : 'Bot')).trim();
  const avatarUrl = (sender.avatar || '').trim();
  const validAvatar = /^https?:\/\/\S+$/.test(avatarUrl);
  const nowStr = new Date().toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  const fallbackInitial = (displayName[0] || (sender.isWebhook ? 'W' : 'B')).toUpperCase();

  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, marginBottom: 10 }}>
      {validAvatar ? (
        <LinkImage source={{ uri: avatarUrl }} style={{ width: 36, height: 36, borderRadius: 18 }} />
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
            {fallbackInitial}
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

const MessageCard = memo(function MessageCard({
  message,
  lookups,
  files,
  partFiles,
  sender,
  replyInfo,
  showHeader,
  embedLimit = Infinity,
}) {
  const availableFiles = [...(partFiles || []), ...(files || [])];

  const resolveUrl = (url) => {
    const clean = String(url || '').trim();
    if (!clean) return '';
    if (!clean.startsWith('attachment://')) return clean;
    const name = clean.slice('attachment://'.length).trim();
    const hit =
      availableFiles.find((f) => f?.name === name) ||
      availableFiles.find(
        (f) => f?.name?.replace(/^SPOILER_/, '') === name.replace(/^SPOILER_/, '')
      );
    return hit?.uri || '';
  };

  const Picture = ({ url, style }) => {
    const resolved = resolveUrl(url);
    if (!isRenderableUri(resolved)) {
      return (
        <View
          style={[
            {
              width: '100%',
              height: 180,
              borderRadius: 8,
              backgroundColor: '#1E1F22',
              alignItems: 'center',
              justifyContent: 'center',
            },
            style,
          ]}
        >
          <Feather name="image" size={20} color="#6D6F78" />
        </View>
      );
    }
    return (
      <LinkImage
        source={{ uri: resolved }}
        resizeMode="cover"
        style={[{ width: '100%', height: 180, borderRadius: 8 }, style]}
      />
    );
  };

  const Icon = ({ url }) => {
    if (!url) return null;
    const resolved = resolveUrl(url);
    if (!isRenderableUri(resolved)) {
      return (
        <View
          style={{
            width: 22,
            height: 22,
            borderRadius: 11,
            backgroundColor: '#1E1F22',
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <Feather name="image" size={11} color="#6D6F78" />
        </View>
      );
    }
    return <Picture url={url} style={{ width: 22, height: 22, borderRadius: 11 }} />;
  };

  const usedInBody = new Set();
  const track = (u) => {
    const clean = String(u || '').trim();
    if (clean.startsWith('attachment://')) {
      usedInBody.add(clean.slice('attachment://'.length).trim());
    }
  };
  (message.embeds || []).forEach((e) => {
    track(e.image?.url);
    track(e.thumbnail?.url);
    track(e.author?.icon_url);
    track(e.footer?.icon_url);
  });
  const walkParts = (p) => {
    if (!p) return;
    if (p.type === 12) (p.items || []).forEach((x) => track(x.media?.url));
    if (p.type === 11) track(p.media?.url);
    p.components?.forEach(walkParts);
    if (p.accessory) walkParts(p.accessory);
  };
  (message.components || []).forEach(walkParts);

  const looseFiles = (partFiles || files || []).filter((f) => f && !usedInBody.has(f.name));
  const groupedEmbeds = groupEmbeds(message.embeds || []);
  const shownEmbeds =
    embedLimit < groupedEmbeds.length ? groupedEmbeds.slice(0, embedLimit) : groupedEmbeds;

  const md = (text) => <Markdown text={text} lookups={lookups} />;
  const part = (p, i) => {
    const cut = cutLabel(p);
    if (!cut) return block(p, i);
    return (
      <View key={i} style={{ gap: 4 }}>
        <CutLabel text={cut} />
        {block(p, i)}
      </View>
    );
  };
  const block = (p, i) => {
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
    <View style={{ backgroundColor: '#313338', borderRadius: RADIUS.field, padding: 12 }}>
      {showHeader && (
        <ReplyBanner
          messageRef={message.message_reference}
          replyInfo={replyInfo}
          chMap={lookups.chMap}
        />
      )}
      {showHeader && <SenderHeader sender={sender} />}
      {message.content ? <View style={{ marginBottom: 8 }}>{md(message.content)}</View> : null}
      {!message.components ? (
        <StandaloneAttachments files={looseFiles} />
      ) : looseFiles.length ? (
        <Text style={{ color: '#949BA4', fontSize: 12, marginBottom: 8 }}>
          Not shown by Discord: {looseFiles.map((f) => f.name).join(', ')}
        </Text>
      ) : null}
      {shownEmbeds.map((e, n) => (
        <Box key={n} color={e.color} fallbackBar="#4E5058">
          <CutLabel text={e._cut} />
          <View style={{ flexDirection: 'row', gap: 8 }}>
            <View style={{ flex: 1, gap: 6 }}>
              {e.author && (
                <Row>
                  <Icon url={e.author.icon_url} />
                  <Text
                    style={bold}
                    onPress={e.author.url ? () => openPreviewUrl(e.author.url) : undefined}
                  >
                    {e.author.name}
                  </Text>
                </Row>
              )}
              {e.title && (
                <Text
                  style={[bold, e.url && link]}
                  onPress={e.url ? () => openPreviewUrl(e.url) : undefined}
                >
                  {e.title}
                </Text>
              )}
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
                {[
                  e.footer?.text,
                  e.timestamp &&
                  e.timestamp !== 'invalid' &&
                  !isNaN(new Date(e.timestamp).getTime())
                    ? new Date(e.timestamp).toLocaleString()
                    : null,
                ]
                  .filter(Boolean)
                  .join(' • ')}
              </Text>
            </Row>
          )}
        </Box>
      ))}
      {shownEmbeds.length < groupedEmbeds.length ? (
        <Text style={{ fontFamily: FONT.regular, fontSize: 12, color: '#949BA4', marginTop: 2 }}>
          Showing {shownEmbeds.length} of {groupedEmbeds.length} embeds…
        </Text>
      ) : null}
      {message.components?.map((p, i) =>
        p.type !== 17 ? (
          part(p, i)
        ) : (
          <View key={i}>
            {p.spoiler && (
              <Text style={{ fontFamily: FONT.regular, fontSize: 12, color: '#949BA4', marginBottom: 4 }}>
                Hidden as spoiler
              </Text>
            )}
            <Box color={p.accent_color}>
              <CutLabel text={cutLabel(p)} />
              {(p.components || []).map(part)}
            </Box>
          </View>
        )
      )}
    </View>
  );
});

export default function Preview({
  message,
  parts,
  channels = [],
  roles = [],
  members = [],
  files = [],
  sender = null,
  replyInfo = null,
  threadInfo = null,
  limit = Infinity,
  embedLimit = Infinity,
}) {
  const { colors, styles } = useTheme();
  const lookups = useMemo(
    () => ({
      chMap: new Map((channels || []).map((x) => [x.id, x])),
      roleMap: new Map((roles || []).map((x) => [x.id, x])),
      memberMap: new Map((members || []).map((x) => [x.id, x])),
    }),
    [channels, roles, members]
  );

  const list = parts && parts.length ? parts : [{ message, files }];
  const previewLabel = threadInfo
    ? list.length > 1
      ? `Preview — Thread with ${list.length} sequential messages`
      : 'Preview — Thread message (approximate)'
    : replyInfo
    ? list.length > 1
      ? `Preview — Reply auto-splits into ${list.length} messages`
      : 'Preview — Reply (approximate)'
    : list.length > 1
    ? `Preview — Auto-splits into ${list.length} sequential messages`
    : 'Preview (approximate)';

  return (
    <View>
      <Text style={styles.muted}>{previewLabel}</Text>
      <ThreadHeaderBanner threadInfo={threadInfo} />
      <View
        style={[
          { gap: 12 },
          threadInfo && {
            borderLeftWidth: 3,
            borderLeftColor: '#4E5058',
            paddingLeft: 10,
          },
        ]}
      >
        {list.slice(0, limit).map((p, idx) => (
          <View key={idx}>
            {list.length > 1 && (
              <Text style={[styles.smallMedium, { color: colors.accent, marginBottom: 4 }]}>
                Message {idx + 1} of {list.length}
              </Text>
            )}
            <MessageCard
              message={p.message}
              lookups={lookups}
              files={files}
              partFiles={p.files}
              sender={sender}
              replyInfo={threadInfo ? null : replyInfo}
              showHeader={idx === 0}
              embedLimit={embedLimit}
            />
          </View>
        ))}
      </View>
    </View>
  );
}
