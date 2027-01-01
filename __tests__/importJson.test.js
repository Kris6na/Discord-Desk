import { MAX_SAVED, mergeSaved, parseJsonLenient, toSavedItems } from '../importJson';

describe('parseJsonLenient', () => {
  test('leaves valid JSON alone', () => {
    expect(parseJsonLenient('{"content":"a,}{"}')).toEqual({ value: { content: 'a,}{' }, fixes: [] });
  });

  test('fixes missing outer brackets, extra commas and line breaks', () => {
    expect(parseJsonLenient('{"content":""},\n{"content":"a\nb",},').value).toEqual([
      { content: '' },
      { content: 'a\nb' },
    ]);
    expect(parseJsonLenient('[{"a":1} {"a":2}]').value).toHaveLength(2);
  });

  test('does not guess at cut-off files', () => {
    expect(() => parseJsonLenient('{"content":"abc')).toThrow(SyntaxError);
    expect(() => parseJsonLenient('[{"a":1}')).toThrow(SyntaxError);
  });
});

describe('saved import', () => {
  test('converts Discord messages and skips empty ones', () => {
    const res = toSavedItems([{ content: '' }, { embeds: [{ title: 'Show' }] }]);
    expect(res.skipped).toBe(1);
    expect(res.items).toHaveLength(1);
    expect(res.items[0]).toMatchObject({ title: 'Show', type: 'Embed' });
  });

  test('keeps the limit and reports what was dropped', () => {
    const make = (n, p) => Array.from({ length: n }, (_, i) => ({ id: `${p}${i}` }));
    const res = mergeSaved(make(60, 'old'), make(69, 'new'));
    expect(res.next).toHaveLength(MAX_SAVED);
    expect(res).toMatchObject({ added: 69, notAdded: 0, removed: 29 });
  });
});
