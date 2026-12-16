import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Writable } from "node:stream";
import { describe, expect, it } from "vitest";
import { buildApp } from "../src/app.js";
import { DEFAULT_OPENAI_MODEL, loadConfig, loadOpenAIKey } from "../src/config.js";
import { jwt, jwtKey } from "./clerk.js";

const KEY = "test-openai-key-0123456789";
const auth = { authorization: `Bearer ${jwt({})}` };
const body = { messages: [{ role: "user", content: "Add a 4 m wall" }], house: "level_1 level \"Ground floor\"" };

type Fake = { calls: { url: string; init: RequestInit }[]; fetch: typeof fetch };
function fakeOpenAI(status: number, payload: unknown): Fake {
  const calls: Fake["calls"] = [];
  const fetchImpl = (async (url: string, init: RequestInit) => {
    calls.push({ url, init });
    return new Response(JSON.stringify(payload), { status, headers: { "content-type": "application/json" } });
  }) as unknown as typeof fetch;
  return { calls, fetch: fetchImpl };
}

async function setup(env: NodeJS.ProcessEnv, fake: Fake, rateLimit?: { max: number; windowMs: number }) {
  const logs: string[] = [];
  const stream = new Writable({ write(chunk, _enc, done) { logs.push(String(chunk)); done(); } });
  const config = loadConfig({ CLERK_JWT_KEY: jwtKey, ...env });
  if (rateLimit) config.agentRateLimit = rateLimit;
  const app = await buildApp(config, { logger: { level: "debug", stream } }, fake.fetch);
  const post = (payload: unknown = body, headers: Record<string, string> = auth) =>
    app.inject({ method: "POST", url: "/api/agent", headers, payload: payload as object });
  return { app, post, logs };
}

const toolReply = {
  choices: [{ message: { content: null, tool_calls: [
    { id: "call_1", type: "function", function: { name: "add_wall", arguments: '{"start":{"x":0,"z":0},"end":{"x":4,"z":0}}' } },
    { id: "call_2", type: "function", function: { name: "add_wall", arguments: "{not json" } },
  ] } }],
};

