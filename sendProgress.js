import { useState, useRef, useCallback } from 'react';
import { View, Text, ScrollView, Dimensions } from 'react-native';
import Cache from '@react-native-async-storage/async-storage';
import * as Clipboard from 'expo-clipboard';
import {
  CenterModal,
  Button,
  Pill,
  useTheme,
  RADIUS,
  FONT,
  SIZE,
  showToast,
} from './ui';
import { discord, createThread, createMessageThread, webhook, editBody, sleep } from './api';
import { channelDisplay } from './windows';

const SENT_HISTORY_KEY = 'discord_desk_sent_history_v1';
const MAX_SENT_HISTORY = 25;
const botGuildCacheKey = (botId, guildId) => `guild_cache_${botId}_${guildId}`;

function shortLabel(text, max = 24) {
  const clean = String(text || '').trim();
  if (clean.length <= max) return clean;
  return `${clean.slice(0, max - 3)}...`;
}

function fileCountTag(files) {
  const n = Array.isArray(files) ? files.length : 0;
  if (!n) return '';
  return n === 1 ? ' (1 file)' : ` (${n} files)`;
}

function formatElapsed(ms) {
  const sec = Math.max(0, ms) / 1000;
  return sec < 10 ? `${sec.toFixed(1)}s` : `${Math.round(sec)}s`;
}

function stripStatusPrefix(msg) {
  return String(msg || '')
    .replace(/^\d{3}:\s*/, '')
    .trim();
}

function classifyFailure(err, { partIndex = 0, totalParts = 1, sentCount = 0 } = {}) {
  const msg = String(err?.message || '');
  const lower = msg.toLowerCase();
  const detail = stripStatusPrefix(msg);
  const shortDetail = detail.length > 90 ? `${detail.slice(0, 87)}...` : detail;

  const isOffline =
    lower.includes('could not reach discord') ||
    lower.includes('network') ||
    lower.includes('internet');
  const isRateLimit = /^429\b|\(429\)/.test(msg) || lower.includes('rate limit');
  const isAuth = /^401\b|\(401\)/.test(msg) || lower.includes('unauthorized');
  const isPerm =
    /^403\b|\(403\)/.test(msg) ||
    lower.includes('missing permission') ||
    lower.includes('missing access');
  const isNotFound =
    /^404\b|\(404\)/.test(msg) ||
    lower.includes('unknown channel') ||
    lower.includes('unknown webhook') ||
    lower.includes('unknown message');
  const isTooLarge =
    /^413\b|\(413\)/.test(msg) ||
    lower.includes('too large') ||
    lower.includes('request entity');
  const isBadRequest =
    /^400\b|\(400\)/.test(msg) || lower.includes('invalid form');

  const retryable = isOffline || isRateLimit || (!isAuth && !isPerm && !isNotFound && !isTooLarge && !isBadRequest);

  if (totalParts > 1 && sentCount > 0) {
    const reason = isOffline
      ? 'no internet'
      : isRateLimit
      ? 'rate limited'
      : isTooLarge
      ? 'file too large'
      : isPerm
      ? 'no permission'
      : isNotFound
      ? 'not found'
      : isAuth
      ? 'auth failed'
      : isBadRequest
      ? shortDetail || 'rejected'
      : shortDetail || 'Discord error';
    const nextStep = retryable ? 'Tap Retry to continue.' : 'Tap Close to edit.';
    const sentLabel =
      sentCount === 1
        ? `Part 1/${totalParts} sent.`
        : `Parts 1-${sentCount}/${totalParts} sent.`;
    return {
      message: `Failed on part ${partIndex + 1}/${totalParts} (${reason}). ${sentLabel} ${nextStep}`,
      retryable,
    };
  }

  if (isOffline) {
    return {
      message: 'Failed: No internet. Reconnect and tap Retry.',
      retryable: true,
    };
  }
  if (isRateLimit) {
    return {
      message: 'Failed: Rate limited by Discord. Wait a moment and tap Retry.',
      retryable: true,
    };
  }
  if (isTooLarge) {
    return {
      message: 'Failed: File too large for Discord. Tap Close to remove or shrink attachments.',
      retryable: false,
    };
  }
  if (isAuth) {
    return {
      message: 'Failed: Auth failed. Tap Close and check Credentials.',
      retryable: false,
    };
  }
  if (isPerm) {
    return {
      message: 'Failed: Missing permission. Check channel or webhook access, then tap Close.',
      retryable: false,
    };
  }
  if (isNotFound) {
    return {
      message: 'Failed: Channel, thread, or webhook not found. Tap Close and pick another.',
      retryable: false,
    };
  }
  if (isBadRequest) {
    return {
      message: shortDetail
        ? `Failed: Rejected by Discord (${shortDetail}). Tap Close to edit.`
        : 'Failed: Rejected by Discord. Tap Close to fix content or files.',
      retryable: false,
    };
  }
  return {
    message: shortDetail
      ? `Failed: ${shortDetail}. Tap Retry or Close.`
      : 'Failed: Discord error. Tap Retry or Close.',
    retryable: true,
  };
}

