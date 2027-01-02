import { sleep } from './defaults';

export {
  MAX_SPLIT_PARTS,
  DEFAULT_SPLIT,
  CACHE_MAX_AGE_MS,
  isCacheStale,
  HARD_LIMITS,
  DEFAULT_SUGGESTION_TYPES,
  DEFAULT_TOOLBAR_BUTTONS,
  DEFAULT_MENTION_TYPES,
  DEFAULT_DELIVERY_OPTIONS,
  DEFAULT_CFG,
  sleep,
} from './defaults';

export {
  editBody,
  splitText,
  buildMessage,
  buildMessages,
  check,
  checkParts,
  splitCounter,
  parseMessageRef,
} from './messageBuilder';

function extractDiscordErrorDetail(obj) {
  if (!obj || typeof obj !== 'object') return '';
  if (Array.isArray(obj._errors) && obj._errors.length) {
    const first = obj._errors[0];
    if (first?.message) return String(first.message);
  }
  for (const val of Object.values(obj)) {
    if (val && typeof val === 'object') {
      const found = extractDiscordErrorDetail(val);
      if (found) return found;
    }
  }
  return '';
}

function makeAbortError() {
  const err = new Error('Request cancelled.');
  err.name = 'AbortError';
  return err;
}

const FETCH_TIMEOUT_MS = 30000;
const UPLOAD_TIMEOUT_MS = 90000;

function sendWithProgress(url, opts, onProgress, signal, timeoutMs = UPLOAD_TIMEOUT_MS) {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(makeAbortError());
      return;
    }
    const xhr = new XMLHttpRequest();
    const cleanup = () => {
      signal?.removeEventListener?.('abort', onAbort);
    };
    const onAbort = () => {
      xhr.abort();
    };
    signal?.addEventListener?.('abort', onAbort);

    xhr.open(opts.method || 'GET', url);
    xhr.timeout = timeoutMs;
    const headers = opts.headers || {};
    Object.entries(headers).forEach(([k, v]) => {
      if (v !== undefined && v !== null) {
        xhr.setRequestHeader(k, String(v));
      }
    });
    if (xhr.upload && typeof onProgress === 'function') {
      let lastPct = -1;
      xhr.upload.onprogress = (e) => {
        if (e && e.lengthComputable && e.total > 0) {
          const pct = Math.max(0, Math.min(100, Math.round((e.loaded / e.total) * 100)));
          if (pct !== lastPct) {
            lastPct = pct;
            onProgress({ loaded: e.loaded, total: e.total, percent: pct });
          }
        }
      };
    }
    xhr.onload = () => {
      cleanup();
      const status = xhr.status || 0;
      resolve({
        ok: status >= 200 && status < 300,
        status,
        text: xhr.responseText || '',
        retryAfter: xhr.getResponseHeader('retry-after'),
      });
    };
    xhr.onerror = () => {
      cleanup();
      reject(new Error('Network error'));
    };
    xhr.ontimeout = () => {
      cleanup();
      reject(new Error('Network timeout'));
    };
    xhr.onabort = () => {
      cleanup();
      reject(makeAbortError());
    };
    xhr.send(opts.body);
  });
}

async function abortableSleep(ms, signal) {
  let elapsed = 0;
  while (elapsed < ms) {
    if (signal?.aborted) throw makeAbortError();
    const chunk = Math.min(100, ms - elapsed);
    await sleep(chunk);
    elapsed += chunk;
  }
  if (signal?.aborted) throw makeAbortError();
}

