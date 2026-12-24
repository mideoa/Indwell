import { scrollRows } from 'indwell';
import { afterEach, beforeEach, expect, test } from 'vitest';
import { page } from 'vitest/browser';
import { ms, show } from './helpers';

beforeEach(() => page.viewport(1280, 800));
afterEach(() => document.body.replaceChildren());

/** The app answers at once, so this times only the waiting and reading that Indwell adds. */
test.each([50, 850])('scrolling with %i rows loaded', async (loaded) => {
  const row = (i: number) => `<li>Invoice ${i} <b>Paid</b> <button>Edit</button></li>`;
  show(`<div style="height: 400px; overflow: auto"><ul></ul></div>`);
  const list = document.querySelector('ul') as Element;
  let count = 0;
  const add = (rows: number) => {
    const html = Array.from({ length: rows }, () => row(++count));
    list.insertAdjacentHTML('beforeend', html.join(''));
  };
  add(loaded);
  list.parentElement?.addEventListener('scroll', () => add(20));

  const samples: number[] = [];
  for (let i = 0; i < 9; i++) {
    const start = performance.now();
    const { text } = await scrollRows(list);
    samples.push(performance.now() - start);
    expect(text).toContain(`Invoice ${count} `);
  }
  const middle = samples.sort((a, b) => a - b)[4] as number;
  console.log(
    `scroll with ${loaded} rows loaded: ${ms(middle)}, slowest ${ms(samples[8] as number)}`,
  );
  expect(middle).toBeLessThan(250);
});
