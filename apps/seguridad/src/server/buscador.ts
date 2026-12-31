import type { PuertoAlmacenAnexos } from "@dys/almacen-ficheros";
import type { FastifyInstance } from "fastify";
import { type Kysely, type RawBuilder, type SqlBool, sql } from "kysely";
import type { ZodError } from "zod";
import {
  type AdjuntoResumen,
  type CampoValorResumen,
  type ConsultaRegistros,
  consultaRegistrosSchema,
  type FilaRegistro,
  type OrdenRegistros,
  paramsResumenRegistroSchema,
  paramsTipoSchema,
  type RelacionResumen,
  type RespuestaOpcionesTipo,
  type RespuestaRegistros,
  type RespuestaTipos,
  type ResumenRegistro,
  type TipoCatalogo,
  tieneCriteriosActivos,
} from "../shared/buscador.js";
import {
  type DefinicionTipo,
  IDS_TIPOS_CERTIFICADOS,
  obtenerCampoDeTipo,
  obtenerTipo,
  ofreceValoresUsados,
  TIPOS_CERTIFICADOS,
} from "../shared/tipos.js";
import type { Database } from "./db.js";

export const SIN_BD =
  "La consulta no está disponible temporalmente porque no hay conexión con la base de datos.";

const collator = new Intl.Collator("es");

/** Lowercase and accent-folded SQL expression preserving `ñ` (accent-insensitive matching). */
export const plegar = (texto: RawBuilder<unknown>) =>
  sql`translate(lower(${texto}), 'áàâäéèêëíìîïóòôöúùûü', 'aaaaeeeeiiiioooouuuu')`;

/** Accent- and case-insensitive substring match using `strpos` (no LIKE wildcard injection). */
export const contiene = (columna: RawBuilder<unknown>, valor: string) =>
  sql<SqlBool>`strpos(${plegar(sql`coalesce(${columna}, '')`)}, ${plegar(sql`${valor}::text`)}) > 0`;

export const dia = (columna: RawBuilder<unknown>) => sql`to_char(${columna}, 'YYYY-MM-DD')`;

/** Text without the blanks around it, also those that come with pasted text, as the query parameters arrive. */
const sinBlancos = (columna: RawBuilder<unknown>) =>
  sql`btrim(${columna}, ${" \t\r\n\u00a0"}::text)`;

/**
 * The date of a record (alias `r`) in lists, quick view and Excel files: the main one; when it is empty, the first of
 * the other dates of its type and, without any, the registration date.
 */
export function fechaMostrada(tipo: DefinicionTipo): RawBuilder<unknown> {
  const otras = tipo.campos.filter((c) => c.tipo === "fecha").map((c) => c.columna);
  const columnas = [tipo.fecha, ...otras, "fecharegistro"].map((c) => refColumna("r", c));
  return sql`coalesce(${sql.join(columnas)})`;
}

export const errorDeConsulta = (error: ZodError): string =>
  `Parámetros no válidos: ${[...new Set(error.issues.map((i) => i.path.join(".") || "consulta"))].join(", ")}.`;

function refColumna(aliasTabla: string, columna: string): RawBuilder<unknown> {
  return sql`${sql.raw(aliasTabla)}.${sql.ref(columna)}`;
}

function tablaLegacy(tipo: DefinicionTipo): RawBuilder<unknown> {
  return sql.table(`seguridad_legacy.${tipo.tabla}`);
}

function palabrasDe(texto: string | undefined): string[] {
  return (texto ?? "").split(/\s+/).filter(Boolean).slice(0, 10);
}

