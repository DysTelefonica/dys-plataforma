import type { FastifyInstance } from "fastify";
import { type Kysely, sql, type Transaction } from "kysely";
import { type EstadoE2e, MENSAJES_E2E, type RespuestaE2e } from "../shared/e2e.js";
import { idExpedienteSchema } from "../shared/ficha.js";
import { esTramitador } from "../shared/perfil.js";
import type { Database } from "./db.js";
import { ahoraEnMadrid } from "./ultimo-cambio.js";

/*
 * Enlazar a E2E y Desvincular de E2E (botón bajo cada lista de la búsqueda). Calca
 *  - Form_FormExpedientesGestion.cls:3773-3830 (EnlazarDesvincular): alterna según EstaVinculado del
 *    expediente pulsado; motivo de baja «Manual desde Gestión»;
 *  - E2EEnlacesService.bas:75-158 (EnlazarFamilia) y :166-231 (DesvincularFamilia), en una
 *    transacción: por cada miembro de la familia sin enlace vivo, una fila en TbE2EEnlaces y
 *    TbExpedientes.OrdinalE2E = un `nextval` de `tbexpedientes_ordinale2e_seq` por miembro que se enlaza,
 *    en el orden de la familia (SANEAMIENTO, odd/tasks/e2e-exportador.md L28: ya no MAX + posición; se
 *    aceptan huecos); al desvincular, FechaBaja, MotivoBaja e IDUsuarioBaja y OrdinalE2E a NULL;
 *  - E2EFamilyExportHelper.bas:164-265: la familia es todo el árbol desde la raíz (se sube por
 *    IDExpedientePadre y se baja en anchura, los hijos por OrdinalE2E con los nulos al final y por id);
 *  - no llaman a RegistrarUltimoCambio ni a NotificarCambioE2E (ni el formulario, ni el servicio, ni
 *    ExpedienteEntidadOperaciones.Registrar): aquí tampoco.
 * El usuario es el id de la Lanzadera del sujeto (en «Actuar como», el sujeto); sin él no se escribe
 * nada (409). Las filas de la familia se bloquean por id, sin interbloqueos, y la asignación de
 * ordinales de dos familias disjuntas se sigue serializando con un bloqueo de aviso (como el alta; también
 * serializa las exportaciones de familia); la secuencia ya evita el valor repetido entre escritores,
 * pero si aun así llega un ordinal ya usado (secuencia por detrás de filas escritas a mano), el índice
 * único lo rechaza: 409, todo se deshace y no hay reintento automático.
 */

/**
 * PUERTO «cola de exportación E2E» — REQUISITO PREVIO DE LA CONVIVENCIA (issue #42).
 *
 * Tras enlazar, el legacy encola en TbE2ECola una instantánea de la familia
 * (`E2EQueue_EnqueueFamilySnapshot`, ManualE2EExport.bas:71-155 y :172-208): construye el JSON
 * canónico de la familia, calcula su hash (`E2EHashService`) y escribe IDExpediente = raíz, OrdinalE2E =
 * MAX(TbE2ECola.OrdinalE2E)+1, HashDetectado, FechaDeteccion, TipoOrigen = 'Auto', Estado y
 * EstadoImportacion = 'Pendiente', IDUsuarioOrigen y JSONGenerado. La web lo hace con el contrato
 * acordado con SANEAMIENTO (fila ya «Enviado», ordinal de secuencia y entrega del fichero; issue #42).
 * Desvincular no encola.
 *
 * Hay dos adaptadores. El real (`crearAdaptadorColaE2E`, `src/server/e2e-exportacion/`) construye el JSON
 * con `generarJsonE2E`, inserta la fila ya «Enviado» con el ordinal de la secuencia de la cola, entrega
 * el fichero a la carpeta de entrada de E2E por `PuertoEntregaE2E` y anota `HashUltimaExportacion`; se
 * activa con `E2E_CARPETA_ENTRADA`. El del MVP (`adaptadorColaMvp`) NO escribe nada y NO vale contra
 * datos reales: un enlace sin su fila de cola no se exportaría a E2E. Se elige en `buildApp`.
 *
 * Se llama dentro de la transacción de Enlazar y solo si se enlazó algún miembro; si falla, se
 * deshace todo, como el legacy.
 */
