import { beforeEach, expect, test } from 'vitest';
import { page } from 'vitest/browser';
import { type Rows, readRows, type ScrollRowsOptions, scrollRows } from '../src/index';

beforeEach(async () => {
  await page.viewport(800, 600);
  document.body.replaceChildren();
});

const later = (run: () => void, wait = 30) => setTimeout(run, wait);
const box = (html = '') =>
  `<div id="box" style="height: 200px; overflow: auto"><ul id="list" style="margin: 0; padding: 0">${html}</ul></div>`;
const item = (i: number) => `<li style="height: 20px">Item ${i} <button>Open</button></li>`;
const items = (from: number, to: number) =>
  Array.from({ length: to - from + 1 }, (_, i) => item(from + i)).join('');

function find(selector: string): HTMLElement {
  return document.querySelector(selector) as HTMLElement;
}

function numbers(text: string): number[] {
  return [...text.matchAll(/(?:Item|Row) (\d+)/g)].map((match) => Number(match[1]));
}

function range(from: number, to: number): number[] {
  return Array.from({ length: to - from + 1 }, (_, i) => from + i);
}

/** A list that adds 20 rows each time its end is reached. */
function endless(last: number): void {
  document.body.innerHTML = box(items(1, 20));
  let count = 20;
  let loading = false;
  find('#box').addEventListener('scroll', ({ currentTarget }) => {
    const { scrollTop, clientHeight, scrollHeight } = currentTarget as HTMLElement;
    if (loading || count >= last || scrollTop + clientHeight < scrollHeight - 5) return;
    loading = true;
    find('#list').insertAdjacentHTML('beforeend', '<li id="wait" aria-hidden="true">Loading</li>');
    later(() => {
      find('#wait').remove();
      find('#list').insertAdjacentHTML('beforeend', items(count + 1, count + 20));
      count += 20;
      loading = false;
    });
  });
}

/** A list that keeps only the rows near the screen, reusing the same elements for them. */
function virtual(count: number, text = (i: number) => `Row ${i}`): void {
  document.body.innerHTML = box();
  const list = find('#list');
  list.style.cssText = `position: relative; height: ${count * 20}px; margin: 0; padding: 0`;
  const elements = Array.from({ length: 14 }, () => document.createElement('li'));
  list.append(...elements);
  const draw = () => {
    const first = Math.min(Math.floor(find('#box').scrollTop / 20), count - elements.length);
    for (let i = first; i < first + elements.length; i++) {
      const element = elements[i % elements.length] as HTMLElement;
      element.style.cssText = `position: absolute; top: ${i * 20}px; height: 20px`;
      element.textContent = text(i + 1);
      element.setAttribute('aria-posinset', `${i + 1}`);
    }
  };
  draw();
  find('#box').addEventListener('scroll', draw);
}

/** Reads a whole list: what is loaded first, then whatever scrolling brings. */
async function readAll(options: ScrollRowsOptions = {}): Promise<string> {
  const list = find('#list');
  let text = '';
  let page: Rows = readRows(list);
  for (let i = 0; i < 100 && numbers(page.text).length > 0; i++) {
    expect(page.changed).toBe(false);
    text += page.text;
    page = page.next
      ? readRows(list, { after: page.next })
      : await scrollRows(list, { timeout: 1000, ...options });
  }
  expect(page.text).toBe('No more rows loaded below.');
  return text;
}

test('a list that loads more at its end is read to the end, each row once', async () => {
  endless(100);
  const text = await readAll();
  expect(numbers(text)).toEqual(range(1, 100));
  expect(text).not.toContain('Loading');
});

test('a list that reuses its elements is read to the end, each row once', async () => {
  virtual(200);
  expect(numbers(await readAll())).toEqual(range(1, 200));
});

test('rows with repeated text are not skipped when elements are reused', async () => {
  // Three rows in four look the same, so most cannot be recognised by their text alone.
  virtual(120, (i) => `Row ${i % 4 === 0 ? i : 0}`);
  const read = numbers(await readAll());
  expect(read).toHaveLength(120);
  expect(read.filter((number) => number > 0)).toEqual(range(1, 30).map((i) => i * 4));
});

test('only the new rows are returned, with working refs', async () => {
  endless(40);
  const { text, elements, total } = await scrollRows(find('#list'));
  expect(numbers(text)).toEqual(range(21, 40));
  expect(text.split('\n')[0]).toBe('Rows 21-40 of 40:');
  expect(total).toBe(40);
  expect(elements.values().next().value).toBe(document.querySelectorAll('button')[20]);
});

