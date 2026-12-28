import type { Readable } from "node:stream";
import { ErrorAlmacenAnexos, type RecepcionAlmacenAnexos } from "@dys/almacen-ficheros";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { type Kysely, sql, type Transaction } from "kysely";
import { z } from "zod";
import {
  claveAnexo,
  MENSAJES_ANEXOS,
  motivoNombreAnexoNoValido,
  nombreAnexoNfc,
  type RespuestaAnexos,
} from "../shared/anexos.js";
import { idExpedienteSchema } from "../shared/ficha.js";
import { esTramitador } from "../shared/perfil.js";
import type { AlmacenAnexos } from "./almacen-anexos/index.js";
import type { Database } from "./db.js";
import { errorDeConsulta } from "./expedientes.js";
import { registrarUltimoCambio } from "./ultimo-cambio.js";

/*
 * Pestaña Anexos de la ficha (EXP-115 añadir, EXP-116 abrir, EXP-117 eliminar). Calca
 * Form_FormExpedienteDocumentacion.cls, ExpedienteOperaciones.RegistrarAnexo (:1530-1570) y EliminarAnexo
 * (:2656-2693) y AbrirEnLocal (modules/FUNCIONES UTILES.bas:3068-3112):
 *  - Añadir: si ya hay fila con ese nombre (sin distinguir mayúsculas) no hace nada (:1559-1566); la web lo rechaza
 *    con un mensaje (S4). El Access inserta la fila y luego copia el fichero (:1563-1570) y la web hace lo mismo, en
 *    la transacción: inserta la fila primero (L5 de odd/tasks/anexos.md: sus únicos hacen esperar o fallar a otro front
 *    que añada el mismo nombre, así que el fichero no puede pisar el suyo), pone después el fichero en su sitio y confirma
 *    el último; si eso falla se deshace todo, y si falla la confirmación se borra el fichero. El cuerpo, en cambio, se
 *    recibe ANTES de la transacción, en un temporal oculto de la misma carpeta (por el puerto): una subida lenta no retiene
 *    una conexión ni el bloqueo de la fila. La transacción es corta (bloqueo, comprobaciones otra vez, fila y renombrado).
 *    Ninguna fila confirmada apunta a un fichero que falta (L4(4)) y nunca queda un fichero a medias. NO registra último cambio ni avisa a E2E (RegistrarAnexo no los llama; defecto anotado
 *    en docs/defectos-legacy.md); ExpedienteJsonExporter no incluye anexos, así que no cambia nada de E2E.
 *  - Abrir: cualquier perfil (la imagen de abrir no se deshabilita, Form_FormExpedienteDocumentacion.cls:197-220); sin
 *    fichero, «No es accesible…» (:3081-3084). Se entrega como adjunto: abrirlo es del navegador.
 *  - Eliminar: solo EsAdministrador (esTramitador; :100-103, «Operacion no autorizada»); borra la fila (:2675-2677), confirma y
 *    después el fichero, ignorando el fallo (:2680-2687); si no se puede borrar, queda un huérfano que se deja en el log con su
 *    clave, y registra el último cambio (:2689). Tampoco avisa a E2E.
 *  - Añadir también exige EsAdministrador (el botón es EJECUTIVO, :297-307). En «Ver como» la escritura ya la rechaza
 *    el hook de la suplantación.
 * La lista blanca de extensiones solo se aplica al añadir: un anexo heredado con otra extensión se abre y se elimina.
 */

/**
 * Cuánto se espera a que llegue algún dato de la subida: pasado, se abandona. Cuenta desde el último trozo, no desde el
 * principio: una subida grande por una línea lenta, pero continua, no se corta.
 */
const PLAZO_SIN_DATOS_MS = 60_000;
const SIN_DATOS = "La subida se ha interrumpido: no han llegado datos a tiempo.";

/** El `Content-Type` que mandó quien añade un anexo (se sustituye para que Fastify no responda su propio 415). */
const tipoRecibido = new WeakMap<FastifyRequest, string>();

class Rechazo extends Error {
  constructor(
    readonly estado: 400 | 404 | 408 | 409 | 413 | 502 | 503,
    mensaje: string,
  ) {
    super(mensaje);
  }
}

type Trx = Transaction<Database>;

const identidadDe = (request: FastifyRequest) => {
  if (!request.identidad) throw new Error("Falta la identidad: el hook de acceso debe ir antes");
  return request.identidad;
};

