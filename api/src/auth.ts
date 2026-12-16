import { verifyToken } from "@clerk/backend";
import type { FastifyReply, FastifyRequest } from "fastify";
import type { Config } from "./config.js";

declare module "fastify" {
  interface FastifyRequest {
    userId?: string;
  }
}

function unauthorized(reply: FastifyReply, message: string) {
  return reply.code(401).send({ error: { code: "unauthorized", message } });
}

/** onRequest hook: a verified Clerk session token, or 401. */
export function requireSession(config: Config) {
  // Clerk sets `azp` to the page's origin, so only tokens minted for our own web app pass.
  const options = { ...config.clerk, authorizedParties: config.allowedOrigins };
  return async (request: FastifyRequest, reply: FastifyReply) => {
    const match = /^Bearer (\S+)$/.exec(request.headers.authorization ?? "");
    if (!match) return unauthorized(reply, "Missing bearer token.");
    try {
      const claims = await verifyToken(match[1], options);
      request.userId = claims.sub;
    } catch (error) {
      request.log.info({ reason: (error as { reason?: string }).reason }, "session token refused");
      return unauthorized(reply, "Invalid or expired session token.");
    }
  };
}
