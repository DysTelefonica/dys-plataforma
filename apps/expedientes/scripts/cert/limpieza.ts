import { randomBytes } from "node:crypto";
import { type Kysely, sql } from "kysely";
import { buildApp } from "../../src/server/app.js";
import type { Database } from "../../src/server/db.js";
import { createLogger } from "../../src/server/logging/index.js";
import { type Ctx, comprobar, Interrumpido, info, peticion, type Run } from "./comprobaciones.js";
import { CORREO_CERT, elegirDatos, prepararPersonas } from "./datos.js";
import { comprobarRestosAjenos, soltarDeAjenasDe } from "./otras-aplicaciones.js";

/*
 * Limpieza y comprobación final del recorrido (T6 y T7, L14 y L15 de odd/tasks/gestor-e2e.md).
 *
 * Primero se borran los expedientes que creó la ejecución, hijas primero y por la misma vía que usa la
 * aplicación (`DELETE /api/expedientes/:id`, src/server/eliminar.ts). «Eliminar» borra solo las 12 tablas del
 * expediente, como el legacy. El Gestor E2E
 * y los avisos a E2E escriben, además, en tablas compartidas que el recorrido no puede dejar con restos:
 * una fila Manual/Pendiente en `tbe2ecola` la recogería el drainer de PostgreSQL y la enviaría a E2E.
 * Es limpieza de la prueba, no una función de la aplicación: SQL plano con parámetros, siempre con
 * `WHERE idexpediente = ANY(<ids capturados>)` (`run.creados`, que cada alta rellena al crearse).
 */

type FilaExpediente = { id: number; padre: number | null; marcado: boolean };

/**
 * Valida los ids y los devuelve en el orden de borrado (hijas primero, por profundidad en `idexpedientepadre`
 * dentro de la lista, no por id). Se niega, sin borrar nada, si un id es de un expediente cuyo título y
 * nemotécnico no contienen «CERT-» (protege los datos reales), si tiene derivados que no están en la lista
 * o, salvo `toleraAusentes`, si no existe. Con `toleraAusentes` los que ya no existen se descartan.
 */
async function ordenarParaBorrar(
  db: Kysely<Database>,
  pedidos: number[],
  toleraAusentes: boolean,
): Promise<number[]> {
  const ids = [...new Set(pedidos)];
  const filas = (
    await sql<FilaExpediente>`SELECT idexpediente AS id, idexpedientepadre AS padre,
        (coalesce(titulo, '') LIKE '%CERT-%' OR coalesce(nemotecnico, '') LIKE '%CERT-%') AS marcado
      FROM expedientes_legacy.tbexpedientes WHERE idexpediente = ANY(${ids}::int[])`.execute(db)
  ).rows;
  const existentes = new Map(filas.map((f) => [f.id, f]));
  const ausentes = ids.filter((id) => !existentes.has(id));
  if (ausentes.length > 0 && !toleraAusentes)
    throw new Error(`No son expedientes existentes: ${ausentes.join(", ")}. No se borra nada.`);
  const ajenos = filas.filter((f) => !f.marcado).map((f) => f.id);
  if (ajenos.length > 0)
    throw new Error(
      `Los expedientes ${ajenos.join(", ")} no llevan «CERT-» en el título ni en el nemotécnico. No se borra nada.`,
    );
  const sueltos = (
    await sql<{ id: number }>`SELECT idexpediente AS id FROM expedientes_legacy.tbexpedientes
      WHERE idexpedientepadre = ANY(${[...existentes.keys()]}::int[])
        AND NOT idexpediente = ANY(${[...existentes.keys()]}::int[])`.execute(db)
  ).rows.map((r) => r.id);
  if (sueltos.length > 0)
    throw new Error(
      `Los expedientes ${sueltos.join(", ")} derivan de la lista y no están en ella. No se borra nada.`,
    );
  const profundidad = (id: number): number => {
    let n = 0;
    for (let f = existentes.get(id); f?.padre != null && existentes.has(f.padre); n++)
      f = existentes.get(f.padre);
    return n;
  };
  return [...existentes.keys()].sort((a, b) => profundidad(b) - profundidad(a) || a - b);
}

