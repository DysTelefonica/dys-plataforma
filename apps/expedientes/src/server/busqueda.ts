import { errorDeTope, MAX_FILAS_EXPORTACION, responderXlsx } from "@dys/excel";
import type { FastifyInstance } from "fastify";
import { type Kysely, type RawBuilder, type SqlBool, sql } from "kysely";
import {
  type CriteriosBusqueda,
  criteriosBusquedaSchema,
  criteriosPermitidos,
  exportarBusquedaSchema,
  type HijosBusqueda,
  hijosBusquedaQuerySchema,
  informeUnificadoSchema,
  type NodoBusqueda,
  type OpcionesBusqueda,
  type ResultadoBusqueda,
  type UltimoCambioPie,
} from "../shared/busqueda.js";
import { ESTADOS_TITULO } from "../shared/estados.js";
import { esTramitador } from "../shared/perfil.js";
import type { Database } from "./db.js";
import { idsConEstado } from "./estado-calculado.js";
import { dia, errorDeConsulta, plegar } from "./expedientes.js";
import { CADENA_CONTRATISTAS, DESDE_EXPEDIENTE_ENTIDADES, INFORMES } from "./exportar.js";
import { hoyEnMadrid } from "./fechas.js";
import { PERSONAS } from "./nombres-personas.js";
import { textoUltimoCambio } from "./ultimo-cambio.js";

/** Tope de coincidencias de una búsqueda; por encima, 400 y se pide acotarla. */
export const MAX_RESULTADOS_BUSQUEDA = 2000;

/** AM, lote, basado o individual, como el legacy (sin distinguir mayúsculas). */
export const TIPO_NODO = sql`CASE WHEN lower(e.esam) = 'sí' THEN 'AM'
  WHEN lower(e.eslote) = 'sí' THEN 'L'
  WHEN lower(e.esbasado) = 'sí' THEN 'B'
  ELSE 'C' END`;

/**
 * El «Nº Exp» de las búsquedas es `CodExp`, como en el Access; `CodExpLargo` no se mira. Sin los espacios de los
 * extremos, que tampoco llevan ni la palabra clave ni los desplegables.
 */
const CODEXP = sql`btrim(e.codexp)`;

/** Los campos de un nodo que no dependen de la búsqueda (todos menos `padre` y `coincide`). */
const CAMPOS_NODO = sql`${TIPO_NODO} AS tipo, nullif(${CODEXP}, '') AS codigo, coalesce(e.titulo, '') AS titulo,
  e.nemotecnico AS nemotecnico, e.ordinal AS ordinal, e.estado AS estado,
  o.organocontratacion AS organo, nullif(j.ejercito, '') AS ejercito,
  ${dia(sql`e.fechainiciocontrato`)} AS inicio, ${dia(sql`e.fechafincontrato`)} AS fin,
  ${CADENA_CONTRATISTAS} AS contratista`;

/** Sin distinguir mayúsculas ni tildes: la columna contiene el texto. */
export const contiene = (columna: RawBuilder<unknown>, texto: string) =>
  sql<SqlBool>`strpos(${plegar(sql`coalesce(${columna}, '')`)}, ${plegar(sql`${texto}::text`)}) > 0`;
const igual = (columna: RawBuilder<unknown>, texto: string) =>
  sql<SqlBool>`lower(${columna}) = lower(${texto})`;

/** El Nº Exp es ese texto entero, sin distinguir mayúsculas ni tildes. */
export const esCodExp = (texto: string) =>
  sql<SqlBool>`${plegar(CODEXP)} = ${plegar(sql`btrim(${texto}::text)`)}`;

/**
 * Encuentra todo lo que encuentra el Access con el mismo texto (`FUNCIONES UTILES.bas:868-875`), y puede encontrar
 * más: cada palabra (hasta 10) debe estar contenida en el título o el nemotécnico, o ser igual al Nº Exp o al id.
 * El Access compara el Nº Exp con el texto entero; aquí también, porque un Nº Exp con espacios no es ninguna palabra.
 */
