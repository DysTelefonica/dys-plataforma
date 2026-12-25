import { type AddressInfo, connect } from "node:net";
import { afterEach, expect, it } from "vitest";
import { buildApp } from "../src/server/app.js";
import { loadConfig } from "../src/server/config.js";
import { PANTALLAZO_MAX_BYTES } from "../src/shared/tablero.js";
import { CABECERA_PASE, crearClaves, entorno, firmarPase } from "./ayudas.js";

/* Se rechaza antes de mirar la tarea: no llega a una base de datos (el puerto 1 no lo escucha nadie). */

let app: Awaited<ReturnType<typeof buildApp>>;
afterEach(() => app.close());

const GRANDE = Buffer.alloc(PANTALLAZO_MAX_BYTES + 1, "a");
const tamano = GRANDE.length.toString(16);

it.each([
  ["con su tamaño", `Content-Length: ${GRANDE.length}\r\n\r\n`, ""],
  ["a trozos", `Transfer-Encoding: chunked\r\n\r\n${tamano}\r\n`, "\r\n0\r\n\r\n"],
])(
  "un pantallazo de más de 5 MB, %s, da siempre 413 y no corta la conexión",
  async (_caso, antes, despues) => {
    const claves = await crearClaves();
    app = await buildApp(
      loadConfig(
        entorno({
          DATABASE_URL: "postgres://persona_prueba@127.0.0.1:1/base",
          LANZADERA_JWKS: JSON.stringify(claves.jwks),
        }),
      ),
    );
    await app.listen({ port: 0, host: "127.0.0.1" });
    const { port } = app.server.address() as AddressInfo;
    const pase = await firmarPase(claves, { adminGeneral: true });
    const recibido = await new Promise<string>((bien, mal) => {
      let texto = "";
      const s = connect(port, "127.0.0.1");
      s.on("error", mal);
      s.on("data", (d: Buffer) => {
        texto += d.toString();
      });
      s.on("close", () => bien(texto));
      s.write(
        `POST /api/tareas/1/pantallazos HTTP/1.1\r\nHost: x\r\nSec-Fetch-Site: same-origin\r\n${CABECERA_PASE}: ${pase}\r\nContent-Type: image/png\r\n${antes}`,
      );
      s.write(GRANDE);
      // En la misma conexión: solo contesta si lo anterior se ha leído entero.
      s.write(`${despues}GET /api/healthz HTTP/1.1\r\nHost: x\r\nConnection: close\r\n\r\n`);
    });
    expect([...recibido.matchAll(/HTTP\/1\.1 (\d+)/g)].map((m) => m[1])).toEqual(["413", "200"]);
    expect(recibido).toContain("El pantallazo supera el máximo permitido.");
  },
);
