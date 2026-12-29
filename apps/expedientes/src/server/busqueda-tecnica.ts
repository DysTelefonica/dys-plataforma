import { errorDeTope, MAX_FILAS_EXPORTACION, responderXlsx } from "@dys/excel";
import type { FastifyInstance } from "fastify";
import { type Kysely, type RawBuilder, type SqlBool, sql } from "kysely";
import {
  type CriteriosTecnicos,
  criteriosTecnicosSchema,
  exportarTecnicaSchema,
  type FilaTecnica,
  type OpcionesTecnicas,
  type ResultadoTecnico,
} from "../shared/busqueda-tecnica.js";
import { ESTADOS_TITULO } from "../shared/estados.js";
import { ErrorEstadoLegacy, estadoCalculado, estadoTexto } from "../shared/expediente-dominio.js";
import { condicionesPalabraClave, TIPO_NODO } from "./busqueda.js";
import type { Database } from "./db.js";
import { dia, errorDeConsulta, plegar } from "./expedientes.js";
import { DESDE_EXPEDIENTE_ENTIDADES, INFORMES } from "./exportar.js";
import { hoyEnMadrid } from "./fechas.js";
import { PERSONAS } from "./nombres-personas.js";

/**
 * Búsqueda Simplificada del técnico (`FormExpedientesGestionTecnica`): los criterios de
 * `ColPasanCriterioBusquedaTecnica` (`modules/FUNCIONES UTILES.bas:1057-1148`) sobre todos los
 * expedientes. JP y empresa se resuelven contra las tablas vivas (`modBusquedaVivo.bas:362-388`,
 * `BV_Ejecutar`). Solo lee.
 */

const collator = new Intl.Collator("es");

/** Sin repetidos (sin distinguir mayúsculas, como el `Dictionary` de `BV_AddOpcion`), conservando el primero. */
const sinRepetidos = (valores: string[]) => {
  const vistos = new Set<string>();
  return valores.filter((v) => {
    const clave = v.toLowerCase();
    if (!v || vistos.has(clave)) return false;
    vistos.add(clave);
    return true;
  });
};

/** El nombre de un suministrador: `IIf(Nemotecnico Is Null Or Nemotecnico = '', Nombre, Nemotecnico)`. */
const NOMBRE_SUMINISTRADOR = sql`coalesce(nullif(s.nemotecnico, ''), s.nombre)`;

/** Los criterios del legacy que se resuelven en SQL (el estado, que es calculado, va después). */
function condiciones(c: CriteriosTecnicos): RawBuilder<SqlBool> {
  const cond: RawBuilder<SqlBool>[] = [...condicionesPalabraClave(c.q)];
  // `m_ExpC.CodExp <> p_ExpBusqueda.CodExp` (`FUNCIONES UTILES.bas:1120-1124`): igual, sin mayúsculas.
  if (c.codexp) cond.push(sql<SqlBool>`lower(e.codexp) = lower(${c.codexp})`);
  // `BV_Ejecutar`: `EsJefeProyecto = 'Sí' AND UJ.Nombre = [pJP]` (`modBusquedaVivo.bas:200-207`).
  if (c.miembro) {
    cond.push(sql<SqlBool>`EXISTS (
      SELECT 1 FROM expedientes_legacy.tbexpedientesresponsables r
      JOIN ${PERSONAS} u ON u.id = r.idusuario
      WHERE r.idexpediente = e.idexpediente
        AND lower(r.esjefeproyecto) = 'sí' AND lower(u.nombre) = lower(${c.miembro}))`);
  }
  // `BV_Ejecutar`: la cadena se parte por «|» y cada elemento debe ser un contratista principal raíz
  // del expediente (`BV_SqlContratista`, `modBusquedaVivo.bas:126-138` y `:181-191`).
  if (c.empresa) {
    const elementos = sinRepetidos(c.empresa.split("|").map((x) => x.toLowerCase()));
    for (const elemento of elementos) {
      cond.push(sql<SqlBool>`EXISTS (
        SELECT 1 FROM expedientes_legacy.tbexpedientessuministradores x
        JOIN expedientes_legacy.tbsuministradores s ON s.idsuministrador = x.idsuministrador
        WHERE x.idexpediente = e.idexpediente
          AND x.idpadre IS NULL AND lower(x.contratistaprincipal) = 'sí'
          AND lower(${NOMBRE_SUMINISTRADOR}) = ${elemento})`);
    }
  }
  return cond.length ? sql<SqlBool>`${sql.join(cond, sql` AND `)}` : sql<SqlBool>`true`;
}

