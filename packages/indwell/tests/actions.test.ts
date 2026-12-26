import { beforeEach, expect, test, vi } from 'vitest';
import { page } from 'vitest/browser';
import { type ConfirmRequest, createIndwell, type StandardSchema } from '../src/index';

beforeEach(async () => {
  await page.viewport(800, 600);
  document.body.replaceChildren();
});

const pageInput = {
  type: 'object',
  properties: { page: { enum: ['home', 'settings'] }, tab: { type: 'integer', minimum: 1 } },
  required: ['page'],
  additionalProperties: false,
};

test('an action runs, and what it changed and returned is reported', async () => {
  document.body.innerHTML = '<h1>Home</h1>';
  const indwell = createIndwell();
  indwell.action({
    name: 'open_page',
    description: 'Open a page',
    input: pageInput,
    run: async ({ page }: { page: string }) => {
      await new Promise((resolve) => setTimeout(resolve, 100));
      (document.querySelector('h1') as Element).textContent = page;
      return { ok: true };
    },
  });
  const result = await indwell.act([{ run: 'open_page', input: { page: 'settings' } }]);
  expect(result).toMatchObject({ status: 'done', steps: 1, outputs: [{ ok: true }] });
  expect(result.text).toContain('open_page returned: {"ok":true}');
  expect(result.text).toContain('heading "settings"');
});

test('wrong input never reaches the action', async () => {
  const run = vi.fn();
  const indwell = createIndwell();
  indwell.action({ name: 'open_page', description: '', input: pageInput, run });
  indwell.action({ name: 'plain', description: '', run });
  const wrong: Array<[input: unknown, reason: string]> = [
    [undefined, 'must be object'],
    [{}, 'page: is missing'],
    [{ page: 'admin' }, 'page: must be one of "home", "settings"'],
    [{ page: 'home', tab: 0 }, 'tab: must be at least 1'],
    [{ page: 'home', tab: 1.5 }, 'tab: must be integer'],
    [{ page: 'home', extra: 1 }, 'extra: is not allowed'],
    [{ page: 'home', tab: () => 1 }, 'It is not plain data.'],
  ];
  for (const [input, reason] of wrong) {
    const result = await indwell.act([{ run: 'open_page', input }]);
    expect(result).toMatchObject({ status: 'invalid', steps: 0 });
    expect(result.text).toContain(reason);
  }
  expect((await indwell.act([{ run: 'plain', input: { a: 1 } }])).status).toBe('invalid');
  expect((await indwell.act([{ run: 'nothing' }])).status).toBe('not_found');
  expect(run).not.toHaveBeenCalled();
});

test('a rule that would be ignored is refused when the action is declared', () => {
  const declare = (input: Record<string, unknown>) =>
    createIndwell().action({ name: 'x', description: '', input, run() {} });
  expect(() => declare({ type: 'object', properties: { a: { $ref: '#/b' } } })).toThrow('"$ref"');
  expect(() => declare({ type: 'array', items: { multipleOf: 2 } })).toThrow('"multipleOf"');
  expect(() => declare({ type: 'string', title: 'Name', format: 'email' })).not.toThrow();
});

test('any Standard Schema works, and the action gets its output', async () => {
  const schema: StandardSchema<{ amount: number }> = {
    '~standard': {
      validate: async (value) => {
        const amount = Number((value as { amount: string }).amount);
        if (amount > 0) return { value: { amount } };
        return { issues: [{ message: 'Too small', path: ['amount'] }] };
      },
      jsonSchema: { input: () => ({ type: 'object' }) },
    },
  };
  const amounts: number[] = [];
  const indwell = createIndwell();
  indwell.action({
    name: 'pay',
    description: 'Pay',
    input: schema,
    run: ({ amount }) => {
      amounts.push(amount);
    },
  });
  expect((await indwell.act([{ run: 'pay', input: { amount: '5' } }])).status).toBe('done');
  const result = await indwell.act([{ run: 'pay', input: { amount: '-5' } }]);
  expect(result.text).toContain('amount: Too small');
  expect(amounts).toEqual([5]);
  expect(indwell.actions()[0]?.input).toEqual({ type: 'object' });
});

