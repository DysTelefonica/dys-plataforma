import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { type Kysely, sql, type Transaction } from "kysely";
import { z } from "zod";
import { idExpedienteSchema } from "../shared/ficha.js";
import { esDiaDeHito as esDia } from "../shared/hitos.js";
import {
  type CuerpoModificado,
  esNumeroDeModificado,
  igualEnVba,
  MAX_NUMERO_MODIFICADO,
  MENSAJES_MODIFICADOS,
  modificadoSchema,
} from "../shared/modificados.js";
import { esTramitador } from "../shared/perfil.js";
import type { Database } from "./db.js";
import { errorDeConsulta } from "./expedientes.js";
import { type PuertoAvisoCambioE2E, usuarioDeAviso } from "./notificar-e2e.js";
import { textoRecortado } from "./texto.js";
import { registrarUltimoCambio } from "./ultimo-cambio.js";

/*
 * Alta, edición y baja de los modificados de un expediente guardado (pestaña Modificados). Las altas y
 * bajas de hijos de un expediente guardado escriben en el acto (Form_FormExpediente.cls;
 * Form_FormExpedienteModificados.cls:59-120 y :126-186). Calca
 *  - RegistrarModificado (ExpedienteOperaciones.cls:1877-1960), que usa el botón «Registrar» de la lista:
 *    «La Descripción es obligatoria» y «El número de modificado es obligatorio» (`IsNumeric`, :1895-1896);
 *    el formulario no pasa id, así que busca por IDExpediente y NModificado (:1902) y, si lo hay, edita
 *    esa fila con NModificado, las fechas (Null si no son fecha, :1928-1940) y la descripción; si no, la
 *    inserta con IdExpediente, NModificado, las fechas y DESCRIPCION (:1908-1924). Después, el último
 *    cambio (:1951) y el aviso a E2E (:1953); no recalcula la caché de entidades;
 *  - ExpedienteModificadoOperaciones.Registrar (classes/ExpedienteModificadoOperaciones.cls:16-98), que
 *    usa el formulario de edición: «No hay cambios que guardar» (Form_FormModificado.cls:55-60), las dos
 *    obligatorias (:27 y :31), la descripción repetida en el expediente si cambia (:34-42) y la firma
 *    repetida (:48-58, con su condición literal: hay fecha de fin y el modificado ya tenía firma);
 *    después actualiza la fila por id (:61-84) y registra el último cambio (:87);
 *  - EliminarModificado (ExpedienteOperaciones.cls:1962-1990): `DELETE … WHERE IDExpedienteModificado`
 *    (:1977), aunque no haya borrado nada, el último cambio (:1980) y el aviso (:1981).
 *  - Permiso: solo EsAdministrador (Form_FormExpedienteModificados.cls:22-25, :138-141 y Form_FormModificado
 *    .cls Form_Open), es decir, esTramitador; en «Ver como» la escritura ya la rechaza el hook de la
 *    suplantación.
 *
 * Todas las comparaciones de texto del legacy se hacen con `Option Compare Database` y Jet: no distinguen
 * mayúsculas (`igualEnVba`, `lower()`).
 *
 * Defectos del legacy corregidos (docs/defectos-legacy.md):
 *  - El alta con la descripción o el número vacíos no avisa: `Err.Raise 1000, , "texto"` no copia el texto
 *    a `p_Error` (el manejador solo lo hace si el número ≠ 1000) y el formulario se vacía como si hubiera
 *    guardado. La web responde 409 con el mensaje del legacy.
 *  - La edición no avisa a E2E (`ExpedienteModificadoOperaciones.Registrar` no llama a
 *    `NotificarE2ESiAutonomo`, que sí llaman el alta y la baja): el lote nocturno no vería el cambio.
 *  - La edición compone el SQL con la descripción entre comillas simples: una descripción con `'` falla.
 *
 * Cada escritura lleva el expediente y el modificado: un id de otro expediente no se edita ni se borra
 * desde este (el formulario del legacy solo ofrece los de su lista).
 *
 * El aviso a E2E (puerto) y el último cambio van tras confirmar y no son fatales, como en `hitos.ts`.
 * Se conserva el orden del legacy: primero el último cambio y luego el aviso.
 */