async function call(url, opts, { onProgress, onRetry, signal, noRetry } = {}) {
  const useXhr =
    typeof onProgress === 'function' &&
    typeof XMLHttpRequest !== 'undefined' &&
    typeof FormData !== 'undefined' &&
    opts.body instanceof FormData;

  // Only a POST/PATCH/DELETE can change something on Discord even if we never see the reply
  const writes = (opts.method || 'GET').toUpperCase() !== 'GET';
  const flag = (err) => {
    if (writes) err.mayHaveSent = true;
    return err;
  };

  for (let attempt = 0; attempt < 3; attempt += 1) {
    if (signal?.aborted) throw makeAbortError();
    let status;
    let ok;
    let text;
    let retryHeader;
    try {
      if (useXhr) {
        const res = await sendWithProgress(url, opts, onProgress, signal, UPLOAD_TIMEOUT_MS);
        status = res.status;
        ok = res.ok;
        text = res.text;
        retryHeader = res.retryAfter;
      } else {
        const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
        let timedOut = false;
        const onExternalAbort = () => controller?.abort();
        signal?.addEventListener?.('abort', onExternalAbort);
        const timerId = controller
          ? setTimeout(() => {
              timedOut = true;
              controller.abort();
            }, FETCH_TIMEOUT_MS)
          : null;
        try {
          const effectiveSignal = controller ? controller.signal : signal;
          const fetchOpts = effectiveSignal ? { ...opts, signal: effectiveSignal } : opts;
          const res = await fetch(url, fetchOpts);
          status = res.status;
          ok = res.ok;
          text = await res.text();
          retryHeader = res.headers?.get?.('retry-after');
        } catch (fetchErr) {
          if (timedOut) {
            throw new Error('Network timeout');
          }
          throw fetchErr;
        } finally {
          if (timerId) clearTimeout(timerId);
          signal?.removeEventListener?.('abort', onExternalAbort);
        }
      }
    } catch (e) {
      if (signal?.aborted || e?.name === 'AbortError') {
        throw flag(makeAbortError());
      }
      if (e?.message === 'Network timeout') {
        throw flag(new Error('Discord took too long to respond. Check the channel before retrying.'));
      }
      throw flag(new Error('Could not reach Discord. Check your internet connection.'));
    }

    if (status === 429) {
      let retrySec = Number(retryHeader) || 0;
      try {
        const j = JSON.parse(text);
        if (typeof j?.retry_after === 'number') retrySec = j.retry_after;
      } catch {}
      if (noRetry || attempt === 2) {
        const err = new Error('429: Discord rate limit exceeded. Try again shortly.');
        err.waitSeconds = Math.ceil(retrySec) || undefined;
        throw err;
      }
      const waitMs = Math.min(Math.max(Math.ceil((retrySec || 1.5) * 1000) + 150, 500), 30000);
      onRetry?.({ attempt: attempt + 1, waitMs, retrySec });
      await abortableSleep(waitMs, signal);
      continue;
    }

    if (!ok) {
      let msg = `Discord error (${status})`;
      try {
        const j = JSON.parse(text);
        if (j?.message) {
          const detail = extractDiscordErrorDetail(j.errors);
          msg =
            detail && detail !== j.message
              ? `${status}: ${j.message} (${detail})`
              : `${status}: ${j.message}`;
        }
      } catch {}
      const failure = new Error(msg);
      throw status >= 500 ? flag(failure) : failure;
    }
    return text;
  }
}

function makeRequest(body, files) {
  if (!files || !files.length) {
    if (body === undefined) {
      return { headers: {}, body: undefined };
    }
    return {
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    };
  }
  const form = new FormData();
  const attachments = files.map((file, idx) => ({
    id: idx,
    filename: file.name,
    ...(file.description ? { description: file.description } : {}),
  }));
  const payload = { ...(body || {}), attachments: body?.attachments || attachments };
  form.append('payload_json', JSON.stringify(payload));
  files.forEach((file, idx) => {
    form.append(`files[${idx}]`, {
      uri: file.uri,
      name: file.name,
      type: file.mimeType || 'application/octet-stream',
    });
  });
  return { headers: {}, body: form };
}

export async function discord(token, path, body, method, files, hooks = {}) {
  const req = makeRequest(body, files);
  const text = await call(
    'https://discord.com/api/v10' + path,
    {
      method: method || (body || (files && files.length) ? 'POST' : 'GET'),
      headers: {
        Authorization: `Bot ${token}`,
        'User-Agent': 'DiscordBot (https://github.com/Kris6na/Discord-Desk, 1.0)',
        ...req.headers,
      },
      body: req.body,
    },
    hooks
  );
  return text ? JSON.parse(text) : {};
}

