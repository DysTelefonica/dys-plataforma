#!/usr/bin/env node
import { crearAlmacenWindows } from "./almacen-windows.js";
import { ejecutar } from "./ejecutar.js";
import { crearInstaladorWindows } from "./instalador-windows.js";
import { crearSincronizadorGit } from "./sincronizar.js";
import { leerOculto } from "./terminal.js";

/*
 * Lo único que toca el sistema: la salida, la terminal y el código de salida. Se empaqueta, ya compilado, en
 * dist/cli/dys.cjs: un solo fichero que solo necesita Node.
 */

const MINIMO_NODE = 20;

if (Number(process.versions.node.split(".")[0]) < MINIMO_NODE) {
  process.stderr.write(
    `Hace falta Node ${MINIMO_NODE} o posterior (aquí hay ${process.versions.node}).\n`,
  );
  process.exitCode = 2;
} else {
  // En Node 20 `fetch` avisa de que es experimental; ese ruido en el error estándar confunde a quien lee la salida.
  const emitir = process.emitWarning;
  process.emitWarning = ((aviso: string | Error, ...resto: unknown[]) => {
    if (String(typeof aviso === "string" ? aviso : aviso.message).includes("Fetch API")) return;
    return (emitir as (...a: unknown[]) => void).call(process, aviso, ...resto);
  }) as typeof process.emitWarning;
  // Una tubería cerrada por el otro extremo (`| head`) no es un error de dys.
  for (const flujo of [process.stdout, process.stderr]) {
    flujo.on("error", (e: NodeJS.ErrnoException) => {
      if (e.code !== "EPIPE") throw e;
    });
  }
  ejecutar(process.argv.slice(2), {
    fetch: (url, init) => fetch(url, init),
    out: (texto) => void process.stdout.write(texto),
    err: (texto) => void process.stderr.write(texto),
    ahora: () => new Date(),
    almacen: crearAlmacenWindows(),
    instalador: process.platform === "win32" ? crearInstaladorWindows() : undefined,
    programa: process.argv[1] ?? "dys.cjs",
    terminal: process.stdin.isTTY === true && process.stdout.isTTY === true,
    pedirToken: () => leerOculto(process.stdin, process.stdout, "Token: "),
    sincronizador: crearSincronizadorGit(),
  }).then((codigo) => {
    process.exitCode = codigo;
  });
}
