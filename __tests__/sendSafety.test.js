import { mergeSentHistory, newNonce } from '../sendSafety';
import { discord, splitText } from '../api';

const e = (id, channel) => ({ id, channel });

test('retry replaces the partial history item', () => {
  const first = mergeSentHistory([], [e('1', 'a'), e('2', 'a')]);
  const after = mergeSentHistory(first, [e('1', 'a'), e('2', 'a'), e('3', 'a')]);
  expect(after).toHaveLength(1);
  expect(after[0].partIds).toEqual(['1', '2', '3']);
});

test('thread messages are not grouped with the parent channel', () => {
  expect(mergeSentHistory([], [e('1', 'parent'), e('2', 'thread')])).toHaveLength(2);
});

test('nonce fits Discord limit', () => {
  expect(newNonce().length).toBeLessThanOrEqual(25);
});

test('only writes are marked as possibly sent', async () => {
  global.fetch = jest.fn().mockRejectedValue(new Error('offline'));
  await expect(discord('t', '/x', { content: 'a' })).rejects.toMatchObject({ mayHaveSent: true });
  const read = await discord('t', '/x').catch((err) => err);
  expect(read.mayHaveSent).toBeUndefined();
});

test('splitting keeps emoji whole', () => {
  const text = 'a' + '😀'.repeat(3000);
  const parts = splitText(text, 2000, { boundary: 'word', label: 'none' });
  parts.forEach((p) => expect(p).not.toMatch(/[\uD800-\uDBFF]$/));
  expect(parts.join('')).toBe(text);
});
