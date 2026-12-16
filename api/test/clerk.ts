import { generateKeyPairSync, sign, type KeyObject } from "node:crypto";

// A throwaway key pair stands in for the Clerk instance's signing key; the API gets only the public half.
// `cat` is the header Clerk puts on session tokens; verifyToken refuses tokens without it.
export const clerkKey = generateKeyPairSync("rsa", { modulusLength: 2048 });
export const web = "http://localhost:5173";
export const jwtKey = clerkKey.publicKey.export({ type: "spki", format: "pem" }).toString();

export function jwt(claims: Record<string, unknown>, key: KeyObject = clerkKey.privateKey) {
  const now = Math.floor(Date.now() / 1000);
  const part = (value: object) => Buffer.from(JSON.stringify(value)).toString("base64url");
  const body = `${part({ alg: "RS256", typ: "JWT", kid: "ins_test", cat: "cl_B7d4PD111AAA" })}.${part({
    sub: "user_123", azp: web, iss: "https://clerk.example.test", iat: now - 5, nbf: now - 5, exp: now + 60,
    ...claims,
  })}`;
  return `${body}.${sign("RSA-SHA256", Buffer.from(body), key).toString("base64url")}`;
}
