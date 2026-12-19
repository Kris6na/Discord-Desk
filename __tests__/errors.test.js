import { errorFlags, linkError, linkRule, collectFormErrors } from '../errors';

describe('errorFlags', () => {
  test.each([
    ['403: Missing Permissions', 'isPerm'],
    ['404: Unknown Message', 'isDeleted'],
    ['401: Unauthorized', 'isAuth'],
    ['429: Discord rate limit exceeded. Try again shortly.', 'isRateLimit'],
    ['Discord took too long to respond. Check the channel before retrying.', 'isTimeout'],
    ['Could not reach Discord. Check your internet connection.', 'isOffline'],
    ['Discord error (502)', 'isServer'],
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

describe('collectFormErrors', () => {
  test('returns empty array when form is valid', () => {
    expect(
      collectFormErrors({
        hasDestination: true,
        mode: 'Normal',
        jsonValid: false, // ignored outside JSON mode
        validationErr: '',
      })
    ).toEqual([]);
  });

  test('flags JSON syntax error only while in JSON mode', () => {
    expect(
      collectFormErrors({
        hasDestination: true,
        mode: 'JSON',
        jsonValid: false,
        validationErr: '',
      })
    ).toEqual(['Fix the JSON syntax error before continuing.']);
  });

  test('flags unapplied valid JSON edits while in JSON mode', () => {
    expect(
      collectFormErrors({
        hasDestination: true,
        mode: 'JSON',
        jsonValid: true,
        jsonDirty: true,
        validationErr: '',
      })
    ).toEqual(['Tap Apply to save your JSON changes, or Cancel to discard.']);
  });

  test('orders destination and validation errors without duplicates', () => {
    expect(
      collectFormErrors({
        hasDestination: false,
        missingDestinationText: 'Select a sender and destination channel.',
        mode: 'Normal',
        jsonValid: true,
        validationErr: 'Write a message or attach a file.',
      })
    ).toEqual([
      'Select a sender and destination channel.',
      'Write a message or attach a file.',
    ]);
  });
});
