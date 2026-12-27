import { createLogger } from "@dys/registro";
import type { FastifyInstance } from "fastify";
import { type Kysely, sql } from "kysely";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { buildApp } from "../../src/server/app.js";
import { loadConfig } from "../../src/server/config.js";
import { createDb, type Database } from "../../src/server/db.js";
import { sembrar } from "../../src/server/seed-datos.js";
import { CABECERA_PASE, type Claves, crearClaves, firmarPase } from "../ayudas.js";
import { type BdTemporal, crearBd } from "./pg.js";

type Fila = Record<string, unknown>;
type Metodo = "GET" | "POST" | "PUT" | "DELETE";
type Quien = { sub?: string; permiso?: string; suplantacion?: object };
type Escritura = [metodo: Metodo, ruta: string, cuerpo?: object];
const TECNICO = { sub: "1", permiso: "EsUsuarioTecnico" };

const logger = createLogger({ serviceName: "prueba", environment: "test", enabled: false });
let bd: BdTemporal;
let db: Kysely<Database>;
let claves: Claves;
let app: FastifyInstance;
beforeAll(async () => {
  bd = await crearBd(true);
  await sembrar(bd.db, "2026-03-15");
  db = bd.db.withTables<Database>();
  claves = await crearClaves();
  app = await buildApp(loadConfig({ LANZADERA_JWKS: JSON.stringify(claves.jwks) }), {
    logger,
    db: createDb<Database>(bd.url, logger),
  });
});
afterAll(async () => {
  await app?.close();
  await bd?.cerrar();
});

const llamar = async (
  [method, ruta, payload]: Escritura,
  { sub = "3", permiso = "EsUsuarioCalidad", suplantacion }: Quien = {},
) => {
  const headers = {
    [CABECERA_PASE]: await firmarPase(claves, { [permiso]: true }, { sub, suplantacion }),
    "sec-fetch-site": "same-origin",
    "x-confirmar-actuar": "1",
  };
  const url = `/api/tipos${ruta}`;
  const res = await app.inject({ method, url, headers, ...(payload && { payload }) });
  return { estado: res.statusCode, cuerpo: res.json() };
};
const crear = (nombre: unknown): Escritura => ["POST", "", { nombre }];
const cambiar = (id: number, base: string, nombre: unknown): Escritura => [
  "PUT",
  `/${id}`,
  { base, nombre },
];
const eliminar = (id: number, base: string): Escritura => ["DELETE", `/${id}`, { base }];

const filas = async (tabla: string) =>
  (
    await sql<{ fila: Fila }>`
      SELECT to_jsonb(t) AS fila FROM ${sql.table(`noconformidades_legacy.${tabla}`)} t
      ORDER BY to_jsonb(t)::text`.execute(db)
  ).rows.map((r) => r.fila);
const todo = async () => ({
  tipos: await filas("tbtiposncproyectos"),
  ncs: await filas("tbnoconformidades"),
  log: await filas("tblog"),
});
const nuevoTipo = async (tipologia: string | null) => {
  const { rows } = await sql<{ id: number }>`
    INSERT INTO noconformidades_legacy.tbtiposncproyectos (tipologia) VALUES (${tipologia})
    RETURNING idtipo AS id`.execute(db);
  return rows[0]?.id as number;
};
let siguiente = 100;
const nuevaNc = (idtipo: number, borrado = 0) =>
  sql`INSERT INTO noconformidades_legacy.tbnoconformidades
    (codigonoconformidad, expediente, idtipo, borrado)
    VALUES (${`NC0${siguiente++}`}, 'EXP-PRUEBA-01', ${idtipo}, ${borrado})`.execute(db);

