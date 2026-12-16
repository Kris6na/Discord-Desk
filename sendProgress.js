import { useState, useRef, useCallback } from 'react';
import { View, Text, ScrollView, Dimensions } from 'react-native';
import Cache from '@react-native-async-storage/async-storage';
import {
  CenterModal,
  Button,
  useTheme,
  RADIUS,
  FONT,
  SIZE,
} from './ui';
import { discord, createThread, webhook, editBody, sleep } from './api';
import { channelDisplay } from './windows';

const SENT_HISTORY_KEY = 'discord_desk_sent_history_v1';
const MAX_SENT_HISTORY = 25;

function shortLabel(text, max = 24) {
  const clean = String(text || '').trim();
  if (clean.length <= max) return clean;
  return `${clean.slice(0, max - 3)}...`;
}

function classifyFailure(err, { partIndex = 0, totalParts = 1, sentCount = 0 } = {}) {
  const msg = String(err?.message || '');
  const lower = msg.toLowerCase();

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
  const isRejected =
    /^400\b|\(400\)|^413\b|\(413\)/.test(msg) ||
    lower.includes('invalid form') ||
    lower.includes('too large');

  if (totalParts > 1 && sentCount > 0) {
    const reason = isOffline
      ? 'no internet'
      : isRateLimit
      ? 'rate limited'
      : isPerm
      ? 'no permission'
      : isNotFound
      ? 'not found'
      : isAuth
      ? 'auth failed'
      : isRejected
      ? 'rejected'
      : 'Discord error';
    const nextStep =
      isOffline || isRateLimit || reason === 'Discord error'
        ? 'Tap Retry to continue.'
        : 'Tap Close to edit.';
    const sentLabel =
      sentCount === 1
        ? `Part 1/${totalParts} sent.`
        : `Parts 1-${sentCount}/${totalParts} sent.`;
    return `Failed on part ${partIndex + 1}/${totalParts} (${reason}). ${sentLabel} ${nextStep}`;
  }

  if (isOffline) return 'Failed: No internet. Reconnect and tap Retry.';
  if (isRateLimit) return 'Failed: Rate limited by Discord. Wait a moment and tap Retry.';
  if (isAuth) return 'Failed: Auth failed. Tap Close and check Credentials.';
  if (isPerm) return 'Failed: Missing bot permission. Check channel access or tap Close.';
  if (isNotFound) return 'Failed: Channel or webhook not found. Tap Close and pick another.';
  if (isRejected) return 'Failed: Rejected by Discord. Tap Close to fix content or files.';
  return 'Failed: Discord error. Tap Retry or Close.';
}

