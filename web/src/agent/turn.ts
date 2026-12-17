import { runTurn, type AgentMessage, type AgentReply, type AgentRequest, type ToolResult, type TurnResult } from "@housecrafter/agent";
import type { ActionResult, History, House, Id } from "@housecrafter/domain";
import type { HouseStore } from "../house/useHouseStore";

export type AgentStore = Pick<HouseStore, "house" | "apply" | "turn">;

/** One line of the Agent tab; an applied edit carries the ids it changed, so a click can select them. */
export interface Entry {
  kind: "user" | "agent" | "action" | "refused" | "error" | "check" | "undone" | "notice";
  text: string;
  ids?: string[];
}

/**
 * The `History` `runTurn` drives, forwarding every edit to the store's `apply`: the agent's edits get
 * the same starting materials and save as the Objects tab's. The turn's one undo step is the store's
 * (`store.turn`), so the group calls here have nothing to do.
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
  return store.turn(() =>
    runTurn({
      history: storeHistory(store),
      messages,
      prompt,
      selection,
      send: (request) => {
        onProgress?.([...request.messages]);
        return send(request);
      },
    }),
  );
}

/** Messages the loop writes to the model on the person's behalf; the tab shows them as its own notes. */
const CHECK = "[Housecrafter check] ";

/** The tab's lines for a stretch of conversation: prompts, applied edits, refusals and the agent's answers. */
export function entries(messages: AgentMessage[]): Entry[] {
  return messages.flatMap((m): Entry[] => {
    if (m.role === "user" && m.content.startsWith(CHECK)) return [{ kind: "check", text: "Checked the house and sent the agent back to what was left." }];
    if (m.role === "user") return [{ kind: "user", text: m.content }];
    if (m.role === "assistant") return m.content.trim() ? [{ kind: "agent", text: m.content.trim() }] : [];
    const result = JSON.parse(m.content) as ToolResult;
    if (!result.ok) return [{ kind: "refused", text: `${m.name} refused: ${result.error.code} ${result.error.message}` }];
    return result.changes.map((c) => ({ kind: "action", text: c.text, ids: c.ids }));
  });
}

/** What a finished turn did not do, said by the editor and not by the model: refused edits and gaps it left. */
export function shortfall(turn: Pick<TurnResult, "unresolved" | "gaps" | "notices"> & Partial<Pick<TurnResult, "stop" | "totals">>): Entry[] {
  const out: Entry[] = [];
  if (turn.stop === "stalled") out.push({ kind: "error", text: "The agent kept sending an edit the house refuses, so it was stopped. What it did is kept; Undo removes it." });
  if (turn.unresolved.length) out.push({ kind: "undone", text: `Not done — the house refused: ${turn.unresolved.join("; ")}.` });
  if (turn.gaps.length) out.push({ kind: "undone", text: `Left to fix: ${turn.gaps.join("; ")}.` });
  if (turn.notices.length) out.push({ kind: "notice", text: `Now in Checks: ${turn.notices.join("; ")}.` });
  // Counted from the house, whatever the answer above says.
  if (turn.totals && (turn.gaps.length || turn.unresolved.length)) out.push({ kind: "notice", text: `The house now has ${turn.totals}.` });
  return out;
}

/** The log as the tab draws it: a run of edits, refusals and the loop's checks between two messages is one activity block. */
export type LogItem = Entry | { kind: "activity"; entries: Entry[] };

const ACTIVITY = new Set<Entry["kind"]>(["action", "refused", "check"]);

export function groupLog(log: Entry[]): LogItem[] {
  const out: LogItem[] = [];
  for (const entry of log) {
    const last = out.at(-1);
    if (!ACTIVITY.has(entry.kind)) out.push(entry);
    else if (last?.kind === "activity") last.entries.push(entry);
    else out.push({ kind: "activity", entries: [entry] });
  }
  return out;
}
