import { beforeEach, expect, test } from 'vitest';
import { page } from 'vitest/browser';
import { act, find, outline } from '../src/index';

beforeEach(async () => {
  await page.viewport(800, 600);
  document.body.replaceChildren();
});

/** The ref on the first outline line that has some text. */
function refOf(text: string): string {
  const line = outline()
    .text.split('\n')
    .find((candidate) => candidate.includes(text));
  const ref = line && /\[(e\d+)\]/.exec(line.slice(line.indexOf(text)))?.[1];
  if (!ref) throw new Error(`Not in the outline: ${text}\n${outline().text}`);
  return ref;
}

function $(selector: string): HTMLElement {
  return document.querySelector(selector) as HTMLElement;
}

test('a click sends what a mouse would, in order', async () => {
  document.body.innerHTML = '<button>Go</button>';
  const seen: string[] = [];
  for (const type of ['pointerdown', 'mousedown', 'focus', 'pointerup', 'mouseup', 'click']) {
    $('button').addEventListener(type, () => seen.push(type));
  }
  const result = await act([{ click: refOf('Go') }]);
  expect(seen).toEqual(['pointerdown', 'mousedown', 'focus', 'pointerup', 'mouseup', 'click']);
  expect(result).toMatchObject({ status: 'done', steps: 1 });
  expect(result.text).toBe('Did 1 of 1 step.\nNothing on screen changed.');
});

test('only what changed is returned', async () => {
  const links = Array.from({ length: 20 }, (_, i) => `<a href="#${i}">Link ${i}</a>`).join(' ');
  document.body.innerHTML = `<nav>${links}</nav><main><p>0 saved</p><button id="s">Save</button>
    <button id="x">Discard</button></main>`;
  $('#s').onclick = () => {
    $('p').textContent = '1 saved';
    $('#x').remove();
  };
  const discard = refOf('Discard');
  const { text } = await act([{ click: refOf('Save') }]);
  expect(text.split('\n')).toEqual([
    'Did 1 of 1 step.',
    'New or changed:',
    '- main:',
    '  - 1 saved',
    'Gone:',
    '- 0 saved',
    `- button "Discard" [${discard}]`,
  ]);
});

test('rows that only change places are noticed', async () => {
  document.body.innerHTML = '<ul><li>Ann</li><li>Bo</li></ul><button>Sort</button>';
  $('button').onclick = () => $('ul').append($('li'));
  const { text } = await act([{ click: refOf('Sort') }]);
  expect(text).toContain('The screen now:\n- Bo\n- Ann');
});

test('fields can be typed into, and events reach the page', async () => {
  document.body.innerHTML = `<form><input aria-label="Name" value="Old"><textarea aria-label="Memo"></textarea>
    <input aria-label="Day" type="date"><input aria-label="Size" type="range" max="10">
    <input aria-label="Count" type="number"><div contenteditable aria-label="Note" role="textbox">x</div>
    <input aria-label="Code" type="password"></form>`;
  const inputs: string[] = [];
  document.body.oninput = ({ target }) =>
    inputs.push((target as HTMLElement).getAttribute('aria-label') ?? '');
  const values = {
    Name: 'New',
    Memo: 'Two\nlines',
    Day: '2026-12-26',
    Size: '7',
    Count: '12.5',
    Note: 'Hi',
    Code: 'hunter2',
  };
  const steps = Object.entries(values).map(([name, type]) => ({ type, into: refOf(`"${name}"`) }));
  const { status, text } = await act(steps);
  expect(status).toBe('done');
  for (const [name, value] of Object.entries(values)) {
    const field = $(`[aria-label="${name}"]`) as HTMLInputElement;
    expect(field.value ?? field.textContent).toBe(value);
    expect(inputs).toContain(name);
  }
  expect(text).toContain('textbox "Code" = [secret]');
  expect(text).not.toContain('hunter2');
  expect((await act([{ type: '', into: refOf('"Name"') }])).status).toBe('done');
  expect(($('input') as HTMLInputElement).value).toBe('');
});

test('a choice is picked by name in an ordinary select', async () => {
  document.body.innerHTML =
    '<select aria-label="Plan"><option>Free</option><option value="p">Pro</option></select>';
  const ref = refOf('Plan');
  expect((await act([{ choose: 'pro', in: ref }])).text).toContain('combobox "Plan" = "Pro"');
  const missing = await act([{ choose: 'Max', in: ref }]);
  expect(missing).toMatchObject({ status: 'not_found', steps: 0 });
  expect(missing.text).toContain('There is no choice called "Max".');
});

test('Enter sends a form, and Escape closes a dialog', async () => {
  document.body.innerHTML = `<form><input aria-label="Name"><button>Send</button></form>
    <dialog><button>Close</button></dialog>`;
  let sent = 0;
  $('form').onsubmit = (event) => {
    event.preventDefault();
    sent++;
  };
  await act([{ type: 'Sam', into: refOf('Name') }, { press: 'Enter' }], { confirm: () => true });
  expect(sent).toBe(1);
  ($('dialog') as HTMLDialogElement).showModal();
  await act([{ press: 'Escape' }]);
  expect(($('dialog') as HTMLDialogElement).open).toBe(false);
});

