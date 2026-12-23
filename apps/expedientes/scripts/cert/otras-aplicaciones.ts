import { randomBytes } from "node:crypto";
import { mkdtemp, readdir, readFile, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import { type Kysely, sql } from "kysely";
import type { Database } from "../../src/server/db.js";
import { MENSAJES_ANEXOS } from "../../src/shared/anexos.js";
import { ESTADOS_IMPORTACION_TERMINALES } from "../../src/shared/e2e-gestor.js";
import { MENSAJES_USUARIO_TECNICO as MENSAJES_TECNICO } from "../../src/shared/usuario-tecnico.js";
import {
  type Ajenos,
  ahoraMadrid,
  arbolDe,
  type Ctx,
  cabecera,
  comprobar,
  comprobarFila,
  comprobarIgual,
  ejecutar,
  type Fila,
  Interrumpido,
  info,
  instante,
  omitir,
  ordenado,
  peticion,
  type Respuesta,
  type Run,
  relacionDe,
} from "./comprobaciones.js";
import { CORREO_CERT, CORREO_TECNICO, prepararTecnico } from "./datos.js";
import { huellaDe, POR_EXPEDIENTE } from "./garantias.js";

/*
 * Lo que el recorrido escribe o comprueba en tablas de OTRAS aplicaciones (L1 y L3 de
 * odd/tasks/recorrido-otras-aplicaciones.md, SANEAMIENTO corr. 62f58997 y fc36d081) y cómo lo retira:
 *
 *  - Secciones: `anexos` (EXP-115 a 117, solo la web y su carpeta temporal), `nc-juridicaexp` (NC-1: la API escribe
 *    `noconformidades_legacy.tbnoconformidades.juridicaexp`), `usuario-tecnico` (EXP-104: la API da de alta una persona
 *    en la Lanzadera) y `eliminar-externo` (EXP-130: con filas de HPS, No Conformidades y Condor el expediente no se elimina).
 *  - Las filas que el recorrido inserta él mismo (No Conformidades y usuarios de HPS, para que haya algo que mirar)
 *    llevan un id del rango alto reservado (2.100.000.000 + n, nunca los 9xxxxx de HPS) y una marca: código `CERT-…`
 *    en las No Conformidades y en las solicitudes de Condor y nombre = marca de la ejecución en HPS. Las de la Lanzadera las crea la API con un
 *    correo `cert-<hex>-<n>@telefonica.com`.
 *  - TODO se anota en `run.ajenos` ANTES de escribir, y se retira solo por la clave capturada Y por la marca
 *    (`soltarDeAjenas`): primero lo ajeno y luego los expedientes. La matrícula automática `T-AUT-NNN` solo se prueba si
 *    quien ejecuta lo pide (`run.tAut`: la base desechable de las pruebas, nunca el ensayo).
 */

/** Primer id del rango alto reservado a las filas que el recorrido inserta en otras aplicaciones. */
export const ID_AJENO_BASE = 2_100_000_000;
/** Guardián: ninguna fila de No Conformidades, HPS ni Condor puede quedar con un id por encima de este. */
export const LIMITE_GUARDIAN = 2_000_000_000;
export const PREFIJO_ANEXOS = "cert-anexos-";
/** Patrón (LIKE) de los correos de la Lanzadera que crea el recorrido. */
export const PATRON_CORREO = "cert-%@telefonica.com";

const SI = "Sí";
const NO = "No";
const URL_EXP = (id: number) => `/api/expedientes/${id}`;
const cuerpoDe = (r: { cuerpo: unknown }): Fila => (r.cuerpo ?? {}) as Fila;
const canon = (v: unknown): string =>
  JSON.stringify(v, (_k, x) =>
    x && typeof x === "object" && !Array.isArray(x)
      ? Object.fromEntries(Object.entries(x).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)))
      : x,
  );

// ── Anotar antes de escribir ─────────────────────────────────────────────────────────────────────

export const ajenosVacios = (): Ajenos => ({
  nc: [],
  hps: [],
  condor: [],
  correos: [],
  anexosRaiz: null,
  n: 0,
});

/** Reserva un id del rango alto y lo anota ANTES de que nadie escriba con él. */
export function nuevoIdAjeno(run: Pick<Run, "ajenos">, tipo: "nc" | "hps" | "condor"): number {
  const id = ID_AJENO_BASE + ++run.ajenos.n;
  run.ajenos[tipo].push(id);
  return id;
}

/** Reserva un correo de la Lanzadera con la forma `cert-…@telefonica.com` y lo anota ANTES de pedir el alta. */
export function nuevoCorreoAjeno(run: Pick<Run, "ajenos">, etiqueta: string): string {
  const correo = `cert-${randomBytes(4).toString("hex")}-${etiqueta}@telefonica.com`;
  run.ajenos.correos.push(correo);
  return correo;
}

/** La carpeta temporal del almacén de anexos de la API. */
export async function crearRaizAnexos(): Promise<string> {
  return mkdtemp(join(tmpdir(), PREFIJO_ANEXOS));
}

/** La retira solo si es una carpeta `cert-anexos-*` directamente bajo la temporal del sistema. */
export async function retirarRaizAnexos(raiz: string | null): Promise<void> {
  if (!raiz) return;
  const ruta = resolve(raiz);
  if (dirname(ruta) !== resolve(tmpdir()) || !basename(ruta).startsWith(PREFIJO_ANEXOS)) {
    throw new Error("La carpeta de anexos no es una carpeta temporal cert-anexos-*; no se borra.");
  }
  await rm(ruta, { recursive: true, force: true });
}

// ── Retirar lo ajeno ─────────────────────────────────────────────────────────────────────────────

/** Borra las No Conformidades por id capturado Y código `CERT-%`; devuelve cuántas. */
export async function retirarNc(db: Kysely<Database>, ids: number[]): Promise<number> {
  if (ids.length === 0) return 0;
  const { rows } = await sql`DELETE FROM noconformidades_legacy.tbnoconformidades
    WHERE idnoconformidad = ANY(${ids}::int[]) AND codigonoconformidad LIKE 'CERT-%'
    RETURNING idnoconformidad`.execute(db);
  return rows.length;
}

/** Borra los usuarios de HPS por id capturado Y nombre = marca; devuelve cuántos. */
export async function retirarHps(
  db: Kysely<Database>,
  ids: number[],
  marca: string,
): Promise<number> {
  if (ids.length === 0) return 0;
  const { rows } = await sql`DELETE FROM hpst_legacy.tbusuarios
    WHERE id = ANY(${ids}::int[]) AND nombre = ${marca} RETURNING id`.execute(db);
  return rows.length;
}

/** Borra las solicitudes de Condor por id capturado Y código `CERT-%`; devuelve cuántas. */
export async function retirarCondor(db: Kysely<Database>, ids: number[]): Promise<number> {
  if (ids.length === 0) return 0;
  const { rows } = await sql`DELETE FROM condor_legacy.tbsolicitudes
    WHERE idsolicitud = ANY(${ids}::int[]) AND codigosolicitud LIKE 'CERT-%'
    RETURNING idsolicitud`.execute(db);
  return rows.length;
}