export type SolicitudColaE2E = {
  /** El primero de la familia: la raíz, a la que se asocia la fila de la cola. */
  raiz: number;
  /** La familia en el orden del legacy, con el ordinal que tiene cada miembro tras enlazar. */
  miembros: { id: number; ordinal: number | null; nuevo: boolean }[];
  tipoOrigen: "Auto";
  /** IDUsuarioOrigen: el id de la Lanzadera del sujeto. */
  idUsuario: number;
  /**
   * El usuario que consta en el `meta` del JSON (el `Environ("USERNAME")` del legacy): el usuario de red
   * del sujeto o, si no consta, su nombre en la web.
   */
  usuario: string;
  log: {
    info: (objeto: object, mensaje: string) => void;
    error: (objeto: object, mensaje: string) => void;
  };
};

export interface PuertoColaExportacionE2E {
  encolar(trx: Transaction<Database>, solicitud: SolicitudColaE2E): Promise<void>;
}

/** Adaptador del MVP: no escribe en TbE2ECola (nadie la consume) y deja una traza. NO vale contra datos reales. */
export const adaptadorColaMvp: PuertoColaExportacionE2E = {
  async encolar(_trx, solicitud) {
    solicitud.log.info(
      {
        raiz: solicitud.raiz,
        miembros: solicitud.miembros.length,
        nuevos: solicitud.miembros.filter((m) => m.nuevo).length,
      },
      "Cola de exportación E2E sin escribir: adaptador del MVP (requisito previo de la convivencia, issue #42)",
    );
  },
};

/** Respuesta 502 cuando falla la entrega del JSON a la carpeta de entrada de E2E: todo se deshace. */
export const MENSAJE_FALLO_ENTREGA =
  "No se ha podido entregar el fichero a E2E. No se ha cambiado nada: vuelva a intentarlo y, si persiste, avise a soporte.";

/** Una operación rechazada: deshace la transacción y responde con este estado. */
export class Rechazo extends Error {
  constructor(
    readonly estado: 404 | 409 | 502,
    mensaje: string,
  ) {
    super(mensaje);
  }
}

export type Trx = Transaction<Database>;

const SIN_ORDINAL = 2147483647; // E2E_FAMILY_ORDINAL_MAX_NULL_SORT (E2EFamilyExportHelper.bas:5)
const MOTIVO_BAJA = "Manual desde Gestión";

/** La clave del bloqueo de aviso que serializa el cálculo del ordinal al enlazar (como `CLAVE_BLOQUEO_ALTA`). */
export const CLAVE_BLOQUEO_E2E = "expedientes_legacy.tbexpedientes.ordinale2e";

/** `FindRootExpedienteId` (:164-189): sube por el padre hasta la raíz; ante un ciclo, el primer repetido. */
async function raizDe(trx: Trx, id: number): Promise<number | null> {
  const vistos = new Set<number>();
  let actual = id;
  for (;;) {
    if (vistos.has(actual)) return actual;
    vistos.add(actual);
    const fila = (
      await sql<{ padre: number | null }>`SELECT idexpedientepadre AS padre
        FROM expedientes_legacy.tbexpedientes WHERE idexpediente = ${actual}`.execute(trx)
    ).rows[0];
    if (!fila) return null;
    if (fila.padre === null) return actual;
    actual = fila.padre;
  }
}

/** `ExpandDescendantsFromRoot` (:222-265): la raíz y, en anchura, sus descendientes sin repetir. */
export async function familiaDe(trx: Trx, id: number): Promise<number[]> {
  const raiz = await raizDe(trx, id);
  if (raiz === null) throw new Rechazo(409, MENSAJES_E2E.sinFamilia);
  const salida = [raiz];
  const enSalida = new Set(salida);
  const enCola = new Set(salida);
  const cola = [raiz];
  for (let i = 0; i < cola.length; i++) {
    const actual = cola[i] as number;
    const { rows } = await sql<{ id: number }>`SELECT idexpediente AS id
      FROM expedientes_legacy.tbexpedientes WHERE idexpedientepadre = ${actual}
      ORDER BY coalesce(ordinale2e, ${SIN_ORDINAL}), idexpediente`.execute(trx);
    for (const { id: hijo } of rows) {
      if (!enSalida.has(hijo)) {
        enSalida.add(hijo);
        salida.push(hijo);
      }
      if (!enCola.has(hijo)) {
        enCola.add(hijo);
        cola.push(hijo);
      }
    }
  }
  return salida;
}

/**
 * Siguiente ordinal de miembro (`TbExpedientes.OrdinalE2E`): `nextval` de la secuencia que SANEAMIENTO
 * comparte con el Access (identidad de `TbReservaOrdinalE2EExpediente`), nunca MAX + 1: son dos
 * escritores. Se aceptan huecos (una transacción deshecha no devuelve el valor). La web no ejecuta DDL
 * sobre ella; en la réplica la crea la migración 0014.
 */
