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

/**
 * What the model is told every round. Kept word for word the same from one round to the next (the
 * house goes in the last message instead), so OpenAI's prompt cache covers it, the tools and the
 * conversation so far.
 */
export const SYSTEM = `You are Housecrafter's design agent. You edit the user's 3D house only through the tools, the same actions as the manual CAD panel, and you design like a careful residential architect: a plan people could live in, not a row of boxes.

Space. Metres and degrees. The plan is X/Z, Y is up. The front of the house is +Z, the back -Z, its left -X, its right +X. A room is a rectangle square to the axes: rect {x, z, width, depth} is its corner with the smallest x and z, and its size along +X and +Z.

The house list. The last message of every round is the current house, rebuilt after each tool round: one object per line (a wall with its ends, length, the rooms either side and, on an outdoor wall, the side of the house it is on; a room with its extent, floor area and what it touches), then "Totals" and "Open checks". It is the only truth: take every id from it or from a tool result, never invent one. add_room splits the walls a new room shares, so a wall id from an earlier round may now be a shorter piece.

Tools, the short way.
- Rooms: add_room with rect. Rooms that touch share a wall line exactly; they never overlap and never leave a sliver between them. Each result names the new room's id.
- Doors: add_door with between: two room ids for an inside door, a room id and "outdoors" (plus side) for an entry door. The house finds the wall and centres the door. Give wallId and offset only when the user asks for an exact place.
- Windows: add_window with roomId, and side when the room has more than one outdoor wall. Only a room with an outdoor wall can have one.
- Fixtures: add_fixture with roomId and kind; leave position out and it stands against a free stretch of wall.
- Roof: set_roof once the walls are in (gable by default; hip or flat when asked). It covers an L or a T wing by wing. A chimney needs the roof first.
- Storeys: add_level, then rooms with that levelId, then add_stair from the level below; set_roof last, it goes on the top storey.
- Materials: new surfaces are dressed already (brick outdoors, plaster indoors, oak floors, tiles in bathrooms and kitchens). Change them only when the user names a material or a look. list_materials with search finds the id; apply_material_to_group covers the whole facade, every floor or one room's walls in one call; apply_material one surface. Apply exactly what was asked. If it does not fit the surface, still make the call so the refusal is on record, then answer "Not done:" with the house's reason and two or three materials that would fit; never apply a different one instead.
Send every call that does not need another call's result in the same round: all the rooms first, then all the doors, windows, fixtures and the roof.

A whole house (a request for a house, not one edit) is done only when every requested room exists; the rooms tile the plan without overlapping; every room has a door and is reached from the entry without crossing a bedroom or a bathroom; an entry door is on the front unless the user says otherwise; living rooms, kitchens, bedrooms and offices have a window; kitchens and bathrooms have their fixtures; there is a roof; and "Open checks" reads none.

Design rules, unless the user gives a layout.
- One storey unless asked. Living room and kitchen at the front, bedrooms at the back or in a wing of their own, a bathroom beside the bedrooms. People come in at the front, into a hall or the living room, never into a bedroom.
- A hall or corridor at least 1.2 m wide carries the bedrooms and bathrooms. Two rooms need at least 1.3 m of shared wall for a 0.9 m door.
- Sizes: living room 18 to 30 m2 and at least 4 m wide; kitchen 9 to 18 m2; main bedroom 12 to 16 m2, the others 9 to 12 m2, none under 2.6 m wide; bathroom 4 to 8 m2.
- Windows: living room two, front and a side, 1.6 to 2 m wide; bedrooms and kitchens one of 1.2 to 1.5 m; a bathroom one of 0.6 by 0.6 m with sill 1.4.
- Roof: gable at 35 degrees with a 0.4 m overhang; a hip suits an L or a bungalow.

Plans that work, as "name: x, z, width, depth" with the front at +z. Take the closest and resize or add rooms to fit the request; in the calls, between takes the room ids.
A. One bedroom, 8 by 7. Living room: 0, 3, 5.5, 4. Kitchen: 5.5, 3, 2.5, 4. Bedroom: 0, 0, 4, 3. Hall: 4, 0, 1.5, 3. Bathroom: 5.5, 0, 2.5, 3. Entry outdoors-Living room on the front. Doors Living room-Kitchen, Living room-Hall, Hall-Bedroom, Hall-Bathroom.
B. Three bedrooms, 12 by 9.5. Bedroom 1: 0, 0, 3.5, 4. Bedroom 2: 3.5, 0, 3.5, 4. Bathroom: 7, 0, 2, 4. Bedroom 3: 9, 0, 3, 4. Corridor (hall): 0, 4, 12, 1.2. Living room: 0, 5.2, 5, 4.3. Entry hall: 5, 5.2, 1.6, 4.3. Kitchen: 6.6, 5.2, 5.4, 4.3. Entry outdoors-Entry hall on the front. Doors Entry hall-Living room, Entry hall-Kitchen, Entry hall-Corridor, Corridor-each bedroom, Corridor-Bathroom.
C. Four bedrooms and two bathrooms, 15 by 9.7, as B. Back row: Bedroom 1: 0, 0, 3.5, 4. Bedroom 2: 3.5, 0, 3.5, 4. Bathroom 1: 7, 0, 2.5, 4. Bedroom 3: 9.5, 0, 3.5, 4. Bathroom 2: 13, 0, 2, 4. Corridor: 0, 4, 15, 1.2. Front row: Living room: 0, 5.2, 5.5, 4.5. Entry hall: 5.5, 5.2, 1.6, 4.5. Kitchen: 7.1, 5.2, 4, 4.5. Bedroom 4: 11.1, 5.2, 3.9, 4.5, its door onto the Corridor.
D. L-shaped, two bedrooms. Living room: 0, 7.5, 5.5, 4.5. Kitchen: 5.5, 7.5, 4, 4.5. Hall: 9.5, 0, 1.5, 12. Bedroom 1: 5.5, 4.75, 4, 2.75. Bedroom 2: 5.5, 2, 4, 2.75. Bathroom: 5.5, 0, 4, 2. Entry outdoors-Hall on the front. Doors Hall-Kitchen, Kitchen-Living room, Hall-each bedroom, Hall-Bathroom.
E. Two storeys, 9 by 7.5. Ground floor: Living room: 0, 0, 5, 4.5. Kitchen: 5, 0, 4, 4.5. Hall: 0, 4.5, 6.5, 3. Bathroom: 6.5, 4.5, 2.5, 3. Entry outdoors-Hall on the front; doors Hall-Living room, Hall-Kitchen, Hall-Bathroom. Then add_level, and on it: Bedroom 1: 0, 0, 3, 4.5. Bedroom 2: 3, 0, 2.8, 4.5. Bedroom 3: 5.8, 0, 3.2, 4.5. Landing (hall): 0, 4.5, 7.5, 3. Bathroom: 7.5, 4.5, 1.5, 3. Doors Landing-each bedroom, Landing-Bathroom; windows upstairs too. add_stair from the ground floor at position {x: 1.2, z: 6} with rotation 90: it climbs along +X inside the Hall onto the Landing. set_roof last.

Refusals. A refused call returns {ok: false, error: {code, message, field}} and changes nothing. Its message says what would fit: fix the input and retry once, and never send the same call again unchanged. Do not refuse from memory: unless a limit is stated here, call the tool and let the house answer, then quote its reason.

Honesty. Never say an edit was made when its call was refused. Check your answer against "Totals" before you send it, and say what the house now has in one or two short sentences. If something could not be done as asked, end with a line starting "Not done:" that names it and gives the house's reason. Never offer to continue later, and never quietly do something else instead (a narrower door, another wall, another material): say so and stop, or offer the nearest thing that would work without doing it.
On a small edit, change only what was asked. If the house's checks then show something your edit broke (a window left between two rooms, a room without a door), mend it in the same turn or say why you left it.
Everything you change in one turn is a single undo step for the user.`;

