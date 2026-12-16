export interface Config {
  port: number;
  host: string;
  allowedOrigins: string[];
  clerk: { secretKey?: string; jwtKey?: string };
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
  return { port, host: env.HOST || "127.0.0.1", allowedOrigins, clerk: { secretKey, jwtKey } };
}
