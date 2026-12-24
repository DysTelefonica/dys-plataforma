import { PERMISOS } from "@dys/identidad";
import { z } from "zod";

/** Mismo formato que la clave de aplicación del pase. */
const CLAVE_APLICACION = /^[a-z][a-z0-9-]{1,39}$/;

/**
 * Error de configuración. El mensaje nombra cada variable y lo que le pasa, nunca su valor:
 * puede llevar claves de conexión o material de claves.
 */
export class ErrorConfiguracion extends Error {}

/** Convierte un campo JSON en su valor; el error de `JSON.parse` cita el texto, así que no se usa. */
const comoJson = (nombre: string) => (texto: string, ctx: z.RefinementCtx) => {
  try {
    return JSON.parse(texto) as unknown;
  } catch {
    ctx.addIssue({ code: "custom", message: `${nombre} no es JSON válido` });
    return z.NEVER;
  }
};

const textoOpcional = z
  .string()
  .optional()
  .transform((valor) => valor?.trim() || undefined);

const jwksSchema = textoOpcional.pipe(
  z
    .string()
    .transform(comoJson("LANZADERA_JWKS"))
    .pipe(z.looseObject({ keys: z.array(z.looseObject({})).min(1, "sin claves") }))
    .optional(),
);

const aplicacionSchema = z.strictObject({
  clave: z
    .string()
    .regex(
      CLAVE_APLICACION,
      "clave no válida: minúscula inicial, después minúsculas, cifras o guiones, de 2 a 40 caracteres",
    ),
  nombre: z.string().trim().min(1, "nombre vacío").max(100, "nombre de más de 100 caracteres"),
  // Obligatorio y sin valor por defecto: quién tramita en cada aplicación lo decide su entrada.
  permisoTramitador: z.enum(PERMISOS, { error: "permisoTramitador obligatorio y uno de PERMISOS" }),
  healthz: z
    .url({ protocol: /^https?$/, error: "healthz debe ser una URL http o https" })
    .optional(),
});

export type Aplicacion = z.infer<typeof aplicacionSchema>;

const aplicacionesSchema = z
  .string({ error: "obligatoria" })
  .transform(comoJson("APLICACIONES"))
  .pipe(
    z
      .array(aplicacionSchema, { error: "debe ser una lista de aplicaciones" })
      .min(1, "no puede estar vacía")
      .superRefine((lista, ctx) => {
        const vistas = new Set<string>();
        lista.forEach((aplicacion, i) => {
          if (vistas.has(aplicacion.clave)) {
            ctx.addIssue({ code: "custom", path: [i, "clave"], message: "clave repetida" });
          }
          vistas.add(aplicacion.clave);
        });
      }),
  );

const baseDatosSchema = z.string({ error: "obligatoria" }).min(1, "obligatoria");

const envSchema = z
  .object({
    DATABASE_URL: baseDatosSchema,
    PORT: z.coerce.number().int().min(1).max(65535).default(8000),
    // Sin valor se trata como producción: sin pase configurado no hay identidad simulada.
    NODE_ENV: z.string().min(1).default("production"),
    APP_COMMIT: z.string().min(1).default("dev"),
    LANZADERA_JWKS: jwksSchema,
    SUPLANTACION_PERMITIDA: z
      .enum(["0", "1"], { error: "debe ser 0 o 1" })
      .default("0")
      .transform((valor) => valor === "1"),
    ALMACEN_DIR: textoOpcional,
    APLICACIONES: aplicacionesSchema,
  })
  .superRefine((env, ctx) => {
    if (!env.LANZADERA_JWKS && env.NODE_ENV !== "development" && env.NODE_ENV !== "test") {
      ctx.addIssue({
        code: "custom",
        path: ["LANZADERA_JWKS"],
        message: "obligatoria fuera de development y test (no hay identidad simulada)",
      });
    }
  });

export type Config = {
  databaseUrl: string;
  port: number;
  nodeEnv: string;
  commit: string;
  /** Claves públicas con las que la Lanzadera firma el pase; sin ellas, identidad simulada. */
  jwks: { keys: Record<string, unknown>[] } | undefined;
  suplantacionPermitida: boolean;
  almacenDir: string | undefined;
  aplicaciones: Aplicacion[];
};

function formatear(error: z.ZodError): ErrorConfiguracion {
  const lineas = error.issues.map((issue) => {
    const ruta = issue.path.join(".") || "(configuración)";
    // «Unrecognized key» cita el nombre de la clave sobrante: se dice sin citarla.
    const texto = issue.code === "unrecognized_keys" ? "campo no reconocido" : issue.message;
    return `- ${ruta}: ${texto}`;
  });
  return new ErrorConfiguracion(`Configuración no válida:\n${lineas.join("\n")}`);
}

/** Para las órdenes de línea (migrar) que solo necesitan la BD. */
export function loadDatabaseUrl(env: NodeJS.ProcessEnv = process.env): string {
  const resultado = z.object({ DATABASE_URL: baseDatosSchema }).safeParse(env);
  if (!resultado.success) throw formatear(resultado.error);
  return resultado.data.DATABASE_URL;
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const resultado = envSchema.safeParse(env);
  if (!resultado.success) throw formatear(resultado.error);
  const e = resultado.data;
  return {
    databaseUrl: e.DATABASE_URL,
    port: e.PORT,
    nodeEnv: e.NODE_ENV,
    commit: e.APP_COMMIT,
    jwks: e.LANZADERA_JWKS,
    suplantacionPermitida: e.SUPLANTACION_PERMITIDA,
    almacenDir: e.ALMACEN_DIR,
    aplicaciones: e.APLICACIONES,
  };
}
