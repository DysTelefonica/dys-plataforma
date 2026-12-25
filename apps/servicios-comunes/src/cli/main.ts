#!/usr/bin/env node
import variablesCss from "../../../../paquetes/ui/src/variables.css";
import { ejecutar } from "./ejecutar.js";

/*
 * Lo único que toca el sistema: la salida, el entorno y el código de salida. Un ejecutable de Windows solo
 * tiene que empaquetar este fichero ya compilado (dist/cli/desarrollo.cjs) junto con Node.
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
  // Una tubería cerrada por el otro extremo (`| head`) no es un error del CLI.
  for (const flujo of [process.stdout, process.stderr]) {
    flujo.on("error", (e: NodeJS.ErrnoException) => {
      if (e.code !== "EPIPE") throw e;
    });
  }
  ejecutar(process.argv.slice(2), {
    env: process.env,
    fetch: (url, init) => fetch(url, init),
    out: (texto) => void process.stdout.write(texto),
    err: (texto) => void process.stderr.write(texto),
    ahora: () => new Date(),
    variablesCss,
  }).then((codigo) => {
    process.exitCode = codigo;
  });
}
