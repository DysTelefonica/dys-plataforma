import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { connect } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createLogger } from "@dys/registro";
import type { FastifyInstance, FastifyReply, InjectOptions } from "fastify";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { buildApp } from "../src/server/app.js";
import { loadConfig } from "../src/server/config.js";
import { CABECERA_PASE, type Claves, crearClaves, firmarPase } from "./ayudas.js";

const SIN_SESION = { error: "Sesión no iniciada." };
const SIN_ACCESO = {
  error: "No tiene acceso a APGEDYS. Pídalo a quien administra la Lanzadera.",
};
const SUPLANTANDO = {
  error:
    "No se puede entrar en APGEDYS con este modo de ver o actuar como otra persona. Salga antes de ese modo en la Lanzadera.",
  codigo: "suplantacion",
};
const OTRO_SITIO = { error: "Petición rechazada: viene de otro sitio." };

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

const suplantacion = (modo: string) => ({
  actor_id_lanzadera: "7",
  actor_nombre: "Persona Prueba09",
  modo,
});

const me = (pase?: string) =>
  app.inject({ url: "/api/me", headers: pase ? { [CABECERA_PASE]: pase } : {} });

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

  it.each([
    ["GET", "/api/me"],
    ["GET", "/api/no-existe"],
    ["GET", "/api"],
    ["GET", "/%61pi/me"],
    ["POST", "/api/me"],
    ["POST", "/api/healthz"],
  ] as const)("%s %s responde 401", async (method, url) => {
    const res = await app.inject({ method, url });
    expect([res.statusCode, res.json()]).toEqual([401, SIN_SESION]);
  });

  it.each([
    ["GET", "http://web.invalid/api/me", 401],
    ["HEAD", "http://web.invalid/api/me", 401],
    ["GET", "http://web.invalid/api/healthz", 200],
  ])("con la dirección entera, %s %s responde %i", async (metodo, objetivo, estado) => {
    await app.listen({ host: "127.0.0.1", port: 0 });
    const { port } = app.server.address() as { port: number };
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
});

describe("con pase", () => {
  it.each(["apgedys", "agedys-eco", "agedys-tec"] as const)(
    "admite pase con audiencia %s (IDAplicacion 2 / 3 / unificada)",
    async (aud) => {
      const res = await me(await firmarPase(claves, { EsUsuarioTecnico: true }, { aud }));
      expect([res.statusCode, res.json()]).toEqual([
        200,
        { nombre: "Persona Prueba01", rol: "tecnico", tablero: true },
      ]);
    },
  );

  it.each([
    ["administrador", ["EsUsuarioAdministrador"]],
    ["administrador", ["EsUsuarioAdministrador", "EsUsuarioEconomia", "EsUsuarioTecnico"]],
    ["economia", ["EsUsuarioEconomia"]],
    ["economia", ["EsUsuarioEconomia", "EsUsuarioCalidad", "EsUsuarioTecnico"]],
    ["calidad", ["EsUsuarioCalidad"]],
    ["calidad", ["EsUsuarioCalidad", "EsUsuarioSecretaria", "EsUsuarioTecnico"]],
    ["secretaria", ["EsUsuarioSecretaria"]],
    ["secretaria", ["EsUsuarioSecretaria", "EsUsuarioTecnico"]],
    ["tecnico", ["EsUsuarioTecnico"]],
  ])("como %s entra quien tiene %j", async (rol, permisos) => {
    const res = await me(
      await firmarPase(claves, Object.fromEntries(permisos.map((p) => [p, true]))),
    );
    expect([res.statusCode, res.json()]).toEqual([
      200,
      { nombre: "Persona Prueba01", rol, tablero: true },
    ]);
  });

  it("healthz responde 200 también a quien trae un pase sin permisos", async () => {
    const pase = await firmarPase(claves, {});
    const res = await app.inject({ url: "/api/healthz", headers: { [CABECERA_PASE]: pase } });
    expect(res.statusCode).toBe(200);
  });

  it("quien es administrador general entra como administrador aunque tenga EsUsuarioSinAcceso", async () => {
    const pase = await firmarPase(claves, { EsUsuarioSinAcceso: true }, { admin_general: true });
    const res = await me(pase);
    expect([res.statusCode, res.json()]).toEqual([
      200,
      { nombre: "Persona Prueba01", rol: "administrador", tablero: true },
    ]);
  });

  it.each([
    ["sin permisos", {}],
    ["EsUsuarioSinAcceso solo", { EsUsuarioSinAcceso: true }],
    [
      "EsUsuarioSinAcceso con EsUsuarioTecnico",
      { EsUsuarioSinAcceso: true, EsUsuarioTecnico: true },
    ],
    [
      "EsUsuarioSinAcceso con EsUsuarioAdministrador",
      { EsUsuarioSinAcceso: true, EsUsuarioAdministrador: true },
    ],
    ["EsUsuarioCalidadAvisos solo", { EsUsuarioCalidadAvisos: true }],
  ])("rechaza 403 cuando entra %s", async (_caso, permisos) => {
    const pase = await firmarPase(claves, permisos);
    const res = await me(pase);
    expect([res.statusCode, res.json()]).toEqual([403, SIN_ACCESO]);
  });

  it.each(["nc", "condor", "expedientes"])(
    "rechaza 401 con pase de otra audiencia (%s)",
    async (aud) => {
      const pase = await firmarPase(claves, { EsUsuarioTecnico: true }, { aud });
      const res = await me(pase);
      expect([res.statusCode, res.json()]).toEqual([401, SIN_SESION]);
    },
  );

  it("rechaza 401 con indicador de permiso desconocido en el pase", async () => {
    const pase = await firmarPase(
      claves,
      {},
      {
        permisos: {
          EsUsuarioAdministrador: false,
          EsUsuarioCalidad: false,
          EsUsuarioEconomia: false,
          EsUsuarioSecretaria: false,
          EsUsuarioTecnico: false,
          EsUsuarioSinAcceso: false,
          EsUsuarioCalidadAvisos: false,
          EsIndicadorDesconocido: true,
        },
      },
    );
    const res = await me(pase);
    expect([res.statusCode, res.json()]).toEqual([401, SIN_SESION]);
  });

  it("rechaza 401 con pase caducado o firma de otra clave", async () => {
    const ahora = Math.floor(Date.now() / 1000);
    const caducado = await firmarPase(
      claves,
      { EsUsuarioTecnico: true },
      { iat: ahora - 120, exp: ahora - 60 },
    );
    expect((await me(caducado)).statusCode).toBe(401);

    const otrasClaves = await crearClaves();
    const otraFirma = await firmarPase(otrasClaves, { EsUsuarioTecnico: true });
    expect((await me(otraFirma)).statusCode).toBe(401);
  });

  it.each(["ver", "actuar"] as const)("rechaza 403 suplantacion en modo %s", async (modo) => {
    const pase = await firmarPase(
      claves,
      { EsUsuarioTecnico: true },
      { suplantacion: suplantacion(modo) },
    );
    const res = await me(pase);
    expect([res.statusCode, res.json()]).toEqual([403, SUPLANTANDO]);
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

  it("rechaza 403 en mutaciones desde otro sitio (exigirMismoOrigen)", async () => {
    const pase = await firmarPase(claves, { EsUsuarioAdministrador: true });
    const res = await app.inject({
      method: "POST",
      url: "/api/me",
      headers: { [CABECERA_PASE]: pase, "sec-fetch-site": "cross-site" },
    });
    expect([res.statusCode, res.json()]).toEqual([403, OTRO_SITIO]);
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
