import { errorFlags, linkError, linkRule } from '../errors';

describe('errorFlags', () => {
  test.each([
    ['403: Missing Permissions', 'isPerm'],
    ['404: Unknown Message', 'isDeleted'],
    ['401: Unauthorized', 'isAuth'],
    ['429: Discord rate limit exceeded. Try again shortly.', 'isRateLimit'],
    ['Discord took too long to respond. Check the channel before retrying.', 'isTimeout'],
    ['Could not reach Discord. Check your internet connection.', 'isOffline'],
  ])('%s', (message, flag) => {
    expect(errorFlags(new Error(message))[flag]).toBe(true);
  });
});

describe('linkError', () => {
  test('keeps messages written for the person', () => {
    expect(linkError(linkRule('This message already has a thread.'))).toBe(
      'This message already has a thread.'
    );
  });

  test('shows how long to wait after a rate limit', () => {
    const err = Object.assign(new Error('429: rate limit'), { waitSeconds: 5 });
    expect(linkError(err)).toContain('in 5 seconds');
  });

  test('suggests another bot that is in the server', () => {
    const bots = [{ id: 'b', name: 'Helper', servers: [{ id: 'g' }] }];
    const text = linkError(new Error('403: Missing Access'), { guildId: 'g', bots, botId: 'a' });
    expect(text).toContain('Try switching to Helper.');
  });
});