function classifyCleanupError(err) {
  const msg = String(err?.message || '');
  const lower = msg.toLowerCase();
  if (
    lower.includes('could not reach discord') ||
    lower.includes('network') ||
    lower.includes('internet')
  ) {
    return 'Clean-up failed (offline). Thread kept.';
  }
  if (
    /^403\b|\(403\)/.test(msg) ||
    lower.includes('missing permission') ||
    lower.includes('missing access')
  ) {
    return 'Clean-up failed (no permission). Thread kept.';
  }
  return 'Clean-up failed. Thread kept.';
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
  const jobRef = useRef(null);
  const stateRef = useRef({
    nextIndex: 0,
    createdThreadId: '',
    createdThreadByBot: false,
    cleanupAttempted: false,
  });

  const addLog = useCallback((text, tone = 'normal') => {
    setLogs((prev) => [
      ...prev,
      { id: `${Date.now()}-${prev.length}-${Math.random().toString(36).slice(2, 5)}`, text, tone },
    ]);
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

  const runJob = useCallback(
    async (job, { isRetry = false } = {}) => {
      jobRef.current = job;
      cancelRef.current = false;
      setCancelling(false);
      setCleaning(false);
      setStatus('running');
      setCanRetry(false);
      setCanCleanup(false);
      setTitle(job.editing ? 'Updating Message' : 'Sending Message');

      if (!isRetry) {
        setLogs([]);
        stateRef.current = {
          nextIndex: 0,
          createdThreadId: '',
          createdThreadByBot: false,
          cleanupAttempted: false,
        };
      } else {
        addLog('Retrying...', 'muted');
      }

      setVisible(true);

      const {
        editing,
        parts,
        keptAttachments,
        activeToken,
        senderKind,
        activeBot,
        activeHook,
        channel,
        activeGuildId,
        list,
        f,
        mentions,
        splitOpts,
      } = job;

      const sentEntries = [];
      let { nextIndex, createdThreadId, createdThreadByBot, cleanupAttempted } = stateRef.current;

      const syncCleanupFlag = () => {
        setCanCleanup(Boolean(createdThreadId && createdThreadByBot && activeToken && !cleanupAttempted));
      };

      try {
        if (editing) {
          addLog('Updating message...');
          const body = editBody(
            parts[0].message,
            keptAttachments.map((x) => x.id),
            !!editing.attachmentsChanged
          );
          if (editing.hook) {
            await webhook(editing.hookUrl, {
              id: editing.id,
              body,
              method: 'PATCH',
              threadId: editing.threadId || undefined,
              files: parts[0].files,
            });
          } else {
            await discord(
              activeToken,
              `/channels/${editing.channel}/messages/${editing.id}`,
              body,
              'PATCH',
              parts[0].files
            );
          }
          markLastLogOk();
          addLog('Done: Message updated.', 'ok');
          setStatus('done');
          setCanRetry(false);
          setCanCleanup(false);
          onSuccess?.({ editing: true, totalParts: 1 });
          return;
        }

        const newThreadName = (f.threadName || '').trim();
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
          });
          createdThreadId = created?.id || '';
          createdThreadByBot = !!createdThreadId;
          stateRef.current.createdThreadId = createdThreadId;
          stateRef.current.createdThreadByBot = createdThreadByBot;
          markLastLogOk();

          if (cancelRef.current) {
            addLog('Cancelled. No new parts sent.', 'muted');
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
                : 'Cancelled. No new parts sent.',
              'muted'
            );
            setStatus('cancelled');
            setCanRetry(true);
            syncCleanupFlag();
            return;
          }

          const part = parts[i];
          const isForumFirst =
            senderKind === 'bot' && i === 0 && newThreadName && isForum && !createdThreadId;

          if (isForumFirst) {
            addLog(`Creating forum post "${shortLabel(newThreadName)}"...`);
          } else if (total > 1) {
            addLog(`Sending part ${i + 1}/${total}...`);
          } else {
            addLog('Sending message...');
          }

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
              files: part.files,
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
              files: part.files,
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
              part.files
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
              snippet: (
                part.message.content ||
                part.message.embeds?.[0]?.title ||
                part.message.embeds?.[0]?.description ||
                ''
              ).slice(0, 90),
              time: Date.now(),
            });
          }

          if (i < total - 1) {
            const keepGoing = await cancellableSleep(splitOpts.delayMs || 1200, cancelRef);
            if (!keepGoing) {
              addLog(`Cancelled after part ${nextIndex}/${total}.`, 'muted');
              setStatus('cancelled');
              setCanRetry(true);
              syncCleanupFlag();
              return;
            }
          }
        }

        addLog(total > 1 ? `Done: Sent ${total} parts.` : 'Done: Message sent.', 'ok');
        setStatus('done');
        setCanRetry(false);
        setCanCleanup(false);
        onSuccess?.({ editing: false, totalParts: total });
      } catch (e) {
        const failLine = classifyFailure(e, {
          partIndex: nextIndex,
          totalParts: parts.length,
          sentCount: nextIndex,
        });
        addLog(failLine, 'error');
        setStatus('failed');
        setCanRetry(true);
        syncCleanupFlag();
      } finally {
        setCancelling(false);
        await appendSentHistory(sentEntries);
      }
    },
    [addLog, markLastLogOk, onSuccess]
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
  }, [status, addLog]);

  const handleRetry = useCallback(() => {
    if (!jobRef.current || status === 'running' || cleaning) return;
    runJob(jobRef.current, { isRetry: true });
  }, [status, cleaning, runJob]);

  const handleCleanup = useCallback(async () => {
    const job = jobRef.current;
    const { createdThreadId, createdThreadByBot, cleanupAttempted } = stateRef.current;
    if (!job || !createdThreadId || !createdThreadByBot || !job.activeToken || cleanupAttempted) {
      return;
    }
    setCleaning(true);
    setCanCleanup(false);
    addLog('Cleaning up thread...');
    try {
      await discord(job.activeToken, `/channels/${createdThreadId}`, undefined, 'DELETE');
      await removeSentHistoryForThread(createdThreadId);
      markLastLogOk();
      addLog('Thread deleted.', 'ok');
      stateRef.current.createdThreadId = '';
      stateRef.current.createdThreadByBot = false;
      stateRef.current.cleanupAttempted = true;
      // Thread (and any parts inside it) were removed, so Retry starts cleanly
      stateRef.current.nextIndex = 0;
    } catch (e) {
      stateRef.current.cleanupAttempted = true;
      addLog(classifyCleanupError(e), 'error');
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
          maxHeight: Math.round(Dimensions.get('window').height * 0.78),
        }}
      >
        <Text style={[styles.title, { marginBottom: 12 }]}>{title}</Text>

        {/* Top monospace log section */}
        <View
          style={{
            backgroundColor: colors.bg,
            borderRadius: RADIUS.field,
            borderWidth: 1,
            borderColor: colors.border,
            minHeight: 150,
            maxHeight: 260,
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
              <Text
                key={entry.id}
                style={{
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
