import type { ActionError } from './types.ts';

/** The subset of JSON Schema the action inputs use; `checkInput` enforces exactly this subset. */
export interface JsonSchema {
  type?: 'object' | 'array' | 'string' | 'number' | 'integer' | 'boolean' | 'null' | Array<'string' | 'number' | 'null'>;
  description?: string;
  properties?: Record<string, JsonSchema>;
  required?: string[];
  additionalProperties?: false;
  items?: JsonSchema;
  minItems?: number;
  enum?: readonly (string | number | null)[];
  minimum?: number;
  maximum?: number;
  exclusiveMinimum?: number;
  default?: unknown;
}

export interface ObjectSchema extends JsonSchema {
  type: 'object';
  properties: Record<string, JsonSchema>;
}

function typeOf(value: unknown): string {
  if (value === null) return 'null';
  if (Array.isArray(value)) return 'array';
  if (typeof value === 'number') return Number.isFinite(value) ? 'number' : 'non-finite';
  return typeof value;
}

function matchesType(value: unknown, type: string): boolean {
  const actual = typeOf(value);
  if (type === 'integer') return actual === 'number' && Number.isInteger(value);
  return actual === type;
}

/** Checks `value` against `schema`; bounds give `out_of_range`, everything else `invalid_input`. */
export function checkInput(schema: JsonSchema, value: unknown, path = ''): ActionError | null {
  const field = path || undefined;
  const at = path ? `${path} ` : 'input ';
  if (schema.type !== undefined) {
    const types = Array.isArray(schema.type) ? schema.type : [schema.type];
    if (!types.some((t) => matchesType(value, t))) {
      return { code: 'invalid_input', message: `${at}must be ${types.join(' or ')}`, field };
    }
  }
  if (schema.enum && !schema.enum.includes(value as string)) {
    return { code: 'invalid_input', message: `${at}must be one of ${schema.enum.join(', ')}`, field };
  }
  if (typeof value === 'number') {
    if (schema.minimum !== undefined && value < schema.minimum) {
      return { code: 'out_of_range', message: `${at}must be at least ${schema.minimum}`, field };
    }
    if (schema.exclusiveMinimum !== undefined && value <= schema.exclusiveMinimum) {
      return { code: 'out_of_range', message: `${at}must be more than ${schema.exclusiveMinimum}`, field };
    }
    if (schema.maximum !== undefined && value > schema.maximum) {
      return { code: 'out_of_range', message: `${at}must be at most ${schema.maximum}`, field };
    }
  }
  if (Array.isArray(value)) {
    if (schema.minItems !== undefined && value.length < schema.minItems) {
      return { code: 'invalid_input', message: `${at}needs at least ${schema.minItems} items`, field };
    }
    if (schema.items) {
      for (let i = 0; i < value.length; i++) {
        const err = checkInput(schema.items, value[i], `${path}[${i}]`);
        if (err) return err;
      }
    }
  }
  if (typeOf(value) === 'object' && schema.properties) {
    const obj = value as Record<string, unknown>;
    for (const key of schema.required ?? []) {
      if (obj[key] === undefined) {
        const f = path ? `${path}.${key}` : key;
        return { code: 'invalid_input', message: `${f} is required`, field: f };
      }
    }
    for (const [key, v] of Object.entries(obj)) {
      const f = path ? `${path}.${key}` : key;
      const sub = schema.properties[key];
      if (!sub) {
        if (schema.additionalProperties === false) {
          return { code: 'invalid_input', message: `${f} is not a known field`, field: f };
        }
        continue;
      }
      if (v === undefined) continue;
      const err = checkInput(sub, v, f);
      if (err) return err;
    }
  }
  return null;
}
