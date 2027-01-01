import type { FastifyInstance } from "fastify";
import { type Kysely, sql } from "kysely";
import { type RespuestaEliminar, USO_CONCURRENTE } from "../shared/eliminar.js";
import { idExpedienteSchema } from "../shared/ficha.js";
import { esTramitador } from "../shared/perfil.js";
import type { Database } from "./db.js";
import {
  type Aplicacion,
  type PuertoUsoExpediente,
  type UsoAplicacion,
  UsoNoComprobable,
} from "./dependencias-externas/puerto.js";

/*
 * Eliminación de un expediente (botón Eliminar bajo cada lista de la búsqueda). Calca
 * ExpedienteOperaciones.Eliminar (:2089-2200) y MotivoEliminarNoOK (:2438-2515):
 *  - borrado duro, en una transacción, de las 12 tablas y en este orden (:2133-2175);
 *  - nada más: no escribe TbUltimoCambio ni avisa a E2E (Eliminar no llama a RegistrarUltimoCambio
 *    ni a NotificarCambioE2E), no toca TbE2EEnlaces/TbE2ECola, y no borra ni actualiza filas de otras
 *    aplicaciones.
 *  - Anexos: la lista (:2133-2175) no incluye TbExpedientesAnexos ni borra la carpeta ANEXOS\<id> (el legacy no
 *    llama nunca a DeleteFolder/RmDir). Las filas se van solas por la clave foránea ON DELETE CASCADE de la
 *    tabla (odd/ddl/ddl-anexos.sql) y los ficheros quedan huérfanos en la carpeta, igual que en el Access: la web
 *    tampoco los borra (L4(1) de odd/tasks/anexos.md; defecto anotado en docs/defectos-legacy.md).
 * Las comprobaciones contra otras aplicaciones van detrás del puerto `PuertoUsoExpediente` y su adaptador
 * real (`dependencias-externas/real.ts`, EXP-130): tras bloquear la fila del expediente y en la misma transacción
 * que el borrado, cuenta las filas que lo usan en TODAS las aplicaciones vivas (las cuatro que mira el Access y
 * las columnas que el Access no mira) y, si hay alguna, rechaza con un 409 que nombra cada aplicación y sus filas
 * (los textos del Access se conservan para las cuatro). Si no puede leer una tabla, 503 y no borra nada.
 * Las 11 columnas `idexpediente` de otras aplicaciones tienen clave ajena hacia `tbexpedientes` (ON DELETE NO ACTION,
 * réplica 0020 menos las tres que retira la 0021, odd/tasks/fk-idexpediente.md): si,
 * pese al recuento, una fila las sigue usando, el DELETE falla con
 * 23503; se deshace a un SAVEPOINT, se recuenta en la misma transacción y se responde 409 (nunca 500).
 */

const SOLO_PERFIL = "Solo las personas tramitadoras pueden eliminar expedientes.";
const NO_ENCONTRADO = "Expediente no encontrado.";
const ID_NO_VALIDO = "El identificador del expediente no es válido.";
const DERIVADOS =
  "De este elemento derivan otros expedientes (Lotes o Basados). Elimínelos primero.";

/** Las tablas del expediente, en el orden del legacy. El expediente va el último. */
const TABLAS = [
  "tbexpedientesconentidades",
  "tbexpedientessuministradores",
  "tbexpedienteshitos",
  "tbexpedientesanualidades",
  "tbexpedientesmodificados",
  "tbexpedientesresponsables",
  "tbexpedientescomerciales",
  "tbexpedientescpvs",
  "tbexpedienteslugaresejecucion",
  "tbexpedientespecal",
  "tbexpedientesracs",
  "tbexpedientes",
] as const;

/** Lo que encabeza las líneas de cada aplicación: los textos de `MotivoEliminarNoOK` (:2438-2515) y el de E2E. */
const MOTIVOS: Partial<Record<Aplicacion, string>> = {
  AGEDYS: "Este expediente está vinculado a los DPDs: ",
  "Gestión de Riesgos": "Este expediente tiene Gestiones de Riesgo asociadas: ",
  HPS: "Este expediente está en uso por usuarios de HPS: ",
  "No Conformidades": "Este expediente tiene No Conformidades asociadas: ",
  Automatización: "Este expediente tiene en E2E: ",
};

const filas = (n: number) => `${n} ${n === 1 ? "fila" : "filas"}`;

/**
 * El rechazo por uso: una línea con todas las aplicaciones y sus filas y, debajo, lo que el Access listaría de cada
 * una (en su orden: DPDs, riesgos, HPS, no conformidades y E2E).
 */
function motivoExterno(usos: UsoAplicacion[]): string | null {
  if (usos.length === 0) return null;
  const partes = usos.map((u) => `${u.aplicacion} (${filas(u.filas)})`);
  const ultima = partes.pop() as string;
  const resumen = `Este expediente se usa en otras aplicaciones y no se puede eliminar: ${
    partes.length ? `${partes.join(", ")} y ${ultima}` : ultima
  }.`;
  const detalle = usos
    .filter((u) => u.elementos.length > 0)
    .map((u) => `${MOTIVOS[u.aplicacion]}\n${u.elementos.join("\n")}`);
  return [resumen, ...detalle].join("\n");
}

const NO_COMPROBABLE = (aplicacion: string) =>
  `No se ha podido comprobar si el expediente se usa en ${aplicacion}. No se ha eliminado nada; inténtelo más tarde o avise al administrador.`;

/** 23503: una clave ajena impide el DELETE (otra aplicación usa el expediente). */
const esViolacionClaveAjena = (error: unknown) =>
  typeof error === "object" && error !== null && (error as { code?: unknown }).code === "23503";

