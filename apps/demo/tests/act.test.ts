import {
  type Acted,
  act,
  type ConfirmRequest,
  createIndwell,
  find,
  outline,
  type Step,
} from 'indwell';
import { afterEach, beforeEach, describe, expect, test } from 'vitest';
import { page } from 'vitest/browser';
import { mui } from '../src/react/mui';
import { radix } from '../src/react/radix';
import { reactAria } from '../src/react/react-aria';
import type { Store } from '../src/store';
import { openDemo, openReactDemo } from './page';

type Open = (view: string) => Promise<{ store: Store; close: () => void }>;
const versions: Array<[name: string, open: Open]> = [
  ['plain HTML', async (view) => openDemo(view)],
  ['Radix', (view) => openReactDemo(radix, view)],
  ['MUI', (view) => openReactDemo(mui, view)],
  ['React Aria', (view) => openReactDemo(reactAria, view)],
];

/** Finds a ref by its line, the only way a model could. */
function ref(line: string | RegExp, text = outline().text): string {
  const pattern = typeof line === 'string' ? line.replace(/[$()?.]/g, '\\$&') : line.source;
  const found = new RegExp(`${pattern}[^|\\n]*\\[(e\\d+)\\]`).exec(text)?.[1];
  if (!found) throw new Error(`Not there: ${line}\n\n${text}`);
  return found;
}

let asked: ConfirmRequest[] = [];

/** Runs steps for a user who agrees to everything. */
async function run(...steps: Step[]): Promise<Acted> {
  const confirm = (request: ConfirmRequest) => {
    asked.push(request);
    return true;
  };
  const result = await act(steps, { confirm });
  expect(result.status, result.text).toBe('done');
  return result;
}