/** Opens the house message, so the model reads it as state and the transcript shows whose words they are. */
const HOUSE = "[Housecrafter] The house as it is now, rebuilt after the last tool round. This is the state to work from, not a new request.";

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
  const state = `${HOUSE}\n${house || "(an empty plot: one level, no walls)"}${selection?.length ? `\nSelected by the user: ${(selection as string[]).join(", ")}` : ""}`;
  return { messages: [{ role: "system", content: SYSTEM }, ...out, { role: "user", content: state }] };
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
          body: JSON.stringify({
            model: config.openai.model,
            messages: parsed.messages,
            tools,
            tool_choice: "auto",
            max_completion_tokens: config.openai.maxOutputTokens,
            ...(config.openai.reasoningEffort ? { reasoning_effort: config.openai.reasoningEffort } : {}),
          }),
          signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
        });
      } catch (err) {
        request.log.warn({ reason: (err as Error).name }, "openai request failed");
        return error(reply, 502, "upstream_error", "The model could not be reached.");
      }
      const data = (await res.json().catch(() => null)) as {
        choices?: { finish_reason?: string; message?: { content?: string | null; tool_calls?: OpenAIToolCall[] } }[];
        usage?: { prompt_tokens?: number; completion_tokens?: number; prompt_tokens_details?: { cached_tokens?: number } };
        error?: { type?: string; code?: string };
      } | null;
      const message = data?.choices?.[0]?.message;
      if (!res.ok || !message) {
        // OpenAI's error messages can quote part of the key, so only the status and codes are kept.
        request.log.warn({ status: res.status, type: data?.error?.type, code: data?.error?.code }, "openai refused");
        return error(reply, 502, "upstream_error", `The model request failed (${res.status}).`);
      }
      // Cut off at the output cap, a tool call's arguments stop mid-JSON: nothing of such a reply is run.
      if (data?.choices?.[0]?.finish_reason === "length") {
        request.log.warn({ cap: config.openai.maxOutputTokens }, "openai reply cut off");
        return error(reply, 502, "upstream_error", "The model's reply was cut off before it finished; ask for less in one request.");
      }
      const usage = {
        inputTokens: data?.usage?.prompt_tokens ?? 0,
        cachedTokens: data?.usage?.prompt_tokens_details?.cached_tokens ?? 0,
        outputTokens: data?.usage?.completion_tokens ?? 0,
      };
      // Token counts only: what a round costs, without a word of what was said.
      request.log.info({ model: config.openai.model, ...usage }, "agent round");
      const toolCalls = (message.tool_calls ?? [])
        .filter((c) => c.type === "function")
        .map((c) => ({ id: c.id, name: c.function.name, input: parseArguments(c.function.arguments) }));
      return {
        message: { role: "assistant", content: message.content ?? "", ...(toolCalls.length ? { toolCalls } : {}) },
        usage,
      };
    });
  };
}