/** Builds WHERE predicates for a single certified record type. Every identifier comes from the static allowlist. */
export function construirCondicionesTipo(
  tipo: DefinicionTipo,
  consulta: ConsultaRegistros,
): RawBuilder<SqlBool>[] {
  const condiciones: RawBuilder<SqlBool>[] = [];
  const colPk = refColumna("r", tipo.pk);
  const colAsunto = refColumna("r", tipo.asunto);
  const colNotas = refColumna("r", tipo.notas);
  const colFecha = refColumna("r", tipo.fecha);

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

  for (const palabra of palabrasDe(consulta.asunto)) {
    condiciones.push(contiene(colAsunto, palabra));
  }

  for (const palabra of palabrasDe(consulta.notas)) {
    condiciones.push(contiene(colNotas, palabra));
  }

  // Half-open day bounds: NULL dates are excluded when a bound is set and included when neither is set.
  if (consulta.desde) {
    condiciones.push(sql<SqlBool>`${colFecha} >= ${consulta.desde}::date`);
  }
  if (consulta.hasta) {
    condiciones.push(sql<SqlBool>`${colFecha} < (${consulta.hasta}::date + 1)`);
  }

  // Jurídicas flags are varchar(2) 'Sí' and AND-combined when multiple are checked.
  if (consulta.tde) condiciones.push(sql<SqlBool>`lower(coalesce(r.juridicatde, '')) = 'sí'`);
  if (consulta.tme) condiciones.push(sql<SqlBool>`lower(coalesce(r.juridicatme, '')) = 'sí'`);
  if (consulta.tsol) condiciones.push(sql<SqlBool>`lower(coalesce(r.juridicatsol, '')) = 'sí'`);
  if (consulta.tis) condiciones.push(sql<SqlBool>`lower(coalesce(r.juridicatis, '')) = 'sí'`);

  if (consulta.tipo === tipo.id) {
    for (const [clave, valor] of Object.entries(consulta.campos)) {
      const esDesde = clave.endsWith("__desde");
      const esHasta = clave.endsWith("__hasta");
      const columna = esDesde || esHasta ? clave.slice(0, -7) : clave;
      const campo = obtenerCampoDeTipo(tipo, columna);
      if (!campo) {
        throw new Error(`Campo fuera de lista blanca: ${columna}`);
      }
      const colExtra = refColumna("r", campo.columna);
      if (campo.tipo === "fecha") {
        if (esDesde) {
          condiciones.push(sql<SqlBool>`${colExtra} >= ${valor}::date`);
        } else if (esHasta) {
          condiciones.push(sql<SqlBool>`${colExtra} < (${valor}::date + 1)`);
        } else {
          condiciones.push(
            sql<SqlBool>`(${colExtra} >= ${valor}::date AND ${colExtra} < (${valor}::date + 1))`,
          );
        }
      } else if (campo.tipo === "lista") {
        condiciones.push(
          sql<SqlBool>`${plegar(sinBlancos(colExtra))} = ${plegar(sql`${valor}::text`)}`,
        );
      } else {
        condiciones.push(contiene(colExtra, valor));
      }
    }
  }

  return condiciones;
}

function tiposActivos(consulta: ConsultaRegistros): readonly DefinicionTipo[] {
  if (consulta.tipo !== undefined) {
    const tipo = obtenerTipo(consulta.tipo);
    if (!tipo) throw new Error(`Tipo fuera de lista blanca: ${consulta.tipo}`);
    return [tipo];
  }
  return TIPOS_CERTIFICADOS;
}

function expresionOrden(orden: OrdenRegistros, prefijo: string): RawBuilder<unknown> {
  const p = sql.raw(prefijo);
  switch (orden) {
    case "fecha_desc":
      return sql`${p}.fecha_ord DESC NULLS LAST, ${p}.tipo_alias ASC, ${p}.id ASC`;
    case "fecha_asc":
      return sql`${p}.fecha_ord ASC NULLS LAST, ${p}.tipo_alias ASC, ${p}.id ASC`;
    case "asunto_asc":
      return sql`${plegar(sql`${p}.asunto`)} ASC, ${p}.tipo_alias ASC, ${p}.id ASC`;
    default:
      return sql`${p}.tipo_alias ASC, ${p}.id_tipo ASC, ${p}.id ASC`;
  }
}

