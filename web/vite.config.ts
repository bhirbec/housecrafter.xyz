import { cpSync, createReadStream, statSync } from "node:fs";
import { resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";

const TEXTURES = fileURLToPath(new URL("../packages/textures/assets", import.meta.url));
const WALK = fileURLToPath(new URL("../packages/walk/", import.meta.url));
const WEB = fileURLToPath(new URL("./", import.meta.url));
const MARBLE3 = fileURLToPath(new URL("./node_modules/marble3/", import.meta.url));

/**
 * packages/walk has no node_modules of its own: its bare imports resolve from web/, except
 * `three`, which is marble3's own copy (0.163, the one both were built on) so they share one.
 */
function walkDependencies(): Plugin {
  return {
    name: "housecrafter-walk-dependencies",
    enforce: "pre",
    resolveId(source, importer, options) {
      if (!importer?.startsWith(WALK) || /^[./\\\0]/.test(source)) return null;
      const from = source === "three" || source.startsWith("three/") ? MARBLE3 : WEB;
      return this.resolve(source, from + "index.js", { ...options, skipSelf: true });
    },
  };
}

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
  plugins: [react(), textureAssets(), walkDependencies()],
  // packages/agent has no node_modules of its own: its domain import resolves to web's copy.
  resolve: { dedupe: ["@housecrafter/domain"] },
  // The agent calls the API at /api; locally that is api/ on its default port (api/README.md).
  server: { port: 5173, proxy: { "/api": "http://127.0.0.1:8787" } },
});
