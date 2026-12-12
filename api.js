async function call(url, options) {
  const res = await fetch(url, options);
  const text = await res.text();
  if (!res.ok) throw new Error(`${res.status}: ${text.slice(0, 300)}`);
  return text;
}
export async function discord(token, path, body) {
  const text = await call('https://discord.com/api/v10' + path, {
    method: body ? 'POST' : 'GET',
    headers: { Authorization: `Bot ${token}`, 'Content-Type': 'application/json',
      'User-Agent': 'DiscordBot (https://github.com/discord-desk, 1.0)' },
    body: body && JSON.stringify(body),
  });
  return JSON.parse(text);
}
const hex = (v) => parseInt((v || '4FB6A8').replace('#', ''), 16) || 0;
const lines = (v) => (v || '').split('\n').map((x) => x.trim()).filter(Boolean);
function container(b) {
  const parts = [];
  const text = [b.title && `## ${b.title}`, b.body].filter(Boolean).join('\n');
  if (text) parts.push({ type: 10, content: text });
  const images = lines(b.images);
  if (images.length) parts.push({ type: 12, items: images.map((url) => ({ media: { url } })) });
  const buttons = lines(b.buttons).map((line) => {
    const i = line.lastIndexOf('|');
    return { type: 2, style: 5, label: line.slice(0, Math.max(i, 0)).trim() || 'Open link', url: line.slice(i + 1).trim() };
  });
  if (buttons.length) parts.push({ type: 1, components: buttons });
  return { type: 17, accent_color: hex(b.color), components: parts };
}
export function buildMessage(type, f, mentions) {
  const base = { allowed_mentions: { parse: mentions ? ['everyone', 'roles', 'users'] : [] } };
  if (type === 'Plain') return { ...base, content: f.body || '' };
  if (type === 'Embed') return { ...base, embeds: [{ title: f.title || undefined, description: f.body || '',
    color: hex(f.color), image: f.image ? { url: f.image } : undefined }] };
  return { ...base, flags: 32768, components: (f.boxes || []).map(container) };
}
export function check(m) {
  if (m.content !== undefined) return !m.content.trim() ? 'Write a message.' : m.content.length > 2000 ? 'Over 2000 characters.' : '';
  if (m.embeds) {
    const e = m.embeds[0];
    return !e.description.trim() ? 'Write a message.' : e.description.length > 4096 ? 'Over 4096 characters.' : (e.title || '').length > 256 ? 'Title is over 256 characters.' : '';
  }
  let count = 0, chars = 0;
  if (!m.components.length) return 'Add a container.';
  for (const [n, box] of m.components.entries()) {
    const at = `Container ${n + 1}: `;
    if (!box.components.length) return at + 'add text, an image or a button.';
    count += 1;
    for (const p of box.components) {
      count += 1;
      if (p.type === 10) chars += p.content.length;
      if (p.type === 12 && p.items.length > 10) return at + 'use 10 images or fewer.';
      if (p.type === 12 && p.items.some((x) => !/^https?:\/\/\S+$/.test(x.media.url))) return at + 'image links must start with http.';
      if (p.type === 1) {
        count += p.components.length;
        if (p.components.length > 5) return at + 'use 5 buttons or fewer.';
        if (p.components.some((x) => !/^https?:\/\/\S+$/.test(x.url) || x.label.length > 80)) return at + 'check button links and labels (80 characters max).';
      }
    }
  }
  return count > 40 ? 'Over 40 components.' : chars > 4000 ? 'Over 4000 characters in total.' : '';
}