/** Borra permisos y usuarios de la Lanzadera por correo capturado Y `cert-%@telefonica.com`. */
export async function retirarCorreos(
  db: Kysely<Database>,
  correos: string[],
): Promise<{ permisos: number; usuarios: number }> {
  if (correos.length === 0) return { permisos: 0, usuarios: 0 };
  const permisos = await sql`DELETE FROM lanzadera_legacy.tbusuariosaplicacionespermisos
    WHERE correousuario = ANY(${correos}::text[]) AND lower(correousuario) LIKE ${PATRON_CORREO}
    RETURNING correousuario`.execute(db);
  const usuarios = await sql`DELETE FROM lanzadera_legacy.tbusuariosaplicaciones
    WHERE correousuario = ANY(${correos}::text[]) AND lower(correousuario) LIKE ${PATRON_CORREO}
    RETURNING correousuario`.execute(db);
  return { permisos: permisos.rows.length, usuarios: usuarios.rows.length };
}

/**
 * Retira TODO lo que la ejecución escribió en otras aplicaciones (por la clave capturada y la marca) y la carpeta
 * temporal de anexos. Va ANTES de borrar los expedientes: una fila de HPS o de No Conformidades que apunte a un
 * expediente impide eliminarlo (EXP-130). Cada fallo se anota y no corta el resto.
 */
export async function soltarDeAjenas(
  run: Pick<Ctx, "db" | "salida"> & { ajenos: Ajenos; marca: string },
): Promise<void> {
  const { db, ajenos } = run;
  const errores: string[] = [];
  const intentar = async (que: string, f: () => Promise<void>) => {
    try {
      await f();
    } catch (error) {
      errores.push(`${que}: ${error instanceof Error ? error.message : String(error)}`);
    }
  };
  await intentar("No Conformidades", async () => {
    const n = await retirarNc(db, ajenos.nc);
    info(
      run,
      `limpieza: noconformidades tbnoconformidades ${n} filas (ids ${ajenos.nc.join(",")})`,
    );
  });
  await intentar("HPS", async () => {
    const n = await retirarHps(db, ajenos.hps, run.marca);
    info(run, `limpieza: hpst tbusuarios ${n} filas (ids ${ajenos.hps.join(",")})`);
  });
  await intentar("Condor", async () => {
    const n = await retirarCondor(db, ajenos.condor);
    info(run, `limpieza: condor tbsolicitudes ${n} filas (ids ${ajenos.condor.join(",")})`);
  });
  await intentar("Lanzadera", async () => {
    const n = await retirarCorreos(db, ajenos.correos);
    info(
      run,
      `limpieza: lanzadera permisos ${n.permisos} y usuarios ${n.usuarios} filas (${ajenos.correos.length} correos capturados)`,
    );
  });
  await intentar("carpeta de anexos", async () => {
    await retirarRaizAnexos(ajenos.anexosRaiz);
    info(run, "limpieza: carpeta temporal de anexos retirada");
  });
  if (errores.length > 0) throw new Error(errores.join("; "));
}

/**
 * Lo mismo para una purga puntual de expedientes de una ejecución anterior (no hay `run.ajenos`): las filas de HPS, de
 * No Conformidades y de Condor que apuntan a esos expedientes, solo si están en el rango alto y llevan la marca.
 */
export async function soltarDeAjenasDe(
  ctx: Pick<Ctx, "db" | "salida">,
  expedientes: number[],
): Promise<void> {
  if (expedientes.length === 0) return;
  const nc = await sql`DELETE FROM noconformidades_legacy.tbnoconformidades
    WHERE idexpediente = ANY(${expedientes}::int[]) AND idnoconformidad > ${ID_AJENO_BASE}
      AND codigonoconformidad LIKE 'CERT-%' RETURNING idnoconformidad`.execute(ctx.db);
  const hps = await sql`DELETE FROM hpst_legacy.tbusuarios
    WHERE idexpediente = ANY(${expedientes}::int[]) AND id > ${ID_AJENO_BASE}
      AND nombre LIKE 'CERT-%' RETURNING id`.execute(ctx.db);
  const condor = await sql`DELETE FROM condor_legacy.tbsolicitudes
    WHERE idexpediente = ANY(${expedientes}::int[]) AND idsolicitud > ${ID_AJENO_BASE}
      AND codigosolicitud LIKE 'CERT-%' RETURNING idsolicitud`.execute(ctx.db);
  info(
    ctx,
    `limpieza: antes de eliminar, noconformidades ${nc.rows.length}, hpst tbusuarios ${hps.rows.length} y condor tbsolicitudes ${condor.rows.length} filas propias (idexpediente ${expedientes.join(",")})`,
  );
}

/** Los guardianes de L3 y los restos de lo ajeno: se llaman desde la comprobación final `[restos]`. */
export async function comprobarRestosAjenos(run: Run): Promise<void> {
  const S = "restos";
  const { db } = run;
  const contar = async (consulta: ReturnType<typeof sql>): Promise<number> =>
    Number(((await consulta.execute(db)).rows[0] as { n: string | number }).n);
  const nc = await contar(sql`SELECT count(*) AS n FROM noconformidades_legacy.tbnoconformidades
    WHERE idnoconformidad > ${LIMITE_GUARDIAN}`);
  comprobar(
    run,
    S,
    `guardián: 0 filas con idnoconformidad > ${LIMITE_GUARDIAN.toLocaleString("es-ES")} en noconformidades_legacy.tbnoconformidades`,
    nc === 0,
    `quedan ${nc}`,
  );
  const hps = await contar(sql`SELECT count(*) AS n FROM hpst_legacy.tbusuarios
    WHERE id > ${LIMITE_GUARDIAN}`);
  comprobar(
    run,
    S,
    `guardián: 0 filas con id > ${LIMITE_GUARDIAN.toLocaleString("es-ES")} en hpst_legacy.tbusuarios`,
    hps === 0,
    `quedan ${hps}`,
  );
  for (const [tabla, columna] of [
    ["tbsolicitudes", "idsolicitud"],
    ["tbpeticionessub", "idpeticionsub"],
  ] as const) {
    const condor = await contar(
      sql`SELECT count(*) AS n FROM ${sql.table(`condor_legacy.${tabla}`)}
        WHERE ${sql.ref(columna)} > ${LIMITE_GUARDIAN}`,
    );
    comprobar(
      run,
      S,
      `guardián: 0 filas con ${columna} > ${LIMITE_GUARDIAN.toLocaleString("es-ES")} en condor_legacy.${tabla}`,
      condor === 0,
      `quedan ${condor}`,
    );
  }
  const codigos =
    await contar(sql`SELECT count(*) AS n FROM noconformidades_legacy.tbnoconformidades
    WHERE codigonoconformidad LIKE 'CERT-%'`);
  comprobar(run, S, "ninguna No Conformidad con código CERT-%", codigos === 0, `quedan ${codigos}`);
  const solicitudes = await contar(sql`SELECT count(*) AS n FROM condor_legacy.tbsolicitudes
    WHERE codigosolicitud LIKE 'CERT-%'`);
  comprobar(
    run,
    S,
    "ninguna solicitud de Condor con código CERT-%",
    solicitudes === 0,
    `quedan ${solicitudes}`,
  );
  const nombres = await contar(sql`SELECT count(*) AS n FROM hpst_legacy.tbusuarios
    WHERE nombre = ${run.marca}`);
  comprobar(
    run,
    S,
    `ningún usuario de HPS con nombre = ${run.marca}`,
    nombres === 0,
    `quedan ${nombres}`,
  );
  const usuarios =
    await contar(sql`SELECT count(*) AS n FROM lanzadera_legacy.tbusuariosaplicaciones
    WHERE lower(correousuario) LIKE ${PATRON_CORREO}`);
  const permisos = await contar(sql`SELECT count(*) AS n
    FROM lanzadera_legacy.tbusuariosaplicacionespermisos
    WHERE lower(correousuario) LIKE ${PATRON_CORREO}`);
  comprobar(
    run,
    S,
    `ningún usuario ni permiso de la Lanzadera con correo ${PATRON_CORREO}`,
    usuarios === 0 && permisos === 0,
    `quedan ${usuarios} usuarios y ${permisos} permisos`,
  );
  const raiz = run.ajenos.anexosRaiz;
  const existe = raiz
    ? await stat(raiz).then(
        () => true,
        () => false,
      )
    : false;
  comprobar(
    run,
    S,
    "la carpeta temporal de anexos (cert-anexos-*) ya no existe",
    raiz !== null && !existe,
    raiz === null ? "no se creó ninguna carpeta" : "la carpeta sigue ahí",
  );
}

