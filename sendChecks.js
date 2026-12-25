const MB = 1024 * 1024;

// Discord's per-file limit. Without a known boost tier, only block what no server accepts.
export const fileLimitBytes = (tier) => {
  if (typeof tier !== 'number') return 100 * MB;
  return (tier >= 3 ? 100 : tier === 2 ? 50 : 20) * MB;
};

// 'error' will certainly be rejected, 'warn' may be, '' is fine
export function fileStatus(size, tier) {
  if (Number(size) > fileLimitBytes(tier)) return 'error';
  return typeof tier !== 'number' && Number(size) > 20 * MB ? 'warn' : '';
}

export function oversizedFiles(parts, tier) {
  const limit = fileLimitBytes(tier);
  return parts.flatMap((p) => p?.files || []).filter((f) => Number(f.size) > limit);
}

export const sentNotice = (count) =>
  `${count} ${count === 1 ? 'message is' : 'messages are'} already posted. Tap Continue to send the rest, or Clean up to delete ${count === 1 ? 'it' : 'them'}.`;
