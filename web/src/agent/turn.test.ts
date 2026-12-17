import { History, createActions, createHouse } from "@housecrafter/domain";
import type { AgentMessage } from "@housecrafter/agent";
import { describe, expect, it, vi } from "vitest";
import { AGENT_URL, SIGNED_OUT, STATUS_URL, STOPPED, UNREACHABLE, agentStatus, createSend } from "./api";
import { entries, groupLog, runAgentTurn, shortfall, type AgentStore } from "./turn";

/** The store's shape over a real History: each `apply` groups its own edits and `turn` wraps them in one step, as `useHouseStore` does. */
function fakeStore() {
  const history = new History(createActions(), createHouse());
  const store: AgentStore & { history: History } = {
    history,
    get house() {
      return history.state;
    },
    apply: vi.fn((name: string, input: unknown) => history.group(() => history.apply(name, input))),
    async turn(fn) {
      history.beginGroup();
      try {
        return await fn();
      } finally {
        history.endGroup();
      }
    },
  };
  return store;
}

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
const assistant = (content: string, toolCalls?: { id: string; name: string; input: unknown }[]) =>
  json(200, { message: { role: "assistant", content, ...(toolCalls ? { toolCalls } : {}) } });

function turn(store: AgentStore, fetchImpl: typeof fetch, getToken: () => Promise<string | null> = async () => "session-token", messages: AgentMessage[] = []) {
  return runAgentTurn({ store, messages, prompt: "Add a wall", send: createSend({ getToken, fetchImpl }) });
}

describe("agent turn", () => {
  it("applies the returned tool calls through the store, shows refusals and the answer", async () => {
    const store = fakeStore();
    const replies = [
      assistant("", [
        { id: "c1", name: "add_wall", input: { start: { x: 0, z: 0 }, end: { x: 4, z: 0 } } },
        { id: "c2", name: "add_wall", input: { start: { x: 0, z: 0 } } },
      ]),
      assistant("Added one 4 m wall."),
      // Asked once about the refused call its answer passed over.
      assistant("Added one 4 m wall. Not done: the second wall, which had no end point."),
    ];
    const fetchImpl = vi.fn(async (_url: RequestInfo | URL, _init?: RequestInit) => replies.shift()!);

    const result = await turn(store, fetchImpl);

    expect(result.stop).toBe("done");
    expect(store.apply).toHaveBeenCalledTimes(2);
    expect(store.house.walls).toHaveLength(1);
    const [url, init] = fetchImpl.mock.calls[0]!;
    expect(url).toBe(AGENT_URL);
    expect(new Headers(init!.headers).get("authorization")).toBe("Bearer session-token");
    expect(JSON.parse(init!.body as string).house).not.toContain("wall_");
    expect(JSON.parse(fetchImpl.mock.calls[1]![1]!.body as string).house).toContain("wall_");

    const lines = entries(result.messages);
    expect(lines.map((l) => l.kind)).toEqual(["user", "action", "refused", "agent", "check", "agent"]);
    expect(lines[1]!.text).toMatch(/^Added wall wall_/);
    expect(lines[2]!.text).toMatch(/^add_wall refused: invalid_input /);
    expect(lines[3]!.text).toBe("Added one 4 m wall.");
    // The tab folds the edit and the refusal into one block, and the edit can select the wall it made.
    expect(lines[1]!.ids).toEqual([store.house.walls[0]!.id]);
    const shown = groupLog([...lines, ...shortfall({ unresolved: [], gaps: [], notices: ["Room has no door"] })]);
    // The loop's check folds into its own block between the two answers.
    expect(shown.map((item) => item.kind)).toEqual(["user", "activity", "agent", "activity", "agent", "notice"]);
    expect(shown[1]!.kind === "activity" && shown[1]!.entries.map((e) => e.kind)).toEqual(["action", "refused"]);

    expect(store.history.undo()).toBe(true);
    expect(store.house.walls).toHaveLength(0);
  });

  it("reports signed out, an unreachable API and server errors instead of throwing", async () => {
    const store = fakeStore();
    const never = vi.fn(async () => assistant("x"));
    expect((await turn(store, never, async () => null)).error).toBe(SIGNED_OUT);
    expect(never).not.toHaveBeenCalled();

    const down = async () => {
      throw new TypeError("Failed to fetch");
    };
    expect((await turn(store, down)).error).toBe(UNREACHABLE);
    expect((await turn(store, async () => new Response("", { status: 502 }))).error).toBe(UNREACHABLE);
    expect((await turn(store, async () => json(401, { error: { code: "unauthorized", message: "no" } }))).error).toBe(SIGNED_OUT);
    const busy = await turn(store, async () => json(429, { error: { code: "rate_limited", message: "Too many agent requests; retry in 9 s." } }));
    expect(busy.stop).toBe("error");
    expect(busy.error).toBe("Server error 429: Too many agent requests; retry in 9 s.");
    expect(store.house.walls).toHaveLength(0);
  });

  it("stops when aborted and keeps the edits already made", async () => {
    const store = fakeStore();
    const controller = new AbortController();
    const fetchImpl = vi.fn(async (_url: RequestInfo | URL, _init?: RequestInit) => {
      if (fetchImpl.mock.calls.length === 1) return assistant("", [{ id: "c1", name: "add_wall", input: { start: { x: 0, z: 0 }, end: { x: 3, z: 0 } } }]);
      controller.abort();
      throw new DOMException("aborted", "AbortError");
    });
    const result = await runAgentTurn({
      store,
      messages: [],
      prompt: "Walls",
      send: createSend({ getToken: async () => "t", fetchImpl, signal: controller.signal }),
    });
    expect(result.error).toBe(STOPPED);
    expect(store.house.walls).toHaveLength(1);
  });
});

describe("agent status", () => {
  const token = async () => "session-token";

  it("tells signed out, unreachable and not configured apart from ready", async () => {
    const never = vi.fn(async () => json(200, { available: true }));
    expect(await agentStatus(async () => null, never)).toBe("signed-out");
    expect(never).not.toHaveBeenCalled();
    expect(await agentStatus(token, async () => json(401, { error: { code: "unauthorized" } }))).toBe("signed-out");
    expect(await agentStatus(token, async () => new Response("", { status: 502 }))).toBe("unreachable");
    const down = async () => {
      throw new TypeError("Failed to fetch");
    };
    expect(await agentStatus(token, down)).toBe("unreachable");
    expect(await agentStatus(token, async () => json(200, { available: false }))).toBe("unconfigured");

    const ok = vi.fn(async (_url: RequestInfo | URL, _init?: RequestInit) => json(200, { available: true }));
    expect(await agentStatus(token, ok)).toBe("ready");
    expect(ok.mock.calls[0]![0]).toBe(STATUS_URL);
    expect(new Headers(ok.mock.calls[0]![1]!.headers).get("authorization")).toBe("Bearer session-token");
  });
});

