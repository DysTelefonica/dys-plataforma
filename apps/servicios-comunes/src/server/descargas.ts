import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import type { FastifyInstance } from "fastify";

/*
 * Las descargas de `dys`: exactamente dos ficheros, con nombre fijo, salidos de la compilación del CLI (`cli:build`).
 * Es código público y no pide sesión; la puerta lo publica en `/desarrollo/descargas/dys/`. El nombre pedido nunca
 * forma parte de una ruta del disco: solo se busca en esta lista, así que no hay camino que recorrer. Cualquier otra
 * cosa bajo `/descargas/` es un 404 (también con la web delante, que de otro modo contestaría con su página).
 */

/** `dist/cli` junto a `dist/server`. En desarrollo apunta a `src/cli`, donde no hay nada que servir: 404. */
const CARPETA = fileURLToPath(new URL("../cli/", import.meta.url));

const FICHEROS = new Map([
  ["dys/version.json", { fichero: "version.json", tipo: "application/json; charset=utf-8" }],
  [
    "dys/dys.cjs",
    {
      fichero: "dys.cjs",
      tipo: "text/javascript; charset=utf-8",
      // Que el navegador lo guarde en vez de enseñarlo.
      descarga: 'attachment; filename="dys.cjs"',
    },
  ],
]);

export function registrarDescargas(app: FastifyInstance, carpeta: string = CARPETA): void {
  app.route({
    method: ["GET", "HEAD"],
    url: "/descargas/*",
    handler: async (request, reply) => {
      const pedido = (request.params as { "*": string })["*"];
      const f = FICHEROS.get(pedido);
      let cuerpo: Buffer | undefined;
      if (f) {
        cuerpo = await readFile(join(carpeta, f.fichero)).catch((e: NodeJS.ErrnoException) => {
          // Sin publicar es un 404; cualquier otro fallo es del servidor: se registra y sale como 500.
          if (e.code === "ENOENT") return undefined;
          throw e;
        });
      }
      if (!f || !cuerpo) return reply.code(404).send({ error: "Not Found" });
      reply
        .header("content-type", f.tipo)
        .header("cache-control", "no-cache")
        .header("x-content-type-options", "nosniff");
      if ("descarga" in f) reply.header("content-disposition", f.descarga);
      return reply.send(cuerpo);
    },
  });
}
