import type { FastifyInstance } from "fastify";
import { type Kysely, sql } from "kysely";
import type { Database } from "../../src/server/db.js";
import { ahoraEnMadrid } from "../../src/server/ultimo-cambio.js";
import type { Datos } from "./datos.js";
import type { Instantanea } from "./garantias.js";
import type { Lanzadera } from "./pases.js";

/*
 * Utilidades del recorrido de certificación: contexto, líneas PASA/FALLA, cliente de la API (`inject`
 * sobre la app real) y lecturas de las tablas legacy con las que se comprueba cada operación.
 * Aquí solo se LEE de `expedientes_legacy`: todas las escrituras pasan por la API.
 */

export type Informe = { total: number; pasan: number; omitidos: number };

export type Ctx = {
  db: Kysely<Database>;
  app: FastifyInstance;
  /** Quien firma los pases de esta ejecución. */
  lanzadera: Lanzadera;
  /** Cabecera con un pase nuevo de la persona que pide: dura 60 s, así que se firma uno por petición. */
  entrada: () => Record<string, string>;
  salida: (linea: string) => void;
  informe: Informe;
  /** `TbUsuariosAplicaciones.ID` de la persona que escribe (la que consta en TbUltimoCambio). */
  u0: number;
};

/** Lo mínimo para escribir una línea y contarla. */
export type Salida = Pick<Ctx, "salida" | "informe">;

/**
 * Lo que la ejecución escribe en tablas de OTRAS aplicaciones, anotado ANTES de cada escritura (así el `finally`
 * lo retira aunque la escritura o la ejecución se interrumpan a medias): los ids del rango alto reservado
 * (2.100.000.000 + n), los correos de la Lanzadera y la carpeta temporal de los anexos.
 */
export type Ajenos = {
  /** `idnoconformidad` de las No Conformidades creadas (código `CERT-…`). */
  nc: number[];
  /** `hpst_legacy.tbusuarios.id` de los usuarios de HPS creados (nombre = marca de la ejecución). */
  hps: number[];
  /** `condor_legacy.tbsolicitudes.idsolicitud` de las solicitudes de Condor creadas (código `CERT-…`). */
  condor: number[];
  /** Correos (`cert-…@telefonica.com`) de los usuarios técnicos que da de alta la API en la Lanzadera. */
  correos: string[];
  /** Carpeta temporal `cert-anexos-…` del almacén de anexos de la API, o `null` si aún no existe. */
  anexosRaiz: string | null;
  /** Último `n` repartido del rango alto de ids. */
  n: number;
};

/** El contexto con lo propio de una ejecución: datos elegidos, expedientes creados y la foto previa. */
export type Run = Ctx & {
  /** Lo que la ejecución ha escrito (o va a escribir) en otras aplicaciones. */
  ajenos: Ajenos;
  /** Solo en la base desechable de las pruebas: prueba también la matrícula automática `T-AUT-NNN`. */
  tAut: boolean;
  datos: Datos;
  /** Los expedientes que crea la ejecución (también los que luego elimina). */
  creados: number[];
  /** «CERT-<UTC>» en el título de todo lo que se crea. */
  marca: string;
  anio: number;
  antes: Instantanea;
};

/** Un paso que no se puede seguir (p. ej. el alta que da el id a los demás falló): corta el recorrido. */
export class Interrumpido extends Error {}

export type Fila = Record<string, unknown>;
export type Respuesta = { estado: number; cuerpo: unknown };

/** Imprime una línea PASA/FALLA y la cuenta. */
export function comprobar(
  ctx: Salida,
  seccion: string,
  nombre: string,
  ok: boolean,
  detalle?: string,
): boolean {
  ctx.informe.total++;
  if (ok) ctx.informe.pasan++;
  ctx.salida(
    `${ok ? "PASA " : "FALLA"} [${seccion}] ${nombre}${!ok && detalle ? ` — ${detalle}` : ""}`,
  );
  return ok;
}

/** Una comprobación que no se puede hacer en esta base (catálogo vacío): se dice, no cuenta. */
export function omitir(ctx: Salida, seccion: string, nombre: string, motivo: string): void {
  ctx.informe.omitidos++;
  ctx.salida(`OMITE [${seccion}] ${nombre} — ${motivo}`);
}

export const info = (ctx: Pick<Ctx, "salida">, texto: string) => ctx.salida(`INFO  ${texto}`);

