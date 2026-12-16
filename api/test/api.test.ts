import { generateKeyPairSync } from "node:crypto";
import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "../src/app.js";
import { loadConfig } from "../src/config.js";
import { jwt, jwtKey, web } from "./clerk.js";

const otherKey = generateKeyPairSync("rsa", { modulusLength: 2048 });

let app: FastifyInstance;
const me = (headers: Record<string, string> = {}) => app.inject({ method: "GET", url: "/api/me", headers });

beforeAll(async () => {
  app = await buildApp(loadConfig({ CLERK_JWT_KEY: jwtKey }));
});
afterAll(() => app.close());

describe("health", () => {
  it("answers without auth", async () => {
    const res = await app.inject({ method: "GET", url: "/healthz" });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ ok: true });
  });
});

describe("/api/me", () => {
  const unauthorized = { error: { code: "unauthorized", message: expect.any(String) } };

  it("refuses a request without a token", async () => {
    const res = await me();
    expect(res.statusCode).toBe(401);
    expect(res.json()).toEqual(unauthorized);
  });

  it.each([
    ["a malformed token", "Bearer not-a-jwt"],
    ["a non-bearer scheme", `Basic ${jwt({})}`],
    ["a token signed by another key", `Bearer ${jwt({}, otherKey.privateKey)}`],
    ["an expired token", `Bearer ${jwt({ exp: Math.floor(Date.now() / 1000) - 120 })}`],
    ["a token minted for another origin", `Bearer ${jwt({ azp: "https://evil.example" })}`],
  ])("refuses %s", async (_name, authorization) => {
    const res = await me({ authorization });
    expect(res.statusCode).toBe(401);
    expect(res.json()).toEqual(unauthorized);
  });

  it("returns the user id of a verified session", async () => {
    const res = await me({ authorization: `Bearer ${jwt({})}` });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ userId: "user_123" });
  });
});

describe("CORS", () => {
  it("allows the configured web origin", async () => {
    const res = await app.inject({ method: "GET", url: "/healthz", headers: { origin: web } });
    expect(res.headers["access-control-allow-origin"]).toBe(web);
  });

  it("rejects an unlisted origin", async () => {
    const res = await app.inject({
      method: "OPTIONS",
      url: "/api/me",
      headers: { origin: "https://evil.example", "access-control-request-method": "GET" },
    });
    expect(res.headers["access-control-allow-origin"]).toBeUndefined();
  });
});

describe("config", () => {
  it("refuses to start without a Clerk key", () => {
    expect(() => loadConfig({})).toThrow(/CLERK_JWT_KEY or CLERK_SECRET_KEY/);
  });
});