function classifyCleanupError(err) {
  const msg = String(err?.message || '');
  const lower = msg.toLowerCase();
  if (/^404\b|\(404\)/.test(msg) || lower.includes('unknown channel')) {
    return { alreadyDeleted: true, message: 'Thread already deleted on Discord.' };
  }
  if (
    lower.includes('could not reach discord') ||
    lower.includes('network') ||
    lower.includes('internet')
  ) {
    return { alreadyDeleted: false, message: 'Clean up failed (offline). Thread kept.' };
  }
  if (
    /^403\b|\(403\)/.test(msg) ||
    lower.includes('missing permission') ||
    lower.includes('missing access')
  ) {
    return { alreadyDeleted: false, message: 'Clean up failed (no permission). Thread kept.' };
  }
  return { alreadyDeleted: false, message: 'Clean up failed. Thread kept.' };
}

async function cancellableSleep(ms, cancelRef) {
  const step = 100;
  let elapsed = 0;
  while (elapsed < ms) {
    if (cancelRef.current) return false;
    const chunk = Math.min(step, ms - elapsed);
    await sleep(chunk);
    elapsed += chunk;
  }
  return !cancelRef.current;
}

async function appendSentHistory(entries) {
  if (!entries.length) return;
  try {
    const raw = await Cache.getItem(SENT_HISTORY_KEY);
    const prev = raw ? JSON.parse(raw) : [];
    const next = [...entries, ...prev].slice(0, MAX_SENT_HISTORY);
    await Cache.setItem(SENT_HISTORY_KEY, JSON.stringify(next));
  } catch {}
}

async function removeSentHistoryForThread(threadId) {
  if (!threadId) return;
  try {
    const raw = await Cache.getItem(SENT_HISTORY_KEY);
    const prev = raw ? JSON.parse(raw) : [];
    if (!Array.isArray(prev) || !prev.length) return;
    const next = prev.filter(
      (x) => x && x.threadId !== threadId && x.channel !== threadId
    );
    if (next.length !== prev.length) {
      await Cache.setItem(SENT_HISTORY_KEY, JSON.stringify(next));
    }
  } catch {}
}

async function cacheCreatedThread({ botId, guildId, parentId, threadId, threadName, threadType }) {
  if (!botId || !guildId || !threadId) return;
  try {
    const cKey = botGuildCacheKey(botId, guildId);
    const raw = await Cache.getItem(cKey);
    if (!raw) return;
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed?.list) && !parsed.list.some((x) => x.id === threadId)) {
      const gName = parsed.guildName || 'Server';
      const label = `↳ ${threadName}`;
      parsed.list.push({
        id: threadId,
        type: threadType || 11,
        isThread: true,
        parentId: parentId || '',
        guild: gName,
        guildId,
        label,
        name: `${label} in ${gName}`,
      });
      await Cache.setItem(cKey, JSON.stringify(parsed));
    }
  } catch {}
}

function snippetFromMessagePayload(message) {
  return (
    message?.content ||
    message?.embeds?.[0]?.title ||
    message?.embeds?.[0]?.description ||
    ''
  ).slice(0, 90);
}

