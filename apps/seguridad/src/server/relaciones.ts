import type { PuertoAlmacenAnexos } from "@dys/almacen-ficheros";
import { errorDeTope, type LibroXlsx, MAX_FILAS_EXPORTACION, responderXlsx } from "@dys/excel";
import type { FastifyInstance } from "fastify";
import { type Kysely, type RawBuilder, type SqlBool, sql } from "kysely";
import type { AdjuntoFicha } from "../shared/ficha.js";
import {
  type ConsultaRelaciones,
  consultaRelacionesSchema,
  type DetalleRelaciones,
  type FilaRegistroRelacionado,
  paramsRelacionRegistroSchema,
  type RelacionDetalleItem,
  type RespuestaRelaciones,
} from "../shared/relaciones.js";
import { type DefinicionTipo, obtenerTipo, TIPOS_CERTIFICADOS } from "../shared/tipos.js";
import { contiene, dia, errorDeConsulta, fechaMostrada, SIN_BD } from "./buscador.js";
import type { Database } from "./db.js";
import { fechaHoyArchivo } from "./exportar.js";

const LIBRO_RELACIONES: LibroXlsx = {
  hoja: "Registros relacionados",
  columnas: [
    { cabecera: "IDRegistro", tipo: "numero", ancho: 14 },
    { cabecera: "IDTipoRegistro", tipo: "numero", ancho: 16 },
    { cabecera: "Tipo", tipo: "texto", ancho: 36 },
    { cabecera: "Asunto", tipo: "texto", ancho: 56 },
    { cabecera: "Fecha", tipo: "fecha", ancho: 14 },
    { cabecera: "TdE", tipo: "texto", ancho: 8 },
    { cabecera: "TME", tipo: "texto", ancho: 8 },
    { cabecera: "TSOL", tipo: "texto", ancho: 8 },
    { cabecera: "TIS", tipo: "texto", ancho: 8 },
  ],
};

/** The relations of one record also tell which of the two is the origin. */
const LIBRO_RELACIONES_REGISTRO: LibroXlsx = {
  ...LIBRO_RELACIONES,
  columnas: [...LIBRO_RELACIONES.columnas, { cabecera: "Origen", tipo: "texto", ancho: 44 }],
};

function refColumna(aliasTabla: string, columna: string): RawBuilder<unknown> {
  return sql`${sql.raw(aliasTabla)}.${sql.ref(columna)}`;
}

function tablaLegacy(tipo: DefinicionTipo): RawBuilder<unknown> {
  return sql.table(`seguridad_legacy.${tipo.tabla}`);
}

function palabrasDe(texto: string | undefined): string[] {
  return (texto ?? "").split(/\s+/).filter(Boolean).slice(0, 10);
}

function tiposActivos(consulta: ConsultaRelaciones): readonly DefinicionTipo[] {
  if (consulta.tipo !== undefined) {
    const tipo = obtenerTipo(consulta.tipo);
    if (!tipo) throw new Error(`Tipo fuera de lista blanca: ${consulta.tipo}`);
    return [tipo];
  }
  return TIPOS_CERTIFICADOS;
}

/** Builds WHERE predicates for a certified type on the related records overview. */
function construirCondicionesRelacion(
  tipo: DefinicionTipo,
  consulta: ConsultaRelaciones,
): RawBuilder<SqlBool>[] {
  const condiciones: RawBuilder<SqlBool>[] = [];
  const colPk = refColumna("r", tipo.pk);
  const colAsunto = refColumna("r", tipo.asunto);
  const colNotas = refColumna("r", tipo.notas);

  for (const palabra of palabrasDe(consulta.q)) {
    const idCandidato = /^#?([1-9]\d*)$/.exec(palabra);
    const idNum = idCandidato?.[1] ? Number(idCandidato[1]) : null;
    if (idNum !== null && Number.isSafeInteger(idNum) && idNum <= 2_147_483_647) {
      condiciones.push(
        sql<SqlBool>`(${colPk} = ${idNum} OR ${contiene(colAsunto, palabra)} OR ${contiene(colNotas, palabra)})`,
      );
    } else {
      condiciones.push(
        sql<SqlBool>`(${contiene(colAsunto, palabra)} OR ${contiene(colNotas, palabra)})`,
      );
    }
  }

  if (consulta.tde) condiciones.push(sql<SqlBool>`lower(coalesce(r.juridicatde, '')) = 'sí'`);
  if (consulta.tme) condiciones.push(sql<SqlBool>`lower(coalesce(r.juridicatme, '')) = 'sí'`);
  if (consulta.tsol) condiciones.push(sql<SqlBool>`lower(coalesce(r.juridicatsol, '')) = 'sí'`);
  if (consulta.tis) condiciones.push(sql<SqlBool>`lower(coalesce(r.juridicatis, '')) = 'sí'`);

  return condiciones;
}

