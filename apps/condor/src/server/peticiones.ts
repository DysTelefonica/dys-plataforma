import type { FastifyInstance } from "fastify";
import { type Kysely, type RawBuilder, sql } from "kysely";
import type { ZodError } from "zod";
import {
  type ConsultaPeticiones,
  consultaPeticionesSchema,
  type FichaPeticion,
  type FilaPeticion,
  type OpcionesPeticiones,
  type RespuestaPeticiones,
} from "../shared/peticiones.js";
import { numero, type Opcion } from "../shared/solicitudes.js";
import { type AlmacenAdjuntos, descargar, sinCarpetas } from "./almacen-adjuntos.js";
import type { Database } from "./db.js";
import {
  conCalidad,
  errorDeConsulta,
  listarResponsablesCalidad,
  RESPONSABLE_CALIDAD,
} from "./solicitudes.js";

export const SIN_BD = "Ahora no se pueden consultar las peticiones porque no hay base de datos.";
const ID_NO_VALIDO = "El número de petición no es válido.";
const NO_ENCONTRADA = "No se ha encontrado la petición.";
const SIN_EXPEDIENTE = "No se ha encontrado el expediente de la petición.";
/** `PeticionSubAdjuntoServicio.cls:377` at 26be0a2. */
const SIN_DOCUMENTO = "La petición no tiene documento original registrado.";

/** If only the dates are wrong, the notice of the Access; otherwise, the names of the parameters. */
export function errorDePeticiones(error: ZodError): string {
  const soloFechas = error.issues.every(({ path }) => /^fecha/.test(String(path[0])));
  return (soloFechas && error.issues[0]?.message) || errorDeConsulta(error);
}

function condiciones(consulta: ConsultaPeticiones): RawBuilder<unknown>[] {
  const { subsuministrador, expediente, fechaDesde, fechaHasta, resultado } = consulta;
  const lista = [sql`true`];
  if (subsuministrador) lista.push(sql`p.idsuministrador = ${subsuministrador}`);
  if (expediente) lista.push(sql`p.idexpediente = ${expediente}`);
  if (fechaDesde) lista.push(sql`p.fechacreacion >= ${fechaDesde}::date`);
  if (fechaHasta) lista.push(sql`p.fechacreacion < ${fechaHasta}::date + 1`);
  if (resultado) lista.push(sql`upper(p.resultadoevaluacion) = ${resultado}`);
  if (consulta.vinculacion === "VINCULADA") lista.push(sql`p.idsolicitud IS NOT NULL`);
  if (consulta.vinculacion === "PENDIENTE") lista.push(sql`p.idsolicitud IS NULL`);
  if (consulta.responsableCalidad) lista.push(conCalidad(String(consulta.responsableCalidad)));
  return lista;
}

/** Left joins, as in the Access: a petition is listed even if its expediente or supplier is missing. */
const PETICIONES = sql`FROM condor_legacy.tbpeticionessub p
  LEFT JOIN expedientes_legacy.tbexpedientes e ON e.idexpediente = p.idexpediente
  LEFT JOIN expedientes_legacy.tbsuministradores su ON su.idsuministrador = p.idsuministrador`;

/** Nemotécnico of the supplier or, if blank, its name. */
const SUBSUMINISTRADOR = sql`coalesce(nullif(btrim(su.nemotecnico), ''), nullif(btrim(su.nombre), ''))`;

