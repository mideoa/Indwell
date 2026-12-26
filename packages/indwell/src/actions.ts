import type { Question } from './confirm';
import {
  type JsonSchema,
  type StandardSchema,
  toJsonSchema,
  type Validate,
  validator,
} from './schema';
import { Stop } from './stop';

/** Something the app can do, declared by its developer. */
export interface Action<Input = unknown, Output = unknown> {
  /** Letters, numbers, `_` and `-`, such as `open_page`. */
  name: string;
  /** What it does, for whoever picks it. */
  description: string;
  /** Checked before anything runs. Any Standard Schema, or plain JSON Schema. */
  input?: StandardSchema<Input> | JsonSchema;
  /** Describes `input` to a model, for schema libraries that cannot make JSON Schema. */
  inputJson?: JsonSchema;
  /** Checked after it runs. */
  output?: StandardSchema | JsonSchema;
  /** Set if it changes nothing. */
  readOnly?: boolean;
  /** Set if it returns text written by other people, such as comments. */
  untrusted?: boolean;
  /** Set to ask the user first: `true`, the question, or a function that returns either or `false`. */
  confirm?: boolean | string | ((input: Input) => boolean | string);
  /** The longest to wait for it, in milliseconds. Defaults to 5,000. */
  timeout?: number;
  run(input: Input, context: { signal: AbortSignal }): Output | Promise<Output>;
}

/** What a model needs to know to pick an action. */
export interface ActionInfo {
  name: string;
  description: string;
  /** Missing if there is no input, or if its schema library cannot make JSON Schema. */
  input?: JsonSchema;
  readOnly: boolean;
  untrusted: boolean;
}

interface Declared {
  action: Action;
  info: ActionInfo;
  checkInput: Validate | undefined;
  checkOutput: Validate | undefined;
}

export class Actions {
  readonly #declared = new Map<string, Declared>();

  /** Declares an action, and returns a function that takes it away again. */
  add<Input, Output>(definition: Action<Input, Output>): () => void {
    const action = { ...definition } as unknown as Action;
    const { name, description, input, inputJson, output, readOnly, untrusted } = action;
    if (!/^[\w-]{1,64}$/.test(name)) {
      throw new TypeError(`"${name}" is not a valid action name. Use letters, numbers, _ and -.`);
    }
    if (this.#declared.has(name)) throw new Error(`There is already an action called "${name}".`);
    const json = inputJson ?? (input && toJsonSchema(input));
    const declared: Declared = {
      action,
      info: {
        name,
        description,
        ...(json && { input: json }),
        readOnly: readOnly === true,
        untrusted: untrusted === true,
      },
      checkInput: input && validator(input),
      checkOutput: output && validator(output),
    };
    this.#declared.set(name, declared);
    return () => {
      if (this.#declared.get(name) === declared) this.#declared.delete(name);
    };
  }

  /** Always in the same order, so a model's cached prompt stays the same. */
  list(): ActionInfo[] {
    const infos = [...this.#declared.values()].map(({ info }) => info);
    return infos.sort((a, b) => (a.name < b.name ? -1 : 1));
  }

  /** Checks the input, asks the user if needed, then runs it. */
  async run(
    name: string,
    input: unknown,
    ask: (question: Question) => Promise<Stop | undefined>,
    perform: (run: () => Promise<void>) => Promise<void>,
  ): Promise<Stop | { output: unknown; untrusted: boolean }> {
    const declared = this.#declared.get(name);
    if (!declared) return new Stop('not_found', `There is no action called "${name}".`);
    const { action, info, checkInput, checkOutput } = declared;

    let value: unknown;
    let question: boolean | string = false;
    try {
      if (checkInput) {
        const checked = await checkInput(input);
        if ('problem' in checked) {
          return new Stop(
            'invalid',
            `Wrong input for ${name}, so it did not run. ${checked.problem}`,
          );
        }
        value = checked.value;
      } else if (input !== undefined && JSON.stringify(input) !== '{}') {
        return new Stop('invalid', `${name} takes no input, so it did not run.`);
      }
      const { confirm = false } = action;
      question = typeof confirm === 'function' ? confirm(value) : confirm;
    } catch (error) {
      return new Stop('failed', `${name} did not run: ${messageOf(error)}`);
    }
    // An empty question is a mistake, and the safe way to read it is as a yes to asking.
    if (question !== false) {
      const message = (question !== true && question) || `Run ${name}?`;
      const stop = await ask({ kind: 'action', message, input: value });
      if (stop) return stop;
      if (this.#declared.get(name) !== declared) {
        return new Stop('not_found', `${name} was taken away before it could run.`);
      }
    }

    let output: unknown;
    let stop: Stop | undefined;
    await perform(async () => {
      const controller = new AbortController();
      const { timeout = 5000 } = action;
      let timer: ReturnType<typeof setTimeout> | undefined;
      const late = new Promise<Stop>((resolve) => {
        timer = setTimeout(() => {
          controller.abort();
          const reason = `${name} took over ${timeout / 1000} s. It may still finish.`;
          resolve(new Stop('failed', reason));
        }, timeout);
      });
      try {
        const result = await Promise.race([action.run(value, { signal: controller.signal }), late]);
        if (result instanceof Stop) stop = result;
        else output = result;
      } catch (error) {
        stop = new Stop('failed', `${name} failed: ${messageOf(error)}`);
      } finally {
        clearTimeout(timer);
      }
    });
    if (stop) return stop;
    if (checkOutput) {
      try {
        const checked = await checkOutput(output);
        if ('problem' in checked) throw new TypeError(checked.problem);
        output = checked.value;
      } catch (error) {
        return new Stop('failed', `${name} ran, but its output was wrong. ${messageOf(error)}`);
      }
    }
    return { output, untrusted: info.untrusted };
  }
}

function messageOf(error: unknown): string {
  return JSON.stringify(error instanceof Error ? error.message : String(error));
}
