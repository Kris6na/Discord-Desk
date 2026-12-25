import { splitButtonLine } from './buttonline';
import {
  MAX_SPLIT_PARTS,
  DEFAULT_SPLIT,
  HARD_LIMITS,
  DEFAULT_MENTION_TYPES,
} from './defaults';

// `mentions` is false (no pings) or the object of allowed mention types.
// Discord has one "everyone" permission covering both @everyone and @here.
const allowedMentions = (mentions) => {
  if (!mentions) return { parse: [] };
  const t = { ...DEFAULT_MENTION_TYPES, ...mentions };
  return {
    parse: [t.users && 'users', t.roles && 'roles', (t.everyone || t.here) && 'everyone'].filter(Boolean),
  };
};

export function parseMessageRef(raw) {
  const s = String(raw || '').trim();
  if (!s) return null;
  const link = s.match(
    /^https?:\/\/(?:\w+\.)?discord(?:app)?\.com\/channels\/(\d+|@me)\/(\d{17,20})\/(\d{17,20})(?:[/?#].*)?$/i
  );
  if (link) {
    return {
      guildId: link[1] === '@me' ? '' : link[1],
      channelId: link[2],
      messageId: link[3],
      isLink: true,
    };
  }
  const idOnly = s.match(/^(\d{17,20})$/);
  if (idOnly) {
    return { guildId: '', channelId: '', messageId: idOnly[1], isLink: false };
  }
  return null;
}

export function editBody(m, keepIds = [], removed = false) {
  const v2 = !!(m.flags & 32768);
  const base = {
    allowed_mentions: m.allowed_mentions,
    flags: m.flags & (4 | 32768),
    // Discord drops any existing attachment that this list leaves out
    ...(m.attachments || removed
      ? { attachments: [...keepIds.map((id) => ({ id })), ...(m.attachments || [])] }
      : {}),
  };
  return v2
    ? { ...base, content: null, embeds: [], components: m.components }
    : { ...base, content: m.content || '', embeds: m.embeds || [] };
}

const hex = (v) => parseInt((v || '4FB6A8').replace('#', ''), 16) || 0;
const lines = (v) =>
  (v || '')
    .split('\n')
    .map((x) => x.trim())
    .filter(Boolean);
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
    const m = [...slice.matchAll(/[.!?]+(?:["')\]])*?(?:\s+|\n)/g)];
    for (let i = m.length - 1; i >= 0; i -= 1) {
      const end = m[i].index + m[i][0].length;
      if (end >= minIdx) return end;
    }
  }
  if (boundary !== 'word') {
    const nl = slice.lastIndexOf('\n');
    if (nl >= minIdx) return nl + 1;
  }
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

// Editor embed numbers and "Part 1 of 2" labels, kept beside the payload so Discord never sees them
const embedNumbers = new WeakMap();
const cutLabels = new WeakMap();
export const cutLabel = (item) => cutLabels.get(item) || '';
const markCut = (item, index, total) => cutLabels.set(item, `Part ${index + 1} of ${total}`);

const splitBudget = (maxLen, labelStyle) =>
  Math.max(200, maxLen - (labelStyle !== 'none' ? 18 : 0) - 12);

// Which message the end of the text is in, and how much room that one has left
export function splitCounter(text, maxLen, opts = DEFAULT_SPLIT) {
  if ((text || '').length <= maxLen) return null;
  const chunks = splitText(text, maxLen, opts);
  const last = chunks[chunks.length - 1].replace(/\n\*\((Part )?\d+\/\d+\)\*$/, '');
  return { part: chunks.length, left: splitBudget(maxLen, opts.label || 'none') - last.length };
}

export function splitText(rawText, maxLen, opts = DEFAULT_SPLIT) {
  const text = rawText || '';
  if (!text || text.length <= maxLen) return text ? [text] : [''];
  const boundary = opts.boundary || 'paragraph';
  const labelStyle = opts.label || 'none';
  const budget = splitBudget(maxLen, labelStyle);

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
    // Never cut an emoji in half
    if (/[\uD800-\uDBFF]/.test(rest[cut - 1] || '')) cut -= 1;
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
      const tag =
        labelStyle === 'word'
          ? `\n*(Part ${i + 1}/${total})*`
          : `\n*(${i + 1}/${total})*`;
      const trimmed =
        chunk.length + tag.length > maxLen
          ? chunk.slice(0, maxLen - tag.length)
          : chunk;
      return trimmed + tag;
    });
  }
  return chunks;
}

function resolveEmoji(raw, emojis = []) {
  const clean = (raw || '').trim();
  if (!clean) return undefined;
  const custom = clean.match(/^<(a?):(\w+):(\d+)>$/);
  if (custom) {
    return { animated: !!custom[1], name: custom[2], id: custom[3] };
  }
  const short = clean.match(/^:(\w+):$/);
  if (short && Array.isArray(emojis) && emojis.length) {
    const target = short[1].toLowerCase();
    const hit = emojis.find((e) => (e.name || '').toLowerCase() === target);
    if (hit) {
      return { animated: !!hit.animated, name: hit.name, id: hit.id };
    }
  }
  return { name: clean };
}

function button(line, emojis = [], disabled = []) {
  const [label, url = '', emoji] = splitButtonLine(line);
  return {
    ...(disabled.includes(url) ? { disabled: true } : {}),
    type: 2,
    style: 5,
    label: label || 'Open link',
    url,
    emoji: resolveEmoji(emoji, emojis),
  };
}

function block(b, emojis = []) {
  if (b.kind === 'Container') {
    return {
      type: 17,
      accent_color: b.color ? hex(b.color) : undefined,
      spoiler: !!b.spoiler,
      components: (b.blocks || []).map((child) => block(child, emojis)),
    };
  }
  if (b.kind === 'Separator')
    return { type: 14, divider: !!b.line, spacing: b.large ? 2 : 1 };
  if (b.kind === 'Gallery')
    return {
      type: 12,
      items: lines(b.images).map((u) => ({ media: media(u), ...b.mediaMeta?.[u] })),
    };
  if (b.kind === 'Buttons')
    return {
      type: 1,
      components: lines(b.buttons).map((l) => button(l, emojis, b.disabledLinks)),
    };
  const text = { type: 10, content: b.text || '' };
  if (!b.side) return text;
  const side =
    b.side === 'thumb'
      ? b.thumb
        ? { type: 11, media: media(b.thumb), ...b.mediaMeta?.[b.thumb.trim()] }
        : undefined
      : lines(b.buttons).map((l) => button(l, emojis, b.disabledLinks))[0];
  return { type: 9, components: [text], accessory: side };
}

function stamp(v) {
  if (!v) return undefined;
  const d = v === 'now' ? new Date() : new Date(v.trim().replace(' ', 'T'));
  return isNaN(d) ? 'invalid' : d.toISOString();
}

function embed(e) {
  const images = lines(e.images);
  const autoGroupUrl =
    images.find((u) => /^https?:\/\//.test(u)) || 'https://discord.com';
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
  return [
    main,
    ...images.slice(1, 4).map((u) => ({ url, image: media(u), fields: [] })),
  ];
}

function numberedEmbed(e, index) {
  const group = embed(e);
  group.forEach((item) => embedNumbers.set(item, index + 1));
  return group;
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

function componentMetrics(comp) {
  let count = 0;
  let chars = 0;
  const walk = (p) => {
    count += 1;
    if (p.type === 10) chars += (p.content || '').length;
    if (p.type === 2) chars += (p.label || '').length;
    p.components?.forEach(walk);
    if (p.accessory) walk(p.accessory);
  };
  walk(comp);
  return { count, chars, bytes: utf8Bytes(JSON.stringify(comp)) };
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

function assignFilesToMessages(messages, files) {
  if (!files || !files.length) return messages.map((m) => ({ message: m, files: [] }));
  const referencedSomewhere = new Set();
  const buckets = messages.map((m) => {
    const refs = collectUsedAttachmentNames(m);
    const matched = files.filter((file) => refs.has(file.name));
    matched.forEach((file) => referencedSomewhere.add(file.id));
    return matched;
  });
  const unreferenced = files.filter((file) => !referencedSomewhere.has(file.id));
  buckets[0] = [...buckets[0], ...unreferenced];
  return messages.map((m, idx) => {
    const partFiles = buckets[idx];
    if (!partFiles.length) return { message: m, files: [] };
    return {
      files: partFiles,
      message: {
        ...m,
        attachments: partFiles.map((file, i) => ({
          id: i,
          filename: file.name,
          ...(file.description ? { description: file.description } : {}),
        })),
      },
    };
  });
}

export function buildMessage(type, f, mentions, files = [], emojis = []) {
  const replyRef = parseMessageRef(f.replyTo);
  const base = {
    allowed_mentions: allowedMentions(mentions),
    ...(replyRef
      ? { message_reference: { message_id: replyRef.messageId, fail_if_not_exists: false } }
      : {}),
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
  if (type === 'Embed')
    return { ...base, flags, content: f.above || '', embeds: (f.embeds || []).flatMap(numberedEmbed) };
  return {
    ...base,
    flags: flags | 32768,
    components: (f.blocks || []).map((b) => block(b, emojis)),
  };
}

export function buildMessages(
  type,
  f,
  mentions,
  files = [],
  splitOpts = DEFAULT_SPLIT,
  emojis = []
) {
  if (!splitOpts?.enabled) {
    return [{ message: buildMessage(type, f, mentions, files, emojis), files }];
  }

  const allowed_mentions = allowedMentions(mentions);
  const baseFlags = (f.silent ? 4096 : 0) | (type === 'Plain' && f.noPreview ? 4 : 0);

  const replyRef = parseMessageRef(f.replyTo);
  const attachReply = (msgs) => {
    if (replyRef && msgs.length) {
      msgs[0] = {
        ...msgs[0],
        message_reference: { message_id: replyRef.messageId, fail_if_not_exists: false },
      };
    }
    return msgs;
  };

  if (type === 'Plain') {
    const chunks = splitText(f.body || '', 2000, splitOpts);
    const msgs = attachReply(
      chunks.map((content) => ({ allowed_mentions, flags: baseFlags, content }))
    );
    return assignFilesToMessages(msgs, files);
  }

  if (type === 'Embed') {
    const rawEmbeds = f.embeds || [];
    if (!rawEmbeds.length) {
      return [{ message: buildMessage(type, f, mentions, files, emojis), files }];
    }
    // One group per embed() call: its extra images must travel with it
    const groups = [];
    for (const [embedIndex, e] of rawEmbeds.entries()) {
      const desc = e.body || '';
      if (desc.length <= 4096) {
        groups.push(numberedEmbed(e, embedIndex));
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
          const group = numberedEmbed(sliceEmbed, embedIndex);
          markCut(group[0], idx, descParts.length);
          groups.push(group);
        });
      }
    }

    const aboveChunks = f.above ? splitText(f.above, 2000, splitOpts) : [];
    const msgs = [];
    if (aboveChunks.length > 1) {
      aboveChunks.slice(0, -1).forEach((content) => {
        msgs.push({ allowed_mentions, flags: baseFlags, content });
      });
    }

    let currentEmbeds = [];
    let currentChars = 0;
    const firstAbove = aboveChunks.length ? aboveChunks[aboveChunks.length - 1] : '';

    for (const group of groups) {
      const chars = group.reduce((sum, em) => sum + embedChars(em), 0);
      if (
        currentEmbeds.length > 0 &&
        (currentEmbeds.length + group.length > 10 || currentChars + chars > 6000)
      ) {
        msgs.push({
          allowed_mentions,
          flags: baseFlags,
          content:
            msgs.length === (aboveChunks.length > 1 ? aboveChunks.length - 1 : 0)
              ? firstAbove
              : '',
          embeds: currentEmbeds,
        });
        currentEmbeds = [];
        currentChars = 0;
      }
      currentEmbeds.push(...group);
      currentChars += chars;
    }

    if (currentEmbeds.length) {
      msgs.push({
        allowed_mentions,
        flags: baseFlags,
        content:
          msgs.length === (aboveChunks.length > 1 ? aboveChunks.length - 1 : 0)
            ? firstAbove
            : '',
        embeds: currentEmbeds,
      });
    }

    return assignFilesToMessages(attachReply(msgs), files);
  }

  const rawBlocks = f.blocks || [];
  if (!rawBlocks.length) {
    return [{ message: buildMessage(type, f, mentions, files, emojis), files }];
  }

  const expandBlockList = (list) => {
    const out = [];
    for (const b of list) {
      if (b.kind === 'Container') {
        const innerExpanded = expandBlockList(b.blocks || []);
        if (!innerExpanded.length) {
          out.push(block({ ...b, blocks: [] }, emojis));
          continue;
        }
        const containers = [];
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
            containers.push({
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
          containers.push({
            type: 17,
            accent_color: b.color ? hex(b.color) : undefined,
            spoiler: !!b.spoiler,
            components: group,
          });
        }
        if (containers.length > 1) {
          containers.forEach((c, idx) => {
            const label = `Part ${idx + 1} of ${containers.length}`;
            // A lone cut block inside already says this
            if (c.components.length === 1 && cutLabel(c.components[0]) === label) return;
            cutLabels.set(c, label);
          });
        }
        out.push(...containers);
      } else if ((!b.kind || b.kind === 'Text') && (b.text || '').length > 4000) {
        const textParts = splitText(b.text || '', 4000, splitOpts);
        textParts.forEach((partTxt, idx) => {
          const piece = block(
            idx === 0 ? { ...b, text: partTxt } : { kind: 'Text', text: partTxt },
            emojis
          );
          markCut(piece, idx, textParts.length);
          out.push(piece);
        });
      } else {
        out.push(block(b, emojis));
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
  return assignFilesToMessages(attachReply(msgs), files);
}

const httpOnly = (u) => !u || /^https?:\/\/\S+$/.test(u);
const web = (u) => !u || /^(https?:\/\/|attachment:\/\/)\S+$/.test(u);

export function check(m, files = []) {
  if (files.length > 10) return 'Maximum 10 files per message.';
  const attachedNames = new Set(files.map((x) => x.name));
  const checkAttachmentRef = (u) => {
    if (!u || !u.startsWith('attachment://')) return '';
    const name = u.slice('attachment://'.length);
    return attachedNames.has(name) ? '' : `Attached file "${name}" was not found.`;
  };

  if ((m.content || '').length > 2000) return 'Text is over 2000 characters.';
  if (m.embeds) {
    if (!m.embeds.length) return 'Add an embed.';
    if (m.embeds.length > 10) return 'Maximum 10 embeds, including extra images.';
    if (m.embeds.some((e) => e.timestamp === 'invalid'))
      return 'Use YYYY-MM-DD hh:mm for timestamps.';
    let total = 0;
    for (const [n, e] of m.embeds.entries()) {
      const number = embedNumbers.get(e) || n + 1;
      const at = `Embed ${number}: `;
      if (
        !(
          e.title ||
          e.description ||
          e.author ||
          e.footer ||
          e.image ||
          e.thumbnail ||
          e.fields.length
        )
      ) {
        return `Embed ${number} is empty.`;
      }
      if (e.fields.length > 25) {
        return at + 'over 25 fields.';
      }
      if (
        e.fields.some(
          (x) =>
            !x.name.trim() ||
            !x.value.trim() ||
            x.name.length > 256 ||
            x.value.length > 1024
        )
      ) {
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
      const mediaUrls = [
        e.image?.url,
        e.thumbnail?.url,
        e.author?.icon_url,
        e.footer?.icon_url,
      ];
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
    if ((p.type === 17 || p.type === 1) && !p.components.length)
      bad = 'A container or button row is empty.';
    if (p.type === 1 && p.components.length > 5) bad = 'Maximum 5 buttons per row.';
    if (p.type === 12 && (!p.items.length || p.items.length > 10))
      bad = 'A gallery needs 1 to 10 images.';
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
    if (p.type === 11 && !web(p.media.url))
      bad = 'Thumbnail links must start with http:// or attachment://.';
    if (p.type === 11) {
      const missing = checkAttachmentRef(p.media.url);
      if (missing) bad = missing;
    }
    p.components?.forEach(walk);
    if (p.accessory) walk(p.accessory);
  };
  m.components.forEach(walk);
  const used = collectUsedAttachmentNames(m);
  const loose = files.find((x) => !used.has(x.name));
  if (!bad && loose) {
    bad = `"${loose.name}" isn’t used by any block, so Discord won’t show it. Add it to a gallery or thumbnail, or remove it.`;
  }
  return (
    bad ||
    (count > 40
      ? 'Maximum 40 components.'
      : chars > 4000
      ? 'Over 4000 characters in total.'
      : '')
  );
}

export function checkParts(parts, maxParts = MAX_SPLIT_PARTS, { isEdit = false } = {}) {
  if (!parts || !parts.length) return 'Write a message or attach a file.';
  const limit = maxParts || MAX_SPLIT_PARTS;
  if (parts.length > limit) {
    if (isEdit) {
      return `Too long to fit in the original ${limit} ${limit === 1 ? 'message' : 'messages'}. Shorten your text to update.`;
    }
    return `Needs ${parts.length} messages, which exceeds the ${limit}-message split limit. Shorten text to fit within ${limit} parts.`;
  }
  const totalChars = parts.reduce((sum, p) => {
    const m = p.message;
    const cLen = (m.content || '').length;
    const eLen = (m.embeds || []).reduce((s, e) => s + embedChars(e), 0);
    const vLen = (m.components || []).reduce(
      (s, comp) => s + componentMetrics(comp).chars,
      0
    );
    return sum + cLen + eLen + vLen;
  }, 0);
  if (totalChars > HARD_LIMITS.maxTotalChars) {
    return `Total text (${totalChars.toLocaleString()} chars) exceeds the ${HARD_LIMITS.maxTotalChars.toLocaleString()}-character safety limit.`;
  }
  for (const [idx, part] of parts.entries()) {
    const err = check(part.message, part.files || []);
    // Embed errors already name the editor's embed, so a part number would only confuse
    if (err) return parts.length > 1 && !/^Embed \d/.test(err) ? `Part ${idx + 1}: ${err}` : err;
  }
  return '';
}
