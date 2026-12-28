import { createHash } from "node:crypto";
import { mkdir, readdir, readFile, rename, rm, rmdir, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { ErrorDys } from "./errores.js";
import { linea } from "./salida.js";
import {
  type EntornoDys,
  type Instalador,
  type PathUsuario,
  type Resultado,
  VERSION_DYS,
} from "./tipos.js";

/*
 * Instalar, desinstalar y el cambio de un fichero de una vez. `dys` vive en `%LOCALAPPDATA%\Programs\dys` con un
 * `dys.cmd` (para cmd y PowerShell) y un `dys` (para Git Bash) al lado, y esa carpeta va en el `Path` del usuario.
 * Todo lo que toca el sistema entra por `EntornoDys.instalador`, así que esto se prueba en cualquier sistema.
 */

/** Un fallo del instalador, con un mensaje que se puede enseñar tal cual. */
export class ErrorInstalador extends Error {}

const AVISO_NODE = "dys necesita Node 20 o posterior y no lo encuentro en el Path de esta ventana.";

/*
 * `(goto) 2>nul &` cierra el fichero por lotes antes de ejecutar `node`: así `dys desinstalar` puede borrar este mismo
 * `dys.cmd` sin que cmd proteste al volver, y el código de salida de `node` es el de `dys`.
 */
export const DYS_CMD = [
  "@echo off",
  `where node >nul 2>nul || (>&2 echo ${AVISO_NODE}& exit /b 1)`,
  '(goto) 2>nul & node "%~dp0dys.cjs" %*',
  "",
].join("\r\n");

export const DYS_SH = [
  "#!/bin/sh",
  `command -v node >/dev/null 2>&1 || { echo "${AVISO_NODE}" >&2; exit 1; }`,
  'exec node "$(dirname "$0")/dys.cjs" "$@"',
  "",
].join("\n");

/** Lo que `instalar` deja en la carpeta, y lo único que `desinstalar` quita de ella. */
const FICHEROS = ["dys.cjs", "dys.cmd", "dys"] as const;

export const sinInstalador = (): ErrorDys =>
  new ErrorDys(
    "no_windows",
    "dys solo se instala en Windows: este equipo no lo es y no he cambiado nada.",
    1,
    [
      "Aquí puede ejecutarlo con `node dys.cjs <orden>`, pero la entrada necesita el almacén de credenciales de Windows.",
    ],
  );

/* ---- el Path de usuario ---- */

/** Una entrada del Path para compararla: sin comillas, sin barra final y sin mayúsculas. */
const normal = (entrada: string): string =>
  entrada
    .trim()
    .replace(/^"(.*)"$/, "$1")
    .replace(/[\\/]+$/, "")
    .toLowerCase();

const estaEn = (valor: string, carpeta: string): boolean =>
  valor.split(";").some((e) => normal(e) !== "" && normal(e) === normal(carpeta));

/**
 * El Path con la carpeta al final, o `undefined` si ya estaba. Todo lo demás, tal cual y en su orden; si acababa en
 * `;` sigue acabando en `;`, así `sinCarpeta` deja el valor exactamente como estaba.
 */
export function conCarpeta(valor: string, carpeta: string): string | undefined {
  if (estaEn(valor, carpeta)) return undefined;
  if (valor === "") return carpeta;
  return valor.endsWith(";") ? `${valor}${carpeta};` : `${valor};${carpeta}`;
}

/** El Path sin las entradas que son la carpeta, o `undefined` si no estaba. Todo lo demás, tal cual y en su orden. */
export function sinCarpeta(valor: string, carpeta: string): string | undefined {
  if (!estaEn(valor, carpeta)) return undefined;
  return valor
    .split(";")
    .filter((e) => normal(e) === "" || normal(e) !== normal(carpeta))
    .join(";");
}

async function leerPath(inst: Instalador): Promise<PathUsuario | undefined> {
  try {
    return await inst.leerPath();
  } catch (e) {
    if (!(e instanceof ErrorInstalador)) throw e;
    throw new ErrorDys(
      "path_ilegible",
      "No se ha podido leer el Path de su usuario, y no lo cambio sin leerlo.",
      1,
      [e.message, "No se ha cambiado nada."],
    );
  }
}

async function escribirPath(inst: Instalador, path: PathUsuario, quedo: string): Promise<void> {
  try {
    await inst.escribirPath(path);
  } catch (e) {
    if (!(e instanceof ErrorInstalador)) throw e;
    throw new ErrorDys("path_no_escrito", "No se ha podido cambiar el Path de su usuario.", 1, [
      e.message,
      quedo,
    ]);
  }
}

/* ---- ficheros ---- */

/** El fichero entero de una vez: se escribe al lado y se renombra encima, así nunca queda a medias. */
export async function reemplazar(destino: string, contenido: string | Uint8Array): Promise<void> {
  const provisional = `${destino}.nuevo`;
  try {
    await writeFile(provisional, contenido);
    await rename(provisional, destino);
  } catch (e) {
    await rm(provisional, { force: true }).catch(() => {});
    throw e;
  }
}

/** Si dos rutas son el mismo sitio, sin fijarse en mayúsculas (Windows no se fija). */
export const mismoSitio = (a: string, b: string): boolean =>
  resolve(a).toLowerCase() === resolve(b).toLowerCase();

const sinPermiso = (carpeta: string) =>
  new ErrorDys("no_se_pudo_instalar", `No se ha podido escribir en ${linea(carpeta, 200)}.`, 1, [
    "Compruebe que esa carpeta es suya y que ningún programa la tiene abierta.",
  ]);

/* ---- las órdenes ---- */

export async function instalar(env: EntornoDys, entrado: boolean): Promise<Resultado> {
  const inst = env.instalador;
  if (!inst) throw sinInstalador();
  if (inst.carpeta === "") {
    throw new ErrorDys(
      "sin_carpeta",
      "No encuentro la carpeta de programas de su usuario (LOCALAPPDATA).",
      1,
      ["No se ha cambiado nada."],
    );
  }
  let bytes: Buffer;
  try {
    bytes = await readFile(env.programa);
  } catch {
    throw new ErrorDys(
      "no_se_pudo_leer",
      "No se ha podido leer el fichero dys.cjs que se está ejecutando.",
      1,
      [
        "Ejecute `node dys.cjs instalar` desde la carpeta en la que lo descargó. No se ha cambiado nada.",
      ],
    );
  }
  // Primero el Path: si no se puede leer, no se escribe nada (ni ficheros ni Path).
  const path = await leerPath(inst);
  const destino = join(inst.carpeta, "dys.cjs");
  try {
    await mkdir(inst.carpeta, { recursive: true });
    if (!mismoSitio(env.programa, destino)) await reemplazar(destino, bytes);
    await reemplazar(join(inst.carpeta, "dys.cmd"), DYS_CMD);
    await reemplazar(join(inst.carpeta, "dys"), DYS_SH);
  } catch {
    throw sinPermiso(inst.carpeta);
  }
  const nuevo = conCarpeta(path?.valor ?? "", inst.carpeta);
  if (nuevo !== undefined) {
    await escribirPath(
      inst,
      { valor: nuevo, tipo: path?.tipo ?? "String" },
      "Los ficheros ya están copiados; el Path queda como estaba. Repita la orden.",
    );
  }
  const huella = createHash("sha256").update(bytes).digest("hex");
  return {
    datos: {
      carpeta: inst.carpeta,
      version: VERSION_DYS,
      sha256: huella,
      pathAnadido: nuevo !== undefined,
    },
    texto: [
      `dys ${VERSION_DYS} instalado en ${linea(inst.carpeta, 200)}.`,
      `Huella sha256 del fichero instalado: ${huella}`,
      "Compárela con la de version.json de la Lanzadera: la huella solo detecta una descarga dañada, no una suplantada.",
      nuevo !== undefined
        ? "He añadido esa carpeta al Path de su usuario (no hace falta ser administrador)."
        : "Esa carpeta ya estaba en el Path de su usuario: no he añadido nada.",
      "Abra una ventana nueva (PowerShell, cmd o Git Bash): las que ya están abiertas no ven el cambio.",
    ],
    siguiente: [entrado ? "dys" : "dys entrar <dirección>"],
    avisos: [],
  };
}

export async function desinstalar(env: EntornoDys): Promise<Resultado> {
  const inst = env.instalador;
  if (!inst) throw sinInstalador();
  // Todo lo que se puede comprobar, antes de cambiar nada.
  const antes = await readdir(inst.carpeta).catch((e: NodeJS.ErrnoException) => {
    if (e.code === "ENOENT") return [] as string[];
    throw new ErrorDys(
      "carpeta_ilegible",
      `No se ha podido mirar la carpeta ${linea(inst.carpeta, 200)}.`,
      1,
      ["No se ha cambiado nada."],
    );
  });
  const path = await leerPath(inst);
  const nuevo = path ? sinCarpeta(path.valor, inst.carpeta) : undefined;
  if (path && nuevo !== undefined) {
    await escribirPath(inst, { valor: nuevo, tipo: path.tipo }, "No se ha borrado ningún fichero.");
  }
  const propios = new Set<string>([...FICHEROS, ...FICHEROS.map((f) => `${f}.nuevo`)]);
  const mios = antes.filter((f) => propios.has(f));
  const quedan = antes.filter((f) => !propios.has(f));
  try {
    for (const f of mios) await rm(join(inst.carpeta, f));
    if (mios.length > 0 && quedan.length === 0) await rmdir(inst.carpeta);
  } catch {
    throw new ErrorDys(
      "no_se_pudo_borrar",
      `No se ha podido borrar todo lo de ${linea(inst.carpeta, 200)}.`,
      1,
      [
        nuevo !== undefined
          ? "Su entrada del Path ya está quitada; quedan ficheros en esa carpeta."
          : "Quedan ficheros en esa carpeta; el Path no tenía su entrada.",
        "Cierre lo que los tenga abiertos y repita la orden, o borre la carpeta a mano.",
      ],
      ["node dys.cjs desinstalar"],
    );
  }
  const habia = mios.length > 0 || nuevo !== undefined;
  const recuerdo =
    "El token no se ha quitado: se quita con `dys salir` (sin dys instalado, con `node dys.cjs salir`).";
  return {
    datos: { quitado: habia, carpeta: inst.carpeta, pathQuitado: nuevo !== undefined, quedan },
    texto: habia
      ? [
          `dys desinstalado: he quitado ${quedan.length === 0 ? "la carpeta" : "sus ficheros de la carpeta"} ${linea(inst.carpeta, 200)} y su entrada del Path de su usuario.`,
          ...(quedan.length > 0
            ? [
                `No he borrado lo demás que hay en esa carpeta (${quedan.map((q) => linea(q, 60)).join(", ")}).`,
              ]
            : []),
          "No he tocado nada más.",
          recuerdo,
        ]
      : ["dys no estaba instalado en este equipo: no he tocado nada.", recuerdo],
    siguiente: [],
    avisos: [],
  };
}
