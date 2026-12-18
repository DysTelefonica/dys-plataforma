import { isIP } from "node:net";
import { z } from "zod";

/** Una IP o un CIDR válidos. */
function esIpOCidr(valor: string): boolean {
  const [ip, prefijo, ...resto] = valor.split("/");
  if (!ip || resto.length > 0) return false;
  const version = isIP(ip);
  if (version === 0) return false;
  if (prefijo === undefined) return true;
  return /^\d{1,3}$/.test(prefijo) && Number(prefijo) <= (version === 4 ? 32 : 128);
}

/** Sin definir: false; un número: saltos de proxy de confianza; si no, lista de IP/CIDR. */
const trustProxySchema = z
  .string()
  .optional()
  .transform((valor, ctx): boolean | number | string[] => {
    const texto = valor?.trim();
    if (!texto) return false;
    if (/^\d+$/.test(texto)) return Number(texto);
    const lista = texto.split(",").map((e) => e.trim());
    if (!lista.every(esIpOCidr)) {
      ctx.addIssue({
        code: "custom",
        message: "TRUST_PROXY: número de saltos o lista de IP/CIDR separados por comas",
      });
      return z.NEVER;
    }
    return lista;
  });

const logLevelSchema = z
  .string()
  .optional()
  .transform((value) => (value ? value.trim().toUpperCase() : "INFO"))
  .pipe(z.enum(["DEBUG", "INFO", "WARN", "ERROR", "FATAL"]));

const envSchema = z.object({
  DATABASE_URL: z.string().min(1),
  SESSION_SECRET: z.string().min(32),
  APP_COMMIT: z.string().min(1).default("dev"),
  TRUST_PROXY: trustProxySchema,
  PORT: z.coerce.number().int().min(1).max(65535).default(8000),
  LOG_LEVEL: logLevelSchema,
  SERVICE_NAME: z.string().min(1).default("expedientes-web"),
  SERVICE_ENV: z.string().min(1).optional(),
  E2E_CARPETA_ENTRADA: z
    .string()
    .optional()
    .transform((valor) => valor?.trim() || undefined),
  LOG_SLOW_QUERY_MS: z.coerce.number().int().min(1).max(600_000).default(200),
});

export type Config = {
  databaseUrl: string;
  sessionSecret: string;
  commit: string;
  port: number;
  trustProxy: boolean | number | string[];
  logLevel: "DEBUG" | "INFO" | "WARN" | "ERROR" | "FATAL";
  serviceName: string;
  serviceEnv: string;
  slowQueryThresholdMs: number;
  /** Carpeta de entrada de E2E donde se entrega el JSON al enlazar; sin ella, adaptador del MVP. */
  carpetaEntradaE2E: string | undefined;
};

/** Para las órdenes de línea (migrar, sembrar) que solo necesitan la BD. */
export function loadDatabaseUrl(env: NodeJS.ProcessEnv = process.env): string {
  return envSchema.pick({ DATABASE_URL: true }).parse(env).DATABASE_URL;
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const parsed = envSchema.parse(env);
  const serviceEnv =
    parsed.SERVICE_ENV ?? (env.NODE_ENV === "production" ? "pro" : (env.NODE_ENV ?? "dev"));
  return {
    databaseUrl: parsed.DATABASE_URL,
    sessionSecret: parsed.SESSION_SECRET,
    commit: parsed.APP_COMMIT,
    port: parsed.PORT,
    trustProxy: parsed.TRUST_PROXY,
    logLevel: parsed.LOG_LEVEL,
    serviceName: parsed.SERVICE_NAME,
    serviceEnv,
    slowQueryThresholdMs: parsed.LOG_SLOW_QUERY_MS,
    carpetaEntradaE2E: parsed.E2E_CARPETA_ENTRADA,
  };
}
