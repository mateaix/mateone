import { describe, expect, it } from 'vitest';
import { computeJsonFoldRanges, tokenizeJsonLine } from '../JsonSyntaxHighlighter';

describe('JsonSyntaxHighlighter tokenizer', () => {
  it('classifies keys, escaped strings containing colons, numbers, booleans, null, and punctuation', () => {
    const tokens = tokenizeJsonLine('  "url": "https://example.com:8080/a\\"b",');
    expect(tokens.filter((t) => t.kind !== 'plain')).toEqual([
      { kind: 'key', text: '"url"' },
      { kind: 'punctuation', text: ':' },
      { kind: 'string', text: '"https://example.com:8080/a\\"b"' },
      { kind: 'punctuation', text: ',' },
    ]);

    expect(tokenizeJsonLine('  "price": -19.95e+2,').find((t) => t.kind === 'number')).toEqual({
      kind: 'number',
      text: '-19.95e+2',
    });

    expect(tokenizeJsonLine('  "ok": true,').find((t) => t.kind === 'boolean')).toEqual({
      kind: 'boolean',
      text: 'true',
    });

    expect(tokenizeJsonLine('  "empty": false,').find((t) => t.kind === 'boolean')).toEqual({
      kind: 'boolean',
      text: 'false',
    });

    expect(tokenizeJsonLine('  "err": null').find((t) => t.kind === 'null')).toEqual({
      kind: 'null',
      text: 'null',
    });
  });

  it('does not misclassify string values containing colons inside arrays as keys', () => {
    const tokens = tokenizeJsonLine('    "time:12:30",');
    expect(tokens.filter((t) => t.kind !== 'plain')).toEqual([
      { kind: 'string', text: '"time:12:30"' },
      { kind: 'punctuation', text: ',' },
    ]);
  });

  it('computes accurate fold ranges for nested objects and arrays while skipping empty brackets', () => {
    const sample = [
      '{',
      '  "items": [',
      '    {',
      '      "id": 1,',
      '      "empty": {}',
      '    }',
      '  ],',
      '  "tags": []',
      '}',
    ];
    const ranges = computeJsonFoldRanges(sample);
    expect(ranges.get(0)).toBe(8);
    expect(ranges.get(1)).toBe(6);
    expect(ranges.get(2)).toBe(5);
    expect(ranges.has(4)).toBe(false);
    expect(ranges.has(7)).toBe(false);
  });
});