// ── Anexos (EXP-115 a 117) ───────────────────────────────────────────────────────────────────────

type Anexo = Fila;
async function anexosDe(run: Run, id: number): Promise<Anexo[]> {
  const { rows } = await sql<{ f: Anexo }>`SELECT to_jsonb(a) AS f
    FROM expedientes_legacy.tbexpedientesanexos a
    WHERE a.idexpediente = ${id} ORDER BY a.iddocumento`.execute(run.db);
  return rows.map((r) => r.f);
}

/** `POST /api/expedientes/:id/anexos?nombre=…` con el cuerpo como flujo (el contenido es lo que se guarda). */
async function subirAnexo(
  run: Run,
  id: number,
  nombre: string,
  bytes: Buffer,
  tipo = "application/octet-stream",
): Promise<Respuesta> {
  const res = await run.app.inject({
    method: "POST",
    url: `${URL_EXP(id)}/anexos?nombre=${encodeURIComponent(nombre)}`,
    headers: { cookie: run.cookie, "content-type": tipo },
    payload: bytes,
  });
  let cuerpo: unknown = null;
  try {
    cuerpo = res.json();
  } catch {
    cuerpo = res.body;
  }
  return { estado: res.statusCode, cuerpo };
}

/**
 * anexos.ts (tests/anexos.test.ts, EXP-115 a 117): la API guarda el fichero en la carpeta temporal propia de la
 * ejecución y la fila en `tbexpedientesanexos`; lo comprobado es la fila exacta (sus tres columnas), el fichero (bytes
 * y ningún temporal suelto), los rechazos sin escribir nada y que añadir no registra el último cambio y eliminar sí.
 * Un anexo se deja vivo a propósito: lo borra la clave ajena en cascada al eliminar el expediente (`[restos]` lo vigila).
 */
export async function seccionAnexos(run: Run, id: number): Promise<void> {
  const S = "anexos";
  const raiz = run.ajenos.anexosRaiz;
  if (!raiz) throw new Interrumpido("La API no tiene carpeta de anexos");
  const dir = join(raiz, "ANEXOS", String(id).padStart(5, "0"));
  const a = `${run.marca}-a.txt`;
  const b = `${run.marca}-b.pdf`;
  const bytesA = Buffer.from(`Anexo A de la ejecución ${run.marca}\n`, "utf8");
  const bytesB = Buffer.from(`%PDF-1.4 sintético ${run.marca}\n`, "utf8");
  const ficheros = async () => (await readdir(dir).catch(() => [] as string[])).sort();

  const vacia = await ejecutar(
    run,
    S,
    "GET lista de anexos del expediente nuevo",
    id,
    () => peticion(run, "GET", `${URL_EXP(id)}/anexos`),
    200,
    "no-registra",
  );
  comprobarIgual(run, S, "lista vacía y almacén configurado", cuerpoDe(vacia), {
    almacen: true,
    anexos: [],
  });

  // Alta.
  const alta = await ejecutar(
    run,
    S,
    "POST añadir un anexo",
    id,
    () => subirAnexo(run, id, a, bytesA),
    201,
    "no-registra",
  );
  const idA = cuerpoDe(alta).id;
  comprobarFila(run, S, "respuesta: id y nombre del anexo", cuerpoDe(alta), { nombre: a });
  comprobar(
    run,
    S,
    "tbexpedientesanexos: una fila con exactamente iddocumento, idexpediente y nombredocumento",
    canon(await anexosDe(run, id)) ===
      canon([{ iddocumento: idA, idexpediente: id, nombredocumento: a }]),
    JSON.stringify(await anexosDe(run, id)),
  );
  const guardado = await readFile(join(dir, a)).catch(() => null);
  comprobar(
    run,
    S,
    "el fichero está en ANEXOS/<id con 5 cifras>/<nombre> con los mismos bytes y sin temporales sueltos",
    !!guardado?.equals(bytesA) && JSON.stringify(await ficheros()) === JSON.stringify([a]),
    `${await ficheros()}`,
  );

  // Rechazos: no escriben nada (ni fila ni fichero ni último cambio).
  const filasAntes = canon(await anexosDe(run, id));
  const rechazo = async (
    nombre: string,
    esperado: number,
    mensaje: string,
    llamada: () => Promise<Respuesta>,
  ) => {
    const r = await ejecutar(run, S, nombre, id, llamada, esperado, "no-registra");
    comprobarFila(run, S, `${nombre}: mensaje`, cuerpoDe(r), { error: mensaje });
  };
  await rechazo("POST el mismo nombre con otras mayúsculas", 409, MENSAJES_ANEXOS.repetido, () =>
    subirAnexo(run, id, a.toUpperCase(), Buffer.from("otro contenido")),
  );
  await rechazo("POST una extensión no permitida", 400, MENSAJES_ANEXOS.extension, () =>
    subirAnexo(run, id, `${run.marca}-x.exe`, Buffer.from("MZ")),
  );
  await rechazo("POST con otro tipo de contenido", 415, MENSAJES_ANEXOS.tipoNoAdmitido, () =>
    subirAnexo(run, id, `${run.marca}-y.txt`, Buffer.from("texto"), "text/plain"),
  );
  comprobar(
    run,
    S,
    "los tres rechazos no dejan filas ni ficheros nuevos y el anexo guardado no cambia",
    canon(await anexosDe(run, id)) === filasAntes &&
      JSON.stringify(await ficheros()) === JSON.stringify([a]) &&
      (await readFile(join(dir, a))).equals(bytesA),
    `${await ficheros()}`,
  );

  // Abrir (EXP-116).
  const descarga: { bytes?: Buffer; disposicion?: string } = {};
  await ejecutar(
    run,
    S,
    "GET abrir el anexo",
    id,
    async () => {
      const res = await run.app.inject({
        method: "GET",
        url: `${URL_EXP(id)}/anexos/${idA}`,
        headers: { cookie: run.cookie },
      });
      descarga.bytes = res.rawPayload;
      descarga.disposicion = String(res.headers["content-disposition"] ?? "");
      return { estado: res.statusCode, cuerpo: null };
    },
    200,
    "no-registra",
  );
  comprobar(
    run,
    S,
    "abrir: los mismos bytes, como adjunto con el nombre del anexo",
    !!descarga.bytes?.equals(bytesA) &&
      descarga.disposicion === `attachment; filename="${a}"; filename*=UTF-8''${a}`,
    String(descarga.disposicion),
  );

  // Segundo anexo y baja del primero (EXP-117).
  const altaB = await ejecutar(
    run,
    S,
    "POST añadir un segundo anexo",
    id,
    () => subirAnexo(run, id, b, bytesB),
    201,
    "no-registra",
  );
  const idB = cuerpoDe(altaB).id;
  comprobar(
    run,
    S,
    "tbexpedientesanexos: las dos filas, por iddocumento",
    canon(await anexosDe(run, id)) ===
      canon([
        { iddocumento: idA, idexpediente: id, nombredocumento: a },
        { iddocumento: idB, idexpediente: id, nombredocumento: b },
      ]),
    JSON.stringify(await anexosDe(run, id)),
  );
  const baja = await ejecutar(
    run,
    S,
    "DELETE eliminar el primer anexo",
    id,
    () => peticion(run, "DELETE", `${URL_EXP(id)}/anexos/${idA}`),
    200,
    "registra",
  );
  comprobarFila(run, S, "respuesta: id y nombre del eliminado", cuerpoDe(baja), {
    id: idA as number,
    nombre: a,
  });
  comprobar(
    run,
    S,
    "eliminar: se van la fila y el fichero del primero y el segundo no cambia",
    canon(await anexosDe(run, id)) ===
      canon([{ iddocumento: idB, idexpediente: id, nombredocumento: b }]) &&
      JSON.stringify(await ficheros()) === JSON.stringify([b]) &&
      (await readFile(join(dir, b))).equals(bytesB),
    `${await ficheros()}`,
  );
  const otraVez = await ejecutar(
    run,
    S,
    "DELETE del anexo ya eliminado",
    id,
    () => peticion(run, "DELETE", `${URL_EXP(id)}/anexos/${idA}`),
    404,
    "no-registra",
  );
  comprobarFila(run, S, "mensaje «Anexo no encontrado.»", cuerpoDe(otraVez), {
    error: MENSAJES_ANEXOS.noEncontrado,
  });
}

