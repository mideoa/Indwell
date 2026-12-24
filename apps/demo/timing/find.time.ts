import { find } from 'indwell';
import { afterEach, beforeEach, expect, test } from 'vitest';
import { page } from 'vitest/browser';
import { dashboard, loose, ms, show, time } from './helpers';

beforeEach(() => page.viewport(1280, 800));
afterEach(() => document.body.replaceChildren());

const searches: Array<[name: string, html: () => string, query: string]> = [
  ['one row of 850', () => dashboard(850), 'invoice 700'],
  ['a name set by aria-label', () => dashboard(850), 'select 700'],
  ['every row of 850', () => dashboard(850), 'invoice'],
  ['nothing', () => dashboard(850), 'zebra'],
  ['one of 5,500 loose parts', () => loose(5500), 'text 5100 bold'],
];

test.each(searches)('%s', (name, html, query) => {
  show(html());
  document.body.getBoundingClientRect();
  const start = performance.now();
  const { total } = find(query);
  const first = performance.now() - start;
  const repeat = time(() => find(query));
  const elements = document.body.querySelectorAll('*').length;
  console.log(
    `find ${name}: ${elements} elements, ${total} found, first ${ms(first)}, repeat ${ms(repeat)}`,
  );
  expect(repeat).toBeLessThan(10);
});