export async function createThread(
  token,
  channelId,
  {
    name,
    isForum = false,
    isAnnouncement = false,
    message = null,
    files = [],
    onProgress,
    onRetry,
    signal,
  }
) {
  const cleanName = (name || '').trim().slice(0, 100);
  if (!cleanName) throw new Error('Enter a thread name.');
  if (isForum) {
    if (!files || !files.length) {
      return discord(
        token,
        `/channels/${channelId}/threads`,
        { name: cleanName, message },
        'POST',
        undefined,
        { onRetry, signal }
      );
    }
    const form = new FormData();
    const attachments = files.map((file, idx) => ({
      id: idx,
      filename: file.name,
      ...(file.description ? { description: file.description } : {}),
    }));
    const payload = {
      name: cleanName,
      message: { ...(message || {}), attachments },
    };
    form.append('payload_json', JSON.stringify(payload));
    files.forEach((file, idx) => {
      form.append(`files[${idx}]`, {
        uri: file.uri,
        name: file.name,
        type: file.mimeType || 'application/octet-stream',
      });
    });
    const text = await call(
      `https://discord.com/api/v10/channels/${channelId}/threads`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bot ${token}`,
          'User-Agent': 'DiscordBot (https://github.com/Kris6na/Discord-Desk, 1.0)',
        },
        body: form,
      },
      { onProgress, onRetry, signal }
    );
    return text ? JSON.parse(text) : {};
  }
  try {
    return await discord(
      token,
      `/channels/${channelId}/threads`,
      { name: cleanName, type: isAnnouncement ? 10 : 11 },
      'POST',
      undefined,
      { onRetry, signal }
    );
  } catch (e) {
    if (isAnnouncement && /\b400\b/.test(e.message)) throw new Error('Add a source link.');
    throw e;
  }
}

export async function createMessageThread(
  token,
  channelId,
  messageId,
  { name, autoArchiveDuration, onRetry, signal } = {}
) {
  const cleanName = (name || '').trim().slice(0, 100);
  if (!cleanName) throw new Error('Enter a thread name.');
  if (!channelId || !messageId) throw new Error('Missing message target.');
  return discord(
    token,
    `/channels/${channelId}/messages/${messageId}/threads`,
    {
      name: cleanName,
      ...(autoArchiveDuration ? { auto_archive_duration: autoArchiveDuration } : {}),
    },
    'POST',
    undefined,
    { onRetry, signal }
  );
}

function discordAvatarUrl(info) {
  if (!info || !info.avatar) return '';
  const av = String(info.avatar).trim();
  if (!av) return '';
  if (/^https?:\/\//i.test(av)) return av;
  if (!info.id) return '';
  const ext = av.startsWith('a_') ? 'gif' : 'png';
  return `https://cdn.discordapp.com/avatars/${info.id}/${av}.${ext}?size=128`;
}

export const botAvatarUrl = discordAvatarUrl;

export async function verifyBotToken(token) {
  const clean = (token || '').trim();
  if (!clean) throw new Error('Enter a bot token first.');
  return discord(clean, '/users/@me');
}

export async function fetchGuildsList(token) {
  const clean = (token || '').trim();
  if (!clean) throw new Error('Enter a bot token first.');
  const all = [];
  let after = '';
  for (let page = 0; page < 10; page += 1) {
    const q = after
      ? `/users/@me/guilds?limit=200&after=${encodeURIComponent(after)}`
      : '/users/@me/guilds?limit=200';
    const batch = await discord(clean, q);
    if (!Array.isArray(batch) || !batch.length) break;
    all.push(...batch);
    if (batch.length < 200) break;
    after = batch[batch.length - 1]?.id || '';
    if (!after) break;
  }
  return all.map((g) => ({
    id: g.id,
    name: g.name || `Server (${g.id})`,
    icon: g.icon
      ? `https://cdn.discordapp.com/icons/${g.id}/${g.icon}.${
          String(g.icon).startsWith('a_') ? 'gif' : 'png'
        }?size=128`
      : '',
  }));
}

export async function fetchSingleGuildData(token, guild) {
  const clean = (token || '').trim();
  if (!clean) throw new Error('Enter a bot token first.');
  const guildId = typeof guild === 'string' ? guild : guild?.id;
  if (!guildId) throw new Error('Select a server first.');
  const guildName =
    typeof guild === 'object' && guild?.name ? guild.name : `Server (${guildId})`;

  const [chs, active, gRoles, gMembers, gEmojis, info] = await Promise.all([
    // Any failure throws, so the caller keeps its previous cache
    discord(clean, `/guilds/${guildId}/channels`),
    discord(clean, `/guilds/${guildId}/threads/active`),
    discord(clean, `/guilds/${guildId}/roles`),
    // Except a refused member list, which is expected without the Server Members Intent
    discord(clean, `/guilds/${guildId}/members?limit=200`).catch((e) => {
      if (/^403\b|\(403\)/.test(e.message)) return [];
      throw e;
    }),
    discord(clean, `/guilds/${guildId}/emojis`),
    // Only used for upload limits, so a failure here shouldn't fail the sync
    discord(clean, `/guilds/${guildId}`).catch(() => null),
  ]);

  const list = [];
  (Array.isArray(chs) ? chs : [])
    .filter((x) => x.type === 0 || x.type === 5 || x.type === 15)
    .sort((a, b) => (a.position ?? 0) - (b.position ?? 0))
    .forEach((x) => {
      const label = `${x.type === 15 ? '[Forum] ' : ''}#${x.name}`;
      list.push({
        id: x.id,
        type: x.type,
        guild: guildName,
        guildId,
        label,
        name: `${label} in ${guildName}`,
      });
    });

  (active?.threads || []).forEach((t) => {
    const label = `↳ ${t.name}`;
    list.push({
      id: t.id,
      type: t.type,
      isThread: true,
      parentId: t.parent_id || '',
      guild: guildName,
      guildId,
      label,
      name: `${label} in ${guildName}`,
    });
  });

  const roles = (Array.isArray(gRoles) ? gRoles : [])
    .filter((r) => r.id !== guildId)
    .sort((a, b) => (b.position ?? 0) - (a.position ?? 0))
    .map((r) => ({ id: r.id, name: r.name, guild: guildName, guildId }));

  const members = (Array.isArray(gMembers) ? gMembers : [])
    .filter((m) => m?.user?.id)
    .map((m) => ({
      id: m.user.id,
      username: m.user.username || '',
      name: m.nick || m.user.global_name || m.user.username || m.user.id,
      guild: guildName,
      guildId,
    }));

  const emojis = (Array.isArray(gEmojis) ? gEmojis : [])
    .filter((e) => e?.id && e?.name)
    .map((e) => ({
      id: e.id,
      name: e.name,
      animated: !!e.animated,
      guild: guildName,
      guildId,
    }));

  return {
    guildId,
    guildName,
    list,
    roles,
    members,
    emojis,
    premiumTier: info?.premium_tier,
    time: Date.now(),
  };
}

export const isWebhook = (u) =>
  /^https:\/\/(\w+\.)?discord(app)?\.com\/api\/(v\d+\/)?webhooks\/\d+\/[\w-]+$/.test(
    u || ''
  );

export const webhookAvatarUrl = discordAvatarUrl;

export async function verifyWebhookUrl(url) {
  const clean = (url || '').trim();
  if (!isWebhook(clean)) throw new Error('Enter a valid Discord webhook URL.');
  const text = await call(clean, { method: 'GET' });
  return text ? JSON.parse(text) : {};
}

export async function webhook(
  url,
  { id, body, method, threadId, files, onProgress, onRetry, signal }
) {
  const m = (method || 'POST').toUpperCase();
  const path = id ? `${url}/messages/${id}` : url;
  const params = [];
  if (m === 'POST' || m === 'PATCH') {
    params.push('wait=true', 'with_components=true');
  }
  if (threadId) {
    params.push(`thread_id=${encodeURIComponent(threadId)}`);
  }
  const fullUrl = params.length ? `${path}?${params.join('&')}` : path;
  const req = makeRequest(body, files);
  const text = await call(
    fullUrl,
    {
      method: m,
      headers: req.headers,
      body: req.body,
    },
    { onProgress, onRetry, signal }
  );
  return text ? JSON.parse(text) : {};
}

// Active and recently archived public threads of one channel
export async function fetchChannelThreads(token, guildId, channelId) {
  const [active, archived] = await Promise.allSettled([
    discord(token, `/guilds/${guildId}/threads/active`),
    discord(token, `/channels/${channelId}/threads/archived/public?limit=100`),
  ]);
  const seen = new Set();
  const threads = [];
  const add = (res, isArchived) =>
    (res.value?.threads || []).forEach((t) => {
      if (t.parent_id !== channelId || seen.has(t.id)) return;
      seen.add(t.id);
      threads.push({
        id: t.id,
        type: t.type,
        isThread: true,
        parentId: channelId,
        guildId,
        label: `↳ ${t.name}${isArchived ? ' (archived)' : ''}`,
      });
    });
  add(active, false);
  add(archived, true);
  return { threads, failed: active.status === 'rejected' || archived.status === 'rejected' };
}
