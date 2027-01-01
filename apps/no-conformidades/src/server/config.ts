import { type AjustesCorreo, leerAjustesCorreo } from "@dys/correos";
import { z } from "zod";

const comoJson = (valor: string, ctx: z.RefinementCtx): unknown => {
  try {
    return JSON.parse(valor);
  } catch {
    // Sin el valor ni el error original: podrían acabar en el log.
    ctx.addIssue({ code: "custom", message: "no es JSON válido" });
    return z.NEVER;
  }
};

const envSchema = z
  .object({
    // Sin valor se trata como producción: sin las claves de la Lanzadera no hay otra forma de entrar.
    NODE_ENV: z.string().min(1).default("production"),
    PORT: z.coerce.number().int().min(1).max(65535).default(8000),
    APP_COMMIT: z.string().min(1).default("dev"),
    APP_DESPLIEGUE: z
      .string()
      .optional()
      .transform((valor) => valor?.trim() || undefined),
    /** Claves públicas de la Lanzadera (JWKS). El verificador del pase comprueba cada una al arrancar. */
    LANZADERA_JWKS: z
      .string()
      .optional()
      .transform((valor) => valor?.trim() || undefined)
      .pipe(
        z
          .string()
          .transform(comoJson)
          .pipe(z.looseObject({ keys: z.array(z.looseObject({})).min(1, "sin claves") }))
          .optional(),
      ),
    DATABASE_URL: z
      .string()
      .optional()
      .transform((valor) => valor?.trim() || undefined),
    /** La carpeta de los documentos: la «Anexos» del Access. Hay que poder escribir y borrar en ella. */
    ANEXOS_FS_RAIZ: z
      .string()
      .optional()
      .transform((valor) => valor?.trim() || undefined),
    /** Lo que puede ocupar un fichero, como en Expedientes. El tope, porque se lee entero en memoria. */
    ANEXOS_MAX_MB: z.coerce.number().int().min(1).max(50).default(50),
    /** La de los documentos de auditoría: la «Anexos Auditorias» del Access. También se escribe y se borra en ella. */
    ANEXOS_AUDITORIAS_FS_RAIZ: z
      .string()
      .optional()
      .transform((valor) => valor?.trim() || undefined),
    /** La de las plantillas de los informes Word: la «recursos\Plantillas» del Access. Solo se lee. */
    PLANTILLAS_FS_RAIZ: z
      .string()
      .optional()
      .transform((valor) => valor?.trim() || undefined),
    /** `1` donde los datos no son reales: todas las páginas lo dicen. */
    ENTORNO_PRUEBAS: z
      .string()
      .default("")
      .transform((valor) => valor.trim() || "0")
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
  /** Sin ellas, identidad simulada (solo development y test). */
  jwks: { keys: Record<string, unknown>[] } | undefined;
  /** Sin ella el servidor arranca igual, pero no hay búsqueda ni entra nadie viendo como otra persona. */
  databaseUrl: string | undefined;
  /** Sin ella la ficha enseña los documentos, pero no se descargan ni se cambian. */
  raizAnexos: string | undefined;
  maxBytesAnexos: number;
  raizAnexosAuditorias: string | undefined;
  /** Sin ella no hay informes Word. */
  raizPlantillas: string | undefined;
  /** Los datos no son reales, y todas las páginas lo dicen. No cambia a quién van los correos. */
  entornoPruebas: boolean;
  correo: AjustesCorreo;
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
    maxBytesAnexos: e.ANEXOS_MAX_MB * 1024 * 1024,
    raizAnexosAuditorias: e.ANEXOS_AUDITORIAS_FS_RAIZ,
    raizPlantillas: e.PLANTILLAS_FS_RAIZ,
    entornoPruebas: e.ENTORNO_PRUEBAS === "1",
    correo: leerAjustesCorreo(env),
  };
}

/** Para las migraciones, que no pueden correr sin ella. */
export function loadDatabaseUrl(env: NodeJS.ProcessEnv = process.env): string {
  return z.object({ DATABASE_URL: z.string().min(1) }).parse(env).DATABASE_URL;
}
