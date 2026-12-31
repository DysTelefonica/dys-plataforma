import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createLogger } from "@dys/registro";
import type { FastifyInstance, FastifyReply, InjectOptions } from "fastify";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { buildApp } from "../src/server/app.js";
import { loadConfig } from "../src/server/config.js";
import { CABECERA_PASE, type Claves, crearClaves, firmarPase } from "./ayudas.js";

let claves: Claves;
let app: FastifyInstance;
let lineas: string[];

async function arrancar(
  webRoot?: string,
  extraEnv: Record<string, string | undefined> = {},
): Promise<void> {
  lineas = [];
  const sink = { write: (linea: string) => void lineas.push(linea) };
  app = await buildApp(
    loadConfig({
      LANZADERA_JWKS: JSON.stringify(claves.jwks),
      APP_COMMIT: "abc1234",
      ...extraEnv,
    }),
    {
      webRoot,
      logger: createLogger({
        serviceName: "prueba",
        environment: "test",
        level: "DEBUG",
        stdout: sink,
        stderr: sink,
      }),
    },
  );
}

beforeEach(async () => {
  claves = await crearClaves();
  await arrancar();
});
afterEach(() => app.close());

describe("sin pase", () => {
  it("healthz es pública y devuelve commit sin despliegue si no se configura", async () => {
    const res = await app.inject({ url: "/api/healthz" });
    expect([res.statusCode, res.json()]).toEqual([200, { status: "ok", commit: "abc1234" }]);
  });

  it("healthz incluye despliegue cuando APP_DESPLIEGUE está definido", async () => {
    await app.close();
    await arrancar(undefined, { APP_DESPLIEGUE: "2026-12-30T10:00:00Z" });
    const res = await app.inject({ url: "/api/healthz" });
    expect([res.statusCode, res.json()]).toEqual([
      200,
      { status: "ok", commit: "abc1234", despliegue: "2026-12-30T10:00:00Z" },
    ]);
  });
});

describe("cabeceras y origen", () => {
  it("añade cabeceras de seguridad y Cache-Control: no-store en /api/*", async () => {
    const res = await app.inject({ url: "/api/healthz" });
    expect(res.headers["x-content-type-options"]).toBe("nosniff");
    expect(res.headers["x-frame-options"]).toBe("DENY");
    expect(res.headers["referrer-policy"]).toBe("no-referrer");
    expect(res.headers["cache-control"]).toBe("no-store");
  });
});

describe("errores", () => {
  const DETALLE = "fallo interno reconocible";

  async function pedir(
    hacer: (reply: FastifyReply) => unknown,
    opciones: Partial<InjectOptions> = {},
  ) {
    app.post("/api/prueba", async (_req, reply) => hacer(reply));
    const pase = await firmarPase(claves, { EsUsuarioAdministrador: true });
    return app.inject({
      method: "POST",
      url: "/api/prueba",
      ...opciones,
      headers: { [CABECERA_PASE]: pase, "sec-fetch-site": "same-origin", ...opciones.headers },
    });
  }

  it("un 500 devuelve cuerpoErrorInterno y no filtra detalles ni nombres al registro", async () => {
    const res = await pedir(() => {
      throw Object.assign(new Error(DETALLE), { code: "23505" });
    });
    const errores = lineas.map((l) => JSON.parse(l)).filter((l) => l.event.action === "error");
    expect(errores).toHaveLength(1);
    expect(res.statusCode).toBe(500);
    expect(res.json()).toEqual({
      error: `Se ha producido un error interno. Identificador: ${errores[0].request.id}`,
    });
    expect(res.body).not.toContain(DETALLE);
    expect(lineas.join("")).not.toContain("Persona Prueba01");
  });

  it.each([
    [400, "application/json", "{"],
    [415, "application/x-prueba", "x"],
  ])(
    "un rechazo FST_* de Fastify (%i) se normaliza al castellano",
    async (estado, tipo, payload) => {
      const res = await pedir(() => "no llega", { payload, headers: { "content-type": tipo } });
      expect([res.statusCode, res.json().statusCode]).toEqual([estado, estado]);
      expect(res.json().error).toBe("La petición no es válida.");
    },
  );
});

describe("con la web compilada", () => {
  let raiz: string;
  beforeEach(async () => {
    raiz = await mkdtemp(join(tmpdir(), "apgedys-web-"));
    await writeFile(join(raiz, "index.html"), "<title>APGEDYS</title>");
    await app.close();
    await arrancar(raiz);
  });
  afterEach(async () => {
    await app.close();
    await rm(raiz, { recursive: true, force: true });
  });

  it("sirve el HTML con CSP y responde 404 en /api o capturas ausentes", async () => {
    for (const url of ["/", "/cualquier/ruta"]) {
      const res = await app.inject({ url });
      expect([res.statusCode, res.body]).toEqual([200, "<title>APGEDYS</title>"]);
      expect(res.headers["content-security-policy"]).toContain("default-src 'self'");
      expect(res.headers["x-frame-options"]).toBe("DENY");
    }

    await mkdir(join(raiz, "ayuda-capturas"), { recursive: true });
    await writeFile(join(raiz, "ayuda-capturas", "inicio.webp"), "RIFF");
    expect((await app.inject({ url: "/ayuda-capturas/inicio.webp" })).statusCode).toBe(200);
    expect((await app.inject({ url: "/ayuda-capturas/falta.webp" })).statusCode).toBe(404);
    expect((await app.inject({ url: "/ayuda-capturas" })).statusCode).toBe(404);
  });

  it("rechaza registrar rutas fuera de /api", () => {
    expect(() => app.get("/otra/1", async () => "datos")).toThrow("GET /otra/1");
    expect(() => app.post("/*", async () => "datos")).toThrow("POST /*");
  });
});
