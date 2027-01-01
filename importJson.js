import { fromMessage } from './load';

export const MAX_SAVED = 100;

// Fixes small mistakes only. Nothing is guessed inside your text.
function repair(raw) {
  const fixes = new Set();
  let text = String(raw).replace(/^\uFEFF/, '').trim();

  const fence = text.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i);
  if (fence) {
    text = fence[1];
    fixes.add('removed code block marks');
  }

  const nextChar = (from) => {
    let i = from;
    while (i < text.length && /\s/.test(text[i])) i++;
    return text[i];
  };
  const escapes = { '\n': '\\n', '\r': '\\r', '\t': '\\t' };

  let out = '';
  let inString = false;
  let depth = 0;
  let severalRoots = false;

  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (inString) {
      if (c === '\\') {
        out += c + (text[++i] || '');
      } else if (escapes[c]) {
        out += escapes[c];
        fixes.add('fixed line breaks inside text');
      } else {
        out += c;
        if (c === '"') inString = false;
      }
      continue;
    }

    if (c === '"') {
      inString = true;
    } else if (c === '{' || c === '[') {
      depth++;
    } else if (c === '}' || c === ']') {
      depth--;
    } else if (c === ',') {
      const next = nextChar(i + 1);
      if (next === undefined || next === '}' || next === ']') {
        fixes.add('removed extra commas');
        continue;
      }
      if (depth === 0) severalRoots = true;
    }
    out += c;

    if (c === '}' && nextChar(i + 1) === '{') {
      out += ',';
      fixes.add('added missing commas');
      if (depth === 0) severalRoots = true;
    }
  }

  if (severalRoots) {
    out = `[${out}]`;
    fixes.add('added missing [ ]');
  }
  return { text: out, fixes: [...fixes] };
}

export function parseJsonLenient(raw) {
  try {
    return { value: JSON.parse(raw), fixes: [] };
  } catch (error) {
    const { text, fixes } = repair(raw);
    try {
      return { value: JSON.parse(text), fixes };
    } catch {
      throw error;
    }
  }
}

const isObject = (x) => !!x && typeof x === 'object' && !Array.isArray(x);
const isSavedEntry = (x) => isObject(x) && (isObject(x.f) || typeof x.type === 'string');
const isEmptyMessage = (m) =>
  !String(m.content || '').trim() &&
  !m.embeds?.length &&
  !m.components?.length &&
  !m.attachments?.length;

// Accepts a Saved Messages backup, a Discohook backup, a list of messages or one message
export function readMessages(value) {
  const list = Array.isArray(value?.items)
    ? value.items
    : Array.isArray(value?.messages)
    ? value.messages.map((x) => x?.data || x)
    : Array.isArray(value)
    ? value
    : [value];
  const objects = list.filter(isObject);
  const isBackup = objects.some(isSavedEntry);
  const messages = objects.filter(isBackup ? isSavedEntry : (m) => !isEmptyMessage(m));
  return { isBackup, messages, skipped: list.length - messages.length };
}

export function toSavedItems(value) {
  const { isBackup, messages, skipped } = readMessages(value);
  if (isBackup) return { items: messages, skipped, unsupported: 0 };

  const items = [];
  let unsupported = 0;
  messages.forEach((m, i) => {
    try {
      const { type, f } = fromMessage(m);
      const text = f.above || f.embeds?.[0]?.title || f.body || f.blocks?.[0]?.text || '';
      const title = f.embeds?.[0]?.title || text || `Imported Message ${i + 1}`;
      items.push({
        id: `${Date.now()}-${i}`,
        title: String(title).slice(0, 90),
        type,
        snippet: String(text).slice(0, 90),
        mentions: true,
        splitEnabled: true,
        f,
        updatedAt: Date.now(),
      });
    } catch {
      unsupported++;
    }
  });
  return { items, skipped, unsupported };
}

// New messages go first. Anything past the limit falls off the end.
export function mergeSaved(existing, imported) {
  const ids = new Set(existing.map((x) => x.id));
  const normalized = imported.map((item, idx) => {
    let id = item.id ? String(item.id) : `${Date.now()}-${idx}`;
    if (ids.has(id)) id = `${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 5)}`;
    ids.add(id);
    return {
      ...item,
      id,
      title: String(item.title || 'Imported Message').trim() || 'Imported Message',
      type: item.type || 'Plain',
      f: isObject(item.f) ? item.f : {},
      updatedAt: item.updatedAt || Date.now(),
    };
  });
  const added = Math.min(normalized.length, MAX_SAVED);
  return {
    next: [...normalized, ...existing].slice(0, MAX_SAVED),
    added,
    notAdded: normalized.length - added,
    removed: Math.max(0, existing.length - (MAX_SAVED - added)),
  };
}