const mostrar = (v: unknown): string => (typeof v === "string" ? `'${v}'` : JSON.stringify(v));

/** Diferencias entre lo guardado y lo esperado (solo los campos de `esperado`). */
export function diferencias(actual: Fila | undefined, esperado: Fila): string[] {
  if (!actual) return ["no existe la fila"];
  return Object.entries(esperado)
    .filter(([k, v]) => (actual[k] ?? null) !== v)
    .map(([k, v]) => `${k}: esperado ${mostrar(v)}, hay ${mostrar(actual[k] ?? null)}`);
}

export function comprobarFila(
  ctx: Salida,
  seccion: string,
  nombre: string,
  actual: Fila | undefined,
  esperado: Fila,
): boolean {
  const dif = diferencias(actual, esperado);
  return comprobar(ctx, seccion, nombre, dif.length === 0, dif.join("; "));
}

/** Compara estructuras (listas de filas) por su JSON. */
export function comprobarIgual(
  ctx: Salida,
  seccion: string,
  nombre: string,
  actual: unknown,
  esperado: unknown,
): boolean {
  const a = JSON.stringify(actual);
  const e = JSON.stringify(esperado);
  return comprobar(ctx, seccion, nombre, a === e, `esperado ${e}, hay ${a}`);
}

// ── Cliente de la API ────────────────────────────────────────────────────────────────────────────

export async function peticion(
  ctx: Pick<Ctx, "app" | "entrada">,
  metodo: "GET" | "POST" | "PUT" | "PATCH" | "DELETE",
  url: string,
  payload?: unknown,
): Promise<Respuesta> {
  const res = await ctx.app.inject({
    method: metodo,
    url,
    headers: ctx.entrada(),
    ...(payload === undefined ? {} : { payload: payload as object }),
  });
  let cuerpo: unknown = null;
  if (res.body) {
    try {
      cuerpo = res.json();
    } catch {
      cuerpo = res.body;
    }
  }
  return { estado: res.statusCode, cuerpo };
}

const textoError = (c: unknown): string =>
  typeof c === "object" && c !== null && "error" in c
    ? String((c as { error: unknown }).error)
    : "";

// ── Lecturas de las tablas legacy ────────────────────────────────────────────────────────────────

/** La fila de `tbexpedientes` como JSON (fechas `YYYY-MM-DDTHH:MM:SS`). */
export async function cabecera(db: Kysely<Database>, id: number): Promise<Fila | undefined> {
  const { rows } = await sql<{ f: Fila }>`SELECT to_jsonb(e) AS f
    FROM expedientes_legacy.tbexpedientes e WHERE idexpediente = ${id}`.execute(db);
  return rows[0]?.f;
}

/** Un día `YYYY-MM-DD` de una fecha guardada (o `null`). */
export const dia = (v: unknown): string | null => (typeof v === "string" ? v.slice(0, 10) : null);

/** `YYYY-MM-DD HH:MM:SS` de una fecha guardada como JSON (o `null`). */
export const instante = (v: unknown): string | null =>
  typeof v === "string" ? v.slice(0, 19).replace("T", " ") : null;

export async function filas(
  db: Kysely<Database>,
  consulta: ReturnType<typeof sql>,
): Promise<Fila[]> {
  return (await consulta.execute(db)).rows as Fila[];
}

export async function cuenta(
  db: Kysely<Database>,
  tabla: string,
  idExpediente: number,
): Promise<number> {
  const { rows } = await sql<{ n: number }>`SELECT count(*)::int AS n
    FROM ${sql.table(`expedientes_legacy.${tabla}`)} WHERE idexpediente = ${idExpediente}`.execute(
    db,
  );
  return rows[0]?.n ?? 0;
}

/** Los ids de una columna de una tabla hija, ordenados (para comparar conjuntos). */
export async function idsDe(
  db: Kysely<Database>,
  tabla: string,
  columna: string,
  idExpediente: number,
): Promise<number[]> {
  const { rows } = await sql<{ v: number }>`SELECT ${sql.ref(columna)} AS v
    FROM ${sql.table(`expedientes_legacy.${tabla}`)}
    WHERE idexpediente = ${idExpediente} ORDER BY ${sql.ref(columna)}`.execute(db);
  return rows.map((r) => r.v);
}

