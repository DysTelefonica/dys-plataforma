import type { BdTemporal } from "@dys/pruebas-pg";
import { type Kysely, sql } from "kysely";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { Database } from "../src/server/db.js";
import { type Abierto, abrirBanco } from "./maquinas-ayudas.js";
import {
  atajos,
  type Banco,
  crearBanco,
  crearBaseDeDatos,
  PERSONAS,
  vaciar,
} from "./tablero-ayudas.js";

/*
 * Solo envía la ficha quien dio de alta la tarea con SU CUENTA (y aún tramita la aplicación) o la administración
 * general. El nombre nunca decide: dos personas con el mismo nombre no se confunden.
 */

let bd: BdTemporal<Kysely<Database>>;
let b: Banco;
let cerrar: () => Promise<void>;
let a: ReturnType<typeof atajos>;

beforeAll(async () => {
  bd = await crearBaseDeDatos();
});
afterAll(async () => {
  await bd.cerrar();
});
beforeEach(async () => {
  await vaciar(bd.db);
  ({ banco: b, cerrar } = await crearBanco(bd));
  a = atajos(b);
});
afterEach(async () => {
  await cerrar();
});

const SOLO_AUTORIA =
  "Solo puede aprobarla o rechazarla quien la propuso o la administración general.";
const APROBAR = { resultado: "aprobada", probado: "Probado." };
const RECHAZAR = { resultado: "rechazada", probado: "Probado.", mal: "No funciona." };

const foto = async () =>
  JSON.stringify(
    await Promise.all(
      ["tareas", "rondas", "vinculos", "movimientos"].map(
        async (t) =>
          (await sql.raw(`SELECT * FROM desarrollo.${t} ORDER BY 1, 2`).execute(bd.db)).rows,
      ),
    ),
  );

/** Una tarea creada por `quien` en `aplicacion` y llevada a «Para prueba» por la administración (el salto no exige nada), con una PR: sin ella no se aprueba. */
async function enPrueba(
  quien: "alfa" | "alfa2" | "beta" = "alfa",
  aplicacion = "alfa",
): Promise<number> {
  const id = await a.alta(quien, { aplicacion });
  const res = await b.pedir("admin", "POST", `/api/tareas/${id}/recolocar`, {
    de: "backlog",
    a: "prueba",
  });
  if (res.statusCode !== 200) throw new Error(`recolocar: ${res.statusCode} ${res.body}`);
  await a.pr(id, 200);
  return id;
}

const ficha = (id: number, quien: keyof typeof PERSONAS, cuerpo: object = APROBAR, extra = {}) =>
  b.pedir(quien, "POST", `/api/tareas/${id}/ficha`, { ronda: 1, ...cuerpo }, extra);

const creador = async (id: number) =>
  (
    await sql<{
      autor_id: string | null;
    }>`SELECT autor_id FROM desarrollo.tareas WHERE id = ${id}`.execute(bd.db)
  ).rows[0]?.autor_id;

describe("quién guarda la cuenta de quien propone", () => {
  it("la persona que da de alta guarda su identificador; el nombre sigue siendo el de la identidad", async () => {
    const id = await a.alta("alfa");
    expect(await creador(id)).toBe(PERSONAS.alfa.sub);
    const admin = await a.alta("admin");
    expect(await creador(admin)).toBe(PERSONAS.admin.sub);
  });

  it("suplantando en «actuar», el de la persona suplantada, como el nombre", async () => {
    const res = await b.pedir(
      "alfa",
      "POST",
      "/api/tareas",
      { aplicacion: "alfa", titulo: "Un título", descripcion: "Una descripción" },
      {
        pase: {
          suplantacion: {
            actor_id_lanzadera: "900",
            actor_nombre: "Persona Prueba09",
            modo: "actuar",
          },
        },
        cabeceras: { "x-confirmar-actuar": "1" },
      },
    );
    expect(res.statusCode).toBe(201);
    expect(await creador(res.json().id)).toBe(PERSONAS.alfa.sub);
  });
});

