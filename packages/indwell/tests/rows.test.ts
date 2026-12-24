import { beforeEach, expect, test } from 'vitest';
import { page } from 'vitest/browser';
import { outline, type ReadRowsOptions, readRows } from '../src/index';

beforeEach(async () => {
  await page.viewport(800, 600);
  document.body.replaceChildren();
});

function list(selector = '#list'): Element {
  return document.querySelector(selector) as Element;
}

/** The lines read from #list in some HTML, with refs numbered from 1 so they can be compared. */
function read(html: string, options?: ReadRowsOptions): string[] {
  document.body.innerHTML = html;
  let count = 0;
  return readRows(list(), options)
    .text.replace(/\[e\d+\]/g, () => `[e${++count}]`)
    .split('\n');
}

function table(rows: number): string {
  const row = (i: number) => `<tr><td>Invoice ${i}</td><td><button>Edit</button></td></tr>`;
  return `<table id="list"><thead><tr><th>Name</th><th>Action</th></tr></thead>
    <tbody>${Array.from({ length: rows }, (_, i) => row(i + 1)).join('')}</tbody></table>`;
}

test('every row is read exactly once, in order, without scrolling', () => {
  document.body.innerHTML = table(300);
  const seen: string[] = [];
  let after: string | undefined;
  let pages = 0;
  do {
    const { text, next, total, changed } = readRows(list(), { after, maxTokens: 500 });
    expect(changed).toBe(false);
    expect(total).toBe(300);
    expect(text.length).toBeLessThanOrEqual(1250);
    expect(text).toContain('- Header: Name | Action');
    seen.push(...(text.match(/Invoice \d+/g) ?? []));
    after = next;
    pages++;
  } while (after);
  expect(seen).toEqual(Array.from({ length: 300 }, (_, i) => `Invoice ${i + 1}`));
  expect(pages).toBeGreaterThan(3);
  expect(scrollY).toBe(0);
});

test('a page says which rows it has and where the next one starts', () => {
  document.body.innerHTML = table(300);
  const { text, next } = readRows(list(), { from: 100, maxTokens: 200 });
  const lines = text.split('\n');
  const last = Number(/-(\d+) of 300:$/.exec(lines[0] as string)?.[1]);
  expect(last).toBeGreaterThan(100);
  expect(lines.at(-1)).toBe(`(${300 - last} more, after ${next})`);
  expect(readRows(list(), { after: next }).text).toContain(`Invoice ${last + 1} |`);
});

test('refs lead to the buttons in the right rows', () => {
  document.body.innerHTML = table(300);
  const { elements } = readRows(list(), { from: 250 });
  const first = elements.values().next().value;
  expect(first?.closest('tr')?.textContent).toContain('Invoice 250');
});

test('the outline gives a ref for reading the rows it leaves out', () => {
  document.body.innerHTML = table(300);
  const { text, elements } = outline();
  const ref = /more rows below\) \[(e\d+)\]/.exec(text)?.[1] as string;
  expect(elements.get(ref)).toBe(list());
  expect(outline().text).toContain(`[${ref}]`);

  // The same when rows are on screen but do not fit.
  const small = outline({ maxTokens: 100 });
  expect(small.text).toContain(`rows are left out of [${ref}]`);
  expect(small.text.length).toBeLessThanOrEqual(250);
  expect(small.elements.get(ref)).toBe(list());
});

test('lists made from roles are counted and read', () => {
  const rows = Array.from(
    { length: 100 },
    (_, i) => `<div role="row"><i role="cell">R${i}</i></div>`,
  );
  document.body.innerHTML = `<div role="grid" id="list">
    <div role="row"><b role="columnheader">Name</b></div>${rows.join('')}</div>`;
  expect(outline().text).toMatch(/more rows below\) \[e\d+\]/);
  expect(readRows(list(), { from: 100 }).text).toBe('Row 100 of 100:\n- Header: Name\n- R99');
});