export async function siguienteOrdinalE2E(trx: Trx): Promise<number> {
  const { rows } = await sql<{
    n: string;
  }>`SELECT nextval('expedientes_legacy.tbexpedientes_ordinale2e_seq') AS n`.execute(trx);
  return Number(rows[0]?.n);
}

/**
 * `E2EFamilyExport_AssignMissingOrdinals` (E2EFamilyExportHelper.bas:60-117): a cada miembro de la
 * familia sin `OrdinalE2E`, en orden de id, un `nextval` de la secuencia de ordinales de miembro (huecos
 * aceptados). Solo escribe `TbExpedientes.OrdinalE2E`: no crea filas en `TbE2EEnlaces`. Con el bloqueo de
 * aviso `CLAVE_BLOQUEO_E2E` ya tomado por quien llama. Devuelve cuántos asignó.
 */
export async function asignarOrdinalesFaltantes(trx: Trx, familia: number[]): Promise<number> {
  const { rows } = await sql<{ id: number }>`SELECT idexpediente AS id
    FROM expedientes_legacy.tbexpedientes
    WHERE idexpediente = ANY(${familia}::int[]) AND ordinale2e IS NULL
    ORDER BY idexpediente`.execute(trx);
  for (const { id } of rows) {
    const ordinal = await siguienteOrdinalE2E(trx);
    await sql`UPDATE expedientes_legacy.tbexpedientes SET ordinale2e = ${ordinal}
      WHERE idexpediente = ${id}`.execute(trx);
  }
  return rows.length;
}

/**
 * Bloquea la familia entera, siempre por id (sin interbloqueos), y devuelve los miembros con enlace vivo
 * (`EstaVinculado`, E2EEnlacesService.bas:309-313). Lo comparten Enlazar/Desvincular y el Gestor E2E.
 */
export async function bloquearFamilia(trx: Trx, familia: number[]): Promise<Set<number>> {
  await sql`SELECT idexpediente FROM expedientes_legacy.tbexpedientes
    WHERE idexpediente = ANY(${familia}::int[]) ORDER BY idexpediente FOR UPDATE`.execute(trx);
  return new Set(
    (
      await sql<{ id: number }>`SELECT DISTINCT idexpediente AS id
        FROM expedientes_legacy.tbe2eenlaces
        WHERE idexpediente = ANY(${familia}::int[]) AND fechabaja IS NULL`.execute(trx)
    ).rows.map((r) => r.id),
  );
}

/**
 * `DesvincularFamilia` (E2EEnlacesService.bas:166-231): a cada miembro con enlace vivo, `FechaBaja`,
 * `MotivoBaja` e `IDUsuarioBaja`, y su `OrdinalE2E` a NULL. El motivo lo pone quien llama: la búsqueda usa
 * «Manual desde Gestión» (`MOTIVO_BAJA`) y el Gestor E2E «Baja desde form de Gestión». Devuelve cuántos
 * enlaces dio de baja.
 */
export async function desvincularMiembros(
  trx: Trx,
  familia: number[],
  vivos: Set<number>,
  fecha: string,
  usuario: number,
  motivo: string,
): Promise<number> {
  let cantidad = 0;
  for (const miembro of familia) {
    if (!vivos.has(miembro)) continue;
    await sql`UPDATE expedientes_legacy.tbe2eenlaces
      SET fechabaja = ${fecha}::timestamp(0), motivobaja = ${motivo}, idusuariobaja = ${usuario}
      WHERE idexpediente = ${miembro} AND fechabaja IS NULL`.execute(trx);
    await sql`UPDATE expedientes_legacy.tbexpedientes SET ordinale2e = NULL
      WHERE idexpediente = ${miembro}`.execute(trx);
    cantidad++;
  }
  return cantidad;
}

/** Solo el choque en el índice único del ordinal E2E de `tbexpedientes`; otra violación sigue siendo un error. */
export const esChoqueUnico = (error: unknown) =>
  typeof error === "object" &&
  error !== null &&
  (error as { code?: unknown }).code === "23505" &&
  (error as { constraint?: unknown }).constraint === "tbexpedientes_unico";