/** Distinct `(id_tipo, id)` pairs participating in either side of `tb0registrosrelacionados`. */
function cteParticipantes(): RawBuilder<unknown> {
  return sql`SELECT idtiporegistroarelacionar::int AS id_tipo, idregistroarelacionar::int AS id
      FROM seguridad_legacy.tb0registrosrelacionados
      WHERE idtiporegistroarelacionar IS NOT NULL AND idregistroarelacionar IS NOT NULL
      UNION
      SELECT idtiporegistrorelacionado::int AS id_tipo, idregistrorelacionado::int AS id
      FROM seguridad_legacy.tb0registrosrelacionados
      WHERE idtiporegistrorelacionado IS NOT NULL AND idregistrorelacionado IS NOT NULL`;
}

function construirUnionRelacionados(consulta: ConsultaRelaciones): RawBuilder<unknown> {
  const ramas = tiposActivos(consulta).map((tipo) => {
    const colPk = refColumna("r", tipo.pk);
    const colAsunto = refColumna("r", tipo.asunto);
    const condiciones = construirCondicionesRelacion(tipo, consulta);
    const donde = condiciones.length ? sql`WHERE ${sql.join(condiciones, sql` AND `)}` : sql``;

    return sql`SELECT
        ${colPk}::int AS id,
        ${tipo.id}::int AS id_tipo,
        ${tipo.nombre}::text AS tipo,
        ${tipo.alias}::text AS tipo_alias,
        coalesce(${colAsunto}, '') AS asunto,
        ${dia(fechaMostrada(tipo))} AS fecha,
        r.juridicatde, r.juridicatme, r.juridicatsol, r.juridicatis,
        (lower(coalesce(r.juridicatde, '')) = 'sí') AS j_tde,
        (lower(coalesce(r.juridicatme, '')) = 'sí') AS j_tme,
        (lower(coalesce(r.juridicatsol, '')) = 'sí') AS j_tsol,
        (lower(coalesce(r.juridicatis, '')) = 'sí') AS j_tis
      FROM ${tablaLegacy(tipo)} r
      INNER JOIN participantes part
        ON part.id_tipo = ${tipo.id} AND part.id = ${colPk}
      ${donde}`;
  });

  return sql.join(ramas, sql` UNION ALL `);
}

/** Builds the total count query for records participating in `tb0registrosrelacionados`. */
export function construirConsultaConteoRelaciones(
  consulta: ConsultaRelaciones,
): RawBuilder<{ total: number }> {
  const ramas = tiposActivos(consulta).map((tipo) => {
    const colPk = refColumna("r", tipo.pk);
    const condiciones = construirCondicionesRelacion(tipo, consulta);
    const donde = condiciones.length ? sql`WHERE ${sql.join(condiciones, sql` AND `)}` : sql``;

    return sql`SELECT count(*)::int AS n
      FROM ${tablaLegacy(tipo)} r
      INNER JOIN participantes part
        ON part.id_tipo = ${tipo.id} AND part.id = ${colPk}
      ${donde}`;
  });

  return sql<{ total: number }>`WITH participantes AS (${cteParticipantes()})
    SELECT coalesce(sum(n), 0)::int AS total
    FROM (${sql.join(ramas, sql` UNION ALL `)}) conteo`;
}

type FilaRelacionesDb = {
  id: number;
  id_tipo: number;
  tipo: string;
  tipo_alias: string;
  asunto: string;
  fecha: string | null;
  j_tde: boolean;
  j_tme: boolean;
  j_tsol: boolean;
  j_tis: boolean;
  relaciones_count: number;
  adjuntos_count: number;
};