test('nested items are rows of their own, except inside a table row', () => {
  expect(read('<ul id="list"><li>A<ul><li>B</li></ul></li><li>C</li></ul>')).toEqual([
    'Rows 1-3 of 3:',
    '- A',
    '- B',
    '- C',
  ]);
  expect(read('<table id="list"><tr><td>A<ul><li>B</li></ul></td></tr></table>')).toEqual([
    'Row 1 of 1:',
    '- A | B',
  ]);
});

test('hidden rows are not read or counted', () => {
  const html = `<ul id="list"><li hidden>One</li><li aria-hidden="true">Two</li><li>Three</li>
    <div style="display: none"><li>Four</li></div></ul>`;
  expect(read(html)).toEqual(['Row 1 of 1:', '- Three']);
});

test('secrets are never read', () => {
  const html = `<ul id="list"><li>Key <input type="password" value="s3cret"></li>
    <li data-indwell-secret>s3cret</li><li>Token <b data-indwell-secret>s3cret</b></li>
    <div data-indwell-secret><li>s3cret</li></div></ul>`;
  expect(read(html)).toEqual([
    'Rows 1-3 of 3:',
    '- Key | textbox = [secret] [e1]',
    '- [secret]',
    '- Token | [secret]',
  ]);
  for (const attribute of ['data-indwell-secret', 'aria-hidden="true"']) {
    const lines = read(`<div ${attribute}><ul id="list"><li>s3cret</li></ul></div>`);
    expect(lines).toEqual(['This list cannot be read now.']);
  }
});

test('a list inside a secret shadow host is not read', () => {
  document.body.innerHTML = '<div id="host" data-indwell-secret></div>';
  const root = list('#host').attachShadow({ mode: 'open' });
  root.innerHTML = '<ul><li>s3cret</li></ul>';
  expect(readRows(root.querySelector('ul') as Element).total).toBe(0);
});

test('a list behind a modal dialog, or no longer on the page, is not read', () => {
  document.body.innerHTML = '<ul id="list"><li>A</li></ul><dialog><ol><li>B</li></ol></dialog>';
  const behind = list();
  document.querySelector('dialog')?.showModal();
  expect(readRows(behind).text).toBe('This list cannot be read now.');
  expect(readRows(list('ol')).text).toBe('Row 1 of 1:\n- B');
  document.body.replaceChildren();
  expect(readRows(behind).text).toBe('This list cannot be read now.');
});

test('rows in shadow DOM and slots are read', () => {
  document.body.innerHTML = '<div id="list"><li>Slotted</li></div>';
  list().attachShadow({ mode: 'open' }).innerHTML = '<li>Inside</li><slot></slot>';
  expect(readRows(list()).text).toBe('Rows 1-2 of 2:\n- Inside\n- Slotted');
});

test('a row too long for a page is cut, so reading always moves on', () => {
  const html = `<ul id="list"><li>${'long '.repeat(500)}<button>Edit</button></li><li>B</li></ul>`;
  document.body.innerHTML = html;
  const first = readRows(list(), { maxTokens: 100 });
  expect(first.text.length).toBeLessThanOrEqual(250);
  expect(first.text).toContain('…');
  expect(first.elements.size).toBe(0);
  expect(readRows(list(), { after: first.next }).text).toBe('Row 2 of 2:\n- B');
});

test('starting points outside the list are handled', () => {
  document.body.innerHTML = '<ul id="list"><li>A</li></ul><p id="none">Text</p>';
  expect(readRows(list(), { from: 5 })).toMatchObject({
    text: 'No row 5. The last row is 1.',
    next: undefined,
  });
  for (const from of [0, -3, Number.NaN]) {
    expect(readRows(list(), { from }).text).toBe('Row 1 of 1:\n- A');
  }
  expect(readRows(list('#none')).text).toBe('No rows.');
});

/** Reads the first page of a table and returns the mark for the next one and its last row's number. */
function firstPage(): { after: string; last: number } {
  const { text, next } = readRows(list(), { maxTokens: 300 });
  return { after: next as string, last: Number(/-(\d+) of/.exec(text)?.[1]) };
}