test('steps stop at the first one that cannot be done', async () => {
  document.body.innerHTML = `<button id="a">One</button><button disabled>Two</button><button id="c">Three</button>
    <input aria-label="Fixed" readonly>`;
  let last = false;
  $('#c').onclick = () => {
    last = true;
  };
  const steps = ['One', 'Two', 'Three'].map((name) => ({ click: refOf(name) }));
  const result = await act(steps);
  expect(result).toMatchObject({ status: 'blocked', steps: 1 });
  expect(result.text).toMatch(/^Stopped after 1 of 3 steps: e\d+ is disabled\./);
  expect(last).toBe(false);
  expect((await act([{ type: 'x', into: refOf('Fixed') }])).status).toBe('blocked');
  expect((await act([{ type: 'x', into: refOf('One') }])).status).toBe('blocked');
  expect((await act([{ click: 'e999999' }])).status).toBe('not_found');
});

test('a covered target is not clicked, and what covers it is named', async () => {
  document.body.innerHTML = '<button>Pay</button>';
  let paid = false;
  $('button').onclick = () => {
    paid = true;
  };
  const ref = refOf('Pay');
  document.body.insertAdjacentHTML(
    'beforeend',
    '<div style="position: fixed; inset: 0; background: white">We use cookies</div>',
  );
  const result = await act([{ click: ref }]);
  expect(result.status).toBe('blocked');
  expect(result.text).toContain('covered by something that says "We use cookies"');
  expect(paid).toBe(false);
});

test('something off screen is scrolled to first', async () => {
  document.body.innerHTML = '<p style="height: 3000px">Tall</p><button>Far</button>';
  let clicked = false;
  $('button').onclick = () => {
    clicked = true;
  };
  const [ref] = find('far').elements.keys();
  expect((await act([{ click: ref as string }])).status).toBe('done');
  expect(clicked).toBe(true);
  scrollTo(0, 0);
});

test('a ref follows a replaced element, but never moves to a different one', async () => {
  const row = (name: string) => `<li>${name} <button>Edit</button></li>`;
  const clicked: string[] = [];
  document.body.onclick = ({ target }) => {
    clicked.push((target as Element).closest('li')?.firstChild?.textContent?.trim() ?? '');
  };
  document.body.innerHTML = `<ul>${row('Ann')}${row('Bo')}</ul>`;
  const ann = refOf('Ann');
  const bo = refOf('Bo');

  // The same rows, made again, with a new one first.
  $('ul').innerHTML = row('Cy') + row('Ann') + row('Bo');
  expect((await act([{ click: bo }])).status).toBe('done');
  expect(clicked).toEqual(['Bo']);

  // The same elements, reused for other rows.
  document.body.innerHTML = `<ul>${row('Ann')}${row('Bo')}</ul>`;
  const reused = refOf('Ann');
  for (const [i, name] of ['Dee', 'Eve'].entries()) {
    (document.querySelectorAll('li')[i]?.firstChild as Text).data = `${name} `;
  }
  expect((await act([{ click: reused }])).status).toBe('not_found');
  expect((await act([{ click: ann }])).status).toBe('not_found');
  expect(clicked).toEqual(['Bo']);
  document.body.onclick = null;
});

test('a ref is ambiguous when several things could be the one it was', async () => {
  document.body.innerHTML = '<p>Hi</p><button>Go</button>';
  const ref = refOf('Go');
  document.body.innerHTML = '<p>Hi</p><button>Go</button><button>Go</button>';
  expect((await act([{ click: ref }])).status).toBe('ambiguous');
});

test('a ref stays when only the words around a unique name change', async () => {
  document.body.innerHTML = '<div><p>1 selected</p><button>Archive</button></div>';
  const ref = refOf('Archive');
  $('p').textContent = '2 selected';
  expect(refOf('Archive')).toBe(ref);
  expect((await act([{ click: ref }])).status).toBe('done');
});

test('it waits for the page to finish reacting', async () => {
  document.body.innerHTML = '<button>Load</button><p></p>';
  $('button').onclick = () => {
    $('p').setAttribute('aria-busy', 'true');
    setTimeout(() => {
      $('p').textContent = 'Loaded';
      $('p').removeAttribute('aria-busy');
    }, 400);
  };
  expect((await act([{ click: refOf('Load') }])).text).toContain('Loaded');
});

test('a page that never stops changing does not hold it up for long', async () => {
  document.body.innerHTML = '<button>Go</button><p></p>';
  const timer = setInterval(() => {
    $('p').textContent = `${performance.now()}`;
  }, 10);
  const start = performance.now();
  await act([{ click: refOf('Go') }]);
  clearInterval(timer);
  expect(performance.now() - start).toBeLessThan(2000);
});

test('a cancelled pointerdown stops the mouse events but not the click', async () => {
  document.body.innerHTML = '<button>Go</button>';
  const seen: string[] = [];
  $('button').onpointerdown = (event) => event.preventDefault();
  for (const type of ['mousedown', 'mouseup', 'click']) {
    $('button').addEventListener(type, () => seen.push(type));
  }
  await act([{ click: refOf('Go') }]);
  expect(seen).toEqual(['click']);
});

test('rows made of plain elements are told apart too', async () => {
  const row = (name: string) =>
    `<div><span>${name}</span><div><button>Edit</button><button>Delete</button></div></div>`;
  document.body.innerHTML = `<div>${row('Ann')}${row('Bo')}</div>`;
  const ref = refOf('Edit');
  for (const name of document.querySelectorAll('span')) name.textContent += ' Smith';
  expect((await act([{ click: ref }])).status).toBe('not_found');
});