export function useSendProgress({ onSuccess }) {
  const [visible, setVisible] = useState(false);
  const [status, setStatus] = useState('idle'); // idle | running | done | failed | cancelled
  const [cancelling, setCancelling] = useState(false);
  const [cleaning, setCleaning] = useState(false);
  const [logs, setLogs] = useState([]);
  const [canRetry, setCanRetry] = useState(false);
  const [canCleanup, setCanCleanup] = useState(false);
  const [title, setTitle] = useState('Sending Message');

  const cancelRef = useRef(false);
  const abortRef = useRef(null);
  const jobRef = useRef(null);
  const runStartRef = useRef(Date.now());
  const stateRef = useRef({
    nextIndex: 0,
    createdThreadId: '',
    createdThreadByBot: false,
    cleanupAttempted: false,
    parentMessageId: '',
    parentChannelId: '',
    attachedThreadId: '',
    attachedThreadByBot: false,
    attachNextIndex: 0,
  });

  const addLog = useCallback((text, tone = 'normal') => {
    const stamp = formatElapsed(Date.now() - runStartRef.current);
    setLogs((prev) => [
      ...prev,
      {
        id: `${Date.now()}-${prev.length}-${Math.random().toString(36).slice(2, 5)}`,
        stamp,
        text,
        tone,
      },
    ]);
  }, []);

  const updateLastLogSuffix = useCallback((suffix) => {
    setLogs((prev) => {
      if (!prev.length) return prev;
      const copy = [...prev];
      const last = copy[copy.length - 1];
      if (last.suffix === suffix) return prev;
      copy[copy.length - 1] = { ...last, suffix };
      return copy;
    });
  }, []);

  const markLastLogOk = useCallback(() => {
    setLogs((prev) => {
      if (!prev.length) return prev;
      const copy = [...prev];
      const last = copy[copy.length - 1];
      copy[copy.length - 1] = { ...last, suffix: ' OK', tone: 'ok' };
      return copy;
    });
  }, []);

  const clearLastLogProgress = useCallback(() => {
    setLogs((prev) => {
      if (!prev.length) return prev;
      const last = prev[prev.length - 1];
      if (!last.suffix || last.suffix === ' OK') return prev;
      const copy = [...prev];
      copy[copy.length - 1] = { ...last, suffix: '' };
      return copy;
    });
  }, []);

  const runJob = useCallback(
    async (job, { isRetry = false } = {}) => {
      jobRef.current = job;
      cancelRef.current = false;
      const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
      abortRef.current = controller;
      const signal = controller?.signal;
      setCancelling(false);
      setCleaning(false);
      setStatus('running');
      setCanRetry(false);
      setCanCleanup(false);
      setTitle(
        job.attachThreadOnly
          ? 'Attaching Thread'
          : job.editing
          ? 'Updating Message'
          : 'Sending Message'
      );

      if (!isRetry) {
        runStartRef.current = Date.now();
        setLogs([]);
        stateRef.current = {
          nextIndex: 0,
          createdThreadId: '',
          createdThreadByBot: false,
          cleanupAttempted: false,
          parentMessageId: '',
          parentChannelId: '',
          attachedThreadId: '',
          attachedThreadByBot: false,
          attachNextIndex: 0,
        };
      } else {
        addLog('Retrying...', 'muted');
      }

      setVisible(true);

      const {
        editing,
        attachThreadOnly,
        attachThread,
        parts = [],
        keptAttachments = [],
        activeToken,
        senderKind,
        activeBot,
        activeHook,
        channel,
        activeGuildId,
        list = [],
        f = {},
        mentions,
        splitOpts = {},
      } = job;

      const sentEntries = [];
      let {
        nextIndex,
        createdThreadId,
        createdThreadByBot,
        cleanupAttempted,
        parentMessageId,
        parentChannelId,
        attachedThreadId,
        attachedThreadByBot,
        attachNextIndex,
      } = stateRef.current;

      const syncCleanupFlag = () => {
        const hasBotThread =
          (createdThreadId && createdThreadByBot) ||
          (attachedThreadId && attachedThreadByBot);
        setCanCleanup(Boolean(hasBotThread && activeToken && !cleanupAttempted));
      };

      const makeRequestHooks = (hasFiles) => ({
        signal,
        onProgress: hasFiles
          ? ({ percent }) => updateLastLogSuffix(` (${percent}%)`)
          : undefined,
        onRetry: ({ waitMs }) => {
          clearLastLogProgress();
          addLog(`Rate limited — retrying in ${(waitMs / 1000).toFixed(1)}s...`, 'muted');
        },
      });

      // Helper: send saved-message parts inside an attached thread
      const sendThreadParts = async ({
        threadId,
        threadName,
        threadParts,
        threadMentions,
        resolvedGuildId,
        botObj,
        startIndex,
        onIndexChange,
      }) => {
        const totalThreadParts = threadParts.length;
        for (let j = startIndex; j < totalThreadParts; j += 1) {
          if (cancelRef.current) {
            addLog(
              j > 0
                ? `Cancelled after thread part ${j}/${totalThreadParts}.`
                : 'Cancelled. Thread first message not sent.',
              'muted'
            );
            setStatus('cancelled');
            setCanRetry(true);
            syncCleanupFlag();
            return false;
          }

          const tPart = threadParts[j];
          const tFiles = tPart.files || [];
          const tFileTag = fileCountTag(tFiles);
          addLog(
            totalThreadParts > 1
              ? `Sending thread message part ${j + 1}/${totalThreadParts}${tFileTag}...`
              : `Sending thread message${tFileTag}...`
          );

          const res = await discord(
            activeToken,
            `/channels/${threadId}/messages`,
            tPart.message,
            'POST',
            tFiles,
            makeRequestHooks(tFiles.length > 0)
          );
          markLastLogOk();
          onIndexChange(j + 1);

          if (res?.id) {
            sentEntries.push({
              id: res.id,
              channel: res.channel_id || threadId,
              guildId: resolvedGuildId || activeGuildId || '',
              channelName: `↳ ${threadName}`,
              senderKind: 'bot',
              senderName: botObj?.name || 'Bot',
              botId: botObj?.id || '',
              hook: false,
              hookId: '',
              threadId,
              username: '',
              avatar: '',
              mentions: !!threadMentions,
              snippet: snippetFromMessagePayload(tPart.message),
              time: Date.now(),
            });
          }

          if (j < totalThreadParts - 1) {
            const delayMs = splitOpts.delayMs || 1200;
            if (delayMs >= 500) {
              addLog(
                `Waiting ${(delayMs / 1000).toFixed(1)}s before thread part ${j + 2}/${totalThreadParts}...`,
                'muted'
              );
            }
            const keepGoing = await cancellableSleep(delayMs, cancelRef);
            if (!keepGoing) {
              addLog(`Cancelled after thread part ${j + 1}/${totalThreadParts}.`, 'muted');
              setStatus('cancelled');
              setCanRetry(true);
              syncCleanupFlag();
              return false;
            }
          }
        }
        return true;
      };

      // Mode 1: Attach Thread Only (from Sent Messages)
      if (attachThreadOnly) {
        const {
          messageId,
          channelId,
          guildId: targetGuildId,
          channelName: targetChName,
          threadName,
          firstParts = [],
          firstMentions = false,
          botId: targetBotId,
          senderName: targetSenderName,
        } = attachThreadOnly;

        const botLabel = activeBot?.name || targetSenderName || 'Bot';
        const parentLabel = targetChName || channelDisplay(list, channelId) || `Channel (${channelId})`;

        if (!isRetry) {
          addLog(`Target: ${parentLabel} via ${botLabel}`, 'muted');
          addLog(`Thread: "${shortLabel(threadName)}"`, 'muted');
          if (firstParts.length > 1) {
            addLog(`Queue: ${firstParts.length} parts for first message`, 'muted');
          }
        }

        try {
          if (!createdThreadId) {
            addLog(`Attaching thread "${shortLabel(threadName)}"...`);
            const created = await createMessageThread(activeToken, channelId, messageId, {
              name: threadName,
              onRetry: makeRequestHooks(false).onRetry,
              signal,
            });
            createdThreadId = created?.id || '';
            if (!createdThreadId) {
              throw new Error('Discord did not return a thread ID.');
            }
            createdThreadByBot = true;
            stateRef.current.createdThreadId = createdThreadId;
            stateRef.current.createdThreadByBot = true;
            markLastLogOk();

            const resolvedGuildId = created?.guild_id || targetGuildId || activeGuildId || '';
            await cacheCreatedThread({
              botId: activeBot?.id || targetBotId || '',
              guildId: resolvedGuildId,
              parentId: channelId,
              threadId: createdThreadId,
              threadName: created?.name || threadName,
              threadType: created?.type || 11,
            });

            if (cancelRef.current) {
              addLog('Cancelled after thread created.', 'muted');
              setStatus('cancelled');
              setCanRetry(firstParts.length > 0);
              syncCleanupFlag();
              return;
            }
          }

          if (firstParts.length > 0) {
            const ok = await sendThreadParts({
              threadId: createdThreadId,
              threadName,
              threadParts: firstParts,
              threadMentions: firstMentions,
              resolvedGuildId: targetGuildId || activeGuildId || '',
              botObj: activeBot || { id: targetBotId || '', name: botLabel },
              startIndex: nextIndex,
              onIndexChange: (val) => {
                nextIndex = val;
                stateRef.current.nextIndex = val;
              },
            });
            if (!ok) return;
          }

          const totalTime = formatElapsed(Date.now() - runStartRef.current);
          addLog(
            firstParts.length > 0
              ? `Done: Thread attached & ${firstParts.length > 1 ? `${firstParts.length} parts` : 'message'} posted (${totalTime}).`
              : `Done: Thread "${shortLabel(threadName)}" attached (${totalTime}).`,
            'ok'
          );
          setStatus('done');
          setCanRetry(false);
          setCanCleanup(false);
          onSuccess?.({
            editing: false,
            attachThreadOnly: true,
            totalParts: firstParts.length,
            createdThreadId,
          });
        } catch (e) {
          clearLastLogProgress();
          if (cancelRef.current || e?.name === 'AbortError') {
            addLog(
              createdThreadId
                ? 'Cancelled after thread created.'
                : 'Cancelled. Thread not created.',
              'muted'
            );
            setStatus('cancelled');
            setCanRetry(true);
            syncCleanupFlag();
            return;
          }
          const { message: failLine, retryable } = classifyFailure(e, {
            partIndex: nextIndex,
            totalParts: Math.max(1, firstParts.length),
            sentCount: nextIndex,
          });
          addLog(failLine, 'error');
          setStatus('failed');
          setCanRetry(retryable);
          syncCleanupFlag();
        } finally {
          abortRef.current = null;
          setCancelling(false);
          await appendSentHistory(sentEntries);
        }
        return;
      }

      const senderLabel =
        editing?.hook || (senderKind === 'webhook' && activeHook)
          ? (f.username || '').trim() ||
            activeHook?.discordName ||
            activeHook?.name ||
            editing?.senderName ||
            'Webhook'
          : activeBot?.name || editing?.senderName || 'Bot';

      const newThreadName = (f.threadName || '').trim();
      const targetChId = editing ? editing.channel : (f.threadId || '').trim() || channel;
      const targetLabel = newThreadName
        ? `↳ ${shortLabel(newThreadName)}`
        : editing?.channelName ||
          (targetChId ? channelDisplay(list, targetChId) : 'Webhook channel');

      if (!isRetry) {
        const totalFiles = parts.reduce((sum, p) => sum + (p.files?.length || 0), 0);
        const queueMeta = [
          parts.length > 1 ? `${parts.length} parts` : null,
          totalFiles > 0 ? `${totalFiles} ${totalFiles === 1 ? 'file' : 'files'}` : null,
          attachThread?.name ? `attach thread "${shortLabel(attachThread.name)}"` : null,
        ]
          .filter(Boolean)
          .join(', ');
        addLog(`Target: ${targetLabel} via ${senderLabel}`, 'muted');
        if (queueMeta) {
          addLog(`Queue: ${queueMeta}`, 'muted');
        }
      }

      try {
        if (editing) {
          const editFiles = parts[0]?.files || [];
          addLog(`Updating message${fileCountTag(editFiles)}...`);
          const body = editBody(
            parts[0].message,
            keptAttachments.map((x) => x.id),
            !!editing.attachmentsChanged
          );
          const reqHooks = makeRequestHooks(editFiles.length > 0);
          if (editing.hook) {
            await webhook(editing.hookUrl, {
              id: editing.id,
              body,
              method: 'PATCH',
              threadId: editing.threadId || undefined,
              files: editFiles,
              ...reqHooks,
            });
          } else {
            await discord(
              activeToken,
              `/channels/${editing.channel}/messages/${editing.id}`,
              body,
              'PATCH',
              editFiles,
              reqHooks
            );
          }
          markLastLogOk();
          addLog(
            `Done: Message updated (${formatElapsed(Date.now() - runStartRef.current)}).`,
            'ok'
          );
          setStatus('done');
          setCanRetry(false);
          setCanCleanup(false);
          onSuccess?.({ editing: true, totalParts: 1 });
          return;
        }

        const selectedCh = list.find((x) => x.id === channel);
        const isForum = selectedCh?.type === 15;
        const isAnnouncement = selectedCh?.type === 5;
        const total = parts.length;

        if (nextIndex === 0 && !createdThreadId && senderKind === 'bot' && newThreadName && !isForum) {
          addLog(`Creating thread "${shortLabel(newThreadName)}"...`);
          const created = await createThread(activeToken, channel, {
            name: newThreadName,
            isForum: false,
            isAnnouncement,
            onRetry: makeRequestHooks(false).onRetry,
            signal,
          });
          createdThreadId = created?.id || '';
          createdThreadByBot = !!createdThreadId;
          stateRef.current.createdThreadId = createdThreadId;
          stateRef.current.createdThreadByBot = createdThreadByBot;
          markLastLogOk();

          if (cancelRef.current) {
            addLog(
              total === 1 ? 'Cancelled. Message not sent.' : 'Cancelled. No parts sent.',
              'muted'
            );
            setStatus('cancelled');
            setCanRetry(true);
            syncCleanupFlag();
            return;
          }
        }

        for (let i = nextIndex; i < total; i += 1) {
          if (cancelRef.current) {
            addLog(
              nextIndex > 0
                ? `Cancelled after part ${nextIndex}/${total}.`
                : total === 1
                ? 'Cancelled. Message not sent.'
                : 'Cancelled. No parts sent.',
              'muted'
            );
            setStatus('cancelled');
            setCanRetry(true);
            syncCleanupFlag();
            return;
          }

          const part = parts[i];
          const partFiles = part.files || [];
          const fileTag = fileCountTag(partFiles);
          const isForumFirst =
            senderKind === 'bot' && i === 0 && newThreadName && isForum && !createdThreadId;

          if (isForumFirst) {
            addLog(`Creating forum post "${shortLabel(newThreadName)}"${fileTag}...`);
          } else if (total > 1) {
            addLog(`Sending part ${i + 1}/${total}${fileTag}...`);
          } else {
            addLog(`Sending message${fileTag}...`);
          }

          const reqHooks = makeRequestHooks(partFiles.length > 0);
          let res;
          if (senderKind === 'webhook' && activeHook) {
            const hookBody = {
              ...part.message,
              ...(f.username ? { username: f.username } : {}),
              ...(f.avatar ? { avatar_url: f.avatar } : {}),
              ...(i === 0 && newThreadName && !createdThreadId
                ? { thread_name: newThreadName }
                : {}),
            };
            res = await webhook(activeHook.url, {
              body: hookBody,
              method: 'POST',
              threadId: createdThreadId || (f.threadId || '').trim() || undefined,
              files: partFiles,
              ...reqHooks,
            });
            if (i === 0 && newThreadName && res?.channel_id) {
              createdThreadId = res.channel_id;
              stateRef.current.createdThreadId = createdThreadId;
            }
          } else if (isForumFirst) {
            const created = await createThread(activeToken, channel, {
              name: newThreadName,
              isForum: true,
              message: part.message,
              files: partFiles,
              ...reqHooks,
            });
            createdThreadId = created?.id || '';
            createdThreadByBot = !!createdThreadId;
            stateRef.current.createdThreadId = createdThreadId;
            stateRef.current.createdThreadByBot = createdThreadByBot;
            res = {
              id: created?.message?.id || created?.id,
              channel_id: createdThreadId,
            };
          } else {
            const targetId = createdThreadId || (f.threadId || '').trim() || channel;
            res = await discord(
              activeToken,
              `/channels/${targetId}/messages`,
              part.message,
              'POST',
              partFiles,
              reqHooks
            );
          }

          markLastLogOk();
          nextIndex = i + 1;
          stateRef.current.nextIndex = nextIndex;

          if (res?.id) {
            if (!parentMessageId) {
              parentMessageId = res.id;
              parentChannelId = res.channel_id || createdThreadId || (f.threadId || '').trim() || channel;
              stateRef.current.parentMessageId = parentMessageId;
              stateRef.current.parentChannelId = parentChannelId;
            }
            const resolvedThreadId = createdThreadId || (f.threadId || '').trim() || '';
            const resolvedChannelId = res.channel_id || resolvedThreadId || channel;
            const resolvedSenderName =
              senderKind === 'webhook' && activeHook
                ? (f.username || '').trim() || activeHook.discordName || activeHook.name
                : activeBot?.name || 'Bot';
            sentEntries.push({
              id: res.id,
              channel: resolvedChannelId,
              guildId: activeGuildId,
              channelName: newThreadName
                ? `↳ ${newThreadName}`
                : channelDisplay(list, resolvedChannelId),
              senderKind,
              senderName: resolvedSenderName,
              botId: senderKind === 'bot' ? activeBot?.id || '' : '',
              hook: senderKind === 'webhook' && !!activeHook,
              hookId: activeHook?.id || '',
              threadId: resolvedThreadId,
              username: senderKind === 'webhook' ? (f.username || '').trim() : '',
              avatar: senderKind === 'webhook' ? (f.avatar || '').trim() : '',
              mentions,
              snippet: snippetFromMessagePayload(part.message),
              time: Date.now(),
            });
          }

          if (i < total - 1) {
            const delayMs = splitOpts.delayMs || 1200;
            if (delayMs >= 500) {
              addLog(`Waiting ${(delayMs / 1000).toFixed(1)}s before part ${i + 2}/${total}...`, 'muted');
            }
            const keepGoing = await cancellableSleep(delayMs, cancelRef);
            if (!keepGoing) {
              addLog(`Cancelled after part ${nextIndex}/${total}.`, 'muted');
              setStatus('cancelled');
              setCanRetry(true);
              syncCleanupFlag();
              return;
            }
          }
        }

        // Optional post-send Attach Thread (bot mode)
        if (
          senderKind === 'bot' &&
          attachThread?.name &&
          parentMessageId &&
          parentChannelId &&
          !isForum &&
          !createdThreadId &&
          !(f.threadId || '').trim()
        ) {
          const attachName = attachThread.name.trim();
          const attachParts = Array.isArray(attachThread.firstParts) ? attachThread.firstParts : [];

          if (!attachedThreadId) {
            if (cancelRef.current) {
              addLog('Cancelled before attaching thread.', 'muted');
              setStatus('cancelled');
              setCanRetry(true);
              syncCleanupFlag();
              return;
            }
            addLog(`Attaching thread "${shortLabel(attachName)}"...`);
            const created = await createMessageThread(activeToken, parentChannelId, parentMessageId, {
              name: attachName,
              onRetry: makeRequestHooks(false).onRetry,
              signal,
            });
            attachedThreadId = created?.id || '';
            if (!attachedThreadId) {
              throw new Error('Discord did not return a thread ID.');
            }
            attachedThreadByBot = true;
            stateRef.current.attachedThreadId = attachedThreadId;
            stateRef.current.attachedThreadByBot = true;
            markLastLogOk();

            await cacheCreatedThread({
              botId: activeBot?.id || '',
              guildId: created?.guild_id || activeGuildId || '',
              parentId: parentChannelId,
              threadId: attachedThreadId,
              threadName: created?.name || attachName,
              threadType: created?.type || 11,
            });
          }

          if (attachParts.length > 0) {
            const ok = await sendThreadParts({
              threadId: attachedThreadId,
              threadName: attachName,
              threadParts: attachParts,
              threadMentions: !!attachThread.firstMentions,
              resolvedGuildId: activeGuildId || '',
              botObj: activeBot,
              startIndex: attachNextIndex,
              onIndexChange: (val) => {
                attachNextIndex = val;
                stateRef.current.attachNextIndex = val;
              },
            });
            if (!ok) return;
          }
        }

        const totalTime = formatElapsed(Date.now() - runStartRef.current);
        addLog(
          attachThread?.name && attachedThreadId
            ? `Done: Message sent & thread attached (${totalTime}).`
            : total > 1
            ? `Done: Sent ${total} parts (${totalTime}).`
            : `Done: Message sent (${totalTime}).`,
          'ok'
        );
        setStatus('done');
        setCanRetry(false);
        setCanCleanup(false);
        onSuccess?.({ editing: false, totalParts: total, attachedThreadId });
      } catch (e) {
        clearLastLogProgress();
        if (cancelRef.current || e?.name === 'AbortError') {
          const total = parts.length;
          addLog(
            editing
              ? 'Cancelled. Message not updated.'
              : nextIndex > 0
              ? `Cancelled after part ${nextIndex}/${total}.`
              : total === 1
              ? 'Cancelled. Message not sent.'
              : 'Cancelled. No parts sent.',
            'muted'
          );
          setStatus('cancelled');
          setCanRetry(true);
          syncCleanupFlag();
          return;
        }
        const { message: failLine, retryable } = classifyFailure(e, {
          partIndex: nextIndex,
          totalParts: Math.max(1, parts.length),
          sentCount: nextIndex,
        });
        addLog(failLine, 'error');
        setStatus('failed');
        setCanRetry(retryable);
        syncCleanupFlag();
      } finally {
        abortRef.current = null;
        setCancelling(false);
        await appendSentHistory(sentEntries);
      }
    },
    [addLog, updateLastLogSuffix, markLastLogOk, clearLastLogProgress, onSuccess]
  );

  const start = useCallback(
    (job) => {
      runJob(job, { isRetry: false });
    },
    [runJob]
  );

  const handleCancel = useCallback(() => {
    if (status !== 'running' || cancelRef.current) return;
    cancelRef.current = true;
    setCancelling(true);
    addLog('Cancelling...', 'muted');
    abortRef.current?.abort();
  }, [status, addLog]);

  const handleRetry = useCallback(() => {
    if (!jobRef.current || status === 'running' || cleaning) return;
    runJob(jobRef.current, { isRetry: true });
  }, [status, cleaning, runJob]);

  const handleCleanup = useCallback(async () => {
    const job = jobRef.current;
    const {
      createdThreadId,
      createdThreadByBot,
      attachedThreadId,
      attachedThreadByBot,
      cleanupAttempted,
    } = stateRef.current;
    const targetThreadId =
      (attachedThreadId && attachedThreadByBot && attachedThreadId) ||
      (createdThreadId && createdThreadByBot && createdThreadId) ||
      '';
    if (!job || !targetThreadId || !job.activeToken || cleanupAttempted) {
      return;
    }
    const isAttachedThread = targetThreadId === attachedThreadId;
    setCleaning(true);
    setCanCleanup(false);
    addLog('Cleaning up thread...');
    try {
      await discord(job.activeToken, `/channels/${targetThreadId}`, undefined, 'DELETE');
      await removeSentHistoryForThread(targetThreadId);
      markLastLogOk();
      addLog('Thread deleted.', 'ok');
      if (isAttachedThread) {
        stateRef.current.attachedThreadId = '';
        stateRef.current.attachedThreadByBot = false;
        stateRef.current.attachNextIndex = 0;
      } else {
        stateRef.current.createdThreadId = '';
        stateRef.current.createdThreadByBot = false;
        stateRef.current.nextIndex = 0;
      }
      stateRef.current.cleanupAttempted = true;
    } catch (e) {
      const { alreadyDeleted, message } = classifyCleanupError(e);
      stateRef.current.cleanupAttempted = true;
      if (alreadyDeleted) {
        await removeSentHistoryForThread(targetThreadId);
        if (isAttachedThread) {
          stateRef.current.attachedThreadId = '';
          stateRef.current.attachedThreadByBot = false;
          stateRef.current.attachNextIndex = 0;
        } else {
          stateRef.current.createdThreadId = '';
          stateRef.current.createdThreadByBot = false;
          stateRef.current.nextIndex = 0;
        }
        addLog(message, 'muted');
      } else {
        addLog(message, 'error');
      }
    } finally {
      setCleaning(false);
    }
  }, [addLog, markLastLogOk]);

  const handleClose = useCallback(() => {
    if (status === 'running' || cleaning) return;
    setVisible(false);
    setStatus('idle');
    setCanRetry(false);
    setCanCleanup(false);
  }, [status, cleaning]);

  return {
    visible,
    title,
    status,
    busy: status === 'running' || cleaning,
    cancelling,
    cleaning,
    logs,
    canRetry,
    canCleanup,
    start,
    handleCancel,
    handleRetry,
    handleCleanup,
    handleClose,
  };
}