// ── NC-1: JuridicaExp (EXP-074 y EXP-111) ────────────────────────────────────────────────────────

type FilaNc = { id: number; juridicaexp: string | null; version: string; resto: Fila };

async function ncsDe(run: Run, ids: number[]): Promise<FilaNc[]> {
  const { rows } = await sql<FilaNc>`SELECT nc.idnoconformidad AS id, nc.juridicaexp,
      nc.xmin::text AS version, to_jsonb(nc) - 'juridicaexp' AS resto
    FROM noconformidades_legacy.tbnoconformidades nc
    WHERE nc.idnoconformidad = ANY(${ids}::int[]) ORDER BY nc.idnoconformidad`.execute(run.db);
  return rows;
}

async function insertarNc(
  run: Run,
  c: {
    codigo: string;
    expediente: string;
    idexpediente: number | null;
    juridicaexp: string | null;
  },
): Promise<number> {
  if (!c.codigo.startsWith("CERT-"))
    throw new Interrumpido(`Código de NC sin la marca CERT-: ${c.codigo}`);
  const id = nuevoIdAjeno(run, "nc");
  await sql`INSERT INTO noconformidades_legacy.tbnoconformidades
      (idnoconformidad, codigonoconformidad, expediente, idexpediente, juridicaexp, descripcion, tipo,
       notas, nemotecnico, codexp, responsablecalidadexp)
    VALUES (${id}, ${c.codigo}, ${c.expediente}, ${c.idexpediente}, ${c.juridicaexp},
      'centinela descripción', 'centinela tipo', 'centinela notas', 'centinela nemotécnico',
      'centinela codexp', 'centinela responsable')`.execute(run.db);
  return id;
}

/**
 * juridica-nc.ts (tests/juridica-nc.test.ts): cada cambio de las empresas del expediente recalcula la cadena de
 * contratistas y reescribe SOLO `juridicaexp` de sus No Conformidades, solo si cambia, y `NULL` si la cadena queda
 * vacía. Se crean tres No Conformidades propias (dos del expediente y una de control sin expediente), se comprueba tras cada
 * paso su `juridicaexp`, que el resto de columnas no cambia (centinelas), que lo que no cambia no se escribe (`xmin`) y que los
 * rechazos no escriben; al final se restaura el árbol de empresas del AM y se retiran las tres.
 */