/** Una escritura rechazada: deshace la transacción y responde con este estado. */
class Rechazo extends Error {
  constructor(
    readonly estado: 404 | 409,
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

const parametrosSchema = z.object({ id: idExpedienteSchema });
const parametrosFilaSchema = z.object({ id: idExpedienteSchema, idm: idExpedienteSchema });

/** Bloquea la fila del expediente durante la transacción (serializa las escrituras del mismo expediente). */
async function bloquear(trx: Trx, id: number): Promise<void> {
  const { rows } = await sql`SELECT 1 FROM expedientes_legacy.tbexpedientes
    WHERE idexpediente = ${id} FOR UPDATE`.execute(trx);
  if (rows.length === 0) throw new Rechazo(404, "Expediente no encontrado.");
}

/** Una fecha que no llega es NULL (`IsDate` falso en el legacy). */
const dia = (fecha: string | null | undefined) => (fecha ? sql`${fecha}::timestamp` : sql`NULL`);

/**
 * El texto de un campo que puede faltar, como lo lee el legacy de un cuadro de texto de Access:
 * Access recorta los espacios (solo U+0020) al principio y al final de lo que se escribe (solo
 * espacios queda Null), y luego `Nz(x, "")`.
 */
const texto = textoRecortado;

/** Fila guardada, con las fechas en `YYYY-MM-DD` (o NULL) para compararlas con las del cuerpo. */
type Guardado = {
  nmodificado: string | null;
  descripcion: string | null;
  firma: string | null;
  fin: string | null;
};

export function registrarModificados(
  app: FastifyInstance,
  db: Kysely<Database>,
  ahora: () => Date,
  avisoE2E: PuertoAvisoCambioE2E,
): void {
  /** Tras confirmar: último cambio y aviso a E2E, ninguno fatal (lo guardado ya está confirmado). */
  async function trasConfirmar(request: FastifyRequest, id: number): Promise<void> {
    try {
      await registrarUltimoCambio(db, id, identidadDe(request), ahora(), request.log);
    } catch (error) {
      request.log.error({ err: error, expediente: id }, "No se pudo registrar el último cambio");
    }
    try {
      await avisoE2E.avisar({
        expediente: id,
        usuario: usuarioDeAviso(identidadDe(request)),
        log: request.log,
      });
    } catch (error) {
      request.log.error({ err: error, expediente: id }, "No se pudo avisar del cambio a E2E");
    }
  }

  /** `RegistrarModificado`: edita el de ese número en el expediente o, si no hay, lo inserta. */
  async function registrarModificado(
    trx: Trx,
    id: number,
    cuerpo: CuerpoModificado,
  ): Promise<void> {
    const descripcion = texto(cuerpo.descripcion);
    if (descripcion === "") throw new Rechazo(409, MENSAJES_MODIFICADOS.descripcionObligatoria);
    const numero = texto(cuerpo.numero);
    if (!esNumeroDeModificado(numero)) {
      throw new Rechazo(409, MENSAJES_MODIFICADOS.numeroObligatorioAlta);
    }

    await bloquear(trx, id);
    const { rows } = await sql<{ id: number }>`SELECT idexpedientemodificado AS id
      FROM expedientes_legacy.tbexpedientesmodificados
      WHERE idexpediente = ${id} AND nmodificado = ${numero}
      ORDER BY idexpedientemodificado LIMIT 1`.execute(trx);
    const existente = rows[0];
    if (existente) {
      await sql`UPDATE expedientes_legacy.tbexpedientesmodificados
        SET nmodificado = ${numero}, fechafirmamodificado = ${dia(cuerpo.firma)},
            fechafinmodificado = ${dia(cuerpo.fin)}, descripcion = ${descripcion}
        WHERE idexpedientemodificado = ${existente.id}`.execute(trx);
    } else {
      await sql`INSERT INTO expedientes_legacy.tbexpedientesmodificados
        (idexpediente, nmodificado, fechafirmamodificado, fechafinmodificado, descripcion)
        VALUES (${id}, ${numero}, ${dia(cuerpo.firma)}, ${dia(cuerpo.fin)}, ${descripcion})`.execute(
        trx,
      );
    }
  }

  /** `ExpedienteModificadoOperaciones.Registrar` (y las comprobaciones de `Form_FormModificado`). */
  async function editarModificado(
    trx: Trx,
    id: number,
    idm: number,
    cuerpo: CuerpoModificado,
  ): Promise<void> {
    await bloquear(trx, id);
    const { rows } = await sql<Guardado>`SELECT nmodificado, descripcion,
        to_char(fechafirmamodificado, 'YYYY-MM-DD') AS firma, to_char(fechafinmodificado, 'YYYY-MM-DD') AS fin
      FROM expedientes_legacy.tbexpedientesmodificados
      WHERE idexpedientemodificado = ${idm} AND idexpediente = ${id}`.execute(trx);
    const antes = rows[0];
    if (!antes) throw new Rechazo(404, MENSAJES_MODIFICADOS.noEncontrado);

    const descripcion = texto(cuerpo.descripcion);
    const numero = texto(cuerpo.numero);
    const descripcionAntes = texto(antes.descripcion);
    const firmaAntes = antes.firma ?? "";
    const firma = texto(cuerpo.firma);
    // `Form_FormModificado.HaHabidoCambios`: compara texto con `Option Compare Database`.
    if (
      igualEnVba(descripcion, descripcionAntes) &&
      igualEnVba(numero, texto(antes.nmodificado)) &&
      firma === firmaAntes &&
      texto(cuerpo.fin) === (antes.fin ?? "")
    ) {
      throw new Rechazo(409, MENSAJES_MODIFICADOS.sinCambios);
    }
    if (descripcion === "") throw new Rechazo(409, MENSAJES_MODIFICADOS.descripcionObligatoria);
    if (!esNumeroDeModificado(numero)) {
      throw new Rechazo(409, MENSAJES_MODIFICADOS.numeroObligatorioEdicion);
    }
    if (!igualEnVba(descripcionAntes, descripcion)) {
      const repetida = await sql`SELECT 1 FROM expedientes_legacy.tbexpedientesmodificados
        WHERE idexpediente = ${id} AND lower(descripcion) = lower(${descripcion}) LIMIT 1`.execute(
        trx,
      );
      if (repetida.rows.length > 0) {
        throw new Rechazo(409, MENSAJES_MODIFICADOS.descripcionRepetida);
      }
    }
    // Condición literal del legacy (:48): solo si hay fecha de fin y el modificado ya tenía firma.
    if (cuerpo.fin && firmaAntes !== "" && firmaAntes !== firma && firma !== "") {
      const repetida = await sql`SELECT 1 FROM expedientes_legacy.tbexpedientesmodificados
        WHERE idexpediente = ${id} AND fechafirmamodificado = ${dia(firma)} LIMIT 1`.execute(trx);
      if (repetida.rows.length > 0) throw new Rechazo(409, MENSAJES_MODIFICADOS.firmaRepetida);
    }

    // Una fecha que no cambia de día conserva el valor guardado (con su hora, si la tiene).
    await sql`UPDATE expedientes_legacy.tbexpedientesmodificados
      SET descripcion = ${descripcion}, nmodificado = ${numero},
          fechafirmamodificado = CASE WHEN fechafirmamodificado::date = ${dia(firma)}::date
            THEN fechafirmamodificado ELSE ${dia(firma)} END,
          fechafinmodificado = CASE WHEN fechafinmodificado::date = ${dia(cuerpo.fin)}::date
            THEN fechafinmodificado ELSE ${dia(cuerpo.fin)} END
      WHERE idexpedientemodificado = ${idm}`.execute(trx);
  }

  /** `EliminarModificado`: no comprueba que haya borrado algo. */
  async function eliminarModificado(trx: Trx, id: number, idm: number): Promise<void> {
    await bloquear(trx, id);
    await sql`DELETE FROM expedientes_legacy.tbexpedientesmodificados
      WHERE idexpedientemodificado = ${idm} AND idexpediente = ${id}`.execute(trx);
  }

  async function escribir(
    request: FastifyRequest,
    reply: FastifyReply,
    id: number,
    operacion: (trx: Trx) => Promise<void>,
  ) {
    try {
      await db.transaction().execute(operacion);
    } catch (error) {
      if (error instanceof Rechazo) return reply.code(error.estado).send({ error: error.message });
      throw error;
    }
    await trasConfirmar(request, id);
    return reply.code(204).send();
  }

  /** Fronteras de la base de datos y del formato que el Access no tiene: se rechazan antes de escribir. */
  function errorDeFormato(cuerpo: CuerpoModificado): string | null {
    if (texto(cuerpo.numero).length > MAX_NUMERO_MODIFICADO)
      return MENSAJES_MODIFICADOS.numeroLargo;
    if (cuerpo.firma && !esDia(cuerpo.firma)) return MENSAJES_MODIFICADOS.firmaNoValida;
    if (cuerpo.fin && !esDia(cuerpo.fin)) return MENSAJES_MODIFICADOS.finNoValida;
    return null;
  }

  const soloTramitadores = (request: FastifyRequest, reply: FastifyReply) => {
    // Con una suplantación `identidad` es el sujeto: manda su perfil.
    if (esTramitador(identidadDe(request).perfil)) return false;
    void reply.code(403).send({ error: MENSAJES_MODIFICADOS.soloPerfil });
    return true;
  };

  app.post<{ Params: { id: string } }>(
    "/api/expedientes/:id/modificados",
    async (request, reply) => {
      if (soloTramitadores(request, reply)) return reply;
      const params = parametrosSchema.safeParse(request.params);
      if (!params.success) return reply.code(400).send({ error: errorDeConsulta(params.error) });
      const cuerpo = modificadoSchema.safeParse(request.body);
      if (!cuerpo.success) return reply.code(400).send({ error: errorDeConsulta(cuerpo.error) });
      const malFormato = errorDeFormato(cuerpo.data);
      if (malFormato) return reply.code(400).send({ error: malFormato });
      const { id } = params.data;
      return escribir(request, reply, id, (trx) => registrarModificado(trx, id, cuerpo.data));
    },
  );

  app.put<{ Params: { id: string; idm: string } }>(
    "/api/expedientes/:id/modificados/:idm",
    async (request, reply) => {
      if (soloTramitadores(request, reply)) return reply;
      const params = parametrosFilaSchema.safeParse(request.params);
      if (!params.success) return reply.code(400).send({ error: errorDeConsulta(params.error) });
      const cuerpo = modificadoSchema.safeParse(request.body);
      if (!cuerpo.success) return reply.code(400).send({ error: errorDeConsulta(cuerpo.error) });
      const malFormato = errorDeFormato(cuerpo.data);
      if (malFormato) return reply.code(400).send({ error: malFormato });
      const { id, idm } = params.data;
      return escribir(request, reply, id, (trx) => editarModificado(trx, id, idm, cuerpo.data));
    },
  );

  app.delete<{ Params: { id: string; idm: string } }>(
    "/api/expedientes/:id/modificados/:idm",
    async (request, reply) => {
      if (soloTramitadores(request, reply)) return reply;
      const params = parametrosFilaSchema.safeParse(request.params);
      if (!params.success) return reply.code(400).send({ error: errorDeConsulta(params.error) });
      const { id, idm } = params.data;
      return escribir(request, reply, id, (trx) => eliminarModificado(trx, id, idm));
    },
  );
}
