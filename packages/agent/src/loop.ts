import {
  OUTDOORS,
  boundaries,
  designWarnings,
  faceDirection,
  joins,
  roomPolygon,
  summarize,
  validateHouse,
  type ActionResult,
  type History,
  type House,
  type Id,
} from '@housecrafter/domain';
import type { AgentMessage, AgentReply, AgentRequest, ToolCall, ToolResult } from './types.ts';

// A finished house is some forty edits and a few repairs; MilliSketch's loop allows the same.
export const MAX_ROUNDS = 24;
/** How many times one turn sends the model back to refused edits or to gaps it left before taking its answer. */
export const MAX_CORRECTIONS = 3;
/** How many calls refused a second time, unchanged, end the turn: the model is going round in circles. */
export const MAX_REPEATS = 3;
// Refusals a retry on the right wall or offset can fix; a malformed call is not one of them.
const RETRYABLE = new Set(['out_of_range', 'conflict', 'not_found']);
/** Opens every message the loop writes to the model on the person's behalf. */
const CHECK = '[Housecrafter check]';

export interface TurnOptions {
  history: History;
  /** The conversation so far; the turn appends to a copy. */
  messages: AgentMessage[];
  /** What the person just asked. */
  prompt: string;
  /** Sends one round to the model, in the browser a `POST /api/agent` with the session token. */
  send: (request: AgentRequest) => Promise<AgentReply>;
  selection?: Id[];
  maxRounds?: number;
}

export interface TurnResult {
  /** The whole conversation, this turn's messages included. */
  messages: AgentMessage[];
  /** `done`: the model answered without tool calls; `max_rounds`: cut off; `stalled`: it kept sending calls the house had refused; `error`: `send` failed. */
  stop: 'done' | 'max_rounds' | 'stalled' | 'error';
  error?: string;
  /** Ids the last successful edit selected, for the view to highlight. */
  select?: Id[];
  /** Edits the house refused that no later call of the same action made good: what was not done, whatever the model says. */
  unresolved: string[];
  /** After a whole-house request: broken invariants and design gaps the turn left that were not there before it. */
  gaps: string[];
  /** After any other request: what the edit newly opened in the house's checks, for the person to know, not a failure. */
  notices: string[];
  /** What the house holds after the turn, counted from the house itself. */
  totals: string;
}

const n = (v: number) => String(Number(v.toFixed(2)));

const plural = (count: number, one: string, many = `${one}s`) => `${count} ${count === 1 ? one : many}`;

/** What the house holds, in one line: the figures an honest answer is checked against. */
export function houseTotals(house: House): string {
  if (house.walls.length === 0 && house.rooms.length === 0) return 'an empty plot';
  const usages = new Map<string, number>();
  for (const r of house.rooms) usages.set(r.usage, (usages.get(r.usage) ?? 0) + 1);
  const sides = new Map(boundaries(house).map((b) => [b.wall.id, b.sides]));
  const doors = house.openings.filter((o) => o.kind === 'door');
  const entries = doors.filter((d) => {
    const s = sides.get(d.wallId);
    return s !== undefined && (s[0] === null) !== (s[1] === null);
  });
  const parts = [
    plural(house.levels.filter((l) => house.walls.some((w) => w.levelId === l.id)).length, 'storey'),
    `${plural(house.rooms.length, 'room')}${house.rooms.length ? ` (${[...usages].map(([usage, count]) => `${count} ${usage}`).join(', ')})` : ''}`,
    `${plural(doors.length, 'door')}${doors.length ? ` (${entries.length} from outdoors)` : ''}`,
    plural(house.openings.length - doors.length, 'window'),
    plural(house.fixtures.length, 'fixture'),
    house.roofs[0] ? `a ${house.roofs[0].shape} roof` : 'no roof',
  ];
  if (house.stairs.length) parts.push(plural(house.stairs.length, 'stair'));
  if (house.chimneys.length) parts.push(plural(house.chimneys.length, 'chimney'));
  // What the house is dressed in, by material id: asked for a slate roof, gpt-5.4-mini answered "a slate roof" over clay pantiles.
  const ids = (list: (string | undefined)[]) => [...new Set(list.filter((id): id is string => id !== undefined))].join(', ');
  const outdoors = [...sides].flatMap(([wallId, [left, right]]) => {
    const wall = house.walls.find((w) => w.id === wallId)!;
    return left === null && right !== null ? [wall.materials.left] : right === null && left !== null ? [wall.materials.right] : [];
  });
  const finishes = [
    house.roofs[0]?.material ? `roof ${house.roofs[0].material}` : '',
    ids(outdoors) ? `outdoor walls ${ids(outdoors)}` : '',
    ids(house.rooms.map((r) => r.floorMaterial)) ? `floors ${ids(house.rooms.map((r) => r.floorMaterial))}` : '',
  ].filter(Boolean);
  return `${parts.join(', ')}${finishes.length ? `; finishes: ${finishes.join('; ')}` : ''}`;
}

