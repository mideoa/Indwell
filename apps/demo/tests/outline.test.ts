import { outline } from 'indwell';
import { afterEach, beforeEach, expect, test } from 'vitest';
import { page } from 'vitest/browser';
import { openDemo } from './page';

let close: () => void = () => {};

beforeEach(() => page.viewport(1100, 800));
afterEach(() => close());

function open(view: string): string {
  close();
  ({ close } = openDemo(view));
  return outline().text;
}

test('every navigation link is listed on every page', () => {
  for (const view of ['home', 'tasks', 'transactions', 'payments', 'cards', 'settings']) {
    const text = open(view);
    for (const name of ['Home', 'Tasks 4', 'Transactions', 'Payments', 'Cards', 'Settings']) {
      expect(text).toContain(`link "${name}"`);
    }
  }
});

test('a transaction row keeps its text next to its button', () => {
  const text = open('transactions');
  expect(text).toMatch(
    /Apr 17 \| Delete account \| Uncategorized \| -\$19\.00 \| Completed \| button "Edit" \[e\d+\]/,
  );
  expect(text).toMatch(/\(2\d\d more rows below\)/);
});

test('fields and switches are described', () => {
  expect(open('payments')).toMatch(/combobox "Recipient" = "Choose a recipient"/);
  expect(open('cards')).toMatch(
    /Travel.*switch "Frozen" \[checked\].*slider "Monthly limit" = "2500"/,
  );
  const settings = open('settings');
  expect(settings).toMatch(/textbox "Display name" = "Jane"/);
  expect(settings).toMatch(/checkbox "Email alerts" \[checked\]/);
});