function invoices(text: string): number[] {
  return [...text.matchAll(/Invoice (\d+) /g)].map((match) => Number(match[1]));
}

const changedNotice = 'The list changed since the last page';

test('rows added above do not repeat rows, and are reported', () => {
  document.body.innerHTML = table(100);
  const { after, last } = firstPage();
  list('tbody').insertAdjacentHTML('afterbegin', '<tr><td>New</td></tr><tr><td>New</td></tr>');
  const { text, changed } = readRows(list(), { after });
  expect(invoices(text)[0]).toBe(last + 1);
  expect(text).toContain(`Rows ${last + 3}-`);
  expect(text).toContain(changedNotice);
  expect(changed).toBe(true);
});

test('rows removed above do not skip rows, even when the last row read is one of them', () => {
  document.body.innerHTML = table(100);
  const { after, last } = firstPage();
  const rows = [...document.querySelectorAll('tbody tr')];
  for (const index of [0, 1, last - 2, last - 1]) rows[index]?.remove();
  const { text, changed } = readRows(list(), { after });
  expect(invoices(text)[0]).toBe(last + 1);
  expect(changed).toBe(true);
});

test('rows added or removed further down are simply read', () => {
  document.body.innerHTML = table(100);
  const { after, last } = firstPage();
  document.querySelectorAll('tbody tr')[last]?.remove();
  const { text, changed } = readRows(list(), { after });
  expect(invoices(text)[0]).toBe(last + 2);
  expect(changed).toBe(false);
});

test('a list drawn again with new elements carries on', () => {
  document.body.innerHTML = table(100);
  const { after, last } = firstPage();
  const body = list('tbody');
  body.innerHTML = `${body.innerHTML}`;
  const same = readRows(list(), { after });
  expect(invoices(same.text)[0]).toBe(last + 1);
  expect(same.changed).toBe(false);

  body.innerHTML = `<tr><td>New</td></tr>${body.innerHTML}`;
  const moved = readRows(list(), { after });
  expect(invoices(moved.text)[0]).toBe(last + 1);
  expect(moved.changed).toBe(true);
});

test('row elements reused for other rows are not mistaken for the rows read', () => {
  document.body.innerHTML = table(100);
  const { after, last } = firstPage();
  const show = (offset: number) => {
    document.querySelectorAll('tbody tr').forEach((row, index) => {
      (row.firstElementChild as Element).textContent = `Invoice ${index + 1 + offset}`;
    });
  };
  // Every element now shows the row two further on, so carrying on by element would skip two.
  show(2);
  const { text, changed } = readRows(list(), { after });
  expect(invoices(text)[0]).toBe(last + 1);
  expect(changed).toBe(true);

  show(1000);
  const gone = readRows(list(), { after });
  expect(gone).toMatchObject({ changed: true, next: undefined, total: 100 });
  expect(gone.text).toContain(`or from row ${last + 1} to carry on by number`);
});

test('an edited last row is read again instead of guessing', () => {
  document.body.innerHTML = table(100);
  const { after, last } = firstPage();
  const row = document.querySelectorAll('tbody tr')[last - 1];
  (row?.firstElementChild as Element).textContent = `Invoice ${last} paid`;
  expect(invoices(readRows(list(), { after }).text)[0]).toBe(last);
});

test('rows with the same text are told apart by their elements', () => {
  const rows = Array.from({ length: 60 }, () => '<li>Payroll<button>Edit</button></li>').join('');
  document.body.innerHTML = `<ul id="list">${rows}</ul>`;
  const { after, last } = firstPage();
  list().insertAdjacentHTML('afterbegin', '<li>New</li>');
  expect(readRows(list(), { after }).text).toContain(`Rows ${last + 2}-61 of 61:`);
});

