import type { AgentReply, AgentRequest } from "@housecrafter/agent";

/** Same origin: the Vite dev server proxies `/api` to the local API (see `vite.config.ts`). */
export const AGENT_URL = "/api/agent";

export const STOPPED = "Stopped.";
export const SIGNED_OUT = "You are signed out. Sign in again to use the agent.";
export const UNREACHABLE = "The API is unreachable. Locally, run it next to the web app (see web/README.md).";

export interface SendOptions {
  /** Clerk's `getToken()`: the session token, or null when signed out. */
  getToken: () => Promise<string | null>;
  signal?: AbortSignal;
  fetchImpl?: typeof fetch;
}

/** The `send` of `runTurn`: one `POST /api/agent` with the session token; failures become readable errors. */
export function createSend({ getToken, signal, fetchImpl = fetch }: SendOptions) {
  return async (request: AgentRequest): Promise<AgentReply> => {
    const token = await getToken();
    if (!token) throw new Error(SIGNED_OUT);
    if (signal?.aborted) throw new Error(STOPPED);
    let res: Response;
    try {
      res = await fetchImpl(AGENT_URL, {
        method: "POST",
        headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
        body: JSON.stringify(request),
        signal,
      });
    } catch {
      throw new Error(signal?.aborted ? STOPPED : UNREACHABLE);
    }
    const body = (await res.json().catch(() => null)) as { message?: AgentReply["message"]; error?: { message?: string } } | null;
    if (signal?.aborted) throw new Error(STOPPED);
    if (res.ok && body?.message?.role === "assistant") return { message: body.message };
    if (res.status === 401) throw new Error(SIGNED_OUT);
    if (body?.error?.message) throw new Error(`Server error ${res.status}: ${body.error.message}`);
    // Vite's dev proxy answers an empty 502 when nothing listens on the API port; the API's own errors are JSON.
    if (res.status === 502 || res.status === 504) throw new Error(UNREACHABLE);
    throw new Error(`Server error ${res.status}.`);
  };
}
