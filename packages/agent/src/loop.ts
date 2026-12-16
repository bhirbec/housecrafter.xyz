import { summarize, type ActionResult, type History, type Id } from '@housecrafter/domain';
import type { AgentMessage, AgentReply, AgentRequest, ToolCall, ToolResult } from './types.ts';

export const MAX_ROUNDS = 12;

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

/** The house as the model sees it every round: levels and the objects on them, one per line. */
export function houseSummary(history: History): string {
  return summarize(history.state)
    .map((o) => `${o.id} ${o.type} "${o.label}"${o.levelId && o.type !== 'level' ? ` on ${o.levelId}` : ''}`)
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
      if (calls.length === 0) return finish('done');
      for (const call of calls) {
        const result = execute(history, call);
        if (result.ok && result.select) select = result.select;
        messages.push({ role: 'tool', toolCallId: call.id, name: call.name, content: JSON.stringify(result) });
      }
    }
    return finish('max_rounds');
  } finally {
    history.endGroup();
  }
}
