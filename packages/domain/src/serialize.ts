import type { ActionError, House } from './types.ts';
import { validateHouse } from './validate.ts';

const COLLECTIONS = ['levels', 'walls', 'rooms', 'openings', 'roofs', 'stairs', 'fixtures'] as const;
// Lists added after houses were already being saved: an older save has none of them.
const LATER_COLLECTIONS = ['columns', 'railings', 'chimneys'] as const;

export function serialize(house: House): string {
  return JSON.stringify(house);
}

/** Parses a saved house, refusing an unknown `schemaVersion` or a house that breaks an invariant. */
export function deserialize(json: string): { ok: true; house: House } | { ok: false; error: ActionError } {
  let data: unknown;
  try {
    data = JSON.parse(json);
  } catch {
    return { ok: false, error: { code: 'invalid_input', message: 'Not valid JSON' } };
  }
  if (typeof data !== 'object' || data === null) {
    return { ok: false, error: { code: 'invalid_input', message: 'A saved house is a JSON object' } };
  }
  const obj = data as Record<string, unknown>;
  if (obj.schemaVersion !== 1) {
    return {
      ok: false,
      error: { code: 'unsupported', message: `Unsupported schemaVersion ${String(obj.schemaVersion)}`, field: 'schemaVersion' },
    };
  }
  const missing = COLLECTIONS.find((key) => !Array.isArray(obj[key]));
  if (missing) return { ok: false, error: { code: 'invalid_input', message: `${missing} must be a list`, field: missing } };
  for (const key of LATER_COLLECTIONS) obj[key] ??= [];
  const later = LATER_COLLECTIONS.find((key) => !Array.isArray(obj[key]));
  if (later) return { ok: false, error: { code: 'invalid_input', message: `${later} must be a list`, field: later } };
  const house = data as House;
  // A rule newer than the save is for the next edit to respect, not a reason to refuse the house.
  const issue = validateHouse(house).find((i) => !i.rule);
  if (issue) return { ok: false, error: { code: issue.code, message: issue.message, field: issue.field ?? 'house' } };
  return { ok: true, house };
}
