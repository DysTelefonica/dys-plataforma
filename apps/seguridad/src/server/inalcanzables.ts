import { ErrorAlmacenAnexos, type PuertoAlmacenAnexos } from "@dys/almacen-ficheros";
import { errorDeTope, type LibroXlsx, MAX_FILAS_EXPORTACION, responderXlsx } from "@dys/excel";
import type { FastifyInstance } from "fastify";
import { type Kysely, type RawBuilder, sql } from "kysely";
import {
  type ElementoInalcanzable,
  ETIQUETA_MOTIVO_INALCANZABLE,
  type MotivoInalcanzable,
  type RespuestaInalcanzables,
} from "../shared/inalcanzables.js";
import { type DefinicionTipo, obtenerTipo } from "../shared/tipos.js";
import { dia, SIN_BD } from "./buscador.js";
import type { Database } from "./db.js";
import { fechaHoyArchivo } from "./exportar.js";

const SIN_ALMACEN = "El almacén de documentos no está disponible temporalmente.";
const ERROR_LECTURA_ALMACEN =
  "No se ha podido comprobar el almacén de documentos por un error de lectura.";
const CONCURRENCIA_COMPROBACION = 16;

/**
 * 9-column export for unreachable attachments.
 * Fixes the legacy col-2 overwrite and NEVER exposes server filesystem paths (`ANEXOS_FS_RAIZ`).
 */
const LIBRO_INALCANZABLES: LibroXlsx = {
  hoja: "Anexos inalcanzables",
  columnas: [
    { cabecera: "NombreTabla", tipo: "texto", ancho: 34 },
    { cabecera: "IDRegistro", tipo: "numero", ancho: 14 },
    { cabecera: "Tipo", tipo: "texto", ancho: 24 },
    { cabecera: "IDAdjunto", tipo: "numero", ancho: 14 },
    { cabecera: "NombreAdjuntoLocal", tipo: "texto", ancho: 38 },
    { cabecera: "CodigoAlmacen", tipo: "texto", ancho: 30 },
    { cabecera: "FechaAdjunto", tipo: "fecha", ancho: 14 },
    { cabecera: "Cifrado", tipo: "texto", ancho: 10 },
    { cabecera: "Motivo", tipo: "texto", ancho: 34 },
  ],
};

function refColumna(aliasTabla: string, columna: string): RawBuilder<unknown> {
  return sql`${sql.raw(aliasTabla)}.${sql.ref(columna)}`;
}

function tablaLegacy(tipo: DefinicionTipo): RawBuilder<unknown> {
  return sql.table(`seguridad_legacy.${tipo.tabla}`);
}

/** Candidate storage keys: raw DB value first, then Unicode NFC fallback for normalized mounts. */
function clavesConNfc(clave: string): string[] {
  const nfc = clave.normalize("NFC");
  return nfc !== clave ? [clave, nfc] : [clave];
}

type FilaAdjuntoDb = {
  id_adjunto: number;
  id_tipo: number;
  id_registro: number;
  nombre_local: string | null;
  nombre_almacen: string | null;
  fecha_adjunto: string | null;
  encriptado: boolean;
};

type EvaluacionFila =
  | { estado: "accesible" }
  | { estado: "inalcanzable"; motivo: MotivoInalcanzable; alcanzoAlmacen: boolean }
  | { estado: 503 }
  | { estado: 502; error: unknown };

async function evaluarAdjunto(
  almacen: PuertoAlmacenAnexos,
  nombreAlmacen: string | null,
): Promise<EvaluacionFila> {
  if (!nombreAlmacen) {
    return { estado: "inalcanzable", motivo: "sin-nombre", alcanzoAlmacen: false };
  }

  let tuvoClaveInvalida = false;
  let alcanzoAlmacen = false;
  for (const clave of clavesConNfc(nombreAlmacen)) {
    try {
      const existe = await almacen.existe(clave);
      alcanzoAlmacen = true;
      if (existe) return { estado: "accesible" };
    } catch (error) {
      if (error instanceof ErrorAlmacenAnexos) {
        if (error.causa === "raiz-inexistente") return { estado: 503 };
        if (error.causa === "error-lectura") return { estado: 502, error };
        if (error.causa === "clave-invalida") {
          tuvoClaveInvalida = true;
          continue;
        }
      }
      throw error;
    }
  }

  return {
    estado: "inalcanzable",
    motivo: tuvoClaveInvalida && !alcanzoAlmacen ? "clave-invalida" : "no-encontrado",
    alcanzoAlmacen,
  };
}

type ResultadoComprobacion =
  | { estado: 200; datos: RespuestaInalcanzables }
  | { estado: 503 }
  | { estado: 502; error: unknown };

