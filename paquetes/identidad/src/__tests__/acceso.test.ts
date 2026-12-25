import { connect } from "node:net";
import Fastify, { type FastifyInstance } from "fastify";
import { afterEach, describe, expect, it, type Mock, vi } from "vitest";
import { esApi, METODOS_SEGUROS, registrarAcceso, rutaDe } from "../acceso.js";
import type { IdentidadRegistrada, ResolverIdentidad } from "../puerto.js";

const crearIdentidad = (): IdentidadRegistrada =>
  ({ usuarioId: "u-1", nombre: "Persona de prueba", perfil: "lector", esAdmin: false }) as never;

let app: FastifyInstance | undefined;

async function crearApp(
  resolver: Mock<ResolverIdentidad>,
  publicas: string[] = [],
  opciones?: Parameters<typeof registrarAcceso>[3],
) {
  app = Fastify();
  registrarAcceso(app, resolver, publicas, opciones);
  const visto = (request: { identidad: unknown }) => ({ identidad: request.identidad });
  app.get("/api/healthz", async () => ({ ok: true }));
  app.get("/api/privada", async (request) => visto(request));
  app.get("/api/login", async () => ({ login: true }));
  app.post("/api/login", async () => ({ login: true }));
  app.get("/api/x", async (request) => visto(request));
  app.get("/pagina", async (request) => visto(request));
  app.post("/pagina", async (request) => visto(request));
  await app.ready();
  return app;
}

afterEach(async () => {
  await app?.close();
  app = undefined;
});

