import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { type Kysely, sql, type Transaction } from "kysely";
import { z } from "zod";
import { idExpedienteSchema } from "../shared/ficha.js";
import {
  type CuerpoHito,
  esDiaDeHito,
  esInstanteDeHito,
  type HitoSustituido,
  hitoSchema,
  MAX_DESCRIPCION_HITO,
  MENSAJES_HITOS,
} from "../shared/hitos.js";
import { esTramitador } from "../shared/perfil.js";
import type { Database } from "./db.js";
import { dia as comoDia, errorDeConsulta, PANTALLA_DESACTUALIZADA } from "./expedientes.js";
import { type PuertoAvisoCambioE2E, usuarioDeAviso } from "./notificar-e2e.js";
import { textoRecortado } from "./texto.js";
import { registrarUltimoCambio } from "./ultimo-cambio.js";

/*
 * Alta y baja de los hitos de un expediente guardado (pestaña Hitos). Las altas y bajas de hijos de un
 * expediente guardado escriben en el acto (Form_FormExpediente.cls; Form_FormExpedienteHitos.cls
 * :55-68 y :133-148). Calca
 *  - RegistrarHito (ExpedienteOperaciones.cls:1743-1836): «La Descripción del hito es obligatoria» y
 *    «La fecha del hito es obligatoria» (:1779-1786; el formulario comprueba antes la fecha, Form_FormExpedienteHitos.cls:21-24);
 *    busca por IDExpediente y FechaHito exacta (`FechaHito=#d#`, :1790-1791), borra lo que haya con esa
 *    fecha para sobrescribir (:1796-1799) e inserta IdExpediente, DESCRIPCION, FechaHito y, solo si
 *    son fecha o número, FechaGarantiaHito e Importe (:1802-1817); luego RegistrarUltimoCambio (:1821)
 *    y, como no recibe `p_db`, el aviso a E2E (:1829, NotificarE2ESiAutonomo :19-23);
 *  - EliminarHito (:1838-1872): `DELETE … WHERE IDExpediente AND FechaHito=#d#` (:1854-1858) y, aunque
 *    no haya borrado nada, RegistrarUltimoCambio (:1863) y el aviso (:1864).
 *  - La web no mantiene la caché desnormalizada `tbexpedientesconentidades` (Opción B, SANEAMIENTO).
 *  - Permiso: solo EsAdministrador (Form_FormExpedienteHitos.cls:112-115 y Form_Load :168-188), es decir,
 *    esTramitador; en «Ver como» la escritura ya la rechaza el hook de la suplantación.
 *
 * Defecto del legacy corregido (docs/defectos-legacy.md): si hay varios hitos en la misma fecha,
 * `RegistrarHito` borra solo el primero (`rcdDatos.Delete`, :1797), vuelve a abrir el recordset y, al no estar
 * vacío, devuelve «0» sin insertar (:1796-1823): el hito antiguo se pierde y el nuevo no se guarda. La
 * web sustituye todos los de la fecha, como ya hace `EliminarHito`, pero solo si son los que la persona ha
 * confirmado (`sustituir`: id, descripción, importe y fin de garantía de cada uno). Si no lo son, 409 con los
 * que hay ahora y no se escribe nada.
 *
 * El aviso a E2E (puerto) y el último cambio van tras confirmar y no son fatales, como en `registrar.ts`.
 * El legacy, al no usar transacción, registra el último cambio antes del aviso (:1821 y :1829): se
 * conserva ese orden.
 */

