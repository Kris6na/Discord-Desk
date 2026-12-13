export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function call(url, options, attempt = 0) {
  const res = await fetch(url, options);
  const text = await res.text();
  if (res.status === 429 && attempt < 2) {
    let waitSec = Number(res.headers?.get?.('Retry-After')) || 1.5;
    try {
      const data = JSON.parse(text);
      if (data && typeof data.retry_after === 'number') waitSec = data.retry_after;
    } catch {}
    await sleep(Math.min(Math.max(waitSec * 1000 + 150, 500), 10000));
    return call(url, options, attempt + 1);
  }
  if (!res.ok) throw new Error(`${res.status}: ${text.slice(0, 300)}`);
  return text;
}

function makeRequest(body, files) {
  if (!files || !files.length) {
    return {
      headers: { 'Content-Type': 'application/json' },
      body: body && JSON.stringify(body),
    };
  }
  const form = new FormData();
  const attachments = files.map((file, idx) => ({
    id: idx,
    filename: file.name,
    ...(file.description ? { description: file.description } : {}),
  }));
  const payload = { ...(body || {}), attachments };
  form.append('payload_json', JSON.stringify(payload));
  files.forEach((file, idx) => {
    form.append(`files[${idx}]`, {
      uri: file.uri,
      name: file.name,
      type: file.mimeType || 'application/octet-stream',
    });
  });
  return { headers: {}, body: form };
}

export async function discord(token, path, body, method, files) {
  const req = makeRequest(body, files);
  const text = await call('https://discord.com/api/v10' + path, {
    method: method || (body || (files && files.length) ? 'POST' : 'GET'),
    headers: {
      Authorization: `Bot ${token}`,
      'User-Agent': 'DiscordBot (https://github.com/discord-desk, 1.0)',
      ...req.headers,
    },
    body: req.body,
  });
  return text ? JSON.parse(text) : {};
}

export async function fetchServerData(token) {
  const clean = (token || '').trim();
  if (!clean) throw new Error('Enter a bot token first.');
  const guilds = await discord(clean, '/users/@me/guilds');
  if (!Array.isArray(guilds) || !guilds.length) {
    return { list: [], roles: [], emojis: [], members: [] };
  }

  const results = new Array(guilds.length);
  const CONCURRENCY = 3;
  let nextIdx = 0;

  async function worker() {
    while (nextIdx < guilds.length) {
      const i = nextIdx;
      nextIdx += 1;
      const g = guilds[i];
      const [chs, active, gRoles, gEmojis, gMembers] = await Promise.all([
        discord(clean, `/guilds/${g.id}/channels`).catch(() => []),
        discord(clean, `/guilds/${g.id}/threads/active`).catch(() => ({ threads: [] })),
        discord(clean, `/guilds/${g.id}/roles`).catch(() => []),
        discord(clean, `/guilds/${g.id}/emojis`).catch(() => []),
        discord(clean, `/guilds/${g.id}/members?limit=1000`).catch(() => []),
      ]);

      const list = [];
      (Array.isArray(chs) ? chs : [])
        .filter((x) => x.type === 0 || x.type === 5 || x.type === 15)
        .sort((a, b) => (a.position ?? 0) - (b.position ?? 0))
        .forEach((x) => {
          const label = `${x.type === 15 ? '[Forum] ' : ''}#${x.name}`;
          list.push({
            id: x.id,
            type: x.type,
            guild: g.name,
            guildId: g.id,
            label,
            name: `${label} in ${g.name}`,
          });
        });

      (active?.threads || []).forEach((t) => {
        const label = `Thread: ${t.name}`;
        list.push({
          id: t.id,
          type: t.type,
          isThread: true,
          guild: g.name,
          guildId: g.id,
          label,
          name: `${label} in ${g.name}`,
        });
      });

      const roles = (Array.isArray(gRoles) ? gRoles : [])
        .filter((r) => r.id !== g.id)
        .sort((a, b) => (b.position ?? 0) - (a.position ?? 0))
        .map((r) => ({ id: r.id, name: r.name, guild: g.name, guildId: g.id }));

      const emojis = (Array.isArray(gEmojis) ? gEmojis : []).map((e) => ({
        id: e.id,
        name: e.name,
        animated: !!e.animated,
        guild: g.name,
        guildId: g.id,
      }));

      const members = (Array.isArray(gMembers) ? gMembers : [])
        .filter((m) => m?.user?.id)
        .map((m) => {
          const u = m.user;
          const display = m.nick || u.global_name || u.username;
          return {
            id: u.id,
            username: u.username || '',
            displayName: display || u.username || u.id,
            bot: !!u.bot,
            guild: g.name,
            guildId: g.id,
          };
        });

      results[i] = { list, roles, emojis, members };
    }
  }

  const workers = Array.from({ length: Math.min(CONCURRENCY, guilds.length) }, () => worker());
  await Promise.all(workers);

  const list = [];
  const roles = [];
  const emojis = [];
  const members = [];
  const seenMembers = new Set();

  for (const r of results) {
    if (!r) continue;
    list.push(...r.list);
    roles.push(...r.roles);
    emojis.push(...r.emojis);
    for (const m of r.members) {
      const key = `${m.guildId}:${m.id}`;
      if (!seenMembers.has(key)) {
        seenMembers.add(key);
        members.push(m);
      }
    }
  }
  return { list, roles, emojis, members };
}

