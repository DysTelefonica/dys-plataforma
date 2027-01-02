import { randomUUID } from "node:crypto";
import {
  AUD_SERVICIOS_COMUNES,
  CABECERA_PASE,
  type PaseV1,
  type PaseV2,
  paseV1Schema,
  paseV2Schema,
} from "@dys/identidad/pase-esquema";
import { NINGUN_PERMISO, PERMISOS, tieneAcceso } from "@dys/identidad/permisos";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { SignJWT } from "jose";
import type { Kysely } from "kysely";
import { aplicacionesSinFila } from "./aplicaciones-admin.js";
import { APLICACIONES_LEGACY, clavesQueAbren } from "./aplicaciones-legacy.js";
import { anotarEntrada } from "./auditoria-entrada.js";
import type { AuthDeps } from "./auth.js";
import type { Database, EntradasAplicacionTable } from "./db.js";
import type { ClavesPase } from "./pase-claves.js";
import { fichaLegacyDe, nombreDe, permisosLegacyDe } from "./permisos-legacy.js";
import {
  type Identidad,
  MARCA_SIN_ANOTAR,
  RUTA_PASE,
  SOLO_LECTURA_DE_RESUMEN,
} from "./suplantacion.js";
import { CABECERA_ATENDIDO, responderError, type UsoTokens } from "./uso-tokens.js";

const VIDA_S = 60;

/** Lo único que se puede hacer viendo como otra persona. */
const LECTURAS = new Set(["GET", "HEAD"]);

/** Lo que lleva el pase de un token: cuál es, cómo se llama y los ámbitos que valen para esa aplicación. */
type MarcaDeToken = PaseV2["token"];

/**
 * Datos del pase de una persona para una aplicación, leídos en este momento, o `null` si no puede entrar.
 * Entra la administradora general y quien cumple `tieneAcceso`; en servicios comunes, en alguna aplicación.
 * En una aplicación sin fila en `tbaplicaciones` no entra nadie, tampoco la administradora general: como en el menú.
 * Durante una suplantación todo es de la persona vista; quien suplanta solo consta en `suplantacion`.
 * Con `token` es el pase de un token (`v: 2`); sin él, el de la web (`v: 1`), que no cambia.
 */
async function datosDelPase(
  db: Kysely<Database>,
  {
    efectivoCorreo: correo,
    actorCorreo,
    suplantacion,
  }: Pick<Identidad, "efectivoCorreo" | "actorCorreo" | "suplantacion">,
  aud: string,
  ahora: Date,
  token?: MarcaDeToken,
): Promise<PaseV1 | PaseV2 | null> {
  const [ficha, filas, actor, sinFila] = await Promise.all([
    fichaLegacyDe(db, correo),
    permisosLegacyDe(db, correo),
    suplantacion ? fichaLegacyDe(db, actorCorreo) : null,
    // Con token ya se ha mirado: `catalogoDe` no deja ámbitos de una aplicación sin fila. Así es una consulta por pase.
    token || aud === AUD_SERVICIOS_COMUNES ? [] : aplicacionesSinFila(db),
  ]);
  if (!ficha || sinFila.some((a) => a.clave === aud)) return null;
  // Nunca se suplanta a otra persona administradora general, aunque haya empezado a serlo ahora mismo.
  if (suplantacion && (!actor?.esAdministrador || ficha.esAdministrador)) return null;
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
  const esquema = token ? paseV2Schema : paseV1Schema;
  return esquema.parse({
    v: token ? 2 : 1,
    iss: "lanzadera",
    aud,
    iat,
    exp: iat + VIDA_S,
    jti: randomUUID(),
    sub: String(ficha.id),
    correo: ficha.correo,
    usuario_red: ficha.usuarioRed?.trim() || null,
    nombre: nombreDe(ficha),
    admin_general: ficha.esAdministrador,
    ...permisos,
    ...(suplantacion && actor
      ? {
          suplantacion: {
            actor_id_lanzadera: String(actor.id),
            actor_nombre: nombreDe(actor),
            modo: suplantacion.modo,
          },
        }
      : {}),
    ...(token ? { token } : {}),
  });
}

