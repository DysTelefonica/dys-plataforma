import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { connect } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createLogger } from "@dys/registro";
import type { FastifyInstance } from "fastify";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { buildApp } from "../src/server/app.js";
import { loadConfig } from "../src/server/config.js";
import { CABECERA_PASE, type Claves, crearClaves, firmarPase } from "./ayudas.js";

const SIN_SESION = { error: "Sesión no iniciada." };
const SIN_ACCESO = {
  error: "No tiene acceso a No Conformidades. Pídalo a quien administra la Lanzadera.",
};
const SUPLANTANDO = {
  error:
    "No se puede entrar en No Conformidades mientras ve o actúa como otra persona. Salga antes de ese modo en la Lanzadera.",
  codigo: "suplantacion",
};
const OTRO_SITIO = { error: "Petición rechazada: viene de otro sitio." };

let claves: Claves;
let app: FastifyInstance;
let lineas: string[];

/** La aplicación como en producción: solo se entra con el pase. */
async function arrancar(webRoot?: string): Promise<void> {
  lineas = [];
  const sink = { write: (linea: string) => void lineas.push(linea) };
  app = await buildApp(
    loadConfig({ LANZADERA_JWKS: JSON.stringify(claves.jwks), APP_COMMIT: "abc1234" }),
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
  it("healthz es pública y dice el commit", async () => {
    const res = await app.inject({ url: "/api/healthz" });
    expect([res.statusCode, res.json()]).toEqual([200, { status: "ok", commit: "abc1234" }]);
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

  // Por conexión real: `inject` normaliza la URL y no reproduce esta forma de pedirla.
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
  it.each([
    ["administrador", true, ["EsUsuarioAdministrador"]],
    ["administrador", true, ["EsUsuarioAdministrador", "EsUsuarioCalidad", "EsUsuarioTecnico"]],
    ["calidad", true, ["EsUsuarioCalidad"]],
    ["calidad", true, ["EsUsuarioCalidad", "EsUsuarioTecnico"]],
    ["tecnico", false, ["EsUsuarioTecnico"]],
    ["tecnico", false, ["EsUsuarioTecnico", "EsUsuarioCalidadAvisos"]],
    ["tecnico", false, ["EsUsuarioEconomia"]],
    ["tecnico", false, ["EsUsuarioSecretaria"]],
  ])(
    "como %s (tablero: %s) entra quien tiene %j, y /api/me no dice más",
    async (rol, tablero, permisos) => {
      const res = await me(
        await firmarPase(claves, Object.fromEntries(permisos.map((p) => [p, true]))),
      );
      expect([res.statusCode, res.json()]).toEqual([
        200,
        { nombre: "Persona Prueba01", rol, tablero },
      ]);
    },
  );

  it("quien es administrador general entra como administrador aunque no tenga permisos", async () => {
    const pase = await firmarPase(claves, { EsUsuarioSinAcceso: true }, { admin_general: true });
    const res = await me(pase);
    expect([res.statusCode, res.json()]).toEqual([
      200,
      { nombre: "Persona Prueba01", rol: "administrador", tablero: true },
    ]);
  });

  it.each([
    ["ningún permiso", {}],
    ["solo los avisos de calidad", { EsUsuarioCalidadAvisos: true }],
    ["un permiso y «sin acceso»", { EsUsuarioTecnico: true, EsUsuarioSinAcceso: true }],
  ])("con %s responde 403 en toda la API, salvo healthz", async (_caso, permisos) => {
    const headers = { [CABECERA_PASE]: await firmarPase(claves, permisos) };
    for (const url of ["/api/me", "/api/no-existe"]) {
      const res = await app.inject({ url, headers });
      expect([res.statusCode, res.json()]).toEqual([403, SIN_ACCESO]);
    }
    expect((await app.inject({ url: "/api/healthz", headers })).statusCode).toBe(200);
  });

  it("rechaza con 401 un pase de otra aplicación, caducado o mal firmado, también si es de suplantación", async () => {
    const hace = Math.floor(Date.now() / 1000) - 120;
    const pases = {
      otraAplicacion: await firmarPase(claves, undefined, { aud: "expedientes" }),
      caducado: await firmarPase(claves, undefined, { iat: hace, exp: hace + 60 }),
      malFirmado: await firmarPase(await crearClaves()),
      suplantacionCaducada: await firmarPase(claves, undefined, {
        suplantacion: suplantacion("ver"),
        iat: hace,
        exp: hace + 60,
      }),
      suplantacionMalFirmada: await firmarPase(await crearClaves(), undefined, {
        suplantacion: suplantacion("ver"),
      }),
    };
    for (const [caso, pase] of Object.entries(pases)) {
      const res = await me(pase);
      expect([caso, res.statusCode, res.json()]).toEqual([caso, 401, SIN_SESION]);
      expect(lineas.join("")).not.toContain(pase);
    }
    const motivos = lineas.map((l) => JSON.parse(l).details?.motivo).filter(Boolean);
    expect(motivos).toEqual([
      "claim_invalido:aud",
      "caducado",
      "firma_invalida",
      "caducado",
      "firma_invalida",
    ]);
  });

  it.each(["ver", "actuar"])("suplantando (%s) no se entra, y se dice por qué", async (modo) => {
    const pase = await firmarPase(claves, undefined, { suplantacion: suplantacion(modo) });
    const headers = { [CABECERA_PASE]: pase };
    for (const url of ["/api/me", "/api/no-existe"]) {
      lineas = [];
      const res = await app.inject({ url, headers });
      expect([res.statusCode, res.json()]).toEqual([403, SUPLANTANDO]);
      // Lo mismo que se anotaba antes: el motivo, y ninguna de las dos personas.
      const registro = lineas.map((l) => JSON.parse(l));
      expect(registro.filter((l) => l.details).map((l) => l.details)).toEqual([
        { motivo: "suplantacion_desactivada" },
      ]);
      expect(registro.filter((l) => l.user)).toEqual([]);
      expect(lineas.join("")).not.toMatch(/Persona Prueba/);
      expect(lineas.join("")).not.toContain(pase);
    }
    expect((await app.inject({ url: "/api/healthz", headers })).statusCode).toBe(200);
  });
});

describe("escrituras", () => {
  const escribir = async (cabeceras: Record<string, string>) => {
    const pase = await firmarPase(claves);
    return app.inject({
      method: "POST",
      url: "/api/cualquiera",
      headers: { host: "web.invalid", [CABECERA_PASE]: pase, ...cabeceras },
    });
  };

  it.each([
    ["otro sitio (Sec-Fetch-Site)", { "sec-fetch-site": "cross-site" }],
    ["otro sitio (Origin)", { origin: "https://otro.invalid" }],
    ["un sitio que no consta", {}],
  ])("rechaza con 403 la que viene de %s", async (_caso, cabeceras) => {
    const res = await escribir(cabeceras as Record<string, string>);
    expect([res.statusCode, res.json()]).toEqual([403, OTRO_SITIO]);
  });

  it("deja pasar la del mismo sitio", async () => {
    expect((await escribir({ "sec-fetch-site": "same-origin" })).statusCode).toBe(404);
    expect((await escribir({ origin: "https://web.invalid" })).statusCode).toBe(404);
  });
});

it("el registro lleva el identificador de la persona, nunca su nombre ni su correo", async () => {
  await me(await firmarPase(claves));
  await me(await firmarPase(claves, {}));
  const usuarios = lineas.map((l) => JSON.parse(l).user).filter(Boolean);
  expect(usuarios.length).toBeGreaterThan(0);
  for (const usuario of usuarios) expect(usuario).toEqual({ id: "42" });
  expect(lineas.join("")).not.toMatch(/Persona Prueba01|persona@example/);
});

it("sirve la web en cualquier ruta que no sea de la API", async () => {
  const raiz = await mkdtemp(join(tmpdir(), "nc-web-"));
  try {
    await writeFile(join(raiz, "index.html"), "<title>web</title>");
    await app.close();
    await arrancar(raiz);
    for (const url of ["/", "/cualquier/ruta"]) {
      const res = await app.inject({ url });
      expect([res.statusCode, res.body]).toEqual([200, "<title>web</title>"]);
    }
    const headers = { [CABECERA_PASE]: await firmarPase(claves) };
    expect((await app.inject({ url: "/api/no-existe", headers })).statusCode).toBe(404);
  } finally {
    await app.close();
    await rm(raiz, { recursive: true, force: true });
  }
});
