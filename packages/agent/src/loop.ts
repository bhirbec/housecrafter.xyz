import { summarize, type ActionResult, type History, type Id } from '@housecrafter/domain';
import type { AgentMessage, AgentReply, AgentRequest, ToolCall, ToolResult } from './types.ts';

export const MAX_ROUNDS = 12;
/** How many times one turn sends the model back to edits the house refused before taking its answer. */
export const MAX_CORRECTIONS = 2;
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
}

const n = (v: number) => String(Number(v.toFixed(2)));

/**
 * The house as the model sees it every round, one object per line. Walls carry their ends and
 * length, openings their wall and span, rooms their walls: `add_room` splits shared walls, so an id
 * the model remembers from an earlier round can be a shorter piece by now.
 */
export function houseSummary(history: History): string {
  const house = history.state;
  const detail = (id: Id): string => {
    const w = house.walls.find((x) => x.id === id);
    if (w) {
      const length = Math.hypot(w.end.x - w.start.x, w.end.z - w.start.z);
      return ` from (${n(w.start.x)}, ${n(w.start.z)}) to (${n(w.end.x)}, ${n(w.end.z)}), length ${n(length)} m`;
    }
    const o = house.openings.find((x) => x.id === id);
    if (o) return ` in ${o.wallId} at ${n(o.offset)}–${n(o.offset + o.width)} m from its start`;
    const r = house.rooms.find((x) => x.id === id);
    return r ? ` walls ${r.wallIds.join(', ')}` : '';
  };
  return summarize(house)
    .map((o) => `${o.id} ${o.type} "${o.label}"${o.levelId && o.type !== 'level' ? ` on ${o.levelId}` : ''}${detail(o.id)}`)
    .join('\n');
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

/**
 * Runs one agent turn: asks the model, runs each tool call it returns through the domain actions,
 * hands the results (refusals included) back, and repeats until it answers in plain text.
 * Every edit of the turn is one undo step.
 */
export async function runTurn(options: TurnOptions): Promise<TurnResult> {
  const { history, send, selection } = options;
  const maxRounds = options.maxRounds ?? MAX_ROUNDS;
  const messages: AgentMessage[] = [...options.messages, { role: 'user', content: options.prompt }];
  let select: Id[] | undefined;
  let refused: string[] = [];
  let corrections = 0;
  const finish = (stop: TurnResult['stop'], error?: string): TurnResult => ({
    messages,
    stop,
    ...(error !== undefined ? { error } : {}),
    ...(select ? { select } : {}),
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
        if (refused.length === 0 || corrections >= MAX_CORRECTIONS) return finish('done');
        corrections++;
        messages.push({
          role: 'user',
          content: `[Housecrafter check] Your last tool round left ${refused.length} refused edit(s) unresolved: ${refused.join('; ')}. The house list has every wall's real ends and length. Retry each on a wall piece it fits, or say exactly which could not be done and why. Do not offer to continue later.`,
        });
        refused = [];
        continue;
      }
      refused = [];
      for (const call of calls) {
        const result = execute(history, call);
        if (!result.ok && RETRYABLE.has(result.error.code)) refused.push(`${call.name} ${result.error.message}`);
        if (result.ok && result.select) select = result.select;
        messages.push({ role: 'tool', toolCallId: call.id, name: call.name, content: JSON.stringify(result) });
      }
    }
    return finish('max_rounds');
  } finally {
    history.endGroup();
  }
}
