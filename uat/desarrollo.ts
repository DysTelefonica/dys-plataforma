import { execFileSync } from "node:child_process";
import { appendFileSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { EVIDENCIAS } from "./ayudas";

/*
 * Utilidades de los casos D*: consultas SQL con el `psql` del contenedor desechable del UAT, órdenes de
 * Vitest y el registro de lo ejecutado en `docs/uat/evidencias/<id>.txt`.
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
    const parte = id.startsWith("B")
      ? "UAT del buscador de expedientes"
      : id.startsWith("A")
        ? "UAT del alta de expedientes"
        : "UAT de la ficha del expediente";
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
 * Aplica un fichero de preparación de `docs/uat/` en la base del contenedor. Lo usan las suites cuya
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
    { input: readFileSync(join(RAIZ, "docs", "uat", archivo), "utf8") },
  );
}
