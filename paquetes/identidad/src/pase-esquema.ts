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

/**
 * Pase v1. Un claim desconocido no invalida el pase (`looseObject`); se lista aparte con
 * `nombresClaimsDesconocidos`. Un claim que restrinja derechos obliga a subir `v`.
 */
export const paseV1Schema = z.looseObject(forma).superRefine((pase, ctx) => {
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
});

export type PaseV1 = z.infer<typeof paseV1Schema>;

const CLAIMS_CONOCIDOS: ReadonlySet<string> = new Set(Object.keys(forma));

/** Nombres (nunca valores) de los claims que el esquema no conoce. */
export const nombresClaimsDesconocidos = (claims: object): string[] =>
  Object.keys(claims).filter((nombre) => !CLAIMS_CONOCIDOS.has(nombre));