function construirUnionRegistros(consulta: ConsultaRegistros): RawBuilder<unknown> {
  const ramas = tiposActivos(consulta).map((tipo) => {
    const colPk = refColumna("r", tipo.pk);
    const colAsunto = refColumna("r", tipo.asunto);
    const colFecha = fechaMostrada(tipo);
    const colSubtipo = tipo.subtipo ? sql`${refColumna("r", tipo.subtipo)}::text` : sql`NULL::text`;
    const condiciones = construirCondicionesTipo(tipo, consulta);
    const donde = condiciones.length ? sql`WHERE ${sql.join(condiciones, sql` AND `)}` : sql``;

    return sql`SELECT
        ${colPk}::int AS id,
        ${tipo.id}::int AS id_tipo,
        ${tipo.nombre}::text AS tipo,
        ${tipo.alias}::text AS tipo_alias,
        coalesce(${colAsunto}, '') AS asunto,
        ${dia(colFecha)} AS fecha,
        ${colFecha} AS fecha_ord,
        ${colSubtipo} AS subtipo,
        (lower(coalesce(r.juridicatde, '')) = 'sí') AS j_tde,
        (lower(coalesce(r.juridicatme, '')) = 'sí') AS j_tme,
        (lower(coalesce(r.juridicatsol, '')) = 'sí') AS j_tsol,
        (lower(coalesce(r.juridicatis, '')) = 'sí') AS j_tis
      FROM ${tablaLegacy(tipo)} r
      ${donde}`;
  });

  return sql.join(ramas, sql` UNION ALL `);
}

/** Builds the total count query sharing exact WHERE predicates with listing and Excel export. */
export function construirConsultaConteo(
  consulta: ConsultaRegistros,
): RawBuilder<{ total: number }> {
  const ramas = tiposActivos(consulta).map((tipo) => {
    const condiciones = construirCondicionesTipo(tipo, consulta);
    const donde = condiciones.length ? sql`WHERE ${sql.join(condiciones, sql` AND `)}` : sql``;
    return sql`SELECT count(*)::int AS n FROM ${tablaLegacy(tipo)} r ${donde}`;
  });

  return sql<{
    total: number;
  }>`SELECT coalesce(sum(n), 0)::int AS total FROM (${sql.join(ramas, sql` UNION ALL `)}) conteo`;
}

type FilaDb = {
  id: number;
  id_tipo: number;
  tipo: string;
  tipo_alias: string;
  asunto: string;
  fecha: string | null;
  subtipo: string | null;
  j_tde: boolean;
  j_tme: boolean;
  j_tsol: boolean;
  j_tis: boolean;
  adjuntos: number;
  relaciones: number;
};

/** Builds the paginated search query with per-row attachment and relation counts. */
export function construirConsultaRegistros(consulta: ConsultaRegistros): RawBuilder<FilaDb> {
  const union = construirUnionRegistros(consulta);
  const ordenInterno = expresionOrden(consulta.orden, "u");
  const ordenExterno = expresionOrden(consulta.orden, "p");
  const offset = (consulta.pagina - 1) * consulta.porPagina;

  return sql<FilaDb>`WITH unificados AS (${union}),
    pagina AS (
      SELECT * FROM unificados u
      ORDER BY ${ordenInterno}
      LIMIT ${consulta.porPagina} OFFSET ${offset}
    )
    SELECT
      p.id,
      p.id_tipo,
      p.tipo,
      p.tipo_alias,
      p.asunto,
      p.fecha,
      p.subtipo,
      p.j_tde,
      p.j_tme,
      p.j_tsol,
      p.j_tis,
      (SELECT count(*)::int FROM seguridad_legacy.tb0adjuntos a
        WHERE a.idtiporegistro = p.id_tipo AND a.idregistro = p.id) AS adjuntos,
      (SELECT count(*)::int FROM seguridad_legacy.tb0registrosrelacionados rel
        WHERE (rel.idtiporegistroarelacionar = p.id_tipo AND rel.idregistroarelacionar = p.id)
           OR (rel.idtiporegistrorelacionado = p.id_tipo AND rel.idregistrorelacionado = p.id)) AS relaciones
    FROM pagina p
    ORDER BY ${ordenExterno}`;
}

