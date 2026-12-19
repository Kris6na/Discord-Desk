import {
  parseMessageRef,
  splitText,
  buildMessage,
  buildMessages,
  editBody,
  check,
  checkParts,
} from '../messageBuilder';

describe('parseMessageRef', () => {
  test('parses standard Discord message links', () => {
    const ref = parseMessageRef(
      'https://discord.com/channels/123456789012345678/234567890123456789/345678901234567890'
    );
    expect(ref).toEqual({
      guildId: '123456789012345678',
      channelId: '234567890123456789',
      messageId: '345678901234567890',
      isLink: true,
    });
  });

  test('parses DM (@me) links and bare snowflake IDs', () => {
    expect(
      parseMessageRef('https://discordapp.com/channels/@me/234567890123456789/345678901234567890')
    ).toEqual({
      guildId: '',
      channelId: '234567890123456789',
      messageId: '345678901234567890',
      isLink: true,
    });
    expect(parseMessageRef('345678901234567890')).toEqual({
      guildId: '',
      channelId: '',
      messageId: '345678901234567890',
      isLink: false,
    });
  });

  test('returns null for invalid references', () => {
    expect(parseMessageRef('')).toBeNull();
    expect(parseMessageRef('https://example.com/123')).toBeNull();
    expect(parseMessageRef('12345')).toBeNull();
  });
});

describe('splitText', () => {
  test('returns single chunk when within maxLen', () => {
    expect(splitText('Hello world', 2000)).toEqual(['Hello world']);
  });

  test('splits along paragraph boundaries and adds part indicators when requested', () => {
    const paraA = 'A'.repeat(180);
    const paraB = 'B'.repeat(180);
    const parts = splitText(`${paraA}\n\n${paraB}`, 250, {
      boundary: 'paragraph',
      label: 'short',
    });
    expect(parts.length).toBe(2);
    expect(parts[0]).toContain('*(1/2)*');
    expect(parts[1]).toContain('*(2/2)*');
    expect(parts.every((p) => p.length <= 250)).toBe(true);
  });

  test('closes and re-opens markdown code fences across split chunks', () => {
    const body = '```js\n' + 'const x = 1;\n'.repeat(30) + '```';
    const parts = splitText(body, 260, { boundary: 'line', label: 'none' });
    expect(parts.length).toBeGreaterThan(1);
    expect(parts[0].endsWith('\n```')).toBe(true);
    expect(parts[1].startsWith('```js\n')).toBe(true);
  });
});

describe('buildMessages & checkParts', () => {
  test('validates empty plain messages vs messages with attachments', () => {
    const empty = buildMessage('Plain', { body: '' }, false, []);
    expect(check(empty, [])).toBe('Write a message or attach a file.');

    const files = [{ id: '1', name: 'photo.png', uri: 'file:///photo.png' }];
    const withFile = buildMessage('Plain', { body: '' }, false, files);
    expect(check(withFile, files)).toBe('');
  });

  test('assigns attachment:// references to the part that uses them in Components V2', () => {
    const files = [{ id: '1', name: 'hero.png', uri: 'file:///hero.png', isImage: true }];
    const parts = buildMessages(
      'Components',
      {
        blocks: [
          { kind: 'Text', text: 'Hello' },
          { kind: 'Gallery', images: 'attachment://hero.png' },
        ],
      },
      false,
      files,
      { enabled: true, boundary: 'paragraph', label: 'none' }
    );
    expect(parts).toHaveLength(1);
    expect(parts[0].files).toHaveLength(1);
    expect(checkParts(parts)).toBe('');
  });

  test('flags unreferenced attachments in Components V2', () => {
    const files = [{ id: '1', name: 'unused.png', uri: 'file:///unused.png', isImage: true }];
    const msg = buildMessage(
      'Components',
      { blocks: [{ kind: 'Text', text: 'Hello' }] },
      false,
      files
    );
    expect(check(msg, files)).toContain("isn’t used by any block");
  });

  test('editBody preserves kept attachments and flags', () => {
    const msg = buildMessage('Plain', { body: 'Updated', silent: true, noPreview: true }, false);
    const body = editBody(msg, ['att-1'], true);
    expect(body.content).toBe('Updated');
    expect(body.flags).toBe(4); // silent (4096) cannot be edited, noPreview (4) is preserved
    expect(body.attachments).toEqual([{ id: 'att-1' }]);
  });
});
