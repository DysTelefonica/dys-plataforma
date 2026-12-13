import { z } from "zod";

const envSchema = z.object({
  DATABASE_URL: z.string().min(1),
  APP_COMMIT: z.string().min(1).default("dev"),
  PORT: z.coerce.number().int().min(1).max(65535).default(8000),
});

export type Config = {
  databaseUrl: string;
  commit: string;
  port: number;
};

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const parsed = envSchema.parse(env);
  return { databaseUrl: parsed.DATABASE_URL, commit: parsed.APP_COMMIT, port: parsed.PORT };
}
