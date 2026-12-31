import type { PuertoAlmacenAnexos } from "@dys/almacen-ficheros";
import type { FastifyInstance } from "fastify";
import { type Kysely, type RawBuilder, sql } from "kysely";
import type { RegistroEditable } from "../shared/escritura.js";
import {
  type AdjuntoFicha,
  type CampoEspecifico,
  type DocumentoAyuda,
  type FichaRegistro,
  paramsFichaRegistroSchema,
  type RelacionFicha,
} from "../shared/ficha.js";
import { type DefinicionTipo, obtenerTipo } from "../shared/tipos.js";
import { dia, errorDeConsulta, fechaMostrada, SIN_BD } from "./buscador.js";
import type { Database } from "./db.js";

function refColumna(aliasTabla: string, columna: string): RawBuilder<unknown> {
  return sql`${sql.raw(aliasTabla)}.${sql.ref(columna)}`;
}

function tablaLegacy(tipo: DefinicionTipo): RawBuilder<unknown> {
  return sql.table(`seguridad_legacy.${tipo.tabla}`);
}

const marcada = (juridica: string) =>
  sql`(lower(coalesce(${sql.ref(`r.juridica${juridica}`)}, '')) <> 'no') AS ${sql.ref(`j_${juridica}`)}`;

/** The row as the edit form shows it: texts untouched, and an empty flag checked, as in the legacy form. */
async function leerFila(
  db: Kysely<Database>,
  tipo: DefinicionTipo,
  id: number,
): Promise<Record<string, unknown> | undefined> {
  const selectCamposExtra = tipo.campos.map((campo, idx) => {
    const col = refColumna("r", campo.columna);
    const expr = campo.tipo === "fecha" ? dia(col) : sql`nullif(${col}::text, '')`;
    return sql`${expr} AS ${sql.ref(`extra_${idx}`)}`;
  });

  const selectComunes = [
    sql`${refColumna("r", tipo.pk)}::int AS id`,
    sql`coalesce(${refColumna("r", tipo.asunto)}, '') AS asunto`,
    sql`${dia(refColumna("r", tipo.fecha))} AS fecha`,
    sql`${dia(sql`r.fecharegistro`)} AS fecha_registro`,
    sql`nullif(btrim(r.usuarioregistra), '') AS usuario_registra`,
    sql`nullif(${refColumna("r", tipo.notas)}::text, '') AS notas`,
    marcada("tde"),
    marcada("tme"),
    marcada("tsol"),
    marcada("tis"),
    ...selectCamposExtra,
  ];

  const { rows } = await sql<Record<string, unknown>>`
    SELECT ${sql.join(selectComunes, sql`, `)}
    FROM ${tablaLegacy(tipo)} r
    WHERE ${refColumna("r", tipo.pk)} = ${id}
    LIMIT 1`.execute(db);

  return rows[0];
}

const camposDe = (tipo: DefinicionTipo, registro: Record<string, unknown>): CampoEspecifico[] =>
  tipo.campos.map((campo, idx) => ({
    columna: campo.columna,
    etiqueta: campo.etiqueta,
    tipo: campo.tipo,
    valor: (registro[`extra_${idx}`] as string | null | undefined) ?? null,
  }));

const datosDe = (registro: Record<string, unknown>) => ({
  asunto: String(registro.asunto ?? ""),
  fecha: (registro.fecha as string | null | undefined) ?? null,
  notas: (registro.notas as string | null | undefined) ?? null,
  juridicas: {
    tde: Boolean(registro.j_tde),
    tme: Boolean(registro.j_tme),
    tsol: Boolean(registro.j_tsol),
    tis: Boolean(registro.j_tis),
  },
});

/** What an edit starts from. Lock the row first. */
export async function leerRegistroEditable(
  db: Kysely<Database>,
  tipo: DefinicionTipo,
  id: number,
): Promise<RegistroEditable | null> {
  const registro = await leerFila(db, tipo, id);
  return registro ? { ...datosDe(registro), camposEspecificos: camposDe(tipo, registro) } : null;
}

