import type { AddressInfo, Socket } from "node:net";
import { setTimeout as esperar } from "node:timers/promises";
import Fastify from "fastify";
import { expect, it } from "vitest";
import { prepararCierre } from "../src/server/parada.js";

const TAMANO = 300_000;

/** Retrasa lo que el servidor escribe, como con un visitante lento: la respuesta está terminada y aún no ha salido. */
function escribirDespacio(socket: Socket, ms: number) {
  const escribir = socket._write.bind(socket);
  socket._write = (trozo, codificacion, fin) =>
    void setTimeout(() => escribir(trozo, codificacion, fin), ms);
  // Sin `_writev`, los trozos en espera también pasan por `_write`.
  socket._writev = undefined;
}

/** Pide una respuesta que sale despacio y cierra la app `antes` o `despues` de que el código la dé por terminada. */
async function cerrarMientrasSeEnvia(momento: "antes" | "despues") {
  const app = Fastify();
  const cerrar = prepararCierre(app);
  app.server.on("connection", (s) => escribirDespacio(s, 600));
  let avisar = () => {};
  const hito = new Promise<void>((r) => {
    avisar = r;
  });
  app.get("/", async (_peticion, reply) => {
    if (momento === "antes") {
      avisar();
      await esperar(300);
    } else setImmediate(avisar);
    return reply.send("a".repeat(TAMANO));
  });
  await app.listen({ port: 0, host: "127.0.0.1" });
  const { port } = app.server.address() as AddressInfo;
  const recibido = fetch(`http://127.0.0.1:${port}/`).then(
    async (r) => (await r.text()).length,
    () => 0,
  );
  await hito;
  const inicio = Date.now();
  await cerrar();
  return { recibido: await recibido, ms: Date.now() - inicio };
}

it.each(["antes", "despues"] as const)(
  "la respuesta llega entera si se cierra %s de terminarla, y la conexión no retiene el cierre",
  async (momento) => {
    const { recibido, ms } = await cerrarMientrasSeEnvia(momento);
    expect(recibido).toBe(TAMANO);
    expect(ms).toBeLessThan(6_000);
  },
  20_000,
);
