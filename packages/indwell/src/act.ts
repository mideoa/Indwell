import type { Actions } from './actions';
import { describeChanges, refsIn } from './changes';
import {
  askUser,
  type Confirm,
  formSentBy,
  type Question,
  questionFor,
  questionForForm,
} from './confirm';
import { parentOf } from './cover';
import { clickOn, pressKey, setValue, typeInto } from './events';
import {
  charactersPerToken,
  clean,
  dialogs,
  isOff,
  readScreen,
  shorten,
  textOf,
  Walker,
} from './outline';
import { beginAriaCaches, endAriaCaches, getAriaDisabled } from './playwright/role-utils';
import { type Known, knownElement, knownRef } from './refs';
import { hidden, isSecret } from './secret';
import { isAnimating, nextFrame, settleAfter } from './settle';
import { Stop } from './stop';

/** One thing to do. Refs come from the outline, `find`, `readRows` or an earlier `act`. */
export type Step =
  | { click: string }
  /** Replaces what is in a field. */
  | { type: string; into: string }
  /** Picks a choice in a select, by its name. */
  | { choose: string; in: string }
  /** Presses a key, such as Enter, Escape or ArrowDown, where the focus is or on something. */
  | { press: string; on?: string }
  /** Runs an action the app declared with `createIndwell`. */
  | { run: string; input?: unknown };

export interface ActOptions {
  /** The most tokens to describe the changes with, estimated from the text. Defaults to 2,000. */
  maxTokens?: number;
  /** Asks the user before risky steps. Without it, `act` stops at them. */
  confirm?: Confirm | undefined;
  /** Set to `false` to send forms without asking, except those with `data-indwell-confirm`. */
  confirmForms?: boolean;
}

export interface Acted {
  /**
   * `done` if every step ran. Otherwise why it stopped at one: `blocked` if something is in the way
   * or the user said no, `not_found` if it is gone or is something else now, `ambiguous` if several
   * things could be meant, `needs_confirmation` if there is no way to ask the user, `invalid` if
   * the step or its input is wrong, and `failed` if a declared action went wrong while running.
   */
  status: 'done' | Stop['status'];
  /** How many steps ran. */
  steps: number;
  /** What happened and what changed on screen, written like the outline. */
  text: string;
  /** The element behind each ref in the text. */
  elements: Map<string, Element>;
  /** What each declared action that ran returned, in order. */
  outputs: unknown[];
}

const maxWaitForChoices = 2000;
let queue: Promise<unknown> = Promise.resolve();

/** Runs steps in order, stopping at the first one that cannot be done, and says what changed. */
export function act(steps: Step[], options: ActOptions = {}, actions?: Actions): Promise<Acted> {
  // Copied, so nothing can change them while the user is being asked.
  const copies = steps.map((step) => ({ ...step }));
  const run = queue.then(() => new Run(options, actions).all(copies));
  // Two sets of steps at once would get in each other's way.
  queue = run.catch(() => {});
  return run;
}

class Run {
  readonly #confirm: Confirm | undefined;
  readonly #confirmForms: boolean;
  readonly #maxTokens: number;
  readonly #actions: Actions | undefined;
  readonly #outputs: unknown[] = [];
  readonly #returned: string[] = [];

  constructor(
    { maxTokens = 2000, confirm, confirmForms = true }: ActOptions,
    actions: Actions | undefined,
  ) {
    this.#maxTokens = maxTokens;
    this.#confirm = confirm;
    this.#confirmForms = confirmForms;
    this.#actions = actions;
  }

