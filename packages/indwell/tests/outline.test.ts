import { beforeEach, expect, test } from 'vitest';
import { page } from 'vitest/browser';
import { find, outline } from '../src/index';

beforeEach(async () => {
  await page.viewport(800, 600);
  document.body.replaceChildren();
});

/** The outline of some HTML, with refs numbered from 1 so they can be compared. */
function read(html: string, maxTokens?: number): string {
  document.body.innerHTML = html;
  return numbered(outline({ maxTokens }).text);
}

function numbered(text: string): string {
  let count = 0;
  return text.replace(/\[e\d+\]/g, () => `[e${++count}]`);
}

test('controls are listed with their name, value and state', () => {
  const text = read(`
    <nav aria-label="Main"><a href="#a" aria-current="page">Home</a></nav>
    <h1>Settings</h1>
    <p>Change   your <b>profile</b>.</p>
    <label>Name <input value="Jane"></label>
    <label><input type="checkbox" checked> Alerts</label>
    <label>Plan <select><option>Free</option><option selected>Pro</option></select></label>
    <button disabled>Save</button>
    <button aria-expanded="true">Menu</button>`);
  expect(text.split('\n')).toEqual([
    '- navigation "Main":',
    '  - link "Home" [current] [e1]',
    '- heading "Settings"',
    '- Change your',
    '- profile',
    '- .',
    '- textbox "Name" = "Jane" [e2]',
    '- checkbox "Alerts" [checked] [e3]',
    '- combobox "Plan" = "Pro" [e4]',
    '- button "Save" [disabled] [e5]',
    '- button "Menu" [expanded] [e6]',
  ]);
});

test('secret values never appear, wherever they could leak from', () => {
  const text = read(`
    <label>Password <input type="password" value="s3cret-a"></label>
    <label>Card <input autocomplete="cc-number" value="s3cret-b"></label>
    <label>Code <input autocomplete="section-x one-time-code" value="s3cret-c"></label>
    <label><input type="checkbox"> Remember <input type="password" value="s3cret-d"></label>
    <button>Copy <span data-indwell-secret>s3cret-e</span></button>
    <p data-indwell-secret>s3cret-f</p>
    <h2>Key <span data-indwell-secret>s3cret-g</span></h2>
    <div onclick="1">Show <span data-indwell-secret>s3cret-h</span></div>
    <button aria-labelledby="k">x</button><i id="k" data-indwell-secret>s3cret-i</i>
    <div data-indwell-secret><button>s3cret-j</button></div>
    <button data-indwell-secret>s3cret-k</button>
    <textarea aria-label="Notes" data-indwell-secret>s3cret-l</textarea>`);
  expect(text).not.toContain('s3cret');
  expect(text).toContain('textbox "Password" = [secret]');
  expect(text).toContain('textbox "Notes" = [secret]');
});

test('a password stays secret after "show password"', () => {
  document.body.innerHTML = '<label>Password <input type="password" value="s3cret"></label>';
  outline();
  document.querySelector('input')?.setAttribute('type', 'text');
  expect(outline().text).not.toContain('s3cret');
});

test('hidden and off-screen content is left out', () => {
  const text = read(`
    <button hidden>A</button>
    <button style="visibility: hidden">B</button>
    <div aria-hidden="true"><button>C</button></div>
    <div style="display: contents"><button>Shown</button></div>
    <div style="visibility: hidden">D<button style="visibility: visible">Also shown</button></div>
    <details><summary>More</summary><button>E</button></details>
    <div style="height: 2000px"></div>
    <button>F</button>`);
  expect(text).toContain('button "Shown"');
  expect(text).toContain('button "Also shown"');
  expect(text).toContain('(more content below)');
  expect(text).not.toMatch(/"[A-F]"|- D/);
});

test('rows are one line each, and rows out of view are counted', () => {
  const rows = Array.from({ length: 50 }, (_, i) => `<li>Item ${i} <button>Edit</button></li>`);
  document.body.innerHTML = `<ul id="box" style="height: 100px; overflow: auto; margin: 0; padding: 0;
    list-style: none; font: 10px/20px sans-serif">${rows.join('')}</ul>`;
  for (const button of document.querySelectorAll('button')) {
    button.style.cssText = 'height: 16px; padding: 0; border: 0; vertical-align: top';
  }
  const box = document.querySelector('#box') as HTMLElement;
  const height = box.querySelector('li')?.getBoundingClientRect().height ?? 0;
  box.style.height = `${height * 5}px`;
  box.scrollTop = height * 10;
  expect(numbered(outline().text).split('\n')).toEqual([
    '- (10 more rows above) [e1]',
    '- Item 10 | button "Edit" [e2]',
    '- Item 11 | button "Edit" [e3]',
    '- Item 12 | button "Edit" [e4]',
    '- Item 13 | button "Edit" [e5]',
    '- Item 14 | button "Edit" [e6]',
    '- (35 more rows below) [e7]',
  ]);
});