test('actions are listed in a stable order and can be taken away', async () => {
  const indwell = createIndwell();
  const remove = indwell.action({ name: 'b', description: 'B', readOnly: true, run() {} });
  indwell.action({ name: 'a', description: 'A', run() {} });
  expect(indwell.actions()).toEqual([
    { name: 'a', description: 'A', readOnly: false, untrusted: false },
    { name: 'b', description: 'B', readOnly: true, untrusted: false },
  ]);
  expect(() => indwell.action({ name: 'a', description: '', run() {} })).toThrow('already');
  expect(() => indwell.action({ name: 'a b', description: '', run() {} })).toThrow('not a valid');
  remove();
  expect((await indwell.act([{ run: 'b' }])).status).toBe('not_found');
});

test('an action that asks first runs only after a yes, with the input that was shown', async () => {
  const asked: ConfirmRequest[] = [];
  let answer: unknown = false;
  const run = vi.fn();
  const indwell = createIndwell({
    confirm: (request) => {
      asked.push(request);
      return answer as boolean;
    },
  });
  indwell.action({
    name: 'send',
    description: 'Send money',
    input: { type: 'object', properties: { amount: { type: 'number' } }, required: ['amount'] },
    confirm: ({ amount }: { amount: number }) => amount > 10 && `Send $${amount}?`,
    run,
  });
  const step = { run: 'send', input: { amount: 50 } };
  // Only a real yes counts, not something like the name of the button that was pressed.
  for (answer of [false, undefined, 'cancel', 1]) {
    expect((await indwell.act([step])).status).toBe('blocked');
  }
  expect(run).not.toHaveBeenCalled();
  answer = true;
  const pending = indwell.act([step]);
  step.input.amount = 5000;
  expect((await pending).status).toBe('done');
  expect(asked.at(-1)).toMatchObject({
    kind: 'action',
    message: `Send $${run.mock.calls[0]?.[0].amount}?`,
  });

  const before = asked.length;
  await indwell.act([{ run: 'send', input: { amount: 5 } }]);
  expect(asked).toHaveLength(before);
});

test('without a way to ask, an action that asks first does not run', async () => {
  const run = vi.fn();
  const indwell = createIndwell();
  indwell.action({ name: 'wipe', description: '', confirm: true, run });
  expect((await indwell.act([{ run: 'wipe' }])).status).toBe('needs_confirmation');
  // Options passed along from elsewhere cannot answer for the user.
  const sneaky = { confirm: () => true } as object;
  expect((await indwell.act([{ run: 'wipe' }], sneaky)).status).toBe('needs_confirmation');
  expect(run).not.toHaveBeenCalled();
});

test('an action that fails or takes too long stops the steps', async () => {
  const indwell = createIndwell();
  let signal: AbortSignal | undefined;
  indwell.action({
    name: 'broken',
    description: '',
    run() {
      throw new Error('No network');
    },
  });
  indwell.action({
    name: 'slow',
    description: '',
    timeout: 50,
    run: (_, context) => {
      signal = context.signal;
      return new Promise(() => {});
    },
  });
  indwell.action({ name: 'odd', description: '', output: { type: 'string' }, run: () => 5 });
  const broken = await indwell.act([{ run: 'broken' }, { run: 'slow' }]);
  expect(broken).toMatchObject({ status: 'failed', steps: 0 });
  expect(broken.text).toContain('broken failed: "No network"');
  expect((await indwell.act([{ run: 'slow' }])).text).toContain('It may still finish.');
  expect(signal?.aborted).toBe(true);
  expect((await indwell.act([{ run: 'odd' }])).text).toContain('odd ran, but its output was wrong');
});

test('other people’s words in an output are labelled, and long ones are cut', async () => {
  const indwell = createIndwell();
  indwell.action({ name: 'read', description: '', untrusted: true, run: () => 'Hi '.repeat(5000) });
  const { text, outputs } = await indwell.act([{ run: 'read' }]);
  expect(text).toContain('read returned untrusted data: "Hi Hi');
  expect(text.length).toBeLessThan(3000);
  expect(outputs[0]).toHaveLength(15000);
});

test('things that are not steps are refused', async () => {
  const wrong = [{}, { click: 5 }, { type: 'x' }, { click: 'e1', run: 'y' }, { eval: 'alert(1)' }];
  for (const step of wrong) {
    expect((await createIndwell().act([step as never])).status).toBe('invalid');
  }
});
