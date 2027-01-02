// Pure helpers: matching, <@id> <-> @Name, and <t:unix:style> <-> readable chip conversion.

export const bareChannel = (label) => (label || '').replace(/^(\[Forum\] )?(#|↳ )/, '');

export const TIMESTAMP_STYLES = [
  { code: 'R', name: 'Relative', hint: 'Countdown or elapsed time' },
  { code: 'f', name: 'Short Date/Time', hint: 'Default Discord format' },
  { code: 'F', name: 'Long Date/Time', hint: 'Includes day of week' },
  { code: 't', name: 'Short Time', hint: 'Hours and minutes' },
  { code: 'T', name: 'Long Time', hint: 'Includes seconds' },
  { code: 'd', name: 'Short Date', hint: 'Numeric date' },
  { code: 'D', name: 'Long Date', hint: 'Month name, day & year' },
];

export function formatRelativeTime(diffSec) {
  const abs = Math.abs(diffSec);
  const future = diffSec > 0;
  const wrap = (n, unit) => {
    const label = `${n} ${unit}${n === 1 ? '' : 's'}`;
    return future ? `in ${label}` : `${label} ago`;
  };
  if (abs < 10) return 'just now';
  if (abs < 60) return wrap(Math.round(abs), 'second');
  const mins = Math.round(abs / 60);
  if (mins < 60) return wrap(mins, 'minute');
  const hours = Math.round(abs / 3600);
  if (hours < 24) return wrap(hours, 'hour');
  const days = Math.round(abs / 86400);
  if (days < 30) return wrap(days, 'day');
  const months = Math.round(days / 30);
  if (months < 12) return wrap(months, 'month');
  return wrap(Math.round(days / 365), 'year');
}

export function formatDiscordTimestamp(unixSec, style = 'f') {
  const d = new Date(unixSec * 1000);
  if (isNaN(d.getTime())) return `<t:${unixSec}:${style}>`;
  if (style === 'R') {
    return formatRelativeTime(Math.round((d.getTime() - Date.now()) / 1000));
  }
  if (style === 't') return d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  if (style === 'T') return d.toLocaleTimeString();
  if (style === 'd') return d.toLocaleDateString();
  if (style === 'D')
    return d.toLocaleDateString([], { year: 'numeric', month: 'long', day: 'numeric' });
  if (style === 'F')
    return d.toLocaleString([], {
      weekday: 'long',
      year: 'numeric',
      month: 'long',
      day: 'numeric',
      hour: 'numeric',
      minute: '2-digit',
    });
  return d.toLocaleString([], {
    year: 'numeric',
    month: 'long',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
}

const MONTHS = {
  jan: 0, january: 0,
  feb: 1, february: 1,
  mar: 2, march: 2,
  apr: 3, april: 3,
  may: 4,
  jun: 5, june: 5,
  jul: 6, july: 6,
  aug: 7, august: 7,
  sep: 8, sept: 8, september: 8,
  oct: 9, october: 9,
  nov: 10, november: 10,
  dec: 11, december: 11,
};

function makeStrictDate(y, mo, day, now) {
  if (mo < 0 || mo > 11 || day < 1 || day > 31) return null;
  const d = new Date(y, mo, day, now.getHours(), now.getMinutes(), 0, 0);
  if (d.getFullYear() !== y || d.getMonth() !== mo || d.getDate() !== day) return null;
  return d;
}

function applyClock(baseDate, hourRaw, minRaw, secRaw, ampmRaw) {
  let h = Number(hourRaw);
  const m = minRaw !== undefined ? Number(minRaw) : 0;
  const s = secRaw !== undefined ? Number(secRaw) : 0;
  if (m < 0 || m > 59 || s < 0 || s > 59) return null;
  if (ampmRaw) {
    if (h < 1 || h > 12) return null;
    const ap = ampmRaw.toLowerCase();
    if (ap === 'pm' && h < 12) h += 12;
    if (ap === 'am' && h === 12) h = 0;
  } else if (h < 0 || h > 23) {
    return null;
  }
  const d = new Date(baseDate.getTime());
  d.setHours(h, m, s, 0);
  return d;
}

function tryParseDateTime(str, now) {
  const s = (str || '').trim();
  if (!s) return null;

  // Relative offset: +30m, +2h, +3d, -1h, in 2 hours
  const rel = s.match(
    /^(?:in\s+)?([+-]?\d+(?:\.\d+)?)\s*(s|sec|secs|second|seconds|m|min|mins|minute|minutes|h|hr|hrs|hour|hours|d|day|days|w|wk|wks|week|weeks)$/i
  );
  if (rel) {
    const num = parseFloat(rel[1]);
    const u = rel[2].toLowerCase();
    const mult = u.startsWith('s')
      ? 1000
      : u.startsWith('m')
      ? 60000
      : u.startsWith('h')
      ? 3600000
      : u.startsWith('d')
      ? 86400000
      : 604800000;
    return new Date(now.getTime() + Math.round(num * mult));
  }

  if (/^now$/i.test(s)) return new Date(now.getTime());
  if (/^tomorrow$/i.test(s)) {
    const d = new Date(now.getTime());
    d.setDate(d.getDate() + 1);
    return d;
  }

  // Clock time today: 18:30, 6:30pm, 6pm
  const clk = s.match(/^(\d{1,2})(?::(\d{2}))?(?::(\d{2}))?\s*(am|pm)?$/i);
  if (clk && (clk[2] !== undefined || clk[4])) {
    return applyClock(now, clk[1], clk[2], clk[3], clk[4]);
  }

  // ISO date YYYY-MM-DD [HH:MM[:SS] [am|pm]]
  const iso = s.match(
    /^(\d{4})[-/](\d{1,2})[-/](\d{1,2})(?:[T\s]+(\d{1,2})(?::(\d{2}))?(?::(\d{2}))?\s*(am|pm)?)?$/i
  );
  if (iso) {
    const y = Number(iso[1]);
    const mo = Number(iso[2]) - 1;
    const day = Number(iso[3]);
    const base = makeStrictDate(y, mo, day, now);
    if (!base) return null;
    if (iso[4] !== undefined) {
      return applyClock(base, iso[4], iso[5], iso[6], iso[7]);
    }
    return base;
  }

  // Slash date MM/DD/YYYY [HH:MM [am|pm]]
  const us = s.match(
    /^(\d{1,2})\/(\d{1,2})\/(\d{4})(?:\s+(\d{1,2})(?::(\d{2}))?(?::(\d{2}))?\s*(am|pm)?)?$/i
  );
  if (us) {
    const mo = Number(us[1]) - 1;
    const day = Number(us[2]);
    const y = Number(us[3]);
    const base = makeStrictDate(y, mo, day, now);
    if (!base) return null;
    if (us[4] !== undefined) {
      return applyClock(base, us[4], us[5], us[6], us[7]);
    }
    return base;
  }

  // Month name: Dec 25, Dec 25 2026, Dec 25 8pm, December 25, 2026 20:00
  const mon = s.match(
    /^([a-z]{3,9})\s+(\d{1,2})(?:,?\s+(\d{4}))?(?:\s+(\d{1,2})(?::(\d{2}))?(?::(\d{2}))?\s*(am|pm)?)?$/i
  );
  if (mon && Object.prototype.hasOwnProperty.call(MONTHS, mon[1].toLowerCase())) {
    const mo = MONTHS[mon[1].toLowerCase()];
    const day = Number(mon[2]);
    const y = mon[3] ? Number(mon[3]) : now.getFullYear();
    const base = makeStrictDate(y, mo, day, now);
    if (!base) return null;
    if (mon[4] !== undefined) {
      return applyClock(base, mon[4], mon[5], mon[6], mon[7]);
    }
    return base;
  }

  return null;
}

export function parseTimeQuery(query, now = new Date()) {
  const raw = (query || '').trim();
  if (!raw) return { date: now, styleFilter: '' };

  const direct = tryParseDateTime(raw, now);
  if (direct && !isNaN(direct.getTime())) {
    return { date: direct, styleFilter: '' };
  }

  // Try splitting trailing style word (e.g. "+2h rel" or "18:30 short")
  const parts = raw.split(/\s+/);
  if (parts.length >= 2) {
    const head = parts.slice(0, -1).join(' ');
    const tail = parts[parts.length - 1];
    const parsedHead = tryParseDateTime(head, now);
    if (parsedHead && !isNaN(parsedHead.getTime())) {
      return { date: parsedHead, styleFilter: tail };
    }
  }

  return { date: now, styleFilter: raw };
}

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
  if (e) {
    const found = index.emoji.get(e[1]);
    return found && `:${found.name}:`;
  }
  const t = raw.match(/^<t:(-?\d+)(?::([tTdDfFR]))?>$/);
  if (t) {
    return `🕒 ${formatDiscordTimestamp(Number(t[1]), t[2] || 'f')}`;
  }
  return null;
}

const RAW = /<(?:#|@&|@!?)\d+>|<a?:\w+:\d+>|<t:-?\d+(?::[tTdDfFR])?>/g;

// Returns the text to show plus the token -> raw map needed to convert back.
// Two different ids with the same name: the second stays raw.
export function toReadable(raw, index, map = new Map()) {
  const str = raw || '';
  if (!str || str.indexOf('<') === -1) return { shown: str, map };
  const shown = str.replace(RAW, (r) => {
    const token = tokenFor(r, index);
    if (!token || (map.has(token) && map.get(token) !== r)) return r;
    map.set(token, r);
    return token;
  });
  return { shown, map };
}

// Only names/chips already mentioned or picked are converted, so typing by hand never pings.
export function toRaw(shown, map) {
  if (!map.size) return shown;
  const escaped = [...map.keys()]
    .sort((a, b) => b.length - a.length)
    .map((k) => k.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + (k.endsWith(':') ? '' : '(?![A-Za-z0-9_])'));
  return shown.replace(new RegExp(escaped.join('|'), 'g'), (k) => map.get(k));
}

// Ranges of intact mentions/chips in the shown text (@everyone and @here always ping)
export function mentionSpans(shown, map) {
  if (!shown) return [];
  if (!map.size && shown.indexOf('@everyone') === -1 && shown.indexOf('@here') === -1) {
    return [];
  }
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