describe("enviar la ficha", () => {
  it("quien propuso la tarea la aprueba", async () => {
    const id = await enPrueba("alfa");
    const res = await ficha(id, "alfa");
    expect([res.statusCode, res.json().columna]).toEqual([200, "aprobada"]);
  });

  it("quien propuso la tarea la rechaza", async () => {
    const id = await enPrueba("alfa");
    const res = await ficha(id, "alfa", RECHAZAR);
    expect([res.statusCode, res.json().columna]).toEqual([200, "rechazada"]);
  });

  it("otra persona de la misma aplicación recibe 403 con la frase y no cambia nada", async () => {
    const id = await enPrueba("alfa");
    const antes = await foto();
    for (const cuerpo of [APROBAR, RECHAZAR]) {
      const res = await ficha(id, "alfa2", cuerpo);
      expect([res.statusCode, res.json()]).toEqual([403, { error: SOLO_AUTORIA }]);
    }
    expect(await foto()).toBe(antes);
  });

  it("la administración general la envía en cualquier tarea", async () => {
    const delAdmin = await enPrueba("alfa");
    expect((await ficha(delAdmin, "admin")).statusCode).toBe(200);
    const propia = await a.alta("admin");
    await b.pedir("admin", "POST", `/api/tareas/${propia}/recolocar`, {
      de: "backlog",
      a: "prueba",
    });
    expect((await ficha(propia, "admin", RECHAZAR)).statusCode).toBe(200);
  });

  it("quien propuso y ya no tramita la aplicación no puede, y nada cambia", async () => {
    const id = await enPrueba("alfa");
    const antes = await foto();
    // Con otro permiso en la misma aplicación, con ninguno y con el de otra aplicación.
    for (const [permisos, estado] of [
      [PERSONAS.otroPermiso.permisos, 403],
      [[], 403],
      [PERSONAS.beta.permisos, 404],
    ] as const) {
      const res = await ficha(id, "alfa", APROBAR, { pase: { permisos } });
      expect(res.statusCode).toBe(estado);
      expect(res.json().error).not.toBe(SOLO_AUTORIA);
    }
    expect(await foto()).toBe(antes);
  });

  it("dos personas con el mismo nombre no se confunden: decide la cuenta", async () => {
    const id = await enPrueba("alfa");
    const antes = await foto();
    const homonima = await ficha(id, "alfa2", APROBAR, { pase: { nombre: PERSONAS.alfa.nombre } });
    expect([homonima.statusCode, homonima.json()]).toEqual([403, { error: SOLO_AUTORIA }]);
    expect(await foto()).toBe(antes);
    // Y quien propuso, con otro nombre en su pase, sigue siendo quien propuso.
    const cambiada = await ficha(id, "alfa", APROBAR, { pase: { nombre: "Persona Prueba99" } });
    expect(cambiada.statusCode).toBe(200);
  });

  it("una tarea sin cuenta guardada (anterior a esta regla) solo la envía la administración", async () => {
    const id = await enPrueba("alfa");
    await sql`UPDATE desarrollo.tareas SET autor_id = NULL WHERE id = ${id}`.execute(bd.db);
    const antes = await foto();
    const res = await ficha(id, "alfa");
    expect([res.statusCode, res.json()]).toEqual([403, { error: SOLO_AUTORIA }]);
    expect(await foto()).toBe(antes);
    expect((await ficha(id, "admin")).statusCode).toBe(200);
  });

  it("la suplantación, en «ver» y en «actuar», sigue siendo 403 y no cambia nada", async () => {
    const id = await enPrueba("alfa");
    const antes = await foto();
    for (const modo of ["ver", "actuar"] as const) {
      const res = await ficha(id, "alfa", APROBAR, {
        pase: {
          suplantacion: { actor_id_lanzadera: "900", actor_nombre: "Persona Prueba09", modo },
        },
        cabeceras: { "x-confirmar-actuar": "1" },
      });
      expect(res.statusCode, modo).toBe(403);
    }
    expect(await foto()).toBe(antes);
  });

  it("dos aplicaciones: quien propuso en una no toca la de la otra, y cada cual la suya", async () => {
    const enAlfa = await enPrueba("alfa");
    const enBeta = await enPrueba("beta", "beta");
    const antes = await foto();
    expect((await ficha(enBeta, "alfa")).statusCode).toBe(404);
    expect((await ficha(enAlfa, "beta")).statusCode).toBe(404);
    expect(await foto()).toBe(antes);
    expect((await ficha(enBeta, "beta")).statusCode).toBe(200);
    expect((await ficha(enAlfa, "alfa")).statusCode).toBe(200);
  });
});

