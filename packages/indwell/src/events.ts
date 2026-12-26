/** Sends what a mouse click sends, in the same order. Many components ignore a bare click(). */
export function clickOn(target: Element, x: number, y: number): void {
  const init = {
    bubbles: true,
    button: 0,
    cancelable: true,
    clientX: x,
    clientY: y,
    composed: true,
    detail: 1,
    view: window,
  };
  const pointer = {
    ...init,
    height: 1,
    isPrimary: true,
    pointerId: 1,
    pointerType: 'mouse',
    width: 1,
  };
  const send = (type: string, buttons = 0) =>
    target.dispatchEvent(
      type.startsWith('pointer')
        ? new PointerEvent(type, { ...pointer, buttons, detail: 0, pressure: buttons / 2 })
        : new MouseEvent(type, { ...init, buttons }),
    );

  for (const type of ['pointerover', 'mouseover', 'pointermove', 'mousemove']) send(type);
  // Cancelling pointerdown also cancels the mouse events that would follow it, but not the click.
  const sendsMouse = send('pointerdown', 1);
  if (!sendsMouse || send('mousedown', 1)) focusNear(target);
  send('pointerup');
  if (sendsMouse) send('mouseup');
  target.dispatchEvent(new PointerEvent('click', { ...pointer, detail: 1 }));
}

function focusNear(target: Element): void {
  for (let element: Element | null = target; element; element = element.parentElement) {
    if (!(element instanceof HTMLElement)) continue;
    if (element instanceof HTMLLabelElement && element.control) element = element.control;
    (element as HTMLElement).focus({ preventScroll: true });
    if (element.matches(':focus-within')) return;
  }
  if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
}

/** Replaces what is in a field, the way typing would. */
export function typeInto(field: HTMLElement, value: string): void {
  field.focus({ preventScroll: true });
  const isField = field instanceof HTMLInputElement || field instanceof HTMLTextAreaElement;
  if (isField) {
    field.select();
  } else {
    getSelection()?.selectAllChildren(field);
  }
  // Old, but the only way to edit like a person does, so masks and undo keep working.
  document.execCommand(value ? 'insertText' : 'delete', false, value);
  // Dates, sliders and colours cannot be typed, so set those directly.
  if (isField && field.value !== value && !field.matches(textFields)) setValue(field, value);
}

const textFields =
  'textarea, input:not([type]), ' +
  ['email', 'number', 'password', 'search', 'tel', 'text', 'url']
    .map((type) => `input[type="${type}"]`)
    .join();

/** React only notices a new value that is set the way the browser does it. */
export function setValue(
  field: HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement,
  value: string,
): void {
  Object.getOwnPropertyDescriptor(Object.getPrototypeOf(field), 'value')?.set?.call(field, value);
  field.dispatchEvent(new Event('input', { bubbles: true, composed: true }));
  field.dispatchEvent(new Event('change', { bubbles: true }));
}

/** Presses a key. Browsers ignore made-up keys, so the common ones are carried out here. */
export function pressKey(target: Element, key: string): void {
  const init = {
    bubbles: true,
    cancelable: true,
    code: key === ' ' ? 'Space' : key,
    composed: true,
    key,
    view: window,
  };
  const goesOn = target.dispatchEvent(new KeyboardEvent('keydown', init));
  if (goesOn) defaultFor(target, key);
  const now = document.activeElement ?? document.body;
  now.dispatchEvent(new KeyboardEvent('keyup', init));
}

function defaultFor(target: Element, key: string): void {
  const presses = target.matches('button, a[href], summary, input[type="submit"]');
  const toggles = target.matches('input[type="checkbox"], input[type="radio"]');
  if ((key === 'Enter' && presses) || (key === ' ' && (presses || toggles))) {
    if (!(key === ' ' && target.matches('a'))) (target as HTMLElement).click();
  } else if (key === 'Enter' && target instanceof HTMLInputElement && target.form) {
    const { form } = target;
    const button = [...form.elements].find((element) =>
      element.matches('button:not([type]), [type="submit"], [type="image"]'),
    );
    if (button instanceof HTMLElement) button.click();
    else form.requestSubmit();
  } else if (key === 'Escape') {
    const dialog = [...document.querySelectorAll<HTMLDialogElement>('dialog:modal')].at(-1);
    const popover = [...document.querySelectorAll<HTMLElement>('[popover]:popover-open')].at(-1);
    if (popover && popover.popover !== 'manual') popover.hidePopover();
    else if (dialog?.dispatchEvent(new Event('cancel', { cancelable: true }))) dialog.close();
  } else if (target instanceof HTMLInputElement && target.type === 'range') {
    const before = target.value;
    const probe = target.cloneNode() as HTMLInputElement;
    probe.value = before;
    if (key === 'ArrowRight' || key === 'ArrowUp') probe.stepUp();
    if (key === 'ArrowLeft' || key === 'ArrowDown') probe.stepDown();
    if (probe.value !== before) setValue(target, probe.value);
  }
}