/** Responde eso, cambia los tipos así, añade solo esa entrada al histórico y no toca ninguna NC. */
const seGuarda = async (
  escritura: Escritura,
  respuesta: { estado: number; cuerpo: object },
  tipos: (antes: Fila[]) => Fila[],
  titulo: string,
) => {
  const antes = await todo();
  expect(await llamar(escritura)).toEqual(respuesta);
  const despues = await todo();
  const porTexto = (f: Fila[]) => f.map((x) => JSON.stringify(x)).toSorted();
  expect(porTexto(despues.tipos)).toEqual(porTexto(tipos(antes.tipos)));
  expect(despues.ncs).toEqual(antes.ncs);
  const conocidas = new Set(antes.log.map((l) => l.idlog));
  expect(despues.log.filter((l) => !conocidas.has(l.idlog))).toEqual([
    {
      idlog: expect.any(Number),
      idnc: null,
      idac: null,
      idar: null,
      usuario: "prueba03",
      fecha: expect.any(String),
      titulo,
      linea: null,
    },
  ]);
};
/** Responde eso y no queda nada escrito. */
const seRechaza = async (escritura: Escritura, estado: number, cuerpo: object, quien?: Quien) => {
  const antes = await todo();
  expect(await llamar(escritura, quien)).toEqual({ estado, cuerpo });
  expect(await todo()).toEqual(antes);
};
const mal = (nombre: string) => ({
  error: "Faltan datos o hay alguno que no es válido.",
  campos: { nombre },
});
const REPETIDO = mal("Ya hay un tipo con ese nombre");

let vez = 0;
let nombre = "";
beforeEach(() => {
  nombre = `Tipo propio ${++vez}`;
});

describe("la lista", () => {
  it("por nombre, con cuántas NC tiene cada uno, también borradas", async () => {
    const id = await nuevoTipo("Otro tipo");
    await nuevaNc(id);
    await nuevaNc(id, -1);
    const sinUsar = await nuevoTipo("Antes que todos");
    const { estado, cuerpo } = await llamar(["GET", ""]);
    expect(estado).toBe(200);
    // Las 16 de la semilla: las pares son del 2, y la 16 está vinculada y es del 1.
    expect(cuerpo).toEqual([
      { id: sinUsar, nombre: "Antes que todos", usos: 0 },
      { id, nombre: "Otro tipo", usos: 2 },
      { id: 1, nombre: "Tipo de prueba 1", usos: 9 },
      { id: 2, nombre: "Tipo de prueba 2", usos: 7 },
    ]);
  });

  it("403 a un técnico", async () => {
    await seRechaza(
      ["GET", ""],
      403,
      { error: "Los tipos solo los ven y los cambian Calidad y los administradores." },
      TECNICO,
    );
  });
});

const ESCRITURAS: [caso: string, escritura: (id: number, nombre: string) => Escritura][] = [
  ["crear", (_id, actual) => crear(`${actual} nuevo`)],
  ["cambiar", (id, actual) => cambiar(id, actual, `${actual} cambiado`)],
  ["eliminar", (id, actual) => eliminar(id, actual)],
];
describe.each(ESCRITURAS)("%s", (_caso, escritura) => {
  it("403 a un técnico", async () => {
    const id = await nuevoTipo(nombre);
    const error = "Solo Calidad y los administradores pueden hacer cambios en No Conformidades.";
    await seRechaza(escritura(id, nombre), 403, { error }, TECNICO);
  });

  it("firma quien actúa de verdad", async () => {
    const id = await nuevoTipo(nombre);
    const actor = { actor_id_lanzadera: "4", actor_nombre: "Persona Prueba04", modo: "actuar" };
    const antes = await filas("tblog");
    const { estado } = await llamar(escritura(id, nombre), { suplantacion: actor });
    expect(estado).toBeLessThan(300);
    const conocidas = new Set(antes.map((l) => l.idlog));
    expect((await filas("tblog")).filter((l) => !conocidas.has(l.idlog))).toMatchObject([
      { usuario: "prueba04" },
    ]);
  });

  it("si falla el histórico, tampoco queda el cambio", async () => {
    const id = await nuevoTipo(nombre);
    const antes = await todo();
    await sql`ALTER TABLE noconformidades_legacy.tblog
      ADD CONSTRAINT falla CHECK (false) NOT VALID`.execute(db);
    try {
      expect((await llamar(escritura(id, nombre))).estado).toBe(500);
    } finally {
      await sql`ALTER TABLE noconformidades_legacy.tblog DROP CONSTRAINT falla`.execute(db);
    }
    expect(await todo()).toEqual(antes);
  });
});

