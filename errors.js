// The one place that works out what went wrong and how to say it
export const BAD_LINK = 'Enter a valid message link.';
export const NO_TOKEN = 'Add a bot token in Credentials first.';

// An error whose message is already written for the person using the app
export function linkRule(message) {
  const err = new Error(message);
  err.rule = true;
  return err;
}

export function errorFlags(err) {
  const msg = String(err?.message || '');
  const lower = msg.toLowerCase();
  const status = (n) => new RegExp(`^${n}\\b|\\(${n}\\)`).test(msg);
  const isDeleted = lower.includes('unknown message');
  return {
    isTimeout: lower.includes('took too long'),
    isDeleted,
    isOffline: /could not reach discord|network|internet/.test(lower),
    isRateLimit: status(429) || lower.includes('rate limit'),
    isAuth: status(401) || lower.includes('unauthorized'),
    isPerm: status(403) || /missing (permission|access)/.test(lower),
    isNotFound: status(404) || /unknown (channel|webhook)/.test(lower) || isDeleted,
    isTooLarge: status(413) || /too large|request entity/.test(lower),
    isBadRequest: status(400) || lower.includes('invalid form'),
    isServer: /^5\d\d\b|\(5\d\d\)/.test(msg),
  };
}

export function linkError(err, { guildId, bots = [], botId } = {}) {
  if (err?.rule) return err.message;
  const e = errorFlags(err);
  if (e.isRateLimit) {
    const wait = err?.waitSeconds ? `in ${err.waitSeconds} seconds` : 'shortly';
    return `Rate limit reached. Try again ${wait}.`;
  }
  if (e.isTimeout || e.isOffline || e.isServer) {
    return 'Couldn’t check the link. Check your connection and try again.';
  }
  if (e.isAuth) return 'Invalid bot token. Check Credentials.';
  if (e.isPerm) {
    const other =
      guildId &&
      bots.find((b) => b.id !== botId && (b.servers || []).some((s) => s.id === guildId));
    const tip = other ? `Try switching to ${other.name}.` : 'Check the bot’s channel permissions.';
    return `Bot can’t access this message. ${tip}`;
  }
  if (e.isNotFound) return 'Message not found. Check the link.';
  return err?.message ? `Couldn’t check the link. ${err.message}` : 'Couldn’t check the link.';
}

// Extra line for error toasts
export function errorHint(message) {
  const e = errorFlags({ message });
  if (e.isPerm) return 'Check the bot’s permissions for this channel.';
  if (e.isNotFound) return 'Check that it still exists in Discord.';
  if (e.isAuth) return 'Check the token or webhook in Credentials.';
  return '';
}

// Single source of truth for blocking red form errors shown above the bottom bar
export function collectFormErrors({
  hasDestination = true,
  missingDestinationText = '',
  mode = 'Normal',
  jsonValid = true,
  jsonDirty = false,
  validationErr = '',
} = {}) {
  const out = [];
  const push = (msg) => {
    const clean = String(msg || '').trim();
    if (clean && !out.includes(clean)) out.push(clean);
  };
  if (mode === 'JSON') {
    if (!jsonValid) {
      push('Fix the JSON syntax error before continuing.');
    } else if (jsonDirty) {
      push('Tap Apply to save your JSON changes, or Cancel to discard.');
    }
  }
  if (!hasDestination) {
    push(missingDestinationText || 'Select a destination to continue.');
  }
  if (validationErr) {
    push(validationErr);
  }
  return out;
}
