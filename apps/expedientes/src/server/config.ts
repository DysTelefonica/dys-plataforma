import { isIP } from "node:net";
import { z } from "zod";
import type { ConfigLanzadera } from "./identidad/lanzadera/index.js";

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

const textoOpcional = z
  .string()
  .optional()
  .transform((valor) => valor?.trim() || undefined);

const comoJson = (valor: string, ctx: z.RefinementCtx): unknown => {
  try {
    return JSON.parse(valor);
  } catch {
    // Sin el valor ni el error original: podrían acabar en el log.
    ctx.addIssue({ code: "custom", message: "LANZADERA_JWKS no es JSON válido" });
    return z.NEVER;
  }
};

const envObjeto = z.object({
  DATABASE_URL: z.string().min(1),
  SESSION_SECRET: z.string().min(32),
  // Sin valor se trata como producción: sin las claves de la Lanzadera no hay otra forma de entrar.
  NODE_ENV: z.string().min(1).default("production"),
  APP_COMMIT: z.string().min(1).default("dev"),
  APP_DESPLIEGUE: textoOpcional,
  TRUST_PROXY: trustProxySchema,
  PORT: z.coerce.number().int().min(1).max(65535).default(8000),
  LOG_LEVEL: logLevelSchema,
  SERVICE_NAME: z.string().min(1).default("expedientes-web"),
  SERVICE_ENV: z.string().min(1).optional(),
  E2E_CARPETA_ENTRADA: textoOpcional,
  LOG_SLOW_QUERY_MS: z.coerce.number().int().min(1).max(600_000).default(200),
  /** Almacén de los anexos del expediente: hoy solo `fs` (una carpeta del servidor, normalmente un volumen). */
  ANEXOS_ALMACEN: textoOpcional.pipe(z.enum(["fs"]).optional()),
  /** Raíz de la carpeta de anexos (en el Access, `RutaDirectorioAplicacion_PROD`); debe existir. */
  ANEXOS_FS_RAIZ: textoOpcional,
  /** Tamaño máximo de un anexo, en MB. */
  ANEXOS_MAX_MB: z.coerce.number().int().min(1).max(10_240).default(50),
  /** Claves públicas de la Lanzadera (JWKS). Con ellas se entra con su pase; sin ellas, inicio de sesión provisional (solo development y test). */
  LANZADERA_JWKS: textoOpcional.pipe(
    z
      .string()
      .transform(comoJson)
      .pipe(z.looseObject({ keys: z.array(z.looseObject({})).min(1, "sin claves") }))
      .optional(),
  ),
  /** Si se aceptan pases de una persona que ve o actúa como otra. */
  SUPLANTACION_PERMITIDA: z
    .enum(["0", "1"], { error: "debe ser 0 o 1" })
    .default("0")
    .transform((valor) => valor === "1"),
});

const envSchema = envObjeto.superRefine((env, ctx) => {
  if (!env.LANZADERA_JWKS && env.NODE_ENV !== "development" && env.NODE_ENV !== "test") {
    ctx.addIssue({
      code: "custom",
      path: ["LANZADERA_JWKS"],
      message:
        "LANZADERA_JWKS es obligatoria fuera de development y test: ahí no hay inicio de sesión propio",
    });
  }
  if (env.ANEXOS_ALMACEN === "fs" && !env.ANEXOS_FS_RAIZ) {
    ctx.addIssue({
      code: "custom",
      path: ["ANEXOS_FS_RAIZ"],
      message: "ANEXOS_ALMACEN=fs necesita ANEXOS_FS_RAIZ (la carpeta de anexos)",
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

export type ConfigAnexos = { almacen: "fs"; raiz: string; maxBytes: number };

export type Config = {
  databaseUrl: string;
  sessionSecret: string;
  commit: string;
  despliegue: string | undefined;
  port: number;
  trustProxy: boolean | number | string[];
  logLevel: "DEBUG" | "INFO" | "WARN" | "ERROR" | "FATAL";
  serviceName: string;
  serviceEnv: string;
  slowQueryThresholdMs: number;
  /** Carpeta de entrada de E2E donde se entrega el JSON al enlazar; sin ella, adaptador del MVP. */
  carpetaEntradaE2E: string | undefined;
  /** Almacén de anexos; sin `ANEXOS_ALMACEN`, la pestaña Anexos no puede guardar ni abrir. */
  anexos: ConfigAnexos | undefined;
  /** Entrada con el pase de la Lanzadera; sin ella, el inicio de sesión provisional (solo development y test). */
  lanzadera: ConfigLanzadera | undefined;
};

/** Para las órdenes de línea (migrar, sembrar) que solo necesitan la BD. */
export function loadDatabaseUrl(env: NodeJS.ProcessEnv = process.env): string {
  return envObjeto.pick({ DATABASE_URL: true }).parse(env).DATABASE_URL;
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const parsed = envSchema.parse(env);
  const serviceEnv =
    parsed.SERVICE_ENV ?? (env.NODE_ENV === "production" ? "pro" : (env.NODE_ENV ?? "dev"));
  return {
    databaseUrl: parsed.DATABASE_URL,
    sessionSecret: parsed.SESSION_SECRET,
    commit: parsed.APP_COMMIT,
    despliegue: parsed.APP_DESPLIEGUE,
    port: parsed.PORT,
    trustProxy: parsed.TRUST_PROXY,
    logLevel: parsed.LOG_LEVEL,
    serviceName: parsed.SERVICE_NAME,
    serviceEnv,
    slowQueryThresholdMs: parsed.LOG_SLOW_QUERY_MS,
    carpetaEntradaE2E: parsed.E2E_CARPETA_ENTRADA,
    // El verificador comprueba cada clave al crearse: con una no válida, la aplicación no arranca.
    lanzadera: parsed.LANZADERA_JWKS && {
      jwks: parsed.LANZADERA_JWKS as unknown as ConfigLanzadera["jwks"],
      suplantacionPermitida: parsed.SUPLANTACION_PERMITIDA,
    },
    anexos:
      parsed.ANEXOS_ALMACEN === "fs" && parsed.ANEXOS_FS_RAIZ
        ? {
            almacen: "fs",
            raiz: parsed.ANEXOS_FS_RAIZ,
            maxBytes: parsed.ANEXOS_MAX_MB * 1024 * 1024,
          }
        : undefined,
  };
}
