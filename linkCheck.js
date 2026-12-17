// Message link checks run only when the person asks for one
import { useState, useRef } from 'react';
import { View, Text } from 'react-native';
import { discord, parseMessageRef } from './api';
import { useTheme, Button } from './ui';
import { linkError, linkRule, BAD_LINK, NO_TOKEN } from './errors';

// One read from Discord that reports a rate limit instead of retrying
export const readDiscord = (token, path) =>
  discord(token, path, undefined, undefined, undefined, { noRetry: true });

export function parseLink(raw) {
  const ref = parseMessageRef(raw);
  if (!ref?.isLink || !ref.channelId || !ref.messageId) throw linkRule(BAD_LINK);
  return ref;
}

export function requireToken(token) {
  if (!String(token || '').trim()) throw linkRule(NO_TOKEN);
}

// A result belongs to one key (link and bot), so changing either clears it
export function useLinkCheck(key, run, context) {
  const [result, setResult] = useState({ key: '' });
  const latest = useRef('');
  latest.current = key;

  const confirm = async () => {
    if (!key) return;
    setResult({ key, status: 'checking' });
    try {
      const data = await run();
      if (latest.current === key) setResult({ key, status: 'ok', data });
    } catch (e) {
      if (latest.current === key) {
        setResult({ key, status: 'error', error: linkError(e, context) });
      }
    }
  };

  const current = key && result.key === key ? result : { status: 'idle' };
  return { status: current.status, error: current.error || '', data: current.data, confirm };
}

export function LinkStatus({ status, error }) {
  const { colors, styles } = useTheme();
  if (status === 'checking') {
    return <Text style={[styles.muted, { marginBottom: 8 }]}>Checking link…</Text>;
  }
  if (!error) return null;
  return <Text style={[styles.small, { color: colors.dangerText, marginBottom: 8 }]}>{error}</Text>;
}

export function LinkConfirm({ status, error, onConfirm }) {
  return (
    <View style={{ marginTop: 8 }}>
      <LinkStatus status={status} error={error} />
      <Button
        compact
        quiet
        icon="check"
        title={status === 'ok' ? 'Confirmed' : 'Confirm'}
        disabled={status === 'checking' || status === 'ok'}
        onPress={onConfirm}
        style={{ marginBottom: 8 }}
      />
    </View>
  );
}
