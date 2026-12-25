import { type AddressInfo, connect } from "node:net";
import type { FastifyInstance } from "fastify";
import { afterEach, beforeEach, expect, it } from "vitest";
import { conBd, crearApp, LUCIA, limpiarSuplantaciones, MARTA, sesionDe } from "./helpers.js";

let app: FastifyInstance;
let cookie = "";
beforeEach(async () => {
  app = await crearApp();
  await app.listen({ port: 0, host: "127.0.0.1" });
  ({ cookie } = await sesionDe(app, MARTA));
});
afterEach(() => app.close());

/** Por el socket: ningún cliente deja escribir así la línea de petición. */
function estado(ruta: string, cookie?: string): Promise<number> {
  const { port } = app.server.address() as AddressInfo;
  return new Promise((bien, mal) => {
    let texto = "";
    const s = connect(port, "127.0.0.1");
    s.on("error", mal);
    s.on("data", (d: Buffer) => {
      texto += d.toString();
    });
    s.on("close", () => bien(Number(texto.split(" ")[1])));
    const sesion = cookie ? `Cookie: ${cookie}\r\n` : "";
    s.write(`GET ${ruta} HTTP/1.1\r\nHost: x\r\n${sesion}Connection: close\r\n\r\n`);
  });
}

it.each([
  "/api/me",
  "/api/personas",
  "/api/resumen",
  "/api/avisos",
  "/api/suplantaciones",
  "/api/admin/personas/1/permisos",
])("%s responde lo mismo con la dirección completa en la línea de petición", async (ruta) => {
  const completa = `http://otro.invalid${ruta}`;
  expect(await estado(ruta)).toBe(401);
  expect(await estado(completa)).toBe(401);
  const normal = await estado(ruta, cookie);
  expect(normal).not.toBe(401);
  expect(await estado(completa, cookie)).toBe(normal);
});

it("viendo como otra persona, la auditoría guarda solo la ruta", async () => {
  // Borra también las sesiones: hay que volver a entrar.
  await limpiarSuplantaciones();
  ({ cookie } = await sesionDe(app, MARTA));
  const { id: sujetoId } = await conBd((db) =>
    db.selectFrom("usuarios").select("id").where("email", "=", LUCIA).executeTakeFirstOrThrow(),
  );
  const inicio = await app.inject({
    method: "POST",
    url: "/api/suplantacion",
    headers: { cookie },
    payload: { sujetoId, motivo: "Comprobar la auditoría", minutos: 15 },
  });
  expect(inicio.statusCode).toBeLessThan(300);
  for (const origen of ["http://otro.invalid", "HTTPS://otro.invalid:8443"]) {
    expect(await estado(`${origen}/api/avisos?a=http://x/y`, cookie)).toBe(200);
  }
  const rutas = await conBd((db) =>
    db.selectFrom("auditoria").select("ruta").where("metodo", "=", "GET").execute(),
  );
  expect(rutas.map((f) => f.ruta)).toEqual(["/api/avisos", "/api/avisos"]);
  await limpiarSuplantaciones();
});
