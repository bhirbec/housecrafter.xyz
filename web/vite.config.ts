import { cpSync, createReadStream, statSync } from "node:fs";
import { resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";

const TEXTURES = fileURLToPath(new URL("../packages/textures/assets", import.meta.url));

/** Serves `packages/textures/assets` at `/textures` in dev and copies it into the build output. */
function textureAssets(): Plugin {
  let outDir = "dist";
  return {
    name: "housecrafter-textures",
    configResolved(config) {
      outDir = resolve(config.root, config.build.outDir);
    },
    configureServer(server) {
      server.middlewares.use("/textures", (req, res, next) => {
        const file = resolve(TEXTURES, "." + decodeURIComponent((req.url ?? "").split("?")[0]!));
        if (!file.startsWith(TEXTURES + sep) || !file.endsWith(".jpg")) return next();
        try {
          if (!statSync(file).isFile()) return next();
        } catch {
          return next();
        }
        res.setHeader("Content-Type", "image/jpeg");
        createReadStream(file).pipe(res);
      });
    },
    writeBundle() {
      cpSync(TEXTURES, resolve(outDir, "textures"), { recursive: true });
    },
  };
}

export default defineConfig({
  base: "/",
  plugins: [react(), textureAssets()],
  // packages/agent and packages/walk have no node_modules of their own: their imports resolve to
  // web's copies. marble3 ships three 0.163 for itself; it shares web's so the walk has one Three.
  resolve: { dedupe: ["@housecrafter/domain", "@housecrafter/textures", "marble3", "three"] },
  // The agent calls the API at /api; locally that is api/ on its default port (api/README.md), or HOUSECRAFTER_API for a second instance.
  server: { port: 5173, proxy: { "/api": process.env.HOUSECRAFTER_API ?? "http://127.0.0.1:8787" } },
});