export function condicionesPalabraClave(q: string | undefined): RawBuilder<SqlBool>[] {
  const palabras = (q ?? "")
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 10)
    .map(
      (palabra) => sql<SqlBool>`(
      ${contiene(sql`e.titulo`, palabra)}
      OR ${contiene(sql`e.nemotecnico`, palabra)}
      OR ${esCodExp(palabra)}
      OR e.idexpediente::text = ${palabra})`,
    );
  if (!q || palabras.length === 0) return [];
  return [sql<SqlBool>`(${esCodExp(q)} OR (${sql.join(palabras, sql` AND `)}))`];
}

/**
 * El WHERE de los criterios que se resuelven en SQL: todos menos el estado, que es calculado y lo aplica
 * `coincidencias`. Todo valor del cliente va como parámetro.
 */
function condicionesDe(c: Omit<CriteriosBusqueda, "estado">): RawBuilder<SqlBool> {
  const cond: RawBuilder<SqlBool>[] = [];
  cond.push(...condicionesPalabraClave(c.q));
  if (c.contratista) {
    cond.push(sql<SqlBool>`EXISTS (
      SELECT 1 FROM expedientes_legacy.tbexpedientessuministradores x
      JOIN expedientes_legacy.tbsuministradores s ON s.idsuministrador = x.idsuministrador
      WHERE x.idexpediente = e.idexpediente
        AND x.idpadre IS NULL AND lower(x.contratistaprincipal) = 'sí'
        AND ${contiene(sql`coalesce(nullif(s.nemotecnico, ''), s.nombre, '')`, c.contratista)})`);
  }
  if (c.pecal) cond.push(sql<SqlBool>`lower(e.pecal) = ${c.pecal === "con" ? "sí" : "no"}`);
  if (c.seguridad) cond.push(igual(sql`g.gradoclasificacion`, c.seguridad));
  if (c.ambito) cond.push(igual(sql`e.ambito`, c.ambito));
  if (c.codigo) cond.push(esCodExp(c.codigo));
  if (c.idexp !== undefined) cond.push(sql<SqlBool>`e.idexpediente = ${c.idexp}`);
  if (c.tecnico) {
    cond.push(sql<SqlBool>`(EXISTS (
      SELECT 1 FROM expedientes_legacy.tbexpedientesrespseguridad rs
      JOIN ${PERSONAS} u ON u.id = rs.idusuario
      WHERE rs.idexpediente = e.idexpediente
        AND ${igual(sql`u.nombre`, c.tecnico)}
    ) OR (
      NOT EXISTS (SELECT 1 FROM expedientes_legacy.tbexpedientesrespseguridad rs WHERE rs.idexpediente = e.idexpediente)
      AND ${igual(sql`us.nombre`, c.tecnico)}
    ))`);
  }
  if (c.calidad) {
    cond.push(sql<SqlBool>`(EXISTS (
      SELECT 1 FROM expedientes_legacy.tbexpedientesrespcalidad rc
      JOIN ${PERSONAS} u ON u.id = rc.idusuario
      WHERE rc.idexpediente = e.idexpediente
        AND ${igual(sql`u.nombre`, c.calidad)}
    ) OR (
      NOT EXISTS (SELECT 1 FROM expedientes_legacy.tbexpedientesrespcalidad rc WHERE rc.idexpediente = e.idexpediente)
      AND ${igual(sql`uc.nombre`, c.calidad)}
    ))`);
  }
  if (c.comercial) {
    cond.push(sql<SqlBool>`EXISTS (
      SELECT 1 FROM expedientes_legacy.tbexpedientescomerciales x
      JOIN expedientes_legacy.tbcomerciales cm ON cm.idcomercial = x.idcomercial
      WHERE x.idexpediente = e.idexpediente
        AND ${contiene(sql`cm.comercial`, c.comercial)})`);
  }
  if (c.jp) {
    cond.push(sql<SqlBool>`lower(coalesce(e.agedysgenerico, '')) <> 'sí' AND EXISTS (
      SELECT 1 FROM expedientes_legacy.tbexpedientesresponsables r
      JOIN ${PERSONAS} u ON u.id = r.idusuario
      WHERE r.idexpediente = e.idexpediente
        AND lower(coalesce(r.esjefeproyecto, '')) <> 'no'
        AND ${contiene(sql`u.nombre`, c.jp)})`);
  }
  if (c.rac) {
    cond.push(sql<SqlBool>`EXISTS (
      SELECT 1 FROM expedientes_legacy.tbexpedientesracs x
      JOIN expedientes_legacy.tbracs r ON r.idrac = x.idrac
      WHERE x.idexpediente = e.idexpediente
        AND ${contiene(sql`r.rac`, c.rac)})`);
  }
  if (c.postagedo === "solo") cond.push(sql<SqlBool>`lower(e.postagedo) = 'sí'`);
  if (c.postagedo === "no") {
    cond.push(sql<SqlBool>`(e.postagedo IS NULL OR lower(e.postagedo) = 'no')`);
  }
  if (c.e2e) {
    // EnlazadoE2E_PasaCriterioExpediente (E2EEnlacesUIHelper.bas:66-108): enlace vivo = FechaBaja nula;
    // un ordinal residual en TbExpedientes no cuenta.
    const vivo = sql`EXISTS (SELECT 1 FROM expedientes_legacy.tbe2eenlaces l
      WHERE l.idexpediente = e.idexpediente AND l.fechabaja IS NULL)`;
    cond.push(c.e2e === "si" ? sql<SqlBool>`${vivo}` : sql<SqlBool>`NOT ${vivo}`);
  }
  return cond.length ? sql<SqlBool>`${sql.join(cond, sql` AND `)}` : sql<SqlBool>`true`;
}

