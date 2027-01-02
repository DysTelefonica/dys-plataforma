import { join } from "node:path";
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
    ANEXOS_ALMACEN: z
      .string()
      .optional()
      .transform((value) => value?.trim() || undefined)
      .pipe(z.enum(["fs"]).optional()),
    /** Folder of the application, as in Expedientes: the documents are in its `ANEXOS`, without subfolders. */
    ANEXOS_FS_RAIZ: z
      .string()
      .optional()
      .transform((value) => value?.trim() || undefined),
    DIRECCION_UTE: z
      .string()
      .optional()
      .transform((value) => value?.trim() || undefined),
    /** `1` where the data is not real: every page says so. */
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
    if (env.ANEXOS_ALMACEN && !env.ANEXOS_FS_RAIZ) {
      ctx.addIssue({
        code: "custom",
        path: ["ANEXOS_FS_RAIZ"],
        message: "ANEXOS_ALMACEN=fs necesita ANEXOS_FS_RAIZ (la carpeta que contiene ANEXOS)",
      });
    }
    if (env.ANEXOS_FS_RAIZ && !env.ANEXOS_ALMACEN) {
      ctx.addIssue({
        code: "custom",
        path: ["ANEXOS_ALMACEN"],
        message: "ANEXOS_FS_RAIZ sin ANEXOS_ALMACEN=fs: defina el almacén o quite la raíz",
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
  /** Folder of the documents. Optional: without it, they cannot be downloaded. */
  anexosCarpeta: string | undefined;
  /** Address that follows the calculated company names. Optional: without it, they have none. Never logged. */
  direccionUte: string | undefined;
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
    anexosCarpeta: e.ANEXOS_FS_RAIZ && join(e.ANEXOS_FS_RAIZ, "ANEXOS"),
    direccionUte: e.DIRECCION_UTE,
    entornoPruebas: e.ENTORNO_PRUEBAS === "1",
  };
}

/** Required for the migration script. */
export function loadDatabaseUrl(env: NodeJS.ProcessEnv = process.env): string {
  return z.object({ DATABASE_URL: z.string().trim().min(1) }).parse(env).DATABASE_URL;
}
