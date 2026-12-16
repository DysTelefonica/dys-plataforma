import type { FastifyInstance } from "fastify";
import { type Kysely, sql } from "kysely";
import type { RespuestaEliminar } from "../shared/eliminar.js";
import { idExpedienteSchema } from "../shared/ficha.js";
import { esTramitador } from "../shared/perfil.js";
import type { Database } from "./db.js";
import type {
  DependenciasExternas,
  PuertoDependenciasExternas,
} from "./dependencias-externas/puerto.js";

/*
 * Eliminación de un expediente (botón Eliminar bajo cada lista de la búsqueda). Calca
 * ExpedienteOperaciones.Eliminar (:2089-2200) y MotivoEliminarNoOK (:2203-2264):
 *  - borrado duro, en una transacción, de las 12 tablas y en este orden (:2133-2175);
 *  - nada más: no escribe TbUltimoCambio ni avisa a E2E (Eliminar no llama a RegistrarUltimoCambio
 *    ni a NotificarCambioE2E), no toca TbE2EEnlaces/TbE2ECola ni los anexos, y no borra ni
 *    actualiza filas de otras aplicaciones.
 * Las comprobaciones contra otras aplicaciones van detrás del puerto `PuertoDependenciasExternas`;
 * el adaptador del MVP responde «sin dependencias» y NO vale contra datos reales (véase
 * `dependencias-externas/mvp.ts` y docs/estado-mvp.md).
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

/** Como el legacy, la primera aplicación con elementos decide el mensaje: DPD, riesgos, HPS y no conformidades. */
const MOTIVOS: [keyof DependenciasExternas, string][] = [
  ["dpds", "Este expediente está vinculado a los DPDs: "],
  ["gestionesDeRiesgo", "Este expediente tiene Gestiones de Riesgo asociadas: "],
  ["usuariosHps", "Este expediente está en uso por usuarios de HPS: "],
  ["noConformidades", "Este expediente tiene No Conformidades asociadas: "],
];

function motivoExterno(dependencias: DependenciasExternas): string | null {
  for (const [clave, texto] of MOTIVOS) {
    if (dependencias[clave].length > 0) return `${texto}\n${dependencias[clave].join("\n")}`;
  }
  return null;
}

/** Una eliminación rechazada: deshace la transacción y responde con este estado. */
class Rechazo extends Error {
  constructor(
    readonly estado: 404 | 409,
    mensaje: string,
  ) {
    super(mensaje);
  }
}

export function registrarEliminar(
  app: FastifyInstance,
  db: Kysely<Database>,
  dependencias: PuertoDependenciasExternas,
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

        const derivados = await sql`SELECT 1 FROM expedientes_legacy.tbexpedientes
          WHERE idexpedientepadre = ${id} LIMIT 1`.execute(trx);
        if (derivados.rows.length) throw new Rechazo(409, DERIVADOS);

        const externo = motivoExterno(
          await app.observability.measureDependency(
            {
              type: "service",
              target: "dependencias-externas",
              operation: "check_expediente",
              details: { expediente_id: id },
            },
            () => dependencias.de({ id, codExp: fila.codexp ?? "", codS4H: fila.cods4h ?? "" }),
          ),
        );
        if (externo) throw new Rechazo(409, externo);

        for (const tabla of TABLAS) {
          await sql`DELETE FROM ${sql.table(`expedientes_legacy.${tabla}`)}
            WHERE idexpediente = ${id}`.execute(trx);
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