describe("el nombre, al crear y al cambiar", () => {
  it("es obligatorio, cabe en la columna y no se repite, sin distinguir mayúsculas", async () => {
    await nuevoTipo(nombre);
    const otro = await nuevoTipo(`${nombre} b`);
    for (const escritura of [crear, (n: unknown) => cambiar(otro, `${nombre} b`, n)]) {
      await seRechaza(escritura("  "), 400, mal("Escriba el tipo"));
      await seRechaza(escritura(undefined), 400, mal("Escriba el tipo"));
      await seRechaza(escritura(7), 400, mal("Escriba el tipo"));
      await seRechaza(escritura("x".repeat(256)), 400, mal("No puede pasar de 255 caracteres"));
      await seRechaza(escritura(` ${nombre.toUpperCase()} `), 400, REPETIDO);
    }
  });

  it("con 255 caracteres sí cabe", async () => {
    const largo = nombre.padEnd(255, "x");
    expect((await llamar(crear(largo))).cuerpo).toMatchObject({ nombre: largo });
  });
});

describe("crear", () => {
  it("lo guarda sin espacios alrededor y lo anota sin decir de qué es, como el Access", async () => {
    const id = expect.any(Number);
    const antes = await filas("tbtiposncproyectos");
    const { log } = await todo();
    const { estado, cuerpo } = await llamar(crear(`  ${nombre} `));
    expect([estado, cuerpo]).toEqual([201, { id, nombre, usos: 0 }]);
    const conocidos = new Set(antes.map((t) => t.idtipo));
    expect((await filas("tbtiposncproyectos")).filter((t) => !conocidos.has(t.idtipo))).toEqual([
      { idtipo: cuerpo.id, tipologia: nombre },
    ]);
    const conocidas = new Set(log.map((l) => l.idlog));
    expect((await filas("tblog")).filter((l) => !conocidas.has(l.idlog))).toMatchObject([
      { idnc: null, idac: null, idar: null, titulo: `Alta de Tipo: ${nombre}`, linea: null },
    ]);
  });

  it("dos personas el mismo a la vez: una lo crea y a la otra se le dice que ya está", async () => {
    // Con la tabla bloqueada, las dos esperan a la vez.
    const { lanzadas } = await db.transaction().execute(async (trx) => {
      await sql`LOCK TABLE noconformidades_legacy.tbtiposncproyectos
        IN SHARE ROW EXCLUSIVE MODE`.execute(trx);
      const lanzadas = Promise.all([
        llamar(crear(nombre), { sub: "3" }),
        llamar(crear(nombre.toUpperCase()), { sub: "4" }),
      ]);
      await expect
        .poll(
          // Fuera de la transacción: dentro, esa vista no se actualiza.
          async () =>
            (
              await sql<{ n: number }>`SELECT count(*)::int AS n FROM pg_stat_activity
                WHERE datname = current_database() AND wait_event_type = 'Lock'`.execute(db)
            ).rows[0]?.n,
          { timeout: 20_000 },
        )
        .toBe(2);
      return { lanzadas };
    });
    const respuestas = await lanzadas;
    expect(respuestas.map((r) => r.estado).toSorted()).toEqual([201, 400]);
    expect(respuestas.find((r) => r.estado === 400)?.cuerpo).toEqual(REPETIDO);
    const iguales = (await filas("tbtiposncproyectos")).filter(
      (t) => String(t.tipologia).toLowerCase() === nombre.toLowerCase(),
    );
    expect(iguales).toHaveLength(1);
  });
});

