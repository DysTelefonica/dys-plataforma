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
  error: "No tiene acceso a No Conformidades. Pídalo a quien administra la Lanzadera.",
};
const SUPLANTANDO = {
  error:
    "No se puede entrar en No Conformidades con este modo de ver o actuar como otra persona. Salga antes de ese modo en la Lanzadera.",
  codigo: "suplantacion",
};
const SOLO_CALIDAD = {
  error: "Solo Calidad y los administradores pueden hacer cambios en No Conformidades.",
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

  it.each(["ver", "actuar"])(
    "sin base de datos, suplantando (%s) no se entra, y se dice por qué",
    async (modo) => {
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
    },
  );
});

describe("escrituras", () => {
  const escribir = async (cabeceras: Record<string, string>) => {
    const pase = await firmarPase(claves, { EsUsuarioCalidad: true });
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

  const METODOS = ["POST", "PUT", "PATCH", "DELETE"] as const;
  /** Pide con cada método una ruta que escribe; dice qué ha contestado y cuáles han llegado a atenderse. */
  const escribirEnRuta = async (pase: string, sitio = "same-origin") => {
    const atendidas: string[] = [];
    app.route({
      method: [...METODOS],
      url: "/api/prueba",
      handler: async ({ method }) => {
        atendidas.push(method);
        return {};
      },
    });
    const headers = { [CABECERA_PASE]: pase, "sec-fetch-site": sitio };
    const respuestas = [];
    for (const method of METODOS) {
      const res = await app.inject({ method, url: "/api/prueba", headers });
      respuestas.push([res.statusCode, res.json()]);
    }
    return { atendidas, respuestas };
  };
  const rechazadas = (estado: number, cuerpo: object) => ({
    atendidas: [],
    respuestas: METODOS.map(() => [estado, cuerpo]),
  });

  it("un técnico no escribe: 403 y no se atiende, tampoco donde no hay ruta", async () => {
    const pase = await firmarPase(claves);
    expect(await escribirEnRuta(pase)).toEqual(rechazadas(403, SOLO_CALIDAD));
    const headers = { [CABECERA_PASE]: pase, "sec-fetch-site": "same-origin" };
    const res = await app.inject({ method: "POST", url: "/api/no-existe", headers });
    expect([res.statusCode, res.json()]).toEqual([403, SOLO_CALIDAD]);
  });

  it.each([
    ["Calidad", { EsUsuarioCalidad: true }, false],
    ["un administrador", { EsUsuarioAdministrador: true }, false],
    ["un administrador general", {}, true],
  ])("%s escribe", async (_caso, permisos, admin_general) => {
    const pase = await firmarPase(claves, permisos, { admin_general });
    expect(await escribirEnRuta(pase)).toEqual({
      atendidas: METODOS,
      respuestas: METODOS.map(() => [200, {}]),
    });
  });

  it("antes que el papel se miran el acceso y el sitio de origen", async () => {
    expect(await escribirEnRuta(await firmarPase(claves, {}))).toEqual(rechazadas(403, SIN_ACCESO));
    await app.close();
    await arrancar();
    expect(await escribirEnRuta(await firmarPase(claves), "cross-site")).toEqual(
      rechazadas(403, OTRO_SITIO),
    );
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

describe("rutas fuera de /api, donde no se pide el pase", () => {
  it.each<[string, (a: FastifyInstance) => unknown]>([
    ["GET /informes/1", (a) => a.get("/informes/1", async () => "datos")],
    ["GET /API/x", (a) => a.get("/API/x", async () => "datos")],
    ["GET /apis", (a) => a.get("/apis", async () => "datos")],
    ["GET /*", (a) => a.get("/*", async () => "datos")],
    [
      "GET /informes/1",
      (a) =>
        a.register(async (b) => {
          b.register(async (c) => c.get("/1", async () => "datos"), { prefix: "/informes" });
        }),
    ],
  ])("con %s, aunque sea dentro de un complemento, no arranca", async (ruta, registrar) => {
    const inicio = (async () => {
      registrar(app);
      await app.ready();
    })();
    await expect(inicio).rejects.toThrow(`Ruta fuera de /api, sin control de acceso: ${ruta}`);
  });
});

const FALLO = {
  error: expect.stringMatching(/^Se ha producido un error interno\. Identificador: [0-9a-f-]{36}$/),
};

describe("fallos", () => {
  const DETALLE = "la consulta de Persona Prueba01 ha fallado en la tabla interna";
  /** Pide, con pase, una ruta de un complemento que hace eso. */
  const pedir = async (hacer: (reply: FastifyReply) => unknown, peticion: InjectOptions = {}) => {
    app.register(
      async (sub) => {
        sub.post("/", async (_request, reply) => hacer(reply));
      },
      { prefix: "/api/prueba" },
    );
    const headers = {
      [CABECERA_PASE]: await firmarPase(claves, { EsUsuarioCalidad: true }),
      "sec-fetch-site": "same-origin",
      ...peticion.headers,
    };
    return app.inject({ method: "POST", url: "/api/prueba", ...peticion, headers });
  };
  const conEstado = (campos: object) => Object.assign(new Error("Ya está cerrada."), campos);

  it.each([
    ["sin estado", {}],
    ["con un estado 5xx", { statusCode: 503 }],
  ])(
    "un error interno %s responde 500 sin el detalle, que queda en el registro",
    async (_caso, campos) => {
      const res = await pedir(() => {
        throw Object.assign(new Error(DETALLE), { code: "23505", ...campos });
      });
      expect([res.statusCode, res.json()]).toEqual([500, FALLO]);
      const errores = lineas.map((l) => JSON.parse(l)).filter((l) => l.event.action === "error");
      expect(errores).toEqual([
        expect.objectContaining({
          message: "Unhandled error in POST /api/prueba",
          error: expect.objectContaining({ code: "23505" }),
          correlation: { id: res.headers["x-correlation-id"] },
        }),
      ]);
      expect(lineas.join("")).not.toContain("Persona Prueba01");
    },
  );

  it("el 500 lleva el identificador de la petición que el registro anota con el error completo", async () => {
    const res = await pedir(() => {
      throw Object.assign(new Error("fallo interno reconocible"), { code: "23505" });
    });
    const [linea, ...otras] = lineas
      .map((l) => JSON.parse(l))
      .filter((l) => l.event.action === "error");
    expect(otras).toEqual([]);
    expect(res.statusCode).toBe(500);
    expect(res.json()).toEqual({
      error: `Se ha producido un error interno. Identificador: ${linea.request.id}`,
    });
    expect(res.body).not.toContain("reconocible");
    expect(linea).toMatchObject({ error: { type: "Error", code: "23505" } });
  });

  it.each<[string, unknown]>([
    ["un objeto que dice ser un 400", { statusCode: 400, message: DETALLE }],
    ["null", null],
    ["un texto", DETALLE],
  ])("lanzar %s, y no un error, responde 500 sin el detalle", async (_caso, lanzado) => {
    const res = await pedir(() => {
      throw lanzado;
    });
    expect([res.statusCode, res.json()]).toEqual([500, FALLO]);
  });

  it("un fallo después de anotar un 404 responde 500 sin el detalle", async () => {
    const res = await pedir((reply) => {
      reply.code(404);
      throw new Error(DETALLE);
    });
    expect([res.statusCode, res.json()]).toEqual([500, FALLO]);
  });

  it.each<[string, number, () => unknown]>([
    [
      "con statusCode",
      409,
      () => {
        throw conEstado({ statusCode: 409 });
      },
    ],
    [
      "con status",
      422,
      () => {
        throw conEstado({ status: 422 });
      },
    ],
  ])("un rechazo de la aplicación %s conserva su %i y su mensaje", async (_caso, estado, hacer) => {
    const res = await pedir(hacer);
    expect([res.statusCode, res.json().message]).toEqual([estado, "Ya está cerrada."]);
    // Donde lo lee la web, como en las demás rutas.
    expect(res.json().error).toBe("Ya está cerrada.");
  });

  it.each([
    [400, "application/json", "{"],
    [415, "application/x-prueba", "x"],
  ])("un rechazo de Fastify conserva su %i", async (estado, tipo, payload) => {
    const res = await pedir(() => "no llega", { payload, headers: { "content-type": tipo } });
    expect([res.statusCode, res.json().statusCode]).toEqual([estado, estado]);
    // El de Fastify está en inglés.
    expect(res.json().error).toBe("La petición no es válida.");
  });
});

describe("con la web compilada", () => {
  let raiz: string;
  beforeEach(async () => {
    raiz = await mkdtemp(join(tmpdir(), "nc-web-"));
    await writeFile(join(raiz, "index.html"), "<title>web</title>");
    await app.close();
    await arrancar(raiz);
  });
  afterEach(async () => {
    await app.close();
    await rm(raiz, { recursive: true, force: true });
  });

  it("la sirve en cualquier ruta que no sea de la API", async () => {
    for (const url of ["/", "/cualquier/ruta"]) {
      const res = await app.inject({ url });
      expect([res.statusCode, res.body]).toEqual([200, "<title>web</title>"]);
    }
    const headers = { [CABECERA_PASE]: await firmarPase(claves) };
    expect((await app.inject({ url: "/api/no-existe", headers })).statusCode).toBe(404);
  });

  it("responde 404 si falta una captura de la ayuda, no la página", async () => {
    await mkdir(join(raiz, "ayuda-capturas"), { recursive: true });
    await writeFile(join(raiz, "ayuda-capturas", "inicio.webp"), "RIFF");
    const ok = await app.inject({ url: "/ayuda-capturas/inicio.webp" });
    expect([ok.statusCode, ok.body]).toEqual([200, "RIFF"]);

    for (const url of [
      "/ayuda-capturas/no-existe.webp",
      "/ayuda-capturas/no-existe.webp?v=1",
      "/ayuda-capturas",
    ]) {
      const res = await app.inject({ url });
      expect([res.statusCode, res.json()]).toEqual([404, { error: "Not Found" }]);
    }
  });

  it.each(["POST", "PUT", "PATCH", "DELETE", "OPTIONS"] as const)(
    "%s desde el mismo sitio fuera de la API responde 404, no la página",
    async (method) => {
      for (const url of ["/", "/cualquier/ruta"]) {
        const res = await app.inject({ method, url, headers: { "sec-fetch-site": "same-origin" } });
        expect([res.statusCode, res.json()]).toEqual([404, { error: "Not Found" }]);
      }
    },
  );

  it("tampoco arranca con otra ruta fuera de /api", async () => {
    expect(() => app.get("/informes/1", async () => "datos")).toThrow("GET /informes/1");
    expect(() => app.post("/*", async () => "datos")).toThrow("POST /*");
  });
});
