import { describeChanges, refsIn } from './changes';
import { clickOn, pressKey, setValue, typeInto } from './events';
import { clean, dialogs, isOff, readScreen, shorten, textOf, Walker } from './outline';
import { beginAriaCaches, endAriaCaches, getAriaDisabled } from './playwright/role-utils';
import { type Known, knownElement, knownRef } from './refs';
import { isSecret } from './secret';
import { isAnimating, nextFrame, settleAfter } from './settle';

/** One thing to do. Refs come from the outline, `find`, `readRows` or an earlier `act`. */
export type Step =
  | { click: string }
  /** Replaces what is in a field. */
  | { type: string; into: string }
  /** Picks a choice in a select, by its name. */
  | { choose: string; in: string }
  /** Presses a key, such as Enter, Escape or ArrowDown, where the focus is or on something. */
  | { press: string; on?: string };

export interface ActOptions {
  /** The most tokens to describe the changes with, estimated from the text. Defaults to 2,000. */
  maxTokens?: number;
}

export interface Acted {
  /**
   * `done` if every step ran. Otherwise why the first one that didn't was stopped: `blocked` if
   * something is in the way, `not_found` if it is gone or is something else now, and `ambiguous`
   * if several things could be meant.
   */
  status: 'done' | 'blocked' | 'not_found' | 'ambiguous';
  /** How many steps ran. */
  steps: number;
  /** What happened and what changed on screen, written like the outline. */
  text: string;
  /** The element behind each ref in the text. */
  elements: Map<string, Element>;
}

/** Why a step cannot run. */
class Stop {
  constructor(
    readonly status: Exclude<Acted['status'], 'done'>,
    readonly reason: string,
  ) {}
}

const maxWaitForChoices = 2000;
let queue: Promise<unknown> = Promise.resolve();

/** Runs steps in order, stopping at the first one that cannot be done, and says what changed. */
export function act(steps: Step[], options: ActOptions = {}): Promise<Acted> {
  const run = queue.then(() => runSteps(steps, options));
  // Two sets of steps at once would get in each other's way.
  queue = run.catch(() => {});
  return run;
}

async function runSteps(steps: Step[], { maxTokens = 2000 }: ActOptions): Promise<Acted> {
  const before = readScreen();
  let done = 0;
  let stop: Stop | undefined;
  for (const step of steps) {
    stop = await runStep(step);
    if (stop) break;
    done++;
  }
  const after = readScreen();
  const count = `${done} of ${steps.length} ${steps.length === 1 ? 'step' : 'steps'}`;
  const heading = stop ? `Stopped after ${count}: ${stop.reason}` : `Did ${count}.`;
  const text = `${heading}\n${describeChanges(before.lines, after.lines, maxTokens)}`;
  const elements = new Map<string, Element>();
  for (const ref of refsIn(text)) {
    const element = after.elements.get(ref);
    if (element) elements.set(ref, element);
  }
  return { status: stop?.status ?? 'done', steps: done, text, elements };
}

async function runStep(step: Step): Promise<Stop | undefined> {
  if ('click' in step) {
    const place = await reach(step.click);
    if (place instanceof Stop) return place;
    await settleAfter(() => clickOn(place.hit, place.x, place.y));
    return undefined;
  }
  if ('type' in step) return typeStep(step.type, step.into);
  if ('choose' in step) return chooseStep(step.choose, step.in);
  if (step.on === undefined) {
    await settleAfter(() => pressKey(document.activeElement ?? document.body, step.press));
    return undefined;
  }
  const place = await reach(step.on);
  if (place instanceof Stop) return place;
  await settleAfter(() => {
    if (place.element instanceof HTMLElement) place.element.focus({ preventScroll: true });
    pressKey(place.element, step.press);
  });
  return undefined;
}

