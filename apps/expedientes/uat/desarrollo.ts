import { execFileSync } from "node:child_process";
import { appendFileSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Page } from "@playwright/test";
import { EVIDENCIAS } from "./ayudas";
import { parteDeId } from "./partes";

/*
 * Utilidades de los casos D*: consultas SQL con el `psql` del contenedor desechable del UAT, órdenes de
 * Vitest y el registro de lo ejecutado en `uat/.resultados/evidencias/<id>.txt`.
 */

const RAIZ = join(import.meta.dirname, "..");
const SIN_COLOR = new RegExp(`${String.fromCharCode(27)}\\[[0-9;]*[A-Za-z]`, "g");

/** Quita colores y rutas locales: el texto va al repositorio. */
const limpiar = (texto: string) =>
  texto
    .replace(SIN_COLOR, "")
    .replaceAll(RAIZ.replaceAll("\\", "/"), "<repo>")
    .replaceAll(RAIZ, "<repo>")
    .replaceAll("\r\n", "\n");

export class Registro {
  private readonly ruta: string;
  constructor(readonly id: string) {
    this.ruta = join(EVIDENCIAS, `${id}.txt`);
    const parte = parteDeId(id)?.registro;
    if (!parte) throw new Error(`El caso ${id} no pertenece a ninguna parte de uat/partes.json`);
    writeFileSync(
      this.ruta,
      `Evidencia del caso ${id} (${parte}). Base y aplicación desechables, datos sintéticos.\n`,
    );
  }
  nota(texto: string) {
    appendFileSync(this.ruta, `\n== ${texto}\n`);
  }
  literal(titulo: string, cuerpo: string) {
    appendFileSync(this.ruta, `\n$ ${titulo}\n${limpiar(cuerpo).trimEnd()}\n`);
  }
}

/** Ejecuta SQL con `psql` en el contenedor (salida sin alinear, con cabecera) y la registra. */
export function psql(
  registro: Registro,
  sql: string,
): { columnas: string[]; filas: string[][]; texto: string } {
  const contenedor = process.env.UAT_CONTENEDOR;
  if (!contenedor) throw new Error("Falta UAT_CONTENEDOR");
  const texto = execFileSync(
    "docker",
    [
      "exec",
      contenedor,
      "psql",
      "-U",
      "postgres",
      "-d",
      "expedientes",
      "-A",
      "-F",
      "¦",
      "-P",
      "footer=off",
      "-c",
      sql,
    ],
    { encoding: "utf8" },
  );
  registro.literal(`psql -U postgres -d expedientes -c "${sql}"`, texto);
  const lineas = texto.replaceAll("\r\n", "\n").trimEnd().split("\n");
  const [cabecera = "", ...cuerpo] = lineas;
  return { columnas: cabecera.split("¦"), filas: cuerpo.map((l) => l.split("¦")), texto };
}

/**
 * Hace lo que el proceso de Automatización al entregar las filas pendientes de esas raíces: quedan «Enviado», con
 * su fecha, y la raíz guarda en `HashUltimaExportacion` el hash de la última. En la UAT nadie consume la cola.
 */
export function entregarPendientes(registro: Registro, ...raices: (number | string)[]): void {
  const pendientes = `idexpediente IN (${raices.join(", ")}) AND estado = 'Pendiente'`;
  psql(
    registro,
    `WITH ultima AS (SELECT DISTINCT ON (idexpediente) idexpediente, hashdetectado FROM expedientes_legacy.tbe2ecola WHERE ${pendientes} ORDER BY idexpediente, idcola DESC), hashes AS (UPDATE expedientes_legacy.tbexpedientes e SET hashultimaexportacion = u.hashdetectado FROM ultima u WHERE e.idexpediente = u.idexpediente) UPDATE expedientes_legacy.tbe2ecola SET estado = 'Enviado', fechaprocesado = now() AT TIME ZONE 'Europe/Madrid' WHERE ${pendientes};`,
  );
}

