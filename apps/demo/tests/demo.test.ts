import { afterEach, beforeEach, expect, test } from 'vitest';
import { page, userEvent } from 'vitest/browser';
import html from '../index.html?raw';
import { mount } from '../src/app';
import { Store } from '../src/store';
import '../src/style.css';

let store: Store;
let unmount: () => void;

beforeEach(async () => {
  await page.viewport(1100, 800);
  const parsed = new DOMParser().parseFromString(html, 'text/html');
  document.body.replaceChildren(...parsed.body.children);
  history.replaceState(null, '', '#/home');
  store = new Store();
  unmount = mount(document.body, store);
});

afterEach(() => {
  unmount();
  document.body.replaceChildren();
});

function open(name: string) {
  const link = page.getByRole('navigation').getByRole('link', { name: new RegExp(`^${name}`) });
  return link.click();
}

function row(text: string) {
  return page.getByRole('listitem').filter({ hasText: text });
}

test('each link shows its own view', async () => {
  for (const name of ['Tasks', 'Transactions', 'Payments', 'Cards', 'Settings']) {
    await open(name);
    await expect.element(page.getByRole('heading', { level: 1 })).toHaveTextContent(name);
  }
});

test('tasks can be added, completed and deleted', async () => {
  await open('Tasks');
  await page.getByLabelText('New task').fill('Book flights');
  await page.getByRole('button', { name: 'Add task' }).click();
  await page.getByRole('checkbox', { name: 'Book flights' }).click();
  await row('Review Q2').getByRole('button', { name: 'Delete' }).click();

  expect(store.state.tasks).toHaveLength(5);
  expect(store.state.tasks.at(-1)).toMatchObject({ text: 'Book flights', done: true });
  await expect.element(page.getByText('3 pending, 2 completed')).toBeVisible();
});

test('rows that stay keep their element when others are added or removed', async () => {
  await open('Tasks');
  const kept = row('Approve pending').element();
  store.deleteTask('task-1');
  store.addTask('Another');
  expect(row('Approve pending').element()).toBe(kept);
});

test('transactions can be filtered, and the right one is edited', async () => {
  await open('Transactions');
  expect(document.querySelectorAll('#transactions button')).toHaveLength(240);
  await page.getByLabelText('Search').fill('payroll');
  await page.getByRole('combobox', { name: 'Status' }).selectOptions('Pending');
  await expect.element(page.getByText('2 of 240 transactions')).toBeVisible();

  await page.getByRole('button', { name: 'Edit' }).nth(1).click();
  const dialog = page.getByRole('dialog', { name: 'Edit transaction' });
  await dialog.getByRole('combobox', { name: 'Category' }).selectOptions('Office');
  await dialog.getByLabelText('Note').fill('Check this');
  await dialog.getByRole('button', { name: 'Save changes' }).click();

  await expect.element(page.getByText('Transaction updated.')).toBeVisible();
  const edited = store.state.transactions.filter((item) => item.note);
  expect(edited).toMatchObject([{ description: 'Payroll', status: 'Pending', category: 'Office' }]);
});

test('a payment is sent only after confirming', async () => {
  await open('Payments');
  await page.getByRole('combobox', { name: 'Recipient' }).selectOptions('Birch Studio');
  await page.getByLabelText('Amount (USD)').fill('1234.56');
  await page.getByLabelText('Same day').click();
  await page.getByRole('button', { name: 'Send payment' }).click();
  const dialog = page.getByRole('alertdialog');
  await expect.element(dialog.getByText('Send $1,234.56 to Birch Studio.')).toBeVisible();
  await dialog.getByRole('button', { name: 'Cancel' }).click();
  expect(store.state.payments).toEqual([]);

  await page.getByRole('button', { name: 'Send payment' }).click();
  await dialog.getByRole('button', { name: 'Send' }).click();
  await expect.element(page.getByText('Sent $1,234.56 to Birch Studio.')).toBeVisible();
  expect(store.state.payments).toMatchObject([
    { recipient: 'Birch Studio', amountCents: 123456, speed: 'same-day' },
  ]);
  expect(store.state.balanceCents).toBe(845_019_032 - 123_456);
});

test('a card can be added and frozen, and its secrets are not kept', async () => {
  await open('Cards');
  await page.getByRole('button', { name: 'Add card' }).click();
  await page.getByLabelText('Card name').fill('Events');
  await page.getByLabelText('Card number').fill('4242 4242 4242 4242');
  await page.getByLabelText('Security code').fill('987');
  await userEvent.keyboard('{Enter}');
  await row('Events').getByRole('switch', { name: 'Frozen' }).click();

  expect(store.state.cards.at(-1)).toMatchObject({ name: 'Events', last4: '4242', frozen: true });
  expect(JSON.stringify(store.state)).not.toContain('42424242');
  const inputs = [...document.querySelectorAll('input')].map((input) => input.value);
  expect(inputs).not.toContain('987');
});

test('the card limit follows the slider', async () => {
  await open('Cards');
  row('Marketing').getByRole('slider').element().focus();
  await userEvent.keyboard('{ArrowRight}');
  expect(store.state.cards[0]?.limitCents).toBe(550_000);
  await expect.element(row('Marketing').getByText('$5,500.00')).toBeVisible();
});

test('unsaved profile edits survive other updates', async () => {
  await open('Settings');
  await page.getByLabelText('Display name').fill('Sam');
  store.addTask('Something else');
  await expect.element(page.getByLabelText('Display name')).toHaveValue('Sam');
  await page.getByRole('button', { name: 'Save profile' }).click();
  expect(store.state.settings.displayName).toBe('Sam');
});

test('deleting the account needs confirming, and the demo can restart', async () => {
  await open('Settings');
  await page.getByRole('button', { name: 'Delete account' }).click();
  expect(store.state.accountDeleted).toBe(false);
  await page.getByRole('alertdialog').getByRole('button', { name: 'Delete account' }).click();
  await expect.element(page.getByRole('heading', { name: 'Account deleted' })).toBeVisible();

  await page.getByRole('button', { name: 'Restart demo' }).click();
  await expect.element(page.getByRole('heading', { name: 'Welcome back, Jane' })).toBeVisible();
});