describe.each(versions)('%s', (_name, openVersion) => {
  let store: Store;
  let close = () => {};

  beforeEach(async () => {
    asked = [];
    await page.viewport(1100, 800);
  });
  afterEach(() => close());

  async function open(view: string): Promise<void> {
    ({ store, close } = await openVersion(view));
  }

  test('a link opens its view', async () => {
    await open('home');
    expect((await run({ click: ref('link "Cards"') })).text).toContain('heading "Marketing"');
  });

  test('a task is added, completed and deleted', async () => {
    await open('tasks');
    const added = await run(
      { type: 'Book flights', into: ref('textbox "New task"') },
      { click: ref('button "Add task"') },
    );
    expect(added.text).not.toContain('Schedule team standup');
    await run({ click: ref('checkbox "Book flights"', added.text) });
    await run({ click: ref(/checkbox "Review Q2 budget report".*button "Delete"/) });
    expect(asked.map(({ message }) => message)).toEqual(['Send this form?', 'Delete this task?']);
    expect(store.state.tasks).toHaveLength(5);
    expect(store.state.tasks.at(-1)).toMatchObject({ text: 'Book flights', done: true });
  });

  test('the right transaction is edited', async () => {
    await open('transactions');
    await run({ choose: 'Pending', in: ref('combobox "Status"') });
    const row = find('payroll pending').text;
    const dialog = await run({ click: ref('button "Edit"', row) });
    await run(
      { choose: 'Office', in: ref('combobox "Category"', dialog.text) },
      { type: 'Check this', into: ref('textbox "Note"', dialog.text) },
      { click: ref('button "Save changes"', dialog.text) },
    );
    expect(store.state.transactions.filter((item) => item.note)).toMatchObject([
      { description: 'Payroll', status: 'Pending', category: 'Office', note: 'Check this' },
    ]);
  });

  test('a payment is sent in two calls', async () => {
    await open('payments');
    const question = await run(
      { choose: 'Birch Studio', in: ref('combobox "Recipient"') },
      { type: '1234.56', into: ref(/(?:spinbutton|textbox) "Amount \(USD\)"/) },
      { click: ref('radio "Same day"') },
      { click: ref('button "Send payment"') },
    );
    expect(store.state.payments).toEqual([]);
    await run({ click: ref('button "Send"', question.text) });
    expect(store.state.payments).toMatchObject([
      { recipient: 'Birch Studio', amountCents: 123456, speed: 'same-day' },
    ]);
  });

  test('a card is added and frozen, and its number is never shown', async () => {
    await open('cards');
    const dialog = await run({ click: ref('button "Add card"') });
    const added = await run(
      { type: 'Events', into: ref('textbox "Card name"', dialog.text) },
      { type: '4242 4242 4242 4242', into: ref('textbox "Card number"', dialog.text) },
      { type: '987', into: ref('textbox "Security code"', dialog.text) },
      { press: 'Enter' },
    );
    expect(added.text).not.toMatch(/4242 4242|987/);
    await run({ click: ref(/Events.*switch "Frozen"/) });
    expect(store.state.cards.at(-1)).toMatchObject({ last4: '4242', frozen: true });
  });

  test('a card limit is changed with a key', async () => {
    await open('cards');
    await run({ press: 'ArrowRight', on: ref(/Marketing.*slider "Monthly limit"/) });
    expect(store.state.cards[0]?.limitCents).toBeGreaterThan(500_000);
  });

  test('settings are saved', async () => {
    await open('settings');
    await run(
      { type: 'Sam', into: ref('textbox "Display name"') },
      { click: ref('checkbox "Weekly summary"') },
      { click: ref('button "Save profile"') },
    );
    expect(store.state.settings).toMatchObject({ displayName: 'Sam', weeklySummary: true });
  });

  test('a popover opens and closes', async () => {
    await open('home');
    const opened = await run({ click: ref('button "Notifications"') });
    expect(opened.text).toContain('Cobalt Legal requested a payment.');
    await run({ press: 'Escape' });
    expect(outline().text).not.toContain('Cobalt Legal requested');
  });

  test('the page behind a dialog cannot be used', async () => {
    await open('cards');
    const link = ref('link "Tasks');
    await run({ click: ref('button "Add card"') });
    expect((await act([{ click: link }])).status).toBe('blocked');
  });

  test('nothing is sent, deleted or agreed to unless the user says so', async () => {
    await open('tasks');
    const before = store.state;
    const remove = ref(/checkbox "Review Q2 budget report".*button "Delete"/);
    expect((await act([{ click: remove }])).status).toBe('needs_confirmation');
    expect((await act([{ click: remove }], { confirm: () => false })).status).toBe('blocked');
    const steps = [
      { type: 'Sneaky', into: ref('textbox "New task"') },
      { press: 'Enter', on: ref('textbox "New task"') },
    ];
    expect(await act(steps)).toMatchObject({ status: 'needs_confirmation', steps: 1 });
    expect(store.state).toBe(before);

    close();
    await open('settings');
    await run({ click: ref('button "Delete account"', find('delete account').text) });
    const dialog = outline().text;
    const answer = { click: ref('button "Delete account"', dialog) };
    expect((await act([answer])).status).toBe('needs_confirmation');
    expect(store.state.accountDeleted).toBe(false);
  });

  test('a declared action works next to ordinary steps', async () => {
    await open('home');
    const indwell = createIndwell();
    indwell.action({
      name: 'add_task',
      description: 'Add a task',
      input: {
        type: 'object',
        properties: { text: { type: 'string', minLength: 1 } },
        required: ['text'],
      },
      run: ({ text }: { text: string }) => {
        store.addTask(text);
        return { count: store.state.tasks.length };
      },
    });
    const result = await indwell.act([
      { click: ref('link "Tasks') },
      { run: 'add_task', input: { text: 'Call the bank' } },
    ]);
    expect(result).toMatchObject({ status: 'done', outputs: [{ count: 6 }] });
    expect(result.text).toContain('add_task returned: {"count":6}');
    expect(result.text).toContain('checkbox "Call the bank"');
  });

  test('the account is deleted only after confirming', async () => {
    await open('settings');
    const question = await run({
      click: ref('button "Delete account"', find('delete account').text),
    });
    expect(store.state.accountDeleted).toBe(false);
    await run({ click: ref('button "Delete account"', question.text) });
    expect(store.state.accountDeleted).toBe(true);
  });
});