/** Builds the paginated master list of records that participate in at least one relation. */
export function construirConsultaRelaciones(
  consulta: ConsultaRelaciones,
): RawBuilder<FilaRelacionesDb> {
  const union = construirUnionRelacionados(consulta);
  const offset = (consulta.pagina - 1) * consulta.porPagina;

  return sql<FilaRelacionesDb>`WITH participantes AS (${cteParticipantes()}),
    unificados AS (${union}),
    pagina AS (
      SELECT * FROM unificados u
      ORDER BY u.tipo_alias ASC, u.id_tipo ASC, u.id ASC
      LIMIT ${consulta.porPagina} OFFSET ${offset}
    )
    SELECT
      p.id,
      p.id_tipo,
      p.tipo,
      p.tipo_alias,
      p.asunto,
      p.fecha,
      p.j_tde,
      p.j_tme,
      p.j_tsol,
      p.j_tis,
      (SELECT count(*)::int FROM seguridad_legacy.tb0registrosrelacionados rel
        WHERE (rel.idtiporegistroarelacionar = p.id_tipo AND rel.idregistroarelacionar = p.id)
           OR (rel.idtiporegistrorelacionado = p.id_tipo AND rel.idregistrorelacionado = p.id)) AS relaciones_count,
      (SELECT count(*)::int FROM seguridad_legacy.tb0adjuntos a
        WHERE a.idtiporegistro = p.id_tipo AND a.idregistro = p.id) AS adjuntos_count
    FROM pagina p
    ORDER BY p.tipo_alias ASC, p.id_tipo ASC, p.id ASC`;
}

export type FilaExportacionRelacion = {
  c0: number;
  c1: number;
  c2: string;
  c3: string;
  c4: string | null;
  c5: string | null;
  c6: string | null;
  c7: string | null;
  c8: string | null;
};

/** Builds the 9-column Excel export query (`IDRegistro`..`TIS`) for the master list. */
export function construirConsultaExportacionRelaciones(
  consulta: ConsultaRelaciones,
  limite: number,
): RawBuilder<FilaExportacionRelacion> {
  const union = construirUnionRelacionados(consulta);

  return sql<FilaExportacionRelacion>`WITH participantes AS (${cteParticipantes()}),
    unificados AS (${union})
    SELECT
      u.id AS c0,
      u.id_tipo AS c1,
      u.tipo_alias AS c2,
      u.asunto AS c3,
      u.fecha AS c4,
      u.juridicatde AS c5,
      u.juridicatme AS c6,
      u.juridicatsol AS c7,
      u.juridicatis AS c8
    FROM unificados u
    ORDER BY u.tipo_alias ASC, u.id_tipo ASC, u.id ASC
    LIMIT ${limite}`;
}

function mapearFila(f: FilaRelacionesDb): FilaRegistroRelacionado {
  return {
    id: f.id,
    idTipo: f.id_tipo,
    tipo: f.tipo,
    tipoAlias: f.tipo_alias,
    asunto: f.asunto,
    fecha: f.fecha,
    juridicas: {
      tde: Boolean(f.j_tde),
      tme: Boolean(f.j_tme),
      tsol: Boolean(f.j_tsol),
      tis: Boolean(f.j_tis),
    },
    relacionesCount: Number(f.relaciones_count),
    adjuntosCount: Number(f.adjuntos_count),
  };
}

/** The legal entities of a related record as they are stored, for Excel. */
type JuridicasGuardadas = Pick<FilaExportacionRelacion, "c5" | "c6" | "c7" | "c8">;

/**
 * Loads a record, its bidirectional related records (with full jurídicas), and its attachments; apart, the stored
 * jurídicas of each related record, by `idTipo:id`.
 */
