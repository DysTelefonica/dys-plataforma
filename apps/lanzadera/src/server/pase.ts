import { randomUUID } from "node:crypto";
import { NINGUN_PERMISO, PERMISOS } from "@dys/identidad";
import {
  AUD_SERVICIOS_COMUNES,
  CABECERA_PASE,
  type PaseV1,
  paseV1Schema,
} from "@dys/identidad/pase-esquema";
import type { FastifyInstance } from "fastify";
import { SignJWT } from "jose";
import type { Kysely } from "kysely";
import { APLICACIONES_LEGACY } from "./aplicaciones-legacy.js";
import type { AuthDeps } from "./auth.js";
import type { Database } from "./db.js";
import type { ClavesPase } from "./pase-claves.js";
import { fichaLegacyDe, permisosLegacyDe, tieneAcceso } from "./permisos-legacy.js";

const VIDA_S = 60;
const NOMBRE_MAX = 200;

/** Recorta sin dejar medio carácter al final. */
const recortar = (texto: string) => texto.slice(0, NOMBRE_MAX).replace(/[\uD800-\uDBFF]$/, "");

/**
 * Datos del pase de una persona para una aplicación, leídos en este momento, o `null` si no puede entrar.
 * Entra la administradora general y quien cumple `tieneAcceso`; en servicios comunes, en alguna aplicación.
 */
async function datosDelPase(
  db: Kysely<Database>,
  correo: string,
  aud: string,
  ahora: Date,
): Promise<PaseV1 | null> {
  const [ficha, filas] = await Promise.all([
    fichaLegacyDe(db, correo),
    permisosLegacyDe(db, correo),
  ]);
  if (!ficha) return null;
  const permisosDe = new Map(filas.map((f) => [f.idAplicacion, f.permisos]));

  let permisos: Pick<PaseV1, "permisos" | "permisos_por_aplicacion">;
  let entra: boolean;
  if (aud === AUD_SERVICIOS_COMUNES) {
    const suyas = APLICACIONES_LEGACY.flatMap(({ clave, idaplicacion }) => {
      const p = permisosDe.get(idaplicacion);
      return p ? [{ clave, idAplicacion: idaplicacion, p }] : [];
    });
    entra = suyas.some(({ p }) => tieneAcceso(p));
    permisos = {
      permisos_por_aplicacion: suyas.map(({ p, ...a }) => ({
        ...a,
        permisos: PERMISOS.filter((nombre) => p[nombre]),
      })),
    };
  } else {
    const id = APLICACIONES_LEGACY.find((a) => a.clave === aud)?.idaplicacion;
    const p = (id !== undefined && permisosDe.get(id)) || { ...NINGUN_PERMISO };
    entra = tieneAcceso(p);
    permisos = { permisos: p };
  }
  if (!entra && !ficha.esAdministrador) return null;

  const iat = Math.floor(ahora.getTime() / 1000);
  // Se valida con el esquema común antes de firmar: nunca sale un pase que las aplicaciones vayan a rechazar.
  return paseV1Schema.parse({
    v: 1,
    iss: "lanzadera",
    aud,
    iat,
    exp: iat + VIDA_S,
    jti: randomUUID(),
    sub: String(ficha.id),
    correo: ficha.correo,
    usuario_red: ficha.usuarioRed?.trim() || null,
    nombre: recortar(ficha.nombre?.trim() || ficha.correo),
    admin_general: ficha.esAdministrador,
    ...permisos,
  });
}

/**
 * Ruta interna por la que la puerta pregunta, en cada petición a una aplicación, si la persona puede entrar.
 * 204 con el pase, 401 sin sesión o 403 sin permiso. La puerta no deja llegar aquí a nadie más. Sin claves no se
 * registra: la Lanzadera funciona igual y no da pases.
 */
export function registrarPase(
  app: FastifyInstance,
  { db, ahora }: AuthDeps,
  claves: ClavesPase,
): void {
  const conocidas = new Set([AUD_SERVICIOS_COMUNES, ...APLICACIONES_LEGACY.map((a) => a.clave)]);

  app.get("/api/interno/pase", async (request, reply) => {
    reply.header("Cache-Control", "no-store");
    const aud = request.headers["x-puerta-aplicacion"];
    if (typeof aud !== "string" || !conocidas.has(aud)) return reply.code(400).send();
    const { identidad } = request;
    if (!identidad) return reply.code(401).send();
    // Un pase con la identidad de quien suplanta le daría sus derechos mientras cree ver los de otra persona.
    if (identidad.suplantacion) return reply.code(403).send();

    const datos = await datosDelPase(db, identidad.efectivoCorreo, aud, ahora());
    if (!datos) return reply.code(403).send();
    const pase = await new SignJWT(datos)
      .setProtectedHeader({ alg: "ES256", typ: "JWT", kid: claves.kid })
      .sign(claves.privada);
    return reply.code(204).header(CABECERA_PASE, pase).send();
  });
}