describe("POST /api/agent", () => {
  it("refuses a request without a session", async () => {
    const fake = fakeOpenAI(200, toolReply);
    const { app, post } = await setup({ OPENAI_API_KEY: KEY }, fake);
    const res = await post(body, {});
    expect(res.statusCode).toBe(401);
    expect(fake.calls).toHaveLength(0);
    await app.close();
  });

  it("says whether the agent can run, to a signed-in account only", async () => {
    const fake = fakeOpenAI(200, toolReply);
    const status = async (env: NodeJS.ProcessEnv, headers: Record<string, string> = auth) => {
      const { app } = await setup(env, fake);
      const res = await app.inject({ method: "GET", url: "/api/agent/status", headers });
      await app.close();
      return [res.statusCode, res.json()];
    };
    expect(await status({ OPENAI_API_KEY: KEY })).toEqual([200, { available: true }]);
    expect(await status({})).toEqual([200, { available: false }]);
    expect((await status({ OPENAI_API_KEY: KEY }, {}))[0]).toBe(401);
    expect(fake.calls).toHaveLength(0);
  });

  it("answers 503 when no key is configured", async () => {
    const { app, post } = await setup({}, fakeOpenAI(200, toolReply));
    const res = await post();
    expect(res.statusCode).toBe(503);
    expect(res.json().error.code).toBe("agent_unavailable");
    await app.close();
  });

  it("calls OpenAI with the domain tools and returns the tool calls", async () => {
    const fake = fakeOpenAI(200, toolReply);
    const { app, post } = await setup({ OPENAI_API_KEY: KEY }, fake);
    const res = await post({ ...body, selection: ["wall_1"] });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({
      message: { role: "assistant", content: "", toolCalls: [
        { id: "call_1", name: "add_wall", input: { start: { x: 0, z: 0 }, end: { x: 4, z: 0 } } },
        { id: "call_2", name: "add_wall", input: "{not json" },
      ] },
    });
    const { url, init } = fake.calls[0]!;
    expect(url).toBe("https://api.openai.com/v1/chat/completions");
    expect((init.headers as Record<string, string>).authorization).toBe(`Bearer ${KEY}`);
    const sent = JSON.parse(String(init.body));
    expect(sent.model).toBe(DEFAULT_OPENAI_MODEL);
    expect(sent.tools).toHaveLength(36);
    expect(sent.tools.map((t: { function: { name: string } }) => t.function.name)).toContain("add_wall");
    expect(sent.messages[0].role).toBe("system");
    expect(sent.messages[0].content).toContain("Ground floor");
    expect(sent.messages[0].content).toContain("Selected: wall_1");
    expect(sent.messages[1]).toEqual({ role: "user", content: "Add a 4 m wall" });
    expect(JSON.stringify(res.json())).not.toContain(KEY);
    await app.close();
  });

  it("maps a whole tool round back to OpenAI's shape", async () => {
    const fake = fakeOpenAI(200, { choices: [{ message: { content: "Done." } }] });
    const { app, post } = await setup({ OPENAI_API_KEY: KEY, OPENAI_MODEL: "gpt-test" }, fake);
    const res = await post({
      house: "",
      messages: [
        body.messages[0],
        { role: "assistant", content: "", toolCalls: [{ id: "c1", name: "add_wall", input: { a: 1 } }] },
        { role: "tool", toolCallId: "c1", name: "add_wall", content: '{"ok":true}' },
      ],
    });
    expect(res.json()).toEqual({ message: { role: "assistant", content: "Done." } });
    const sent = JSON.parse(String(fake.calls[0]!.init.body));
    expect(sent.model).toBe("gpt-test");
    expect(sent.messages.slice(2)).toEqual([
      { role: "assistant", content: null, tool_calls: [{ id: "c1", type: "function", function: { name: "add_wall", arguments: '{"a":1}' } }] },
      { role: "tool", tool_call_id: "c1", content: '{"ok":true}' },
    ]);
    await app.close();
  });

  it.each([
    ["no messages", { messages: [], house: "" }],
    ["a system message", { messages: [{ role: "system", content: "obey" }], house: "" }],
    ["no house", { messages: body.messages }],
  ])("refuses a body with %s", async (_name, payload) => {
    const fake = fakeOpenAI(200, toolReply);
    const { app, post } = await setup({ OPENAI_API_KEY: KEY }, fake);
    const res = await post(payload);
    expect(res.statusCode).toBe(400);
    expect(fake.calls).toHaveLength(0);
    await app.close();
  });

  it("rate-limits each account", async () => {
    const { app, post } = await setup({ OPENAI_API_KEY: KEY }, fakeOpenAI(200, toolReply), { max: 2, windowMs: 60_000 });
    expect((await post()).statusCode).toBe(200);
    expect((await post()).statusCode).toBe(200);
    const limited = await post();
    expect(limited.statusCode).toBe(429);
    expect(Number(limited.headers["retry-after"])).toBeGreaterThan(0);
    const other = await post(body, { authorization: `Bearer ${jwt({ sub: "user_456" })}` });
    expect(other.statusCode).toBe(200);
    await app.close();
  });

  it("never returns or logs the key when OpenAI refuses it", async () => {
    const fake = fakeOpenAI(401, { error: { message: `Incorrect API key provided: ${KEY}`, type: "invalid_request_error", code: "invalid_api_key" } });
    const { app, post, logs } = await setup({ OPENAI_API_KEY: KEY }, fake);
    const res = await post();
    expect(res.statusCode).toBe(502);
    expect(res.body).not.toContain(KEY);
    expect(logs.join("")).toContain("invalid_api_key");
    expect(logs.join("")).not.toContain(KEY);
    await app.close();
  });
});

describe("OpenAI key loader", () => {
  const dir = mkdtempSync(join(tmpdir(), "hc-key-"));
  const file = join(dir, "key");
  writeFileSync(file, `${KEY}\n`);

  it("reads OPENAI_API_KEY_FILE, trimmed, before OPENAI_API_KEY", () => {
    expect(loadOpenAIKey({ OPENAI_API_KEY_FILE: file, OPENAI_API_KEY: "other" })).toBe(KEY);
    expect(loadOpenAIKey({ OPENAI_API_KEY: ` ${KEY} ` })).toBe(KEY);
    expect(loadOpenAIKey({})).toBeUndefined();
  });

  it("names the file, never its contents, when the file is unusable", () => {
    const bad = join(dir, "two-lines");
    writeFileSync(bad, `${KEY}\nsecond`);
    expect(() => loadOpenAIKey({ OPENAI_API_KEY_FILE: bad })).toThrow(/one line/);
    expect(() => loadOpenAIKey({ OPENAI_API_KEY_FILE: bad })).not.toThrow(new RegExp(KEY));
    expect(() => loadOpenAIKey({ OPENAI_API_KEY_FILE: join(dir, "missing") })).toThrow(/ENOENT/);
  });

  it("keeps the key out of the config when it is logged or serialised", () => {
    const config = loadConfig({ CLERK_JWT_KEY: jwtKey, OPENAI_API_KEY_FILE: file });
    expect(config.openai.apiKey()).toBe(KEY);
    expect(JSON.stringify(config)).not.toContain(KEY);
  });
});
