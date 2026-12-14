// Pure helpers: matching, and <@id> <-> @Name conversion for the text fields.

export const bareChannel = (label) => (label || '').replace(/^(\[Forum\] )?(#|↳ )/, '');

// Prefix (0) beats substring (1) beats letters in order (2). null = no match.
export function match(query, text) {
  const q = query.toLowerCase();
  const t = (text || '').toLowerCase();
  const at = t.indexOf(q);
  if (at >= 0) return { score: at ? 1 : 0, hits: [...q].map((_, i) => at + i) };
  const hits = [];
  let from = 0;
  for (const ch of q) {
    const i = t.indexOf(ch, from);
    if (i < 0) return null;
    hits.push(i);
    from = i + 1;
  }
  return { score: 2, hits };
}

export function makeIndex({ channels = [], roles = [], members = [], emojis = [] }) {
  const byId = (arr) => new Map(arr.map((x) => [x.id, x]));
  return { ch: byId(channels), role: byId(roles), user: byId(members), emoji: byId(emojis) };
}

function tokenFor(raw, index) {
  const m = raw.match(/^<(#|@&|@!?)(\d+)>$/);
  if (m) {
    if (m[1] === '#') {
      const c = index.ch.get(m[2]);
      return c && `#${bareChannel(c.label)}`;
    }
    const x = (m[1] === '@&' ? index.role : index.user).get(m[2]);
    return x && `@${x.name}`;
  }
  const e = raw.match(/^<a?:\w+:(\d+)>$/);
  const found = e && index.emoji.get(e[1]);
  return found && `:${found.name}:`;
}

const RAW = /<(?:#|@&|@!?)\d+>|<a?:\w+:\d+>/g;

// Returns the text to show plus the token -> raw map needed to convert back.
// Two different ids with the same name: the second stays raw.
export function toReadable(raw, index, map = new Map()) {
  const shown = (raw || '').replace(RAW, (r) => {
    const token = tokenFor(r, index);
    if (!token || (map.has(token) && map.get(token) !== r)) return r;
    map.set(token, r);
    return token;
  });
  return { shown, map };
}

// Only names already mentioned or picked are converted, so typing a name by hand never pings.
export function toRaw(shown, map) {
  if (!map.size) return shown;
  const escaped = [...map.keys()]
    .sort((a, b) => b.length - a.length)
    .map((k) => k.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + (k.endsWith(':') ? '' : '(?![A-Za-z0-9_])'));
  return shown.replace(new RegExp(escaped.join('|'), 'g'), (k) => map.get(k));
}

// Ranges of intact mentions in the shown text (@everyone and @here always ping)
export function mentionSpans(shown, map) {
  const keys = [...new Set([...map.keys(), '@everyone', '@here'])]
    .sort((a, b) => b.length - a.length)
    .map((k) => k.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + (k.endsWith(':') ? '' : '(?![A-Za-z0-9_])'));
  return [...shown.matchAll(new RegExp(keys.join('|'), 'g'))].map((m) => ({
    start: m.index,
    end: m.index + m[0].length,
  }));
}

// After an edit: which broken mention (if any) should be searched again?
export function trackBroken(prev, next, spans, broken) {
  let p = 0;
  while (p < prev.length && p < next.length && prev[p] === next[p]) p++;
  let tail = 0;
  while (tail < prev.length - p && tail < next.length - p &&
         prev[prev.length - 1 - tail] === next[next.length - 1 - tail]) tail++;
  const oldEnd = prev.length - tail;
  const delta = next.length - prev.length;
  const hit = spans.find((x) =>
    oldEnd > p
      ? p < x.end && oldEnd > x.start
      : p > x.start && (p < x.end || (p === x.end && /\w/.test(next[p])))
  );
  let out = null;
  if (hit) {
    out = { start: hit.start, end: hit.end + delta };
  } else if (broken) {
    if (p >= broken.start && p <= broken.end) out = { start: broken.start, end: broken.end + delta };
    else if (p < broken.start) out = { start: broken.start + delta, end: broken.end + delta };
    else out = broken;
  }
  const ok = out && out.end > out.start && '@#:'.includes(next[out.start] || ' ') &&
    !next.slice(out.start, out.end).includes('\n');
  return ok ? out : null;
}