/** Una eliminación rechazada: deshace la transacción y responde con este estado. */
class Rechazo extends Error {
  constructor(
    readonly estado: 404 | 409 | 503,
    mensaje: string,
  ) {
    super(mensaje);
  }
}

export function registrarEliminar(
  app: FastifyInstance,
  db: Kysely<Database>,
  usoExpediente: PuertoUsoExpediente,
): void {
  app.delete<{ Params: { id: string } }>("/api/expedientes/:id", async (request, reply) => {
    const identidad = request.identidad;
    if (!identidad) throw new Error("Falta la identidad: el hook de acceso debe ir antes");
    // Con una suplantación `identidad` es el sujeto: manda su perfil.
    if (!esTramitador(identidad.perfil)) return reply.code(403).send({ error: SOLO_PERFIL });
    const parsed = idExpedienteSchema.safeParse(request.params.id);
    if (!parsed.success) return reply.code(400).send({ error: ID_NO_VALIDO });
    const id = parsed.data;

    try {
      const resultado = await db.transaction().execute(async (trx): Promise<RespuestaEliminar> => {
        // Las acciones sobre un expediente se serializan por su fila.
        const { rows } = await sql<{
          idpadre: number | null;
          codexp: string | null;
          cods4h: string | null;
        }>`SELECT idexpedientepadre AS idpadre, codexp, cods4h
          FROM expedientes_legacy.tbexpedientes WHERE idexpediente = ${id} FOR UPDATE`.execute(trx);
        const fila = rows[0];
        if (!fila) throw new Rechazo(404, NO_ENCONTRADO);

        // Uno que es su propio padre no deriva de sí mismo (como en cambiar-tipo.ts).
        const derivados = await sql`SELECT 1 FROM expedientes_legacy.tbexpedientes
          WHERE idexpedientepadre = ${id} AND idexpediente <> ${id} LIMIT 1`.execute(trx);

        // Con la fila bloqueada y en esta misma transacción: ninguna acción de la web puede enlazar el
        // expediente entre la comprobación y el borrado. Las otras aplicaciones no bloquean esta fila, pero sus 11
        // columnas `idexpediente` tienen clave ajena hacia `tbexpedientes` (NO ACTION): no pueden dejar una fila
        // huérfana, y si una usa el expediente después del recuento el DELETE falla con 23503 (más abajo). Siguen sin
        // clave ajena la cola y los enlaces de E2E (`tbe2ecola`, `tbe2eenlaces`), que se recuentan, no se protegen.
        // Si una tabla falta o no se puede leer, falla cerrado (503).
        const comprobarUso = async (): Promise<UsoAplicacion[]> => {
          try {
            return await app.observability.measureDependency(
              {
                type: "service",
                target: "dependencias-externas",
                operation: "check_expediente",
                details: { expediente_id: id },
              },
              () =>
                usoExpediente.usos(
                  { id, codExp: fila.codexp ?? "", codS4H: fila.cods4h ?? "" },
                  trx,
                ),
            );
          } catch (error) {
            if (!(error instanceof UsoNoComprobable)) throw error;
            request.log.error(
              {
                event_code: "expediente.baja.uso_no_comprobable",
                tabla: error.tabla,
                aplicacion: error.aplicacion,
                err: error.causa,
              },
              "No se pudo comprobar si el expediente se usa: baja rechazada",
            );
            throw new Rechazo(503, NO_COMPROBABLE(error.aplicacion));
          }
        };
        // Como `MotivoEliminarNoOK` (:2438-2515): todos los motivos a la vez, primero los derivados.
        const externo = motivoExterno(await comprobarUso());
        const motivos = [
          ...(derivados.rows.length ? [DERIVADOS] : []),
          ...(externo ? [externo] : []),
        ];
        if (motivos.length) throw new Rechazo(409, motivos.join("\n"));

        await sql`SAVEPOINT baja_expediente`.execute(trx);
        try {
          for (const tabla of TABLAS) {
            await sql`DELETE FROM ${sql.table(`expedientes_legacy.${tabla}`)}
              WHERE idexpediente = ${id}`.execute(trx);
          }
        } catch (error) {
          if (!esViolacionClaveAjena(error)) throw error;
          // Otra aplicación usa el expediente desde el recuento: se deshacen los borrados y se recuenta aquí mismo.
          await sql`ROLLBACK TO SAVEPOINT baja_expediente`.execute(trx);
          const concurrente = motivoExterno(await comprobarUso());
          request.log.warn(
            {
              event_code: "expediente.baja.uso_concurrente",
              expediente: id,
              recuento_actual: concurrente !== null,
            },
            "Una clave ajena impidió la baja: otra aplicación usa el expediente desde el recuento",
          );
          throw new Rechazo(409, concurrente ?? USO_CONCURRENTE);
        }
        return { id, idpadre: fila.idpadre };
      });
      app.observability.audit({
        action: "expediente.delete",
        outcome: "success",
        resource: { type: "expediente", id: String(id) },
        message: "Expediente deleted",
        details: { has_parent: resultado.idpadre !== null },
      });
      return reply.send(resultado);
    } catch (error) {
      if (error instanceof Rechazo) {
        app.observability.audit({
          action: "expediente.delete",
          outcome: "failure",
          resource: { type: "expediente", id: String(id) },
          message: "Expediente deletion rejected",
          details: { status_code: error.estado },
        });
        return reply.code(error.estado).send({ error: error.message });
      }
      throw error;
    }
  });
}