describe("registrarAcceso", () => {
  it.each(["GET", "HEAD", "OPTIONS"] as const)(
    "%s fuera de /api no llama al resolver",
    async (method) => {
      const resolver = vi.fn(async () => null);
      const a = await crearApp(resolver);
      await a.inject({ method, url: "/pagina" });
      expect(resolver).not.toHaveBeenCalled();
    },
  );

  it("POST fuera de /api llama al resolver", async () => {
    const resolver = vi.fn(async () => crearIdentidad());
    const a = await crearApp(resolver);
    const res = await a.inject({ method: "POST", url: "/pagina" });
    expect(resolver).toHaveBeenCalledTimes(1);
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ identidad: crearIdentidad() });
  });

  it("/api sin identidad da 401 con el cuerpo exacto", async () => {
    const a = await crearApp(vi.fn(async () => null));
    const res = await a.inject({ method: "GET", url: "/api/privada" });
    expect(res.statusCode).toBe(401);
    expect(res.body).toBe(JSON.stringify({ error: "Sesión no iniciada." }));
  });

  it("/api con identidad pasa y la deja en request.identidad", async () => {
    const a = await crearApp(vi.fn(async () => crearIdentidad()));
    const res = await a.inject({ method: "GET", url: "/api/privada" });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ identidad: crearIdentidad() });
  });

  it("/api/healthz es pública sin identidad", async () => {
    const a = await crearApp(vi.fn(async () => null));
    const res = await a.inject({ method: "GET", url: "/api/healthz" });
    expect(res.statusCode).toBe(200);
  });

  it("las rutas públicas del proveedor pasan sin identidad; el resto sigue protegido", async () => {
    const a = await crearApp(
      vi.fn(async () => null),
      ["/api/login"],
    );
    expect((await a.inject({ method: "POST", url: "/api/login" })).statusCode).toBe(200);
    expect((await a.inject({ method: "GET", url: "/api/privada" })).statusCode).toBe(401);
  });

  it("una ruta /api sin enrutar (404) nunca es pública", async () => {
    const a = await crearApp(
      vi.fn(async () => null),
      ["/api/login"],
    );
    const res = await a.inject({ method: "GET", url: "/api/no-existe" });
    expect(res.statusCode).toBe(401);
  });

  it("/%61pi/x se trata como API", async () => {
    const resolver = vi.fn(async () => null);
    const a = await crearApp(resolver);
    const res = await a.inject({ method: "GET", url: "/%61pi/x" });
    expect(resolver).toHaveBeenCalledTimes(1);
    expect(res.statusCode).toBe(401);
  });

  it("una codificación mal formada (/%E0%A4%A) se trata como API y nunca queda abierta", async () => {
    // Fastify la rechaza antes del hook (400); la decisión de esApi es la de defensa en profundidad.
    expect(esApi({ url: "/%E0%A4%A" } as never)).toBe(true);
    const resolver = vi.fn(async () => null);
    const a = await crearApp(resolver);
    const res = await a.inject({ method: "GET", url: "/%E0%A4%A" });
    expect(res.statusCode).toBeGreaterThanOrEqual(400);
    expect(res.statusCode).not.toBe(200);
  });

  // Por conexión real: `inject` normaliza la URL y no reproduce esta forma de pedirla.
  it.each([
    ["GET", "/api/privada", 401],
    ["GET", "http://web.invalid/api/privada", 401],
    ["HEAD", "http://web.invalid/api/privada", 401],
    ["GET", "http://web.invalid/api/healthz", 200],
    ["GET", "http://web.invalid/pagina", 200],
  ])("sin identidad, %s %s responde %i", async (metodo, objetivo, estado) => {
    const a = await crearApp(vi.fn(async () => null));
    await a.listen({ host: "127.0.0.1", port: 0 });
    const { port } = a.server.address() as { port: number };
    const respuesta = await new Promise<string>((resolve, reject) => {
      const socket = connect(port, "127.0.0.1");
      let texto = "";
      socket.on("data", (trozo) => {
        texto += trozo;
      });
      socket.on("end", () => resolve(texto));
      socket.on("error", reject);
      socket.write(
        `${metodo} ${objetivo} HTTP/1.1\r\nHost: web.invalid\r\nConnection: close\r\n\r\n`,
      );
    });
    expect(respuesta.split("\r\n")[0]).toContain(` ${estado} `);
  });

  it("alResolver recibe la petición ya con la identidad resuelta", async () => {
    const vistas: unknown[] = [];
    const a = await crearApp(
      vi.fn(async () => crearIdentidad()),
      [],
      { alResolver: (request) => vistas.push(request.identidad) },
    );
    await a.inject({ method: "GET", url: "/api/x" });
    expect(vistas).toEqual([crearIdentidad()]);
  });

  it("alResolver también se llama cuando no hay identidad, y no es obligatorio", async () => {
    const vistas: unknown[] = [];
    const a = await crearApp(
      vi.fn(async () => null),
      [],
      { alResolver: (request) => vistas.push(request.identidad) },
    );
    await a.inject({ method: "GET", url: "/api/x" });
    expect(vistas).toEqual([null]);
    await a.close();
    const b = await crearApp(vi.fn(async () => crearIdentidad()));
    expect((await b.inject({ method: "GET", url: "/api/x" })).statusCode).toBe(200);
  });

  it("alResolver no se llama si no se resuelve identidad (GET fuera de /api)", async () => {
    const alResolver = vi.fn();
    const a = await crearApp(
      vi.fn(async () => null),
      [],
      { alResolver },
    );
    await a.inject({ method: "GET", url: "/pagina" });
    expect(alResolver).not.toHaveBeenCalled();
  });

  it("request.identidad es null por defecto y queda fijada tras resolver", async () => {
    const a = await crearApp(vi.fn(async () => crearIdentidad()));
    const lectura = await a.inject({ method: "GET", url: "/pagina" });
    expect(lectura.json()).toEqual({ identidad: null });
    const escritura = await a.inject({ method: "POST", url: "/pagina" });
    expect(escritura.json()).toEqual({ identidad: crearIdentidad() });
  });
});

describe("utilidades de ruta", () => {
  it("METODOS_SEGUROS", () => {
    expect([...METODOS_SEGUROS]).toEqual(["GET", "HEAD", "OPTIONS"]);
  });

  it("rutaDe quita la query y esApi decide sobre la ruta decodificada", () => {
    const req = (url: string) => ({ url }) as never;
    expect(rutaDe(req("/api/x?a=1"))).toBe("/api/x");
    expect(rutaDe(req("http://web.invalid/api/x?a=1"))).toBe("/api/x");
    expect(rutaDe(req("/api/x?volver=http://web.invalid/y"))).toBe("/api/x");
    expect(esApi(req("/api"))).toBe(true);
    expect(esApi(req("/api/x?a=1"))).toBe(true);
    expect(esApi(req("/apix"))).toBe(false);
    expect(esApi(req("/otra"))).toBe(false);
  });
});
