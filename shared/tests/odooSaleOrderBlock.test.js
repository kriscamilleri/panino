import { describe, expect, it } from 'vitest';
import {
  buildBlockMarkdown,
  findBlocks,
  insertBlock,
  replaceBlock,
} from '../odooSaleOrderBlock.js';
import { BUILT_IN_LAYOUTS, layoutFields, parseLayout } from '../odooSaleOrderLayout.js';

describe('odooSaleOrderBlock & odooSaleOrderLayout', () => {
  const sampleSnapshot = {
    order: { id: 42, name: 'S00042', url: 'https://odoo.example.com/odoo/sales/42' },
    fields: [{ name: 'partner_id', label: 'Customer', cell: { type: 'text', value: 'Acme Corp' } }],
    columns: [{ name: 'name', label: 'Description', type: 'text' }],
    lines: [{ kind: 'line', cells: [{ type: 'text', value: 'Panino Pro' }] }],
    truncated: false,
  };

  it('validates built-in layouts and extracts requested fields', () => {
    for (const layout of BUILT_IN_LAYOUTS) {
      expect(parseLayout(layout.body).ok).toBe(true);
    }
    const extracted = layoutFields(BUILT_IN_LAYOUTS[0].body);
    expect(extracted.fields).toContain('partner_id');
    expect(extracted.columns).toContain('price_subtotal');
  });

  it('builds, inserts, finds, and replaces a sales order block cleanly', () => {
    const md = buildBlockMarkdown(sampleSnapshot, { now: new Date('2026-12-26T12:00:00Z'), locale: 'en-US', timeZone: 'UTC' });
    const inserted = insertBlock({ value: '# Proposal\n', selectionStart: 10, selectionEnd: 10 }, md);
    const found = findBlocks(inserted.value);
    expect(found).toHaveLength(1);
    expect(found[0].closed).toBe(true);
    expect(found[0].config?.id).toBe(42);

    const updatedSnapshot = {
      ...sampleSnapshot,
      fields: [{ name: 'partner_id', label: 'Customer', cell: { type: 'text', value: 'Beta LLC' } }],
    };
    const nextMd = buildBlockMarkdown(updatedSnapshot, { now: new Date('2026-12-26T13:00:00Z'), locale: 'en-US', timeZone: 'UTC' });
    const replaced = replaceBlock(inserted, found[0], nextMd);
    expect(replaced?.value).toContain('Beta LLC');
    expect(replaced?.value).not.toContain('Acme Corp');
  });
});
