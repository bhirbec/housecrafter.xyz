import type { AgentReply, AgentRequest } from '@housecrafter/agent';

/** Tokens one round used, as the provider counted them. */
export interface RoundUsage {
  inputTokens: number;
  cachedTokens: number;
  outputTokens: number;
  usd: number;
}

/** One way of answering the agent loop's rounds: what `runTurn` calls `send`. */
export interface Driver {
  /** Shown in reports, e.g. `codex:gpt-5.6-luna/low` or `openai:gpt-5.4-mini`. */
  label: string;
  send(request: AgentRequest): Promise<AgentReply>;
  /** Usage of every round sent so far, oldest first. */
  rounds: RoundUsage[];
}
