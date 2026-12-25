import { find, outline, readRows } from 'indwell';
import { afterEach, beforeEach, describe, expect, test } from 'vitest';
import { page, userEvent } from 'vitest/browser';
import type { Kit } from '../src/react/kit';
import { mui } from '../src/react/mui';
import { radix } from '../src/react/radix';
import { reactAria } from '../src/react/react-aria';
import type { Store } from '../src/store';
import { openReactDemo } from './page';

const kits: Array<[name: string, kit: Kit, popoverIsModal: boolean]> = [
  ['Radix', radix, false],
  ['MUI', mui, true],
  ['React Aria', reactAria, true],
];

/** Finds one thing by its line in the outline, the only way a model could. */
function target(line: string | RegExp): Element {
  const pattern = typeof line === 'string' ? line.replace(/[$()?.]/g, '\\$&') : line.source;
  const { text, elements } = outline();
  const ref = new RegExp(`${pattern}[^|\\n]*\\[(e\\d+)\\]`).exec(text)?.[1];
  const element = ref && elements.get(ref);
  if (!element) throw new Error(`Not in the outline: ${line}\n\n${text}`);
  return element;
}

async function see(text: string | RegExp): Promise<void> {
  await expect.poll(() => outline().text).toMatch(text);
}

/** Clicks what a person would: some libraries hide the real checkbox behind its drawn label. */
function click(line: string | RegExp): Promise<void> {
  const element = target(line);
  const label = element instanceof HTMLInputElement && element.closest('label');
  return userEvent.click(label || element);
}

const fill = (line: string | RegExp, value: string) => userEvent.fill(target(line), value);

/** Opens a list of choices and picks one, waiting until the page is usable again. */
async function choose(label: string, option: string): Promise<void> {
  await click(`combobox "${label}"`);
  await see(`option "${option}"`);
  await click(`option "${option}"`);
  await see(new RegExp(`combobox "${label}" = "${option}"`));
}