test('plain elements used as buttons are included', () => {
  const text = read(`
    <div onclick="1">Archive</div>
    <div style="cursor: pointer"><span>Pin</span> <span>it</span></div>
    <div tabindex="0">Focus me</div>`);
  expect(text.split('\n')).toEqual([
    '- clickable "Archive" [e1]',
    '- clickable "Pin it" [e2]',
    '- clickable "Focus me" [e3]',
  ]);
});

test('only an open modal dialog is described', () => {
  document.body.innerHTML = `<button>Behind</button>
    <dialog aria-label="Sure?"><button>Yes</button></dialog>`;
  document.querySelector('dialog')?.showModal();
  expect(numbered(outline().text).split('\n')).toEqual([
    '- dialog "Sure?":',
    '  - button "Yes" [e1]',
  ]);
});

test('shadow DOM and slotted content are read once', () => {
  document.body.innerHTML = '<div id="host"><b>Slotted</b></div>';
  const root = document.querySelector('#host')?.attachShadow({ mode: 'open' });
  if (root) root.innerHTML = '<button>Inside</button><slot></slot>';
  expect(numbered(outline().text)).toBe('- button "Inside" [e1]\n- Slotted');
});

test('names from CSS are read like browsers do', () => {
  const text = read(`<style>
      #a::before { content: "\\2192  Go"; }
      #b::before { content: url(data:,) / "Star"; }
      #c::after { content: attr(data-count) " new"; }
    </style>
    <button id="a"></button><button id="b"></button><button id="c" data-count="3">Mail</button>`);
  expect(text).toContain('button "→ Go"');
  expect(text).toContain('button "Star"');
  expect(text).toContain('button "Mail3 new"');
});

test('a ref stays while the element is the same thing, and changes when it is not', () => {
  document.body.innerHTML = '<button>Alpha</button>';
  const button = document.querySelector('button') as HTMLButtonElement;
  const refOf = () => [...outline().elements].find(([, element]) => element === button)?.[0];
  const first = refOf();
  expect(first).toMatch(/^e\d+$/);
  expect(refOf()).toBe(first);
  button.textContent = 'Beta';
  expect(refOf()).not.toBe(first);
});

test('a page that is too long loses rows before anything else', () => {
  const rows = Array.from({ length: 200 }, (_, i) => `<li>Row number ${i}</li>`).join('');
  const text = read(
    `<div style="font-size: 1px; line-height: 1px"><ul>${rows}</ul><button>Save</button></div>`,
    200,
  );
  expect(text.length).toBeLessThanOrEqual(600);
  expect(text).toContain('button "Save"');
  expect(text).toContain('outline shortened');
});

test('buttons inside something clickable keep their own refs', () => {
  const text = read(`<div onclick="1"><b>Card</b><button>Pay</button></div>
    <ul><li style="cursor: pointer">Ann <button>Edit</button></li><li onclick="1">Bo</li></ul>`);
  expect(text.split('\n')).toEqual([
    '- clickable [e1]',
    '  - Card',
    '  - button "Pay" [e2]',
    '- clickable [e3] | Ann | button "Edit" [e4]',
    '- clickable [e5] | Bo',
  ]);
});

test('a select made from a button shows its choice, unless it is secret', () => {
  const select = (attribute: string) =>
    `<button role="combobox" aria-label="Plan" ${attribute}><span>Pro</span><i aria-hidden="true">▼</i></button>`;
  expect(read(select(''))).toBe('- combobox "Plan" = "Pro" [e1]');
  expect(read(select('data-indwell-secret'))).not.toContain('Pro');
});

test('boxes around fields and dialogs are not listed as clickable', () => {
  const text = read(`<div onclick="1"><input aria-label="Name"><b aria-hidden="true">*</b></div>
    <div style="cursor: pointer"><label for="a">Agree</label><input id="a" type="checkbox"></div>
    <div onclick="1"><div tabindex="0"></div><div role="dialog" aria-label="Edit">Hi <button>OK</button></div></div>
    <div onclick="1"><img alt="Cat" src="data:,"><button>Like</button></div>`);
  expect(text.split('\n')).toEqual([
    '- textbox "Name" [e1]',
    '- checkbox "Agree" [e2]',
    '- dialog "Edit":',
    '  - Hi',
    '  - button "OK" [e3]',
    '- clickable [e4]',
    '  - img "Cat"',
    '  - button "Like" [e5]',
  ]);
});