const collator = new Intl.Collator("es");
const ordenadas = (xs: string[]) => [...new Set(xs)].sort(collator.compare);

type FilaNodo = Omit<NodoBusqueda, "id"> & { id: number };

export function registrarBusqueda(
  app: FastifyInstance,
  db: Kysely<Database>,
  ahora: () => Date,
): void {
  const coincidencias = async (c: CriteriosBusqueda, ids?: number[]) => {
    const criterios = condicionesDe(c);
    const donde = ids
      ? sql<SqlBool>`(${criterios} AND e.idexpediente = ANY(${ids}::int[]))`
      : criterios;
    // `m_ExpC.ESTADOCalculadoTexto <> p_ExpBusqueda.ESTADO` (`FUNCIONES UTILES.bas:851-866`): manda el estado
    // calculado de las fechas y de hoy, no la columna `estado`, que es la que enseña la lista.
    if (c.estado) {
      const conEstado = await idsConEstado(db, donde, c.estado, hoyEnMadrid(ahora()));
      return {
        donde: sql<SqlBool>`e.idexpediente = ANY(${conEstado}::int[])`,
        total: conEstado.length,
      };
    }
    const total = Number(
      (
        await sql<{
          n: string;
        }>`SELECT count(*) AS n FROM ${DESDE_EXPEDIENTE_ENTIDADES} WHERE ${donde}`.execute(db)
      ).rows[0]?.n ?? 0,
    );
    return { donde, total };
  };

  app.get("/api/busqueda", async (request, reply): Promise<ResultadoBusqueda> => {
    const parsed = criteriosBusquedaSchema.safeParse(request.query);
    if (!parsed.success) return reply.code(400).send({ error: errorDeConsulta(parsed.error) });
    const { donde, total } = await coincidencias(
      criteriosPermitidos(parsed.data, request.identidad?.esAdmin ?? false),
    );
    if (total > MAX_RESULTADOS_BUSQUEDA) {
      const n = (x: number) => x.toLocaleString("es-ES");
      return reply.code(400).send({
        error: `La búsqueda admite como máximo ${n(MAX_RESULTADOS_BUSQUEDA)} resultados y hay ${n(total)} con estos criterios. Acota la búsqueda.`,
      });
    }

    // Las coincidencias y, subiendo por idexpedientepadre, todos sus ancestros (UNION corta ciclos).
    const { rows } = await sql<FilaNodo>`
      WITH RECURSIVE coincidencias AS (
        SELECT e.idexpediente AS id FROM ${DESDE_EXPEDIENTE_ENTIDADES} WHERE ${donde}
      ), arbol AS (
        SELECT id FROM coincidencias
        UNION
        SELECT p.idexpedientepadre
        FROM arbol a JOIN expedientes_legacy.tbexpedientes p ON p.idexpediente = a.id
        WHERE p.idexpedientepadre IS NOT NULL
      )
      SELECT e.idexpediente AS id,
             CASE WHEN e.idexpedientepadre IN (SELECT id FROM arbol)
                  THEN e.idexpedientepadre END AS padre,
             ${CAMPOS_NODO},
             e.idexpediente IN (SELECT id FROM coincidencias) AS coincide
      FROM ${DESDE_EXPEDIENTE_ENTIDADES}
      WHERE e.idexpediente IN (SELECT id FROM arbol)
      ORDER BY ${CODEXP}, e.idexpediente`.execute(db);

    const recuentos = { am: 0, individuales: 0, lotes: 0, basados: 0 };
    const clave = { AM: "am", C: "individuales", L: "lotes", B: "basados" } as const;
    for (const n of rows) if (n.coincide) recuentos[clave[n.tipo]]++;
    return { nodos: rows, recuentos };
  });

  // Lo que el legacy muestra al pulsar un AM o un lote: sus hijos directos, estén o no en los criterios. Uno que
  // es su propio padre no es hijo de sí mismo: si saliera, la pantalla no dejaría abrir «Cambiar Tipo».
  app.get("/api/busqueda/hijos", async (request, reply): Promise<HijosBusqueda> => {
    const parsed = hijosBusquedaQuerySchema.safeParse(request.query);
    if (!parsed.success) return reply.code(400).send({ error: errorDeConsulta(parsed.error) });
    const { rows } = await sql<FilaNodo>`
      SELECT e.idexpediente AS id, e.idexpedientepadre AS padre, ${CAMPOS_NODO}, true AS coincide
      FROM ${DESDE_EXPEDIENTE_ENTIDADES}
      WHERE e.idexpedientepadre = ${parsed.data.id} AND e.idexpediente <> ${parsed.data.id}
        AND ${TIPO_NODO} IN ('L', 'B')
      ORDER BY ${CODEXP}, e.idexpediente`.execute(db);
    return { nodos: rows };
  });

  // El pie «Última modificación por …» (`EstablecerDatos`, `Form_FormExpedientesGestion.cls:52-66`): solo con el
  // formulario abierto para editar y `EsAdministrador`. La búsqueda de la web es siempre la editable para quien
  // tramita (el técnico abre la de solo lectura), así que el pie es del tramitador; con «Ver como» manda el sujeto.
  app.get("/api/busqueda/ultimo-cambio", async (request): Promise<UltimoCambioPie> => {
    const identidad = request.identidad;
    if (!identidad) throw new Error("Falta la identidad: el hook de acceso debe ir antes");
    if (!esTramitador(identidad.perfil)) return { texto: null };
    return { texto: await textoUltimoCambio(db, identidad.idLanzadera) };
  });

  app.get("/api/busqueda/opciones", async (): Promise<OpcionesBusqueda> => {
    const texto = async (valores: RawBuilder<unknown>) =>
      ordenadas(
        (await sql<{ v: string | null }>`${valores}`.execute(db)).rows
          .map((r) => r.v?.trim() ?? "")
          .filter(Boolean),
      );
    const [seguridad, ambitos, codigos, ids] = await Promise.all([
      texto(sql`SELECT g.gradoclasificacion AS v FROM expedientes_legacy.tbexpedientes e
        JOIN expedientes_legacy.tbgradosclasificacion g
          ON g.idgradoclasificacion = e.idgradoclasificacion`),
      texto(sql`SELECT e.ambito AS v FROM expedientes_legacy.tbexpedientes e`),
      texto(sql`SELECT e.codexp AS v FROM expedientes_legacy.tbexpedientes e`),
      sql<{ id: number }>`SELECT idexpediente AS id FROM expedientes_legacy.tbexpedientes
        ORDER BY idexpediente`.execute(db),
    ]);
    const [contratistas, tecnicos, calidad, comerciales, jps, racs] = await Promise.all([
      texto(sql`SELECT coalesce(nullif(s.nemotecnico, ''), s.nombre, '') AS v
        FROM expedientes_legacy.tbexpedientessuministradores x
        JOIN expedientes_legacy.tbsuministradores s ON s.idsuministrador = x.idsuministrador
        WHERE x.idpadre IS NULL AND lower(x.contratistaprincipal) = 'sí'`),
      texto(sql`SELECT u.nombre AS v
        FROM expedientes_legacy.tbexpedientes e
        JOIN ${PERSONAS} u ON u.id = e.idresponsableseguridad
        UNION
        SELECT u.nombre AS v
        FROM expedientes_legacy.tbexpedientesrespseguridad rs
        JOIN ${PERSONAS} u ON u.id = rs.idusuario`),
      texto(sql`SELECT u.nombre AS v
        FROM expedientes_legacy.tbexpedientes e
        JOIN ${PERSONAS} u ON u.id = e.idresponsablecalidad
        UNION
        SELECT u.nombre AS v
        FROM expedientes_legacy.tbexpedientesrespcalidad rc
        JOIN ${PERSONAS} u ON u.id = rc.idusuario`),
      texto(sql`SELECT cm.comercial AS v
        FROM expedientes_legacy.tbexpedientescomerciales x
        JOIN expedientes_legacy.tbcomerciales cm ON cm.idcomercial = x.idcomercial`),
      texto(sql`SELECT u.nombre AS v
        FROM expedientes_legacy.tbexpedientes e
        JOIN expedientes_legacy.tbexpedientesresponsables r ON r.idexpediente = e.idexpediente
        JOIN ${PERSONAS} u ON u.id = r.idusuario
        WHERE lower(coalesce(e.agedysgenerico, '')) <> 'sí'
          AND lower(coalesce(r.esjefeproyecto, '')) <> 'no'`),
      texto(sql`SELECT r.rac AS v
        FROM expedientes_legacy.tbexpedientesracs x
        JOIN expedientes_legacy.tbracs r ON r.idrac = x.idrac`),
    ]);
    return {
      // El combo del legacy es `ColEstadosTitulo` (`RellenarComboEstado`, `FUNCIONES UTILES.bas:83-107`).
      estados: [...ESTADOS_TITULO],
      contratistas,
      seguridad,
      ambitos,
      codigos,
      ids: ids.rows.map((r) => r.id),
      tecnicos,
      calidad,
      comerciales,
      jps,
      racs,
    };
  });

  app.get("/api/busqueda/exportar", async (request, reply) => {
    const parsed = exportarBusquedaSchema.safeParse(request.query);
    if (!parsed.success) return reply.code(400).send({ error: errorDeConsulta(parsed.error) });
    const { ids, consulta = "completa", ...criterios } = parsed.data;
    const informe = INFORMES[consulta];
    // Con `ids` se exportan las filas que ya enseña una lista, también los derivados anteriores a AGEDO.
    const { donde, total } = await coincidencias(
      ids ? criterios : criteriosPermitidos(criterios, request.identidad?.esAdmin ?? false),
      ids,
    );
    if (total > MAX_FILAS_EXPORTACION)
      return reply.code(400).send({ error: errorDeTope(total, "expedientes") });

    // Con `ids`, las filas van en el orden de la lista que se exporta (el legacy conserva el de la lista).
    const orden = ids
      ? sql`array_position(${ids}::int[], e.idexpediente)`
      : sql`${CODEXP}, e.idexpediente`;
    const { rows } = await sql<Record<string, string | number | null>>`
      SELECT ${informe.select}
      FROM ${DESDE_EXPEDIENTE_ENTIDADES}
      WHERE ${donde}
      ORDER BY ${orden}
      LIMIT ${MAX_FILAS_EXPORTACION}`.execute(db);
    const hoy = hoyEnMadrid(ahora());
    return responderXlsx(
      reply,
      rows,
      `busqueda-expedientes-${hoy.replaceAll("-", "")}.xlsx`,
      informe.libro,
    );
  });

  // «Informe Unificado» (`ComandoInformeUnificado_Click` y `getExcelConsulta`,
  // `Form_FormEleccionTipoConsulta.cls:314-370`): las tres listas, en el orden AM, Lotes y Basados.
  app.get("/api/busqueda/informe-unificado", async (request, reply) => {
    const parsed = informeUnificadoSchema.safeParse(request.query);
    if (!parsed.success) return reply.code(400).send({ error: errorDeConsulta(parsed.error) });
    const { am = [], lo = [], ba = [], consulta = "completa", ...criterios } = parsed.data;
    const informe = INFORMES[consulta];

    const orden = await app.observability.measureBlock("export.informe_unificado_orden", () =>
      ordenUnificado(db, [...am, ...lo, ...ba], criterios),
    );
    if (orden.length > MAX_FILAS_EXPORTACION) {
      return reply.code(400).send({ error: errorDeTope(orden.length, "expedientes") });
    }
    const { rows } = await app.observability.measureBlock("export.informe_unificado_query", () =>
      sql<Record<string, string | number | null>>`
        SELECT ${informe.select}
        FROM ${DESDE_EXPEDIENTE_ENTIDADES}
        WHERE e.idexpediente = ANY(${orden}::int[])
        ORDER BY array_position(${orden}::int[], e.idexpediente)`.execute(db),
    );

    const hoy = hoyEnMadrid(ahora());
    app.observability.audit({
      action: "expediente.export_xlsx",
      outcome: "success",
      resource: { type: "informe_unificado_export", id: hoy },
      message: "Unified report exported to Excel",
      details: { row_count: rows.length },
    });
    return responderXlsx(
      reply,
      rows,
      `informe-unificado-${hoy.replaceAll("-", "")}.xlsx`,
      informe.libro,
    );
  });
}