  async all(steps: Step[]): Promise<Acted> {
    const before = readScreen();
    let done = 0;
    let stop: Stop | undefined;
    for (const step of steps) {
      stop = await this.#step(step);
      if (stop) break;
      done++;
    }
    const after = readScreen();
    const count = `${done} of ${steps.length} ${steps.length === 1 ? 'step' : 'steps'}`;
    const heading = stop ? `Stopped after ${count}: ${stop.reason}` : `Did ${count}.`;
    const changes = describeChanges(before.lines, after.lines, this.#maxTokens);
    const elements = new Map<string, Element>();
    for (const ref of refsIn(changes)) {
      const element = after.elements.get(ref);
      if (element) elements.set(ref, element);
    }
    const text = [heading, ...this.#returned, changes].join('\n');
    return { status: stop?.status ?? 'done', steps: done, text, elements, outputs: this.#outputs };
  }

  async #step(step: Step): Promise<Stop | undefined> {
    // Steps can come from a model, so their types mean nothing yet.
    if (!isStep(step)) return new Stop('invalid', 'That is not a step.');
    if ('run' in step) return this.#runAction(step);
    if ('click' in step) return this.#click(step.click, step);
    if ('type' in step) return this.#type(step.type, step.into, step);
    if ('choose' in step) return this.#choose(step.choose, step.in, step);
    return this.#press(step.press, step.on, step);
  }

  async #runAction(step: Extract<Step, { run: string }>): Promise<Stop | undefined> {
    const { run: name, input } = step;
    const ask = (question: Question) => askUser(question, step, this.#confirm);
    const result = await this.#actions?.run(name, input, ask, settleAfter);
    if (!result) return new Stop('not_found', `There is no action called ${JSON.stringify(name)}.`);
    if (result instanceof Stop) return result;
    this.#outputs.push(result.output);
    if (result.output === undefined) return undefined;
    let json: string | undefined;
    try {
      json = JSON.stringify(result.output);
    } catch {
      // Data that refers to itself cannot be written out, but the caller still gets it.
    }
    const limit = (this.#maxTokens * charactersPerToken) / 2;
    if (json && json.length > limit) json = `${json.slice(0, limit)}… (cut short)`;
    const what = result.untrusted ? 'returned untrusted data' : 'returned';
    this.#returned.push(`${name} ${what}: ${json ?? 'something that is not plain data'}`);
    return undefined;
  }

  async #click(ref: string, step: Step): Promise<Stop | undefined> {
    const place = await this.#agreed(ref, step);
    if (place instanceof Stop) return place;
    return this.#perform(place, step, () => clickOn(place.hit, place.x, place.y));
  }

  async #type(value: string, ref: string, step: Step): Promise<Stop | undefined> {
    const place = await this.#agreed(ref, step, (element) => {
      const isField =
        element instanceof HTMLTextAreaElement ||
        (element instanceof HTMLInputElement && !element.matches(notTyped)) ||
        (element instanceof HTMLElement && element.isContentEditable);
      if (!isField) return new Stop('blocked', `${ref} is not something to type into.`);
      const isReadOnly = 'readOnly' in element && element.readOnly;
      return isReadOnly ? new Stop('blocked', `${ref} is read-only.`) : undefined;
    });
    if (place instanceof Stop) return place;
    return this.#perform(place, step, () => typeInto(place.element as HTMLElement, value));
  }

  async #choose(name: string, ref: string, step: Step): Promise<Stop | undefined> {
    const place = await this.#agreed(ref, step);
    if (place instanceof Stop) return place;
    const { element } = place;
    if (element instanceof HTMLSelectElement) {
      const options = [...element.options].filter((option) => !option.disabled);
      const option = pick(options, name, ({ label }) => label);
      if (option instanceof Stop) return option;
      return this.#perform(place, step, () => {
        element.focus({ preventScroll: true });
        if (!element.multiple) setValue(element, option.value);
        else {
          option.selected = true;
          element.dispatchEvent(new Event('change', { bubbles: true }));
        }
      });
    }

    let stop: Stop | undefined;
    if (element instanceof HTMLInputElement) {
      stop = await this.#perform(place, step, () => typeInto(element, name));
    } else if (element.getAttribute('aria-expanded') !== 'true') {
      stop = await this.#perform(place, step, () => clickOn(place.hit, place.x, place.y));
    }
    if (stop) return stop;
    const deadline = performance.now() + maxWaitForChoices;
    for (;;) {
      const choices = [...readScreen().elements.keys()]
        .map(knownRef)
        .filter((known) => known?.identity.startsWith('option ')) as Known[];
      const choice = pick(choices, name, ({ identity }) => identity.slice('option '.length));
      if (!(choice instanceof Stop)) return this.#click(choice.ref, step);
      if (choice.status === 'ambiguous' || performance.now() > deadline) return choice;
      await nextFrame();
    }
  }

  async #press(key: string, ref: string | undefined, step: Step): Promise<Stop | undefined> {
    let place: Place | Stop;
    if (ref !== undefined) {
      place = await this.#agreed(ref, step);
    } else {
      const element = focused();
      if (element.closest(hidden)) return new Stop('blocked', 'The focus is in a hidden area.');
      place = { element, hit: element, x: 0, y: 0, isAgreed: false };
      const question = this.#question(place, step);
      if (question) {
        const stop = await askUser(question, step, this.#confirm);
        if (stop) return stop;
        if (!element.isConnected || isDisabled(element)) {
          return new Stop('not_found', 'What had the focus is gone.');
        }
        place.isAgreed = true;
      }
    }
    if (place instanceof Stop) return place;
    const { element, isAgreed } = place;
    return this.#perform(place, step, () => {
      // Asking the user moves the focus away.
      const needsFocus = ref !== undefined || isAgreed;
      if (needsFocus && element instanceof HTMLElement) element.focus({ preventScroll: true });
      pressKey(element, key);
    });
  }

  /** Finds a target, and asks the user first if it needs that. */
  async #agreed(
    ref: string,
    step: Step,
    check?: (element: Element) => Stop | undefined,
  ): Promise<Place | Stop> {
    const place = await reach(ref);
    if (place instanceof Stop) return place;
    const problem = check?.(place.element);
    if (problem) return problem;
    const question = this.#question(place, step);
    if (!question) return place;
    const stop = await askUser(question, step, this.#confirm);
    if (stop) return stop;

    // The page may have changed while the user was deciding, and the app's dialog may still be closing.
    const deadline = performance.now() + 1000;
    let now = await reach(ref);
    while (now instanceof Stop && now.status === 'blocked' && performance.now() < deadline) {
      await nextFrame();
      now = await reach(ref);
    }
    if (now instanceof Stop) return now;
    if (this.#question(now, step)?.message !== question.message) {
      return new Stop('blocked', `${ref} changed while the user was being asked.`);
    }
    return check?.(now.element) ?? { ...now, isAgreed: true };
  }

  #question({ element, hit }: Place, step: Step): Question | undefined {
    const uses = !('press' in step) || step.press === 'Enter' || step.press === ' ';
    const question = questionFor(element, hit, this.#confirmForms);
    if ('press' in step && /^(Escape|Tab)$/.test(step.press)) return undefined;
    if (question?.kind === 'marked') return question;
    return uses && !('type' in step) ? question : undefined;
  }

  /** Does something, unless it would send a form that the user has not agreed to send. */
  async #perform(place: Place, step: Step, run: () => void): Promise<Stop | undefined> {
    if (place.isAgreed) {
      await settleAfter(run);
      return undefined;
    }
    let held: { question: Question; again: () => void } | undefined;
    const hold = (event: Event) => {
      const button = event.target instanceof Element ? event.target.closest('button, input') : null;
      const form = event.type === 'submit' ? event.target : button && formSentBy(button);
      if (!(form instanceof HTMLFormElement)) return;
      const { submitter } = event as SubmitEvent;
      const source = event.type === 'submit' ? submitter : button;
      if (source?.getAttribute('data-indwell-confirm') === 'off') return;
      const question = questionForForm(form, this.#confirmForms);
      if (!question) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      const again = () => {
        if (event.type === 'click') (button as HTMLElement).click();
        else form.requestSubmit(submitter?.isConnected ? submitter : null);
      };
      held ??= { question, again };
    };
    // Events in a web component do not reach the window, so listen inside it too.
    const targets = [window, place.element.getRootNode()];
    for (const type of ['click', 'submit']) {
      for (const target of targets) target.addEventListener(type, hold, true);
    }
    try {
      await settleAfter(run);
    } finally {
      for (const type of ['click', 'submit']) {
        for (const target of targets) target.removeEventListener(type, hold, true);
      }
    }
    if (!held) return undefined;
    const { question, again } = held;
    const stop = await askUser(question, step, this.#confirm);
    if (stop) return stop;
    if (!question.element?.isConnected) return new Stop('not_found', 'The form is gone.');
    await settleAfter(again);
    return undefined;
  }
}

function isStep(step: Step): boolean {
  const fields = step as Record<string, unknown>;
  const verbs = ['click', 'type', 'choose', 'press', 'run'].filter((verb) => verb in fields);
  const verb = verbs[0];
  if (verbs.length !== 1 || !verb || typeof fields[verb] !== 'string') return false;
  if (verb === 'type') return typeof fields.into === 'string';
  if (verb === 'choose') return typeof fields.in === 'string';
  return verb !== 'press' || fields.on === undefined || typeof fields.on === 'string';
}

function focused(): Element {
  let element = document.activeElement ?? document.body;
  while (element.shadowRoot?.activeElement) element = element.shadowRoot.activeElement;
  return element;
}

const notTyped = ['button', 'checkbox', 'file', 'image', 'radio', 'reset', 'submit']
  .map((type) => `[type="${type}"]`)
  .join();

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
  /** Set once the user has agreed to it. */
  isAgreed: boolean;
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
    for (let part: Element | null = element; part; part = parentOf(part)) {
      if (isOff(part))
        return new Stop('blocked', `${ref} cannot be used while the page has it off.`);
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
    if (isInside(hit, box) || isItsLabel) return { element, hit, x, y, isAgreed: false };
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
  const words = isSecret(cover) || cover.closest(hidden) ? '' : shorten(clean(textOf(cover)));
  return words ? `covered by something that says ${JSON.stringify(words)}` : 'covered by something';
}