describe("lo que ve el navegador", () => {
  it("esMia y autorConocido en el resumen y el detalle; nunca el identificador", async () => {
    const mia = await a.alta("alfa");
    const antigua = await a.alta("alfa");
    await sql`UPDATE desarrollo.tareas SET autor_id = NULL WHERE id = ${antigua}`.execute(bd.db);
    const vista = async (quien: keyof typeof PERSONAS) => {
      const lista = (await b.pedir(quien, "GET", "/api/tareas")).json() as {
        id: number;
        esMia: boolean;
        autorConocido: boolean;
      }[];
      const detalle = (await b.pedir(quien, "GET", `/api/tareas/${mia}`)).json();
      expect(detalle.esMia).toBe(lista.find((t) => t.id === mia)?.esMia);
      return lista
        .map((t) => [t.id, t.esMia, t.autorConocido])
        .sort((x, y) => Number(x[0]) - Number(y[0]));
    };
    expect(await vista("alfa")).toEqual([
      [mia, true, true],
      [antigua, false, false],
    ]);
    expect(await vista("alfa2")).toEqual([
      [mia, false, true],
      [antigua, false, false],
    ]);
    expect(await vista("admin")).toEqual([
      [mia, false, true],
      [antigua, false, false],
    ]);
    const crudo = (await b.pedir("alfa", "GET", `/api/tareas/${mia}`)).body;
    expect(crudo).not.toMatch(/autor_?[iI]d|usuarioId/);
    expect(crudo).not.toContain(`"${PERSONAS.alfa.sub}"`);
  });
});

describe("tarea creada por un cliente máquina", () => {
  let m: Abierto;
  beforeAll(async () => {
    m = await abrirBanco(bd);
  });
  afterAll(async () => {
    await m.cerrar();
  });

  it("no guarda cuenta; solo la administración envía la ficha, y la máquina nunca ve esMia", async () => {
    await vaciar(bd.db);
    const c = await m.darDeAlta("ia-autor", ["leer", "administrar"]);
    const alta = await m.api(c.token, "POST", "/api/tareas", {
      aplicacion: "alfa",
      titulo: "Un título",
      descripcion: "Una descripción",
      solicitantes: [PERSONAS.alfa.nombre],
    });
    expect(alta.statusCode).toBe(201);
    const id = alta.json().id as number;
    expect(alta.json().esMia).toBe(false);
    expect(await creador(id)).toBeNull();
    await m.banco.pedir("admin", "POST", `/api/tareas/${id}/recolocar`, {
      de: "backlog",
      a: "prueba",
    });
    await m.banco.pedir("admin", "POST", `/api/tareas/${id}/vinculos`, {
      tipo: "pr",
      numero: 200,
    });
    const antes = await foto();
    const res = await m.banco.pedir("alfa", "POST", `/api/tareas/${id}/ficha`, {
      ronda: 1,
      ...APROBAR,
    });
    expect([res.statusCode, res.json()]).toEqual([403, { error: SOLO_AUTORIA }]);
    expect(await foto()).toBe(antes);
    const lista = await m.api(c.token, "GET", "/api/tareas");
    expect(lista.json().map((t: { esMia: boolean }) => t.esMia)).toEqual([false]);
    expect(
      (await m.banco.pedir("admin", "POST", `/api/tareas/${id}/ficha`, { ronda: 1, ...APROBAR }))
        .statusCode,
    ).toBe(200);
  });
});