export function SendProgressModal({
  visible,
  title,
  status,
  cancelling,
  cleaning,
  logs,
  canRetry,
  canCleanup,
  onCancel,
  onRetry,
  onCleanup,
  onClose,
}) {
  const { colors, styles } = useTheme();
  const scrollRef = useRef(null);
  const isRunning = status === 'running' || cleaning;

  const showCancel = status === 'running';
  const showRetry = !isRunning && canRetry && (status === 'failed' || status === 'cancelled');
  const showCleanup = !isRunning && canCleanup && (status === 'failed' || status === 'cancelled');
  const showClose = !isRunning;

  const lineColor = (tone) => {
    if (tone === 'error') return colors.dangerText;
    if (tone === 'ok') return colors.accent;
    if (tone === 'muted') return colors.muted;
    return colors.text;
  };

  const statusBadge = (() => {
    if (cleaning) return { label: 'Cleaning', bg: colors.cardAlt, border: colors.border, color: colors.muted };
    if (status === 'running') return { label: cancelling ? 'Cancelling' : 'In Progress', bg: colors.accentSoft, border: colors.accentBorder, color: colors.accent };
    if (status === 'done') return { label: 'Completed', bg: colors.accentSoft, border: colors.accentBorder, color: colors.accent };
    if (status === 'failed') return { label: 'Failed', bg: colors.dangerBg, border: colors.dangerBorder, color: colors.dangerText };
    if (status === 'cancelled') return { label: 'Cancelled', bg: colors.cardAlt, border: colors.border, color: colors.muted };
    return null;
  })();

  return (
    <CenterModal
      visible={visible}
      onClose={isRunning ? () => {} : onClose}
      padding={18}
    >
      <View
        style={{
          backgroundColor: colors.card,
          borderRadius: RADIUS.card,
          borderWidth: 1,
          borderColor: colors.border,
          padding: 16,
          maxHeight: Math.round(Dimensions.get('window').height * 0.82),
        }}
      >
        <View
          style={{
            flexDirection: 'row',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 8,
            marginBottom: 12,
          }}
        >
          <Text numberOfLines={1} style={[styles.title, { flex: 1 }]}>
            {title}
          </Text>
          {logs.length > 0 ? (
            <Pill
              icon="copy"
              accessibilityLabel="Copy send log"
              onPress={async () => {
                const text = logs
                  .map((e) => `${e.stamp ? `[${e.stamp}] ` : ''}${e.text}${e.suffix || ''}`)
                  .join('\n');
                await Clipboard.setStringAsync(text);
                showToast('Copied', 'Send log copied to clipboard.', 'success');
              }}
            />
          ) : null}
          {statusBadge ? (
            <View
              style={{
                paddingHorizontal: 10,
                paddingVertical: 3,
                borderRadius: RADIUS.pill,
                backgroundColor: statusBadge.bg,
                borderWidth: 1,
                borderColor: statusBadge.border,
              }}
            >
              <Text style={[styles.smallMedium, { color: statusBadge.color }]}>
                {statusBadge.label}
              </Text>
            </View>
          ) : null}
        </View>

        {/* Monospace log section */}
        <View
          style={{
            backgroundColor: colors.bg,
            borderRadius: RADIUS.field,
            borderWidth: 1,
            borderColor: colors.border,
            minHeight: 170,
            maxHeight: 320,
            marginBottom: 14,
            overflow: 'hidden',
          }}
        >
          <ScrollView
            ref={scrollRef}
            onContentSizeChange={() => scrollRef.current?.scrollToEnd({ animated: true })}
            contentContainerStyle={{ padding: 12, gap: 6 }}
          >
            {logs.map((entry) => (
              <View
                key={entry.id}
                style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 8 }}
              >
                {entry.stamp ? (
                  <Text
                    style={{
                      fontFamily: FONT.mono,
                      fontSize: SIZE.small,
                      lineHeight: 18,
                      color: colors.muted,
                      minWidth: 36,
                    }}
                  >
                    {entry.stamp}
                  </Text>
                ) : null}
                <Text
                  style={{
                    flex: 1,
                    fontFamily: FONT.mono,
                    fontSize: SIZE.small,
                    lineHeight: 18,
                    color: lineColor(entry.tone),
                  }}
                >
                  {entry.text}
                  {entry.suffix ? (
                    <Text style={{ color: colors.accent }}>{entry.suffix}</Text>
                  ) : null}
                </Text>
              </View>
            ))}
          </ScrollView>
        </View>

        {/* Bottom context-aware action buttons */}
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
          {showCancel ? (
            <View style={{ flex: 1 }}>
              <Button
                danger
                title={cancelling ? 'Cancelling...' : 'Cancel'}
                disabled={cancelling}
                onPress={onCancel}
              />
            </View>
          ) : null}

          {showCleanup ? (
            <View style={{ flex: 1, minWidth: 100 }}>
              <Button danger title="Clean up" onPress={onCleanup} />
            </View>
          ) : null}

          {showRetry ? (
            <View style={{ flex: 1, minWidth: 100 }}>
              <Button title="Retry" onPress={onRetry} />
            </View>
          ) : null}

          {showClose ? (
            <View style={{ flex: 1, minWidth: 100 }}>
              <Button
                quiet={showRetry || showCleanup}
                title="Close"
                onPress={onClose}
              />
            </View>
          ) : null}
        </View>
      </View>
    </CenterModal>
  );
}
