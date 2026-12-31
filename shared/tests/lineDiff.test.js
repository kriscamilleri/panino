import { describe, expect, it } from 'vitest';
import { buildLineDiff } from '../lineDiff.js';

describe('lineDiff', () => {
  it('produces added, removed, and unchanged line items', () => {
    const items = buildLineDiff('a\nb\nc', 'a\nx\nc\nd');
    expect(items).toEqual([
      { type: 'unchanged', prefix: ' ', text: 'a' },
      { type: 'removed', prefix: '-', text: 'b' },
      { type: 'added', prefix: '+', text: 'x' },
      { type: 'unchanged', prefix: ' ', text: 'c' },
      { type: 'added', prefix: '+', text: 'd' },
    ]);
  });

  it('normalizes CRLF and handles empty inputs', () => {
    expect(buildLineDiff('', '')).toEqual([]);
    expect(buildLineDiff('one\r\ntwo', 'one\ntwo')).toEqual([
      { type: 'unchanged', prefix: ' ', text: 'one' },
      { type: 'unchanged', prefix: ' ', text: 'two' },
    ]);
  });
});
