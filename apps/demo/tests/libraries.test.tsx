import { find, outline, type Rows, readRows, scrollRows } from 'indwell';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, expect, test } from 'vitest';
import { page } from 'vitest/browser';
import {
  show,
  TanStackDivs,
  TanStackInfinite,
  TanStackTable,
  TanStackWindow,
  WindowGrid,
  WindowList,
} from './libraries';

let close = () => {};
beforeEach(() => page.viewport(800, 600));
afterEach(() => close());

async function open(node: ReactNode): Promise<Element> {
  close = show(node);
  await expect.poll(() => document.body.textContent).toContain('Invoice 7');
  return document.querySelector('#list') as Element;
}

function invoices(text: string): number[] {
  return [...text.matchAll(/Invoice (\d+)/g)].map((match) => Number(match[1]));
}

function upTo(count: number): number[] {
  return Array.from({ length: count }, (_, i) => i + 1);
}

/** Reads what is loaded, then scrolls until nothing new comes. */
async function readAll(list: Element): Promise<{ read: number[]; end: Rows }> {
  const read: number[] = [];
  let rows = readRows(list);
  while (invoices(rows.text).length > 0) {
    expect(rows.changed).toBe(false);
    read.push(...invoices(rows.text));
    rows = rows.next
      ? readRows(list, { after: rows.next })
      : await scrollRows(list, { timeout: 1000 });
  }
  return { read, end: rows };
}

const lists: Array<[name: string, node: ReactNode, count: number, knowsTotal: boolean]> = [
  ['TanStack Virtual, plain divs', <TanStackDivs key="a" count={100} />, 100, false],
  ['TanStack Virtual, sticky header', <TanStackDivs key="b" count={100} header />, 100, false],
  ['TanStack Virtual, table', <TanStackTable key="c" count={100} />, 100, true],
  ['TanStack Virtual, loads more', <TanStackInfinite key="d" last={80} />, 80, false],
  ['TanStack Virtual, whole page', <TanStackWindow key="e" count={100} />, 100, false],
  ['react-window list', <WindowList key="f" count={100} />, 100, true],
  ['react-window list, plain rows', <WindowList key="g" count={100} plain />, 100, false],
  ['react-window grid', <WindowGrid key="h" count={100} />, 100, true],
];

test.each(lists)('%s: every row is read once', async (_name, node, count) => {
  const list = await open(node);
  const { read, end } = await readAll(list);
  expect(read).toEqual(upTo(count));
  expect(end.text).toBe('No more rows loaded below.');
});

test.each(lists)('%s: the outline leads to the list', async (_name, node, count, knowsTotal) => {
  await open(node);
  const { text, elements } = outline();
  const ref = /(?:rows|scroll box).*\[(e\d+)\]/.exec(text)?.[1] as string;
  const rows = readRows(elements.get(ref) as Element);
  expect(invoices(rows.text)[0]).toBe(1);
  if (!knowsTotal) return;
  expect(text).toContain(`${count} in total`);
  expect(rows.total).toBe(count);
  expect(rows.text).toMatch(new RegExp(`^Rows 1-\\d+ of ${count}:`));
});

test.each(lists)('%s: loaded rows can be found', async (_name, node) => {
  await open(node);
  expect(invoices(find('invoice 7').text)[0]).toBe(7);
  expect(find('invoice 90').total).toBe(0);
});

test('row numbers stay right after scrolling', async () => {
  const list = await open(<WindowList count={5000} />);
  const loaded = readRows(list).text;
  const last = invoices(loaded).at(-1) as number;
  expect(loaded).toContain(`(${5000 - last} more not loaded`);
  const { text, elements, total } = await scrollRows(list);
  expect(text).toContain(`Rows ${last + 1}-`);
  expect(total).toBe(5000);
  expect(elements.values().next().value?.parentElement?.textContent).toContain(
    `Invoice ${last + 1} `,
  );
  expect(readRows(list, { from: 4000 }).text).toContain('Row 4000 is not loaded');
  expect(invoices(readRows(list, { from: last + 2 }).text)[0]).toBe(last + 2);
});

test('a React app is not mistaken for one big button', async () => {
  await open(
    <main>
      <p>Invoice 7</p>
      {/* biome-ignore lint/a11y: plain clickable elements are what this checks. */}
      <div onClick={() => {}}>Open menu</div>
    </main>,
  );
  expect(outline().text).toMatch(
    /^- main:\n {2}- Invoice 7\n {2}- clickable "Open menu" \[e\d+\]$/,
  );
});