export function registrarE2E(
  app: FastifyInstance,
  db: Kysely<Database>,
  ahora: () => Date,
  cola: PuertoColaExportacionE2E,
): void {
  app.get<{ Params: { id: string } }>("/api/expedientes/:id/e2e", async (request, reply) => {
    const parsed = idExpedienteSchema.safeParse(request.params.id);
    if (!parsed.success) return reply.code(400).send({ error: MENSAJES_E2E.idNoValido });
    // EstaVinculado (E2EEnlacesService.bas:309-313): un enlace con FechaBaja nula.
    const fila = (
      await sql<{ enlazado: boolean }>`SELECT EXISTS (
          SELECT 1 FROM expedientes_legacy.tbe2eenlaces l
          WHERE l.idexpediente = e.idexpediente AND l.fechabaja IS NULL) AS enlazado
        FROM expedientes_legacy.tbexpedientes e WHERE e.idexpediente = ${parsed.data}`.execute(db)
    ).rows[0];
    if (!fila) return reply.code(404).send({ error: MENSAJES_E2E.noEncontrado });
    return { enlazado: fila.enlazado } satisfies EstadoE2e;
  });

  app.post<{ Params: { id: string } }>("/api/expedientes/:id/e2e", async (request, reply) => {
    const identidad = request.identidad;
    if (!identidad) throw new Error("Falta la identidad: el hook de acceso debe ir antes");
    // Con una suplantación `identidad` es el sujeto: manda su perfil y su id de la Lanzadera.
    if (!esTramitador(identidad.perfil)) {
      return reply.code(403).send({ error: MENSAJES_E2E.soloPerfil });
    }
    const parsed = idExpedienteSchema.safeParse(request.params.id);
    if (!parsed.success) return reply.code(400).send({ error: MENSAJES_E2E.idNoValido });
    const id = parsed.data;
    const usuario = identidad.idLanzadera;
    if (usuario === null) {
      request.log.warn(
        { expediente: id, usuarioId: identidad.usuarioId },
        "E2E sin cambiar: la persona no tiene idLanzadera",
      );
      return reply.code(409).send({ error: MENSAJES_E2E.sinLanzadera });
    }
    const fecha = ahoraEnMadrid(ahora());

    try {
      const resultado = await db.transaction().execute(async (trx): Promise<RespuestaE2e> => {
        const existe = await sql`SELECT 1 FROM expedientes_legacy.tbexpedientes
          WHERE idexpediente = ${id}`.execute(trx);
        if (existe.rows.length === 0) throw new Rechazo(404, MENSAJES_E2E.noEncontrado);

        const familia = await familiaDe(trx, id);
        const vivos = await bloquearFamilia(trx, familia);

        if (vivos.has(id)) {
          const cantidad = await desvincularMiembros(
            trx,
            familia,
            vivos,
            fecha,
            usuario,
            MOTIVO_BAJA,
          );
          return { accion: "desvincular", cantidad, enlazado: false };
        }

        // EnlazarFamilia (:75-158): un nextval por miembro que se enlaza, en el orden de la familia.
        // El bloqueo de aviso serializa la asignación entre familias distintas y con las exportaciones
        // (el FOR UPDATE solo protege la propia); se libera al cerrar la transacción. Desvincular no
        // asigna ordinales: no lo toma.
        await sql`SELECT pg_advisory_xact_lock(hashtext(${CLAVE_BLOQUEO_E2E}))`.execute(trx);
        let cantidad = 0;
        for (const miembro of familia) {
          if (vivos.has(miembro)) continue;
          const ordinal = await siguienteOrdinalE2E(trx);
          await sql`INSERT INTO expedientes_legacy.tbe2eenlaces
            (idexpediente, idusuarioalta, fechaalta, fechabaja, ordinale2e)
            VALUES (${miembro}, ${usuario}, ${fecha}::timestamp(0), NULL, ${ordinal})`.execute(trx);
          await sql`UPDATE expedientes_legacy.tbexpedientes SET ordinale2e = ${ordinal}
            WHERE idexpediente = ${miembro}`.execute(trx);
          cantidad++;
        }
        if (cantidad > 0) {
          const ordinales = new Map(
            (
              await sql<{ id: number; o: number | null }>`SELECT idexpediente AS id, ordinale2e AS o
                FROM expedientes_legacy.tbexpedientes
                WHERE idexpediente = ANY(${familia}::int[])`.execute(trx)
            ).rows.map((r) => [r.id, r.o]),
          );
          await cola.encolar(trx, {
            raiz: familia[0] as number,
            miembros: familia.map((m) => ({
              id: m,
              ordinal: ordinales.get(m) ?? null,
              nuevo: !vivos.has(m),
            })),
            tipoOrigen: "Auto",
            idUsuario: usuario,
            usuario: identidad.usuarioRed ?? identidad.nombre,
            log: request.log,
          });
        }
        return { accion: "enlazar", cantidad, enlazado: true };
      });
      return reply.send(resultado);
    } catch (error) {
      if (error instanceof Rechazo) return reply.code(error.estado).send({ error: error.message });
      if (esChoqueUnico(error)) return reply.code(409).send({ error: MENSAJES_E2E.choqueOrdinal });
      throw error;
    }
  });
}
