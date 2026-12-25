import { type AddressInfo, connect } from "node:net";
import Fastify, { type FastifyInstance } from "fastify";
import { afterEach, expect, it } from "vitest";
import { leerCuerpoRechazado } from "../cuerpo-rechazado.js";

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
    app = Fastify({ bodyLimit: 1024 });
    leerCuerpoRechazado(app);
    app.post("/", async () => "no debe llegar");
    app.get("/", async () => "ok");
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
      s.write(`POST / HTTP/1.1\r\nHost: x\r\nContent-Type: application/json\r\n${resto}`);
      // En la misma conexión: solo contesta si lo anterior se ha leído entero.
      s.write("GET / HTTP/1.1\r\nHost: x\r\nConnection: close\r\n\r\n");
    });
    expect(estados).toEqual(["413", "200"]);
  },
);

it("en las demás respuestas no toca el cierre que pida la aplicación", async () => {
  app = Fastify();
  leerCuerpoRechazado(app);
  app.get("/", async (_peticion, reply) => reply.header("connection", "close").send("ok"));
  expect((await app.inject("/")).headers.connection).toBe("close");
});