test('new rows that do not fit are left for readRows', async () => {
  endless(40);
  const first = await scrollRows(find('#list'), { maxTokens: 200 });
  const rest = readRows(find('#list'), { after: first.next });
  expect([...numbers(first.text), ...numbers(rest.text)]).toEqual(range(21, 40));
});

test('older rows can be loaded at the top', async () => {
  document.body.innerHTML = box(items(21, 40));
  find('#box').scrollTop = 200;
  let loaded = false;
  find('#box').addEventListener('scroll', () => {
    if (loaded || find('#box').scrollTop > 5) return;
    loaded = true;
    later(() => find('#list').insertAdjacentHTML('afterbegin', items(1, 20)));
  });
  const { text, next, changed } = await scrollRows(find('#list'), { direction: 'up' });
  expect(numbers(text)).toEqual(range(1, 20));
  expect(text.split('\n')[0]).toBe('Rows 1-20 of 40:');
  expect({ next, changed }).toEqual({ next: undefined, changed: false });
  const end = await scrollRows(find('#list'), { direction: 'up', timeout: 100 });
  expect(end.text).toBe('No more rows loaded above.');
});

test('a virtual list can be scrolled back up', async () => {
  virtual(200);
  find('#box').scrollTop = 2000;
  await expect.poll(() => find('#list').textContent).toContain('Row 101');
  const { text } = await scrollRows(find('#list'), { direction: 'up' });
  const read = numbers(text);
  expect(read.at(-1)).toBe(100);
  expect(read).toEqual(range(read[0] as number, 100));
});

test('a page that loads more when its end comes into view works', async () => {
  document.body.innerHTML = `<ul id="list">${items(1, 60)}</ul><div id="end">End</div>`;
  const observer = new IntersectionObserver(([entry]) => {
    if (!entry?.isIntersecting) return;
    observer.disconnect();
    later(() => find('#list').insertAdjacentHTML('beforeend', items(61, 80)));
  });
  observer.observe(find('#end'));
  expect(numbers((await scrollRows(find('#list'))).text)).toEqual(range(61, 80));
});

test('it waits while rows are still arriving or the list is busy', async () => {
  document.body.innerHTML = box(items(1, 20));
  const list = find('#list');
  list.setAttribute('aria-busy', 'true');
  later(() => list.insertAdjacentHTML('beforeend', items(21, 22)), 20);
  later(() => {
    list.insertAdjacentHTML('beforeend', items(23, 24));
    list.removeAttribute('aria-busy');
  }, 250);
  expect(numbers((await scrollRows(list)).text)).toEqual(range(21, 24));
});

test('a jump that leaves no known rows says some may be missed', async () => {
  document.body.innerHTML = box(items(1, 20));
  later(() => {
    find('#list').innerHTML = items(101, 120);
  });
  const { text, changed } = await scrollRows(find('#list'));
  expect(text).toContain('may have been missed');
  expect(changed).toBe(true);
  expect(numbers(text)).toEqual(range(101, 120));
});

test('an empty list can load its first rows', async () => {
  document.body.innerHTML = box();
  later(() => {
    find('#list').innerHTML = items(1, 3);
  });
  const { text, changed } = await scrollRows(find('#list'));
  expect(numbers(text)).toEqual([1, 2, 3]);
  expect(changed).toBe(false);
});

test('lists that cannot be read are not scrolled', async () => {
  document.body.innerHTML = `<div data-indwell-secret>${box(items(1, 40))}</div>`;
  expect((await scrollRows(find('#list'))).text).toBe('This list cannot be read now.');
  expect(find('#box').scrollTop).toBe(0);
});

test('a list hidden or removed while waiting is not read', async () => {
  for (const leave of [
    () => find('#list').remove(),
    () => find('#box').setAttribute('data-indwell-secret', ''),
  ]) {
    document.body.innerHTML = box(items(1, 20));
    later(leave);
    const result = await scrollRows(find('#list'), { timeout: 300 });
    expect(result.text).toBe('This list cannot be read now.');
  }
});

test('a list that stops early says more rows should be coming', async () => {
  virtual(200);
  for (const row of document.querySelectorAll('li')) row.setAttribute('aria-setsize', '500');
  find('#box').scrollTop = 200 * 20;
  await expect.poll(() => find('#list').textContent).toContain('Row 200');
  const { text, total } = await scrollRows(find('#list'), { timeout: 100 });
  expect(total).toBe(500);
  expect(text).toBe(
    'No more rows loaded below. The app says there are 300 more, so they may still be on their way.',
  );
});
