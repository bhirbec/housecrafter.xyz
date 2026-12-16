import cors from "@fastify/cors";
import Fastify, { type FastifyServerOptions } from "fastify";
import { requireSession } from "./auth.js";
import type { Config } from "./config.js";

export async function buildApp(config: Config, options: FastifyServerOptions = {}) {
  const app = Fastify(options);
  await app.register(cors, { origin: config.allowedOrigins });

  app.get("/healthz", async () => ({ ok: true }));

  // The hook is scoped to the routes registered in this plugin, whatever spelling of the URL matched them.
  await app.register(
    async (api) => {
      api.addHook("onRequest", requireSession(config));
      api.get("/me", async (request) => ({ userId: request.userId }));
    },
    { prefix: "/api" },
  );
  return app;
}
