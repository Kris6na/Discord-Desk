import {
  DEFAULT_CFG,
  DEFAULT_SPLIT,
  DEFAULT_SUGGESTION_TYPES,
  DEFAULT_TOOLBAR_BUTTONS,
  DEFAULT_DELIVERY_OPTIONS,
  MAX_SPLIT_PARTS,
} from './api';

export const SAVED_MESSAGES_KEY = 'discord_desk_saved_messages_v1';
export const SENT_HISTORY_KEY = 'discord_desk_sent_history_v1';
export const botGuildCacheKey = (botId, guildId) => `guild_cache_${botId}_${guildId}`;

export function defaultFormFromCfg(cfg) {
  return {
    body: '',
    above: '',
    embeds: [],
    blocks: [],
    threadId: '',
    threadName: '',
    replyTo: '',
    parentLink: '',
    silent: !!cfg?.defaultSilent,
    noPreview: !!cfg?.defaultNoPreview,
    spoilerImages: false,
    username: cfg?.defaultWebhookName || '',
    avatar: cfg?.defaultWebhookAvatar || '',
  };
}

// The server a bot opens on, and that server's saved default channel
export function defaultTargetFor(bot, serverId) {
  const list = Array.isArray(bot?.servers) ? bot.servers : [];
  const srv =
    list.find((x) => x.id === serverId) ||
    list.find((x) => x.id === bot?.defaultServerId) ||
    list[0];
  return { guildId: srv?.id || '', channel: srv?.defaultChannelId || '' };
}

export function getBots(cfg) {
  if (!cfg) return [];
  if (Array.isArray(cfg.bots) && cfg.bots.length) {
    return cfg.bots.filter((b) => b && (b.token || '').trim());
  }
  if ((cfg.token || '').trim()) {
    return [
      {
        id: 'legacy-bot-1',
        name: 'Default Bot',
        discordName: '',
        avatarUrl: '',
        servers: [],
        token: cfg.token.trim(),
      },
    ];
  }
  return [];
}

export function getWebhooks(cfg) {
  if (!cfg) return [];
  if (Array.isArray(cfg.webhooks) && cfg.webhooks.length) {
    return cfg.webhooks.filter((h) => h && h.url);
  }
  if (cfg.webhook) {
    return [{ id: 'legacy-1', name: 'Default Webhook', url: cfg.webhook, channelId: '' }];
  }
  return [];
}

export function getDefaultSender(cfg) {
  const bots = getBots(cfg);
  const hooks = getWebhooks(cfg);
  const pref = cfg?.defaultSender;
  if (pref && pref.kind === 'bot' && bots.some((b) => b.id === pref.id)) {
    return { kind: 'bot', id: pref.id };
  }
  if (pref && pref.kind === 'webhook' && hooks.some((h) => h.id === pref.id)) {
    return { kind: 'webhook', id: pref.id };
  }
  if (cfg?.defaultUseWebhook && hooks.length) {
    return { kind: 'webhook', id: hooks[0].id };
  }
  if (bots.length) return { kind: 'bot', id: bots[0].id };
  if (hooks.length) return { kind: 'webhook', id: hooks[0].id };
  return null;
}

export function buildSettingsState(src) {
  const bots = getBots(src).map((b) => {
    const srvs = (Array.isArray(b.servers) ? b.servers : []).map((sItem) => ({
      ...sItem,
      defaultChannelId:
        typeof sItem.defaultChannelId === 'string' ? sItem.defaultChannelId : '',
    }));
    const defSrvId =
      b.defaultServerId && srvs.some((sItem) => sItem.id === b.defaultServerId)
        ? b.defaultServerId
        : srvs[0]?.id || '';
    return {
      ...b,
      servers: srvs,
      defaultServerId: defSrvId,
    };
  });
  const hooks = getWebhooks(src);
  const def = getDefaultSender({ ...src, bots, webhooks: hooks });
  return {
    ...DEFAULT_CFG,
    ...src,
    themeMode:
      src.themeMode === 'light' || src.themeMode === 'dark' ? src.themeMode : 'system',
    bots,
    token: bots[0]?.token || src.token || '',
    webhooks: hooks,
    webhook: hooks[0]?.url || '',
    defaultSender: def,
    suggestionsEnabled: src.suggestionsEnabled !== false,
    suggestionTypes: { ...DEFAULT_SUGGESTION_TYPES, ...(src.suggestionTypes || {}) },
    toolbarEnabled: src.toolbarEnabled !== false,
    toolbarButtons: { ...DEFAULT_TOOLBAR_BUTTONS, ...(src.toolbarButtons || {}) },
    deliveryOptionsEnabled: src.deliveryOptionsEnabled !== false,
    deliveryOptions: { ...DEFAULT_DELIVERY_OPTIONS, ...(src.deliveryOptions || {}) },
    compressPhotos: src.compressPhotos !== false,
    split: { ...DEFAULT_SPLIT, ...(src.split || {}), maxParts: MAX_SPLIT_PARTS },
  };
}

export function channelDisplay(list, id) {
  if (!id) return '';
  const hit = (list || []).find((x) => x.id === id);
  return hit ? hit.label || hit.name : `Channel (${id})`;
}