/**
 * Ruta interna por la que la puerta pregunta, en cada petición a una aplicación, si la persona puede entrar.
 * 204 con el pase, 401 sin sesión o 403 sin permiso. La puerta no deja llegar aquí a nadie más. Sin claves no se
 * registra: la Lanzadera funciona igual y no da pases. La primera entrada y los rechazos quedan en la auditoría; si no
 * se pueden anotar, no hay pase. Si la puerta dice con `X-Puerta-Sin-Anotar: 1` que es la pregunta del menú, ni la
 * entrada ni el «sin acceso» se anotan: nadie ha entrado. Con `entrada`, que es la lectura de los totales de una
 * aplicación para la portada, no se anota la entrada ni se alarga la sesión, pero los rechazos sí se anotan.
 * Cualquier otro valor se ignora.
 *
 * Con un token personal en `Authorization` (la puerta se lo pasa tal cual, y a ninguna aplicación), el pase es el de
 * la persona del token, con su marca y los ámbitos que valen en esa aplicación (`v: 2`), y solo para las que han
 * declarado que lo admiten. Se comprueba en cada petición. Un rechazo es siempre 401, con el código del error en
 * `x-puerta-token-codigo` (y la espera, si es un 429): la puerta compone la respuesta con él. No deja fila de entrada:
 * un token no tiene sesión, y de cada petición solo consta el último uso.
 */
export function registrarPase(
  app: FastifyInstance,
  { db, ahora }: AuthDeps,
  claves: ClavesPase,
  uso: UsoTokens,
): void {
  const conocidas = new Set([AUD_SERVICIOS_COMUNES, ...APLICACIONES_LEGACY.map((a) => a.clave)]);

  async function pasePorToken(
    request: FastifyRequest,
    reply: FastifyReply,
    aud: string,
    valor: string,
  ) {
    const token = await uso.comprobar(valor, request.ip);
    if (!token.ok) return responderError(request, reply, token);
    const rechazo = (codigo: "token_no_admitido" | "token_sin_ambito") =>
      responderError(request, reply, { codigo, id: token.id });
    const aplicacion = uso.aplicaciones.find((a) => a.aud !== null && a.aud === aud);
    if (!aplicacion) return rechazo("token_no_admitido");
    const ambitos = token.ambitos.filter((a) => a.startsWith(`${aplicacion.clave}.`));
    if (ambitos.length === 0) return rechazo("token_sin_ambito");
    const momento = ahora();
    // Un token nunca suplanta: la persona es siempre la suya, sin suplantación.
    const datos = await datosDelPase(
      db,
      { efectivoCorreo: token.correo, actorCorreo: token.correo, suplantacion: null },
      aud,
      momento,
      { id: token.id, nombre: token.nombre, ambitos },
    );
    if (!datos) return rechazo("token_sin_ambito");
    await uso.anotarUso(request, token);
    const pase = await new SignJWT(datos)
      .setProtectedHeader({ alg: "ES256", typ: "JWT", kid: claves.kid })
      .sign(claves.privada);
    return reply.code(204).header(CABECERA_PASE, pase).header(CABECERA_ATENDIDO, "1").send();
  }

  app.get(RUTA_PASE, async (request, reply) => {
    reply.header("Cache-Control", "no-store");
    const aud = request.headers["x-puerta-aplicacion"];
    if (typeof aud !== "string" || !conocidas.has(aud)) return reply.code(400).send();
    if (request.tokenValor !== null) return pasePorToken(request, reply, aud, request.tokenValor);
    const { identidad } = request;
    if (!identidad) return reply.code(401).send();
    const momento = ahora();
    const anotar = (resultado: EntradasAplicacionTable["resultado"]) =>
      anotarEntrada(db, identidad, aud, resultado, momento);
    const { suplantacion } = identidad;
    // Solo la puerta lo pone, siempre, y solo `1` y `entrada` valen: lo que mande el navegador no llega hasta aquí.
    const marca = request.headers[MARCA_SIN_ANOTAR];
    const sinAnotar = marca === "1";
    // La lectura de un resumen no es entrar: la entrada no consta, pero los rechazos sí.
    const sinAnotarEntrada = sinAnotar || marca === SOLO_LECTURA_DE_RESUMEN;
    if (suplantacion?.modo === "ver" && !LECTURAS.has(String(request.headers["x-puerta-metodo"]))) {
      await anotar("solo_lectura");
      return reply.code(403).send();
    }
    // La página cree que sigue actuando como otra persona, pero la suplantación ha terminado: sin esto, la escritura
    // se haría en nombre de quien suplantaba.
    if (!suplantacion && request.headers["x-confirmar-actuar"] !== undefined) {
      await anotar("suplantacion_terminada");
      return reply.code(403).send();
    }

    let datos: Awaited<ReturnType<typeof datosDelPase>> = null;
    for (const clave of clavesQueAbren(aud)) {
      datos ??= await datosDelPase(db, identidad, clave, momento);
    }
    if (!datos) {
      if (!sinAnotar) await anotar("sin_acceso");
      return reply.code(403).send();
    }
    if (!sinAnotarEntrada) await anotar("entrada");
    const pase = await new SignJWT(datos)
      .setProtectedHeader({ alg: "ES256", typ: "JWT", kid: claves.kid })
      .sign(claves.privada);
    return reply.code(204).header(CABECERA_PASE, pase).send();
  });
}
