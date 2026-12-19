import { useEffect, useState, useCallback, useRef } from 'react';
import { linkError, NO_TOKEN } from './errors';
import { readDiscord } from './linkCheck';
import Cache from '@react-native-async-storage/async-storage';
import {
  SAVED_MESSAGES_KEY,
  SENT_HISTORY_KEY,
  botGuildCacheKey,
  getBots,
} from './windows';
import { fromMessage } from './load';
import { discord, webhook } from './api';
import { showAlert, showToast } from './ui';
import { resolveTokenForItem, resolveWebhookUrlForItem } from './useConfigStorage';

function buildSavedSnippet(parsed, rawMsg) {
  const fObj = parsed?.f || {};
  const text =
    parsed?.type === 'Embed'
      ? fObj.above || fObj.embeds?.[0]?.title || fObj.embeds?.[0]?.body || ''
      : parsed?.type === 'Components'
      ? fObj.blocks?.[0]?.text || 'Components V2 layout'
      : fObj.body || rawMsg?.content || '';
  return String(text || '').trim().slice(0, 90);
}

function stitchParsedMessages(parsedList) {
  if (!parsedList.length) return { type: 'Plain', f: {} };
  if (parsedList.length === 1) return parsedList[0];
  const hasComponents = parsedList.some((p) => p.type === 'Components');
  if (hasComponents) {
    return {
      type: 'Components',
      f: {
        ...(parsedList[0].f || {}),
        blocks: parsedList.flatMap((p) => p.f?.blocks || []),
      },
    };
  }
  const hasEmbed = parsedList.some((p) => p.type === 'Embed');
  const combinedText = parsedList
    .map((p) => (p.type === 'Embed' ? p.f?.above || '' : p.f?.body || ''))
    .filter(Boolean)
    .join('\n\n');
  if (hasEmbed) {
    return {
      type: 'Embed',
      f: {
        ...(parsedList[0].f || {}),
        above: combinedText,
        embeds: parsedList.flatMap((p) => p.f?.embeds || []),
      },
    };
  }
  return {
    type: 'Plain',
    f: {
      ...(parsedList[0].f || {}),
      body: combinedText,
    },
  };
}

async function fetchItemMessages(item, { hookUrl, botToken }) {
  const ids =
    Array.isArray(item.partIds) && item.partIds.length > 0 ? item.partIds : [item.id];
  const survivingMsgs = [];
  const survivingIds = [];
  const missingNums = [];

  for (let i = 0; i < ids.length; i += 1) {
    const id = ids[i];
    try {
      const msg = item.hook
        ? await webhook(hookUrl, {
            id,
            method: 'GET',
            threadId: item.threadId || undefined,
          })
        : await discord(botToken, `/channels/${item.channel}/messages/${id}`);
      survivingMsgs.push(msg);
      survivingIds.push(id);
    } catch (e) {
      if (ids.length > 1 && (/^404\b|\(404\)/.test(e.message) || /unknown message/i.test(e.message))) {
        missingNums.push(i + 1);
      } else {
        throw e;
      }
    }
  }

  return { survivingMsgs, survivingIds, missingNums, totalCount: ids.length };
}

