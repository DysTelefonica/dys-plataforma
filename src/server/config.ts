import { z } from "zod";

const envSchema = z.object({
  DATABASE_URL: z.string().min(1),
  SESSION_SECRET: z.string().min(32),
  APP_COMMIT: z.string().min(1).default("dev"),
  PORT: z.coerce.number().int().min(1).max(65535).default(8000),
});

export type Config = {
  databaseUrl: string;
  sessionSecret: string;
  commit: string;
  port: number;
};

/** Para las órdenes de línea (migrar, sembrar) que solo necesitan la BD. */
export function loadDatabaseUrl(env: NodeJS.ProcessEnv = process.env): string {
  return envSchema.pick({ DATABASE_URL: true }).parse(env).DATABASE_URL;
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const parsed = envSchema.parse(env);
  return {
    databaseUrl: parsed.DATABASE_URL,
    sessionSecret: parsed.SESSION_SECRET,
    commit: parsed.APP_COMMIT,
    port: parsed.PORT,
  };
}