export async function seccionNcJuridicaexp(run: Run, id: number): Promise<void> {
  const S = "nc-juridicaexp";
  const { propio, ajenos } = run.datos;
  const [a1, a2] = ajenos;
  const url = `${URL_EXP(id)}/suministradores`;
  const rel = (s: number) =>
    relacionDe(
      run.db,
      "tbexpedientessuministradores",
      "idexpedientesuministrador",
      "idsuministrador",
      id,
      s,
    );
  const texto = async (s: number): Promise<string> =>
    (
      await sql<{ v: string }>`SELECT coalesce(nullif(nemotecnico, ''), nombre, '') AS v
        FROM expedientes_legacy.tbsuministradores WHERE idsuministrador = ${s}`.execute(run.db)
    ).rows[0]?.v as string;
  const textoA1 = await texto(a1);
  const textoPropio = await texto(propio);
  const dosRaices = [textoA1, textoPropio].sort();
  /** La cadena de dos raíces, sin depender del orden con el que la base las une. */
  const esDosRaices = (v: string | null) =>
    v !== null && JSON.stringify(v.split("|").sort()) === JSON.stringify(dosRaices);

  const raiz = (s: number) => ({ s, padre: null, cp: SI, sub: NO, desc: "Adjudicatario" });
  const hijo = (s: number, padre: number) => ({
    s,
    padre,
    cp: NO,
    sub: SI,
    desc: "Subcontratista",
  });
  const arbolInicial = ordenado([raiz(a1), raiz(propio), hijo(a2, propio)]);
  comprobarIgual(
    run,
    S,
    "partida: el árbol de empresas del AM es el de la sección anterior (dos raíces y un subcontratista)",
    await arbolDe(run.db, id),
    arbolInicial,
  );

  const fueraDelRecorrido = () =>
    huellaDe(
      run.db,
      "noconformidades_legacy.tbnoconformidades",
      sql`coalesce(x.codigonoconformidad, '') NOT LIKE 'CERT-%'`,
    );
  const fueraAntes = await fueraDelRecorrido();

  const codigo = (n: string) => `${run.marca}-NC-${n}`;
  const expediente = `${run.marca}/NC`;
  const ncA = await insertarNc(run, {
    codigo: codigo("A"),
    expediente,
    idexpediente: id,
    juridicaexp: null,
  });
  const ncB = await insertarNc(run, {
    codigo: codigo("B"),
    expediente,
    idexpediente: id,
    juridicaexp: "cadena anterior",
  });
  const ncC = await insertarNc(run, {
    codigo: codigo("C"),
    expediente,
    idexpediente: null,
    juridicaexp: "control sin expediente",
  });
  const propias = [ncA, ncB];
  const previas = await ncsDe(run, [ncA, ncB, ncC]);
  const restoPrevio = canon(previas.map((f) => f.resto));
  const control = previas[2] as FilaNc;
  comprobar(
    run,
    S,
    "preparación: tres No Conformidades propias (dos del AM y una sin expediente) con los centinelas puestos",
    previas.length === 3 &&
      previas.every((f) => (f.resto.descripcion as string) === "centinela descripción"),
    JSON.stringify(previas),
  );

  /** Las tres, tras un paso: el resto de columnas y la de control no cambian, y las del AM valen lo esperado. */
  const comprobarNcs = async (
    nombre: string,
    esperado: (v: string | null) => boolean,
    cambian: boolean | "no",
    antes: FilaNc[],
  ) => {
    const ahora = await ncsDe(run, [ncA, ncB, ncC]);
    const [pA, pB] = [ahora[0] as FilaNc, ahora[1] as FilaNc];
    const c = ahora[2] as FilaNc;
    comprobar(
      run,
      S,
      `${nombre}: juridicaexp de las dos del AM`,
      esperado(pA.juridicaexp) && esperado(pB.juridicaexp) && pA.juridicaexp === pB.juridicaexp,
      JSON.stringify([pA.juridicaexp, pB.juridicaexp]),
    );
    comprobar(
      run,
      S,
      `${nombre}: ninguna otra columna cambia (centinelas, código, expediente, idexpediente) y la de control no se toca`,
      canon(ahora.map((f) => f.resto)) === restoPrevio &&
        c.version === control.version &&
        c.juridicaexp === control.juridicaexp,
      JSON.stringify(ahora),
    );
    const iguales = propias.map(
      (_n, i) => (ahora[i] as FilaNc).version === (antes[i] as FilaNc).version,
    );
    comprobar(
      run,
      S,
      cambian === "no"
        ? `${nombre}: no se escribe nada (xmin igual)`
        : `${nombre}: se escriben las dos del AM (xmin distinto)`,
      cambian === "no" ? iguales.every(Boolean) : iguales.every((x) => !x),
      JSON.stringify([antes.map((f) => f.version), ahora.map((f) => f.version)]),
    );
    return ahora;
  };
  const colocar = (
    nombre: string,
    s: number,
    padre: number | null,
    estado = 201,
    registro: "registra" | "no-registra" = "registra",
  ) =>
    ejecutar(
      run,
      S,
      nombre,
      id,
      () => peticion(run, "POST", url, { idsuministrador: s, idpadre: padre }),
      estado,
      registro,
    );
  const quitar = (nombre: string, s: number) =>
    ejecutar(
      run,
      S,
      nombre,
      id,
      async () => peticion(run, "DELETE", `${url}/${await rel(s)}`),
      200,
      "registra",
    );

  // 1) «Actualizar para informe» (EXP-074): escribe las dos del AM (NULL y texto antiguo) y no la de control.
  const informe = await ejecutar(
    run,
    S,
    "POST Actualizar para informe",
    id,
    () => peticion(run, "POST", `${URL_EXP(id)}/actualizar-informe`),
    200,
    "no-registra",
  );
  comprobarFila(run, S, "respuesta: dos No Conformidades actualizadas", cuerpoDe(informe), {
    actualizadas: 2,
  });
  let estado = await comprobarNcs("Actualizar para informe", esDosRaices, true, previas);
  const informe2 = await ejecutar(
    run,
    S,
    "POST Actualizar para informe otra vez",
    id,
    () => peticion(run, "POST", `${URL_EXP(id)}/actualizar-informe`),
    200,
    "no-registra",
  );
  comprobarFila(
    run,
    S,
    "respuesta: ninguna actualizada (la cadena no cambió)",
    cuerpoDe(informe2),
    { actualizadas: 0 },
  );
  estado = await comprobarNcs("Actualizar para informe repetido", esDosRaices, "no", estado);

  // 2) Quitar el subcontratista: la cadena solo lleva raíces contratistas, así que no se escribe nada.
  await quitar("DELETE quitar el subcontratista", a2);
  estado = await comprobarNcs("quitar un subcontratista", esDosRaices, "no", estado);

  // 3) Quitar una raíz: la cadena pasa a tener solo la primera empresa.
  await quitar("DELETE quitar la empresa de consorcio propio", propio);
  estado = await comprobarNcs("quitar una raíz", (v) => v === textoA1, true, estado);

  // 4) Rechazo: la empresa repetida en su nivel no escribe nada.
  await colocar("POST empresa repetida en el mismo nivel", a1, null, 409, "no-registra");
  estado = await comprobarNcs("rechazo por empresa repetida", (v) => v === textoA1, "no", estado);

  // 5) Quitar la última raíz: la cadena vacía se guarda como NULL.
  await quitar("DELETE quitar la última raíz", a1);
  estado = await comprobarNcs(
    "quitar la última raíz (cadena vacía)",
    (v) => v === null,
    true,
    estado,
  );

  // 6) Restaurar el árbol del AM: de una raíz a dos, y el subcontratista no cambia la cadena.
  await colocar("POST restaurar la primera raíz", a1, null);
  estado = await comprobarNcs("restaurar la primera raíz", (v) => v === textoA1, true, estado);
  await colocar("POST restaurar la raíz de consorcio propio", propio, null);
  estado = await comprobarNcs("restaurar la segunda raíz", esDosRaices, true, estado);
  await colocar("POST restaurar el subcontratista", a2, await rel(propio));
  await comprobarNcs("restaurar el subcontratista", esDosRaices, "no", estado);
  comprobarIgual(
    run,
    S,
    "el árbol de empresas del AM vuelve a ser el de partida",
    await arbolDe(run.db, id),
    arbolInicial,
  );
  const cp = await cabecera(run.db, id);
  comprobarFila(run, S, "TbExpedientes.ContratistaPrincipal vuelve a «Sí»", cp, {
    contratistaprincipal: SI,
  });

  // 7) Retirada de las tres (solo por id capturado y código CERT-): las del AM impedirían eliminarlo (EXP-130).
  const retiradas = await retirarNc(run.db, [ncA, ncB, ncC]);
  comprobar(
    run,
    S,
    "las tres No Conformidades propias se retiran por id y código CERT-",
    retiradas === 3,
    `${retiradas} filas`,
  );
  const fueraDespues = await fueraDelRecorrido();
  comprobar(
    run,
    S,
    "las demás No Conformidades (no CERT-) no cambian: mismas filas y misma huella",
    fueraDespues.n === fueraAntes.n && fueraDespues.h === fueraAntes.h,
    `filas ${fueraAntes.n} → ${fueraDespues.n}`,
  );
}

