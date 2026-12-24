import { outline, readRows } from 'indwell';
import { expect, test } from 'vitest';
import { page } from 'vitest/browser';
import { openDemo } from './page';

test('every transaction can be read from the ref in the outline', async () => {
  await page.viewport(1100, 800);
  const { store, close } = openDemo('transactions');
  const { text, elements } = outline();
  const ref = /more rows below\) \[(e\d+)\]/.exec(text)?.[1] as string;
  const table = elements.get(ref) as Element;

  let edits = 0;
  let after: string | undefined;
  do {
    const rows = readRows(table, { after });
    expect(rows.total).toBe(store.state.transactions.length);
    edits += rows.text.match(/button "Edit"/g)?.length ?? 0;
    after = rows.next;
  } while (after);
  expect(edits).toBe(store.state.transactions.length);
  close();
});
