import { useEffect, useState, useCallback, useRef } from 'react';
import * as Store from 'expo-secure-store';
import Cache from '@react-native-async-storage/async-storage';
import { getBots, getWebhooks } from './windows';
import {
  DEFAULT_CFG,
  DEFAULT_SPLIT,
  DEFAULT_SUGGESTION_TYPES,
  DEFAULT_TOOLBAR_BUTTONS,
  DEFAULT_DELIVERY_OPTIONS,
} from './api';
import { showToast } from './ui';

const LEGACY_SECRETS_KEY = 'discord_desk_secrets';
const sanitizeSecretKey = (prefix, id) =>
  `${prefix}${String(id || '').replace(/[^a-zA-Z0-9._-]/g, '_')}`;
const botSecretKey = (id) => sanitizeSecretKey('dd_bot_', id);
const hookSecretKey = (id) => sanitizeSecretKey('dd_hook_', id);

export function mergeCfg(secretsObj, prefsObj) {
  const sec = secretsObj || {};
  const prefs = prefsObj || {};
  const botTokens = sec.botTokens && typeof sec.botTokens === 'object' ? sec.botTokens : {};
  const webhookUrls =
    sec.webhookUrls && typeof sec.webhookUrls === 'object' ? sec.webhookUrls : {};

  let bots = Array.isArray(prefs.bots)
    ? prefs.bots
        .map((b) => ({
          ...b,
          servers: Array.isArray(b.servers) ? b.servers : [],
          defaultServerId: typeof b.defaultServerId === 'string' ? b.defaultServerId : '',
          token: (botTokens[b.id] || b.token || '').trim(),
        }))
        .filter((b) => b.token)
    : [];

  if (!bots.length && (sec.token || '').trim()) {
    bots = [
      {
        id: 'legacy-bot-1',
        name: 'Default Bot',
        discordName: '',
        avatarUrl: '',
        servers: [],
        defaultServerId: '',
        token: sec.token.trim(),
      },
    ];
  }

  let webhooks = Array.isArray(prefs.webhooks)
    ? prefs.webhooks
        .map((h) => ({
          ...h,
          url: (webhookUrls[h.id] || h.url || '').trim(),
        }))
        .filter((h) => h.url)
    : [];

  const legacyWebhook = (sec.webhook || prefs.webhook || '').trim();
  if (!webhooks.length && legacyWebhook) {
    webhooks = [
      {
        id: 'legacy-1',
        name: 'Default Webhook',
        url: legacyWebhook,
        channelId: '',
      },
    ];
  }

  const primaryToken =
    (prefs.defaultSender?.kind === 'bot'
      ? bots.find((b) => b.id === prefs.defaultSender.id)?.token
      : '') ||
    bots[0]?.token ||
    (sec.token || '').trim() ||
    '';

  const primaryWebhook =
    (prefs.defaultSender?.kind === 'webhook'
      ? webhooks.find((h) => h.id === prefs.defaultSender.id)?.url
      : '') ||
    webhooks[0]?.url ||
    legacyWebhook ||
    '';

  const merged = {
    ...DEFAULT_CFG,
    ...prefs,
    themeMode:
      prefs.themeMode === 'light' || prefs.themeMode === 'dark' ? prefs.themeMode : 'system',
    bots,
    token: primaryToken,
    webhooks,
    webhook: primaryWebhook,
  };
  merged.split = { ...DEFAULT_SPLIT, ...(prefs.split || {}) };
  merged.suggestionTypes = { ...DEFAULT_SUGGESTION_TYPES, ...(prefs.suggestionTypes || {}) };
  merged.toolbarButtons = { ...DEFAULT_TOOLBAR_BUTTONS, ...(prefs.toolbarButtons || {}) };
  merged.deliveryOptions = { ...DEFAULT_DELIVERY_OPTIONS, ...(prefs.deliveryOptions || {}) };
  return merged;
}

