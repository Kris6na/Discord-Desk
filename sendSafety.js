export const UNSURE = 'Discord may have received it, so check the channel before retrying.';

// Discord allows up to 25 characters
export const newNonce = () =>
  `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`.slice(0, 25);

// One history item per channel or thread. Running it again after a retry
// replaces the earlier partial item instead of adding a second one.
export function mergeSentHistory(prev, entries) {
  const byChannel = new Map();
  entries.forEach((e) => {
    if (!byChannel.has(e.channel)) byChannel.set(e.channel, []);
    byChannel.get(e.channel).push(e);
  });
  const grouped = [...byChannel.values()].map((list) =>
    list.length > 1
      ? { ...list[0], partIds: list.map((e) => e.id), partCount: list.length }
      : list[0]
  );
  const ids = new Set(entries.map((e) => e.id));
  return [...grouped, ...(prev || []).filter((x) => x && !ids.has(x.id))];
}