/** El identificador de la fila de relación (clave propia de la hija) de un elemento del expediente. */
export async function relacionDe(
  db: Kysely<Database>,
  tabla: string,
  clave: string,
  columna: string,
  idExpediente: number,
  valor: number,
): Promise<number> {
  const { rows } = await sql<{ id: number }>`SELECT ${sql.ref(clave)} AS id
    FROM ${sql.table(`expedientes_legacy.${tabla}`)}
    WHERE idexpediente = ${idExpediente} AND ${sql.ref(columna)} = ${valor}
    ORDER BY ${sql.ref(clave)} LIMIT 1`.execute(db);
  const id = rows[0]?.id;
  if (id === undefined) throw new Interrumpido(`No hay fila de ${tabla} para ${columna}=${valor}`);
  return id;
}

export type UltimoCambio = { id: number; idexpediente: number; fecha: string | null };

/** Las filas de TbUltimoCambio de la persona, por id (la web toca solo la primera, como el legacy). */
export async function ultimoCambioDe(ctx: Pick<Ctx, "db" | "u0">): Promise<UltimoCambio[]> {
  const { rows } = await sql<UltimoCambio>`SELECT id, idexpediente,
      to_char(fechacambio, 'YYYY-MM-DD HH24:MI:SS') AS fecha
    FROM expedientes_legacy.tbultimocambio WHERE idusuariocambio = ${ctx.u0} ORDER BY id`.execute(
    ctx.db,
  );
  return rows;
}

const ahora = () => ahoraEnMadrid(new Date());

/** Las columnas de creación y de último cambio de TbExpedientes. */
async function huellaCambio(ctx: Ctx, id: number | null) {
  if (id === null) return null;
  const c = await cabecera(ctx.db, id);
  return c
    ? {
        creada: instante(c.fechacreacion),
        usuarioCreacion: c.idusuariocreacion ?? null,
        ultimo: instante(c.fechaultimocambio),
        usuarioUltimo: c.idusuarioultimocambio ?? null,
      }
    : null;
}

export type Registro = "registra" | "no-registra" | "ignora";

/**
 * Ejecuta una operación de la API y comprueba su estado HTTP y, según `registro`, TbUltimoCambio
 * (ultimo-cambio.ts): «registra» = la persona queda en TbUltimoCambio apuntando al expediente, con la
 * fecha de la operación, y en TbExpedientes (FechaUltimoCambio e IDUsuarioUltimoCambio);
 * «no-registra» = nada de eso cambia (donde la web no lo registra a propósito o la operación no cambia nada).
 * Las fechas son de segundo: si el último cambio previo es del mismo expediente y del segundo en
 * curso, se espera al siguiente para que un cambio no registrado no se confunda con el anterior.
 */
export async function ejecutar(
  ctx: Ctx,
  seccion: string,
  nombre: string,
  expediente: number | null,
  llamada: () => Promise<Respuesta>,
  estadoEsperado: number,
  registro: Registro,
): Promise<Respuesta> {
  if (registro === "registra") {
    const previo = (await ultimoCambioDe(ctx))[0];
    while (previo && previo.idexpediente === expediente && (previo.fecha ?? "") >= ahora()) {
      await new Promise((r) => setTimeout(r, 50));
    }
  }
  const antesFilas = await ultimoCambioDe(ctx);
  const antesCab = await huellaCambio(ctx, expediente);
  const desde = ahora();
  const res = await llamada();
  const hasta = ahora();
  comprobar(
    ctx,
    seccion,
    `${nombre}: HTTP ${estadoEsperado}`,
    res.estado === estadoEsperado,
    `HTTP ${res.estado} ${textoError(res.cuerpo)}`.trim(),
  );
  if (registro === "ignora" || expediente === null) return res;

  const filasDespues = await ultimoCambioDe(ctx);
  const cabDespues = await huellaCambio(ctx, expediente);
  if (registro === "registra") {
    const fila = filasDespues[0];
    const enVentana = (f: string | null | undefined) => !!f && f >= desde && f <= hasta;
    const ok =
      fila?.idexpediente === expediente &&
      enVentana(fila?.fecha) &&
      enVentana(cabDespues?.ultimo) &&
      cabDespues?.usuarioUltimo === String(ctx.u0);
    comprobar(
      ctx,
      seccion,
      `${nombre}: TbUltimoCambio (persona ${ctx.u0} → expediente ${expediente}) y FechaUltimoCambio/IDUsuarioUltimoCambio`,
      ok,
      `filas ${JSON.stringify(filasDespues)}, cabecera ${JSON.stringify(cabDespues)}, ventana ${desde}..${hasta}`,
    );
  } else {
    comprobar(
      ctx,
      seccion,
      `${nombre}: no registra TbUltimoCambio ni FechaUltimoCambio`,
      JSON.stringify(filasDespues) === JSON.stringify(antesFilas) &&
        (cabDespues === null || JSON.stringify(cabDespues) === JSON.stringify(antesCab)),
      `antes ${JSON.stringify(antesFilas)} ${JSON.stringify(antesCab)}, después ${JSON.stringify(filasDespues)} ${JSON.stringify(cabDespues)}`,
    );
  }
  return res;
}