export type FilaExportacion = {
  c0: number;
  c1: number;
  c2: string;
  c3: string;
  c4: string | null;
};

/** Builds the export query (`c0..c4`: IDRegistro, IDTipoRegistro, Tipo, Asunto, Fecha). */
export function construirConsultaExportacion(
  consulta: ConsultaRegistros,
  limite: number,
): RawBuilder<FilaExportacion> {
  const union = construirUnionRegistros(consulta);
  const orden = expresionOrden(consulta.orden, "u");

  return sql<FilaExportacion>`WITH unificados AS (${union})
    SELECT
      u.id AS c0,
      u.id_tipo AS c1,
      u.tipo_alias AS c2,
      u.asunto AS c3,
      u.fecha AS c4
    FROM unificados u
    ORDER BY ${orden}
    LIMIT ${limite}`;
}

function mapearFila(f: FilaDb): FilaRegistro {
  return {
    id: f.id,
    idTipo: f.id_tipo,
    tipo: f.tipo,
    tipoAlias: f.tipo_alias,
    asunto: f.asunto,
    fecha: f.fecha,
    subtipo: f.subtipo,
    juridicas: {
      tde: Boolean(f.j_tde),
      tme: Boolean(f.j_tme),
      tsol: Boolean(f.j_tsol),
      tis: Boolean(f.j_tis),
    },
    adjuntos: Number(f.adjuntos),
    relaciones: Number(f.relaciones),
  };
}

/** The certified types, with the names stored in the catalogue. */
export async function leerTipos(db: Kysely<Database>): Promise<TipoCatalogo[]> {
  const { rows } = await sql<{
    idtiporegistro: number;
    tiporegistro: string;
    aliastiporegistro: string | null;
    descripcion: string | null;
  }>`SELECT idtiporegistro, tiporegistro, aliastiporegistro, "descripción" AS descripcion
      FROM seguridad_legacy.tb0tiporegistros
      WHERE idtiporegistro = ANY(${[...IDS_TIPOS_CERTIFICADOS]}::int[])
      ORDER BY idtiporegistro`.execute(db);

  const porId = new Map(rows.map((r) => [r.idtiporegistro, r]));
  return TIPOS_CERTIFICADOS.map((def) => {
    const bd = porId.get(def.id);
    return {
      id: def.id,
      nombre: bd?.tiporegistro?.trim() || def.nombre,
      alias: bd?.aliastiporegistro?.trim() || def.alias,
      descripcion: bd?.descripcion?.trim() || def.descripcion,
      subtipo: def.subtipo,
      campos: def.campos.map((c) => ({
        columna: c.columna,
        etiqueta: c.etiqueta,
        tipo: c.tipo,
        ...(c.opcionesEstaticas ? { opcionesEstaticas: [...c.opcionesEstaticas] } : {}),
      })),
    };
  });
}