const CACHE = "expedientes_legacy.tbexpedientesconentidades";

/**
 * La web no escribe `TbExpedientesConEntidades` (opción B de SANEAMIENTO): la semilla no la
 * puebla. Para comprobar que ninguna operación la toca se siembra una fila desfasada de un expediente
 * (como la dejaría otra aplicación Access) y después se verifica que sigue igual.
 */
export function sembrarCacheDesfasada(registro: Registro, idExpediente: number): string[] {
  psql(
    registro,
    `INSERT INTO ${CACHE} (idexpediente, ejercito, cadenapecal, cadenahitos, tipoparalista, cadenacontratistas) VALUES (${idExpediente}, 'DESFASADO', 'DESFASADO', 'DESFASADO', 'AM', 'DESFASADO');`,
  );
  return ["DESFASADO", "DESFASADO", "DESFASADO", "AM", "DESFASADO"];
}

/** Fila de la caché de un expediente (`[]` si no tiene), con las mismas columnas que `sembrarCacheDesfasada`. */
export function cacheDe(registro: Registro, idExpediente: number): string[][] {
  return psql(
    registro,
    `SELECT ejercito, cadenapecal, cadenahitos, tipoparalista, cadenacontratistas FROM ${CACHE} WHERE idexpediente = ${idExpediente};`,
  ).filas;
}

/** Retira la fila sembrada para que no afecte a los casos siguientes. */
export function retirarCache(registro: Registro, idExpediente: number): void {
  psql(registro, `DELETE FROM ${CACHE} WHERE idexpediente = ${idExpediente};`);
}

/** Número de filas de la caché en toda la tabla. */
export function filasDeCache(registro: Registro): string {
  return psql(registro, `SELECT count(*) FROM ${CACHE};`).filas[0]?.[0] ?? "";
}

/** Lanza Vitest sobre las pruebas del repositorio, registra la salida y devuelve su resumen de pruebas. */
export function vitest(registro: Registro, ...args: string[]): string {
  try {
    return lanzarVitest(registro, args);
  } catch (e) {
    // Con la máquina cargada, el PostgreSQL desechable de las pruebas puede tardar más de 30 s en arrancar.
    if (!String(e).includes("no respondió")) throw e;
    registro.nota("Reintento: el PostgreSQL desechable de Vitest no arrancó a tiempo");
    return lanzarVitest(registro, args);
  }
}

function lanzarVitest(registro: Registro, args: string[]): string {
  const orden = ["node_modules/vitest/vitest.mjs", "run", "--maxWorkers=3", ...args];
  let salida: string;
  try {
    salida = execFileSync(process.execPath, orden, {
      cwd: RAIZ,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
      env: { ...process.env, NO_COLOR: "1", FORCE_COLOR: "0" },
      timeout: 600_000,
    });
  } catch (e) {
    const fallo = e as { stdout?: string; stderr?: string };
    registro.literal(
      `node_modules/.bin/vitest run ${args.join(" ")}`,
      `${fallo.stdout ?? ""}${fallo.stderr ?? ""}`,
    );
    throw new Error(
      `Vitest falló${`${fallo.stdout ?? ""}${fallo.stderr ?? ""}`.includes("PostgreSQL de pruebas no respondió") ? " (no respondió)" : ""}: ${args.join(" ")}`,
    );
  }
  registro.literal(`node_modules/.bin/vitest run ${args.join(" ")}`, salida);
  const resumen = limpiar(salida).match(/^\s*Tests\s+(.*)$/m);
  if (!resumen?.[1]) throw new Error(`Sin resumen de pruebas: ${args.join(" ")}`);
  return resumen[1].trim();
}