/**
 * Tras un alta: la creación queda en TbExpedientes (FechaCreacion, IDUsuarioCreacion, sin
 * FechaUltimoCambio) y en TbUltimoCambio (alta.test.ts: «un AM queda con … la creación del legacy»).
 */
export async function comprobarCreacion(
  ctx: Ctx,
  seccion: string,
  id: number,
  desde: string,
  hasta: string,
): Promise<void> {
  const c = await cabecera(ctx.db, id);
  const creada = instante(c?.fechacreacion);
  const fila = (await ultimoCambioDe(ctx))[0];
  comprobar(
    ctx,
    seccion,
    `la creación queda en TbExpedientes (FechaCreacion, IDUsuarioCreacion=${ctx.u0}) y en TbUltimoCambio`,
    !!c &&
      !!creada &&
      creada >= desde &&
      creada <= hasta &&
      c.idusuariocreacion === String(ctx.u0) &&
      c.fechaultimocambio === null &&
      fila?.idexpediente === id &&
      (fila?.fecha ?? "") >= desde &&
      (fila?.fecha ?? "") <= hasta,
    `cabecera ${JSON.stringify({ creada, usuario: c?.idusuariocreacion, ultimo: c?.fechaultimocambio })}, TbUltimoCambio ${JSON.stringify(fila)}, ventana ${desde}..${hasta}`,
  );
}

/** H22: cada columna Sí/No de las filas del expediente es 'Sí' o 'No', nunca NULL ni otro texto. */
export async function comprobarSiNo(
  ctx: Ctx,
  seccion: string,
  tabla: string,
  columnas: string[],
  idExpediente: number,
  minimoFilas = 1,
): Promise<void> {
  const mala = sql.join(
    columnas.map((c) => sql`(${sql.ref(c)} IS NULL OR ${sql.ref(c)} NOT IN ('Sí', 'No'))`),
    sql` OR `,
  );
  const { rows } = await sql<{ filas: number; malas: number }>`SELECT count(*)::int AS filas,
      count(*) FILTER (WHERE ${mala})::int AS malas
    FROM ${sql.table(`expedientes_legacy.${tabla}`)} WHERE idexpediente = ${idExpediente}`.execute(
    ctx.db,
  );
  const r = rows[0];
  comprobar(
    ctx,
    seccion,
    `H22 ${tabla}.${columnas.join("/")} solo 'Sí' o 'No', nunca NULL (${r?.filas ?? 0} filas)`,
    !!r && r.filas >= minimoFilas && r.malas === 0,
    `${r?.malas ?? "?"} filas con NULL u otro valor de ${r?.filas ?? 0}`,
  );
}

export type NodoArbol = {
  s: number;
  padre: number | null;
  cp: string | null;
  sub: string | null;
  desc: string | null;
};

/** Las empresas del expediente con el suministrador de su padre y las tres columnas de rol, por suministrador. */
export async function arbolDe(db: Kysely<Database>, id: number): Promise<NodoArbol[]> {
  const { rows } = await sql<NodoArbol>`SELECT x.idsuministrador AS s, p.idsuministrador AS padre,
      x.contratistaprincipal AS cp, x.subcontratista AS sub, x.descripcon AS desc
    FROM expedientes_legacy.tbexpedientessuministradores x
    LEFT JOIN expedientes_legacy.tbexpedientessuministradores p
      ON p.idexpedientesuministrador = x.idpadre
    WHERE x.idexpediente = ${id} ORDER BY x.idsuministrador`.execute(db);
  return rows;
}

export const ordenado = (nodos: NodoArbol[]): NodoArbol[] => [...nodos].sort((a, b) => a.s - b.s);

export { ahora as ahoraMadrid };
