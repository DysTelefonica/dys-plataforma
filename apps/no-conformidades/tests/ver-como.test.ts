import { subscribe, unsubscribe } from "node:diagnostics_channel";
import { createLogger } from "@dys/registro";
import type { FastifyInstance, HTTPMethods, RouteOptions } from "fastify";
import { Kysely, PostgresDialect, type PostgresPool } from "kysely";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { buildApp } from "../src/server/app.js";
import { loadConfig } from "../src/server/config.js";
import { createDb, type Database } from "../src/server/db.js";
import { CABECERA_PASE, type Claves, crearClaves, firmarPase } from "./ayudas.js";

const SOLO_LECTURA = { error: "Solo lectura: estás viendo como otra persona" };
const FALTA_CONFIRMAR = {
  error: "Confirme la acción: falta la cabecera X-Confirmar-Actuar.",
};
const SOLO_CALIDAD = {
  error: "Solo Calidad y los administradores pueden hacer cambios en No Conformidades.",
};
const FALLO = {
  error: expect.stringMatching(/^Se ha producido un error interno\. Identificador: [0-9a-f-]{36}$/),
};
const MISMO_SITIO = { "sec-fetch-site": "same-origin" };

/** Hace de PostgreSQL con la única tabla que se usa; la de verdad se prueba en `tests/bd`. */
class AuditoriaEnMemoria {
  filas: Record<string, unknown>[] = [];
  falla = false;
  cerrada = false;
  readonly db: Kysely<Database>;

  constructor() {
    const query = async (sql: string, valores: readonly unknown[]) => {
      if (this.falla) throw new Error("La base no responde");
      const columnas =
        /^insert into "noconformidades"\."auditoria" \(([^)]+)\) values \([^)]+\)$/.exec(sql)?.[1];
      if (!columnas) throw new Error(`La auditoría solo admite altas: ${sql}`);
      const campos = columnas.split(", ").map((c, i) => [c.replaceAll('"', ""), valores[i]]);
      this.filas.push(Object.fromEntries(campos));
      return { command: "INSERT" as const, rowCount: 1, rows: [] };
    };
    const pool = {
      connect: async () => ({ query, release: () => {} }),
      end: async () => {
        this.cerrada = true;
      },
    } as unknown as PostgresPool;
    this.db = new Kysely<Database>({ dialect: new PostgresDialect({ pool }) });
  }
}

let claves: Claves;
let auditoria: AuditoriaEnMemoria;
let app: FastifyInstance;
let lineas: string[];
/** Todas las rutas que registra la aplicación, también las que se añadan en el futuro. */
let rutas: RouteOptions[];

const arrancar = async (db?: Kysely<Database>) => {
  lineas = [];
  rutas = [];
  const sink = { write: (linea: string) => void lineas.push(linea) };
  // Fastify avisa de cada instancia nueva antes de que `buildApp` registre nada en ella.
  const alCrear = (mensaje: unknown) =>
    (mensaje as { fastify: FastifyInstance }).fastify.addHook("onRoute", (r) => {
      rutas.push(r);
    });
  subscribe("fastify.initialization", alCrear);
  try {
    app = await buildApp(loadConfig({ LANZADERA_JWKS: JSON.stringify(claves.jwks) }), {
      db,
      logger: createLogger({
        serviceName: "prueba",
        environment: "test",
        level: "DEBUG",
        stdout: sink,
        stderr: sink,
      }),
    });
  } finally {
    unsubscribe("fastify.initialization", alCrear);
  }
};

beforeEach(async () => {
  claves = await crearClaves();
  auditoria = new AuditoriaEnMemoria();
  await arrancar(auditoria.db);
});
afterEach(() => app.close());

/** El pase de la persona 42 cuando quien entra de verdad es la 7. */
const viendo = async (
  permisos: Parameters<typeof firmarPase>[1] = { EsUsuarioTecnico: true },
  modo = "ver",
) => ({
  [CABECERA_PASE]: await firmarPase(claves, permisos, {
    suplantacion: { actor_id_lanzadera: "7", actor_nombre: "Persona Prueba09", modo },
  }),
});

const fila = (cambios: Record<string, unknown>) => ({
  momento: expect.any(Date),
  actor_id: 7,
  sujeto_id: 42,
  modo: "ver",
  metodo: "GET",
  ruta: "/api/me",
  correlacion: expect.any(String),
  ...cambios,
});