/**
 * The house as the model sees it every round, one object per line. Walls carry their ends, length,
 * the rooms either side and, on an outdoor wall, the side of the house they are on; openings their
 * wall, what they join and their span; rooms their extent, floor area and what they touch. `add_room` splits shared walls,
 * so an id the model remembers from an earlier round can be a shorter piece by now.
 */
export function houseSummary(history: History): string {
  const house = history.state;
  const edges = boundaries(house);
  const sides = new Map(edges.map((b) => [b.wall.id, b.sides]));
  const label = (id: Id | null) => id ?? OUTDOORS;
  const detail = (id: Id): string => {
    const w = house.walls.find((x) => x.id === id);
    if (w) {
      const length = Math.hypot(w.end.x - w.start.x, w.end.z - w.start.z);
      const [left, right] = sides.get(w.id) ?? [null, null];
      // Which rooms a wall separates is what "a door between A and B" and "a window in an exterior wall" turn on.
      let between = '';
      if (left !== null || right !== null) {
        between = `, between ${label(left)} (left) and ${label(right)} (right)`;
        if (left === null || right === null) between += `, ${faceDirection(w, left === null ? 'left' : 'right')} of the house`;
      }
      return ` from (${n(w.start.x)}, ${n(w.start.z)}) to (${n(w.end.x)}, ${n(w.end.z)}), length ${n(length)} m${between}`;
    }
    const o = house.openings.find((x) => x.id === id);
    if (o) {
      // What a door joins is what telling one door from another turns on.
      const host = house.walls.find((x) => x.id === o.wallId);
      return ` in ${o.wallId}${host ? `, between ${joins(house, host)},` : ''} at ${n(o.offset)}–${n(o.offset + o.width)} m from its start, ${n(o.width)} × ${n(o.height)} m`;
    }
    const r = house.rooms.find((x) => x.id === id);
    if (r) {
      const poly = roomPolygon(house, r) ?? [];
      const span = (k: 'x' | 'z') => (poly.length ? `${k} ${n(Math.min(...poly.map((p) => p[k])))}–${n(Math.max(...poly.map((p) => p[k])))}` : '');
      const area = Math.abs(poly.reduce((sum, p, i) => sum + p.x * poly[(i + 1) % poly.length]!.z - poly[(i + 1) % poly.length]!.x * p.z, 0)) / 2;
      const touches = new Set<string>();
      for (const { sides: [left, right] } of edges) {
        if (left === r.id) touches.add(label(right));
        if (right === r.id) touches.add(label(left));
      }
      touches.delete(r.id);
      return ` ${span('x')} ${span('z')}, ${n(area)} m², touches ${[...touches].join(', ') || 'nothing'}`.replace(/ +/g, ' ');
    }
    const f = house.fixtures.find((x) => x.id === id);
    if (f) return ` in ${f.roomId} at (${n(f.position.x)}, ${n(f.position.z)}), ${n(f.size.width)} × ${n(f.size.depth)} m, turned ${n(f.rotation)}°`;
    const roof = house.roofs.find((x) => x.id === id);
    if (roof) return ` pitch ${n(roof.pitch)}°, overhang ${n(roof.overhang)} m`;
    const c = house.columns.find((x) => x.id === id) ?? house.chimneys.find((x) => x.id === id);
    if (c) return ` at (${n(c.position.x)}, ${n(c.position.z)})`;
    const rail = house.railings.find((x) => x.id === id);
    return rail ? ` from (${n(rail.start.x)}, ${n(rail.start.z)}) to (${n(rail.end.x)}, ${n(rail.end.z)})` : '';
  };
  const lines = summarize(house).map((o) => `${o.id} ${o.type} "${o.label}"${o.levelId && o.type !== 'level' ? ` on ${o.levelId}` : ''}${detail(o.id)}`);
  lines.push('', `Totals: ${houseTotals(house)}.`);
  // What the house still lacks goes with it every round, so the model sees a gap close instead of learning of it at the end.
  const gaps = houseGaps(house);
  lines.push(gaps.length ? 'Open checks:' : 'Open checks: none.', ...gaps.map((g) => `- ${g.text}`));
  return lines.join('\n');
}