test('a page that is turned off behind a dialog is left out', () => {
  const page = '<main inert><button>Pay</button></main><div role="dialog">Sure?</div>';
  expect(read(page)).toBe('- dialog:\n  - Sure?');
  expect(find('pay').total).toBe(0);
});

test('real controls hidden behind drawn ones are listed', () => {
  const hidden =
    'position: absolute; width: 1px; height: 1px; margin: -1px; overflow: hidden; clip-path: inset(50%)';
  const text = read(
    `<label><span style="${hidden}"><input type="checkbox" checked></span><i>✓</i> Agree</label>`,
  );
  expect(text).toMatch(/^- checkbox ".*Agree" \[checked\] \[e1\]$/);
});

test('a select made from a plain button is told apart from its choice', () => {
  const text = read(`<span id="l" onclick="1">Status</span>
    <button aria-haspopup="listbox" aria-labelledby="v l"><span id="v">Pending</span></button>
    <button aria-haspopup="listbox">Sort by</button>`);
  expect(text.split('\n')).toEqual([
    '- Status',
    '- combobox "Status" = "Pending" [e1]',
    '- button "Sort by" [e2]',
  ]);
});

test('a list of choices that can be focused still shows its choices', () => {
  const text = read(`<div role="listbox" aria-label="Plan" tabindex="0">
    <div role="option">Free</div><div role="option">Pro</div></div>`);
  expect(text.split('\n')).toEqual([
    '- listbox "Plan":',
    '  - option "Free" [e1]',
    '  - option "Pro" [e2]',
  ]);
});

const cover = '<div style="position: fixed; inset: 0; background: #0006"></div>';
const box = 'position: fixed; top: 200px; left: 200px; width: 200px';

test.each([
  [
    'next to its dimmed layer',
    `<main>Hi <button>Pay</button></main>${cover}
    <div style="${box}">Sure? <button>Yes</button></div>`,
  ],
  [
    'inside its dimmed layer',
    `<main><a href="#">Pay</a></main>
    <div style="position: fixed; inset: 0; display: grid"><p>Sure? <button>Yes</button></p></div>`,
  ],
  [
    'inside the page',
    `<main style="position: relative; height: 900px"><button>Pay</button>
    ${cover}<div style="${box}">Sure? <button>Yes</button></div></main>`,
  ],
  [
    'in the middle of a page that is its own layer',
    `<main style="position: relative; height: 600px">
    <button>Pay</button><div style="${box}; top: 280px; left: 380px; z-index: 2">Sure? <button>Yes</button></div>
    </main><div style="position: fixed; inset: 0; z-index: 1"></div>`,
  ],
  [
    'in a wrapper that lets clicks through',
    `<button>Pay</button>${cover}
    <div style="position: fixed; inset: 0; pointer-events: none">
    <p style="pointer-events: auto; width: 200px">Sure? <button>Yes</button></p></div>`,
  ],
])('a home-made dialog hides the page behind it: %s', (_name, html) => {
  expect(read(html).split('\n')).toEqual([
    '- Sure?',
    '- button "Yes" [e1]',
    '(the page behind this is covered)',
  ]);
  expect(find('pay').total).toBe(0);
  expect(find('yes').total).toBe(1);
});

test('a full-screen background or app frame does not hide the page', () => {
  const background = '<div style="position: fixed; inset: 0; z-index: -1"></div>';
  expect(read(`${background}<button>Pay</button>`)).toBe('- button "Pay" [e1]');
  const lower = '<div style="position: fixed; inset: 0"></div>';
  expect(read(`${lower}<p style="position: relative"><button>Pay</button></p>`)).toBe(
    '- button "Pay" [e1]',
  );
  const frame = '<div style="position: fixed; inset: 0"><button>Pay</button></div>';
  expect(read(frame)).toBe('- button "Pay" [e1]');
});

test('a layer that lets clicks through does not hide the page', () => {
  const layer = '<div style="position: fixed; inset: 0; pointer-events: none"></div>';
  expect(read(`<button>Pay</button>${layer}`)).toBe('- button "Pay" [e1]');
});

test('fixed items are listed when what they are in has scrolled away', () => {
  document.body.innerHTML = `<section style="height: 100px"><div><button style="${box}">Chat</button>
    <button>Gone</button></div></section><p style="height: 2000px">Story</p>`;
  scrollTo(0, 500);
  const { text } = outline();
  expect(text).toMatch(/button "Chat" \[e\d+\]/);
  expect(text).not.toContain('Gone');
  scrollTo(0, 0);
});

test('fixed items are not cut off by the scroll box they are in', () => {
  const text = read(`<div style="height: 50px; overflow: auto">Top
    <div style="${box}"><button>Chat</button></div></div>`);
  expect(text).toContain('button "Chat"');
});