export function registrarBuscador(
  app: FastifyInstance,
  db?: Kysely<Database>,
  almacen?: PuertoAlmacenAnexos,
): void {
  app.get("/api/tipos", async (_request, reply): Promise<RespuestaTipos> => {
    if (!db) return reply.code(503).send({ error: SIN_BD });

    return { tipos: await leerTipos(db) };
  });

  app.get("/api/tipos/:id/opciones", async (request, reply): Promise<RespuestaOpcionesTipo> => {
    const parsed = paramsTipoSchema.safeParse(request.params);
    if (!parsed.success) return reply.code(400).send({ error: errorDeConsulta(parsed.error) });
    if (!db) return reply.code(503).send({ error: SIN_BD });

    const tipo = obtenerTipo(parsed.data.id);
    if (!tipo)
      return reply.code(400).send({ error: "El tipo de registro no existe en el catálogo." });

    const listas = tipo.campos.filter(ofreceValoresUsados);
    const opciones: Record<string, string[]> = {};

    await Promise.all(
      listas.map(async (campo) => {
        const { rows } = await sql<{ valor: string }>`
          SELECT DISTINCT ${sinBlancos(sql.ref(campo.columna))} AS valor
          FROM ${tablaLegacy(tipo)}
          WHERE ${sinBlancos(sql.ref(campo.columna))} <> ''`.execute(db);

        const combinados = new Set<string>(campo.opcionesEstaticas ?? []);
        for (const row of rows) {
          if (row.valor) combinados.add(row.valor);
        }
        opciones[campo.columna] = [...combinados].sort(collator.compare);
      }),
    );

    return { idTipo: tipo.id, opciones };
  });

  app.get("/api/registros", async (request, reply): Promise<RespuestaRegistros> => {
    const parsed = consultaRegistrosSchema.safeParse(request.query);
    if (!parsed.success) return reply.code(400).send({ error: errorDeConsulta(parsed.error) });
    if (!db) return reply.code(503).send({ error: SIN_BD });

    const consulta = parsed.data;
    if (!tieneCriteriosActivos(consulta)) {
      return {
        filas: [],
        total: 0,
        pagina: 1,
        porPagina: consulta.porPagina,
        requiereFiltro: true,
      };
    }

    const [conteo, pagina] = await Promise.all([
      construirConsultaConteo(consulta).execute(db),
      construirConsultaRegistros(consulta).execute(db),
    ]);

    return {
      filas: pagina.rows.map(mapearFila),
      total: Number(conteo.rows[0]?.total ?? 0),
      pagina: consulta.pagina,
      porPagina: consulta.porPagina,
      requiereFiltro: false,
    };
  });

  app.get(
    "/api/registros/:idTipo/:id/resumen",
    async (request, reply): Promise<ResumenRegistro> => {
      const parsed = paramsResumenRegistroSchema.safeParse(request.params);
      if (!parsed.success) return reply.code(400).send({ error: errorDeConsulta(parsed.error) });
      if (!db) return reply.code(503).send({ error: SIN_BD });

      const { idTipo, id } = parsed.data;
      const tipo = obtenerTipo(idTipo);
      if (!tipo)
        return reply.code(400).send({ error: "El tipo de registro no existe en el catálogo." });

      const selectCamposExtra = tipo.campos.map((campo, idx) => {
        const col = refColumna("r", campo.columna);
        const expr = campo.tipo === "fecha" ? dia(col) : sql`nullif(btrim(${col}::text), '')`;
        return sql`${expr} AS ${sql.ref(`extra_${idx}`)}`;
      });

      const selectComunes = [
        sql`${refColumna("r", tipo.pk)}::int AS id`,
        sql`coalesce(${refColumna("r", tipo.asunto)}, '') AS asunto`,
        sql`${dia(fechaMostrada(tipo))} AS fecha`,
        sql`${dia(sql`r.fecharegistro`)} AS fecha_registro`,
        sql`nullif(btrim(r.usuarioregistra), '') AS usuario_registra`,
        sql`nullif(btrim(${refColumna("r", tipo.notas)}::text), '') AS notas`,
        tipo.subtipo
          ? sql`nullif(btrim(${refColumna("r", tipo.subtipo)}::text), '') AS subtipo`
          : sql`NULL::text AS subtipo`,
        sql`(lower(coalesce(r.juridicatde, '')) = 'sí') AS j_tde`,
        sql`(lower(coalesce(r.juridicatme, '')) = 'sí') AS j_tme`,
        sql`(lower(coalesce(r.juridicatsol, '')) = 'sí') AS j_tsol`,
        sql`(lower(coalesce(r.juridicatis, '')) = 'sí') AS j_tis`,
        ...selectCamposExtra,
      ];

      const { rows } = await sql<Record<string, unknown>>`
      SELECT ${sql.join(selectComunes, sql`, `)}
      FROM ${tablaLegacy(tipo)} r
      WHERE ${refColumna("r", tipo.pk)} = ${id}
      LIMIT 1`.execute(db);

      const registro = rows[0];
      if (!registro) return reply.code(404).send({ error: "No se ha encontrado el registro." });

      const [adjuntosRes, relacionesRes] = await Promise.all([
        sql<{
          id: number;
          nombre_local: string | null;
          nombre: string | null;
          fecha: string | null;
          encriptado: boolean;
        }>`SELECT
          idadjunto::int AS id,
          nullif(btrim(nombreadjuntolocal), '') AS nombre_local,
          nullif(btrim(nombreadjunto), '') AS nombre,
          ${dia(sql`fechaadjunto`)} AS fecha,
          (lower(coalesce(adjuntoencriptado, '')) = 'sí') AS encriptado
        FROM seguridad_legacy.tb0adjuntos
        WHERE idtiporegistro = ${tipo.id} AND idregistro = ${id}
        ORDER BY fechaadjunto DESC, idadjunto ASC`.execute(db),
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
      ]);

      const adjuntos: AdjuntoResumen[] = adjuntosRes.rows.map((a) => ({
        id: a.id,
        nombre: a.nombre_local ?? a.nombre ?? `Adjunto #${a.id}`,
        fecha: a.fecha,
        encriptado: Boolean(a.encriptado),
      }));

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

      // Batch-resolve related records grouped by certified type (static allowlist only).
      const porTipoDestino = new Map<number, Set<number>>();
      for (const d of destinos) {
        if (!obtenerTipo(d.idTipo)) continue;
        const set = porTipoDestino.get(d.idTipo) ?? new Set<number>();
        set.add(d.idRegistro);
        porTipoDestino.set(d.idTipo, set);
      }

      const detallesDestino = new Map<string, { asunto: string | null; fecha: string | null }>();
      await Promise.all(
        [...porTipoDestino.entries()].map(async ([idTipoDest, ids]) => {
          const tipoDest = obtenerTipo(idTipoDest);
          if (!tipoDest || ids.size === 0) return;
          const { rows: destRows } = await sql<{
            id: number;
            asunto: string | null;
            fecha: string | null;
          }>`SELECT
            ${refColumna("r", tipoDest.pk)}::int AS id,
            nullif(btrim(${refColumna("r", tipoDest.asunto)}), '') AS asunto,
            ${dia(fechaMostrada(tipoDest))} AS fecha
          FROM ${tablaLegacy(tipoDest)} r
          WHERE ${refColumna("r", tipoDest.pk)} = ANY(${[...ids]}::int[])`.execute(db);
          for (const r of destRows) {
            detallesDestino.set(`${idTipoDest}:${r.id}`, { asunto: r.asunto, fecha: r.fecha });
          }
        }),
      );

      const relaciones: RelacionResumen[] = destinos.map((d) => {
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
          direccion: d.direccion,
        };
      });

      const campos: CampoValorResumen[] = tipo.campos.map((campo, idx) => ({
        columna: campo.columna,
        etiqueta: campo.etiqueta,
        tipo: campo.tipo,
        valor: (registro[`extra_${idx}`] as string | null | undefined) ?? null,
      }));

      return {
        id: Number(registro.id),
        idTipo: tipo.id,
        tipo: tipo.nombre,
        tipoAlias: tipo.alias,
        asunto: String(registro.asunto ?? ""),
        fecha: (registro.fecha as string | null | undefined) ?? null,
        fechaRegistro: (registro.fecha_registro as string | null | undefined) ?? null,
        usuarioRegistra: (registro.usuario_registra as string | null | undefined) ?? null,
        notas: (registro.notas as string | null | undefined) ?? null,
        subtipo: (registro.subtipo as string | null | undefined) ?? null,
        juridicas: {
          tde: Boolean(registro.j_tde),
          tme: Boolean(registro.j_tme),
          tsol: Boolean(registro.j_tsol),
          tis: Boolean(registro.j_tis),
        },
        campos,
        adjuntos,
        relaciones,
        almacenDisponible: almacen !== undefined,
      };
    },
  );
}