// Said where the model decides what to do next: gpt-5.4-mini, refused a 5 m door, added a 1.2 m one although the prompt forbids it.
const LIMIT_HINT = 'If the user asked for exactly this, it cannot be done: do not do something smaller or different instead, answer "Not done:" with this reason. If the value was your own choice, correct it.';
const LIMITS_OF_THE_HOUSE = new Set(['out_of_range', 'unsupported']);

function toolResult(result: ActionResult): ToolResult {
  if (!result.ok) return { ok: false, error: result.error, ...(LIMITS_OF_THE_HOUSE.has(result.error.code) ? { hint: LIMIT_HINT } : {}) };
  const out: ToolResult = { ok: true, changes: result.changes };
  if (result.select) out.select = result.select;
  if (result.data !== undefined) out.data = result.data;
  return out;
}

function execute(history: History, call: ToolCall): ToolResult {
  try {
    return toolResult(history.apply(call.name, call.input));
  } catch (error) {
    // A name like "constructor" resolves to an Object.prototype member, not an action, and throws.
    return { ok: false, error: { code: 'unsupported', message: `Tool ${call.name} failed: ${String(error)}` } };
  }
}

interface Gap {
  kind: string;
  text: string;
}

/** Broken invariants and design gaps of the house. */
function houseGaps(house: House): Gap[] {
  return [...validateHouse(house).map((i) => ({ kind: 'issue', text: i.message })), ...designWarnings(house).map((w) => ({ kind: w.kind, text: w.message }))];
}

/**
 * Gaps an edit can open without having been asked to: a window left between two rooms by a room added
 * beside it, a new room with no door. A WC put in a bedroom or a room made small is what was asked
 * for, and is only noted.
 */
const COLLATERAL = new Set(['issue', 'interior_window', 'room_without_door', 'unreachable_room', 'passage_room', 'no_entry_door', 'room_overlap', 'room_without_window', 'room_without_fixture', 'detached_room']);

const NUMBER_WORDS: Record<string, number> = { a: 1, an: 1, one: 1, single: 1, two: 2, double: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10 };
// A figure may be glued to the word before it ("with4brs"); a number word needs its own start.
const COUNT = `(\\d+|\\b(?:${Object.keys(NUMBER_WORDS).join('|')}))`;
const WANTED: { what: string; pattern: RegExp }[] = [
  { what: 'bedroom', pattern: new RegExp(`${COUNT}[\\s-]*(?:bed(?:room)?s?|brs?)\\b`, 'i') },
  { what: 'bathroom', pattern: new RegExp(`${COUNT}[\\s-]*(?:bath(?:room)?s?|ba)\\b`, 'i') },
  { what: 'storey', pattern: new RegExp(`${COUNT}[\\s-]*(?:stor(?:e?y|e?ys|ies)|floors?|levels?)\\b`, 'i') },
];

/**
 * How many bedrooms, bathrooms and storeys a request for a house names ("four-bedroom", "2 baths",
 * "two-storey"). Asked for four bedrooms, gpt-5.4-mini built three and answered that there were four:
 * the figures a person gave are checked against the house, not against the answer.
 */
export function requestedCounts(prompt: string): Record<string, number> {
  const out: Record<string, number> = {};
  for (const { what, pattern } of WANTED) {
    const found = pattern.exec(prompt)?.[1]?.toLowerCase();
    const count = found === undefined ? NaN : (NUMBER_WORDS[found] ?? Number(found));
    if (Number.isInteger(count) && count > 0 && count <= 20) out[what] = count;
  }
  return out;
}

/** What of `wanted` the house does not hold yet, as sentences. */
function missingCounts(house: House, wanted: Record<string, number>): string[] {
  const have: Record<string, number> = {
    bedroom: house.rooms.filter((r) => r.usage === 'bedroom').length,
    bathroom: house.rooms.filter((r) => r.usage === 'bathroom').length,
    storey: house.levels.filter((l) => house.rooms.some((r) => r.levelId === l.id)).length,
  };
  const short = Object.entries(wanted)
    .filter(([what, count]) => have[what]! < count)
    .map(([what, count]) => `The request asks for ${plural(count, what)} and the house has ${have[what]}`);
  // A house with a bedroom is one people live in: asked for "a three-bedroom house", gpt-5.4-mini left out the living room and the bathroom.
  const lacking = house.rooms.some((r) => r.usage === 'bedroom') ? (['living', 'kitchen', 'bathroom'] as const).filter((usage) => !house.rooms.some((r) => r.usage === usage)) : [];
  return lacking.length ? [...short, `A house people live in has a living room, a kitchen and a bathroom; this one has no ${lacking.map((u) => (u === 'living' ? 'living room' : u)).join(', no ')}`] : short;
}