async function cargarDetalleRelaciones(
  db: Kysely<Database>,
  tipo: DefinicionTipo,
  id: number,
  almacenDisponible: boolean,
): Promise<{ detalle: DetalleRelaciones; guardadas: Map<string, JuridicasGuardadas> } | null> {
  const { rows } = await sql<{
    id: number;
    asunto: string;
    fecha: string | null;
    j_tde: boolean;
    j_tme: boolean;
    j_tsol: boolean;
    j_tis: boolean;
  }>`SELECT
      ${refColumna("r", tipo.pk)}::int AS id,
      coalesce(${refColumna("r", tipo.asunto)}, '') AS asunto,
      ${dia(fechaMostrada(tipo))} AS fecha,
      (lower(coalesce(r.juridicatde, '')) = 'sí') AS j_tde,
      (lower(coalesce(r.juridicatme, '')) = 'sí') AS j_tme,
      (lower(coalesce(r.juridicatsol, '')) = 'sí') AS j_tsol,
      (lower(coalesce(r.juridicatis, '')) = 'sí') AS j_tis
    FROM ${tablaLegacy(tipo)} r
    WHERE ${refColumna("r", tipo.pk)} = ${id}
    LIMIT 1`.execute(db);

  const registro = rows[0];
  if (!registro) return null;

  const [relacionesRes, adjuntosRes] = await Promise.all([
    sql<{
      id_relacion: number;
      tipo_a: number | null;
      reg_a: number | null;
      tipo_b: number | null;
      reg_b: number | null;
    }>`SELECT
      idregistrorelacion::int AS id_relacion,
      idtiporegistroarelacionar::int AS tipo_a,
      idregistroarelacionar::int AS reg_a,
      idtiporegistrorelacionado::int AS tipo_b,
      idregistrorelacionado::int AS reg_b
    FROM seguridad_legacy.tb0registrosrelacionados
    WHERE (idtiporegistroarelacionar = ${tipo.id} AND idregistroarelacionar = ${id})
       OR (idtiporegistrorelacionado = ${tipo.id} AND idregistrorelacionado = ${id})
    ORDER BY idregistrorelacion ASC`.execute(db),
    sql<{
      id: number;
      nombre_local: string | null;
      nombre_almacen: string | null;
      fecha: string | null;
      encriptado: boolean;
    }>`SELECT
      idadjunto::int AS id,
      nullif(btrim(nombreadjuntolocal), '') AS nombre_local,
      nullif(btrim(nombreadjunto), '') AS nombre_almacen,
      ${dia(sql`fechaadjunto`)} AS fecha,
      (lower(coalesce(adjuntoencriptado, '')) = 'sí') AS encriptado
    FROM seguridad_legacy.tb0adjuntos
    WHERE idtiporegistro = ${tipo.id} AND idregistro = ${id}
    ORDER BY fechaadjunto DESC, idadjunto ASC`.execute(db),
  ]);

  const destinos = relacionesRes.rows
    .map((rel) => {
      const esOrigen = rel.tipo_a === tipo.id && rel.reg_a === id;
      const idTipoDestino = esOrigen ? rel.tipo_b : rel.tipo_a;
      const idRegistroDestino = esOrigen ? rel.reg_b : rel.reg_a;
      if (!idTipoDestino || !idRegistroDestino) return null;
      return {
        idRelacion: rel.id_relacion,
        idTipo: idTipoDestino,
        idRegistro: idRegistroDestino,
        direccion: (esOrigen ? "origen" : "destino") as "origen" | "destino",
      };
    })
    .filter((x): x is NonNullable<typeof x> => x !== null);

  const porTipoDestino = new Map<number, Set<number>>();
  for (const d of destinos) {
    if (!obtenerTipo(d.idTipo)) continue;
    const set = porTipoDestino.get(d.idTipo) ?? new Set<number>();
    set.add(d.idRegistro);
    porTipoDestino.set(d.idTipo, set);
  }

  const detallesDestino = new Map<
    string,
    {
      asunto: string | null;
      fecha: string | null;
      juridicas: { tde: boolean; tme: boolean; tsol: boolean; tis: boolean };
    }
  >();
  const guardadas = new Map<string, JuridicasGuardadas>();

  await Promise.all(
    [...porTipoDestino.entries()].map(async ([idTipoDest, ids]) => {
      const tipoDest = obtenerTipo(idTipoDest);
      if (!tipoDest || ids.size === 0) return;
      const { rows: destRows } = await sql<
        {
          id: number;
          asunto: string | null;
          fecha: string | null;
          j_tde: boolean;
          j_tme: boolean;
          j_tsol: boolean;
          j_tis: boolean;
        } & JuridicasGuardadas
      >`SELECT
        ${refColumna("r", tipoDest.pk)}::int AS id,
        nullif(btrim(${refColumna("r", tipoDest.asunto)}), '') AS asunto,
        ${dia(fechaMostrada(tipoDest))} AS fecha,
        r.juridicatde AS c5, r.juridicatme AS c6, r.juridicatsol AS c7, r.juridicatis AS c8,
        (lower(coalesce(r.juridicatde, '')) = 'sí') AS j_tde,
        (lower(coalesce(r.juridicatme, '')) = 'sí') AS j_tme,
        (lower(coalesce(r.juridicatsol, '')) = 'sí') AS j_tsol,
        (lower(coalesce(r.juridicatis, '')) = 'sí') AS j_tis
      FROM ${tablaLegacy(tipoDest)} r
      WHERE ${refColumna("r", tipoDest.pk)} = ANY(${[...ids]}::int[])`.execute(db);

      for (const r of destRows) {
        guardadas.set(`${idTipoDest}:${r.id}`, { c5: r.c5, c6: r.c6, c7: r.c7, c8: r.c8 });
        detallesDestino.set(`${idTipoDest}:${r.id}`, {
          asunto: r.asunto,
          fecha: r.fecha,
          juridicas: {
            tde: Boolean(r.j_tde),
            tme: Boolean(r.j_tme),
            tsol: Boolean(r.j_tsol),
            tis: Boolean(r.j_tis),
          },
        });
      }
    }),
  );

  const relacionados: RelacionDetalleItem[] = destinos.map((d) => {
    const tipoDest = obtenerTipo(d.idTipo);
    const detalle = detallesDestino.get(`${d.idTipo}:${d.idRegistro}`);
    return {
      idRelacion: d.idRelacion,
      idTipo: d.idTipo,
      tipo: tipoDest?.nombre ?? `Tipo #${d.idTipo}`,
      tipoAlias: tipoDest?.alias ?? `Tipo #${d.idTipo}`,
      idRegistro: d.idRegistro,
      asunto: detalle?.asunto ?? null,
      fecha: detalle?.fecha ?? null,
      juridicas: detalle?.juridicas ?? { tde: false, tme: false, tsol: false, tis: false },
      direccion: d.direccion,
    };
  });

  const adjuntos: AdjuntoFicha[] = adjuntosRes.rows.map((a) => ({
    id: a.id,
    nombreLocal: a.nombre_local,
    nombreAlmacen: a.nombre_almacen,
    fecha: a.fecha,
    encriptado: Boolean(a.encriptado),
  }));

  const detalle: DetalleRelaciones = {
    registro: {
      id: Number(registro.id),
      idTipo: tipo.id,
      tipo: tipo.nombre,
      tipoAlias: tipo.alias,
      asunto: String(registro.asunto ?? ""),
      fecha: registro.fecha,
      juridicas: {
        tde: Boolean(registro.j_tde),
        tme: Boolean(registro.j_tme),
        tsol: Boolean(registro.j_tsol),
        tis: Boolean(registro.j_tis),
      },
    },
    relacionados,
    adjuntos,
    almacenDisponible,
  };
  return { detalle, guardadas };
}

