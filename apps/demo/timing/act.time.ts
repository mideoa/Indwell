import { act, outline } from 'indwell';
import { afterEach, beforeEach, expect, test } from 'vitest';
import { page } from 'vitest/browser';
import { dashboard, ms, show } from './helpers';

beforeEach(() => page.viewport(1280, 800));
afterEach(() => document.body.replaceChildren());

test('a click on a big page', async () => {
  show(dashboard(850));
  const ref = /button "Menu" \[(e\d+)\]/.exec(outline().text)?.[1] as string;
  const times: number[] = [];
  for (let i = 0; i < 21; i++) {
    const start = performance.now();
    const { status } = await act([{ click: ref }]);
    times.push(performance.now() - start);
    expect(status).toBe('done');
  }
  const middle = times.sort((a, b) => a - b)[10] as number;
  console.log(`click, 850 rows: ${ms(middle)}, mostly waiting for the page to react`);
  expect(middle).toBeLessThan(150);
});
