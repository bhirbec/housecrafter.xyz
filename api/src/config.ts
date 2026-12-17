import { readFileSync } from "node:fs";

export const DEFAULT_OPENAI_MODEL = "gpt-5.4-mini";

export interface Config {
  port: number;
  host: string;
  allowedOrigins: string[];
  clerk: { secretKey?: string; jwtKey?: string };
  /** `apiKey` is a function so the key never shows up when the config is logged or serialised. */
  openai: {
    model: string;
    apiKey: () => string | undefined;
    /** Cap on one round's output, reasoning included: a round of forty tool calls is about 2,500 tokens. */
    maxOutputTokens: number;
    /** Sent as `reasoning_effort` when set; unset, the model's own default applies (none for gpt-5.4-mini). */
    reasoningEffort?: string;
  };
  agentRateLimit: { max: number; windowMs: number };
}

/** The OpenAI key from the file `OPENAI_API_KEY_FILE` names, else `OPENAI_API_KEY`. Errors never quote the key. */
export function loadOpenAIKey(env: NodeJS.ProcessEnv): string | undefined {
  const file = env.OPENAI_API_KEY_FILE;
  if (file) {
    let key: string;
    try {
      key = readFileSync(file, "utf8").trim();
    } catch (error) {
      throw new Error(`OPENAI_API_KEY_FILE ${file} cannot be read (${(error as NodeJS.ErrnoException).code ?? "error"})`);
    }
    if (!key || /\s/.test(key)) throw new Error(`OPENAI_API_KEY_FILE ${file} must hold the key alone on one line`);
    return key;
  }
  return env.OPENAI_API_KEY?.trim() || undefined;
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const secretKey = env.CLERK_SECRET_KEY || undefined;
  const jwtKey = env.CLERK_JWT_KEY || undefined;
  if (!secretKey && !jwtKey) {
    throw new Error("Set CLERK_JWT_KEY or CLERK_SECRET_KEY: /api/* cannot verify sessions without one.");
  }
  const port = Number(env.PORT ?? 8787);
  if (!Number.isInteger(port) || port <= 0) throw new Error(`Invalid PORT: ${env.PORT}`);
  const allowedOrigins = (env.ALLOWED_ORIGINS ?? "http://localhost:5173")
    .split(",")
    .map((origin) => origin.trim())
    .filter(Boolean);
  const openaiKey = loadOpenAIKey(env);
  const maxOutputTokens = Number(env.OPENAI_MAX_OUTPUT_TOKENS ?? 8000);
  if (!Number.isInteger(maxOutputTokens) || maxOutputTokens < 256) throw new Error(`Invalid OPENAI_MAX_OUTPUT_TOKENS: ${env.OPENAI_MAX_OUTPUT_TOKENS}`);
  const reasoningEffort = env.OPENAI_REASONING_EFFORT?.trim() || undefined;
  if (reasoningEffort && !/^[a-z]+$/.test(reasoningEffort)) throw new Error(`Invalid OPENAI_REASONING_EFFORT: ${reasoningEffort}`);
  return {
    port,
    host: env.HOST || "127.0.0.1",
    allowedOrigins,
    clerk: { secretKey, jwtKey },
    openai: { model: env.OPENAI_MODEL || DEFAULT_OPENAI_MODEL, apiKey: () => openaiKey, maxOutputTokens, ...(reasoningEffort ? { reasoningEffort } : {}) },
    agentRateLimit: { max: 30, windowMs: 10 * 60_000 },
  };
}