export function useMessageLists(cfgRef) {
  const [savedItems, setSavedItems] = useState([]);
  const savedItemsRef = useRef(savedItems);
  savedItemsRef.current = savedItems;

  const [sentHistory, setSentHistory] = useState([]);
  const sentHistoryRef = useRef(sentHistory);
  sentHistoryRef.current = sentHistory;

  const [loadingHistoryId, setLoadingHistoryId] = useState('');
  const [loadingSavedLink, setLoadingSavedLink] = useState(false);

  const persistSavedList = useCallback(async (next) => {
    const prev = savedItemsRef.current;
    savedItemsRef.current = next;
    setSavedItems(next);
    try {
      await Cache.setItem(SAVED_MESSAGES_KEY, JSON.stringify(next));
      return true;
    } catch {
      savedItemsRef.current = prev;
      setSavedItems(prev);
      showToast('Storage error', 'Could not save changes on this device.', 'error');
      return false;
    }
  }, []);

  const persistSentList = useCallback(async (next) => {
    const prev = sentHistoryRef.current;
    sentHistoryRef.current = next;
    setSentHistory(next);
    try {
      await Cache.setItem(SENT_HISTORY_KEY, JSON.stringify(next));
      return true;
    } catch {
      sentHistoryRef.current = prev;
      setSentHistory(prev);
      showToast('Storage error', 'Could not update sent history on this device.', 'error');
      return false;
    }
  }, []);

  const refreshLists = useCallback(async ({ showError = false } = {}) => {
    let hadCacheError = false;
    try {
      const [sRaw, hRaw] = await Promise.all([
        Cache.getItem(SAVED_MESSAGES_KEY).catch(() => {
          hadCacheError = true;
          return null;
        }),
        Cache.getItem(SENT_HISTORY_KEY).catch(() => {
          hadCacheError = true;
          return null;
        }),
      ]);
      setSavedItems(sRaw ? JSON.parse(sRaw) : []);
      const parsedHistory = hRaw ? JSON.parse(hRaw) : [];
      if (Array.isArray(parsedHistory) && parsedHistory.some((x) => x && 'hookUrl' in x)) {
        const scrubbed = parsedHistory.map(({ hookUrl: _u, ...rest }) => rest);
        setSentHistory(scrubbed);
        await Cache.setItem(SENT_HISTORY_KEY, JSON.stringify(scrubbed)).catch(() => {});
      } else {
        setSentHistory(Array.isArray(parsedHistory) ? parsedHistory : []);
      }
    } catch {
      hadCacheError = true;
    }
    if (hadCacheError && showError) {
      setTimeout(() => {
        showToast(
          'Could not load history',
          'Could not load saved messages or sent history.',
          'error'
        );
      }, 650);
    }
  }, []);

  useEffect(() => {
    refreshLists({ showError: true });
  }, [refreshLists]);

  const handleLoadSaved = (item, navigation) => {
    navigation.replace('Compose', {
      loadKey: Date.now(),
      initialLoad: { kind: 'saved', item },
    });
  };

  const handleDeleteSaved = async (id) => {
    const next = savedItemsRef.current.filter((x) => x.id !== id);
    if (await persistSavedList(next)) {
      showToast('Saved message deleted', '', 'success');
    }
  };

  const handleRenameSaved = async (id, nextTitle) => {
    const clean = String(nextTitle || '').trim();
    if (!clean) return;
    const next = savedItemsRef.current.map((x) =>
      x.id === id ? { ...x, title: clean, updatedAt: Date.now() } : x
    );
    if (await persistSavedList(next)) {
      showToast('Renamed', `Renamed to "${clean}".`, 'success');
    }
  };

  const handleDuplicateSaved = async (item) => {
    if (!item) return;
    const copyTitle = `${item.title || 'Untitled Message'} (Copy)`;
    const dup = {
      ...item,
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      title: copyTitle,
      updatedAt: Date.now(),
    };
    const combined = [dup, ...savedItemsRef.current];
    const trimmed = Math.max(0, combined.length - 50);
    const next = combined.slice(0, 50);
    if (await persistSavedList(next)) {
      const capNote = trimmed > 0 ? ' (oldest saved message removed at 50-item limit)' : '';
      showToast('Duplicated', `Created "${copyTitle}"${capNote}.`, 'success');
    }
  };

  const handleImportSaved = async (imported) => {
    const existing = savedItemsRef.current || [];
    const existingIds = new Set(existing.map((x) => x.id));
    const normalized = imported.map((item, idx) => {
      const baseId = item.id ? String(item.id) : `${Date.now()}-${idx}`;
      const id = existingIds.has(baseId)
        ? `${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 5)}`
        : baseId;
      existingIds.add(id);
      return {
        ...item,
        id,
        title: String(item.title || 'Imported Message').trim() || 'Imported Message',
        type: item.type || 'Plain',
        f: item.f && typeof item.f === 'object' ? item.f : {},
        updatedAt: item.updatedAt || Date.now(),
      };
    });
    const combined = [...normalized, ...existing];
    const trimmed = Math.max(0, combined.length - 50);
    const next = combined.slice(0, 50);
    if (await persistSavedList(next)) {
      const baseMsg = `Imported ${normalized.length} saved ${normalized.length === 1 ? 'message' : 'messages'}.`;
      const capNote =
        trimmed > 0
          ? ` Kept 50 newest (${trimmed} oldest dropped).`
          : '';
      showToast('Backup imported', `${baseMsg}${capNote}`, 'success');
    }
  };

  const loadSentItem = async (item, navigation, { reuse = false } = {}) => {
    const activeCfg = cfgRef.current;
    const hookUrl = item.hook ? resolveWebhookUrlForItem(activeCfg, item) : '';
    if (item.hook && !hookUrl) {
      showToast(
        'Webhook missing',
        'This webhook is no longer saved in Credentials, so this message cannot be loaded.',
        'error'
      );
      return;
    }
    const botToken = resolveTokenForItem(activeCfg, item);
    if (!item.hook && !botToken) {
      showToast(
        item.botId ? 'Bot missing' : 'Bot token required',
        item.botId
          ? 'The bot that sent this message is no longer saved in Credentials, so this message cannot be loaded.'
          : 'Add a bot token in Credentials first.',
        'error'
      );
      return;
    }
    setLoadingHistoryId(reuse ? `reuse:${item.id}` : item.id);
    try {
      const { survivingMsgs, survivingIds, missingNums } = await fetchItemMessages(item, {
        hookUrl,
        botToken,
      });
      if (!survivingMsgs.length) {
        showToast('Message deleted', 'This message no longer exists on Discord.', 'error');
        return;
      }
      if (missingNums.length > 0) {
        const partLabel =
          missingNums.length === 1
            ? `Part ${missingNums[0]} was`
            : `Parts ${missingNums.join(', ')} were`;
        const remLabel =
          survivingIds.length === 1 ? '1 remaining part' : `remaining ${survivingIds.length} parts`;
        showToast(
          'Missing part detected',
          `${partLabel} deleted on Discord — editing the ${remLabel}.`,
          'info'
        );
      }
      const msg = survivingMsgs[0];
      const parsed = stitchParsedMessages(survivingMsgs.map((m) => fromMessage(m)));
      navigation.replace('Compose', {
        loadKey: Date.now(),
        initialLoad: {
          kind: reuse ? 'reuseSent' : 'editSent',
          parsed,
          meta: {
            id: survivingIds[0],
            partIds: survivingIds.length > 1 ? survivingIds : undefined,
            channel: item.channel,
            attachments: (msg?.attachments || []).map((a) => ({
              id: a.id,
              filename: a.filename,
            })),
            channelName: item.channelName || '',
            guildId: item.guildId || '',
            senderKind: item.hook ? 'webhook' : 'bot',
            botId: item.botId || '',
            senderName: item.senderName || '',
            hook: !!item.hook,
            hookId: item.hookId || '',
            hookUrl,
            threadId: item.threadId || '',
            username: item.username || msg?.author?.username || '',
            avatar: item.avatar || '',
            mentions: typeof item.mentions === 'boolean' ? item.mentions : false,
            silent: !!(msg?.flags & 4096),
            noPreview: !!(msg?.flags & 4),
          },
        },
      });
    } catch (e) {
      showToast('Could not load message', e.message, 'error');
    } finally {
      setLoadingHistoryId('');
    }
  };

  const handlePickSentHistory = (item, navigation) =>
    loadSentItem(item, navigation, { reuse: false });

  const resolveBotForLink = async ({ guildId = '', channelId = '', botId = '' }) => {
    const activeCfg = cfgRef.current;
    const bots = getBots(activeCfg);
    let matchedBot =
      (botId && bots.find((b) => b.id === botId)) ||
      (guildId &&
        bots.find((b) => Array.isArray(b.servers) && b.servers.some((s) => s.id === guildId))) ||
      null;
    let resolvedGuildId = guildId || '';
    let resolvedChannelName = '';

    const searchBots = matchedBot
      ? [matchedBot, ...bots.filter((b) => b.id !== matchedBot.id)]
      : bots;
    if (channelId) {
      for (const b of searchBots) {
        for (const srv of b.servers || []) {
          try {
            const raw = await Cache.getItem(botGuildCacheKey(b.id, srv.id));
            const parsed = raw ? JSON.parse(raw) : null;
            const hit = Array.isArray(parsed?.list)
              ? parsed.list.find((c) => c.id === channelId)
              : null;
            if (hit) {
              if (!matchedBot) matchedBot = b;
              if (!resolvedGuildId) resolvedGuildId = srv.id;
              resolvedChannelName = hit.label || hit.name || '';
              break;
            }
          } catch {}
        }
        if (resolvedChannelName) break;
      }
    }

    if (!matchedBot) {
      matchedBot =
        (activeCfg?.defaultSender?.kind === 'bot' &&
          bots.find((b) => b.id === activeCfg.defaultSender.id)) ||
        bots[0] ||
        null;
    }

    const botToken = matchedBot?.token || (activeCfg?.token || '').trim();
    return { matchedBot, botToken, resolvedGuildId, resolvedChannelName };
  };

  const handleSaveSentAsDraft = async (item) => {
    if (!item) return;
    const activeCfg = cfgRef.current;
    const hookUrl = item.hook ? resolveWebhookUrlForItem(activeCfg, item) : '';
    if (item.hook && !hookUrl) {
      showToast(
        'Webhook missing',
        'This webhook is no longer saved in Credentials, so this message cannot be fetched.',
        'error'
      );
      return;
    }
    const botToken = resolveTokenForItem(activeCfg, item);
    if (!item.hook && !botToken) {
      showToast(
        item.botId ? 'Bot missing' : 'Bot token required',
        item.botId
          ? 'The bot that sent this message is no longer saved in Credentials.'
          : 'Add a bot token in Credentials first.',
        'error'
      );
      return;
    }
    setLoadingHistoryId(`save:${item.id}`);
    try {
      const { survivingMsgs, missingNums } = await fetchItemMessages(item, {
        hookUrl,
        botToken,
      });
      if (!survivingMsgs.length) {
        showToast('Message deleted', 'This message no longer exists on Discord.', 'error');
        return;
      }
      if (missingNums.length > 0) {
        const partLabel =
          missingNums.length === 1
            ? `Part ${missingNums[0]} was`
            : `Parts ${missingNums.join(', ')} were`;
        showToast('Missing part skipped', `${partLabel} deleted on Discord and skipped.`, 'info');
      }
      const msg = survivingMsgs[0];
      const parsed = stitchParsedMessages(survivingMsgs.map((m) => fromMessage(m)));
      const snippet = buildSavedSnippet(parsed, msg) || item.snippet || '';
      const defaultTitle =
        (snippet && snippet.slice(0, 40).trim()) ||
        (item.channelName ? `${item.channelName} Draft` : 'Saved Draft');
      const savedEntry = {
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        title: defaultTitle,
        type: parsed.type || 'Plain',
        snippet,
        senderKind: item.hook ? 'webhook' : 'bot',
        botId: item.botId || '',
        hookId: item.hookId || '',
        guildId: item.guildId || '',
        channel: item.channel || '',
        mentions: !!item.mentions,
        splitEnabled: true,
        f: {
          ...(parsed.f || {}),
          silent: !!(msg?.flags & 4096),
          noPreview: !!(msg?.flags & 4),
          username: item.username || parsed.f?.username || '',
          avatar: item.avatar || parsed.f?.avatar || '',
        },
        updatedAt: Date.now(),
      };
      const combined = [savedEntry, ...savedItemsRef.current];
      const trimmed = Math.max(0, combined.length - 50);
      const next = combined.slice(0, 50);
      if (await persistSavedList(next)) {
        const capNote = trimmed > 0 ? ' (oldest saved message removed at 50-item limit)' : '';
        showToast('Message saved', `"${defaultTitle}" added to Saved Messages${capNote}.`, 'success');
      }
    } catch (e) {
      showToast('Could not save draft', e.message, 'error');
    } finally {
      setLoadingHistoryId('');
    }
  };

  const handleAddSentByLink = async ({ guildId, channelId, messageId }) => {
    const { matchedBot, botToken, resolvedGuildId, resolvedChannelName } =
      await resolveBotForLink({ guildId, channelId });
    if (!botToken) {
      return NO_TOKEN;
    }
    setLoadingHistoryId(`add:${messageId}`);
    try {
      const [msg, me] = await Promise.all([
        readDiscord(botToken, `/channels/${channelId}/messages/${messageId}`),
        matchedBot?.discordId
          ? Promise.resolve({ id: matchedBot.discordId })
          : discord(botToken, '/users/@me').catch(() => null),
      ]);
      if (me?.id && msg?.author?.id && msg.author.id !== me.id) {
        return 'Only messages sent by your bot can be added to Sent Messages.';
      }
      const snippet = (
        msg?.content ||
        msg?.embeds?.[0]?.title ||
        msg?.embeds?.[0]?.description ||
        ''
      )
        .trim()
        .slice(0, 90);
      const entry = {
        id: msg?.id || messageId,
        channel: msg?.channel_id || channelId,
        guildId: resolvedGuildId || '',
        channelName: resolvedChannelName || `Channel (${channelId})`,
        senderKind: 'bot',
        senderName: matchedBot?.name || msg?.author?.username || 'Bot',
        botId: matchedBot?.id || '',
        hook: false,
        hookId: '',
        threadId: '',
        username: '',
        avatar: '',
        mentions: false,
        snippet,
        time: Date.now(),
      };
      const others = sentHistoryRef.current.filter((x) => x.id !== entry.id);
      const next = [entry, ...others].slice(0, 25);
      if (await persistSentList(next)) {
        showToast('Message added', 'Added to Sent Messages.', 'success');
      }
      return '';
    } catch (e) {
      return linkError(e, { guildId, bots: getBots(cfgRef.current), botId: matchedBot?.id });
    } finally {
      setLoadingHistoryId('');
    }
  };

  const handleSaveByLink = async ({ guildId, channelId, messageId, title }) => {
    const { matchedBot, botToken, resolvedGuildId, resolvedChannelName } =
      await resolveBotForLink({ guildId, channelId });
    if (!botToken) {
      return NO_TOKEN;
    }
    setLoadingSavedLink(true);
    try {
      const msg = await readDiscord(botToken, `/channels/${channelId}/messages/${messageId}`);
      const parsed = fromMessage(msg);
      const snippet = buildSavedSnippet(parsed, msg);
      const resolvedTitle =
        String(title || '').trim() ||
        (snippet && snippet.slice(0, 40).trim()) ||
        (resolvedChannelName ? `${resolvedChannelName} Template` : 'Saved Message');
      const savedEntry = {
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        title: resolvedTitle,
        type: parsed.type || 'Plain',
        snippet,
        senderKind: 'bot',
        botId: matchedBot?.id || '',
        hookId: '',
        guildId: resolvedGuildId || '',
        channel: channelId || '',
        mentions: false,
        splitEnabled: true,
        f: {
          ...(parsed.f || {}),
          silent: !!(msg?.flags & 4096),
          noPreview: !!(msg?.flags & 4),
        },
        updatedAt: Date.now(),
      };
      const combined = [savedEntry, ...savedItemsRef.current];
      const trimmed = Math.max(0, combined.length - 50);
      const next = combined.slice(0, 50);
      if (await persistSavedList(next)) {
        const capNote = trimmed > 0 ? ' (oldest saved message removed at 50-item limit)' : '';
        showToast('Saved', `"${resolvedTitle}" added to Saved Messages${capNote}.`, 'success');
      }
      return '';
    } catch (e) {
      return linkError(e, { guildId, bots: getBots(cfgRef.current), botId: matchedBot?.id });
    } finally {
      setLoadingSavedLink(false);
    }
  };

  const deleteSent = async (item) => {
    const activeCfg = cfgRef.current;
    setLoadingHistoryId(item.id);
    const forget = async () => {
      const next = sentHistoryRef.current.filter((x) => x.id !== item.id);
      await persistSentList(next);
    };
    try {
      const idsToDelete =
        Array.isArray(item.partIds) && item.partIds.length > 0 ? item.partIds : [item.id];
      const hookUrl = item.hook ? resolveWebhookUrlForItem(activeCfg, item) : '';
      const botToken = item.hook ? '' : resolveTokenForItem(activeCfg, item);
      let deletedCount = 0;
      for (const msgId of idsToDelete) {
        try {
          if (item.hook) {
            await webhook(hookUrl, {
              id: msgId,
              method: 'DELETE',
              threadId: item.threadId || undefined,
            });
          } else {
            await discord(
              botToken,
              `/channels/${item.channel}/messages/${msgId}`,
              undefined,
              'DELETE'
            );
          }
          deletedCount += 1;
        } catch (err) {
          if (!/unknown message/i.test(err.message) && idsToDelete.length === 1) {
            throw err;
          }
        }
      }
      await forget();
      showToast(
        deletedCount > 0 ? 'Message deleted' : 'Already deleted',
        deletedCount > 0
          ? idsToDelete.length > 1
            ? `Removed ${deletedCount} parts from Discord.`
            : 'Removed from Discord.'
          : 'This message is no longer on Discord.',
        deletedCount > 0 ? 'success' : 'info'
      );
    } catch (e) {
      if (/unknown message/i.test(e.message)) {
        await forget();
        showToast('Already deleted', 'This message is no longer on Discord.', 'info');
      } else {
        showToast('Could not delete message', e.message, 'error');
      }
    } finally {
      setLoadingHistoryId('');
    }
  };

  const handleDeleteSent = (item) => {
    const activeCfg = cfgRef.current;
    const hookUrl = item.hook ? resolveWebhookUrlForItem(activeCfg, item) : '';
    if (item.hook && !hookUrl) {
      showToast(
        'Webhook missing',
        'This webhook is no longer saved in Credentials, so this message cannot be deleted on Discord.',
        'error'
      );
      return;
    }
    const botToken = resolveTokenForItem(activeCfg, item);
    if (!item.hook && !botToken) {
      showToast(
        item.botId ? 'Bot missing' : 'Bot token required',
        item.botId
          ? 'The bot that sent this message is no longer saved in Credentials, so this message cannot be deleted on Discord.'
          : 'Add a bot token in Credentials first.',
        'error'
      );
      return;
    }
    showAlert(
      'Delete message?',
      `This permanently deletes it from ${item.channelName || 'Discord'}.

${item.snippet || ''}`,
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Delete', style: 'destructive', onPress: () => deleteSent(item) },
      ]
    );
  };

  const handleClearAllSaved = async () => {
    if (await persistSavedList([])) {
      showToast('Cleared', 'All saved messages removed.', 'info');
    }
  };

  const handleClearHistoryItem = async (item) => {
    const index = sentHistoryRef.current.findIndex((x) => x.id === item.id);
    if (!(await persistSentList(sentHistoryRef.current.filter((x) => x.id !== item.id)))) return;
    showToast('Removed from history', '', 'info', {
      label: 'Undo',
      onPress: () => {
        const list = sentHistoryRef.current.filter((x) => x.id !== item.id);
        list.splice(Math.max(index, 0), 0, item);
        persistSentList(list);
      },
    });
  };

  const handleClearAllHistory = async () => {
    if (await persistSentList([])) {
      showToast('Cleared', 'Sent history cleared.', 'info');
    }
  };

  return {
    savedItems,
    sentHistory,
    loadingHistoryId,
    loadingSavedLink,
    refreshLists,
    handleLoadSaved,
    handleDeleteSaved,
    handleRenameSaved,
    handleDuplicateSaved,
    handleImportSaved,
    handleSaveByLink,
    handleClearAllSaved,
    handlePickSentHistory,
    handleSaveSentAsDraft,
    handleAddSentByLink,
    handleDeleteSent,
    handleClearHistoryItem,
    handleClearAllHistory,
  };
}