export const DEFAULT_SPLIT = {
  enabled: false,
  boundary: 'paragraph',
  label: 'none',
  maxParts: 20,
  delayMs: 1200,
};

export const HARD_LIMITS = {
  maxTotalChars: 100000,
  maxPartsCap: 50,
  maxV2Utf8Bytes: 9000,
};

export const DEFAULT_CFG = {
  token: '',
  channel: '',
  webhooks: [],
  webhook: '',
  defaultUseWebhook: false,
  defaultType: 'Plain',
  defaultWebhookName: '',
  defaultWebhookAvatar: '',
  defaultMentions: false,
  defaultSilent: false,
  defaultNoPreview: false,
  confirmSend: true,
  compressPhotos: true,
  split: { ...DEFAULT_SPLIT },
};

export async function verifyBotToken(token) {
  const clean = (token || '').trim();
  if (!clean) throw new Error('Enter a bot token first.');
  const me = await discord(clean, '/users/@me');
  const guilds = await discord(clean, '/users/@me/guilds').catch(() => []);
  return {
    id: me.id,
    username: me.username || 'Bot',
    guildCount: Array.isArray(guilds) ? guilds.length : 0,
  };
}

export async function verifyWebhookUrl(url) {
  const clean = (url || '').trim();
  if (!isWebhook(clean)) throw new Error('Invalid Discord webhook URL format.');
  const text = await call(clean, { method: 'GET' });
  const data = text ? JSON.parse(text) : {};
  return {
    id: data.id,
    name: data.name || 'Webhook',
    channelId: data.channel_id || '',
    guildId: data.guild_id || '',
  };
}

export function normalizeMentionConfig(mentions) {
  if (typeof mentions === 'boolean') {
    return {
      mode: mentions ? 'all' : 'none',
      everyone: mentions,
      roles: mentions,
      users: mentions,
    };
  }
  if (mentions && typeof mentions === 'object') {
    const mode =
      mentions.mode === 'all' || mentions.mode === 'custom' ? mentions.mode : 'none';
    return {
      mode,
      everyone: !!mentions.everyone,
      roles: !!mentions.roles,
      users: !!mentions.users,
    };
  }
  return { mode: 'none', everyone: false, roles: false, users: false };
}

