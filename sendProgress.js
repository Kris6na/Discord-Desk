import { mergeSentHistory, newNonce, UNSURE } from './sendSafety';
import { fileLimitBytes, oversizedFiles, sentNotice } from './sendChecks';
import { useState, useRef, useCallback } from 'react';
import { errorFlags } from './errors';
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
import { SENT_HISTORY_KEY, botGuildCacheKey, channelDisplay } from './windows';

const MAX_SENT_HISTORY = 25;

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

function classifyFailure(err, context) {
  const result = describeFailure(err, context);
  if (!err?.mayHaveSent || !result.retryable) return result;
  return { ...result, message: `${result.message} ${UNSURE}` };
}

function describeFailure(err, { partIndex = 0, totalParts = 1, sentCount = 0 } = {}) {
  const msg = String(err?.message || '');
  const detail = stripStatusPrefix(msg);
  const shortDetail = detail.length > 90 ? `${detail.slice(0, 87)}...` : detail;

  const {
    isTimeout,
    isDeleted,
    isOffline,
    isRateLimit,
    isAuth,
    isPerm,
    isNotFound,
    isTooLarge,
    isBadRequest,
  } = errorFlags(err);

  const retryable = isOffline || isRateLimit || (!isAuth && !isPerm && !isNotFound && !isTooLarge && !isBadRequest);

  if (totalParts > 1 && sentCount > 0) {
    const reason = isTimeout
      ? 'timed out, check the channel before retrying'
      : isDeleted
      ? 'message was deleted'
      : isOffline
      ? 'no internet'
      : isRateLimit
      ? 'rate limited'
      : isTooLarge
      ? 'file too large'
      : isPerm
      ? 'no permission, check channel or webhook access'
      : isNotFound
      ? 'channel, thread, or webhook not found'
      : isAuth
      ? 'sign-in failed, check Credentials'
      : isBadRequest
      ? shortDetail || 'rejected'
      : shortDetail || 'Discord error';
    const nextStep = 'Tap Continue to send the rest, or Clean up to delete what was posted.';
    const sentLabel =
      sentCount === 1
        ? `Part 1/${totalParts} sent.`
        : `Parts 1-${sentCount}/${totalParts} sent.`;
    return {
      message: `Failed on part ${partIndex + 1}/${totalParts} (${reason}). ${sentLabel} ${nextStep}`,
      retryable,
    };
  }

  if (isTimeout) {
    return {
      message: 'Request timed out. Check the channel before retrying.',
      retryable: true,
    };
  }
  if (isDeleted) {
    return {
      message: 'Message no longer exists on Discord.',
      retryable: false,
    };
  }
  if (isOffline) {
    return {
      message: 'No internet connection. Reconnect and retry.',
      retryable: true,
    };
  }
  if (isRateLimit) {
    return {
      message: 'Rate limit reached. Retry shortly.',
      retryable: true,
    };
  }
  if (isTooLarge) {
    return {
      message: 'File too large. Remove or reduce attachments.',
      retryable: false,
    };
  }
  if (isAuth) {
    return {
      message: 'Authentication failed. Check Credentials.',
      retryable: false,
    };
  }
  if (isPerm) {
    return {
      message: 'Permission denied. Check channel or webhook access.',
      retryable: false,
    };
  }
  if (isNotFound) {
    return {
      message: 'Destination not found. Select another.',
      retryable: false,
    };
  }
  if (isBadRequest) {
    return {
      message: shortDetail
        ? `Rejected by Discord (${shortDetail}).`
        : 'Rejected by Discord. Check content or files.',
      retryable: false,
    };
  }
  return {
    message: shortDetail
      ? `${shortDetail}.`
      : 'Discord error. Retry or close.',
    retryable: true,
  };
}

function makeCancelError() {
  const err = new Error('Request cancelled.');
  err.name = 'AbortError';
  return err;
}

function classifyCleanupError(err) {
  const msg = String(err?.message || '');
  const lower = msg.toLowerCase();
  // Also a 404, but the messages it posted are still on Discord
  if (lower.includes('unknown webhook')) {
    return { alreadyDeleted: false, message: 'Clean up failed (webhook removed).' };
  }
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
    const next = mergeSentHistory(prev, entries).slice(0, MAX_SENT_HISTORY);
    await Cache.setItem(SENT_HISTORY_KEY, JSON.stringify(next));
  } catch {}
}

