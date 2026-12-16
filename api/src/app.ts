import cors from "@fastify/cors";
import Fastify, { type FastifyServerOptions } from "fastify";
import { agentRoutes } from "./agent.js";
import { requireSession } from "./auth.js";
import type { Config } from "./config.js";

/** `fetchImpl` is the HTTP client the agent calls OpenAI with; tests pass a fake. */
export async function buildApp(config: Config, options: FastifyServerOptions = {}, fetchImpl: typeof fetch = fetch) {
  const app = Fastify(options);
  await app.register(cors, { origin: config.allowedOrigins });

  app.get("/healthz", async () => ({ ok: true }));

  // The hook is scoped to the routes registered in this plugin, whatever spelling of the URL matched them.
  await app.register(
    async (api) => {
      api.addHook("onRequest", requireSession(config));
      api.get("/me", async (request) => ({ userId: request.userId }));
      await api.register(agentRoutes(config, fetchImpl));
    },
    { prefix: "/api" },
  );
  return app;
}
