import { designWarnings, roomPolygon, summarize, validateHouse, wallSides, type ActionResult, type History, type House, type Id } from '@housecrafter/domain';
import type { AgentMessage, AgentReply, AgentRequest, ToolCall, ToolResult } from './types.ts';

// A finished house is some forty edits and a few repairs; MilliSketch's loop allows the same.
export const MAX_ROUNDS = 24;
/** How many times one turn sends the model back to refused edits or to gaps it left before taking its answer. */
export const MAX_CORRECTIONS = 3;
// Refusals a retry on the right wall or offset can fix; a malformed call is not one of them.
const RETRYABLE = new Set(['out_of_range', 'conflict', 'not_found']);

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
  /** `done`: the model answered without tool calls; `max_rounds`: cut off; `error`: `send` failed. */
  stop: 'done' | 'max_rounds' | 'error';
  error?: string;
  /** Ids the last successful edit selected, for the view to highlight. */
  select?: Id[];
  /** Edits the house refused that no later call of the same action made good: what was not done, whatever the model says. */
  unresolved: string[];
  /** After a whole-house request: broken invariants and design gaps the turn left that were not there before it. */
  gaps: string[];
  /** After any other request: what the edit newly opened in the house's checks, for the person to know, not a failure. */
  notices: string[];
}

const n = (v: number) => String(Number(v.toFixed(2)));

/**
 * The house as the model sees it every round, one object per line. Walls carry their ends, length
 * and the rooms either side, openings their wall and span, rooms their extent and walls: `add_room` splits shared
 * walls, so an id the model remembers from an earlier round can be a shorter piece by now.
 */
export function houseSummary(history: History): string {
  const house = history.state;
  const detail = (id: Id): string => {
    const w = house.walls.find((x) => x.id === id);
    if (w) {
      const length = Math.hypot(w.end.x - w.start.x, w.end.z - w.start.z);
      const [left, right] = wallSides(house, w).map((id) => id ?? 'outdoors');
      // Which rooms a wall separates is what "a door between A and B" and "a window in an exterior wall" turn on.
      const sides = left === 'outdoors' && right === 'outdoors' ? '' : `, between ${left} (left) and ${right} (right)`;
      return ` from (${n(w.start.x)}, ${n(w.start.z)}) to (${n(w.end.x)}, ${n(w.end.z)}), length ${n(length)} m${sides}`;
    }
    const o = house.openings.find((x) => x.id === id);
    if (o) return ` in ${o.wallId} at ${n(o.offset)}–${n(o.offset + o.width)} m from its start, ${n(o.width)} × ${n(o.height)} m`;
    const r = house.rooms.find((x) => x.id === id);
    if (r) {
      const poly = roomPolygon(house, r) ?? [];
      const span = (k: 'x' | 'z') => (poly.length ? `${k} ${n(Math.min(...poly.map((p) => p[k])))}–${n(Math.max(...poly.map((p) => p[k])))}` : '');
      return ` ${span('x')} ${span('z')} walls ${r.wallIds.join(', ')}`.replace(/ +/g, ' ');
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
  // What the house still lacks goes with it every round, so the model sees a gap close instead of learning of it at the end.
  const gaps = houseGaps(house);
  if (gaps.length) lines.push('', 'Open checks:', ...gaps.map((g) => `- ${g}`));
  return lines.join('\n');
}

function toolResult(result: ActionResult): ToolResult {
  if (!result.ok) return { ok: false, error: result.error };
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

/** Broken invariants and design gaps of the house, as sentences. */
function houseGaps(house: House): string[] {
  return [...validateHouse(house).map((i) => i.message), ...designWarnings(house).map((w) => w.message)];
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
 * is not taken while a refused edit is unresolved or, on a whole-house request, the turn left a gap
 * in the house: the model is sent back to it, at most `MAX_CORRECTIONS` times. Every edit of the
 * turn is one undo step.
 */
export async function runTurn(options: TurnOptions): Promise<TurnResult> {
  const { history, send, selection } = options;
  const maxRounds = options.maxRounds ?? MAX_ROUNDS;
  const messages: AgentMessage[] = [...options.messages, { role: 'user', content: options.prompt }];
  const before = history.state;
  const known = new Set(houseGaps(before));
  const whole = wantsWholeHouse(before, options.prompt);
  let select: Id[] | undefined;
  // Refusals no later call of the same action has made good, oldest first.
  let pending: { name: string; text: string; retryable: boolean }[] = [];
  let corrections = 0;
  const newGaps = () => (history.state === before ? [] : houseGaps(history.state).filter((g) => !known.has(g)));
  const finish = (stop: TurnResult['stop'], error?: string): TurnResult => ({
    messages,
    stop,
    ...(error !== undefined ? { error } : {}),
    ...(select ? { select } : {}),
    unresolved: pending.map((p) => p.text),
    gaps: whole ? newGaps() : [],
    notices: whole ? [] : newGaps(),
  });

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
        // An answer that already says what was not done is the honest end of the turn: pressing it to retry
        // got a 1.2 m door passed off as the 5 m one that was asked for.
        const admitted = /\bnot done\b/i.test(reply.message.content);
        const refused = admitted ? [] : pending.filter((p) => p.retryable);
        const gaps = refused.length || !whole ? [] : newGaps();
        if ((refused.length === 0 && gaps.length === 0) || corrections >= MAX_CORRECTIONS) return finish('done');
        corrections++;
        messages.push({
          role: 'user',
          content: refused.length
            ? `[Housecrafter check] Your last tool round left ${refused.length} refused edit(s) unresolved: ${refused.map((p) => p.text).join('; ')}. The house list has every wall's real ends and length. Retry each on a wall piece it fits, or say exactly which could not be done and why. Do not offer to continue later.`
            : `[Housecrafter check] The house you edited still has ${gaps.length} gap(s): ${gaps.join('; ')}. Fix each with the tools, using ids from the current house list; if one cannot be fixed, say exactly which and why. Do not say the house is finished while any remains.`,
        });
        // Named once: a refusal the model answers in words instead of retrying stays in `pending` for the report.
        pending = pending.map((p) => ({ ...p, retryable: false }));
        continue;
      }
      for (const call of calls) {
        const result = execute(history, call);
        if (!result.ok) pending.push({ name: call.name, text: `${call.name} ${result.error.message}`, retryable: RETRYABLE.has(result.error.code) });
        else if (result.changes.length) {
          const made = pending.findIndex((p) => p.name === call.name);
          if (made >= 0) pending.splice(made, 1);
        }
        if (result.ok && result.select) select = result.select;
        messages.push({ role: 'tool', toolCallId: call.id, name: call.name, content: JSON.stringify(result) });
      }
    }
    return finish('max_rounds');
  } finally {
    history.endGroup();
  }
}
