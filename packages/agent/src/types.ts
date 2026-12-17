import type { ActionError, Change, Id } from '@housecrafter/domain';

/** One tool call the model asked for; `input` is its parsed arguments (a string when they were not JSON). */
export interface ToolCall {
  id: string;
  name: string;
  input: unknown;
}

/** The conversation as the browser keeps it and `POST /api/agent` takes it: provider-neutral. */
export type AgentMessage =
  | { role: 'user'; content: string }
  | { role: 'assistant'; content: string; toolCalls?: ToolCall[] }
  | { role: 'tool'; toolCallId: string; name: string; content: string };

export type AssistantMessage = Extract<AgentMessage, { role: 'assistant' }>;

/** Body of `POST /api/agent`. */
export interface AgentRequest {
  messages: AgentMessage[];
  /** Compact view of the house the model edits, rebuilt from the current state every round. */
  house: string;
  selection?: Id[];
}

/** Answer of `POST /api/agent`: the model's next message. */
export interface AgentReply {
  message: AssistantMessage;
}

/** What a tool call returns to the model, serialised as the tool message's content. */
export type ToolResult =
  | { ok: true; changes: Change[]; select?: Id[]; data?: unknown; note?: string }
  | { ok: false; error: ActionError; hint?: string };