/**
 * Los criterios que acotan los derivados del Informe Unificado: los de `BusquedaVivo_TieneCriterios`
 * (`modBusquedaVivo.bas:293-310`: PECAL, contratista, comercial, JP, RAC, calidad, técnico de
 * seguridad y grado de clasificación). Los demás (palabra clave, estado, ámbito, Nº Exp, IDExp,
 * Post-AGEDO, E2E) no cuentan para ellos aunque filtren las listas.
 */
const CRITERIOS_DE_DERIVADOS = [
  "pecal",
  "contratista",
  "comercial",
  "jp",
  "rac",
  "calidad",
  "tecnico",
  "seguridad",
] as const satisfies readonly (keyof CriteriosBusqueda)[];

/**
 * Los ids del Informe Unificado en su orden (`RellenarLinea`, `FUNCIONES UTILES.bas:1925-2010`): cada
 * fila de las listas, seguida en profundidad de sus derivados (`idexpedientepadre`), cada id una
 * sola vez. Con algún criterio vivo, un derivado que no lo cumple no entra ni lo recorre. El legacy
 * no ordena los derivados (`constructor.bas:1300-1361`, sin ORDER BY): aquí, por id.
 */
async function ordenUnificado(
  db: Kysely<Database>,
  raices: number[],
  criterios: CriteriosBusqueda,
): Promise<number[]> {
  if (raices.length === 0) return [];
  const { rows: aristas } = await sql<{ id: number; padre: number }>`
    WITH RECURSIVE derivados AS (
      SELECT idexpediente AS id, idexpedientepadre AS padre
      FROM expedientes_legacy.tbexpedientes
      WHERE idexpedientepadre = ANY(${raices}::int[])
      UNION
      SELECT c.idexpediente, c.idexpedientepadre
      FROM expedientes_legacy.tbexpedientes c JOIN derivados d ON c.idexpedientepadre = d.id)
    SELECT id, padre FROM derivados ORDER BY padre, id`.execute(db);
  const hijos = new Map<number, number[]>();
  for (const { id, padre } of aristas) hijos.set(padre, [...(hijos.get(padre) ?? []), id]);

  const vivos: CriteriosBusqueda = {};
  for (const clave of CRITERIOS_DE_DERIVADOS) {
    if (criterios[clave] !== undefined) Object.assign(vivos, { [clave]: criterios[clave] });
  }
  let entran: Set<number> | null = null;
  if (Object.keys(vivos).length > 0) {
    const candidatos = [...new Set(aristas.map((a) => a.id))];
    const { rows } = await sql<{ id: number }>`
      SELECT e.idexpediente AS id FROM ${DESDE_EXPEDIENTE_ENTIDADES}
      WHERE ${condicionesDe(vivos)} AND e.idexpediente = ANY(${candidatos}::int[])`.execute(db);
    entran = new Set(rows.map((r) => r.id));
  }

  const usados = new Set<number>();
  const orden: number[] = [];
  for (const raiz of raices) {
    const pila = [raiz];
    for (let id = pila.pop(); id !== undefined; id = pila.pop()) {
      if (usados.has(id)) continue;
      usados.add(id);
      orden.push(id);
      const derivados = hijos.get(id) ?? [];
      for (let i = derivados.length - 1; i >= 0; i--) {
        const derivado = derivados[i] as number;
        if (entran === null || entran.has(derivado)) pila.push(derivado);
      }
    }
  }
  return orden;
}
