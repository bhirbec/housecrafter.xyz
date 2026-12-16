import { generateKeyPairSync, sign, type KeyObject } from "node:crypto";
import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "../src/app.js";
import { loadConfig } from "../src/config.js";

// A throwaway key pair stands in for the Clerk instance's signing key; the API gets only the public half.
// `cat` is the header Clerk puts on session tokens; verifyToken refuses tokens without it.
const clerkKey = generateKeyPairSync("rsa", { modulusLength: 2048 });
const otherKey = generateKeyPairSync("rsa", { modulusLength: 2048 });
const web = "http://localhost:5173";

function jwt(claims: Record<string, unknown>, key: KeyObject = clerkKey.privateKey) {
  const now = Math.floor(Date.now() / 1000);
  const part = (value: object) => Buffer.from(JSON.stringify(value)).toString("base64url");
  const body = `${part({ alg: "RS256", typ: "JWT", kid: "ins_test", cat: "cl_B7d4PD111AAA" })}.${part({
    sub: "user_123", azp: web, iss: "https://clerk.example.test", iat: now - 5, nbf: now - 5, exp: now + 60,
    ...claims,
  })}`;
  return `${body}.${sign("RSA-SHA256", Buffer.from(body), key).toString("base64url")}`;
}

let app: FastifyInstance;
const me = (headers: Record<string, string> = {}) => app.inject({ method: "GET", url: "/api/me", headers });

beforeAll(async () => {
  const jwtKey = clerkKey.publicKey.export({ type: "spki", format: "pem" }).toString();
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
