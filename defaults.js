export const MAX_SPLIT_PARTS = 10;

export const DEFAULT_SPLIT = {
  enabled: true,
  boundary: 'paragraph',
  label: 'none',
  maxParts: MAX_SPLIT_PARTS,
  delayMs: 1200,
};

export const CACHE_MAX_AGE_MS = 24 * 60 * 60 * 1000;

export function isCacheStale(syncedAt, maxAgeMs = CACHE_MAX_AGE_MS) {
  if (!syncedAt || typeof syncedAt !== 'number') return true;
  return Date.now() - syncedAt > maxAgeMs;
}

export const HARD_LIMITS = {
  maxTotalChars: 100000,
  maxPartsCap: MAX_SPLIT_PARTS,
  maxV2Utf8Bytes: 9000,
};

export const DEFAULT_SUGGESTION_TYPES = {
  mentions: true,
  channels: true,
  emojis: true,
  timestamps: true,
};

export const DEFAULT_TOOLBAR_BUTTONS = {
  bold: true,
  italic: true,
  underline: true,
  strikethrough: true,
  spoiler: true,
  code: true,
  quote: true,
  heading: true,
  link: true,
  timestamp: true,
  emoji: true,
  channel: true,
  mention: true,
  copy: true,
  paste: true,
  clear: true,
};

export const DEFAULT_MENTION_TYPES = {
  users: true,
  roles: true,
  everyone: false,
};

export const DEFAULT_DELIVERY_OPTIONS = {
  mentions: true,
  silent: true,
  suppressEmbeds: true,
};

export const DEFAULT_CFG = {
  themeMode: 'system',
  token: '',
  bots: [],
  channel: '',
  webhooks: [],
  webhook: '',
  defaultSender: null,
  defaultUseWebhook: false,
  defaultType: 'Plain',
  defaultWebhookName: '',
  defaultWebhookAvatar: '',
  defaultMentions: false,
  defaultSilent: false,
  defaultNoPreview: false,
  autoSaveDraft: true,
  compressPhotos: true,
  suggestionsEnabled: true,
  suggestionTypes: { ...DEFAULT_SUGGESTION_TYPES },
  toolbarEnabled: true,
  toolbarButtons: { ...DEFAULT_TOOLBAR_BUTTONS },
  deliveryOptionsEnabled: true,
  deliveryOptions: { ...DEFAULT_DELIVERY_OPTIONS },
  split: { ...DEFAULT_SPLIT },
};

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