describe("cambiar", () => {
  it("dice cuántas NC pasan a enseñar el nombre nuevo, que es el que tienen después", async () => {
    const id = await nuevoTipo(nombre);
    await nuevaNc(id);
    await nuevaNc(id, -1);
    const nuevo = `${nombre} cambiado`;
    await seGuarda(
      cambiar(id, nombre, ` ${nuevo} `),
      { estado: 200, cuerpo: { id, nombre: nuevo, usos: 2 } },
      (antes) => antes.map((t) => (t.idtipo === id ? { ...t, tipologia: nuevo } : t)),
      `Edición de Tipo: ${nuevo}`,
    );
  });

  it("puede cambiar solo las mayúsculas del suyo", async () => {
    const id = await nuevoTipo(nombre);
    const { estado, cuerpo } = await llamar(cambiar(id, nombre, nombre.toUpperCase()));
    expect([estado, cuerpo.nombre]).toEqual([200, nombre.toUpperCase()]);
  });

  it("con el mismo nombre no hay nada que guardar", async () => {
    const id = await nuevoTipo(nombre);
    const error = "No hay cambios que guardar.";
    await seRechaza(cambiar(id, nombre, `${nombre} `), 409, { error });
  });

  it("uno que está sin nombre se puede nombrar", async () => {
    const id = await nuevoTipo(null);
    expect((await llamar(cambiar(id, "", nombre))).cuerpo).toMatchObject({ id, nombre });
  });
});

describe("eliminar", () => {
  it("uno sin usar se elimina y queda anotado", async () => {
    const id = await nuevoTipo(nombre);
    await seGuarda(
      eliminar(id, nombre),
      { estado: 200, cuerpo: { id, nombre } },
      (antes) => antes.filter((t) => t.idtipo !== id),
      `Eliminación de Tipo: ${nombre}`,
    );
  });

  it("uno en uso no, aunque solo lo tenga una NC borrada, y se dice cuántas", async () => {
    const id = await nuevoTipo(nombre);
    await nuevaNc(id, -1);
    await seRechaza(eliminar(id, nombre), 409, {
      error: "Lo usa 1 no conformidad. No se puede eliminar.",
    });
    await nuevaNc(id);
    await seRechaza(eliminar(id, nombre), 409, {
      error: "Lo usan 2 no conformidades. No se puede eliminar.",
    });
  });
});

describe("cambiar y eliminar", () => {
  it("si ya no es el que se miraba, se dice quién lo ha cambiado y el nombre de ahora", async () => {
    const id = await nuevoTipo(nombre);
    const nuevo = `${nombre} de otra persona`;
    expect((await llamar(cambiar(id, nombre, nuevo), { sub: "4" })).estado).toBe(200);
    const cambiada = {
      error: "No se ha grabado: Persona Prueba04 ha cambiado este tipo.",
      codigo: "cambiada",
      quien: "Persona Prueba04",
      cuando: expect.stringMatching(/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d$/),
      nombre: nuevo,
    };
    await seRechaza(cambiar(id, nombre, "Mío"), 409, cambiada);
    await seRechaza(eliminar(id, nombre), 409, cambiada);
  });

  it("si el histórico no dice quién, tampoco se dice", async () => {
    const id = await nuevoTipo(nombre);
    await seRechaza(eliminar(id, "Otro"), 409, {
      error: "No se ha grabado: otra persona ha cambiado este tipo.",
      codigo: "cambiada",
      quien: null,
      cuando: null,
      nombre,
    });
  });

  it("404 si ya no está y 400 si falta la base o el identificador no vale", async () => {
    const id = await nuevoTipo(nombre);
    const sinBase = { error: "La petición no es válida.", campos: {} };
    await seRechaza(["PUT", `/${id}`, { nombre: "Otro" }], 400, sinBase);
    await seRechaza(["DELETE", `/${id}`], 400, sinBase);
    for (const [metodo, cuerpo] of [
      ["PUT", { base: nombre, nombre: "Otro" }],
      ["DELETE", { base: nombre }],
    ] as const) {
      await seRechaza([metodo, "/99999", cuerpo], 404, { error: "No existe o ya no está." });
      await seRechaza([metodo, "/x", cuerpo], 400, { error: "Identificador no válido." });
    }
  });
});
