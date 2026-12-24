import { readRows } from 'indwell';
import { afterEach, beforeEach, expect, test } from 'vitest';
import { page } from 'vitest/browser';
import { dashboard, ms, show, time } from './helpers';

beforeEach(() => page.viewport(1280, 800));
afterEach(() => document.body.replaceChildren());

test.each([
  ['first page', 1],
  ['middle page', 400],
])('%s', (name, from) => {
  show(dashboard(850));
  document.body.getBoundingClientRect();
  const table = document.querySelector('table') as Element;
  const start = performance.now();
  const { text, total } = readRows(table, { from });
  const first = performance.now() - start;
  const repeat = time(() => readRows(table, { from }));
  const count = text.match(/button "Edit"/g)?.length;
  console.log(
    `rows ${name}: ${count} of ${total} rows, ${text.length} characters, first ${ms(first)}, repeat ${ms(repeat)}`,
  );
  expect(repeat).toBeLessThan(10);
});

test('next page after a change', () => {
  show(dashboard(850));
  const table = document.querySelector('table') as Element;
  const middle = readRows(table, { from: 400 }).next;
  expect(readRows(table, { after: middle }).text).toContain('Rows ');
  const next = time(() => readRows(table, { after: middle }));
  table.querySelector('tr')?.remove();
  const changed = time(() => readRows(table, { after: middle }));
  console.log(`rows next page: unchanged ${ms(next)}, after a removed row ${ms(changed)}`);
  expect(readRows(table, { after: middle }).changed).toBe(true);
  expect(changed).toBeLessThan(10);
});
