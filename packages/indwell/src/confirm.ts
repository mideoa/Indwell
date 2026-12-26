import type { Step } from './act';
import { Stop } from './stop';

/** Something the user should agree to before it happens. */
export interface ConfirmRequest {
  /**
   * Why it is asked: a declared action that asks first, a control the app marked with
   * `data-indwell-confirm`, a form about to be sent, or an answer to an `alertdialog`.
   */
  kind: 'action' | 'marked' | 'form' | 'dialog';
  /** The question. It comes from the app or from Indwell, never from page text or a model. */
  message: string;
  step: Step;
  /** The control that will be used, or the form that will be sent. */
  element?: Element;
  /** The checked input of a declared action. */
  input?: unknown;
}

/** Asks the user. Only `true` counts as a yes. It must not wait for another `act`. */
export type Confirm = (request: ConfirmRequest) => boolean | Promise<boolean>;

export type Question = Pick<ConfirmRequest, 'kind' | 'message' | 'element' | 'input'>;

export async function askUser(
  question: Question,
  step: Step,
  confirm: Confirm | undefined,
): Promise<Stop | undefined> {
  if (!confirm) return new Stop('needs_confirmation', 'The user has to confirm this step first.');
  let answer: unknown;
  try {
    answer = await confirm({ ...question, step });
  } catch {
    // Not being able to ask is the same as a no.
  }
  return answer === true ? undefined : new Stop('blocked', 'The user did not agree to this step.');
}

const mark = 'data-indwell-confirm';
const controls = 'a, button, input, select, textarea, [role="button"], [role="switch"]';

/**
 * What to ask before using a control, going only by the code around it and never by its words.
 * `hit` is what a click would land on.
 */
export function questionFor(
  element: Element,
  hit: Element,
  confirmForms: boolean,
): Question | undefined {
  const marked = markOn(element) ?? markOn(hit);
  if (marked === 'off') return undefined;
  if (marked !== undefined) return { kind: 'marked', message: marked || 'Do this?', element };

  const button = hit.closest('button, input') ?? element;
  const form = formSentBy(button) ?? formSentBy(element);
  if (form) {
    const question = questionForForm(form, confirmForms);
    if (question || form.getAttribute(mark) === 'off') return question;
  }
  // The app is asking the user something, so a model should not be the one to answer it.
  const isAnswer = element.closest('[role="alertdialog"]') && !element.matches(fields);
  return isAnswer
    ? { kind: 'dialog', message: 'Answer this question for you?', element }
    : undefined;
}

/** Things in a dialog that are filled in, rather than answering it. */
const fields =
  'input:not([type="button"], [type="image"], [type="submit"]), select, textarea, ' +
  '[aria-haspopup], [contenteditable], [role="checkbox"], [role="option"], [role="switch"]';

export function questionForForm(
  form: HTMLFormElement,
  confirmForms: boolean,
): Question | undefined {
  const marked = form.getAttribute(mark);
  if (marked === 'off') return undefined;
  if (marked) return { kind: 'form', message: marked, element: form };
  // Searching changes nothing.
  if (marked === null && (!confirmForms || form.closest('search, [role="search"]'))) {
    return undefined;
  }
  return { kind: 'form', message: 'Send this form?', element: form };
}

/** The form a button sends, if it is that kind of button. */
export function formSentBy(element: Element): HTMLFormElement | null {
  const isButton = element instanceof HTMLButtonElement || element instanceof HTMLInputElement;
  return isButton && /^(submit|image)$/.test(element.type) ? element.form : null;
}

/** Libraries can put the attribute on a box around the real control, so look there too. */
function markOn(element: Element): string | undefined {
  const marked = element.closest(`[${mark}]`);
  if (!marked || marked instanceof HTMLFormElement) return undefined;
  if (marked !== element && marked.querySelectorAll(controls).length > 1) return undefined;
  return marked.getAttribute(mark) ?? undefined;
}