// ── EXP-104: alta de un usuario técnico en la Lanzadera ──────────────────────────────────────────

const COLUMNAS_USUARIO_CERT = [
  "correousuario",
  "nombre",
  "usuariored",
  "matricula",
  "fechaalta",
  "activado",
  "esadministrador",
  "usuarioimborrable",
  "passwordnuncacaduca",
  "mantenerlanzaderaabierta",
  "tienequecambiarlacontrasenia",
  "permisosasignados",
  "paratareasprogramadas",
  "observaciones",
  "id",
];

async function usuarioDe(
  run: Run,
  correo: string,
): Promise<{ f: Fila; version: string } | undefined> {
  const { rows } = await sql<{
    f: Fila;
    version: string;
  }>`SELECT to_jsonb(u) AS f, u.xmin::text AS version
    FROM lanzadera_legacy.tbusuariosaplicaciones u WHERE u.correousuario = ${correo}`.execute(
    run.db,
  );
  return rows[0];
}
async function permisosDe(run: Run, correo: string): Promise<{ f: Fila; version: string }[]> {
  const { rows } = await sql<{
    f: Fila;
    version: string;
  }>`SELECT to_jsonb(p) AS f, p.xmin::text AS version
    FROM lanzadera_legacy.tbusuariosaplicacionespermisos p
    WHERE p.correousuario = ${correo} ORDER BY p.idaplicacion`.execute(run.db);
  return rows;
}

/**
 * usuario-tecnico.ts (tests/usuario-tecnico.test.ts, EXP-104): la API da de alta a una persona técnica en
 * `lanzadera_legacy.tbusuariosaplicaciones` y le asegura el permiso de la aplicación 19 en
 * `tbusuariosaplicacionespermisos`. Contra el ensayo solo con matrícula explícita; la automática `T-AUT-NNN` solo si
 * `run.tAut` (base desechable). Se comprueba la fila exacta (cada columna, el resto a NULL), la idempotencia del correo
 * existente (sin escribir), los rechazos (sin escribir), el 403 de quien no es tramitador y la auditoría web.
 */
