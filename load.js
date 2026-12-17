import { escapeButtonPart } from './buttonline';

const hex = (n) => (n == null ? '' : n.toString(16).padStart(6, '0').toUpperCase());
const no = () => {
  throw new Error('This message has parts the app can’t edit yet, such as menus, action buttons or files.');
};

const line = (b) => {
  if (!b || b.style !== 5) no();
  const e = b.emoji;
  const emoji = e ? (e.id ? `<${e.animated ? 'a' : ''}:${e.name}:${e.id}>` : e.name) : '';
  return [b.label || '', b.url || '', emoji].map(escapeButtonPart).join(' | ');
};

// Image descriptions and spoilers, keyed by URL so they follow the image
const mediaMeta = (items) => {
  const out = {};
  for (const x of items) {
    if (x?.media?.url && (x.description || x.spoiler)) {
      out[x.media.url] = {
        ...(x.description ? { description: x.description } : {}),
        ...(x.spoiler ? { spoiler: true } : {}),
      };
    }
  }
  return out;
};

const disabledLinks = (buttons) => buttons.filter((b) => b?.disabled).map((b) => b.url);

function block(p, i) {
  if (!p || typeof p !== 'object') no();
  const id = `${Date.now()}-${i}-${Math.random()}`;
  if (p.type === 17) {
    return {
      id,
      kind: 'Container',
      color: hex(p.accent_color),
      spoiler: !!p.spoiler,
      blocks: (p.components || []).map(block),
    };
  }
  if (p.type === 10) return { id, kind: 'Text', text: p.content || '' };
  if (p.type === 14) return { id, kind: 'Separator', line: p.divider !== false, large: p.spacing === 2 };
  if (p.type === 12) {
    const items = Array.isArray(p.items) ? p.items : [];
    const urls = items.map((x) => x?.media?.url).filter(Boolean);
    return {
      id,
      kind: 'Gallery',
      images: urls.join('\n'),
      mediaMeta: mediaMeta(items),
    };
  }
  if (p.type === 1) {
    const buttons = Array.isArray(p.components) ? p.components : [];
    return {
      id,
      kind: 'Buttons',
      buttons: buttons.map(line).join('\n'),
      disabledLinks: disabledLinks(buttons),
    };
  }
  if (p.type === 9) {
    const a = p.accessory;
    const sideProps = !a
      ? {}
      : a.type === 11
      ? { side: 'thumb', thumb: a.media?.url || '', mediaMeta: mediaMeta([a]) }
      : { side: 'button', buttons: line(a), disabledLinks: disabledLinks([a]) };
    return {
      id,
      kind: 'Text',
      text: (p.components || []).map((x) => x?.content || '').join('\n'),
      ...sideProps,
    };
  }
  return no();
}

export function fromMessage(m) {
  const silent = !!(m.flags & 4096);
  const ref = m.message_reference;
  const replyTo =
    typeof m.reply_to === 'string' && m.reply_to.trim()
      ? m.reply_to.trim()
      : ref?.message_id
      ? ref.guild_id && ref.channel_id
        ? `https://discord.com/channels/${ref.guild_id}/${ref.channel_id}/${ref.message_id}`
        : String(ref.message_id)
      : '';
  const parentLink = String(
    m.parent_message_link || m.thread?.parent_message_link || ''
  ).trim();
  const profile = {
    username: m.username || '',
    avatar: m.avatar_url || '',
    threadName: m.thread_name || m.thread?.name || '',
    ...(replyTo ? { replyTo } : {}),
    ...(parentLink ? { parentLink } : {}),
  };
  if (m.flags & 32768) {
    return { type: 'Components', f: { silent, ...profile, blocks: (m.components || []).map(block) } };
  }
  const embeds = [];
  for (const [i, e] of (m.embeds || []).filter((x) => !x.type || x.type === 'rich').entries()) {
    const last = embeds[embeds.length - 1];
    const extra = last && e.url && last.link === e.url && e.image && !e.title && !e.description;
    if (extra) {
      last.images += `\n${e.image.url}`;
      continue;
    }
    embeds.push({
      id: `${Date.now()}-${i}`,
      link: e.url,
      title: e.title,
      url: e.url,
      body: e.description,
      color: hex(e.color),
      author: e.author?.name,
      authorUrl: e.author?.url,
      authorIcon: e.author?.icon_url,
      thumb: e.thumbnail?.url,
      images: e.image?.url || '',
      fields: (e.fields || []).map((x, n) => ({ ...x, id: `f${i}-${n}` })),
      footer: e.footer?.text,
      footerIcon: e.footer?.icon_url,
      time: e.timestamp,
    });
  }
  if (embeds.length) return { type: 'Embed', f: { silent, ...profile, above: m.content || '', embeds } };
  return { type: 'Plain', f: { silent, ...profile, body: m.content || '', noPreview: !!(m.flags & 4) } };
}

export function parseDiscohookJson(raw) {
  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new Error('Invalid JSON format. Check for missing brackets or quotes.');
  }
  if (parsed && Array.isArray(parsed.messages)) {
    const list = parsed.messages.map((x) => x?.data || x).filter((x) => x && typeof x === 'object');
    if (!list.length) throw new Error('No messages found in this Discohook backup.');
    return list;
  }
  if (Array.isArray(parsed)) {
    const list = parsed.filter((x) => x && typeof x === 'object');
    if (!list.length) throw new Error('JSON array has no message objects.');
    return list;
  }
  if (parsed && typeof parsed === 'object') return [parsed];
  throw new Error('Paste a valid JSON message object.');
}