/** Mensajes del registro de la aplicación (JSON de pino) que contienen `texto`, sin el nombre de la máquina. */
export function lineasDeRegistro(registro: Registro, texto: string): Record<string, unknown>[] {
  const ruta = process.env.UAT_APP_LOG;
  if (!ruta) throw new Error("Falta UAT_APP_LOG");
  const encontradas: Record<string, unknown>[] = [];
  for (const linea of readFileSync(ruta, "utf8").split("\n")) {
    if (!linea.includes(texto)) continue;
    try {
      const { level, time, pid, hostname, reqId, ...resto } = JSON.parse(linea) as Record<
        string,
        unknown
      >;
      encontradas.push(resto);
    } catch {
      // línea que no es JSON
    }
  }
  registro.literal(
    `grep "${texto}" <registro de la aplicación>  (sin level, time, pid, hostname ni reqId)`,
    encontradas.map((l) => JSON.stringify(l)).join("\n") || "(sin coincidencias)",
  );
  return encontradas;
}

/**
 * Aplica un fichero de preparación de `uat/datos/` en la base del contenedor. Lo usan las suites cuya
 * preparación no debe verse en las demás partes (alta: sus expedientes cambiarían los totales del
 * buscador); debe ser idempotente.
 */
export function aplicarPreparacion(archivo: string): void {
  const contenedor = process.env.UAT_CONTENEDOR;
  if (!contenedor) throw new Error("Falta UAT_CONTENEDOR");
  execFileSync(
    "docker",
    [
      "exec",
      "-i",
      contenedor,
      "psql",
      "-U",
      "postgres",
      "-d",
      "expedientes",
      "-v",
      "ON_ERROR_STOP=1",
    ],
    { input: readFileSync(join(RAIZ, "uat", "datos", archivo), "utf8") },
  );
}

/**
 * Da de alta por la API un Acuerdo Marco propio del caso (código único) y devuelve su id. Cada caso del
 * alta crea así sus datos, en lugar de apoyarse en lo que dejó otro caso.
 */
export async function altaAmPorApi(
  page: Page,
  registro: Registro,
  datos: { titulo: string; codexp: string },
): Promise<number> {
  const { cuerpo } = await (
    await page.request.get("/api/expedientes/alta/propuesta?tipo=am")
  ).json();
  const alta = await page.request.post("/api/expedientes", {
    data: {
      ...cuerpo,
      tipoAlta: "am",
      idexpedientepadre: null,
      titulo: datos.titulo,
      codexp: datos.codexp,
      ambito: "DEFENSA",
      aplicaestado: "Sí",
      agedys: "no",
    },
  });
  registro.literal(
    `POST /api/expedientes (AM ${datos.codexp}) -> ${alta.status()}`,
    await alta.text(),
  );
  if (alta.status() !== 201)
    throw new Error(`El alta del AM ${datos.codexp} devolvió ${alta.status()}`);
  return (await alta.json()).id;
}

/** Da de alta por la API un lote derivado de `padre` (con la propuesta de la web) y devuelve su id. */
export async function altaLotePorApi(
  page: Page,
  registro: Registro,
  padre: number,
  datos: { titulo: string; nemotecnico: string; ordinal?: string },
): Promise<number> {
  const propuesta = await page.request.get(
    `/api/expedientes/alta/propuesta?tipo=lote&padre=${padre}`,
  );
  if (propuesta.status() !== 200)
    throw new Error(`La propuesta del lote devolvió ${propuesta.status()}`);
  const { cuerpo } = await propuesta.json();
  const alta = await page.request.post("/api/expedientes", {
    data: {
      ...cuerpo,
      tipoAlta: "lote",
      idexpedientepadre: padre,
      npedido: "",
      codproyecto: "",
      titulo: datos.titulo,
      nemotecnico: datos.nemotecnico,
      ...(datos.ordinal ? { ordinal: datos.ordinal } : {}),
    },
  });
  registro.literal(
    `POST /api/expedientes (lote ${datos.nemotecnico}) -> ${alta.status()}`,
    await alta.text(),
  );
  if (alta.status() !== 201)
    throw new Error(`El alta del lote ${datos.nemotecnico} devolvió ${alta.status()}`);
  return (await alta.json()).id;
}
