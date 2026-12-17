import {
  match,
  makeIndex,
  toReadable,
  toRaw,
  mentionSpans,
  trackBroken,
  parseTimeQuery,
  formatRelativeTime,
} from '../mentions';

describe('match', () => {
  test('scores prefix > substring > subsequence', () => {
    expect(match('ann', 'announcements')?.score).toBe(0);
    expect(match('nounce', 'announcements')?.score).toBe(1);
    expect(match('anm', 'announcements')?.score).toBe(2);
    expect(match('xyz', 'announcements')).toBeNull();
  });
});

describe('toReadable & toRaw round-trip', () => {
  const index = makeIndex({
    channels: [{ id: '100', label: '#general' }],
    roles: [{ id: '200', name: 'Mods' }],
    members: [{ id: '300', name: 'Alex' }],
    emojis: [{ id: '400', name: 'wave', animated: false }],
  });

  test('converts raw Discord tokens to readable labels and back', () => {
    const raw = 'Hi <@300> and <@&200> in <#100> <:wave:400>';
    const { shown, map } = toReadable(raw, index);
    expect(shown).toBe('Hi @Alex and @Mods in #general :wave:');
    expect(toRaw(shown, map)).toBe(raw);
  });

  test('does not convert hand-typed mentions not in map', () => {
    const { shown, map } = toReadable('Hello @Alex', index);
    expect(shown).toBe('Hello @Alex');
    expect(toRaw(shown, map)).toBe('Hello @Alex');
  });

  test('detects intact mention spans including @everyone and @here', () => {
    const { shown, map } = toReadable('Ping <@300> and @here', index);
    const spans = mentionSpans(shown, map);
    expect(spans).toHaveLength(2);
    expect(shown.slice(spans[0].start, spans[0].end)).toBe('@Alex');
    expect(shown.slice(spans[1].start, spans[1].end)).toBe('@here');
  });

  test('tracks broken mention when user backspaces into a mention', () => {
    const prev = 'Hi @Alex';
    const next = 'Hi @Ale';
    const spans = [{ start: 3, end: 8 }];
    expect(trackBroken(prev, next, spans, null)).toEqual({ start: 3, end: 7 });
  });
});

describe('parseTimeQuery & formatRelativeTime', () => {
  const fixedNow = new Date(2026, 5, 15, 12, 0, 0, 0); // June 15, 2026 12:00 local

  test('parses relative offsets and trailing style filters', () => {
    const { date, styleFilter } = parseTimeQuery('+2h rel', fixedNow);
    expect(date.getTime() - fixedNow.getTime()).toBe(2 * 3600 * 1000);
    expect(styleFilter).toBe('rel');
  });

  test('parses ISO dates with clock times', () => {
    const { date } = parseTimeQuery('2026-12-25 18:30', fixedNow);
    expect(date.getFullYear()).toBe(2026);
    expect(date.getMonth()).toBe(11);
    expect(date.getDate()).toBe(25);
    expect(date.getHours()).toBe(18);
    expect(date.getMinutes()).toBe(30);
  });

  test('formats relative time labels', () => {
    expect(formatRelativeTime(0)).toBe('just now');
    expect(formatRelativeTime(120)).toBe('in 2 minutes');
    expect(formatRelativeTime(-7200)).toBe('2 hours ago');
  });
});
