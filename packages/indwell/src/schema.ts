/** The part of https://standardschema.dev that is used here, so any library that follows it works. */
export interface StandardSchema<Output = unknown> {
  readonly '~standard': {
    readonly validate: (value: unknown) => Checked<Output> | Promise<Checked<Output>>;
    readonly types?: { readonly input: unknown; readonly output: Output } | undefined;
    readonly jsonSchema?: {
      readonly input: (options: { target: string }) => Record<string, unknown>;
    };
  };
}

export type JsonSchema = { readonly [keyword: string]: unknown };

type Checked<Output> =
  | { readonly value: Output; readonly issues?: undefined }
  | { readonly issues: ReadonlyArray<Issue> };

interface Issue {
  readonly message: string;
  readonly path?: ReadonlyArray<PropertyKey | { readonly key: PropertyKey }> | undefined;
}

export type Validate = (value: unknown) => Promise<{ value: unknown } | { problem: string }>;

const maxProblems = 5;

/** Turns either kind of schema into one function. Throws if a rule in it is not supported. */
export function validator(schema: StandardSchema | JsonSchema): Validate {
  if (isStandard(schema)) {
    return async (value) => {
      const result = await schema['~standard'].validate(value);
      if (!result.issues) return { value: result.value };
      const problems = result.issues.map(({ message, path = [] }) => {
        const keys = path.map((part) => String(typeof part === 'object' ? part.key : part));
        return at(keys.join('.'), message);
      });
      return { problem: problems.slice(0, maxProblems).join('; ') || 'It does not fit.' };
    };
  }
  checkRules(schema);
  return async (value) => {
    let copy: unknown;
    try {
      // A copy, so nothing can change it between being checked and being used.
      copy = structuredClone(value);
    } catch {
      return { problem: 'It is not plain data.' };
    }
    const problems = problemsWith(copy, schema, '');
    return problems.length > 0
      ? { problem: problems.slice(0, maxProblems).join('; ') }
      : { value: copy };
  };
}

/** The JSON Schema to tell a model about, or nothing if the library cannot make one. */
export function toJsonSchema(schema: StandardSchema | JsonSchema): JsonSchema | undefined {
  if (!isStandard(schema)) return schema;
  try {
    return schema['~standard'].jsonSchema?.input({ target: 'draft-2020-12' });
  } catch {
    return undefined;
  }
}

function isStandard(schema: StandardSchema | JsonSchema): schema is StandardSchema {
  return '~standard' in schema;
}

/** Say something about a value without limiting it. */
const notes = new Set(
  '$comment $id $schema default deprecated description examples format readOnly title writeOnly'.split(
    ' ',
  ),
);
const rules = new Set(
  (
    'additionalProperties allOf anyOf const enum exclusiveMaximum exclusiveMinimum items maxItems ' +
    'maxLength maximum minItems minLength minimum oneOf pattern properties required type'
  ).split(' '),
);

/** Refuses rules that would be skipped, because then bad input would get through unnoticed. */
function checkRules(schema: unknown): void {
  if (typeof schema === 'boolean') return;
  if (!isObject(schema)) throw new TypeError('A JSON Schema must be an object or a boolean.');
  for (const [rule, value] of Object.entries(schema)) {
    if (notes.has(rule)) continue;
    if (!rules.has(rule)) {
      throw new TypeError(`"${rule}" in a JSON Schema is not supported. Use a schema library.`);
    }
    if (rule === 'properties') Object.values(value as object).forEach(checkRules);
    else if (rule === 'items' || rule === 'additionalProperties') checkRules(value);
    else if (rule === 'pattern') new RegExp(value as string, 'u');
    else if (rule.endsWith('Of')) (value as unknown[]).forEach(checkRules);
  }
}

function problemsWith(value: unknown, schema: unknown, path: string): string[] {
  if (schema === true) return [];
  if (!isObject(schema)) return [at(path, 'is not allowed')];
  const problems: string[] = [];
  const need = (isFine: boolean, message: string) => {
    if (!isFine) problems.push(at(path, message));
  };
  const number = (rule: string) => schema[rule] as number | undefined;

  if (schema.type !== undefined) {
    const types = [schema.type].flat() as string[];
    if (!types.some((type) => isType(value, type)))
      return [at(path, `must be ${types.join(' or ')}`)];
  }
  if (Array.isArray(schema.enum)) {
    const choices = schema.enum.map((choice) => JSON.stringify(choice));
    need(choices.includes(JSON.stringify(value)), `must be one of ${choices.join(', ')}`);
  }
  if ('const' in schema) {
    const only = JSON.stringify(schema.const);
    need(JSON.stringify(value) === only, `must be ${only}`);
  }
  if (typeof value === 'number') {
    need(value >= (number('minimum') ?? -Infinity), `must be at least ${schema.minimum}`);
    need(value <= (number('maximum') ?? Infinity), `must be at most ${schema.maximum}`);
    const above = number('exclusiveMinimum');
    need(above === undefined || value > above, `must be more than ${above}`);
    const below = number('exclusiveMaximum');
    need(below === undefined || value < below, `must be less than ${below}`);
  }
  if (typeof value === 'string') {
    const { length } = [...value];
    need(length >= (number('minLength') ?? 0), `must have at least ${schema.minLength} characters`);
    need(
      length <= (number('maxLength') ?? Infinity),
      `must have at most ${schema.maxLength} characters`,
    );
    const pattern = schema.pattern as string | undefined;
    need(!pattern || new RegExp(pattern, 'u').test(value), `must match ${pattern}`);
  }
  if (Array.isArray(value)) {
    need(value.length >= (number('minItems') ?? 0), `must have at least ${schema.minItems} items`);
    need(
      value.length <= (number('maxItems') ?? Infinity),
      `must have at most ${schema.maxItems} items`,
    );
    const { items = true } = schema;
    value.forEach((item, index) => {
      problems.push(...problemsWith(item, items, join(path, index)));
    });
  } else if (isObject(value)) {
    const properties = (schema.properties ?? {}) as JsonSchema;
    for (const key of (schema.required ?? []) as string[]) {
      if (!Object.hasOwn(value, key)) problems.push(at(join(path, key), 'is missing'));
    }
    for (const [key, item] of Object.entries(value)) {
      const rule = Object.hasOwn(properties, key)
        ? properties[key]
        : (schema.additionalProperties ?? true);
      problems.push(...problemsWith(item, rule, join(path, key)));
    }
  }
  const fits = (choices: unknown) =>
    (choices as unknown[]).filter((choice) => problemsWith(value, choice, path).length === 0)
      .length;
  if (schema.anyOf) need(fits(schema.anyOf) > 0, 'does not fit any of the choices');
  if (schema.oneOf) need(fits(schema.oneOf) === 1, 'must fit exactly one of the choices');
  for (const part of (schema.allOf ?? []) as unknown[]) {
    problems.push(...problemsWith(value, part, path));
  }
  return problems;
}

function isType(value: unknown, type: string): boolean {
  if (type === 'null') return value === null;
  if (type === 'array') return Array.isArray(value);
  if (type === 'object') return isObject(value);
  if (type === 'integer') return Number.isInteger(value);
  if (type === 'number') return Number.isFinite(value);
  if (type === 'string') return typeof value === 'string';
  return type === 'boolean' && typeof value === 'boolean';
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function join(path: string, key: string | number): string {
  return path ? `${path}.${key}` : `${key}`;
}

function at(path: string, message: string): string {
  return path ? `${path}: ${message}` : message;
}
