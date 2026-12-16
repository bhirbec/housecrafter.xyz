import { runTurn, type AgentMessage, type AgentReply, type AgentRequest, type ToolResult, type TurnResult } from "@housecrafter/agent";
import type { ActionResult, History, House, Id } from "@housecrafter/domain";
import type { HouseStore } from "../house/useHouseStore";

export type AgentStore = Pick<HouseStore, "house" | "apply">;

/** One line of the Agent tab. */
export interface Entry {
  kind: "user" | "agent" | "action" | "refused" | "error";
  text: string;
}

/**
 * The `History` `runTurn` drives, forwarding every edit to the store's `apply`: the agent's edits get
 * the same starting materials, save and undo as the Objects tab's, one undo step per edit, because
 * the store groups each edit itself and History groups do not nest.
 */
function storeHistory(store: AgentStore): History {
  let state: House = store.house;
  const history = {
    get state() {
      return state;
    },
    apply(name: string, input: unknown): ActionResult {
      const result = store.apply(name, input);
      if (result.ok) state = result.state;
      return result;
    },
    beginGroup() {},
    endGroup() {},
  };
  // runTurn uses only these four members of History.
  return history as unknown as History;
}

export interface AgentTurnOptions {
  store: AgentStore;
  messages: AgentMessage[];
  prompt: string;
  send: (request: AgentRequest) => Promise<AgentReply>;
  selection?: Id[];
  /** Called before each round with the conversation so far, so the tab can show edits as they land. */
  onProgress?: (messages: AgentMessage[]) => void;
}

export function runAgentTurn({ store, messages, prompt, send, selection, onProgress }: AgentTurnOptions): Promise<TurnResult> {
  return runTurn({
    history: storeHistory(store),
    messages,
    prompt,
    selection,
    send: (request) => {
      onProgress?.([...request.messages]);
      return send(request);
    },
  });
}

/** The tab's lines for a stretch of conversation: prompts, applied edits, refusals and the agent's answers. */
export function entries(messages: AgentMessage[]): Entry[] {
  return messages.flatMap((m): Entry[] => {
    if (m.role === "user") return [{ kind: "user", text: m.content }];
    if (m.role === "assistant") return m.content.trim() ? [{ kind: "agent", text: m.content.trim() }] : [];
    const result = JSON.parse(m.content) as ToolResult;
    if (!result.ok) return [{ kind: "refused", text: `${m.name} refused: ${result.error.code} ${result.error.message}` }];
    return result.changes.map((c) => ({ kind: "action", text: c.text }));
  });
}