/** Una escritura rechazada: deshace la transacción y responde con este estado. */
class Rechazo extends Error {
  constructor(
    readonly estado: 404 | 409,
    mensaje: string,
    /** Los hitos que hay ahora en esa fecha, para volver a preguntar. */
    readonly hitos?: HitoSustituido[],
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
const parametrosBajaSchema = z.object({
  id: idExpedienteSchema,
  fecha: z.string().refine(esInstanteDeHito),
});

/** Bloquea la fila del expediente durante la transacción (serializa altas y bajas del mismo expediente). */
async function bloquear(trx: Trx, id: number): Promise<void> {
  const { rows } = await sql`SELECT 1 FROM expedientes_legacy.tbexpedientes
    WHERE idexpediente = ${id} FOR UPDATE`.execute(trx);
  if (rows.length === 0) throw new Rechazo(404, "Expediente no encontrado.");
}

/** `FechaHito=#d#` de Jet: la fecha exacta; un día sin hora es medianoche. */
const dia = (fecha: string) => sql`${fecha}::timestamp`;

type Confirmados = NonNullable<CuerpoHito["sustituir"]>;

/** Los mismos hitos, con los mismos datos, sin que falte ni sobre ninguno. */
const sonLosConfirmados = (hitos: HitoSustituido[], confirmados: Confirmados): boolean =>
  hitos.length === confirmados.length &&
  hitos.every((h) =>
    confirmados.some(
      (c) =>
        c.id === h.id &&
        c.descripcion === h.descripcion &&
        c.importe === h.importe &&
        c.finGarantia === h.finGarantia,
    ),
  );

/** Una pestaña abierta con una versión anterior: no envía los confirmados o no envía su fin de garantía. */
const esPantallaAntigua = (confirmados: Confirmados | undefined): boolean =>
  !confirmados || confirmados.some((c) => c.finGarantia === undefined);

export function registrarHitos(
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

  /** `RegistrarHito` con sus validaciones, en la transacción de quien llama. */
  async function registrarHito(trx: Trx, id: number, cuerpo: CuerpoHito): Promise<void> {
    const fecha = textoRecortado(cuerpo.fecha);
    // El formulario comprueba la fecha antes que la descripción (Form_FormExpedienteHitos.cls:21-24).
    if (!esDiaDeHito(fecha)) throw new Rechazo(409, MENSAJES_HITOS.fechaObligatoria);
    const descripcion = textoRecortado(cuerpo.descripcion);
    if (descripcion === "") throw new Rechazo(409, MENSAJES_HITOS.descripcionObligatoria);

    const finGarantia = textoRecortado(cuerpo.finGarantia);

    await bloquear(trx, id);
    // La baja bloquea las filas y devuelve lo que borra: si no es lo confirmado, el rechazo la deshace. Un
    // `SELECT … FOR UPDATE` exigiría UPDATE en esta tabla, que el rol de la web no tiene (grants-web.sql).
    const { rows: borrados } = await sql<HitoSustituido>`
      DELETE FROM expedientes_legacy.tbexpedienteshitos
      WHERE idexpediente = ${id} AND fechahito = ${dia(fecha)}
      RETURNING idhitoexpediente AS id, descripcion, importe,
        ${comoDia(sql`fechagarantiahito`)} AS "finGarantia"`.execute(trx);
    if (!sonLosConfirmados(borrados, cuerpo.sustituir ?? [])) {
      const deAhora = borrados.sort((a, b) => a.id - b.id);
      // La versión actual vuelve a preguntar con `hitos`; las anteriores solo enseñan el mensaje.
      const mensaje = esPantallaAntigua(cuerpo.sustituir)
        ? PANTALLA_DESACTUALIZADA
        : MENSAJES_HITOS.sustituirSinConfirmar;
      throw new Rechazo(409, mensaje, deAhora);
    }
    await sql`INSERT INTO expedientes_legacy.tbexpedienteshitos
      (idexpediente, descripcion, fechahito, fechagarantiahito, importe)
      VALUES (${id}, ${descripcion}, ${dia(fecha)},
        ${finGarantia ? dia(finGarantia) : null}, ${cuerpo.importe ?? null})`.execute(trx);
  }

  /**
   * `EliminarHito`, en la transacción de quien llama. `fecha` es el valor exacto del hito (día o día y
   * hora). La lista del legacy lleva la hora, pero `EliminarHito` la descarta al formatear
   * (`Format(p_FechaHito, "mm/dd/yyyy")`, `classes/ExpedienteOperaciones.cls:1856`): un hito con hora
   * no se borraba y no daba error (docs/defectos-legacy.md).
   */
  async function eliminarHito(trx: Trx, id: number, fecha: string): Promise<void> {
    await bloquear(trx, id);
    await sql`DELETE FROM expedientes_legacy.tbexpedienteshitos
      WHERE idexpediente = ${id} AND fechahito = ${dia(fecha)}`.execute(trx);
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
      if (error instanceof Rechazo) {
        return reply.code(error.estado).send({ error: error.message, hitos: error.hitos });
      }
      throw error;
    }
    await trasConfirmar(request, id);
    return reply.code(204).send();
  }

  app.post<{ Params: { id: string } }>("/api/expedientes/:id/hitos", async (request, reply) => {
    // Con una suplantación `identidad` es el sujeto: manda su perfil.
    if (!esTramitador(identidadDe(request).perfil)) {
      return reply.code(403).send({ error: MENSAJES_HITOS.soloPerfil });
    }
    const params = parametrosSchema.safeParse(request.params);
    if (!params.success) return reply.code(400).send({ error: errorDeConsulta(params.error) });
    const cuerpo = hitoSchema.safeParse(request.body);
    if (!cuerpo.success) return reply.code(400).send({ error: errorDeConsulta(cuerpo.error) });
    const { id } = params.data;
    const hito = {
      ...cuerpo.data,
      descripcion: textoRecortado(cuerpo.data.descripcion),
      finGarantia: textoRecortado(cuerpo.data.finGarantia),
    };
    // Fronteras de la base de datos que el Access no tiene: se rechazan en vez de fallar al insertar.
    if (hito.descripcion.length > MAX_DESCRIPCION_HITO) {
      return reply.code(400).send({ error: MENSAJES_HITOS.descripcionLarga });
    }
    if (hito.finGarantia && !esDiaDeHito(hito.finGarantia)) {
      return reply.code(400).send({ error: MENSAJES_HITOS.finGarantiaNoValida });
    }
    return escribir(request, reply, id, (trx) => registrarHito(trx, id, hito));
  });

  app.delete<{ Params: { id: string; fecha: string } }>(
    "/api/expedientes/:id/hitos/:fecha",
    async (request, reply) => {
      if (!esTramitador(identidadDe(request).perfil)) {
        return reply.code(403).send({ error: MENSAJES_HITOS.soloPerfil });
      }
      const params = parametrosBajaSchema.safeParse(request.params);
      if (!params.success) {
        const idMalo = !idExpedienteSchema.safeParse(request.params.id).success;
        return reply.code(400).send({
          error: idMalo ? errorDeConsulta(params.error) : MENSAJES_HITOS.fechaNoValida,
        });
      }
      const { id, fecha } = params.data;
      return escribir(request, reply, id, (trx) => eliminarHito(trx, id, fecha));
    },
  );
}