async function typeStep(value: string, ref: string): Promise<Stop | undefined> {
  const place = await reach(ref);
  if (place instanceof Stop) return place;
  const { element } = place;
  const isField =
    element instanceof HTMLTextAreaElement ||
    (element instanceof HTMLInputElement && !element.matches(notTyped)) ||
    (element instanceof HTMLElement && element.isContentEditable);
  if (!isField) return new Stop('blocked', `${ref} is not something to type into.`);
  if ('readOnly' in element && element.readOnly) return new Stop('blocked', `${ref} is read-only.`);
  await settleAfter(() => typeInto(element, value));
  return undefined;
}

const notTyped = ['button', 'checkbox', 'file', 'image', 'radio', 'reset', 'submit']
  .map((type) => `[type="${type}"]`)
  .join();

async function chooseStep(name: string, ref: string): Promise<Stop | undefined> {
  const place = await reach(ref);
  if (place instanceof Stop) return place;
  const { element } = place;
  if (element instanceof HTMLSelectElement) {
    const options = [...element.options].filter((option) => !option.disabled);
    const option = pick(options, name, ({ label }) => label);
    if (option instanceof Stop) return option;
    await settleAfter(() => {
      element.focus({ preventScroll: true });
      if (!element.multiple) setValue(element, option.value);
      else {
        option.selected = true;
        element.dispatchEvent(new Event('change', { bubbles: true }));
      }
    });
    return undefined;
  }

  if (element instanceof HTMLInputElement) {
    const stop = await typeStep(name, ref);
    if (stop) return stop;
  } else if (element.getAttribute('aria-expanded') !== 'true') {
    await settleAfter(() => clickOn(place.hit, place.x, place.y));
  }
  const deadline = performance.now() + maxWaitForChoices;
  for (;;) {
    const choices = [...readScreen().elements.keys()]
      .map(knownRef)
      .filter((known) => known?.identity.startsWith('option ')) as Known[];
    const choice = pick(choices, name, ({ identity }) => identity.slice('option '.length));
    if (!(choice instanceof Stop)) return runStep({ click: choice.ref });
    if (choice.status === 'ambiguous' || performance.now() > deadline) return choice;
    await nextFrame();
  }
}

/** Finds the one choice with a name, ignoring capitals only if nothing matches exactly. */
function pick<T>(choices: T[], name: string, nameOf: (choice: T) => string): T | Stop {
  const wanted = clean(name);
  let matches = choices.filter((choice) => clean(nameOf(choice)) === wanted);
  if (matches.length === 0) {
    const lower = wanted.toLowerCase();
    matches = choices.filter((choice) => clean(nameOf(choice)).toLowerCase() === lower);
  }
  if (matches.length > 1) return new Stop('ambiguous', `Several choices are called "${name}".`);
  return matches[0] ?? new Stop('not_found', `There is no choice called "${name}".`);
}

interface Place {
  element: Element;
  /** What a click there lands on, which can be a part of the element or its label. */
  hit: Element;
  x: number;
  y: number;
}

/** Finds the element behind a ref and makes sure a person could click it now. */
async function reach(ref: string): Promise<Place | Stop> {
  const element = resolve(ref);
  if (element instanceof Stop) return element;
  if (isDisabled(element)) return new Stop('blocked', `${ref} is disabled.`);
  const box = boxFor(element);
  if (!box) return new Stop('blocked', `${ref} is hidden.`);
  if (!hitAt(element, box)) {
    box.scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'instant' });
    await nextFrame();
  }
  const deadline = performance.now() + 1000;
  while (isAnimating(box) && performance.now() < deadline) await nextFrame();
  return hitAt(element, box) ?? new Stop('blocked', `${ref} is ${coverOf(box)}.`);
}

