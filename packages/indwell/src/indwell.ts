import { type Acted, type ActOptions, act, type Step } from './act';
import { type Action, type ActionInfo, Actions } from './actions';
import type { Confirm } from './confirm';
import { type FindOptions, type Found, find } from './find';
import { type Outline, type OutlineOptions, outline } from './outline';

export interface IndwellOptions {
  /** Asks the user before risky steps, in the app's own dialog. Without it, those steps stop. */
  confirm?: Confirm;
  /** Set to `false` to send forms without asking, except those with `data-indwell-confirm`. */
  confirmForms?: boolean;
}

export interface Indwell {
  /** Declares something the app can do. Returns a function that takes it away again. */
  action<Input = undefined, Output = unknown>(action: Action<Input, Output>): () => void;
  /** The declared actions, in a stable order, to show to a model. */
  actions(): ActionInfo[];
  /** Runs steps in order, including declared actions, and says what changed. */
  act(steps: Step[], options?: Pick<ActOptions, 'maxTokens'>): Promise<Acted>;
  outline(options?: OutlineOptions): Outline;
  find(query: string, options?: FindOptions): Found;
}

export function createIndwell({ confirm, confirmForms = true }: IndwellOptions = {}): Indwell {
  const actions = new Actions();
  return {
    action: (action) => actions.add(action),
    actions: () => actions.list(),
    // The rules come last, so options passed along from elsewhere cannot replace them.
    act: (steps, options) => act(steps, { ...options, confirm, confirmForms }, actions),
    outline,
    find,
  };
}