/** Borra por la API (la ruta de la aplicación) los ya ordenados y validados; un rechazo corta con error. */
async function borrarPorApi(ctx: Pick<Ctx, "app" | "cookie" | "salida">, orden: number[]) {
  for (const id of orden) {
    const res = await peticion(ctx, "DELETE", `/api/expedientes/${id}`);
    if (res.estado !== 200)
      throw new Error(`DELETE del expediente ${id}: HTTP ${res.estado}; se corta el borrado`);
    info(ctx, `limpieza: expediente ${id} eliminado`);
  }
}

/**
 * Quita las filas de E2E (cola y enlaces) de los ids ya validados. Va ANTES del borrado por la API: «Eliminar»
 * rechaza un expediente con un enlace activo o una fila de la cola pendiente (EXP-130, L4 y L5 de
 * odd/tasks/eliminar-dependencias.md), y el recorrido las deja vivas al exportar (enlace sin baja y cola `Pendiente`
 * hasta que Automatización la verifica). Además los expedientes de certificación no deben dejar histórico huérfano.
 */
async function soltarDeE2E(ctx: Pick<Ctx, "db" | "salida">, orden: number[]): Promise<void> {
  if (orden.length === 0) return;
  const cola = await sql`DELETE FROM expedientes_legacy.tbe2ecola
    WHERE idexpediente = ANY(${orden}::int[])`.execute(ctx.db);
  const enlaces = await sql`DELETE FROM expedientes_legacy.tbe2eenlaces
    WHERE idexpediente = ANY(${orden}::int[])`.execute(ctx.db);
  info(
    ctx,
    `limpieza: antes de eliminar, tbe2ecola ${cola.numAffectedRows ?? 0} y tbe2eenlaces ${enlaces.numAffectedRows ?? 0} filas (idexpediente ${orden.join(",")})`,
  );
}

/**
 * Borra los expedientes de la ejecución que siguen existiendo (T7), hijas primero y solo por los ids capturados.
 * Se llama antes de `limpiarRestos`.
 */
export async function borrarCreados(run: Run): Promise<void> {
  const orden = await ordenarParaBorrar(run.db, run.creados, true);
  await soltarDeE2E(run, orden);
  await borrarPorApi(run, orden);
}

/**
 * Purga una lista explícita de expedientes de certificación (borrado puntual, p. ej. restos de ejecuciones
 * anteriores): hijas primero, por la ruta de la aplicación, y luego `limpiarRestos` sobre esos ids. Se niega
 * (lanza, sin borrar nada) si algún id no es un expediente que lleve «CERT-» en el título o el nemotécnico.
 * Abre su propia sesión como el recorrido: la persona web de certificación (perfil Tramitación). Antes de eliminar retira
 * las filas propias (rango alto y marca `CERT-`) que otras aplicaciones tengan sobre esos expedientes. `dbApi` es la
 * conexión con la que corre la API (el rol de la web); por defecto, la misma `db` del dueño.
 */
export async function purgarExpedientes(
  db: Kysely<Database>,
  ids: number[],
  salida: (linea: string) => void = () => undefined,
  dbApi: Kysely<Database> = db,
): Promise<void> {
  const orden = await ordenarParaBorrar(db, ids, false);
  await soltarDeAjenasDe({ db, salida }, orden);
  await soltarDeE2E({ db, salida }, orden);
  const datos = await elegirDatos({ db, salida });
  const password = await prepararPersonas(db, datos);
  const app = await buildApp({
    commit: "purga",
    db: dbApi,
    sessionSecret: randomBytes(32).toString("hex"),
    logger: createLogger({
      serviceName: "expedientes-web-cert",
      environment: "cert",
      version: "purga",
      level: "ERROR",
    }),
  });
  try {
    const login = await app.inject({
      method: "POST",
      url: "/api/auth/login",
      payload: { email: CORREO_CERT, password },
    });
    const cookie = login.cookies[0];
    if (login.statusCode !== 204 || !cookie) throw new Interrumpido("Sin sesión");
    await borrarPorApi({ app, cookie: `${cookie.name}=${cookie.value}`, salida }, orden);
    await peticion({ app, cookie: `${cookie.name}=${cookie.value}` }, "POST", "/api/auth/logout");
  } finally {
    await app.close().catch(() => undefined);
  }
  await limpiarRestos({ db, salida }, orden);
}