export async function seccionUsuarioTecnico(run: Run): Promise<void> {
  const S = "usuario-tecnico";
  const ruta = "/api/usuarios-tecnicos";
  const noCert = sql`lower(x.correousuario) NOT LIKE ${PATRON_CORREO}`;
  const fueraAntes = [
    await huellaDe(run.db, "lanzadera_legacy.tbusuariosaplicaciones", noCert),
    await huellaDe(run.db, "lanzadera_legacy.tbusuariosaplicacionespermisos", noCert),
  ];
  const fueraIgual = async () => {
    const ahora = [
      await huellaDe(run.db, "lanzadera_legacy.tbusuariosaplicaciones", noCert),
      await huellaDe(run.db, "lanzadera_legacy.tbusuariosaplicacionespermisos", noCert),
    ];
    return canon(ahora) === canon(fueraAntes);
  };
  const quien = (
    await sql<{ id: number; nombre: string }>`SELECT id, nombre FROM expedientes.usuarios
      WHERE email = ${CORREO_CERT}`.execute(run.db)
  ).rows[0];
  const alta = (cuerpo: Record<string, unknown>) => () => peticion(run, "POST", ruta, cuerpo);

  // 1) Alta con matrícula explícita.
  const correo = nuevoCorreoAjeno(run, "1");
  const nombre = `Técnico ${run.marca} 1`;
  const matricula = `CERTM${randomBytes(4).toString("hex").toUpperCase()}`;
  const desde = ahoraMadrid();
  const creada = await ejecutar(
    run,
    S,
    "POST alta con matrícula explícita",
    null,
    alta({ nombre, correo, matricula }),
    201,
    "ignora",
  );
  await new Promise((r) => setTimeout(r, 1100));
  const hasta = ahoraMadrid();
  const id = cuerpoDe(creada).id;
  comprobarFila(run, S, "respuesta: creado, sin matrícula asignada", cuerpoDe(creada), {
    creado: true,
    matriculaAsignada: null,
  });
  const usuario = await usuarioDe(run, correo);
  const fila = usuario?.f ?? {};
  const alta19 = instante(fila.fechaalta);
  const conocidas = new Set(COLUMNAS_USUARIO_CERT);
  comprobar(
    run,
    S,
    "tbusuariosaplicaciones: la fila exacta (id de la identidad, activado -1, banderas a 0, observaciones, fechaalta de Madrid) y el resto de columnas a NULL",
    !!usuario &&
      fila.correousuario === correo &&
      fila.nombre === nombre &&
      fila.usuariored === matricula &&
      fila.matricula === matricula &&
      fila.id === id &&
      fila.activado === -1 &&
      fila.esadministrador === NO &&
      fila.usuarioimborrable === 0 &&
      fila.passwordnuncacaduca === 0 &&
      fila.mantenerlanzaderaabierta === 0 &&
      fila.tienequecambiarlacontrasenia === 0 &&
      fila.permisosasignados === 0 &&
      fila.paratareasprogramadas === 0 &&
      fila.observaciones === `Usuario dado de alta desde Expedientes por ${quien?.nombre}` &&
      !!alta19 &&
      alta19 >= desde &&
      alta19 <= hasta &&
      Object.entries(fila).every(([k, v]) => conocidas.has(k) || v === null),
    JSON.stringify(fila),
  );
  const permisos = await permisosDe(run, correo);
  comprobar(
    run,
    S,
    "tbusuariosaplicacionespermisos: una fila de la aplicación 19 con solo esusuariotecnico = «Sí»",
    permisos.length === 1 &&
      canon(permisos[0]?.f) ===
        canon({
          correousuario: correo,
          idaplicacion: 19,
          esusuarioadministrador: NO,
          esusuariocalidad: NO,
          esusuarioeconomia: NO,
          esusuariosecretaria: NO,
          esusuariotecnico: SI,
          esusuariosinacceso: NO,
          esusuariocalidadavisos: NO,
        }),
    JSON.stringify(permisos),
  );
  comprobar(
    run,
    S,
    "ninguna otra fila de la Lanzadera cambia (huella de lo que no es cert-)",
    await fueraIgual(),
    "cambió una fila ajena",
  );
  const auditoria = (
    await sql<{ n: number }>`SELECT count(*)::int AS n FROM expedientes.auditoria
      WHERE ruta = ${ruta} AND resultado = 201 AND actor_id = ${quien?.id ?? 0}
        AND detalle->>'operacion' = 'alta_usuario_tecnico' AND detalle->>'idUsuario' = ${String(id)}`.execute(
      run.db,
    )
  ).rows[0]?.n;
  comprobar(
    run,
    S,
    "expedientes.auditoria: la fila del alta, con su actor, en el esquema web (queda)",
    auditoria === 1,
    `${auditoria} filas`,
  );

  // 2) El mismo correo: solo asegura el permiso; no escribe nada (xmin igual).
  const repetida = await ejecutar(
    run,
    S,
    "POST alta del mismo correo",
    null,
    alta({ nombre: `${nombre} otro`, correo, matricula: `${matricula}X` }),
    200,
    "ignora",
  );
  comprobarFila(run, S, "respuesta: no creado (existente)", cuerpoDe(repetida), {
    creado: false,
    id: id as number,
    matriculaAsignada: null,
  });
  const usuario2 = await usuarioDe(run, correo);
  const permisos2 = await permisosDe(run, correo);
  comprobar(
    run,
    S,
    "el correo existente no cambia ni su fila ni su permiso (mismas filas y xmin)",
    usuario2?.version === usuario?.version &&
      canon(usuario2?.f) === canon(usuario?.f) &&
      permisos2.length === 1 &&
      permisos2[0]?.version === permisos[0]?.version,
    JSON.stringify([usuario2, permisos2]),
  );

  // 3) Rechazos: ni fila nueva ni cambios.
  const correoNombre = nuevoCorreoAjeno(run, "nombre");
  const correoMatricula = nuevoCorreoAjeno(run, "matricula");
  const r1 = await ejecutar(
    run,
    S,
    "POST nombre repetido (sin distinguir mayúsculas)",
    null,
    alta({
      nombre: nombre.toUpperCase(),
      correo: correoNombre,
      matricula: `CERTM${randomBytes(4).toString("hex")}`,
    }),
    409,
    "ignora",
  );
  comprobarFila(run, S, "mensaje de nombre repetido", cuerpoDe(r1), {
    error: MENSAJES_TECNICO.nombreRepetido,
  });
  const r2 = await ejecutar(
    run,
    S,
    "POST matrícula repetida",
    null,
    alta({ nombre: `Técnico ${run.marca} 2`, correo: correoMatricula, matricula }),
    409,
    "ignora",
  );
  comprobarFila(run, S, "mensaje de matrícula repetida", cuerpoDe(r2), {
    error: MENSAJES_TECNICO.matriculaRepetida,
  });
  const r3 = await ejecutar(
    run,
    S,
    "POST correo con formato no válido",
    null,
    alta({ nombre: `Técnico ${run.marca} 3`, correo: "sin-dominio", matricula: "CERTM-SIN" }),
    400,
    "ignora",
  );
  comprobarFila(run, S, "mensaje de formato de correo", cuerpoDe(r3), {
    error: MENSAJES_TECNICO.formatoCorreo,
  });
  comprobar(
    run,
    S,
    "los tres rechazos no escriben: ni usuario ni permiso nuevos y lo ajeno no cambia",
    (await usuarioDe(run, correoNombre)) === undefined &&
      (await usuarioDe(run, correoMatricula)) === undefined &&
      (await permisosDe(run, correoNombre)).length === 0 &&
      (await permisosDe(run, correoMatricula)).length === 0 &&
      (await fueraIgual()),
    "se escribió algo en un rechazo",
  );

  // 4) Sin permiso de tramitador: 403 y no escribe.
  const passwordTecnico = await prepararTecnico(run.db, run.datos);
  if (passwordTecnico === null) {
    omitir(
      run,
      S,
      "Permiso: una persona sin tramitador recibe 403",
      "no hay persona libre de la Lanzadera para la persona técnica",
    );
  } else {
    const login = await run.app.inject({
      method: "POST",
      url: "/api/auth/login",
      payload: { email: CORREO_TECNICO, password: passwordTecnico },
    });
    const cookie = login.cookies[0];
    comprobar(
      run,
      S,
      "Permiso: la persona técnica (perfil Consulta) inicia sesión",
      login.statusCode === 204 && !!cookie,
      `HTTP ${login.statusCode}`,
    );
    if (cookie) {
      const tecnico = { ...run, cookie: `${cookie.name}=${cookie.value}` };
      const correo403 = nuevoCorreoAjeno(run, "403");
      const r = await ejecutar(
        tecnico,
        S,
        "Permiso: sin tramitador, POST alta",
        null,
        () =>
          peticion(tecnico, "POST", ruta, {
            nombre: `Técnico ${run.marca} 4`,
            correo: correo403,
            matricula: "CERTM-403",
          }),
        403,
        "ignora",
      );
      comprobarFila(run, S, "Permiso: mensaje del alta", cuerpoDe(r), {
        error: MENSAJES_TECNICO.soloPerfil,
      });
      comprobar(
        run,
        S,
        "Permiso: no escribe nada",
        (await usuarioDe(run, correo403)) === undefined && (await fueraIgual()),
        "se escribió algo sin permiso",
      );
      await peticion(tecnico, "POST", "/api/auth/logout");
    }
  }

  // 5) Matrícula automática T-AUT-NNN: solo en la base desechable.
  if (!run.tAut) {
    omitir(
      run,
      S,
      "POST alta con matrícula automática T-AUT-NNN",
      "contra el ensayo solo con matrícula explícita (L3 de SANEAMIENTO); la automática se prueba en la base desechable",
    );
    return;
  }
  const maximo = Number(
    (
      await sql<{ m: string }>`SELECT coalesce(max(substring(v FROM 7)::integer), 0) AS m
        FROM (SELECT matricula AS v FROM lanzadera_legacy.tbusuariosaplicaciones
              UNION ALL SELECT usuariored FROM lanzadera_legacy.tbusuariosaplicaciones) x
        WHERE v ~* '^T-AUT-[0-9]{1,9}$'`.execute(run.db)
    ).rows[0]?.m,
  );
  const siguiente = `T-AUT-${String(maximo + 1).padStart(3, "0")}`;
  const correoAut = nuevoCorreoAjeno(run, "aut");
  const auto = await ejecutar(
    run,
    S,
    "POST alta sin matrícula (T-AUT, solo base desechable)",
    null,
    alta({ nombre: `Técnico ${run.marca} 5`, correo: correoAut, matricula: "" }),
    201,
    "ignora",
  );
  comprobarFila(run, S, `respuesta: matrícula asignada ${siguiente}`, cuerpoDe(auto), {
    creado: true,
    matriculaAsignada: siguiente,
  });
  const filaAut = (await usuarioDe(run, correoAut))?.f;
  comprobarFila(run, S, "la matrícula y el usuario de red de la fila son la asignada", filaAut, {
    matricula: siguiente,
    usuariored: siguiente,
  });
}