export async function listarPeticiones(
  db: Kysely<Database>,
  consulta: ConsultaPeticiones,
): Promise<RespuestaPeticiones> {
  const desde = sql`${PETICIONES} WHERE ${sql.join(condiciones(consulta), sql` AND `)}`;
  const [conteo, listado] = await Promise.all([
    sql<{ total: number }>`SELECT count(*)::int AS total ${desde}`.execute(db),
    sql<FilaPeticion>`SELECT p.idpeticionsub AS id, e.codexp AS "codigoExpediente", e.nemotecnico,
        ${SUBSUMINISTRADOR} AS subsuministrador, p.tipopeticion AS tipo,
        p.resultadoevaluacion AS resultado, p.idsolicitud AS "idSolicitud",
        ${RESPONSABLE_CALIDAD} AS "responsableCalidad",
        to_char(p.fechacreacion, 'YYYY-MM-DD"T"HH24:MI:SS') AS "fechaCreacion"
      ${desde}
      ORDER BY p.fechacreacion DESC, p.idpeticionsub DESC
      LIMIT ${consulta.porPagina} OFFSET ${(consulta.pagina - 1) * consulta.porPagina}`.execute(db),
  ]);
  return { filas: listado.rows, total: conteo.rows[0]?.total ?? 0 };
}

/** Lists of `frmPeticionesSub` (`PeticionSubFormHelper.bas:314` and `:361` at 26be0a2), with its texts and order. */
async function listarOpciones(db: Kysely<Database>): Promise<OpcionesPeticiones> {
  const [subsuministradores, expedientes, responsablesCalidad] = await Promise.all([
    sql<Opcion>`SELECT DISTINCT p.idsuministrador AS id,
        coalesce(${SUBSUMINISTRADOR}, 'Sub-suministrador ' || p.idsuministrador) AS nombre
      ${PETICIONES} WHERE p.idsuministrador > 0 ORDER BY nombre, id`.execute(db),
    sql<Opcion>`SELECT DISTINCT p.idexpediente AS id,
        coalesce(nullif(concat_ws(' - ', nullif(btrim(e.codexp), ''), nullif(btrim(e.nemotecnico), '')), ''),
          'Expediente ' || p.idexpediente) AS nombre
      ${PETICIONES} WHERE p.idexpediente > 0 ORDER BY nombre, id`.execute(db),
    listarResponsablesCalidad(db),
  ]);
  return {
    subsuministradores: subsuministradores.rows,
    expedientes: expedientes.rows,
    responsablesCalidad,
  };
}

/** Supplier of an expediente: `padre` is the row it hangs from and `propio`, that it is a company of the group. */
type Eslabon = { id: number; padre: number | null; propio: boolean; nombre: string };

/** `PeticionSubCadena.bas:95` at 26be0a2: own companies under another own one and repeated routes are left out. */
function cadenaContratacion(eslabones: Eslabon[]): string[][] {
  const porId = new Map(eslabones.map((e) => [e.id, e]));
  const padreDe = ({ padre }: Eslabon) => (padre === null ? undefined : porId.get(padre));
  const rutas = new Map<string, string[]>();
  for (const eslabon of eslabones) {
    if (!eslabon.propio || padreDe(eslabon)?.propio) continue;
    // Each row is visited once, so a cycle ends.
    const visitados = new Set([eslabon]);
    let padre = padreDe(eslabon);
    while (padre && !visitados.has(padre)) {
      visitados.add(padre);
      padre = padreDe(padre);
    }
    const ruta = [...visitados].reverse().map((e) => e.nombre);
    rutas.set(ruta.join("-->"), ruta);
  }
  return [...rutas.values()];
}

type FilaFicha = Omit<FichaPeticion, "cadenaContratacion"> & {
  conExpediente: boolean;
  eslabones: Eslabon[];
};