export function resolveTokenForItem(cfg, item) {
  const bots = getBots(cfg);
  if (item?.botId) {
    const hit = bots.find((b) => b.id === item.botId);
    return hit?.token || '';
  }
  return bots[0]?.token || (cfg?.token || '').trim();
}

export function resolveWebhookUrlForItem(cfg, item) {
  const hooks = getWebhooks(cfg);
  if (item?.hookId) {
    const hit = hooks.find((h) => h.id === item.hookId);
    if (hit?.url) return hit.url;
  }
  return (item?.hookUrl || '').trim();
}

export function useConfigStorage() {
  const [cfg, setCfg] = useState(null);
  const cfgRef = useRef(null);
  cfgRef.current = cfg;
  const unreadableBotsRef = useRef([]);
  const unreadableHooksRef = useRef([]);

  const saveCfg = useCallback(async (nextCfg, { silent = false } = {}) => {
    const {
      token,
      bots = [],
      webhook: legacyHook,
      webhooks = [],
      ...restPrefs
    } = nextCfg;

    const cleanBots = (Array.isArray(bots) ? bots : []).filter((b) => b && (b.token || '').trim());
    const botTokens = {};
    const sanitizedBots = cleanBots.map(({ token: bTok, ...meta }) => {
      botTokens[meta.id] = bTok.trim();
      return {
        ...meta,
        servers: Array.isArray(meta.servers) ? meta.servers : [],
        defaultServerId: typeof meta.defaultServerId === 'string' ? meta.defaultServerId : '',
      };
    });

    const cleanHooks = (Array.isArray(webhooks) ? webhooks : []).filter(
      (h) => h && (h.url || '').trim()
    );
    const webhookUrls = {};
    const sanitizedHooks = cleanHooks.map(({ url: hUrl, ...meta }) => {
      webhookUrls[meta.id] = hUrl.trim();
      return meta;
    });

    const primaryToken =
      (restPrefs.defaultSender?.kind === 'bot'
        ? botTokens[restPrefs.defaultSender.id]
        : '') ||
      cleanBots[0]?.token?.trim() ||
      (token || '').trim() ||
      '';

    const primaryWebhook =
      (restPrefs.defaultSender?.kind === 'webhook'
        ? webhookUrls[restPrefs.defaultSender.id]
        : '') ||
      cleanHooks[0]?.url?.trim() ||
      (legacyHook || '').trim() ||
      '';

    const nextBotIds = new Set(cleanBots.map((b) => b.id));
    const nextHookIds = new Set(cleanHooks.map((h) => h.id));
    const preservedBots = unreadableBotsRef.current.filter((b) => b?.id && !nextBotIds.has(b.id));
    const preservedHooks = unreadableHooksRef.current.filter((h) => h?.id && !nextHookIds.has(h.id));
    const preservedBotIds = new Set(preservedBots.map((b) => b.id));
    const preservedHookIds = new Set(preservedHooks.map((h) => h.id));

    const prefsToStore = {
      ...restPrefs,
      bots: [...sanitizedBots, ...preservedBots],
      webhooks: [...sanitizedHooks, ...preservedHooks],
      webhook: '',
    };

    const prevBots = Array.isArray(cfgRef.current?.bots) ? cfgRef.current.bots : [];
    const prevHooks = Array.isArray(cfgRef.current?.webhooks) ? cfgRef.current.webhooks : [];

    const secretOps = [
      ...cleanBots.map((b) => Store.setItemAsync(botSecretKey(b.id), b.token.trim())),
      ...cleanHooks.map((h) => Store.setItemAsync(hookSecretKey(h.id), h.url.trim())),
      ...prevBots
        .filter((b) => b?.id && !nextBotIds.has(b.id) && !preservedBotIds.has(b.id))
        .map((b) => Store.deleteItemAsync(botSecretKey(b.id)).catch(() => {})),
      ...prevHooks
        .filter((h) => h?.id && !nextHookIds.has(h.id) && !preservedHookIds.has(h.id))
        .map((h) => Store.deleteItemAsync(hookSecretKey(h.id)).catch(() => {})),
      Store.deleteItemAsync(LEGACY_SECRETS_KEY).catch(() => {}),
    ];

    await Promise.all([
      ...secretOps,
      Cache.setItem('discord_desk_prefs', JSON.stringify(prefsToStore)),
    ]);

    setCfg({
      ...nextCfg,
      bots: cleanBots,
      token: primaryToken,
      webhooks: cleanHooks,
      webhook: primaryWebhook,
    });
    if (!silent) {
      showToast('Saved', 'Settings saved.', 'success');
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    let errTimerId = null;
    (async () => {
      let hadCredError = false;
      let hadPrefError = false;
      try {
        const [secRaw, prefRaw] = await Promise.all([
          Store.getItemAsync(LEGACY_SECRETS_KEY).catch(() => {
            hadCredError = true;
            return null;
          }),
          Cache.getItem('discord_desk_prefs').catch(() => {
            hadPrefError = true;
            return null;
          }),
        ]);
        const legacySec = secRaw ? JSON.parse(secRaw) : {};
        const pref = prefRaw ? JSON.parse(prefRaw) : {};

        const botTokens =
          legacySec.botTokens && typeof legacySec.botTokens === 'object'
            ? { ...legacySec.botTokens }
            : {};
        const webhookUrls =
          legacySec.webhookUrls && typeof legacySec.webhookUrls === 'object'
            ? { ...legacySec.webhookUrls }
            : {};

        const prefBots = Array.isArray(pref.bots) ? pref.bots : [];
        const prefHooks = Array.isArray(pref.webhooks) ? pref.webhooks : [];

        const failedBots = [];
        const failedHooks = [];
        await Promise.all([
          ...prefBots.map(async (b) => {
            if (!b?.id) return;
            let readFailed = false;
            const tok = await Store.getItemAsync(botSecretKey(b.id)).catch(() => {
              hadCredError = true;
              readFailed = true;
              return null;
            });
            if (tok) botTokens[b.id] = tok;
            else if (readFailed) {
              const { token: _t, ...meta } = b;
              failedBots.push(meta);
            }
          }),
          ...prefHooks.map(async (h) => {
            if (!h?.id) return;
            let readFailed = false;
            const url = await Store.getItemAsync(hookSecretKey(h.id)).catch(() => {
              hadCredError = true;
              readFailed = true;
              return null;
            });
            if (url) webhookUrls[h.id] = url;
            else if (readFailed) {
              const { url: _u, ...meta } = h;
              failedHooks.push(meta);
            }
          }),
        ]);
        unreadableBotsRef.current = failedBots;
        unreadableHooksRef.current = failedHooks;

        const merged = mergeCfg({ ...legacySec, botTokens, webhookUrls }, pref);
        const hadPlaintextHooks =
          Boolean((pref.webhook || '').trim()) ||
          prefHooks.some((h) => Boolean((h?.url || '').trim()));
        if (hadPlaintextHooks || Boolean(secRaw)) {
          await saveCfg(merged, { silent: true });
        } else {
          setCfg(merged);
        }
      } catch {
        hadCredError = true;
        setCfg(mergeCfg({}, {}));
      }

      if (!cancelled && (hadCredError || hadPrefError)) {
        errTimerId = setTimeout(() => {
          if (cancelled) return;
          const title = hadCredError ? 'Credentials Error' : 'Settings Error';
          const msg =
            hadCredError && hadPrefError
              ? 'Could not load saved credentials or settings. Defaults were restored.'
              : hadCredError
              ? 'Some saved bot tokens or webhooks could not be loaded.'
              : 'Could not load saved settings. Defaults were restored.';
          showToast(title, msg, 'error');
        }, 500);
      }
    })();
    return () => {
      cancelled = true;
      if (errTimerId) clearTimeout(errTimerId);
    };
  }, [saveCfg]);

  return { cfg, cfgRef, saveCfg };
}