// ── EXP-130: eliminar con usos en otras aplicaciones ─────────────────────────────────────────────

async function conteosDe(run: Run, id: number): Promise<Record<string, number>> {
  const r: Record<string, number> = {};
  for (const tabla of POR_EXPEDIENTE) {
    r[tabla] = Number(
      (
        await sql<{
          n: string;
        }>`SELECT count(*) AS n FROM ${sql.table(`expedientes_legacy.${tabla}`)}
          WHERE idexpediente = ${id}`.execute(run.db)
      ).rows[0]?.n,
    );
  }
  return r;
}

/**
 * eliminar.ts + dependencias-externas (tests/eliminar-dependencias.test.ts, EXP-130): con una fila de HPS y otra de
 * No Conformidades que usan el basado, `DELETE` responde 409 con el texto exacto y no borra nada; sin ellas, el borrado
 * pasa. Se llega aquí con el basado vivo y colgando de su lote (el recorrido lo comprueba) y sin E2E vivo (lo dejó dado
 * de baja el Gestor E2E).
 */
export async function seccionEliminarExterno(
  run: Run,
  lote: number,
  basado: number,
): Promise<void> {
  const S = "eliminar-externo";
  const cab = await cabecera(run.db, basado);
  comprobar(
    run,
    S,
    "partida: el basado sigue vivo y vinculado a su lote",
    !!cab && cab.idexpedientepadre === lote,
    JSON.stringify({ existe: !!cab, padre: cab?.idexpedientepadre }),
  );
  const vivoE2e = Number(
    (
      await sql<{ n: string }>`SELECT (
          (SELECT count(*) FROM expedientes_legacy.tbe2eenlaces WHERE idexpediente = ${basado} AND fechabaja IS NULL) +
          (SELECT count(*) FROM expedientes_legacy.tbe2ecola WHERE idexpediente = ${basado}
             AND (estadoimportacion IS NULL OR estadoimportacion NOT IN (${sql.join(ESTADOS_IMPORTACION_TERMINALES)})))
        ) AS n`.execute(run.db)
    ).rows[0]?.n,
  );
  comprobar(
    run,
    S,
    "partida: el basado no tiene E2E vivo (enlaces dados de baja, sin cola pendiente), así que solo lo usan las filas de esta sección",
    vivoE2e === 0,
    `${vivoE2e} filas vivas`,
  );
  if (!cab) throw new Interrumpido("El basado ya no existe");

  const codigo = `${run.marca}-NC-EXT`;
  const ncId = await insertarNc(run, {
    codigo,
    expediente: String(cab.codexp ?? ""),
    idexpediente: basado,
    juridicaexp: null,
  });
  const hpsId = nuevoIdAjeno(run, "hps");
  await sql`INSERT INTO hpst_legacy.tbusuarios (id, nombre, apellido_1, apellido_2, idexpediente)
    VALUES (${hpsId}, ${run.marca}, 'Recorrido', 'Certificación', ${basado})`.execute(run.db);

  // Condor (S4): una solicitud sintética con id del rango alto, anotado ANTES de escribir, y la marca en el código.
  const condorId = nuevoIdAjeno(run, "condor");
  const codigoCondor = `${run.marca}-COND-EXT`;
  await sql`INSERT INTO condor_legacy.tbsolicitudes
    (idsolicitud, idexpediente, tiposolicitud, codigosolicitud, fechacreacion, usuariocreacion)
    VALUES (${condorId}, ${basado}, 'CERT', ${codigoCondor}, now(), 'certificacion')`.execute(
    run.db,
  );

  const antes = await conteosDe(run, basado);
  const rechazo = await ejecutar(
    run,
    S,
    "DELETE del basado con filas de HPS, No Conformidades y Condor",
    basado,
    () => peticion(run, "DELETE", URL_EXP(basado)),
    409,
    "no-registra",
  );
  const esperado = [
    "Este expediente se usa en otras aplicaciones y no se puede eliminar: HPS (1 fila), No Conformidades (1 fila) y Condor (1 fila).",
    "Este expediente está en uso por usuarios de HPS: ",
    `${run.marca} Recorrido Certificación`,
    "Este expediente tiene No Conformidades asociadas: ",
    codigo,
  ].join("\n");
  comprobarFila(run, S, "mensaje exacto: resumen y lista de cada aplicación", cuerpoDe(rechazo), {
    error: esperado,
  });
  comprobarIgual(
    run,
    S,
    "el rechazo no borra nada del basado",
    await conteosDe(run, basado),
    antes,
  );
  const siguen = await sql<{ nc: number; hps: number; condor: number }>`SELECT
      (SELECT count(*)::int FROM noconformidades_legacy.tbnoconformidades WHERE idnoconformidad = ${ncId}) AS nc,
      (SELECT count(*)::int FROM hpst_legacy.tbusuarios WHERE id = ${hpsId}) AS hps,
      (SELECT count(*)::int FROM condor_legacy.tbsolicitudes WHERE idsolicitud = ${condorId}) AS condor`.execute(
    run.db,
  );
  comprobar(
    run,
    S,
    "el rechazo no toca las filas de las otras aplicaciones",
    siguen.rows[0]?.nc === 1 && siguen.rows[0]?.hps === 1 && siguen.rows[0]?.condor === 1,
    JSON.stringify(siguen.rows[0]),
  );

  // Retiradas las filas (por id capturado y marca), el borrado pasa.
  const ncs = await retirarNc(run.db, [ncId]);
  const hps = await retirarHps(run.db, [hpsId], run.marca);
  const condor = await retirarCondor(run.db, [condorId]);
  comprobar(
    run,
    S,
    "se retiran la No Conformidad, el usuario de HPS y la solicitud de Condor propios",
    ncs === 1 && hps === 1 && condor === 1,
    `${ncs}, ${hps} y ${condor}`,
  );
  const baja = await ejecutar(
    run,
    S,
    "DELETE del basado sin usos",
    basado,
    () => peticion(run, "DELETE", URL_EXP(basado)),
    200,
    "no-registra",
  );
  comprobarFila(run, S, "respuesta: el eliminado y su lote", cuerpoDe(baja), {
    id: basado,
    idpadre: lote,
  });
  // Eliminar no toca el histórico de E2E (enlaces dados de baja y cola procesada): lo retira la limpieza final.
  const tras = await conteosDe(run, basado);
  comprobar(
    run,
    S,
    "ninguna tabla del expediente conserva filas del basado (salvo el histórico de E2E, que Eliminar no toca) y su lote sigue vivo",
    Object.entries(tras).every(
      ([tabla, n]) => n === 0 || tabla === "tbe2eenlaces" || tabla === "tbe2ecola",
    ) && (await conteosDe(run, lote)).tbexpedientes === 1,
    JSON.stringify(tras),
  );
}