/**
 * A request for a house, as opposed to one edit of it: only then is a room left without a door or a
 * window the agent's to fix. Asked for "a WC in the bedroom", it must not be sent back to move it.
 */
function wantsWholeHouse(house: House, prompt: string): boolean {
  return house.rooms.length === 0 || /\b(finish(ed)?|complete|whole|entire)\b/i.test(prompt);
}

/**
 * Runs one agent turn: asks the model, runs each tool call it returns through the domain actions,
 * hands the results (refusals included) back, and repeats until it answers in plain text. An answer
 * is not taken while a refused edit is unresolved or the turn left a gap in the house: the model is
 * sent back to it, at most `MAX_CORRECTIONS` times on a whole-house request and once on an edit. An
 * empty reply is not an answer, and a turn that keeps sending a refused call unchanged is stopped.
 * Every edit of the turn is one undo step.
 */
export async function runTurn(options: TurnOptions): Promise<TurnResult> {
  const { history, send, selection } = options;
  const maxRounds = options.maxRounds ?? MAX_ROUNDS;
  const messages: AgentMessage[] = [...options.messages, { role: 'user', content: options.prompt }];
  const before = history.state;
  const known = new Set(houseGaps(before).map((g) => g.text));
  const whole = wantsWholeHouse(before, options.prompt);
  let select: Id[] | undefined;
  // Refusals no later call of the same action has made good, oldest first; `shown` once the model has been sent back to them.
  let pending: { name: string; text: string; retryable: boolean; shown: boolean }[] = [];
  // Every call of the turn, by name and input, with what the house answered.
  const answered = new Map<string, string>();
  // Numbers the person wrote: a value among them that the house refuses is theirs, not the model's to trade down.
  const asked = new Set((options.prompt.match(/\d+(?:[.,]\d+)?/g) ?? []).map((v) => Number(v.replace(',', '.'))));
  const refusedAsks = new Map<string, { value: number; reason: string }>();
  let corrections = 0;
  let repeats = 0;
  let empty = false;
  let sideEffectsShown = false;
  let pressed = false;
  const wanted = whole ? requestedCounts(options.prompt) : {};
  const opened = (): Gap[] =>
    history.state === before ? [] : [...(whole ? missingCounts(history.state, wanted) : []).map((text) => ({ kind: 'request', text })), ...houseGaps(history.state).filter((g) => !known.has(g.text))];
  const newGaps = () => opened().map((g) => g.text);
  const finish = (stop: TurnResult['stop'], error?: string): TurnResult => ({
    messages,
    stop,
    ...(error !== undefined ? { error } : {}),
    ...(select ? { select } : {}),
    unresolved: pending.map((p) => p.text),
    gaps: whole ? newGaps() : [],
    notices: whole ? [] : newGaps(),
    totals: houseTotals(history.state),
  });
  const sendBack = (content: string) => messages.push({ role: 'user', content: `${CHECK} ${content}` });

  history.beginGroup();
  try {
    for (let round = 0; round < maxRounds; round++) {
      let reply: AgentReply;
      try {
        const request: AgentRequest = { messages, house: houseSummary(history) };
        if (selection?.length) request.selection = selection;
        reply = await send(request);
      } catch (error) {
        return finish('error', error instanceof Error ? error.message : String(error));
      }
      messages.push(reply.message);
      const calls = reply.message.toolCalls ?? [];
      if (calls.length === 0) {
        if (!reply.message.content.trim()) {
          // Seen from the model on an empty plot: no call and no words. Taken as an answer, it ended the turn with nothing built.
          if (empty) return finish('error', 'The model answered with nothing twice.');
          empty = true;
          sendBack('Your reply was empty. Call the tools the request needs, or say in words what cannot be done.');
          continue;
        }
        // An answer that already says what was not done is the honest end of the turn: pressing it to retry
        // got a 1.2 m door passed off as the 5 m one that was asked for.
        const admitted = /\bnot done\b/i.test(reply.message.content);
        const refused = admitted ? [] : pending.filter((p) => !p.shown);
        // "Not done" with nothing refused is a house given up on, not one the house said no to: asked for brick and oak,
        // gpt-5.4-mini answered "Not done: red brick facade and oak floors" without a call for either.
        const gaveUp = whole && admitted && pending.length === 0 && !pressed;
        // An edit is shown what it newly opened once, to mend or to own; a whole house is held to all of it, "Not done" or not.
        // On an edit, "Not done" stands when the house refused something; said of a gap the edit itself opened, it is not mended yet.
        const gaps = refused.length || (admitted && !whole && pending.length > 0) || (!whole && sideEffectsShown) ? [] : opened().filter((g) => whole || COLLATERAL.has(g.kind)).map((g) => g.text);
        if ((refused.length === 0 && gaps.length === 0 && !gaveUp) || corrections >= MAX_CORRECTIONS) return finish('done');
        corrections++;
        if (gaveUp && gaps.length === 0) {
          pressed = true;
          sendBack('Your answer says "Not done", but the house refused nothing this turn. Do what is left with the tools (apply_material_to_group dresses a facade, every floor or a room in one call), then answer; "Not done" is for what a tool refused or no tool does.');
          continue;
        }
        if (refused.some((p) => p.retryable)) {
          sendBack(
            `Your last tool round left ${refused.length} refused edit(s) unresolved: ${refused.map((p) => p.text).join('; ')}. The house list has every wall's real ends and length and what each room touches. Retry each where it fits (add_door with between, add_window with roomId find the wall for you), or say exactly which could not be done and why. Do not offer to continue later.`,
          );
        } else if (refused.length) {
          // Nothing to retry, but an answer that passes over a refusal reads as "all done".
          sendBack(
            `Your answer passes over ${refused.length} edit(s) the house refused: ${refused.map((p) => p.text).join('; ')}. If the request needed them, end your answer with a "Not done:" line that says which and why. If they were not needed, answer again without them.`,
          );
        } else if (whole) {
          sendBack(
            `The house you edited still has ${gaps.length} gap(s): ${gaps.join('; ')}. Fix each with the tools, using ids from the current house list; if one cannot be fixed, say exactly which and why. Do not say the house is finished while any remains.`,
          );
        } else {
          sideEffectsShown = true;
          sendBack(
            `Your edit newly opened ${gaps.length} item(s) in the house's checks: ${gaps.join('; ')}. Mend what your edit caused (a window left between two rooms is moved to an outdoor wall or deleted; a room cut off gets a door). If one is exactly what was asked for, leave it and say so in your answer.`,
          );
        }
        // Named once: a refusal the model answers in words instead of retrying stays in `pending` for the report.
        pending = pending.map((p) => ({ ...p, shown: true }));
        continue;
      }
      for (const call of calls) {
        const key = `${call.name} ${JSON.stringify(call.input)}`;
        const input = typeof call.input === 'object' && call.input !== null ? (call.input as Record<string, unknown>) : {};
        // The house refused the person's own figure: the same edit with another figure is not what they asked for.
        const traded = Object.entries(input).flatMap(([field, value]) => {
          const ask = refusedAsks.get(`${call.name}.${field}`);
          return ask && typeof value === 'number' && value !== ask.value ? [{ field, value, ask }] : [];
        })[0];
        let result: ToolResult = traded
          ? {
              ok: false,
              error: {
                code: 'conflict',
                field: traded.field,
                message: `The user asked for ${traded.field} ${traded.ask.value}, which the house refused (${traded.ask.reason}). Doing it with ${traded.field} ${traded.value} instead is not what was asked: answer "Not done:" with the house's reason, and offer ${traded.value} without doing it.`,
              },
            }
          : execute(history, call);
        const answer = JSON.stringify(result);
        if (answered.get(key) === answer) {
          // The same call with the same answer: nothing will change by asking again.
          repeats++;
          result = result.ok
            ? { ...result, note: 'You made this exact call before and got this exact answer. It will not change: decide with what you have.' }
            : { ...result, error: { ...result.error, message: `${result.error.message} (refused before and sent again unchanged: change the call, or say what was not done)` } };
        } else if (!result.ok && !traded) {
          const text = `${call.name} ${result.error.message}`;
          if (!pending.some((p) => p.text === text)) pending.push({ name: call.name, text, retryable: RETRYABLE.has(result.error.code), shown: false });
          const value = result.error.field ? input[result.error.field] : undefined;
          if (result.error.code === 'out_of_range' && typeof value === 'number' && asked.has(value)) {
            refusedAsks.set(`${call.name}.${result.error.field}`, { value, reason: result.error.message });
          }
        } else if (result.ok && result.changes.length) {
          const made = pending.findIndex((p) => p.name === call.name);
          if (made >= 0) pending.splice(made, 1);
        }
        answered.set(key, answer);
        if (result.ok && result.select) select = result.select;
        messages.push({ role: 'tool', toolCallId: call.id, name: call.name, content: JSON.stringify(result) });
      }
      if (repeats >= MAX_REPEATS) return finish('stalled');
    }
    return finish('max_rounds');
  } finally {
    history.endGroup();
  }
}