const idDocumentoSchema = z
  .string()
  .regex(/^\d+$/)
  .transform(Number)
  .pipe(z.number().int().max(2_147_483_647));
const parametrosSchema = z.object({ id: idExpedienteSchema });
const parametrosDocSchema = z.object({ id: idExpedienteSchema, doc: idDocumentoSchema });
const consultaAltaSchema = z.object({ nombre: z.string().max(10_000).optional() });

/** Bloquea la fila del expediente (serializa las altas y bajas de anexos del mismo expediente). */
async function bloquear(trx: Trx, id: number): Promise<void> {
  const { rows } = await sql`SELECT 1 FROM expedientes_legacy.tbexpedientes
    WHERE idexpediente = ${id} FOR NO KEY UPDATE`.execute(trx);
  if (rows.length === 0) throw new Rechazo(404, "Expediente no encontrado.");
}

/** 409 si el nombre ya está en el expediente (sin distinguir mayúsculas). */
async function comprobarNombreLibre(consulta: Kysely<Database> | Trx, id: number, nombre: string) {
  const existentes = await sql<{ nombre: string }>`SELECT nombredocumento AS nombre
    FROM expedientes_legacy.tbexpedientesanexos WHERE idexpediente = ${id}`.execute(consulta);
  const repetido = motivoNombreAnexoNoValido(
    nombre,
    existentes.rows.map((f) => f.nombre),
  );
  if (repetido !== null) throw new Rechazo(409, repetido);
}

/**
 * Las negativas que dependen de la base y se dan antes de recibir el cuerpo: sin bloqueo y sin conexión retenida. Dentro de
 * la transacción se repiten, ya con la fila bloqueada: aquí solo evitan recibir un fichero que no se va a aceptar.
 */
async function comprobarAntesDeRecibir(db: Kysely<Database>, id: number, nombre: string) {
  const existe = await sql`SELECT 1 FROM expedientes_legacy.tbexpedientes
    WHERE idexpediente = ${id}`.execute(db);
  if (existe.rows.length === 0) throw new Rechazo(404, "Expediente no encontrado.");
  await comprobarNombreLibre(db, id, nombre);
}

const dirDe = (id: number) => `ANEXOS/${String(id).padStart(5, "0")}/`;

/**
 * Las claves de un nombre guardado: primero tal cual está en la fila y, si difiere, la NFC (montajes que normalizan).
 * Dos filas pueden diferir solo en la forma Unicode (PostgreSQL las admite): la clave NFC solo vale como alternativa si
 * ninguna OTRA fila del expediente se normaliza a ella, para no servir ni borrar el fichero de otra.
 */
function clavesDe(id: number, nombre: string, otros: readonly string[]): string[] {
  const claves = [dirDe(id) + nombre];
  const nfc = nombre.normalize("NFC");
  if (nfc !== nombre && !otros.some((o) => o.normalize("NFC") === nfc))
    claves.push(dirDe(id) + nfc);
  return claves;
}

/**
 * Las claves que se pueden borrar al eliminar una fila: las suyas, salvo las que otra fila que queda tiene como suya.
 */
function clavesBorrables(id: number, nombre: string, restantes: readonly string[]): string[] {
  const ajenas = new Set(restantes.map((r) => dirDe(id) + r));
  const candidatas = [dirDe(id) + nombre, dirDe(id) + nombre.normalize("NFC")];
  return [...new Set(candidatas)].filter((c) => !ajenas.has(c));
}

