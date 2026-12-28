import { type AddressInfo, connect } from "node:net";
import type { FastifyInstance } from "fastify";
import { afterEach, expect, it } from "vitest";
import { crearApp } from "./helpers.js";

let app: FastifyInstance;
afterEach(() => app.close());

const GRANDE = "a".repeat(5 * 1024 * 1024);
const trozo = (t: string) => `${Buffer.byteLength(t).toString(16)}\r\n${t}\r\n`;

it.each([
  ["con su tamaño", `Content-Length: ${GRANDE.length}\r\n\r\n${GRANDE}`],
  ["a trozos", `Transfer-Encoding: chunked\r\n\r\n${trozo(GRANDE)}0\r\n\r\n`],
])(
  "un cuerpo demasiado grande, %s, da 413 y se lee hasta el final sin cortar la conexión",
  async (_caso, resto) => {
    app = await crearApp();
    await app.listen({ port: 0, host: "127.0.0.1" });
    const { port } = app.server.address() as AddressInfo;
    const estados = await new Promise<string[]>((bien, mal) => {
      let texto = "";
      const s = connect(port, "127.0.0.1");
      s.on("error", mal);
      s.on("data", (d: Buffer) => {
        texto += d.toString();
      });
      s.on("close", () => bien([...texto.matchAll(/HTTP\/1\.1 (\d+)/g)].map((m) => m[1] ?? "")));
      s.write(
        `POST /api/auth/login HTTP/1.1\r\nHost: x\r\nSec-Fetch-Site: same-origin\r\nContent-Type: application/json\r\n${resto}`,
      );
      // En la misma conexión: solo contesta si lo anterior se ha leído entero.
      s.write("GET /api/healthz HTTP/1.1\r\nHost: x\r\nConnection: close\r\n\r\n");
    });
    expect(estados).toEqual(["413", "200"]);
  },
);