describe.each(kits)('%s', (_name, kit, popoverIsModal) => {
  let store: Store;
  let close = () => {};

  beforeEach(() => page.viewport(1100, 800));
  afterEach(() => close());

  async function open(view: string): Promise<void> {
    ({ store, close } = await openReactDemo(kit, view));
  }

  test('each link shows its own view', async () => {
    await open('home');
    for (const name of ['Tasks', 'Transactions', 'Payments', 'Cards', 'Settings', 'Home']) {
      await click(`link "${name}`);
      await see(`heading "${name === 'Home' ? 'Welcome back, Jane' : name}"`);
    }
  });

  test('tasks can be added, completed and deleted', async () => {
    await open('tasks');
    await fill('textbox "New task"', 'Book flights');
    await click('button "Add task"');
    await see('checkbox "Book flights"');
    await click('checkbox "Book flights"');
    await see(/checkbox "Book flights" \[checked\]/);
    await click(/checkbox "Review Q2 budget report".*button "Delete"/);
    await see('3 pending, 2 completed');
    expect(store.state.tasks.at(-1)).toMatchObject({ text: 'Book flights', done: true });
  });

  test('transactions can be filtered, and the right one is edited', async () => {
    await open('transactions');
    await fill('searchbox "Search"', 'payroll');
    await choose('Status', 'Pending');
    await see('2 of 240 transactions');
    const table = target(/rows below\)|button "Edit"/).closest('table') as Element;
    expect(readRows(table).total).toBe(2);

    const { elements } = find('payroll pending');
    await userEvent.click([...elements.values()].at(-1) as Element);
    await see('dialog "Edit transaction"');
    expect(outline().text).not.toContain('navigation');
    await choose('Category', 'Office');
    await fill('textbox "Note"', 'Check this');
    await click('button "Save changes"');
    await see('Transaction updated.');
    const edited = store.state.transactions.filter((item) => item.note);
    expect(edited).toMatchObject([
      { description: 'Payroll', status: 'Pending', category: 'Office', note: 'Check this' },
    ]);
  });

  test('a payment is sent only after confirming', async () => {
    await open('payments');
    await see('combobox "Recipient" = "Choose a recipient"');
    await choose('Recipient', 'Birch Studio');
    await fill(/(?:spinbutton|textbox) "Amount \(USD\)"/, '1234.56');
    await click('radio "Same day"');
    await click('button "Send payment"');
    await see(/alertdialog "Send payment\?"/);
    await see(/Send \$1,234\.56 to Birch Studio\./);
    await click('button "Cancel"');
    await see('navigation');
    expect(store.state.payments).toEqual([]);

    await click('button "Send payment"');
    await see('alertdialog');
    await click('button "Send"');
    await see(/Sent \$1,234\.56 to Birch Studio\./);
    expect(store.state.payments).toMatchObject([
      { recipient: 'Birch Studio', amountCents: 123456, speed: 'same-day' },
    ]);
  });

  test('cards can be added, frozen and limited', async () => {
    await open('cards');
    await see(/Travel.*switch "Frozen" \[checked\].*slider "Monthly limit" = "2500"/);
    await click('button "Add card"');
    await see('dialog "Add card"');
    await fill('textbox "Card name"', 'Events');
    await fill('textbox "Card number"', '4242 4242 4242 4242');
    await fill('textbox "Security code"', '987');
    expect(outline().text).toContain('textbox "Card number" = [secret]');
    expect(outline().text).not.toMatch(/4242|987/);
    expect(find('4242').total + find('987').total).toBe(0);
    await userEvent.keyboard('{Enter}');
    await see(/Events.*switch "Frozen"/);
    await click(/Events.*switch "Frozen"/);
    (target(/Marketing.*slider "Monthly limit"/) as HTMLElement).focus();
    await userEvent.keyboard('{ArrowRight}');
    await see(/Marketing.*slider "Monthly limit" = "5500"/);
    expect(store.state.cards.at(-1)).toMatchObject({ last4: '4242', frozen: true });
    expect(store.state.cards[0]?.limitCents).toBe(550_000);
  });

  test('settings are saved, and passwords are never shown', async () => {
    await open('settings');
    await fill('textbox "Display name"', 'Sam');
    await click('checkbox "Weekly summary"');
    await click('button "Save profile"');
    await see('Profile saved.');
    expect(store.state.settings).toEqual({
      displayName: 'Sam',
      emailAlerts: true,
      weeklySummary: true,
    });
    await fill('textbox "Current password"', 'hunter2-old');
    expect(outline().text).toContain('textbox "Current password" = [secret]');
    expect(find('hunter2').total).toBe(0);
  });

  test('an open popover is described, and the page around it only if it can be used', async () => {
    await open('home');
    await click('button "Notifications"');
    await see('Cobalt Legal requested a payment.');
    expect(outline().text.includes('link "Tasks 4"')).toBe(!popoverIsModal);
    await userEvent.keyboard('{Escape}');
    await expect.poll(() => outline().text).not.toContain('Cobalt Legal');
  });

  test('nothing but real controls is listed as usable', async () => {
    for (const view of ['tasks', 'payments', 'cards', 'settings']) {
      await open(view);
      expect(outline().text).not.toContain('clickable');
      close();
    }
    await open('cards');
    await click('button "Add card"');
    await see('dialog "Add card"');
    expect(outline().text).not.toContain('clickable');
  });

  test('only the open list of choices is described', async () => {
    await open('payments');
    await click('combobox "Recipient"');
    await see('option "Acme Corp"');
    expect(outline().text).not.toContain('button "Send payment"');
    await userEvent.keyboard('{Escape}');
    await see('button "Send payment"');
  });

  test('deleting the account needs confirming, and the demo can restart', async () => {
    await open('settings');
    // Below the screen, so the outline leaves it out and it has to be searched for.
    const { elements } = find('delete account');
    await userEvent.click([...elements.values()][0] as Element);
    await see('alertdialog "Delete your account');
    expect(store.state.accountDeleted).toBe(false);
    await click('button "Delete account"');
    await see('heading "Account deleted"');
    await click('button "Restart demo"');
    await see('heading "Welcome back, Jane"');
  });
});