/** Cada fila con el resultado que el registro da a esa petición, cruzados por su correlación. */
const conResultado = () =>
  auditoria.filas.map(({ metodo, ruta, correlacion }) => [
    metodo,
    ruta,
    ...lineas
      .map((l) => JSON.parse(l))
      .filter((l) => l.event.action === "request.end" && l.correlation.id === correlacion)
      .map((l) => l.http.response.status_code),
  ]);

describe("viendo como otra persona", () => {
  it.each([
    ["ver", "tecnico", false, { EsUsuarioTecnico: true }],
    ["ver", "calidad", true, { EsUsuarioCalidad: true }],
    ["actuar", "tecnico", false, { EsUsuarioTecnico: true }],
    ["actuar", "calidad", true, { EsUsuarioCalidad: true }],
  ])(
    "en modo «%s» se entra como la otra persona, %s (tablero: %s), y se sabe quién es de verdad",
    async (modo, rol, tablero, permisos) => {
      const res = await app.inject({ url: "/api/me", headers: await viendo(permisos, modo) });
      expect([res.statusCode, res.json()]).toEqual([
        200,
        {
          nombre: "Persona Prueba01",
          rol,
          tablero,
          suplantacion: { actor: "Persona Prueba09", modo },
        },
      ]);
    },
  );

  it("cada petición se anota una vez, antes de atenderla, sin la consulta y con la correlación del registro", async () => {
    let durante: unknown;
    app.get("/api/prueba/:id", async (_request, reply) => {
      durante = structuredClone(auditoria.filas);
      return reply.code(202).send({});
    });
    const res = await app.inject({ url: "/api/prueba/5?texto=algo", headers: await viendo() });
    const esperada = fila({
      ruta: "/api/prueba/5",
      correlacion: res.headers["x-correlation-id"],
    });
    expect(durante).toEqual([esperada]);
    expect(auditoria.filas).toEqual([esperada]);
    expect(conResultado()).toEqual([["GET", "/api/prueba/5", 202]]);
  });

  it("también se anotan las que fallan y las que se rechazan", async () => {
    app.get("/api/prueba", async () => {
      throw new Error("fallo");
    });
    const headers = await viendo();
    await app.inject({ url: "/api/prueba", headers });
    await app.inject({ url: "/api/no-existe", headers });
    await app.inject({ url: "/api/me", headers: await viendo({}) });
    expect(conResultado()).toEqual([
      ["GET", "/api/prueba", 500],
      ["GET", "/api/no-existe", 404],
      ["GET", "/api/me", 403],
    ]);
  });

  it.each([
    ["GET", "ver"],
    ["POST", "ver"],
    ["GET", "actuar"],
    ["POST", "actuar"],
  ] as const)(
    "si no se puede anotar, %s en modo «%s» responde 500 y no se atiende",
    async (method, modo) => {
      let atendida = false;
      app.route({
        method,
        url: "/api/prueba",
        handler: async () => {
          atendida = true;
          return {};
        },
      });
      auditoria.falla = true;
      const headers = {
        ...(await viendo({ EsUsuarioCalidad: true }, modo)),
        ...MISMO_SITIO,
        "x-confirmar-actuar": "1",
      };
      const res = await app.inject({ method, url: "/api/prueba", headers });
      expect([res.statusCode, res.json(), atendida]).toEqual([500, FALLO, false]);
    },
  );

  it("rechaza con 403 toda ruta que escribe, sin atenderla, y lo anota", async () => {
    const atendidas: string[] = [];
    // La aplicación aún no tiene rutas que escriban: estas prueban que la lista las encuentra y que el control las para.
    await app.register(
      async (sub) => {
        sub.route({
          method: ["GET", "POST", "PUT", "PATCH", "DELETE"],
          url: "/:id",
          handler: async ({ method }) => atendidas.push(method),
        });
      },
      { prefix: "/api/prueba" },
    );
    await app.ready();
    const todas = rutas.flatMap(({ method, url }) => [method].flat().map((m) => [m, url] as const));
    expect(todas).toContainEqual(["GET", "/api/me"]);
    const escrituras = todas.filter(([m]) => !["GET", "HEAD", "OPTIONS"].includes(m));
    expect(escrituras).toEqual(
      expect.arrayContaining(["POST", "PUT", "PATCH", "DELETE"].map((m) => [m, "/api/prueba/:id"])),
    );
    const headers = { ...(await viendo({ EsUsuarioAdministrador: true })), ...MISMO_SITIO };
    for (const [metodo, url] of escrituras) {
      const res = await app.inject({ method: metodo as HTTPMethods as "POST", url, headers });
      expect([metodo, url, res.statusCode, res.json()]).toEqual([metodo, url, 403, SOLO_LECTURA]);
    }
    expect(atendidas).toEqual([]);
    expect(conResultado()).toEqual(escrituras.map(([metodo, url]) => [metodo, url, 403]));
  });

  it("los nombres no van ni al registro ni a la base; los identificadores, a los dos", async () => {
    await app.inject({ url: "/api/me", headers: await viendo() });
    expect(lineas.join("") + JSON.stringify(auditoria.filas)).not.toMatch(
      /Persona Prueba|persona@example/,
    );
    const usuarios = lineas.map((l) => JSON.parse(l).user).filter(Boolean);
    expect(usuarios.length).toBeGreaterThan(0);
    for (const usuario of usuarios) {
      expect(usuario).toEqual({ id: "42", actor_id: "7", impersonation_mode: "ver" });
    }
  });
});