/**
 * On-demand verification of every row in `seguridad_legacy.tb0adjuntos` against `almacen.existe`.
 * Fails closed on `raiz-inexistente` (503) and `error-lectura` (502); never misreports broken mounts.
 */
async function comprobarAnexosInalcanzables(
  db: Kysely<Database>,
  almacen: PuertoAlmacenAnexos,
  ahora: () => Date,
): Promise<ResultadoComprobacion> {
  const { rows } = await sql<FilaAdjuntoDb>`
    SELECT
      idadjunto::int AS id_adjunto,
      idtiporegistro::int AS id_tipo,
      idregistro::int AS id_registro,
      nullif(btrim(nombreadjuntolocal), '') AS nombre_local,
      nullif(btrim(nombreadjunto), '') AS nombre_almacen,
      ${dia(sql`fechaadjunto`)} AS fecha_adjunto,
      (lower(coalesce(adjuntoencriptado, '')) = 'sí') AS encriptado
    FROM seguridad_legacy.tb0adjuntos
    ORDER BY idtiporegistro ASC, idregistro ASC, idadjunto ASC`.execute(db);

  let indice = 0;
  let alcanzoAlmacen = false;
  let fallo: { estado: 503 } | { estado: 502; error: unknown } | null = null;
  const motivosPorIndice = new Array<MotivoInalcanzable | null>(rows.length).fill(null);

  const workerCount = Math.min(CONCURRENCIA_COMPROBACION, rows.length);
  const workers = Array.from({ length: workerCount }, async () => {
    while (!fallo) {
      const i = indice;
      indice += 1;
      if (i >= rows.length) break;
      const fila = rows[i];
      if (!fila) break;

      const evalFila = await evaluarAdjunto(almacen, fila.nombre_almacen);
      if (evalFila.estado === 503) {
        fallo = { estado: 503 };
        return;
      }
      if (evalFila.estado === 502) {
        fallo = { estado: 502, error: evalFila.error };
        return;
      }
      if (evalFila.estado === "accesible") {
        alcanzoAlmacen = true;
      } else {
        if (evalFila.alcanzoAlmacen) alcanzoAlmacen = true;
        motivosPorIndice[i] = evalFila.motivo;
      }
    }
  });

  await Promise.all(workers);
  if (fallo) return fallo;

  // Fail-closed root probe when no row reached storage (empty table or all null/invalid keys).
  if (!alcanzoAlmacen) {
    try {
      await almacen.existe("comprobacion-raiz");
    } catch (error) {
      if (error instanceof ErrorAlmacenAnexos) {
        if (error.causa === "raiz-inexistente") return { estado: 503 };
        if (error.causa === "error-lectura") return { estado: 502, error };
      } else {
        throw error;
      }
    }
  }

  const inalcanzablesCrudos: { fila: FilaAdjuntoDb; motivo: MotivoInalcanzable }[] = [];
  for (let i = 0; i < rows.length; i += 1) {
    const fila = rows[i];
    const motivo = motivosPorIndice[i];
    if (fila && motivo) inalcanzablesCrudos.push({ fila, motivo });
  }

  // Batch-enrich unreachable rows with parent `asunto` per certified type (gracefully handles orphans).
  const porTipo = new Map<number, Set<number>>();
  for (const { fila } of inalcanzablesCrudos) {
    if (!obtenerTipo(fila.id_tipo)) continue;
    const set = porTipo.get(fila.id_tipo) ?? new Set<number>();
    set.add(fila.id_registro);
    porTipo.set(fila.id_tipo, set);
  }

  const asuntosPorClave = new Map<string, string | null>();
  await Promise.all(
    [...porTipo.entries()].map(async ([idTipo, ids]) => {
      const tipoDef = obtenerTipo(idTipo);
      if (!tipoDef || ids.size === 0) return;
      const { rows: padres } = await sql<{ id: number; asunto: string | null }>`
        SELECT
          ${refColumna("r", tipoDef.pk)}::int AS id,
          nullif(btrim(${refColumna("r", tipoDef.asunto)}), '') AS asunto
        FROM ${tablaLegacy(tipoDef)} r
        WHERE ${refColumna("r", tipoDef.pk)} = ANY(${[...ids]}::int[])`.execute(db);
      for (const padre of padres) {
        asuntosPorClave.set(`${idTipo}:${padre.id}`, padre.asunto ?? "");
      }
    }),
  );

  const elementos: ElementoInalcanzable[] = inalcanzablesCrudos.map(({ fila, motivo }) => {
    const tipoDef = obtenerTipo(fila.id_tipo);
    const clavePadre = `${fila.id_tipo}:${fila.id_registro}`;
    const asunto =
      tipoDef && asuntosPorClave.has(clavePadre) ? (asuntosPorClave.get(clavePadre) ?? "") : null;
    return {
      idAdjunto: fila.id_adjunto,
      idTipo: fila.id_tipo,
      tipoAlias: tipoDef?.alias ?? `Tipo #${fila.id_tipo}`,
      tabla: tipoDef?.tabla ?? "desconocida",
      idRegistro: fila.id_registro,
      asunto,
      nombreLocal: fila.nombre_local,
      nombreAlmacen: fila.nombre_almacen,
      fechaAdjunto: fila.fecha_adjunto,
      encriptado: Boolean(fila.encriptado),
      motivo,
    };
  });

  const totalRevisados = rows.length;
  const totalInalcanzables = elementos.length;
  const totalAccesibles = totalRevisados - totalInalcanzables;

  return {
    estado: 200,
    datos: {
      comprobadoEn: ahora().toISOString(),
      totalRevisados,
      totalAccesibles,
      totalInalcanzables,
      elementos,
    },
  };
}