test('a place from another list, or a made-up one, is refused', () => {
  document.body.innerHTML = `${table(100)}<ul id="other"><li>A</li></ul>`;
  const { after } = firstPage();
  expect(readRows(list('#other'), { after }).text).toContain('Unknown place');
  expect(readRows(list(), { after: 'r0' }).text).toContain('Unknown place');
});

test('a changed page still fits its size', () => {
  document.body.innerHTML = table(100);
  const { after } = firstPage();
  list('tbody tr').remove();
  const { text } = readRows(list(), { after, maxTokens: 200 });
  expect(text).toContain(changedNotice);
  expect(text.length).toBeLessThanOrEqual(500);
});

test('reading one page many times does not lose the place on another', () => {
  document.body.innerHTML = table(100);
  const { after, last } = firstPage();
  for (let i = 0; i < 50; i++) readRows(list(), { from: 50 });
  expect(firstPage().after).toBe(after);
  expect(invoices(readRows(list(), { after }).text)[0]).toBe(last + 1);
});

/** Part of a longer table, numbered the way ARIA asks: the header is row 1. */
function part(
  first: number,
  count: number,
  rowCount: number,
  header = ' aria-rowindex="1"',
): string {
  const rows = Array.from({ length: count }, (_, i) => {
    return `<tr aria-rowindex="${first + i + 1}"><td>Invoice ${first + i} </td></tr>`;
  });
  return `<table id="list" aria-rowcount="${rowCount}"><thead><tr${header}><th>Name</th></tr></thead>
    <tbody>${rows.join('')}</tbody></table>`;
}

test("the app's own total and row numbers are used", () => {
  document.body.innerHTML = part(101, 3, 1001);
  expect(readRows(list())).toMatchObject({ total: 1000, loaded: 3 });
  expect(readRows(list()).text.split('\n')).toEqual([
    'Rows 101-103 of 1000:',
    '- Header: Name',
    '- Invoice 101',
    '- Invoice 102',
    '- Invoice 103',
    '(897 more not loaded, scroll to load them)',
  ]);
  expect(readRows(list(), { from: 103 }).text).toContain('Row 103 of 1000:');
  expect(readRows(list(), { from: 50 }).text).toBe(
    'Row 50 is not loaded. Rows 101-103 are. Scroll to load more.',
  );
  expect(readRows(list(), { from: 2000 }).text).toBe('No row 2000. The last row is 1000.');
  expect(outline().text).toContain('(rows: 1000 in total) [e');
});

test('an unknown or wrong total falls back to the rows on the page', () => {
  for (const rowCount of [-1, 0, 2, Number.NaN]) {
    document.body.innerHTML = part(1, 3, rowCount);
    expect(readRows(list())).toMatchObject({ total: 3, loaded: 3 });
    expect(outline().text).not.toContain('in total');
  }
});

test('a complete table with a count but no row numbers is not reported as partly loaded', () => {
  document.body.innerHTML = table(5).replace('<table', '<table aria-rowcount="6"');
  expect(readRows(list()).text).toContain('Rows 1-5 of 5:');
  expect(readRows(list()).text).not.toContain('not loaded');
  expect(outline().text).not.toContain('in total');
});

test('rows made of plain elements are read, with anything pinned above them as a header', () => {
  const rows = Array.from({ length: 30 }, (_, i) => `<div>R${i} <button>Edit</button></div>`);
  const lines = read(`<div id="list"><div>Name</div><div><div>${rows.join('')}</div></div></div>`);
  expect(lines.slice(0, 3)).toEqual([
    'Rows 1-30 of 30:',
    '- Header: Name',
    '- R0 | button "Edit" [e1]',
  ]);
});

test('secrets in plain elements are not read', () => {
  const row = '<p style="margin: 0">s3cret</p>';
  const html = `<div id="list"><div data-indwell-secret>${row.repeat(30)}</div></div>`;
  expect(read(html)).toEqual(['No rows.']);
  const mixed = `<div id="list"><p>A</p><p data-indwell-secret>s3cret</p></div>`;
  expect(read(mixed)).toEqual(['Rows 1-2 of 2:', '- A', '- [secret]']);
});