/** In the chain, a company without nemotécnico is shown by its number, as in the Access. */
async function leerFicha(db: Kysely<Database>, id: number): Promise<FilaFicha | undefined> {
  const { rows } = await sql<FilaFicha>`SELECT p.idpeticionsub AS id,
      p.idexpediente AS "idExpediente", e.idexpediente IS NOT NULL AS "conExpediente",
      e.codexp AS "codigoExpediente", e.nemotecnico,
      p.idsuministrador AS "idSubsuministrador", ${SUBSUMINISTRADOR} AS subsuministrador,
      p.tipopeticion AS tipo, p.resultadoevaluacion AS resultado, p.idsolicitud AS "idSolicitud",
      (SELECT json_build_object('id', a.idpeticionsubadjunto, 'nombre', a.nombrearchivo)
        FROM condor_legacy.tbpeticionessubadjuntos a
        WHERE a.idpeticionsub = p.idpeticionsub) AS documento,
      (SELECT coalesce(json_agg(json_build_object('id', es.idexpedientesuministrador,
          'padre', es.idpadre, 'propio', coalesce(lower(s.consorciopropio) = 'sí', false),
          'nombre', coalesce(nullif(btrim(s.nemotecnico), ''), s.idsuministrador::text))
          ORDER BY es.idexpedientesuministrador), '[]')
        FROM expedientes_legacy.tbexpedientessuministradores es
        JOIN expedientes_legacy.tbsuministradores s ON s.idsuministrador = es.idsuministrador
        WHERE es.idexpediente = p.idexpediente) AS eslabones
    ${PETICIONES} WHERE p.idpeticionsub = ${id}`.execute(db);
  return rows[0];
}

/** Found or not under the same rules as the record. */
async function leerDocumento(
  db: Kysely<Database>,
  id: number,
): Promise<{ nombre: string } | { error: string }> {
  const { rows } = await sql<{ conExpediente: boolean; nombre: string | null }>`SELECT
      e.idexpediente IS NOT NULL AS "conExpediente", a.nombrearchivo AS nombre
    ${PETICIONES}
    LEFT JOIN condor_legacy.tbpeticionessubadjuntos a ON a.idpeticionsub = p.idpeticionsub
    WHERE p.idpeticionsub = ${id}`.execute(db);
  if (!rows[0]) return { error: NO_ENCONTRADA };
  const { conExpediente, nombre } = rows[0];
  if (!conExpediente) return { error: SIN_EXPEDIENTE };
  return nombre ? { nombre } : { error: SIN_DOCUMENTO };
}

/** `GET /api/peticiones`, its filter options, one record and its document: every Condor role sees all of them, also a Técnico. */
export function registrarPeticiones(
  app: FastifyInstance,
  db?: Kysely<Database>,
  almacen?: AlmacenAdjuntos,
): void {
  app.get("/api/peticiones", async ({ query }, reply) => {
    const consulta = consultaPeticionesSchema.safeParse(query);
    if (!consulta.success)
      return reply.code(400).send({ error: errorDePeticiones(consulta.error) });
    if (!db) return reply.code(503).send({ error: SIN_BD });
    return listarPeticiones(db, consulta.data);
  });
  app.get("/api/peticiones/opciones", async (_request, reply) =>
    db ? listarOpciones(db) : reply.code(503).send({ error: SIN_BD }),
  );
  app.get<{ Params: { id: string } }>("/api/peticiones/:id", async ({ params }, reply) => {
    const id = numero.safeParse(params.id);
    if (!id.success) return reply.code(400).send({ error: ID_NO_VALIDO });
    if (!db) return reply.code(503).send({ error: SIN_BD });
    const fila = await leerFicha(db, id.data);
    if (!fila) return reply.code(404).send({ error: NO_ENCONTRADA });
    const { conExpediente, eslabones, documento, ...ficha } = fila;
    // As in the Access, it does not open without its expediente, although the listing shows it.
    if (!conExpediente) return reply.code(404).send({ error: SIN_EXPEDIENTE });
    return {
      ...ficha,
      // Without a name, its download answers that there is none.
      documento: documento?.nombre ? { ...documento, nombre: sinCarpetas(documento.nombre) } : null,
      cadenaContratacion: cadenaContratacion(eslabones),
    };
  });
  app.get<{ Params: { id: string } }>(
    "/api/peticiones/:id/documento",
    async ({ params }, reply) => {
      const id = numero.safeParse(params.id);
      if (!id.success) return reply.code(400).send({ error: ID_NO_VALIDO });
      if (!db) return reply.code(503).send({ error: SIN_BD });
      const documento = await leerDocumento(db, id.data);
      if ("error" in documento) return reply.code(404).send(documento);
      return descargar(reply, almacen, documento.nombre);
    },
  );
}