export function buildAllowedMentions(mentions) {
  const cfg = normalizeMentionConfig(mentions);
  if (cfg.mode === 'none') return { parse: [] };
  if (cfg.mode === 'all') return { parse: ['everyone', 'roles', 'users'] };
  const parse = [];
  if (cfg.everyone) parse.push('everyone');
  if (cfg.roles) parse.push('roles');
  if (cfg.users) parse.push('users');
  return { parse };
}

const hex = (v) => parseInt((v || '4FB6A8').replace('#', ''), 16) || 0;
const lines = (v) => (v || '').split('\n').map((x) => x.trim()).filter(Boolean);
const media = (url) => (url ? { url: url.trim() } : undefined);

const utf8Bytes = (str) => {
  try {
    return new TextEncoder().encode(str || '').length;
  } catch {
    return (str || '').length * 2;
  }
};

function findSplitIndex(slice, boundary) {
  const minIdx = Math.floor(slice.length * 0.45);
  if (boundary === 'paragraph') {
    const p = slice.lastIndexOf('\n\n');
    if (p >= minIdx) return p + 2;
  }
  if (boundary === 'sentence') {
    const m = [...slice.matchAll(/[.!?]+(?:["\')\]])*?(?:\s+|\n)/g)];
    for (let i = m.length - 1; i >= 0; i -= 1) {
      const end = m[i].index + m[i][0].length;
      if (end >= minIdx) return end;
    }
  }
  const nl = slice.lastIndexOf('\n');
  if (nl >= minIdx) return nl + 1;
  const sp = slice.lastIndexOf(' ');
  if (sp >= minIdx) return sp + 1;
  return slice.length;
}

function activeCodeFence(text) {
  let open = null;
  const fences = text.matchAll(/^```([^\n`]*)/gm);
  for (const m of fences) {
    open = open === null ? (m[1] || '').trim() : null;
  }
  return open;
}

export function splitText(rawText, maxLen, opts = DEFAULT_SPLIT) {
  const text = rawText || '';
  if (!text || text.length <= maxLen) return text ? [text] : [''];
  const boundary = opts.boundary || 'paragraph';
  const labelStyle = opts.label || 'none';
  const reserve = (labelStyle !== 'none' ? 18 : 0) + 12;
  const budget = Math.max(200, maxLen - reserve);

  const chunks = [];
  let rest = text;
  let prefixFence = null;

  while (rest.length > 0) {
    const header = prefixFence !== null ? '```' + prefixFence + '\n' : '';
    const available = Math.max(120, budget - header.length);
    if (header.length + rest.length <= budget) {
      chunks.push(header + rest);
      break;
    }
    const candidate = rest.slice(0, available);
    let cut = findSplitIndex(candidate, boundary);
    if (cut <= 0) cut = available;
    let piece = header + rest.slice(0, cut).replace(/\s+$/, '');
    const openFence = activeCodeFence(piece);
    if (openFence !== null) {
      piece += '\n```';
      prefixFence = openFence;
    } else {
      prefixFence = null;
    }
    chunks.push(piece);
    rest = rest.slice(cut).replace(/^\n+/, '');
  }

  if (chunks.length > 1 && labelStyle !== 'none') {
    const total = chunks.length;
    return chunks.map((chunk, i) => {
      const tag = labelStyle === 'word' ? `\n*(Part ${i + 1}/${total})*` : `\n*(${i + 1}/${total})*`;
      const trimmed = chunk.length + tag.length > maxLen ? chunk.slice(0, maxLen - tag.length) : chunk;
      return trimmed + tag;
    });
  }
  return chunks;
}

function button(line) {
  const [label, url = '', emoji] = line.split('|').map((x) => x.trim());
  const m = emoji && emoji.match(/^<(a?):(\w+):(\d+)>$/);
  return {
    type: 2,
    style: 5,
    label: label || 'Open link',
    url,
    emoji: m ? { animated: !!m[1], name: m[2], id: m[3] } : emoji ? { name: emoji } : undefined,
  };
}

function block(b) {
  if (b.kind === 'Container') {
    return {
      type: 17,
      accent_color: b.color ? hex(b.color) : undefined,
      spoiler: !!b.spoiler,
      components: (b.blocks || []).map(block),
    };
  }
  if (b.kind === 'Separator') return { type: 14, divider: !!b.line, spacing: b.large ? 2 : 1 };
  if (b.kind === 'Gallery') return { type: 12, items: lines(b.images).map((u) => ({ media: media(u) })) };
  if (b.kind === 'Buttons') return { type: 1, components: lines(b.buttons).map(button) };
  const text = { type: 10, content: b.text || '' };
  if (!b.side) return text;
  const side =
    b.side === 'thumb'
      ? b.thumb
        ? { type: 11, media: media(b.thumb) }
        : undefined
      : lines(b.buttons).map(button)[0];
  return { type: 9, components: [text], accessory: side };
}

function stamp(v) {
  if (!v) return undefined;
  const d = v === 'now' ? new Date() : new Date(v.trim().replace(' ', 'T'));
  return isNaN(d) ? 'invalid' : d.toISOString();
}

function embed(e) {
  const images = lines(e.images);
  const autoGroupUrl = images.find((u) => /^https?:\/\//.test(u)) || 'https://discord.com';
  const url = (e.url || '').trim() || (images.length > 1 ? autoGroupUrl : undefined);
  const main = {
    title: e.title || undefined,
    url,
    description: e.body || undefined,
    color: e.color ? hex(e.color) : undefined,
    author: e.author
      ? {
          name: e.author,
          url: (e.authorUrl || '').trim() || undefined,
          icon_url: (e.authorIcon || '').trim() || undefined,
        }
      : undefined,
    thumbnail: media(e.thumb),
    image: media(images[0]),
    fields: (e.fields || []).map((x) => ({
      name: x.name || '',
      value: x.value || '',
      inline: !!x.inline,
    })),
    footer: e.footer
      ? { text: e.footer, icon_url: (e.footerIcon || '').trim() || undefined }
      : undefined,
    timestamp: stamp(e.time),
  };
  return [main, ...images.slice(1, 4).map((u) => ({ url, image: media(u), fields: [] }))];
}

function embedChars(e) {
  return [
    e.title,
    e.description,
    e.author?.name,
    e.footer?.text,
    ...(e.fields || []).flatMap((x) => [x.name, x.value]),
  ].join('').length;
}

function componentMetrics(p) {
  let count = 1;
  let chars = p.type === 10 ? (p.content || '').length : 0;
  let bytes = p.type === 10 ? utf8Bytes(p.content || '') + 12 : 0;
  (p.components || []).forEach((child) => {
    const m = componentMetrics(child);
    count += m.count;
    chars += m.chars;
    bytes += m.bytes;
  });
  if (p.accessory) {
    const m = componentMetrics(p.accessory);
    count += m.count;
    chars += m.chars;
    bytes += m.bytes;
  }
  return { count, chars, bytes };
}

function collectUsedAttachmentNames(msg) {
  const names = new Set();
  const track = (u) => {
    if (u && u.startsWith('attachment://')) names.add(u.slice('attachment://'.length));
  };
  (msg.embeds || []).forEach((e) => {
    track(e.image?.url);
    track(e.thumbnail?.url);
    track(e.author?.icon_url);
    track(e.footer?.icon_url);
  });
  const walk = (p) => {
    if (p.type === 12) (p.items || []).forEach((x) => track(x.media?.url));
    if (p.type === 11) track(p.media?.url);
    p.components?.forEach(walk);
    if (p.accessory) walk(p.accessory);
  };
  (msg.components || []).forEach(walk);
  return names;
}

function assignFilesToMessages(msgs, files = []) {
  if (!msgs.length) return [];
  if (!files.length) return msgs.map((message) => ({ message, files: [] }));
  const assigned = new Set();
  const out = msgs.map((msg) => {
    const needed = collectUsedAttachmentNames(msg);
    const partFiles = files.filter((file) => needed.has(file.name));
    partFiles.forEach((f) => assigned.add(f.name));
    return {
      message: {
        ...msg,
        ...(partFiles.length
          ? {
              attachments: partFiles.map((file, idx) => ({
                id: idx,
                filename: file.name,
                ...(file.description ? { description: file.description } : {}),
              })),
            }
          : {}),
      },
      files: partFiles,
    };
  });

  const loose = files.filter((file) => !assigned.has(file.name));
  if (loose.length) {
    const last = out[out.length - 1];
    const mergedFiles = [...last.files, ...loose];
    last.files = mergedFiles;
    last.message = {
      ...last.message,
      attachments: mergedFiles.map((file, idx) => ({
        id: idx,
        filename: file.name,
        ...(file.description ? { description: file.description } : {}),
      })),
    };
  }
  return out;
}

export function extractMessageSnippet(message, files = []) {
  if (message?.content && message.content.trim()) {
    return message.content.trim().slice(0, 80);
  }
  if (Array.isArray(message?.embeds) && message.embeds.length) {
    const first = message.embeds[0];
    const txt = first.title || first.description || first.author?.name || '';
    if (txt.trim()) return txt.trim().slice(0, 80);
    return `${message.embeds.length} embed(s)`;
  }
  if (Array.isArray(message?.components) && message.components.length) {
    const findText = (list) => {
      for (const comp of list) {
        if (comp.type === 10 && comp.content?.trim()) return comp.content.trim();
        if (Array.isArray(comp.components)) {
          const inner = findText(comp.components);
          if (inner) return inner;
        }
      }
      return '';
    };
    const found = findText(message.components);
    if (found) return found.slice(0, 80);
    return 'Components V2 message';
  }
  if (files.length) return `${files.length} attachment(s)`;
  return 'Sent message';
}

export function buildMessage(type, f, mentions, files = []) {
  const base = {
    allowed_mentions: buildAllowedMentions(mentions),
    ...(files.length
      ? {
          attachments: files.map((file, idx) => ({
            id: idx,
            filename: file.name,
            ...(file.description ? { description: file.description } : {}),
          })),
        }
      : {}),
  };
  const flags = (f.silent ? 4096 : 0) | (type === 'Plain' && f.noPreview ? 4 : 0);
  if (type === 'Plain') return { ...base, flags, content: f.body || '' };
  if (type === 'Embed') return { ...base, flags, content: f.above || '', embeds: (f.embeds || []).flatMap(embed) };
  return { ...base, flags: flags | 32768, components: (f.blocks || []).map(block) };
}

export function buildMessages(type, f, mentions, files = [], splitOpts = DEFAULT_SPLIT) {
  if (!splitOpts?.enabled) {
    return [{ message: buildMessage(type, f, mentions, files), files }];
  }

  const allowed_mentions = buildAllowedMentions(mentions);
  const baseFlags = (f.silent ? 4096 : 0) | (type === 'Plain' && f.noPreview ? 4 : 0);

  if (type === 'Plain') {
    const chunks = splitText(f.body || '', 2000, splitOpts);
    const msgs = chunks.map((content) => ({ allowed_mentions, flags: baseFlags, content }));
    return assignFilesToMessages(msgs, files);
  }

  if (type === 'Embed') {
    const rawEmbeds = f.embeds || [];
    const aboveText = f.above || '';
    if (!rawEmbeds.length) {
      return [{ message: buildMessage(type, f, mentions, files), files }];
    }

    const expandedEmbeds = [];
    for (const e of rawEmbeds) {
      const desc = e.body || '';
      if (desc.length <= 4096) {
        expandedEmbeds.push(...embed(e));
      } else {
        const descParts = splitText(desc, 4096, splitOpts);
        descParts.forEach((partDesc, idx) => {
          const isFirst = idx === 0;
          const isLast = idx === descParts.length - 1;
          const sliceEmbed = {
            ...e,
            author: isFirst ? e.author : '',
            authorUrl: isFirst ? e.authorUrl : '',
            authorIcon: isFirst ? e.authorIcon : '',
            title: isFirst ? e.title : '',
            url: isFirst ? e.url : '',
            thumb: isFirst ? e.thumb : '',
            body: partDesc,
            fields: isLast ? e.fields : [],
            images: isLast ? e.images : '',
            footer: isLast ? e.footer : '',
            footerIcon: isLast ? e.footerIcon : '',
            time: isLast ? e.time : '',
          };
          expandedEmbeds.push(...embed(sliceEmbed));
        });
      }
    }

    const aboveChunks = aboveText ? splitText(aboveText, 2000, splitOpts) : [];
    const msgs = [];

    if (aboveChunks.length > 1) {
      aboveChunks.slice(0, -1).forEach((content) => {
        msgs.push({ allowed_mentions, flags: baseFlags, content });
      });
    }

    let bucket = [];
    let bChars = 0;
    const firstAbove = aboveChunks.length ? aboveChunks[aboveChunks.length - 1] : '';

    for (const em of expandedEmbeds) {
      const len = embedChars(em);
      if (bucket.length > 0 && (bucket.length >= 10 || bChars + len > 6000)) {
        msgs.push({
          allowed_mentions,
          flags: baseFlags,
          content: msgs.length === (aboveChunks.length > 1 ? aboveChunks.length - 1 : 0) ? firstAbove : '',
          embeds: bucket,
        });
        bucket = [];
        bChars = 0;
      }
      bucket.push(em);
      bChars += len;
    }

    if (bucket.length) {
      msgs.push({
        allowed_mentions,
        flags: baseFlags,
        content: msgs.length === (aboveChunks.length > 1 ? aboveChunks.length - 1 : 0) ? firstAbove : '',
        embeds: bucket,
      });
    }

    return assignFilesToMessages(msgs, files);
  }

  const rawBlocks = f.blocks || [];
  if (!rawBlocks.length) {
    return [{ message: buildMessage(type, f, mentions, files), files }];
  }

  const expandBlockList = (list) => {
    const out = [];
    for (const b of list) {
      if (b.kind === 'Container') {
        const innerExpanded = expandBlockList(b.blocks || []);
        if (!innerExpanded.length) {
          out.push(block({ ...b, blocks: [] }));
          continue;
        }
        let group = [];
        let cCount = 1;
        let cChars = 0;
        let cBytes = 0;
        for (const child of innerExpanded) {
          const m = componentMetrics(child);
          if (
            group.length > 0 &&
            (cCount + m.count > 40 ||
              cChars + m.chars > 4000 ||
              cBytes + m.bytes > HARD_LIMITS.maxV2Utf8Bytes)
          ) {
            out.push({
              type: 17,
              accent_color: b.color ? hex(b.color) : undefined,
              spoiler: !!b.spoiler,
              components: group,
            });
            group = [];
            cCount = 1;
            cChars = 0;
            cBytes = 0;
          }
          group.push(child);
          cCount += m.count;
          cChars += m.chars;
          cBytes += m.bytes;
        }
        if (group.length) {
          out.push({
            type: 17,
            accent_color: b.color ? hex(b.color) : undefined,
            spoiler: !!b.spoiler,
            components: group,
          });
        }
      } else if ((!b.kind || b.kind === 'Text') && (b.text || '').length > 4000) {
        const textParts = splitText(b.text || '', 4000, splitOpts);
        textParts.forEach((partTxt, idx) => {
          out.push(block(idx === 0 ? { ...b, text: partTxt } : { kind: 'Text', text: partTxt }));
        });
      } else {
        out.push(block(b));
      }
    }
    return out;
  };

  const expandedComponents = expandBlockList(rawBlocks);
  const msgs = [];
  let bucket = [];
  let bCount = 0;
  let bChars = 0;
  let bBytes = 0;

  for (const comp of expandedComponents) {
    const m = componentMetrics(comp);
    if (
      bucket.length > 0 &&
      (bCount + m.count > 40 ||
        bChars + m.chars > 4000 ||
        bBytes + m.bytes > HARD_LIMITS.maxV2Utf8Bytes)
    ) {
      msgs.push({ allowed_mentions, flags: baseFlags | 32768, components: bucket });
      bucket = [];
      bCount = 0;
      bChars = 0;
      bBytes = 0;
    }
    bucket.push(comp);
    bCount += m.count;
    bChars += m.chars;
    bBytes += m.bytes;
  }

  if (bucket.length) {
    msgs.push({ allowed_mentions, flags: baseFlags | 32768, components: bucket });
  }

  return assignFilesToMessages(msgs, files);
}

const httpOnly = (u) => !u || /^https?:\/\/\S+$/.test(u);
const web = (u) => !u || /^(https?:\/\/|attachment:\/\/)\S+$/.test(u);

export function check(m, files = []) {
  if (files.length > 10) return 'Attach 10 files or fewer per message.';
  const attachedNames = new Set(files.map((x) => x.name));
  const checkAttachmentRef = (u) => {
    if (!u || !u.startsWith('attachment://')) return '';
    const name = u.slice('attachment://'.length);
    return attachedNames.has(name) ? '' : `Attached file "${name}" was not found.`;
  };

  if ((m.content || '').length > 2000) return 'Text is over 2000 characters.';
  if (m.embeds) {
    if (!m.embeds.length) return 'Add an embed.';
    if (m.embeds.length > 10) return 'Over 10 embeds (extra images count as embeds).';
    if (m.embeds.some((e) => e.timestamp === 'invalid')) return 'Use YYYY-MM-DD hh:mm for timestamps.';
    let total = 0;
    for (const [n, e] of m.embeds.entries()) {
      const at = `Embed ${n + 1}: `;
      if (!(e.title || e.description || e.author || e.footer || e.image || e.thumbnail || e.fields.length)) {
        return at + 'it is empty.';
      }
      if (e.fields.some((x) => !x.name.trim() || !x.value.trim() || x.name.length > 256 || x.value.length > 1024)) {
        return at + 'check field names and values.';
      }
      if ((e.title || '').length > 256 || (e.author?.name || '').length > 256) {
        return at + 'title or author is over 256 characters.';
      }
      if ((e.description || '').length > 4096 || (e.footer?.text || '').length > 2048) {
        return at + 'text is too long.';
      }
      if (!httpOnly(e.url) || !httpOnly(e.author?.url)) {
        return at + 'title and author links must start with http:// or https://.';
      }
      const mediaUrls = [e.image?.url, e.thumbnail?.url, e.author?.icon_url, e.footer?.icon_url];
      if (!mediaUrls.every(web)) {
        return at + 'image links must start with http:// or attachment://.';
      }
      for (const u of mediaUrls) {
        const missing = checkAttachmentRef(u);
        if (missing) return at + missing;
      }
      total += [
        e.title,
        e.description,
        e.author?.name,
        e.footer?.text,
        ...e.fields.flatMap((x) => [x.name, x.value]),
      ].join('').length;
    }
    return total > 6000 ? 'Embeds are over 6000 characters in total.' : '';
  }
  if (!m.components) {
    return m.content.trim() || files.length > 0 ? '' : 'Write a message or attach a file.';
  }
  if (!m.components.length) return 'Add a block.';
  let count = 0;
  let chars = 0;
  let bad = '';
  const walk = (p) => {
    count += 1;
    if (p.type === 10) {
      chars += p.content.length;
      if (!p.content.trim()) bad = 'A text block is empty.';
    }
    if ((p.type === 17 || p.type === 1) && !p.components.length) bad = 'A container or button row is empty.';
    if (p.type === 1 && p.components.length > 5) bad = 'Use 5 buttons or fewer per row.';
    if (p.type === 12 && (!p.items.length || p.items.length > 10)) bad = 'A gallery needs 1 to 10 images.';
    if (p.type === 12 && !p.items.every((x) => web(x.media.url))) {
      bad = 'Image links must start with http:// or attachment://.';
    }
    if (p.type === 12) {
      for (const x of p.items) {
        const missing = checkAttachmentRef(x.media.url);
        if (missing) bad = missing;
      }
    }
    if (p.type === 2 && (!p.url || !httpOnly(p.url) || p.label.length > 80)) {
      bad = 'Check button links and labels.';
    }
    if (p.type === 9 && !p.accessory) bad = 'A side block needs a thumbnail or button.';
    if (p.type === 11 && !web(p.media.url)) bad = 'Thumbnail links must start with http:// or attachment://.';
    if (p.type === 11) {
      const missing = checkAttachmentRef(p.media.url);
      if (missing) bad = missing;
    }
    p.components?.forEach(walk);
    if (p.accessory) walk(p.accessory);
  };
  m.components.forEach(walk);
  return bad || (count > 40 ? 'Over 40 components.' : chars > 4000 ? 'Over 4000 characters in total.' : '');
}

export function checkParts(parts, files = [], splitOpts = DEFAULT_SPLIT) {
  if (!parts || !parts.length) return 'Write a message or attach a file.';
  const maxParts = Math.min(Math.max(1, splitOpts?.maxParts || 20), HARD_LIMITS.maxPartsCap);
  if (parts.length > maxParts) {
    return `Needs ${parts.length} messages, which exceeds the ${maxParts}-message limit. Shorten text.`;
  }
  const totalChars = parts.reduce((sum, p) => {
    const m = p.message;
    const cLen = (m.content || '').length;
    const eLen = (m.embeds || []).reduce((s, e) => s + embedChars(e), 0);
    const vLen = (m.components || []).reduce((s, comp) => s + componentMetrics(comp).chars, 0);
    return sum + cLen + eLen + vLen;
  }, 0);
  if (totalChars > HARD_LIMITS.maxTotalChars) {
    return `Total text (${totalChars.toLocaleString()} chars) exceeds the ${HARD_LIMITS.maxTotalChars.toLocaleString()}-character safety limit.`;
  }
  for (const [idx, part] of parts.entries()) {
    const err = check(part.message, part.files || []);
    if (err) return parts.length > 1 ? `Part ${idx + 1}: ${err}` : err;
  }
  return '';
}

export const isWebhook = (u) =>
  /^https:\/\/(\w+\.)?discord(app)?\.com\/api\/(v\d+\/)?webhooks\/\d+\/[\w-]+$/.test(u || '');

export async function webhook(url, { id, body, method, threadId, files }) {
  const path = id ? `${url}/messages/${id}` : url;
  const query = `wait=true&with_components=true${threadId ? `&thread_id=${encodeURIComponent(threadId)}` : ''}`;
  const req = makeRequest(body, files);
  const text = await call(`${path}?${query}`, {
    method: method || 'POST',
    headers: req.headers,
    body: req.body,
  });
  return text ? JSON.parse(text) : {};
}

export function editBody(m) {
  const v2 = !!(m.flags & 32768);
  const base = {
    allowed_mentions: m.allowed_mentions,
    flags: m.flags & (4 | 32768),
    ...(m.attachments ? { attachments: m.attachments } : {}),
  };
  return v2
    ? { ...base, content: null, embeds: [], components: m.components }
    : { ...base, content: m.content || '', embeds: m.embeds || [] };
}
