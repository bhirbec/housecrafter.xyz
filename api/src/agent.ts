import type { FastifyInstance, FastifyReply } from "fastify";
import tools from "./agent-tools.json" with { type: "json" };
import type { Config } from "./config.js";

// Wire format of packages/agent (src/types.ts); the API keeps its own copy so it needs no domain TypeScript.
interface ToolCall {
  id: string;
  name: string;
  input: unknown;
}
type AgentMessage =
  | { role: "user"; content: string }
  | { role: "assistant"; content: string; toolCalls?: ToolCall[] }
  | { role: "tool"; toolCallId: string; name: string; content: string };

const LIMITS = { messages: 200, chars: 200_000, house: 50_000, selection: 50 };
const UPSTREAM_TIMEOUT_MS = 90_000;

const SYSTEM = `You are Housecrafter's design agent. You edit the user's 3D house only through the tools, the same actions as the manual CAD panel.
Units: metres and degrees. The floor plan is X/Z (Y is up); a wall is a centre line from start {x, z} to end {x, z}.
Objects are referred to by id. The current house is listed below as "id type label on level"; call get_house or list_objects for details before editing an object you have not seen.
A refused tool call returns {ok: false, error: {code, message, field}}: fix the input and retry, or tell the user why it cannot be done.
Wall geometry: the list gives each wall's ends and length, each opening's wall and span, each room's walls. It is rebuilt after every tool round and is the only truth: add_room splits the walls a new room shares, so a wall id from an earlier round may now be a shorter piece. Before add_door or add_window, pick the wall from the current list and keep offset + width inside its length.
On out_of_range, do not repeat the call or give up: find in the list the wall piece that covers the place you meant, measure the offset from that piece's start, and retry.
A whole-house request ("finished house", "4 bedrooms") is done only when every requested room exists, rooms tile without overlapping, each room has a door, an entry door (about 0.9 m wide, 2.1 m tall) is in an exterior wall, living rooms and bedrooms have a window in an exterior wall, and there is a roof. Keep calling tools until it is; never end with an offer to continue. If something still fails after retries, say exactly what is missing and the error.
Everything you change in one turn is a single undo step for the user. When the edit is done, answer in one or two short sentences without tool calls.`;

type OpenAIMessage =
  | { role: "system" | "user"; content: string }
  | { role: "assistant"; content: string | null; tool_calls?: OpenAIToolCall[] }
  | { role: "tool"; tool_call_id: string; content: string };
interface OpenAIToolCall {
  id: string;
  type: "function";
  function: { name: string; arguments: string };
}

function error(reply: FastifyReply, status: number, code: string, message: string) {
  return reply.code(status).send({ error: { code, message } });
}

const isString = (v: unknown): v is string => typeof v === "string";

/** The conversation in OpenAI's shape, or a sentence saying what is wrong with the body. */
function parseBody(body: unknown): { messages: OpenAIMessage[] } | string {
  if (typeof body !== "object" || body === null) return "Body must be a JSON object.";
  const { messages, house, selection } = body as Record<string, unknown>;
  if (!Array.isArray(messages) || messages.length === 0 || messages.length > LIMITS.messages) {
    return `messages must be an array of 1 to ${LIMITS.messages} messages.`;
  }
  if (!isString(house) || house.length > LIMITS.house) return `house must be a string of at most ${LIMITS.house} characters.`;
  if (selection !== undefined && (!Array.isArray(selection) || selection.length > LIMITS.selection || !selection.every(isString))) {
    return "selection must be an array of ids.";
  }
  if (JSON.stringify(messages).length > LIMITS.chars) return `messages exceed ${LIMITS.chars} characters.`;

  const out: OpenAIMessage[] = [];
  for (const [i, m] of (messages as AgentMessage[]).entries()) {
    if (m?.role === "user" && isString(m.content)) out.push({ role: "user", content: m.content });
    else if (m?.role === "tool" && isString(m.toolCallId) && isString(m.content)) {
      out.push({ role: "tool", tool_call_id: m.toolCallId, content: m.content });
    } else if (m?.role === "assistant" && isString(m.content) && (m.toolCalls === undefined || Array.isArray(m.toolCalls))) {
      const calls = m.toolCalls ?? [];
      if (!calls.every((c) => isString(c?.id) && isString(c?.name))) return `messages[${i}] has a malformed tool call.`;
      out.push({
        role: "assistant",
        content: m.content || null,
        ...(calls.length
          ? { tool_calls: calls.map((c) => ({ id: c.id, type: "function" as const, function: { name: c.name, arguments: JSON.stringify(c.input ?? {}) } })) }
          : {}),
      });
    } else return `messages[${i}] is not a user, assistant or tool message.`;
  }
  const context = `Current house:\n${house || "(empty)"}${selection?.length ? `\nSelected: ${(selection as string[]).join(", ")}` : ""}`;
  return { messages: [{ role: "system", content: `${SYSTEM}\n\n${context}` }, ...out] };
}

