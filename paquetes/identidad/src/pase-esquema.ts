import { z } from "zod";
import { PERMISOS, permisosAplicacionSchema } from "./permisos.js";

/** Cabecera por la que la puerta de la Lanzadera entrega el pase a las aplicaciones. */
export const CABECERA_PASE = "x-lanzadera-pase";

/** `aud` de los pases para servicios-comunes: llevan `permisos_por_aplicacion` en vez de `permisos`. */
export const AUD_SERVICIOS_COMUNES = "servicios-comunes";

/** Vida máxima del pase, en segundos. */
const VIDA_MAXIMA = 60;

const ID_LANZADERA = /^[1-9][0-9]{0,9}$/;
const CLAVE_APLICACION = /^[a-z][a-z0-9-]{1,39}$/;

const sinRepetidos = (valores: readonly unknown[]) => new Set(valores).size === valores.length;

const permisosDeAplicacionSchema = z.strictObject({
  idAplicacion: z.number().int().positive(),
  clave: z.string().regex(CLAVE_APLICACION),
  permisos: z.array(z.enum(PERMISOS)).refine(sinRepetidos, "Permisos repetidos."),
});

const suplantacionSchema = z.strictObject({
  actor_id_lanzadera: z.string().regex(ID_LANZADERA),
  actor_nombre: z.string().min(1).max(200),
  modo: z.enum(["ver", "actuar"]),
});

const forma = {
  v: z.literal(1),
  iss: z.literal("lanzadera"),
  aud: z.string(),
  iat: z.number(),
  exp: z.number(),
  jti: z.string().min(1).max(128),
  sub: z.string().regex(ID_LANZADERA),
  correo: z.string().min(1).max(254),
  usuario_red: z.string().nullable(),
  nombre: z.string().min(1).max(200),
  admin_general: z.boolean(),
  permisos: permisosAplicacionSchema.optional(),
  permisos_por_aplicacion: z.array(permisosDeAplicacionSchema).optional(),
  suplantacion: suplantacionSchema.optional(),
};

/** Un ámbito de los tokens, escrito `aplicacion.parte:nivel`, con `leer` o `cambiar`. */
const AMBITO = /^[a-z][a-z0-9-]*\.[a-z][a-z0-9-]*:(?:leer|cambiar)$/;

/**
 * La marca de un pase de token: cuál es (para el historial), cómo se llama y los ámbitos que valen para ESTA aplicación
 * en ese momento. Nunca vacía: sin ámbitos en la aplicación, la Lanzadera no emite pase.
 */
const tokenSchema = z.strictObject({
  id: z.number().int().positive(),
  nombre: z.string().min(1).max(60),
  ambitos: z
    .array(z.string().regex(AMBITO))
    .min(1)
    .max(100)
    .refine(sinRepetidos, "Ámbitos repetidos."),
});

const paseBaseSchema = z.looseObject(forma);

type ParaComprobar = Pick<
  z.infer<typeof paseBaseSchema>,
  "aud" | "iat" | "exp" | "permisos" | "permisos_por_aplicacion"
>;

/** Lo que comparten las dos versiones: la vida del pase y la forma de permisos que lleva cada aud. */
function comprobarPase(pase: ParaComprobar, ctx: z.RefinementCtx): void {
  if (pase.exp <= pase.iat || pase.exp - pase.iat > VIDA_MAXIMA) {
    ctx.addIssue({ code: "custom", path: ["exp"], message: "El pase dura 0 s o más de 60 s." });
  }
  // Cada aud lleva exactamente su forma de permisos.
  const comunes = pase.aud === AUD_SERVICIOS_COMUNES;
  const [necesario, sobrante] = comunes
    ? (["permisos_por_aplicacion", "permisos"] as const)
    : (["permisos", "permisos_por_aplicacion"] as const);
  if (pase[necesario] === undefined) {
    ctx.addIssue({ code: "custom", path: [necesario], message: "Falta el claim." });
  }
  if (pase[sobrante] !== undefined) {
    ctx.addIssue({ code: "custom", path: [sobrante], message: "Claim no válido para esta aud." });
  }
  const entradas = pase.permisos_por_aplicacion ?? [];
  if (!sinRepetidos(entradas.map((e) => e.idAplicacion))) {
    ctx.addIssue({
      code: "custom",
      path: ["permisos_por_aplicacion"],
      message: "idAplicacion repetido.",
    });
  }
  if (!sinRepetidos(entradas.map((e) => e.clave))) {
    ctx.addIssue({ code: "custom", path: ["permisos_por_aplicacion"], message: "clave repetida." });
  }
}

/**
 * Pase v1. Un claim desconocido no invalida el pase (`looseObject`); se lista aparte con
 * `nombresClaimsDesconocidos`. Un claim que restrinja derechos obliga a subir `v`.
 */
export const paseV1Schema = paseBaseSchema.superRefine(comprobarPase);

/**
 * Pase v2: el de un token personal. Lo mismo que el v1 más la marca `token`, y sin suplantación: un token nunca
 * actúa como otra persona. Lo verifica solo quien lo pide (`admiteTokens`); para el resto es una versión desconocida.
 */
export const paseV2Schema = z
  .looseObject({
    ...forma,
    v: z.literal(2),
    token: tokenSchema,
    suplantacion: z.never().optional(),
  })
  .superRefine(comprobarPase);

export type PaseV1 = z.infer<typeof paseV1Schema>;
export type PaseV2 = z.infer<typeof paseV2Schema>;

const CLAIMS_V1: ReadonlySet<string> = new Set(Object.keys(forma));
const CLAIMS_V2: ReadonlySet<string> = new Set([...CLAIMS_V1, "token"]);

/** Nombres (nunca valores) de los claims que el esquema de esa versión no conoce. */
export const nombresClaimsDesconocidos = (claims: object, version: 1 | 2 = 1): string[] =>
  Object.keys(claims).filter((nombre) => !(version === 1 ? CLAIMS_V1 : CLAIMS_V2).has(nombre));
