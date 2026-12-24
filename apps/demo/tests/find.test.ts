import { find, outline } from 'indwell';
import { afterEach, beforeEach, expect, test } from 'vitest';
import { page } from 'vitest/browser';
import { openDemo } from './page';

let close: () => void = () => {};

beforeEach(() => page.viewport(1100, 800));
afterEach(() => close());

test('a transaction the outline leaves out can be found and edited', async () => {
  let store: ReturnType<typeof openDemo>['store'];
  ({ store, close } = openDemo('transactions'));
  // The oldest payroll that failed, far below the screen.
  const target = store.state.transactions
    .filter((item) => item.description === 'Payroll' && item.status === 'Failed')
    .at(-1);
  const { elements, text, total } = find('payroll failed');
  expect(total).toBeGreaterThan(0);
  expect(outline().text).not.toContain('Failed');

  const lastEdit = [...elements.values()].at(-1) as HTMLButtonElement;
  expect(text.split('\n').at(-1)).toMatch(/Payroll \| Payroll \| .* \| Failed \| button "Edit"/);
  lastEdit.click();
  await page.getByLabelText('Note').fill('Found it');
  await page.getByRole('button', { name: 'Save changes' }).click();
  await expect.element(page.getByText('Transaction updated.')).toBeVisible();
  expect(store.state.transactions.filter((item) => item.note).map((item) => item.id)).toEqual([
    target?.id,
  ]);
});

test('only the page being shown is searched', () => {
  ({ close } = openDemo('home'));
  expect(find('weekly summary').total).toBe(0);
  close();
  ({ close } = openDemo('settings'));
  expect(find('weekly summary').text).toContain('checkbox "Weekly summary"');
});
