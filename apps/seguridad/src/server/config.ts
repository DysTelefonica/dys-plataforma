import { z } from "zod";

const parseJson = (value: string, ctx: z.RefinementCtx): unknown => {
  try {
    return JSON.parse(value);
  } catch {
    // Never include the raw value or parser error: it could leak key material into logs.
    ctx.addIssue({ code: "custom", message: "no es JSON válido" });
    return z.NEVER;
  }
};

const envSchema = z
  .object({
    // Default to production so missing JWKS fails closed unless explicitly in development/test.
    NODE_ENV: z.string().min(1).default("production"),
    PORT: z.coerce.number().int().min(1).max(65535).default(8000),
    APP_COMMIT: z.string().min(1).default("dev"),
    APP_DESPLIEGUE: z
      .string()
      .optional()
      .transform((value) => value?.trim() || undefined),
    /** Public JWKS keys from Lanzadera. Each key is validated on startup. */
    LANZADERA_JWKS: z
      .string()
      .optional()
      .transform((value) => value?.trim() || undefined)
      .pipe(
        z
          .string()
          .transform(parseJson)
          .pipe(z.looseObject({ keys: z.array(z.looseObject({})).min(1, "sin claves") }))
          .optional(),
      ),
    DATABASE_URL: z
      .string()
      .optional()
      .transform((value) => value?.trim() || undefined),
    /** Optional root folder for file attachments and contextual help documents. */
    ANEXOS_FS_RAIZ: z
      .string()
      .optional()
      .transform((value) => value?.trim() || undefined),
    /** `1` where the data are not real: every page says so. */
    ENTORNO_PRUEBAS: z
      .string()
      .default("")
      .transform((value) => value.trim() || "0")
      .pipe(z.enum(["0", "1"])),
  })
  .superRefine((env, ctx) => {
    if (!env.LANZADERA_JWKS && env.NODE_ENV !== "development" && env.NODE_ENV !== "test") {
      ctx.addIssue({
        code: "custom",
        path: ["LANZADERA_JWKS"],
        message: "obligatoria fuera de development y test: solo se entra con el pase",
      });
    }
  });

export type Config = {
  nodeEnv: string;
  port: number;
  commit: string;
  despliegue: string | undefined;
  /** Without JWKS, simulated identity is used (development and test only). */
  jwks: { keys: Record<string, unknown>[] } | undefined;
  /** Optional: without it, the server starts normally but impersonation is rejected. */
  databaseUrl: string | undefined;
  /** Optional: without it, the server starts normally and file-backed endpoints return 503. */
  raizAnexos: string | undefined;
  /** The data are not real, and every page says so. */
  entornoPruebas: boolean;
};

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const e = envSchema.parse(env);
  return {
    nodeEnv: e.NODE_ENV,
    port: e.PORT,
    commit: e.APP_COMMIT,
    despliegue: e.APP_DESPLIEGUE,
    jwks: e.LANZADERA_JWKS,
    databaseUrl: e.DATABASE_URL,
    raizAnexos: e.ANEXOS_FS_RAIZ,
    entornoPruebas: e.ENTORNO_PRUEBAS === "1",
  };
}

/** Required for migrations and seeding scripts. */
export function loadDatabaseUrl(env: NodeJS.ProcessEnv = process.env): string {
  return z.object({ DATABASE_URL: z.string().min(1) }).parse(env).DATABASE_URL;
}