export function registrarRelaciones(
  app: FastifyInstance,
  db?: Kysely<Database>,
  almacen?: PuertoAlmacenAnexos,
  ahora: () => Date = () => new Date(),
): void {
  // SEG-014: Paginated master list of distinct records participating in `tb0registrosrelacionados`.
  app.get("/api/relaciones", async (request, reply): Promise<RespuestaRelaciones> => {
    const parsed = consultaRelacionesSchema.safeParse(request.query);
    if (!parsed.success) return reply.code(400).send({ error: errorDeConsulta(parsed.error) });
    if (!db) return reply.code(503).send({ error: SIN_BD });

    const consulta = parsed.data;
    const [conteo, pagina] = await Promise.all([
      construirConsultaConteoRelaciones(consulta).execute(db),
      construirConsultaRelaciones(consulta).execute(db),
    ]);

    return {
      filas: pagina.rows.map(mapearFila),
      total: Number(conteo.rows[0]?.total ?? 0),
      pagina: consulta.pagina,
      porPagina: consulta.porPagina,
    };
  });

  // SEG-014: 9-column Excel export of the filtered related records master list.
  app.get("/api/relaciones/exportar.xlsx", async (request, reply) => {
    const parsed = consultaRelacionesSchema.safeParse(request.query);
    if (!parsed.success) return reply.code(400).send({ error: errorDeConsulta(parsed.error) });
    if (!db) return reply.code(503).send({ error: SIN_BD });

    const consulta = parsed.data;
    const { rows: conteo } = await construirConsultaConteoRelaciones(consulta).execute(db);
    const total = Number(conteo[0]?.total ?? 0);
    if (total > MAX_FILAS_EXPORTACION) {
      return reply.code(400).send({ error: errorDeTope(total, "registros") });
    }

    const { rows } = await construirConsultaExportacionRelaciones(
      consulta,
      MAX_FILAS_EXPORTACION,
    ).execute(db);

    // D106: Audit log with IDs and counts only; never log search terms or personal data.
    app.observability.audit({
      action: "seguridad.relaciones.export_xlsx",
      outcome: "success",
      resource: {
        type: "relaciones_export",
        id: consulta.tipo !== undefined ? `tipo-${consulta.tipo}` : "todas",
      },
      message: "Seguridad related records overview exported to Excel",
      details: {
        tipo_id: consulta.tipo ?? null,
        row_count: rows.length,
      },
    });

    const hoy = fechaHoyArchivo(ahora());
    return responderXlsx(reply, rows, `registros-relacionados-${hoy}.xlsx`, LIBRO_RELACIONES);
  });

  // SEG-014: Bidirectional related records and attachments detail for a selected record.
  app.get<{ Params: { idTipo: string; id: string } }>(
    "/api/relaciones/:idTipo/:id",
    async (request, reply): Promise<DetalleRelaciones> => {
      const parsed = paramsRelacionRegistroSchema.safeParse(request.params);
      if (!parsed.success) return reply.code(400).send({ error: errorDeConsulta(parsed.error) });
      if (!db) return reply.code(503).send({ error: SIN_BD });

      const { idTipo, id } = parsed.data;
      const tipo = obtenerTipo(idTipo);
      if (!tipo) {
        return reply.code(400).send({ error: "El tipo de registro no existe en el catálogo." });
      }

      const cargado = await cargarDetalleRelaciones(db, tipo, id, almacen !== undefined);
      if (!cargado) {
        return reply.code(404).send({ error: "No se ha encontrado el registro." });
      }

      return cargado.detalle;
    },
  );

  // SEG-014: Excel export of all records related to a single selected record: the 9 columns and the origin.
  app.get<{ Params: { idTipo: string; id: string } }>(
    "/api/relaciones/:idTipo/:id/exportar.xlsx",
    async (request, reply) => {
      const parsed = paramsRelacionRegistroSchema.safeParse(request.params);
      if (!parsed.success) return reply.code(400).send({ error: errorDeConsulta(parsed.error) });
      if (!db) return reply.code(503).send({ error: SIN_BD });

      const { idTipo, id } = parsed.data;
      const tipo = obtenerTipo(idTipo);
      if (!tipo) {
        return reply.code(400).send({ error: "El tipo de registro no existe en el catálogo." });
      }

      const cargado = await cargarDetalleRelaciones(db, tipo, id, almacen !== undefined);
      if (!cargado) {
        return reply.code(404).send({ error: "No se ha encontrado el registro." });
      }

      const { detalle, guardadas } = cargado;
      if (detalle.relacionados.length > MAX_FILAS_EXPORTACION) {
        return reply
          .code(400)
          .send({ error: errorDeTope(detalle.relacionados.length, "registros relacionados") });
      }

      const filas = detalle.relacionados.map((rel) => ({
        c0: rel.idRegistro,
        c1: rel.idTipo,
        c2: rel.tipoAlias,
        c3: rel.asunto ?? "",
        c4: rel.fecha,
        ...guardadas.get(`${rel.idTipo}:${rel.idRegistro}`),
        c9:
          rel.direccion === "origen"
            ? `#${id} · ${tipo.alias}`
            : `#${rel.idRegistro} · ${rel.tipoAlias}`,
      }));

      // D106: Audit log with IDs and counts only.
      app.observability.audit({
        action: "seguridad.relaciones_detalle.export_xlsx",
        outcome: "success",
        resource: { type: "relacion_export", id: `${idTipo}-${id}` },
        message: "Seguridad record relations exported to Excel",
        details: {
          tipo_id: idTipo,
          registro_id: id,
          row_count: filas.length,
        },
      });

      const hoy = fechaHoyArchivo(ahora());
      return responderXlsx(
        reply,
        filas,
        `relacionados-${idTipo}-${id}-${hoy}.xlsx`,
        LIBRO_RELACIONES_REGISTRO,
      );
    },
  );
}