export async function cargarFichaRegistro(
  db: Kysely<Database>,
  tipo: DefinicionTipo,
  id: number,
  almacen?: PuertoAlmacenAnexos,
): Promise<FichaRegistro | null> {
  const registro = await leerFila(db, tipo, id);
  if (!registro) return null;

  const [tipoBdRes, adjuntosRes, relacionesRes] = await Promise.all([
    sql<{
      tiporegistro: string | null;
      aliastiporegistro: string | null;
      nombreformulario: string | null;
    }>`SELECT
      nullif(btrim(tiporegistro), '') AS tiporegistro,
      nullif(btrim(aliastiporegistro), '') AS aliastiporegistro,
      nullif(btrim(nombreformulario), '') AS nombreformulario
    FROM seguridad_legacy.tb0tiporegistros
    WHERE idtiporegistro = ${tipo.id}
    LIMIT 1`.execute(db),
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

  const tipoBd = tipoBdRes.rows[0];
  const formulariosLower = [
    ...new Set(
      [tipoBd?.nombreformulario, tipo.nombreFormulario]
        .filter((v): v is string => typeof v === "string" && v.trim() !== "")
        .map((v) => v.trim().toLowerCase()),
    ),
  ];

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

  const detallesDestino = new Map<string, { asunto: string | null; fecha: string | null }>();

  const [ayudaRes] = await Promise.all([
    formulariosLower.length > 0
      ? sql<{ formulario: string; archivo: string }>`
          SELECT
            btrim(nombreformulario) AS formulario,
            btrim(nombrearchivoayuda) AS archivo
          FROM seguridad_legacy.tb0herramientadocayuda
          WHERE lower(btrim(nombreformulario)) = ANY(${formulariosLower}::text[])
          ORDER BY nombrearchivoayuda ASC, nombreformulario ASC`.execute(db)
      : Promise.resolve({ rows: [] as { formulario: string; archivo: string }[] }),
    ...[...porTipoDestino.entries()].map(async ([idTipoDest, ids]) => {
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
  ]);

  const adjuntos: AdjuntoFicha[] = adjuntosRes.rows.map((a) => ({
    id: a.id,
    nombreLocal: a.nombre_local,
    nombreAlmacen: a.nombre_almacen,
    fecha: a.fecha,
    encriptado: Boolean(a.encriptado),
  }));

  const relaciones: RelacionFicha[] = destinos.map((d) => {
    const tipoDest = obtenerTipo(d.idTipo);
    const detalle = detallesDestino.get(`${d.idTipo}:${d.idRegistro}`);
    return {
      idRelacion: d.idRelacion,
      idTipo: d.idTipo,
      tipoAlias: tipoDest?.alias ?? `Tipo #${d.idTipo}`,
      idRegistro: d.idRegistro,
      asunto: detalle?.asunto ?? null,
      fecha: detalle?.fecha ?? null,
      direccion: d.direccion,
    };
  });

  // Deduplicate contextual help documents by filename (case-insensitive) across DB and canonical form names.
  const archivosVistos = new Set<string>();
  const documentosAyuda: DocumentoAyuda[] = [];
  for (const doc of ayudaRes.rows) {
    const clave = doc.archivo.toLowerCase();
    if (archivosVistos.has(clave)) continue;
    archivosVistos.add(clave);
    documentosAyuda.push({ formulario: doc.formulario, archivo: doc.archivo });
  }

  return {
    id: Number(registro.id),
    idTipo: tipo.id,
    tipoNombre: tipoBd?.tiporegistro ?? tipo.nombre,
    tipoAlias: tipoBd?.aliastiporegistro ?? tipo.alias,
    ...datosDe(registro),
    etiquetaFecha: tipo.etiquetaFecha,
    fechaRegistro: (registro.fecha_registro as string | null | undefined) ?? null,
    usuarioRegistra: (registro.usuario_registra as string | null | undefined) ?? null,
    camposEspecificos: camposDe(tipo, registro),
    adjuntos,
    relaciones,
    documentosAyuda,
    almacenDisponible: almacen !== undefined,
  };
}

export function registrarFicha(
  app: FastifyInstance,
  db?: Kysely<Database>,
  almacen?: PuertoAlmacenAnexos,
): void {
  // Read-only typed record detail for all 21 certified types + attachments, relations, and contextual help docs.
  app.get<{ Params: { idTipo: string; id: string } }>(
    "/api/registros/:idTipo/:id",
    async (request, reply): Promise<FichaRegistro> => {
      const parsed = paramsFichaRegistroSchema.safeParse(request.params);
      if (!parsed.success) return reply.code(400).send({ error: errorDeConsulta(parsed.error) });
      if (!db) return reply.code(503).send({ error: SIN_BD });

      const { idTipo, id } = parsed.data;
      const tipo = obtenerTipo(idTipo);
      if (!tipo) {
        return reply.code(400).send({ error: "El tipo de registro no existe en el catálogo." });
      }

      const ficha = await cargarFichaRegistro(db, tipo, id, almacen);
      if (!ficha) {
        return reply.code(404).send({ error: "No se ha encontrado el registro." });
      }

      return ficha;
    },
  );
}