/** Borra los restos de la ejecución por los ids capturados y lo cuenta en líneas INFO (solo ids y recuentos). */
export async function limpiarRestos(
  run: Pick<Ctx, "db" | "salida">,
  creados: number[],
): Promise<void> {
  const { db } = run;
  const ids = [...creados];
  if (ids.length === 0) {
    info(run, "limpieza: la ejecución no creó ningún expediente; nada que borrar");
    return;
  }
  const lista = ids.join(",");
  // «Exportar a E2E ahora» y los avisos a E2E: la cola.
  const cola = await sql`DELETE FROM expedientes_legacy.tbe2ecola
    WHERE idexpediente = ANY(${ids}::int[])`.execute(db);
  info(run, `limpieza: tbe2ecola ${cola.numAffectedRows ?? 0} filas (idexpediente ${lista})`);
  // El último cambio de la persona apunta al expediente (a veces ya eliminado).
  const cambio = await sql`DELETE FROM expedientes_legacy.tbultimocambio
    WHERE idexpediente = ANY(${ids}::int[])`.execute(db);
  info(
    run,
    `limpieza: tbultimocambio ${cambio.numAffectedRows ?? 0} filas (idexpediente ${lista})`,
  );
  // Los enlaces de los expedientes eliminados (eliminar no los toca).
  const enlaces = await sql`DELETE FROM expedientes_legacy.tbe2eenlaces
    WHERE idexpediente = ANY(${ids}::int[])`.execute(db);
  info(run, `limpieza: tbe2eenlaces ${enlaces.numAffectedRows ?? 0} filas (idexpediente ${lista})`);
}

/**
 * Última comprobación, sin excepciones: ninguna tabla de ningún esquema `*_legacy` (también las de otras
 * aplicaciones) con `idexpediente` o `idexpedientepadre` conserva filas de los expedientes creados, ningún
 * `tbexpedientes` lleva la marca de la ejecución en el nemotécnico (ni en el título, donde también va) y no quedan
 * filas propias en otras aplicaciones (`comprobarRestosAjenos`, que va antes para que esta sea la última línea).
 */
export async function comprobarSinRestos(run: Run): Promise<void> {
  const { db } = run;
  const ids = [...run.creados];
  await comprobarRestosAjenos(run);
  const columnas = (
    await sql<{
      tabla: string;
      columna: string;
    }>`SELECT c.table_schema || '.' || c.table_name AS tabla, c.column_name AS columna
      FROM information_schema.columns c
      JOIN information_schema.tables t
        ON t.table_schema = c.table_schema AND t.table_name = c.table_name AND t.table_type = 'BASE TABLE'
      WHERE c.table_schema LIKE '%\_legacy' AND c.column_name IN ('idexpediente', 'idexpedientepadre')
        AND c.data_type IN ('smallint', 'integer', 'bigint')
      ORDER BY 1, 2`.execute(db)
  ).rows;
  const esquemas = new Set(columnas.map((c) => c.tabla.split(".")[0])).size;
  const restos: string[] = [];
  for (const { tabla, columna } of columnas) {
    const n = (
      await sql<{ n: number }>`SELECT count(*)::int AS n
        FROM ${sql.table(tabla)} t
        WHERE ${sql.ref(`t.${columna}`)} = ANY(${ids}::int[])`.execute(db)
    ).rows[0]?.n as number;
    if (n > 0) restos.push(`${tabla}.${columna}=${n}`);
  }
  const conMarca = (
    await sql<{ n: number }>`SELECT count(*)::int AS n FROM expedientes_legacy.tbexpedientes
      WHERE position(${run.marca} in coalesce(nemotecnico, '')) > 0
        OR position(${run.marca} in coalesce(titulo, '')) > 0`.execute(db)
  ).rows[0]?.n as number;
  if (conMarca > 0) restos.push(`tbexpedientes con la marca ${run.marca}=${conMarca}`);
  comprobar(
    run,
    "restos",
    `ninguna fila de los esquemas *_legacy referencia a los ${ids.length} expedientes creados (${columnas.length} columnas idexpediente/idexpedientepadre de ${esquemas} esquemas revisadas, sin excepciones) y ningún expediente lleva la marca ${run.marca} en el nemotécnico ni en el título`,
    restos.length === 0,
    `quedan filas: ${restos.join(", ")}`,
  );
}
