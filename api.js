async function call(url, options) {
  const res = await fetch(url, options);
  const text = await res.text();
  if (!res.ok) throw new Error(`${res.status}: ${text.slice(0, 300)}`);
  return text;
}
export async function discord(token, path, body, method) {
  const text = await call('https://discord.com/api/v10' + path, {
    method: method || (body ? 'POST' : 'GET'),
    headers: { Authorization: `Bot ${token}`, 'Content-Type': 'application/json',
      'User-Agent': 'DiscordBot (https://github.com/discord-desk, 1.0)' },
    body: body && JSON.stringify(body),
  });
  return JSON.parse(text);
}
const hex = (v) => parseInt((v || '4FB6A8').replace('#', ''), 16) || 0;
const lines = (v) => (v || '').split('\n').map((x) => x.trim()).filter(Boolean);
const media = (url) => (url ? { url: url.trim() } : undefined);
function button(line) {
  const [label, url = '', emoji] = line.split('|').map((x) => x.trim());
  const m = emoji && emoji.match(/^<(a?):(\w+):(\d+)>$/);
  return { type: 2, style: 5, label: label || 'Open link', url,
    emoji: m ? { animated: !!m[1], name: m[2], id: m[3] } : emoji ? { name: emoji } : undefined };
}
function block(b) {
  if (b.kind === 'Container') return { type: 17, accent_color: b.color ? hex(b.color) : undefined, spoiler: !!b.spoiler, components: (b.blocks || []).map(block) };
  if (b.kind === 'Separator') return { type: 14, divider: !!b.line, spacing: b.large ? 2 : 1 };
  if (b.kind === 'Gallery') return { type: 12, items: lines(b.images).map((u) => ({ media: media(u) })) };
  if (b.kind === 'Buttons') return { type: 1, components: lines(b.buttons).map(button) };
  const text = { type: 10, content: b.text || '' };
  if (!b.side) return text;
  const side = b.side === 'thumb' ? (b.thumb ? { type: 11, media: media(b.thumb) } : undefined) : lines(b.buttons).map(button)[0];
  return { type: 9, components: [text], accessory: side };
}
function stamp(v) {
  if (!v) return undefined;
  const d = v === 'now' ? new Date() : new Date(v.trim().replace(' ', 'T'));
  return isNaN(d) ? 'invalid' : d.toISOString();
}
function embed(e) {
  const images = lines(e.images);
  const url = e.url || (images.length > 1 ? images[0] : undefined);
  const main = {
    title: e.title || undefined, url, description: e.body || undefined, color: e.color ? hex(e.color) : undefined,
    author: e.author ? { name: e.author, url: e.authorUrl || undefined, icon_url: e.authorIcon || undefined } : undefined,
    thumbnail: media(e.thumb), image: media(images[0]),
    fields: (e.fields || []).map((x) => ({ name: x.name || '', value: x.value || '', inline: !!x.inline })),
    footer: e.footer ? { text: e.footer, icon_url: e.footerIcon || undefined } : undefined,
    timestamp: stamp(e.time),
  };
  return [main, ...images.slice(1, 4).map((u) => ({ url, image: media(u), fields: [] }))];
}
export function buildMessage(type, f, mentions) {
  const base = { allowed_mentions: { parse: mentions ? ['everyone', 'roles', 'users'] : [] } };
  const flags = (f.silent ? 4096 : 0) | (type === 'Plain' && f.noPreview ? 4 : 0);
  if (type === 'Plain') return { ...base, flags, content: f.body || '' };
  if (type === 'Embed') return { ...base, flags, content: f.above || '', embeds: (f.embeds || []).flatMap(embed) };
  return { ...base, flags: flags | 32768, components: (f.blocks || []).map(block) };
}
const web = (u) => !u || /^https?:\/\/\S+$/.test(u);
export function check(m) {
  if ((m.content || '').length > 2000) return 'Text is over 2000 characters.';
  if (m.embeds) {
    if (!m.embeds.length) return 'Add an embed.';
    if (m.embeds.length > 10) return 'Over 10 embeds (extra images count as embeds).';
    if (m.embeds.some((e) => e.timestamp === 'invalid')) return 'Use YYYY-MM-DD hh:mm for timestamps.';
    let total = 0;
    for (const [n, e] of m.embeds.entries()) {
      const at = `Embed ${n + 1}: `;
      if (!(e.title || e.description || e.author || e.footer || e.image || e.thumbnail || e.fields.length)) return at + 'it is empty.';
      if (e.fields.some((x) => !x.name.trim() || !x.value.trim() || x.name.length > 256 || x.value.length > 1024)) return at + 'check field names and values.';
      if ((e.title || '').length > 256 || (e.author?.name || '').length > 256) return at + 'title or author is over 256 characters.';
      if ((e.description || '').length > 4096 || (e.footer?.text || '').length > 2048) return at + 'text is too long.';
      if (![e.url, e.image?.url, e.thumbnail?.url, e.author?.icon_url, e.footer?.icon_url].every(web)) return at + 'links must start with http.';
      total += [e.title, e.description, e.author?.name, e.footer?.text, ...e.fields.flatMap((x) => [x.name, x.value])].join('').length;
    }
    return total > 6000 ? 'Embeds are over 6000 characters in total.' : '';
  }
  if (!m.components) return m.content.trim() ? '' : 'Write a message.';
  if (!m.components.length) return 'Add a block.';
  let count = 0, chars = 0, bad = '';
  const walk = (p) => {
    count += 1;
    if (p.type === 10) { chars += p.content.length; if (!p.content.trim()) bad = 'A text block is empty.'; }
    if ((p.type === 17 || p.type === 1) && !p.components.length) bad = 'A container or button row is empty.';
    if (p.type === 1 && p.components.length > 5) bad = 'Use 5 buttons or fewer per row.';
    if (p.type === 12 && (!p.items.length || p.items.length > 10)) bad = 'A gallery needs 1 to 10 images.';
    if (p.type === 12 && !p.items.every((x) => web(x.media.url))) bad = 'Image links must start with http.';
    if (p.type === 2 && (!p.url || !web(p.url) || p.label.length > 80)) bad = 'Check button links and labels.';
    if (p.type === 9 && !p.accessory) bad = 'A side block needs a thumbnail or button.';
    if (p.type === 11 && !web(p.media.url)) bad = 'Thumbnail links must start with http.';
    p.components?.forEach(walk);
    if (p.accessory) walk(p.accessory);
  };
  m.components.forEach(walk);
  return bad || (count > 40 ? 'Over 40 components.' : chars > 4000 ? 'Over 4000 characters in total.' : '');
}

export const isWebhook = (u) => /^https:\/\/(\w+\.)?discord(app)?\.com\/api\/(v\d+\/)?webhooks\/\d+\/[\w-]+$/.test(u || '');

export async function webhook(url, { id, body, method }) {
  const path = id ? `${url}/messages/${id}` : url;
  return JSON.parse(await call(`${path}?wait=true&with_components=true`, {
    method: method || 'POST', headers: { 'Content-Type': 'application/json' }, body: body && JSON.stringify(body),
  }));
}
export function editBody(m) {
  const v2 = !!(m.flags & 32768);
  const base = { allowed_mentions: m.allowed_mentions, flags: m.flags & (4 | 32768) };
  return v2 ? { ...base, content: null, embeds: [], components: m.components }
    : { ...base, content: m.content || '', embeds: m.embeds || [] };
}