function resolve(ref: string): Element | Stop {
  const known = knownRef(ref);
  if (!known) return new Stop('not_found', `There is no ${ref}. Read the page again.`);
  if (known.identity === 'list') {
    return new Stop('blocked', `${ref} is a list. Read its rows instead.`);
  }
  const { identity, context } = known;
  const element = known.element.deref();
  if (element?.isConnected) {
    for (let part: Element | null = element; part; part = part.parentElement) {
      if (isOff(part)) return new Stop('blocked', `${ref} is behind something else that is open.`);
    }
    // Describing it again gives it a new ref if it is something else now.
    describe(element);
    if (knownElement(element)?.ref === ref) return element;
  }
  // Apps often replace an element with a new one that is the same to a person.
  const same = [...readScreen().elements.values()].filter((other) => {
    const now = knownElement(other);
    return now?.identity === identity && now.context === context;
  });
  if (same.length > 1) return new Stop('ambiguous', `${ref} is gone, and several others match it.`);
  return same[0] ?? new Stop('not_found', `${ref} is gone, or is something else now.`);
}

function describe(element: Element): string {
  beginAriaCaches();
  try {
    return new Walker().describe(element, new Set());
  } finally {
    endAriaCaches();
  }
}

function isDisabled(element: Element): boolean {
  beginAriaCaches();
  try {
    return getAriaDisabled(element);
  } finally {
    endAriaCaches();
  }
}

/** Some libraries hide the real checkbox or slider and draw their own, so use what they drew. */
function boxFor(element: Element): Element | undefined {
  if (element instanceof HTMLInputElement && element.matches(drawnOver)) {
    if (isSeen(element) && hitAt(element, element)) return element;
    const label = element.labels?.[0];
    if (label && isSeen(label)) return label;
    let around = element.parentElement;
    while (around && around.querySelectorAll('input').length === 1) {
      if (isSeen(around)) return around;
      around = around.parentElement;
    }
  }
  return element.checkVisibility({ visibilityProperty: true }) ? element : undefined;
}

const drawnOver = '[type="checkbox"], [type="radio"], [type="range"]';

function isSeen(element: Element): boolean {
  const { width, height } = element.getBoundingClientRect();
  const isVisible = element.checkVisibility({ opacityProperty: true, visibilityProperty: true });
  return width > 1 && height > 1 && isVisible;
}

/** Where a click would land on something, or nothing if all of it is covered or off screen. */
function hitAt(element: Element, box: Element): Place | undefined {
  // A link can wrap over several lines, and then its middle may not be on it.
  for (const rect of [box.getBoundingClientRect(), ...box.getClientRects()]) {
    const x = (Math.max(rect.left, 0) + Math.min(rect.right, innerWidth)) / 2;
    const y = (Math.max(rect.top, 0) + Math.min(rect.bottom, innerHeight)) / 2;
    if (rect.right <= 0 || rect.bottom <= 0 || rect.left >= innerWidth || rect.top >= innerHeight) {
      continue;
    }
    const hit = elementAt(x, y);
    if (!hit) continue;
    const label = hit.closest('label');
    const isItsLabel = label !== null && label.control === element;
    if (isInside(hit, box) || isItsLabel) return { element, hit, x, y };
  }
  return undefined;
}

function elementAt(x: number, y: number): Element | null {
  let hit = document.elementFromPoint(x, y);
  while (hit?.shadowRoot) {
    const inner = hit.shadowRoot.elementFromPoint(x, y);
    if (!inner || inner === hit) break;
    hit = inner;
  }
  return hit;
}

function isInside(element: Element, outer: Element): boolean {
  for (let part: Node | null = element; part; ) {
    if (part === outer) return true;
    part = part instanceof ShadowRoot ? part.host : part.parentNode;
  }
  return false;
}

/** Says what is in the way of something. */
function coverOf(box: Element): string {
  const { left, top, width, height } = box.getBoundingClientRect();
  const hit = elementAt(left + width / 2, top + height / 2);
  if (!hit || hit.contains(box)) return 'not somewhere it can be clicked';
  const cover = hit.closest(dialogs) ?? hit;
  const words = isSecret(cover) ? '' : shorten(clean(textOf(cover)));
  return words ? `covered by something that says ${JSON.stringify(words)}` : 'covered by something';
}
