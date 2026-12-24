import { beforeEach, expect, test } from 'vitest';
import { page } from 'vitest/browser';
import { type FindOptions, find, outline } from '../src/index';

beforeEach(async () => {
  await page.viewport(800, 600);
  document.body.replaceChildren();
});

/** The lines found in some HTML, with refs numbered from 1 so they can be compared. */
function search(html: string, query: string, options?: FindOptions): string[] {
  document.body.innerHTML = html;
  let count = 0;
  return find(query, options)
    .text.replace(/\[e\d+\]/g, () => `[e${++count}]`)
    .split('\n');
}

function table(rows: number): string {
  const row = (i: number) =>
    `<tr><td>Invoice ${i}</td><td><input aria-label="Owner" value="Person ${i}"></td>
      <td><button aria-label="Archive ${i}"><i></i></button></td></tr>`;
  return `<table>${Array.from({ length: rows }, (_, i) => row(i)).join('')}</table>`;
}

test('rows out of view are found by text, by value and by a button name', () => {
  const line = '- Invoice 170 | textbox "Owner" = "Person 170" [e1] | button "Archive 170" [e2]';
  for (const query of ['invoice 170', 'PERSON 170', 'archive  170', '170 owner invoice']) {
    expect(search(table(200), query)).toEqual(['1 match:', line]);
  }
});

test('finding does not scroll the page, and its refs lead to the right elements', () => {
  document.body.innerHTML = table(200);
  const { elements } = find('archive 170');
  expect(scrollY).toBe(0);
  const names = [...elements.values()].map((element) => element.getAttribute('aria-label'));
  expect(names).toEqual(['Owner', 'Archive 170']);
  expect(elements.values().next().value).toBe(document.querySelectorAll('input')[170]);
});

test('an element has the same ref in the outline and in a search', () => {
  document.body.innerHTML = '<button>Save</button>';
  expect([...find('save').elements.keys()]).toEqual([...outline().elements.keys()]);
});

test('whole words come first, and the rest are counted', () => {
  const lines = search(table(200), 'invoice 7', { limit: 3 });
  expect(lines[0]).toBe('38 matches, showing the first 3:');
  expect(lines[1]).toContain('Invoice 7 |');
  expect(lines).toHaveLength(4);
});

test('refs are not searched', () => {
  document.body.innerHTML = '<button>Save</button>';
  const ref = [...find('save').elements.keys()][0] as string;
  expect(find(ref).total).toBe(0);
  expect(find(ref.slice(1)).total).toBe(0);
});

test('a search never finds, shows or confirms a secret', () => {
  const html = `
    <label>Password <input type="password" value="s3cret-a"></label>
    <label>Card <input autocomplete="cc-number" value="s3cret-b"></label>
    <label><input type="checkbox"> Remember <input type="password" value="s3cret-c"></label>
    <button>Copy <span data-indwell-secret>s3cret-d</span></button>
    <p data-indwell-secret>s3cret-e</p>
    <div data-indwell-secret><p><button>s3cret-f</button></p></div>
    <button data-indwell-secret aria-label="s3cret-g">x</button>
    <button aria-labelledby="k">Key</button><i id="k" data-indwell-secret>s3cret-h</i>
    <button aria-labelledby="m">Key</button><p id="m">Mine <b data-indwell-secret>s3cret-i</b></p>
    <textarea aria-label="Notes" data-indwell-secret>s3cret-j</textarea>
    <ul><li>Token <input type="password" value="s3cret-k"><button>Show</button></li></ul>`;
  document.body.innerHTML = html;
  for (const query of ['s3cret', 's3', 'copy s3cret', 'token s3cret-k', 'cret-i']) {
    expect(find(query)).toMatchObject({ total: 0, text: 'No matches.' });
  }
  for (const query of ['password', 'card', 'copy', 'token', 'mine', 'remember']) {
    const { text, total } = find(query);
    expect(total, query).toBeGreaterThan(0);
    expect(text).not.toContain('s3cret');
  }
});

test('hidden content is not found', () => {
  const html = `<p hidden>zebra</p><p style="visibility: hidden">zebra</p>
    <div style="display: none"><ul><li>zebra</li></ul></div>
    <div aria-hidden="true"><button>zebra</button></div>
    <script type="text/plain">zebra</script><template>zebra</template>
    <details><summary>More</summary><p>zebra</p></details>
    <input type="hidden" value="zebra"><input type="checkbox" value="zebra">`;
  expect(search(html, 'zebra')).toEqual(['No matches.']);
});

test('a field is found by its label, wherever the label is', () => {
  const html = `<label for="a">Work email</label><p>Filler</p><input id="a" value="jo@example.com">
    <label>Plan <select><option>Free</option><option selected>Pro</option></select></label>
    <span id="c">Billing city</span><input aria-labelledby="c">`;
  expect(search(html, 'work email')).toEqual([
    '1 match:',
    '- textbox "Work email" = "jo@example.com" [e1]',
  ]);
  expect(search(html, 'plan pro')).toEqual(['1 match:', '- combobox "Plan" = "Pro" [e1]']);
  expect(search(html, 'free')).toEqual(['No matches.']);
  expect(search(html, 'billing city')).toContain('- textbox "Billing city" [e1]');
});

test('text around other matches is described without repeating them', () => {
  const html = `<div>Orders today<ul><li>First order</li><li>Second order</li></ul></div>`;
  expect(search(html, 'order')).toEqual([
    '3 matches:',
    '- First order',
    '- Second order',
    '- Orders today',
  ]);
});

test('text split by formatting is found as one piece', () => {
  expect(search('<p>Pay <b>Acme</b> <a href="#">now</a> or later</p>', 'pay acme later')).toEqual([
    '1 match:',
    '- Pay | Acme | or later',
  ]);
});

test('only an open modal dialog is searched', () => {
  document.body.innerHTML = '<button>Send behind</button><dialog><button>Send</button></dialog>';
  document.querySelector('dialog')?.showModal();
  expect(find('send').total).toBe(1);
});

test('shadow DOM and slotted content are searched once', () => {
  document.body.innerHTML = '<div id="host"><b>Slotted text</b></div>';
  const root = document.querySelector('#host')?.attachShadow({ mode: 'open' });
  if (root) root.innerHTML = '<button>Inside text</button><slot></slot>';
  expect(find('text').total).toBe(2);
});

test('an empty search and a search with no match both say so', () => {
  document.body.innerHTML = '<p>Hello</p>';
  expect(find('  ')).toMatchObject({ total: 0, text: 'No matches.' });
  expect(find('goodbye')).toMatchObject({ total: 0, text: 'No matches.' });
});

test('results stay inside the token limit', () => {
  const lines = search(table(200), 'invoice', { limit: 200, maxTokens: 400 });
  expect(lines.join('\n').length).toBeLessThanOrEqual(1000);
  expect(lines[0]).toContain('200 matches');
  expect(lines.at(-1)).toContain('shortened');
});
