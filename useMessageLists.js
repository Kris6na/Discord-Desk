import { useEffect, useState, useCallback, useRef } from 'react';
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

export function useMessageLists(cfgRef) {
  const [savedItems, setSavedItems] = useState([]);
  const savedItemsRef = useRef(savedItems);
  savedItemsRef.current = savedItems;

  const [sentHistory, setSentHistory] = useState([]);
  const sentHistoryRef = useRef(sentHistory);
  sentHistoryRef.current = sentHistory;

  const [loadingHistoryId, setLoadingHistoryId] = useState('');
  const [loadingSavedLink, setLoadingSavedLink] = useState(false);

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
    savedItemsRef.current = next;
    setSavedItems(next);
    await Cache.setItem(SAVED_MESSAGES_KEY, JSON.stringify(next)).catch(() => {});
    showToast('Saved message deleted', '', 'success');
  };

  const handleRenameSaved = async (id, nextTitle) => {
    const clean = String(nextTitle || '').trim();
    if (!clean) return;
    const next = savedItemsRef.current.map((x) =>
      x.id === id ? { ...x, title: clean, updatedAt: Date.now() } : x
    );
    savedItemsRef.current = next;
    setSavedItems(next);
    await Cache.setItem(SAVED_MESSAGES_KEY, JSON.stringify(next)).catch(() => {});
    showToast('Renamed', `Renamed to "${clean}".`, 'success');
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
    const next = [dup, ...savedItemsRef.current].slice(0, 50);
    savedItemsRef.current = next;
    setSavedItems(next);
    await Cache.setItem(SAVED_MESSAGES_KEY, JSON.stringify(next)).catch(() => {});
    showToast('Duplicated', `Created "${copyTitle}".`, 'success');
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
    const next = [...normalized, ...existing].slice(0, 50);
    savedItemsRef.current = next;
    setSavedItems(next);
    await Cache.setItem(SAVED_MESSAGES_KEY, JSON.stringify(next)).catch(() => {});
    showToast(
      'Backup imported',
      `Imported ${normalized.length} saved ${normalized.length === 1 ? 'message' : 'messages'}.`,
      'success'
    );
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
      const msg = item.hook
        ? await webhook(hookUrl, {
            id: item.id,
            method: 'GET',
            threadId: item.threadId || undefined,
          })
        : await discord(botToken, `/channels/${item.channel}/messages/${item.id}`);
      const parsed = fromMessage(msg);
      navigation.replace('Compose', {
        loadKey: Date.now(),
        initialLoad: {
          kind: reuse ? 'reuseSent' : 'editSent',
          parsed,
          meta: {
            id: item.id,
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
      const msg = item.hook
        ? await webhook(hookUrl, {
            id: item.id,
            method: 'GET',
            threadId: item.threadId || undefined,
          })
        : await discord(botToken, `/channels/${item.channel}/messages/${item.id}`);
      const parsed = fromMessage(msg);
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
      const next = [savedEntry, ...savedItemsRef.current].slice(0, 50);
      savedItemsRef.current = next;
      setSavedItems(next);
      await Cache.setItem(SAVED_MESSAGES_KEY, JSON.stringify(next)).catch(() => {});
      showToast('Message saved', `"${defaultTitle}" added to Saved Messages.`, 'success');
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
      showToast('Bot token required', 'Add a bot token in Credentials first.', 'error');
      return;
    }
    setLoadingHistoryId(`add:${messageId}`);
    try {
      const [msg, me] = await Promise.all([
        discord(botToken, `/channels/${channelId}/messages/${messageId}`),
        matchedBot?.discordId
          ? Promise.resolve({ id: matchedBot.discordId })
          : discord(botToken, '/users/@me').catch(() => null),
      ]);
      if (me?.id && msg?.author?.id && msg.author.id !== me.id) {
        showToast(
          'Not allowed',
          'Only messages sent by your bot can be added to Sent Messages.',
          'error'
        );
        return;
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
      sentHistoryRef.current = next;
      setSentHistory(next);
      await Cache.setItem(SENT_HISTORY_KEY, JSON.stringify(next)).catch(() => {});
      showToast('Message added', 'Added to Sent Messages.', 'success');
    } catch (e) {
      showToast('Could not add message', e.message, 'error');
    } finally {
      setLoadingHistoryId('');
    }
  };

  const handleSaveByLink = async ({ guildId, channelId, messageId, title }) => {
    const { matchedBot, botToken, resolvedGuildId, resolvedChannelName } =
      await resolveBotForLink({ guildId, channelId });
    if (!botToken) {
      showToast('Bot token required', 'Add a bot token in Credentials first.', 'error');
      return;
    }
    setLoadingSavedLink(true);
    try {
      const msg = await discord(botToken, `/channels/${channelId}/messages/${messageId}`);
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
      const next = [savedEntry, ...savedItemsRef.current].slice(0, 50);
      savedItemsRef.current = next;
      setSavedItems(next);
      await Cache.setItem(SAVED_MESSAGES_KEY, JSON.stringify(next)).catch(() => {});
      showToast('Saved', `"${resolvedTitle}" added to Saved Messages.`, 'success');
    } catch (e) {
      showToast('Could not save message', e.message, 'error');
    } finally {
      setLoadingSavedLink(false);
    }
  };

  const deleteSent = async (item) => {
    const activeCfg = cfgRef.current;
    setLoadingHistoryId(item.id);
    const forget = async () => {
      const next = sentHistoryRef.current.filter((x) => x.id !== item.id);
      sentHistoryRef.current = next;
      setSentHistory(next);
      await Cache.setItem(SENT_HISTORY_KEY, JSON.stringify(next)).catch(() => {});
    };
    try {
      if (item.hook) {
        const hookUrl = resolveWebhookUrlForItem(activeCfg, item);
        await webhook(hookUrl, {
          id: item.id,
          method: 'DELETE',
          threadId: item.threadId || undefined,
        });
      } else {
        const botToken = resolveTokenForItem(activeCfg, item);
        await discord(
          botToken,
          `/channels/${item.channel}/messages/${item.id}`,
          undefined,
          'DELETE'
        );
      }
      await forget();
      showToast('Message deleted', 'Removed from Discord.', 'success');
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
    savedItemsRef.current = [];
    setSavedItems([]);
    await Cache.setItem(SAVED_MESSAGES_KEY, JSON.stringify([])).catch(() => {});
    showToast('Cleared', 'All saved messages removed.', 'info');
  };

  const handleClearHistoryItem = async (item) => {
    const store = async (list) => {
      sentHistoryRef.current = list;
      setSentHistory(list);
      await Cache.setItem(SENT_HISTORY_KEY, JSON.stringify(list)).catch(() => {});
    };
    const index = sentHistoryRef.current.findIndex((x) => x.id === item.id);
    await store(sentHistoryRef.current.filter((x) => x.id !== item.id));
    showToast('Removed from history', '', 'info', {
      label: 'Undo',
      onPress: () => {
        const list = sentHistoryRef.current.filter((x) => x.id !== item.id);
        list.splice(Math.max(index, 0), 0, item);
        store(list);
      },
    });
  };

  const handleClearAllHistory = async () => {
    sentHistoryRef.current = [];
    setSentHistory([]);
    await Cache.setItem(SENT_HISTORY_KEY, JSON.stringify([])).catch(() => {});
    showToast('Cleared', 'Sent history cleared.', 'info');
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
