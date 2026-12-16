import type { MaterialRegistry } from '../materials.ts';
import { checkInput, type JsonSchema, type ObjectSchema } from '../schema.ts';
import type { ActionFailure, ActionResult, ActionSuccess, Change, ErrorCode, House, Id } from '../types.ts';
import { validateHouse } from '../validate.ts';

export interface ActionContext {
  /** Materials `apply_material` accepts; without one it refuses every material. */
  materials?: MaterialRegistry;
}

/** One action of the shared contract, called the same way by the CAD panel and the agent. */
export interface Action {
  name: string;
  description: string;
  input_schema: ObjectSchema;
  run(state: House, input: unknown): ActionResult;
}

export type ActionDef<I> = {
  name: string;
  description: string;
  input_schema: ObjectSchema;
  apply(state: House, input: I, ctx: ActionContext): ActionResult;
};

export function defineAction<I>(def: ActionDef<I>): (ctx: ActionContext) => Action {
  return (ctx) => ({
    name: def.name,
    description: def.description,
    input_schema: def.input_schema,
    run(state, input) {
      const err = checkInput(def.input_schema, input ?? {});
      if (err) return { ok: false, error: err };
      return def.apply(state, (input ?? {}) as I, ctx);
    },
  });
}

export function fail(code: ErrorCode, message: string, field?: string): ActionFailure {
  return { ok: false, error: field ? { code, message, field } : { code, message } };
}

/** Accepts `after` unless it breaks an invariant `before` did not already break. */
export function commit(before: House, after: House, changes: Change[], select?: Id[]): ActionResult {
  const known = new Set(validateHouse(before).map((i) => i.message));
  const issue = validateHouse(after).find((i) => !known.has(i.message));
  if (issue) return fail(issue.code, issue.message, issue.field);
  const result: ActionSuccess = { ok: true, state: after, changes };
  if (select) result.select = select;
  return result;
}

export function read(state: House, data: unknown): ActionSuccess {
  return { ok: true, state, changes: [], data };
}

export function findById<T extends { id: Id }>(list: T[], id: Id, what: string, field = 'id'): T | ActionFailure {
  return list.find((o) => o.id === id) ?? fail('not_found', `No ${what} ${id}`, field);
}

export function isFailure(v: unknown): v is ActionFailure {
  return typeof v === 'object' && v !== null && (v as { ok?: unknown }).ok === false;
}

export function replace<T extends { id: Id }>(list: T[], next: T): T[] {
  return list.map((o) => (o.id === next.id ? next : o));
}

/** Copy of `obj` without keys whose value is undefined. */
export function defined<T extends object>(obj: T): Partial<T> {
  return Object.fromEntries(Object.entries(obj).filter(([, v]) => v !== undefined)) as Partial<T>;
}

export const m = (v: number) => `${Number(v.toFixed(2))} m`;

export const S = {
  id: (description: string): JsonSchema => ({ type: 'string', description }),
  num: (description: string, min?: number, max?: number): JsonSchema => ({
    type: 'number',
    description,
    ...(min !== undefined ? { minimum: min } : {}),
    ...(max !== undefined ? { maximum: max } : {}),
  }),
  point: (description: string): JsonSchema => ({
    type: 'object',
    description,
    properties: { x: { type: 'number' }, z: { type: 'number' } },
    required: ['x', 'z'],
    additionalProperties: false,
  }),
  object: (properties: Record<string, JsonSchema>, required: string[] = []): ObjectSchema => ({
    type: 'object',
    properties,
    required,
    additionalProperties: false,
  }),
};