/** RFC 5987: `filename*=UTF-8''…` con todo lo que no sea `attr-char` codificado. */
const codificar5987 = (nombre: string): string =>
  encodeURIComponent(nombre).replace(
    /['()*]/g,
    (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`,
  );

/** La alternativa ASCII para quien no entiende `filename*`: sin comillas, barras ni porcentajes, y `_` por cada no ASCII. */
const alternativaAscii = (nombre: string): string =>
  [...nombre].map((c) => (/^[\x20-\x7e]$/.test(c) && !'"\\%'.includes(c) ? c : "_")).join("");

export function cabeceraDescarga(nombre: string): string {
  return `attachment; filename="${alternativaAscii(nombre)}"; filename*=UTF-8''${codificar5987(nombre)}`;
}

export function registrarAnexos(
  app: FastifyInstance,
  db: Kysely<Database>,
  ahora: () => Date,
  almacenAnexos: AlmacenAnexos | undefined,
): void {
  // El cuerpo de un anexo llega como flujo: nunca se carga entero en memoria.
  app.addContentTypeParser("application/octet-stream", (_request, payload, done) => {
    done(null, payload);
  });

  const responderRechazo = (reply: FastifyReply, error: Rechazo) =>
    reply.code(error.estado).send({ error: error.message });

  app.get<{ Params: { id: string } }>("/api/expedientes/:id/anexos", async (request, reply) => {
    const params = parametrosSchema.safeParse(request.params);
    if (!params.success) return reply.code(400).send({ error: errorDeConsulta(params.error) });
    const { id } = params.data;
    const existe = await sql`SELECT 1 FROM expedientes_legacy.tbexpedientes
      WHERE idexpediente = ${id}`.execute(db);
    if (existe.rows.length === 0)
      return reply.code(404).send({ error: "Expediente no encontrado." });
    const { rows } = await sql<{ id: number; nombre: string }>`
      SELECT iddocumento AS id, coalesce(nombredocumento, '') AS nombre
      FROM expedientes_legacy.tbexpedientesanexos
      WHERE idexpediente = ${id} ORDER BY iddocumento`.execute(db);
    const respuesta: RespuestaAnexos = { almacen: almacenAnexos !== undefined, anexos: rows };
    return respuesta;
  });

  app.get<{ Params: { id: string; doc: string } }>(
    "/api/expedientes/:id/anexos/:doc",
    async (request, reply) => {
      const params = parametrosDocSchema.safeParse(request.params);
      if (!params.success) return reply.code(400).send({ error: errorDeConsulta(params.error) });
      if (!almacenAnexos) return reply.code(503).send({ error: MENSAJES_ANEXOS.sinAlmacen });
      const { id, doc } = params.data;
      const { rows } = await sql<{ nombre: string }>`
        SELECT coalesce(nombredocumento, '') AS nombre FROM expedientes_legacy.tbexpedientesanexos
        WHERE iddocumento = ${doc} AND idexpediente = ${id}`.execute(db);
      const fila = rows[0];
      if (!fila) return reply.code(404).send({ error: MENSAJES_ANEXOS.noEncontrado });
      const otros = await sql<{ nombre: string }>`SELECT coalesce(nombredocumento, '') AS nombre
        FROM expedientes_legacy.tbexpedientesanexos
        WHERE idexpediente = ${id} AND iddocumento <> ${doc}`.execute(db);
      for (const clave of clavesDe(
        id,
        fila.nombre,
        otros.rows.map((o) => o.nombre),
      )) {
        let leido: Awaited<ReturnType<typeof almacenAnexos.almacen.leer>>;
        try {
          leido = await almacenAnexos.almacen.leer(clave);
        } catch (error) {
          if (error instanceof ErrorAlmacenAnexos && error.causa === "raiz-inexistente") {
            return reply.code(503).send({ error: MENSAJES_ANEXOS.sinAlmacen });
          }
          if (error instanceof ErrorAlmacenAnexos && error.causa === "error-lectura") {
            request.log.error(
              { err: error, expediente: id, documento: doc },
              "no se pudo leer un anexo",
            );
            return reply.code(502).send({ error: MENSAJES_ANEXOS.ficheroNoAccesible });
          }
          if (error instanceof ErrorAlmacenAnexos) continue;
          throw error;
        }
        return reply
          .header("content-type", "application/octet-stream")
          .header("content-disposition", cabeceraDescarga(fila.nombre))
          .header("x-content-type-options", "nosniff")
          .header("content-length", leido.bytes)
          .send(leido.flujo);
      }
      return reply.code(404).send({ error: MENSAJES_ANEXOS.ficheroNoAccesible });
    },
  );

  app.post<{ Params: { id: string }; Querystring: { nombre?: string } }>(
    "/api/expedientes/:id/anexos",
    {
      // Fastify responde un 415 genérico a un tipo sin parser o a la falta de Content-Type: se anota el tipo recibido y
      // se deja pasar el cuerpo como flujo, para que el 415 lleve el mensaje del proyecto (más abajo).
      onRequest: async (request) => {
        tipoRecibido.set(request, request.headers["content-type"] ?? "");
        request.headers["content-type"] = "application/octet-stream";
      },
    },
    async (request, reply) => {
      if (!esTramitador(identidadDe(request).perfil)) {
        return reply.code(403).send({ error: MENSAJES_ANEXOS.soloPerfil });
      }
      const params = parametrosSchema.safeParse(request.params);
      if (!params.success) return reply.code(400).send({ error: errorDeConsulta(params.error) });
      const consulta = consultaAltaSchema.safeParse(request.query);
      if (!consulta.success)
        return reply.code(400).send({ error: errorDeConsulta(consulta.error) });
      if (!almacenAnexos) return reply.code(503).send({ error: MENSAJES_ANEXOS.sinAlmacen });
      if (!tipoRecibido.get(request)?.startsWith("application/octet-stream")) {
        return reply.code(415).send({ error: MENSAJES_ANEXOS.tipoNoAdmitido });
      }
      const { id } = params.data;
      const nombre = nombreAnexoNfc(consulta.data.nombre ?? "");
      const motivo = motivoNombreAnexoNoValido(nombre);
      if (motivo !== null) return reply.code(400).send({ error: motivo });
      const { almacen, maxBytes } = almacenAnexos;
      const declarado = Number(request.headers["content-length"] ?? 0);
      if (declarado > maxBytes) {
        return reply.code(413).send({ error: MENSAJES_ANEXOS.demasiadoGrande(maxBytes) });
      }

      const clave = claveAnexo(id, nombre);
      let recepcion: RecepcionAlmacenAnexos | undefined;
      let enSuSitio = false;
      try {
        // Las negativas de siempre (404, 409) se dan antes de recibir el cuerpo...
        await comprobarAntesDeRecibir(db, id, nombre);
        // ...y el cuerpo llega a un temporal sin conexión ni bloqueo: solo entonces se abre la transacción.
        const recibida = await almacen.recibir(clave, request.body as Readable, {
          sobrescribir: true,
          maxBytes,
          sinDatosMs: PLAZO_SIN_DATOS_MS,
        });
        recepcion = recibida;
        const idDocumento = await db.transaction().execute(async (trx) => {
          await bloquear(trx, id);
          await comprobarNombreLibre(trx, id, nombre);
          // Primero la fila: sus únicos hacen esperar o fallar (23505) a cualquier otro front que añada el mismo nombre
          // a la vez, así que el fichero que se pone después no puede pisar el de otro. `iddocumento` es una
          // identidad: se omite y lo asigna la base.
          const { rows } = await sql<{
            id: number;
          }>`INSERT INTO expedientes_legacy.tbexpedientesanexos
            (idexpediente, nombredocumento) VALUES (${id}, ${nombre}) RETURNING iddocumento AS id`.execute(
            trx,
          );
          // Con la fila ya nuestra, un fichero con esa clave que ninguna fila confirmada reclama es un huérfano
          // (p. ej. un borrado que falló): se sustituye, como CopyFile del Access. Si confirmar falla, se deshace todo.
          await recibida.confirmar();
          enSuSitio = true;
          return (rows[0] as { id: number }).id;
        });
        app.observability.audit({
          action: "anexo.add",
          outcome: "success",
          resource: { type: "anexo", id: String(idDocumento) },
          message: "Anexo added",
          details: { expediente: id, bytes: recibida.bytes },
        });
        return reply.code(201).send({ id: idDocumento, nombre });
      } catch (error) {
        await recepcion?.descartar();
        if (enSuSitio) await borrarSiHuerfano(request, id, nombre, clave, almacen);
        const rechazo = comoRechazo(error, maxBytes);
        if (rechazo) {
          if (rechazo.estado === 502)
            request.log.error({ err: error, expediente: id }, "No se pudo guardar el anexo");
          app.observability.audit({
            action: "anexo.add",
            outcome: "failure",
            resource: { type: "expediente", id: String(id) },
            message: "Anexo add rejected",
            details: { status_code: rechazo.estado },
          });
          return responderRechazo(reply, rechazo);
        }
        throw error;
      }
    },
  );

  app.delete<{ Params: { id: string; doc: string } }>(
    "/api/expedientes/:id/anexos/:doc",
    async (request, reply) => {
      if (!esTramitador(identidadDe(request).perfil)) {
        return reply.code(403).send({ error: MENSAJES_ANEXOS.noAutorizadoEliminar });
      }
      const params = parametrosDocSchema.safeParse(request.params);
      if (!params.success) return reply.code(400).send({ error: errorDeConsulta(params.error) });
      if (!almacenAnexos) return reply.code(503).send({ error: MENSAJES_ANEXOS.sinAlmacen });
      const { id, doc } = params.data;
      let nombre: string;
      let restantes: string[];
      try {
        ({ nombre, restantes } = await db.transaction().execute(async (trx) => {
          await bloquear(trx, id);
          const { rows } = await sql<{
            nombre: string;
          }>`DELETE FROM expedientes_legacy.tbexpedientesanexos
            WHERE iddocumento = ${doc} AND idexpediente = ${id}
            RETURNING coalesce(nombredocumento, '') AS nombre`.execute(trx);
          if (!rows[0]) throw new Rechazo(404, MENSAJES_ANEXOS.noEncontrado);
          const otros = await sql<{ nombre: string }>`SELECT coalesce(nombredocumento, '') AS nombre
            FROM expedientes_legacy.tbexpedientesanexos WHERE idexpediente = ${id}`.execute(trx);
          return { nombre: rows[0].nombre, restantes: otros.rows.map((o) => o.nombre) };
        }));
      } catch (error) {
        if (error instanceof Rechazo) return responderRechazo(reply, error);
        throw error;
      }

      // Tras confirmar, como el Access (:2680-2687): el fallo al borrar el fichero no deshace nada.
      for (const clave of clavesBorrables(id, nombre, restantes)) {
        try {
          await almacenAnexos.almacen.borrar(clave);
        } catch (error) {
          request.log.error(
            { err: error, event_code: "anexos.fichero_huerfano", fichero: clave, expediente: id },
            "No se pudo borrar el fichero del anexo eliminado; queda huérfano",
          );
        }
      }
      try {
        await registrarUltimoCambio(db, id, identidadDe(request), ahora(), request.log);
      } catch (error) {
        request.log.error({ err: error, expediente: id }, "No se pudo registrar el último cambio");
      }
      app.observability.audit({
        action: "anexo.delete",
        outcome: "success",
        resource: { type: "anexo", id: String(doc) },
        message: "Anexo deleted",
        details: { expediente: id },
      });
      return { id: doc, nombre };
    },
  );

  /**
   * Lo que se deshace si la confirmación falla con el fichero ya en su sitio: se borra si ninguna fila lo reclama (en SMB,
   * sin distinguir mayúsculas). Con el expediente bloqueado: otra subida del mismo nombre que esperaba ese bloqueo puede
   * haber puesto ya su fichero, y sin el bloqueo se borraría el suyo antes de que confirme su fila.
   */
  async function borrarSiHuerfano(
    request: FastifyRequest,
    id: number,
    nombre: string,
    clave: string,
    almacen: AlmacenAnexos["almacen"],
  ): Promise<void> {
    try {
      await db.transaction().execute(async (trx) => {
        // Sin comprobar que exista: si el expediente ya no está, ninguna fila reclama el fichero.
        await sql`SELECT 1 FROM expedientes_legacy.tbexpedientes
          WHERE idexpediente = ${id} FOR NO KEY UPDATE`.execute(trx);
        const { rows } = await sql`SELECT 1 FROM expedientes_legacy.tbexpedientesanexos
          WHERE idexpediente = ${id} AND lower(nombredocumento) = lower(${nombre})`.execute(trx);
        if (rows.length === 0) await almacen.borrar(clave);
      });
    } catch (error) {
      request.log.error(
        { err: error, event_code: "anexos.fichero_huerfano", fichero: clave, expediente: id },
        "No se pudo deshacer el fichero de un anexo no guardado; queda huérfano",
      );
    }
  }
}

/** El rechazo que corresponde a un error al añadir, o `null` si es inesperado. */
function comoRechazo(error: unknown, maxBytes: number): Rechazo | null {
  if (error instanceof Rechazo) return error;
  if (error instanceof ErrorAlmacenAnexos) {
    if (error.causa === "demasiado-grande") {
      return new Rechazo(413, MENSAJES_ANEXOS.demasiadoGrande(maxBytes));
    }
    if (error.causa === "sin-datos") return new Rechazo(408, SIN_DATOS);
    if (error.causa === "raiz-inexistente") return new Rechazo(503, MENSAJES_ANEXOS.sinAlmacen);
    return new Rechazo(502, MENSAJES_ANEXOS.noGuardado);
  }
  // 23505: uno de los dos únicos (idexpediente, nombredocumento) o (idexpediente, lower(nombredocumento)).
  if ((error as { code?: string } | undefined)?.code === "23505") {
    return new Rechazo(409, MENSAJES_ANEXOS.repetido);
  }
  return null;
}
