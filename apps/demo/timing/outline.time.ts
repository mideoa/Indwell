import { outline } from 'indwell';
import { afterEach, beforeEach, expect, test } from 'vitest';
import { page } from 'vitest/browser';
import { openDemo } from '../tests/page';

beforeEach(() => page.viewport(1280, 800));
afterEach(() => document.body.replaceChildren());

/** A dashboard like the one in the plan's measurements, with about 13 elements in each row. */
function dashboard(rows: number): string {
  const row = (i: number) => `<tr><td><input type="checkbox" aria-label="Select ${i}"></td>
    <td><a href="#${i}">Invoice ${i}</a></td><td><span>Customer ${i}</span></td>
    <td><b>$${i}.00</b></td><td><span>Paid</span></td><td><button>Edit</button></td></tr>`;
  const links = ['Home', 'Invoices', 'Settings'].map((name) => `<a href="#">${name}</a> `);
  const body = Array.from({ length: rows }, (_, i) => row(i));
  return `<header><button>Menu</button><input aria-label="Search"></header>
    <nav>${links.join('')}</nav>
    <main><h1>Invoices</h1><table><tbody>${body.join('')}</tbody></table></main>`;
}

/** Many separate parts instead of rows, so there is nothing to skip in bulk. */
function loose(count: number): string {
  return Array.from({ length: count }, (_, i) => `<div>Text ${i} <b>bold</b></div>`).join('');
}

/** Average time per run. Browsers round their clocks, so many runs are timed together. */
function time(run: () => void, before: () => void = () => {}): number {
  const runs = 40;
  const samples: number[] = [];
  for (let sample = 0; sample < 7; sample++) {
    const start = performance.now();
    for (let i = 0; i < runs; i++) {
      before();
      run();
    }
    samples.push((performance.now() - start) / runs);
  }
  return samples.sort((a, b) => a - b)[3] as number;
}

function show(html: string): void {
  document.body.innerHTML = html;
}

const pages: Array<[name: string, targetMs: number, open: () => void]> = [
  ['demo home', 5, () => void openDemo('home')],
  ['demo transactions', 10, () => void openDemo('transactions')],
  ['dashboard, 200 rows', 10, () => show(dashboard(200))],
  ['dashboard, 850 rows', 10, () => show(dashboard(850))],
  ['loose parts', 10, () => show(loose(5500))],
];

test.each(pages)('%s', (name, targetMs, open) => {
  open();
  document.body.getBoundingClientRect();
  const start = performance.now();
  const { text } = outline();
  const first = performance.now() - start;
  const repeat = time(() => outline());

  // Changing the page makes the browser redo its layout, which reading then has to wait for.
  const change = () => {
    document.body.style.paddingTop = document.body.style.paddingTop === '1px' ? '2px' : '1px';
  };
  const layout = time(() => document.body.getBoundingClientRect(), change);
  const changed = time(() => outline(), change) - layout;

  const elements = document.body.querySelectorAll('*').length;
  const ms = (value: number) => `${value.toFixed(2)} ms`;
  console.log(
    [
      `${name}: ${elements} elements`,
      `first ${ms(first)}`,
      `repeat ${ms(repeat)}`,
      `after a change ${ms(changed)} (plus ${ms(layout)} layout)`,
      `${text.length} characters`,
    ].join(', '),
  );
  expect(changed).toBeLessThan(targetMs);
});