type FilaBd = {
  id: number;
  tipo: FilaTecnica["tipo"];
  codexp: string | null;
  titulo: string;
  fechainiciocontrato: string | null;
  fechafincontrato: string | null;
  fechafingarantia: string | null;
  aplicaestado: string | null;
  fechapreoferta: string | null;
  fechaoferta: string | null;
  fechaadjudicacion: string | null;
  fechadesestimada: string | null;
  fechaperdida: string | null;
  fechafirmacontrato: string | null;
  fechacertificacion: string | null;
  garantiameses: string | number | null;
};

/** `ESTADOCalculadoTexto`: el título, o `null` si el cálculo falla (el legacy deja la celda vacía). */
function estadoDe(f: FilaBd, hoy: string): string | null {
  try {
    return estadoTexto(estadoCalculado(f, hoy));
  } catch (error) {
    if (error instanceof ErrorEstadoLegacy) return null;
    throw error;
  }
}

export function registrarBusquedaTecnica(
  app: FastifyInstance,
  db: Kysely<Database>,
  ahora: () => Date,
): void {
  /** Los expedientes que cumplen los criterios, por id y sin tope, con su estado calculado. */
  const buscar = async (c: CriteriosTecnicos): Promise<FilaTecnica[]> => {
    const hoy = hoyEnMadrid(ahora());
    const { rows } = await app.observability.measureBlock("busqueda_tecnica.query", () =>
      sql<FilaBd>`
        SELECT e.idexpediente AS id, ${TIPO_NODO} AS tipo, e.codexp, coalesce(e.titulo, '') AS titulo,
               ${dia(sql`e.fechainiciocontrato`)} AS fechainiciocontrato,
               ${dia(sql`e.fechafincontrato`)} AS fechafincontrato,
               ${dia(sql`e.fechafingarantia`)} AS fechafingarantia,
               e.aplicaestado, ${dia(sql`e.fechapreoferta`)} AS fechapreoferta,
               ${dia(sql`e.fechaoferta`)} AS fechaoferta,
               ${dia(sql`e.fechaadjudicacion`)} AS fechaadjudicacion,
               ${dia(sql`e.fechadesestimada`)} AS fechadesestimada,
               ${dia(sql`e.fechaperdida`)} AS fechaperdida,
               ${dia(sql`e.fechafirmacontrato`)} AS fechafirmacontrato,
               ${dia(sql`e.fechacertificacion`)} AS fechacertificacion, e.garantiameses
        FROM expedientes_legacy.tbexpedientes e
        WHERE ${condiciones(c)}
        ORDER BY e.idexpediente`.execute(db),
    );
    // `m_ExpC.ESTADOCalculadoTexto <> p_ExpBusqueda.ESTADO` (`FUNCIONES UTILES.bas:1115-1119`).
    const estado = c.estado?.toLowerCase();
    const filas: FilaTecnica[] = [];
    for (const f of rows) {
      const calculado = estadoDe(f, hoy);
      if (estado !== undefined && calculado?.toLowerCase() !== estado) continue;
      filas.push({
        id: f.id,
        tipo: f.tipo,
        codExp: f.codexp,
        titulo: f.titulo,
        inicio: f.fechainiciocontrato,
        fin: f.fechafincontrato,
        finGarantia: f.fechafingarantia,
        estado: calculado,
      });
    }
    return filas;
  };

  app.get("/api/expedientes/tecnica", async (request, reply): Promise<ResultadoTecnico> => {
    const parsed = criteriosTecnicosSchema.safeParse(request.query);
    if (!parsed.success) return reply.code(400).send({ error: errorDeConsulta(parsed.error) });
    return { filas: await buscar(parsed.data) };
  });

  // Los combos del formulario: `RellenarComboEstado` y `BusquedaVivo_RellenarCombo` (CodExp, JP,
  // Contratista), leídos de las tablas vivas (`modBusquedaVivo.bas:56-82` y `:395-517`).
  app.get("/api/expedientes/tecnica/opciones", async (): Promise<OpcionesTecnicas> => {
    const texto = async (consulta: RawBuilder<unknown>) =>
      (await sql<{ v: string | null }>`${consulta}`.execute(db)).rows.map((r) => r.v?.trim() ?? "");
    const [codigos, miembros, cadenas] = await Promise.all([
      // `ORDER BY E.IDExpediente`, sin reordenar.
      texto(sql`SELECT e.codexp AS v FROM expedientes_legacy.tbexpedientes e
        ORDER BY e.idexpediente`),
      // Solo en la lista se excluyen los genéricos de AGEDYS (`modBusquedaVivo.bas:50-51`); el criterio sí los incluye.
      texto(sql`SELECT u.nombre AS v
        FROM expedientes_legacy.tbexpedientes e
        JOIN expedientes_legacy.tbexpedientesresponsables r ON r.idexpediente = e.idexpediente
        JOIN ${PERSONAS} u ON u.id = r.idusuario
        WHERE lower(coalesce(e.agedysgenerico, '')) <> 'sí' AND lower(r.esjefeproyecto) = 'sí'`),
      // La cadena de contratistas principales raíz de cada expediente, como `GetCadenaJerarquica`:
      // por nemotécnico y nombre, unidos con «|» y sin los elementos vacíos.
      texto(sql`SELECT string_agg(t.v, '|' ORDER BY t.ord) AS v
        FROM (SELECT x.idexpediente,
                     coalesce(nullif(s.nemotecnico, ''), s.nombre, '') AS v,
                     row_number() OVER (PARTITION BY x.idexpediente
                       ORDER BY ${plegar(sql`s.nemotecnico`)} NULLS FIRST,
                                ${plegar(sql`s.nombre`)} NULLS FIRST,
                                x.idexpedientesuministrador) AS ord
              FROM expedientes_legacy.tbexpedientessuministradores x
              JOIN expedientes_legacy.tbsuministradores s ON s.idsuministrador = x.idsuministrador
              JOIN expedientes_legacy.tbexpedientes e ON e.idexpediente = x.idexpediente
              WHERE x.idpadre IS NULL AND lower(x.contratistaprincipal) = 'sí') t
        WHERE t.v <> ''
        GROUP BY t.idexpediente`),
    ]);
    return {
      estados: [...ESTADOS_TITULO],
      codigos: sinRepetidos(codigos),
      miembros: sinRepetidos(miembros).sort(collator.compare),
      empresas: sinRepetidos(cadenas).sort(collator.compare),
    };
  });

  // «Exportar» del legacy: `FormEleccionTipoConsulta` sobre la lista filtrada (Consulta Completa o Simple).
  app.get("/api/expedientes/tecnica/exportar.xlsx", async (request, reply) => {
    const parsed = exportarTecnicaSchema.safeParse(request.query);
    if (!parsed.success) return reply.code(400).send({ error: errorDeConsulta(parsed.error) });
    const { consulta = "completa", ...criterios } = parsed.data;
    const informe = INFORMES[consulta];
    const filas = await buscar(criterios);
    if (filas.length > MAX_FILAS_EXPORTACION) {
      return reply.code(400).send({ error: errorDeTope(filas.length, "expedientes") });
    }
    const ids = filas.map((f) => f.id);
    const { rows } = await app.observability.measureBlock("export.busqueda_tecnica_query", () =>
      sql<Record<string, string | number | null>>`
        SELECT ${informe.select}
        FROM ${DESDE_EXPEDIENTE_ENTIDADES}
        WHERE e.idexpediente = ANY(${ids}::int[])
        ORDER BY e.idexpediente`.execute(db),
    );
    // La columna «Estado» del informe es el estado calculado, el mismo que la lista.
    const estados = new Map(filas.map((f) => [f.id, f.estado]));
    for (const fila of rows) {
      fila[`c${informe.indiceEstado}`] = estados.get(Number(fila.id_fila)) ?? null;
    }
    const hoy = hoyEnMadrid(ahora());
    app.observability.audit({
      action: "expediente.export_xlsx",
      outcome: "success",
      resource: { type: "busqueda_tecnica_export", id: hoy },
      message: "Technical search exported to Excel",
      details: { row_count: rows.length },
    });
    return responderXlsx(
      reply,
      rows,
      `busqueda-simplificada-${hoy.replaceAll("-", "")}.xlsx`,
      informe.libro,
    );
  });
}