function parseArguments(raw: string): unknown {
  try {
    return JSON.parse(raw);
  } catch {
    return raw;
  }
}

/** Per-account sliding window, in memory: one process serves the API. */
function rateLimiter({ max, windowMs }: Config["agentRateLimit"]) {
  const hits = new Map<string, number[]>();
  return (userId: string, now = Date.now()): number => {
    const recent = (hits.get(userId) ?? []).filter((t) => now - t < windowMs);
    if (recent.length >= max) {
      hits.set(userId, recent);
      return Math.ceil((recent[0]! + windowMs - now) / 1000);
    }
    recent.push(now);
    hits.set(userId, recent);
    if (hits.size > 10_000) for (const [id, ts] of hits) if (ts.every((t) => now - t >= windowMs)) hits.delete(id);
    return 0;
  };
}

/** `POST /agent` (under the session-checked `/api` prefix): one model round with the domain tools. */
export function agentRoutes(config: Config, fetchImpl: typeof fetch) {
  const limit = rateLimiter(config.agentRateLimit);
  return async (api: FastifyInstance) => {
    api.post("/agent", async (request, reply) => {
      const apiKey = config.openai.apiKey();
      if (!apiKey) return error(reply, 503, "agent_unavailable", "The agent is not configured on this server.");
      const retryAfter = limit(request.userId!);
      if (retryAfter) {
        reply.header("retry-after", String(retryAfter));
        return error(reply, 429, "rate_limited", `Too many agent requests; retry in ${retryAfter} s.`);
      }
      const parsed = parseBody(request.body);
      if (typeof parsed === "string") return error(reply, 400, "invalid_request", parsed);

      let res: Response;
      try {
        res = await fetchImpl("https://api.openai.com/v1/chat/completions", {
          method: "POST",
          headers: { authorization: `Bearer ${apiKey}`, "content-type": "application/json" },
          body: JSON.stringify({ model: config.openai.model, messages: parsed.messages, tools, tool_choice: "auto" }),
          signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
        });
      } catch (err) {
        request.log.warn({ reason: (err as Error).name }, "openai request failed");
        return error(reply, 502, "upstream_error", "The model could not be reached.");
      }
      const data = (await res.json().catch(() => null)) as {
        choices?: { message?: { content?: string | null; tool_calls?: OpenAIToolCall[] } }[];
        error?: { type?: string; code?: string };
      } | null;
      const message = data?.choices?.[0]?.message;
      if (!res.ok || !message) {
        // OpenAI's error messages can quote part of the key, so only the status and codes are kept.
        request.log.warn({ status: res.status, type: data?.error?.type, code: data?.error?.code }, "openai refused");
        return error(reply, 502, "upstream_error", `The model request failed (${res.status}).`);
      }
      const toolCalls = (message.tool_calls ?? [])
        .filter((c) => c.type === "function")
        .map((c) => ({ id: c.id, name: c.function.name, input: parseArguments(c.function.arguments) }));
      return {
        message: { role: "assistant", content: message.content ?? "", ...(toolCalls.length ? { toolCalls } : {}) },
      };
    });
  };
}