export function registrarInalcanzables(
  app: FastifyInstance,
  db?: Kysely<Database>,
  almacen?: PuertoAlmacenAnexos,
  ahora: () => Date = () => new Date(),
): void {
  // SEG-003: Strictly on-demand check of unreachable attachments. Never runs on login or mount.
  app.post("/api/anexos-inalcanzables/comprobar", async (request, reply) => {
    if (!db) return reply.code(503).send({ error: SIN_BD });
    if (!almacen) return reply.code(503).send({ error: SIN_ALMACEN });

    const resultado = await comprobarAnexosInalcanzables(db, almacen, ahora);
    if (resultado.estado === 503) return reply.code(503).send({ error: SIN_ALMACEN });
    if (resultado.estado === 502) {
      request.log.error(
        { err: resultado.error },
        "Failed to verify attachments in storage due to read error",
      );
      return reply.code(502).send({ error: ERROR_LECTURA_ALMACEN });
    }

    // D106: Audit log with aggregate counts only; never log filenames or server paths.
    app.observability.audit({
      action: "seguridad.anexos_inalcanzables.check",
      outcome: "success",
      resource: { type: "anexos_inalcanzables", id: "comprobacion" },
      message: "Seguridad unreachable attachments check completed",
      details: {
        total_revisados: resultado.datos.totalRevisados,
        total_accesibles: resultado.datos.totalAccesibles,
        total_inalcanzables: resultado.datos.totalInalcanzables,
      },
    });

    return resultado.datos;
  });

  // SEG-003: On-demand Excel export of unreachable attachments without exposing server paths.
  app.get("/api/anexos-inalcanzables/exportar.xlsx", async (request, reply) => {
    if (!db) return reply.code(503).send({ error: SIN_BD });
    if (!almacen) return reply.code(503).send({ error: SIN_ALMACEN });

    const resultado = await comprobarAnexosInalcanzables(db, almacen, ahora);
    if (resultado.estado === 503) return reply.code(503).send({ error: SIN_ALMACEN });
    if (resultado.estado === 502) {
      request.log.error(
        { err: resultado.error },
        "Failed to export unreachable attachments due to storage read error",
      );
      return reply.code(502).send({ error: ERROR_LECTURA_ALMACEN });
    }

    const { elementos, totalRevisados } = resultado.datos;
    if (elementos.length > MAX_FILAS_EXPORTACION) {
      return reply.code(400).send({ error: errorDeTope(elementos.length, "anexos inalcanzables") });
    }

    const filas = elementos.map((el) => ({
      c0: el.tabla,
      c1: el.idRegistro,
      c2: el.tipoAlias,
      c3: el.idAdjunto,
      c4: el.nombreLocal ?? "",
      c5: el.nombreAlmacen ?? "",
      c6: el.fechaAdjunto,
      c7: el.encriptado ? "Sí" : "No",
      c8: ETIQUETA_MOTIVO_INALCANZABLE[el.motivo],
    }));

    // D106: Audit log with counts only; never log filenames or server paths.
    app.observability.audit({
      action: "seguridad.anexos_inalcanzables.export_xlsx",
      outcome: "success",
      resource: { type: "anexos_inalcanzables_export", id: "comprobacion" },
      message: "Seguridad unreachable attachments exported to Excel",
      details: {
        total_revisados: totalRevisados,
        row_count: filas.length,
      },
    });

    const hoy = fechaHoyArchivo(ahora());
    return responderXlsx(reply, filas, `anexos-inalcanzables-${hoy}.xlsx`, LIBRO_INALCANZABLES);
  });
}
