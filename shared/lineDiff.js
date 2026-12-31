import { diffComm } from 'node-diff3';
import { normalizeContent } from './contentMerge.js';

/**
 * Pure two-way line diff returning flat `{ type, prefix, text }` items
 * for Revision Compare and Conflict Resolution views on iOS & shared tooling.
 *
 * @param {string | null | undefined} oldText
 * @param {string | null | undefined} newText
 * @returns {{ type: 'added' | 'removed' | 'unchanged', prefix: string, text: string }[]}
 */
export function buildLineDiff(oldText, newText) {
  const a = normalizeContent(oldText);
  const b = normalizeContent(newText);
  if (a === '' && b === '') return [];
  const aLines = a === '' ? [] : a.split('\n');
  const bLines = b === '' ? [] : b.split('\n');

  const chunks = diffComm(aLines, bLines);
  const items = [];
  for (const chunk of chunks) {
    if (Array.isArray(chunk.common)) {
      for (const line of chunk.common) {
        items.push({ type: 'unchanged', prefix: ' ', text: line });
      }
      continue;
    }
    if (Array.isArray(chunk.buffer1)) {
      for (const line of chunk.buffer1) {
        items.push({ type: 'removed', prefix: '-', text: line });
      }
    }
    if (Array.isArray(chunk.buffer2)) {
      for (const line of chunk.buffer2) {
        items.push({ type: 'added', prefix: '+', text: line });
      }
    }
  }
  return items;
}
