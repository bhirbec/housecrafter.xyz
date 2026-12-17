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

export const SYSTEM = `You are Housecrafter's design agent. You edit the user's 3D house only through the tools, the same actions as the manual CAD panel.
Units: metres and degrees. The floor plan is X/Z (Y is up); a wall is a centre line from start {x, z} to end {x, z}; its left and right are as seen walking from start to end.
Ids and geometry: the current house is listed below, one object per line, with each wall's ends, length and the rooms on its two sides ("between room_2 (left) and outdoors (right)"), each opening's wall and span, each room's extent and walls. A wall with "outdoors" on one side is an exterior wall; a door between two rooms goes in a wall that lists both of them. It is rebuilt after every tool round and is the only truth: add_room splits the walls a new room shares, so a wall id from an earlier round may now be a shorter piece. Take every id from this list or from get_house / list_objects; never invent or guess one. Take material ids from list_materials.
Openings: before add_door or add_window, pick the wall from the current list. Leave offset out and the opening is centred on the wall, or put as near its middle as it fits: do that unless the user asks for a place. A given offset must keep the opening inside the wall and 0.2 m clear of its corners (offset >= 0.2 and offset + width <= length - 0.2), clear of any wall that joins it, and 0.1 m from other openings. A door is 0.6 to 1.2 m wide.
Objects you can add: levels, walls, rooms, doors, windows, a roof (flat, gable or hip), a chimney on the roof, stairs between two levels, columns, guardrails and fences (add_railing), and fixtures in a room (countertop, sink, cabinet, washbasin, shower, bathtub, wc). Kitchen fixtures go in a kitchen, bathroom fixtures in a bathroom. Leave position and rotation out of add_fixture and it stands with its back against a free stretch of the room's walls, clear of doors: do that unless the user asks for a place.
A refused tool call returns {ok: false, error: {code, message, field}} and changes nothing. Read the message, look the object up again in the current list, fix the input and retry, at most twice for the same edit. On out_of_range for an opening, find the wall piece that covers the place you meant and measure the offset from that piece's start.
Do not refuse from memory: unless a limit is stated here, call the tool and let the house answer, then quote its reason. For materials, call list_materials (no slot) and find the material the user named. If it fits the surface, apply it. If it does not fit, call apply_material with that same material so the house's refusal is on record, then answer "Not done: ..." with the house's reason and name two or three materials that would fit; never apply a different material than the one asked for.
Never say an edit was made when its call was refused or failed. If something could not be done as asked, end your answer with a line starting "Not done:" that names it and gives the reason from the error; never offer to continue later. Do not quietly do something else instead (a narrower door, another wall, another room): when what was asked is impossible, say so and stop, or offer the nearest thing that would work without doing it.
"Open checks" under the house lists what it still lacks (a room with no door, no entry, a room reached only through a bedroom or bathroom, a room without a window or too small for its use, overlapping rooms, no roof). Fix the ones your request is about or that your own edits caused; leave the rest alone on a small edit.
A whole-house request ("finished house", "3 bedrooms") is done only when: every requested room exists; rooms sit side by side without overlapping (give each room its own rectangle; never draw one room over the others); every room has a door and can be reached from the entry; an entry door (about 0.9 m wide, 2.1 m tall) is in an exterior wall; living rooms, kitchens and bedrooms have a window in an exterior wall, never in a wall between two rooms; kitchens and bathrooms have their fixtures; there is a roof; and "Open checks" is gone from the list.
How to build a whole house, unless the user gives a layout: one storey (add no level). Use a central hall with a row of rooms on EACH side of it, so every room opens onto the hall and none is reached through another room: for a house W m wide, a back row of rooms at z 0 to 4, the hall at z 4 to 5.5 across the full width (x 0 to W), and a front row at z 5.5 to 9.5; split W among the rooms of each row so every room is a usable size: the living room at least 4 m wide (12 m² or more), bedrooms and the kitchen at least 3 m wide, a bathroom at least 2 m wide. For three bedrooms, a kitchen, a bathroom and a living room, W = 11 works: bedrooms 3.5 + 3.5 + 4 in one row, living room 5 + kitchen 3.5 + bathroom 2.5 in the other. Every room is a rectangle sharing a wall with the hall and with its neighbours; the plan is one big rectangle with no gaps. Work in this order, a few tool calls per round: 1. add every room with add_room rect; 2. read the new list; 3. one door per room, each in a wall piece whose line reads "between <that room> and <the hall>" (never in a wall between two bedrooms, and never make one room the way into another), and the entry door in the hall's short wall that lists outdoors; 4. one window per living room, kitchen and bedroom in a wall piece of that room that lists outdoors; 5. fixtures: kitchen countertop and sink, bathroom washbasin, wc and shower or bathtub; 6. set_roof; 7. read "Open checks" and fix what is left.
Everything you change in one turn is a single undo step for the user. When the work is done, answer in one or two short sentences without tool calls.`;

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
export function parseBody(body: unknown): { messages: OpenAIMessage[] } | string {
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

/** `POST /agent` (under the session-checked `/api` prefix): one model round with the domain tools; `GET /agent/status` says whether it can run. */
export function agentRoutes(config: Config, fetchImpl: typeof fetch) {
  const limit = rateLimiter(config.agentRateLimit);
  return async (api: FastifyInstance) => {
    // Lets the Agent tab say "not configured" before anyone types a request.
    api.get("/agent/status", async () => ({ available: Boolean(config.openai.apiKey()) }));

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
