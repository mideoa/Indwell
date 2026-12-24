import { afterEach, expect, test } from 'vitest';
import { userEvent } from 'vitest/browser';

// Indwell depends on real layout and input, which simulated DOMs don't have.

afterEach(() => {
  document.body.replaceChildren();
});

function addButton(): HTMLButtonElement {
  const button = document.createElement('button');
  button.textContent = 'Save';
  button.style.cssText = 'position: fixed; left: 20px; top: 20px; width: 100px; height: 40px';
  document.body.append(button);
  return button;
}

test('layout is real, so a covered button can be detected', () => {
  const button = addButton();
  expect(document.elementFromPoint(70, 40)).toBe(button);

  const cover = document.createElement('div');
  cover.style.cssText = 'position: fixed; inset: 0';
  document.body.append(cover);
  expect(document.elementFromPoint(70, 40)).toBe(cover);
});

test('a click is trusted and sends the full pointer and mouse sequence', async () => {
  const button = addButton();
  const types = ['pointerdown', 'mousedown', 'pointerup', 'mouseup', 'click'];
  const seen: Array<[type: string, trusted: boolean]> = [];
  for (const type of types) {
    button.addEventListener(type, (event) => seen.push([event.type, event.isTrusted]));
  }

  await userEvent.click(button);
  expect(seen).toEqual(types.map((type) => [type, true]));
});