describe("actuando como otra persona", () => {
  const CONFIRMADA = { "x-confirmar-actuar": "1" };

  it.each<[string, Parameters<typeof firmarPase>[1], object, number, object]>([
    ["Calidad, confirmada, se atiende", { EsUsuarioCalidad: true }, CONFIRMADA, 200, {}],
    ["Calidad, sin confirmar, da 428", { EsUsuarioCalidad: true }, {}, 428, FALTA_CONFIRMAR],
    ["un técnico, confirmada, da 403", { EsUsuarioTecnico: true }, CONFIRMADA, 403, SOLO_CALIDAD],
  ])(
    "una escritura como %s, y queda anotada antes",
    async (_caso, permisos, cabeceras, estado, cuerpo) => {
      let durante: unknown;
      app.post("/api/prueba", async () => {
        durante = structuredClone(auditoria.filas);
        return {};
      });
      const headers = { ...(await viendo(permisos, "actuar")), ...MISMO_SITIO, ...cabeceras };
      const res = await app.inject({ method: "POST", url: "/api/prueba", headers });
      expect([res.statusCode, res.json()]).toEqual([estado, cuerpo]);
      const esperadas = [
        fila({
          modo: "actuar",
          metodo: "POST",
          ruta: "/api/prueba",
          correlacion: res.headers["x-correlation-id"],
        }),
      ];
      expect(durante).toEqual(estado === 200 ? esperadas : undefined);
      expect(auditoria.filas).toEqual(esperadas);
    },
  );
});

it("con un pase normal nada cambia ni se anota", async () => {
  app.post("/api/prueba", async () => "hecho");
  const headers = {
    [CABECERA_PASE]: await firmarPase(claves, { EsUsuarioCalidad: true }),
    ...MISMO_SITIO,
  };
  const res = await app.inject({ url: "/api/me", headers });
  expect([res.statusCode, res.json()]).toEqual([
    200,
    { nombre: "Persona Prueba01", rol: "calidad", tablero: true },
  ]);
  expect((await app.inject({ method: "POST", url: "/api/prueba", headers })).body).toBe("hecho");
  expect(auditoria.filas).toEqual([]);
});

it("al parar cierra la base", async () => {
  await app.inject({ url: "/api/me", headers: await viendo() });
  expect(auditoria.cerrada).toBe(false);
  await app.close();
  expect(auditoria.cerrada).toBe(true);
});

it("con la base caída arranca y atiende lo demás, pero no se entra viendo como otra persona", async () => {
  const logger = createLogger({ serviceName: "prueba", environment: "test", enabled: false });
  await app.close();
  // Nadie escucha en el puerto 1.
  await arrancar(createDb<Database>("postgres://127.0.0.1:1/prueba", logger));
  expect((await app.inject({ url: "/api/healthz" })).statusCode).toBe(200);
  const normal = { [CABECERA_PASE]: await firmarPase(claves) };
  expect((await app.inject({ url: "/api/me", headers: normal })).statusCode).toBe(200);
  const res = await app.inject({ url: "/api/me", headers: await viendo() });
  expect([res.statusCode, res.json()]).toEqual([500, FALLO]);
});
