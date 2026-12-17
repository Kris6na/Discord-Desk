import { fromMessage, parseDiscohookJson } from '../load';

describe('fromMessage', () => {
  test('parses plain messages with flags', () => {
    const res = fromMessage({ content: 'Hello', flags: 4096 | 4 });
    expect(res.type).toBe('Plain');
    expect(res.f.body).toBe('Hello');
    expect(res.f.silent).toBe(true);
    expect(res.f.noPreview).toBe(true);
  });

  test('groups multi-image embeds sharing the same URL', () => {
    const res = fromMessage({
      content: 'Gallery',
      embeds: [
        { title: 'Pics', url: 'https://example.com', image: { url: 'https://a.png' } },
        { url: 'https://example.com', image: { url: 'https://b.png' } },
      ],
    });
    expect(res.type).toBe('Embed');
    expect(res.f.embeds).toHaveLength(1);
    expect(res.f.embeds[0].images).toBe('https://a.png\nhttps://b.png');
  });

  test('parses Components V2 containers and blocks', () => {
    const res = fromMessage({
      flags: 32768,
      components: [
        {
          type: 17,
          accent_color: 0x5865f2,
          spoiler: true,
          components: [{ type: 10, content: 'Inside container' }],
        },
      ],
    });
    expect(res.type).toBe('Components');
    expect(res.f.blocks[0].kind).toBe('Container');
    expect(res.f.blocks[0].color).toBe('5865F2');
    expect(res.f.blocks[0].spoiler).toBe(true);
    expect(res.f.blocks[0].blocks[0].text).toBe('Inside container');
  });

  test('throws on unsupported interactive components', () => {
    expect(() =>
      fromMessage({
        flags: 32768,
        components: [{ type: 1, components: [{ type: 2, style: 1, label: 'Click' }] }],
      })
    ).toThrow(/can’t edit yet/);
  });
});

describe('parseDiscohookJson', () => {
  test('supports Discohook backup format, arrays, and single objects', () => {
    expect(
      parseDiscohookJson(JSON.stringify({ messages: [{ data: { content: 'A' } }] }))
    ).toEqual([{ content: 'A' }]);
    expect(parseDiscohookJson(JSON.stringify([{ content: 'B' }]))).toEqual([{ content: 'B' }]);
    expect(parseDiscohookJson(JSON.stringify({ content: 'C' }))).toEqual([{ content: 'C' }]);
  });

  test('throws descriptive error on invalid JSON', () => {
    expect(() => parseDiscohookJson('{bad json')).toThrow(/Invalid JSON format/);
  });
});
