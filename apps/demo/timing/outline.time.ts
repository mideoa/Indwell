import { outline } from 'indwell';
import { afterEach, beforeEach, expect, test } from 'vitest';
import { page } from 'vitest/browser';
import { openDemo } from '../tests/page';
import { dashboard, loose, ms, show, time } from './helpers';

beforeEach(() => page.viewport(1280, 800));
afterEach(() => document.body.replaceChildren());

const pages: Array<[name: string, targetMs: number, open: () => void]> = [
  ['demo home', 5, () => void openDemo('home')],
  ['demo transactions', 10, () => void openDemo('transactions')],
  ['dashboard, 200 rows', 10, () => show(dashboard(200))],
  ['dashboard, 850 rows', 10, () => show(dashboard(850))],
  ['loose parts', 10, () => show(loose(5500))],
  [
    'loose parts, covered',
    10,
    () => show(`${loose(5500)}<div style="position: fixed; inset: 0"><button>Yes</button></div>`),
  ],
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