async function updateSentHistoryEntry(firstId, patch) {
  if (!firstId) return;
  try {
    const raw = await Cache.getItem(SENT_HISTORY_KEY);
    const prev = raw ? JSON.parse(raw) : [];
    if (!Array.isArray(prev) || !prev.length) return;
    const next = prev.map((x) => (x && x.id === firstId ? { ...x, ...patch } : x));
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

async function removeSentHistoryIds(ids) {
  if (!ids.length) return;
  try {
    const raw = await Cache.getItem(SENT_HISTORY_KEY);
    const prev = raw ? JSON.parse(raw) : [];
    const next = prev.filter((x) => x && !ids.includes(x.id));
    await Cache.setItem(SENT_HISTORY_KEY, JSON.stringify(next));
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

export function useSendProgress({ onSuccess, onHistoryChange }) {
  const [partial, setPartial] = useState(false);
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
    parentNextIndex: 0,
    lastParentMessageId: '',
    parentChannelId: '',
    createdThreadId: '',
    createdThreadByBot: false,
    cleanupAttempted: false,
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

  // Keeps Discord's full reply in the log, so "Copy send log" has the details
  const addDiscordResponse = useCallback(
    (err) => {
      const raw = String(err?.message || '');
      if (/^\d{3}\b/.test(raw)) addLog(`Discord said: ${raw}`, 'muted');
    },
    [addLog]
  );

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
      setPartial(false);
      setTitle(
        job.attachThreadJob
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
          parentNextIndex: 0,
          lastParentMessageId: '',
          parentChannelId: '',
          createdThreadId: '',
          createdThreadByBot: false,
          cleanupAttempted: false,
          sentEntries: [],
          nonces: {},
        };
      } else {
        addLog('Retrying...', 'muted');
      }

      setVisible(true);

      const {
        editing,
        attachThreadJob,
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

      // Kept across retries, so a split message stays one history item
      const sentEntries = stateRef.current.sentEntries;
      // Same nonce on retry: Discord returns the earlier message instead of posting twice
      const withNonce = (message, key) => {
        const { nonces } = stateRef.current;
        if (!nonces[key]) nonces[key] = newNonce();
        return { ...message, nonce: nonces[key], enforce_nonce: true };
      };
      let {
        nextIndex,
        parentNextIndex,
        lastParentMessageId,
        parentChannelId,
        createdThreadId,
        createdThreadByBot,
        cleanupAttempted,
      } = stateRef.current;

      // Anything already posted can be continued or removed, whatever stopped the send
      const syncCleanupFlag = () => {
        const posted = editing ? 0 : sentEntries.length;
        setPartial(posted > 0);
        if (posted > 0) {
          setCanRetry(true);
          addLog(sentNotice(posted), 'muted');
        }
        setCanCleanup(posted > 0 || Boolean(createdThreadId && createdThreadByBot && activeToken));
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

      // Check file sizes before anything is posted
      if (!isRetry) {
        const queued = [
          ...parts,
          ...(attachThreadJob?.parentParts || []),
          ...(attachThreadJob?.threadParts || attachThreadJob?.firstParts || []),
        ];
        if (oversizedFiles(queued, 0).length) {
          let tier;
          const guildId = attachThreadJob?.guildId || editing?.guildId || activeGuildId;
          if (activeToken && guildId && senderKind !== 'webhook' && !editing?.hook) {
            try {
              tier = (await discord(activeToken, `/guilds/${guildId}`, undefined, 'GET', undefined, { signal }))
                ?.premium_tier;
            } catch {}
          }
          if (cancelRef.current) {
            addLog('Cancelled. Nothing was sent.', 'muted');
            setStatus('cancelled');
            return;
          }
          const tooBig = oversizedFiles(queued, tier);
          if (tooBig.length) {
            const max = fileLimitBytes(tier) / 1048576;
            addLog(
              `Nothing was sent. Over the ${max} MB limit: ${tooBig.map((x) => x.name).join(', ')}.`,
              'error'
            );
            setStatus('failed');
            return;
          }
          if (tier === undefined) {
            addLog('Large file: this server may reject it if it is not boosted.', 'muted');
          }
        }
      }

      // Mode 1: Attach Thread Job (parent can be Saved Message, Sent Message, or Message Link)
      if (attachThreadJob) {
        const {
          parentKind, // 'saved' | 'sent' | 'link'
          parentMessageId: initialParentMsgId = '',
          parentChannelId: initialParentChId = '',
          parentParts = [],
          parentMentions = false,
          guildId: targetGuildId = '',
          channelName: targetChName = '',
          threadName,
          threadParts = null,
          firstParts = [],
          firstMentions = false,
          botId: targetBotId = '',
          senderName: targetSenderName = '',
        } = attachThreadJob;

        const threadQueue = Array.isArray(threadParts)
          ? threadParts
          : firstParts.map((p) => ({ ...p, _mentions: !!firstMentions }));

        const botLabel = activeBot?.name || targetSenderName || 'Bot';
        const effectiveChannelId = parentChannelId || initialParentChId || channel;
        const parentLabel =
          targetChName || channelDisplay(list, effectiveChannelId) || `Channel (${effectiveChannelId})`;

        if (!isRetry) {
          addLog(`Target: ${parentLabel} via ${botLabel}`, 'muted');
          addLog(`Thread: "${shortLabel(threadName)}"`, 'muted');
          const queueBits = [
            parentKind === 'saved'
              ? parentParts.length > 1
                ? `parent (${parentParts.length} parts)`
                : 'parent message'
              : null,
            threadQueue.length > 0
              ? threadQueue.length > 1
                ? `${threadQueue.length} thread messages`
                : '1 thread message'
              : null,
          ].filter(Boolean);
          if (queueBits.length) {
            addLog(`Queue: ${queueBits.join(' -> ')}`, 'muted');
          }
        }

        try {
          // Step 1: If parent is a Saved Message, post it first (attaching thread to the LAST part)
          if (parentKind === 'saved') {
            const totalParent = parentParts.length;
            for (let p = parentNextIndex; p < totalParent; p += 1) {
              if (cancelRef.current) {
                addLog(
                  p > 0
                    ? `Cancelled after parent part ${p}/${totalParent}.`
                    : 'Cancelled. Parent message not sent.',
                  'muted'
                );
                setStatus('cancelled');
                setCanRetry(true);
                syncCleanupFlag();
                return;
              }

              const pPart = parentParts[p];
              const pFiles = pPart.files || [];
              const pFileTag = fileCountTag(pFiles);
              addLog(
                totalParent > 1
                  ? `Sending parent part ${p + 1}/${totalParent}${pFileTag}...`
                  : `Sending parent message${pFileTag}...`
              );

              const res = await discord(
                activeToken,
                `/channels/${effectiveChannelId}/messages`,
                withNonce(pPart.message, `parent:${p}`),
                'POST',
                pFiles,
                makeRequestHooks(pFiles.length > 0)
              );
              markLastLogOk();
              parentNextIndex = p + 1;
              stateRef.current.parentNextIndex = parentNextIndex;

              if (res?.id) {
                // Always overwrite so the thread attaches to the LAST message sent
                lastParentMessageId = res.id;
                parentChannelId = res.channel_id || effectiveChannelId;
                stateRef.current.lastParentMessageId = lastParentMessageId;
                stateRef.current.parentChannelId = parentChannelId;

                sentEntries.push({
                  id: res.id,
                  channel: parentChannelId,
                  guildId: targetGuildId || activeGuildId || '',
                  channelName: channelDisplay(list, parentChannelId),
                  senderKind: 'bot',
                  senderName: botLabel,
                  botId: activeBot?.id || targetBotId || '',
                  hook: false,
                  hookId: '',
                  threadId: '',
                  username: '',
                  avatar: '',
                  mentions: !!parentMentions,
                  snippet: snippetFromMessagePayload(pPart.message),
                  time: Date.now(),
                });
              }

              if (p < totalParent - 1) {
                const delayMs = splitOpts.delayMs || 1200;
                if (delayMs >= 500) {
                  addLog(
                    `Waiting ${(delayMs / 1000).toFixed(1)}s before parent part ${p + 2}/${totalParent}...`,
                    'muted'
                  );
                }
                const keepGoing = await cancellableSleep(delayMs, cancelRef);
                if (!keepGoing) {
                  addLog(`Cancelled after parent part ${parentNextIndex}/${totalParent}.`, 'muted');
                  setStatus('cancelled');
                  setCanRetry(true);
                  syncCleanupFlag();
                  return;
                }
              }
            }
          } else {
            lastParentMessageId = lastParentMessageId || initialParentMsgId;
            parentChannelId = parentChannelId || initialParentChId;
            stateRef.current.lastParentMessageId = lastParentMessageId;
            stateRef.current.parentChannelId = parentChannelId;
          }

          if (!lastParentMessageId || !parentChannelId) {
            throw new Error('Could not determine parent message for thread attachment.');
          }

          // Step 2: Create the thread on the parent message (last part if saved parent split)
          if (!createdThreadId) {
            if (cancelRef.current) {
              addLog('Cancelled before attaching thread.', 'muted');
              setStatus('cancelled');
              setCanRetry(true);
              syncCleanupFlag();
              return;
            }
            addLog(`Attaching thread "${shortLabel(threadName)}"...`);
            const created = await createMessageThread(
              activeToken,
              parentChannelId,
              lastParentMessageId,
              {
                name: threadName,
                onRetry: makeRequestHooks(false).onRetry,
                signal,
              }
            );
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
              parentId: parentChannelId,
              threadId: createdThreadId,
              threadName: created?.name || threadName,
              threadType: created?.type || 11,
            });

            if (cancelRef.current) {
              addLog('Cancelled after thread created.', 'muted');
              setStatus('cancelled');
              setCanRetry(threadQueue.length > 0);
              syncCleanupFlag();
              return;
            }
          }

          // Step 3: Optionally send queued messages inside the thread
          if (threadQueue.length > 0) {
            const totalThread = threadQueue.length;
            for (let j = nextIndex; j < totalThread; j += 1) {
              if (cancelRef.current) {
                addLog(
                  j > 0
                    ? `Cancelled after thread message ${j}/${totalThread}.`
                    : 'Cancelled. Thread messages not sent.',
                  'muted'
                );
                setStatus('cancelled');
                setCanRetry(true);
                syncCleanupFlag();
                return;
              }

              const tPart = threadQueue[j];
              const tFiles = tPart.files || [];
              const tFileTag = fileCountTag(tFiles);
              addLog(
                totalThread > 1
                  ? `Sending thread message ${j + 1}/${totalThread}${tFileTag}...`
                  : `Sending thread message${tFileTag}...`
              );

              const res = await discord(
                activeToken,
                `/channels/${createdThreadId}/messages`,
                withNonce(tPart.message, `${createdThreadId}:${j}`),
                'POST',
                tFiles,
                makeRequestHooks(tFiles.length > 0)
              );
              markLastLogOk();
              nextIndex = j + 1;
              stateRef.current.nextIndex = nextIndex;

              if (res?.id) {
                sentEntries.push({
                  id: res.id,
                  channel: res.channel_id || createdThreadId,
                  guildId: targetGuildId || activeGuildId || '',
                  channelName: `↳ ${threadName}`,
                  senderKind: 'bot',
                  senderName: botLabel,
                  botId: activeBot?.id || targetBotId || '',
                  hook: false,
                  hookId: '',
                  threadId: createdThreadId,
                  username: '',
                  avatar: '',
                  mentions: !!tPart._mentions,
                  snippet: snippetFromMessagePayload(tPart.message),
                  time: Date.now(),
                });
              }

              if (j < totalThread - 1) {
                const delayMs = splitOpts.delayMs || 1200;
                if (delayMs >= 500) {
                  addLog(
                    `Waiting ${(delayMs / 1000).toFixed(1)}s before message ${j + 2}/${totalThread}...`,
                    'muted'
                  );
                }
                const keepGoing = await cancellableSleep(delayMs, cancelRef);
                if (!keepGoing) {
                  addLog(`Cancelled after thread message ${nextIndex}/${totalThread}.`, 'muted');
                  setStatus('cancelled');
                  setCanRetry(true);
                  syncCleanupFlag();
                  return;
                }
              }
            }
          }

          const totalTime = formatElapsed(Date.now() - runStartRef.current);
          addLog(
            threadQueue.length > 0
              ? `Done: Thread created & ${threadQueue.length} ${threadQueue.length === 1 ? 'message' : 'messages'} posted (${totalTime}).`
              : `Done: Thread "${shortLabel(threadName)}" created (${totalTime}).`,
            'ok'
          );
          setStatus('done');
          setCanRetry(false);
          setCanCleanup(false);
          onSuccess?.({
            editing: false,
            attachThreadJob: true,
            totalParts: threadQueue.length,
            createdThreadId,
          });
        } catch (e) {
          clearLastLogProgress();
          if (cancelRef.current || e?.name === 'AbortError') {
            addLog(
              e?.mayHaveSent
                ? `Cancelled while sending. ${UNSURE}`
                : createdThreadId
                ? 'Cancelled after thread created.'
                : lastParentMessageId && parentKind === 'saved'
                ? 'Cancelled after parent message sent.'
                : 'Cancelled. Thread not created.',
              'muted'
            );
            setStatus('cancelled');
            setCanRetry(true);
            syncCleanupFlag();
            return;
          }
          const inThreadPhase = Boolean(createdThreadId && threadQueue.length > 0);
          const { message: failLine, retryable } = classifyFailure(e, {
            partIndex: inThreadPhase ? nextIndex : parentNextIndex,
            totalParts: inThreadPhase ? threadQueue.length : Math.max(1, parentParts.length),
            sentCount: inThreadPhase ? nextIndex : parentNextIndex,
          });
          addLog(failLine, 'error');
          addDiscordResponse(e);
          setStatus('failed');
          setCanRetry(retryable);
          syncCleanupFlag();
        } finally {
          abortRef.current = null;
          setCancelling(false);
          await appendSentHistory(sentEntries);
          onHistoryChange?.();
        }
        return;
      }

      // Mode 2: Standard Send / Edit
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
        ]
          .filter(Boolean)
          .join(', ');
        addLog(`Target: ${targetLabel} via ${senderLabel}`, 'muted');
        if (queueMeta) {
          addLog(`Queue: ${queueMeta}`, 'muted');
        }
      }

      let editedCount = 0;
      try {
        if (editing) {
          const targetIds =
            Array.isArray(editing.partIds) && editing.partIds.length > 0
              ? editing.partIds
              : [editing.id];
          const totalUpdates = Math.min(parts.length, targetIds.length);
          for (let i = 0; i < totalUpdates; i += 1) {
            if (cancelRef.current) throw makeCancelError();
            const partFiles = parts[i]?.files || [];
            addLog(
              totalUpdates > 1
                ? `Updating part ${i + 1}/${totalUpdates}${fileCountTag(partFiles)}...`
                : `Updating message${fileCountTag(partFiles)}...`
            );
            const body = editBody(
              parts[i].message,
              i === 0 ? keptAttachments.map((x) => x.id) : [],
              i === 0 ? !!editing.attachmentsChanged : false
            );
            const reqHooks = makeRequestHooks(partFiles.length > 0);
            if (editing.hook) {
              await webhook(editing.hookUrl, {
                id: targetIds[i],
                body,
                method: 'PATCH',
                threadId: editing.threadId || undefined,
                files: partFiles,
                ...reqHooks,
              });
            } else {
              await discord(
                activeToken,
                `/channels/${editing.channel}/messages/${targetIds[i]}`,
                body,
                'PATCH',
                partFiles,
                reqHooks
              );
            }
            markLastLogOk();
            editedCount = i + 1;
          }

          const leftoverIds = [];
          if (targetIds.length > totalUpdates) {
            const extraIds = targetIds.slice(totalUpdates);
            for (let k = 0; k < extraIds.length; k += 1) {
              addLog(`Removing unused part ${totalUpdates + k + 1}...`, 'muted');
              try {
                if (editing.hook) {
                  await webhook(editing.hookUrl, {
                    id: extraIds[k],
                    method: 'DELETE',
                    threadId: editing.threadId || undefined,
                    signal,
                  });
                } else {
                  await discord(
                    activeToken,
                    `/channels/${editing.channel}/messages/${extraIds[k]}`,
                    undefined,
                    'DELETE',
                    undefined,
                    { signal }
                  );
                }
                markLastLogOk();
              } catch (err) {
                if (/unknown message/i.test(err?.message || '')) {
                  markLastLogOk();
                } else {
                  leftoverIds.push(extraIds[k]);
                  clearLastLogProgress();
                  addLog(`Could not remove part ${totalUpdates + k + 1}. It may still be on Discord.`, 'error');
                }
              }
            }
          }

          const remainingIds = [...targetIds.slice(0, totalUpdates), ...leftoverIds];
          await updateSentHistoryEntry(editing.id, {
            partIds: remainingIds.length > 1 ? remainingIds : undefined,
            partCount: remainingIds.length > 1 ? remainingIds.length : undefined,
            snippet: snippetFromMessagePayload(parts[0]?.message),
          });

          if (leftoverIds.length) {
            addLog(
              `Updated, but ${leftoverIds.length} old part(s) could not be removed. Edit again or delete from Sent Messages.`,
              'error'
            );
            setStatus('failed');
            setCanRetry(false);
            return;
          }
          addLog(
            totalUpdates > 1
              ? `Done: Updated ${totalUpdates} parts (${formatElapsed(Date.now() - runStartRef.current)}).`
              : `Done: Message updated (${formatElapsed(Date.now() - runStartRef.current)}).`,
            'ok'
          );
          setStatus('done');
          setCanRetry(false);
          setCanCleanup(false);
          onSuccess?.({ editing: true, totalParts: totalUpdates });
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
              withNonce(part.message, `${targetId}:${i}`),
              'POST',
              partFiles,
              reqHooks
            );
          }

          markLastLogOk();
          nextIndex = i + 1;
          stateRef.current.nextIndex = nextIndex;

          if (res?.id) {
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

        const totalTime = formatElapsed(Date.now() - runStartRef.current);
        addLog(
          total === 0
            ? `Done: Thread created (${totalTime}).`
            : total > 1
            ? `Done: Sent ${total} parts (${totalTime}).`
            : `Done: Message sent (${totalTime}).`,
          'ok'
        );
        setStatus('done');
        setCanRetry(false);
        setCanCleanup(false);
        onSuccess?.({ editing: false, totalParts: total });
      } catch (e) {
        clearLastLogProgress();
        if (cancelRef.current || e?.name === 'AbortError') {
          const total = parts.length;
          addLog(
            e?.mayHaveSent
              ? `Cancelled while ${editing ? 'updating' : 'sending'}. ${UNSURE}`
              : editing
              ? editedCount > 0
                ? `Cancelled after updating ${editedCount} part(s).`
                : 'Cancelled. Message not updated.'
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
        addDiscordResponse(e);
        setStatus('failed');
        setCanRetry(retryable);
        syncCleanupFlag();
      } finally {
        abortRef.current = null;
        setCancelling(false);
        await appendSentHistory(sentEntries);
          onHistoryChange?.();
      }
    },
    [addLog, updateLastLogSuffix, markLastLogOk, clearLastLogProgress, onSuccess, onHistoryChange]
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
    if (!job) return;
    const state = stateRef.current;
    const { createdThreadId, createdThreadByBot } = state;
    const posted = job.editing ? [] : state.sentEntries || [];
    const thread = createdThreadByBot && job.activeToken ? createdThreadId : '';
    if (!posted.length && !thread) return;
    setCleaning(true);
    addLog('Cleaning up...');
    let left = posted;
    let threadLeft = !!thread;
    const gone = (e) => classifyCleanupError(e).alreadyDeleted || /unknown message/i.test(e?.message || '');
    try {
      // Deleting a thread removes the messages inside it
      if (thread) {
        try {
          await discord(job.activeToken, `/channels/${thread}`, undefined, 'DELETE');
          threadLeft = false;
        } catch (e) {
          if (gone(e)) threadLeft = false;
          else addDiscordResponse(e);
        }
        if (!threadLeft) {
          left = left.filter((x) => x.channel !== thread);
          state.createdThreadId = '';
          state.createdThreadByBot = false;
          await removeSentHistoryForThread(thread);
        }
      }
      const failed = [];
      let hookRemoved = false;
      for (const item of [...left].reverse()) {
        try {
          if (item.hook) {
            await webhook(job.activeHook.url, {
              id: item.id,
              method: 'DELETE',
              threadId: item.threadId || undefined,
            });
          } else {
            await discord(job.activeToken, `/channels/${item.channel}/messages/${item.id}`, undefined, 'DELETE');
          }
        } catch (e) {
          if (!gone(e)) {
            failed.unshift(item);
            addDiscordResponse(e);
            if (item.hook && /unknown webhook/i.test(e?.message || '')) hookRemoved = true;
          }
        }
      }
      await removeSentHistoryIds(posted.map((x) => x.id));
      await appendSentHistory(failed);
      state.sentEntries = failed;
      if (failed.length || threadLeft) {
        addLog(
          hookRemoved
            ? 'The webhook was removed, so delete its messages in Discord.'
            : 'Some items could not be deleted. Try Clean up again.',
          'error'
        );
        setCanRetry(false);
        setPartial(true);
      } else {
        Object.assign(state, {
          nextIndex: 0,
          parentNextIndex: 0,
          lastParentMessageId: '',
          parentChannelId: '',
          createdThreadId: '',
          createdThreadByBot: false,
          nonces: {},
        });
        addLog('Cleaned up. Retry sends everything again.', 'ok');
        setCanCleanup(false);
        setCanRetry(true);
        setPartial(false);
      }
      onHistoryChange?.();
    } finally {
      setCleaning(false);
    }
  }, [addLog, addDiscordResponse, onHistoryChange]);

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
    partial,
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
  partial,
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
      // A stray tap must not throw away the chance to continue or clean up
      onClose={isRunning || partial ? () => {} : onClose}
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
              <Button title={partial ? 'Continue' : 'Retry'} onPress={onRetry} />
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
