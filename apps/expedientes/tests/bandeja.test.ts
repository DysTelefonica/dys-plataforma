import type { FastifyInstance } from "fastify";
import { type RawBuilder, sql } from "kysely";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { sembrar } from "../src/server/seed-datos.js";
import { ESTADOS_TITULO } from "../src/shared/estados.js";
import { ADMIN1, crearApp, limpiarEstado, sesionDe, TRAMITADORA } from "./helpers.js";
import { listas } from "./listas-sql.js";
import { type BdTemporal, crearBd } from "./pg.js";

let bd: BdTemporal;
let app: FastifyInstance;
let cookie: { cookie: string };

beforeAll(async () => {
  bd = await crearBd();
  await sembrar(bd.db);
});
afterAll(async () => {
  await bd.cerrar();
});
beforeEach(async () => {
  await limpiarEstado(bd.db);
  app = await crearApp(bd, { ahora: () => new Date("2026-12-14T10:00:00Z") });
  cookie = await sesionDe(app, TRAMITADORA);
});
afterEach(async () => {
  await app.close();
});

type Item = {
  id: number;
  codigo: string;
  titulo: string;
  organo: string | null;
  estado: string | null;
  tipo: string | null;
  adjudicado: string | null;
  importe: number | null;
  fin: string | null;
  adjudicacion: string | null;
  oferta: string | null;
};
type Pagina = { total: number; page: number; size: number; paginas: number; items: Item[] };

const get = (query = "", headers = cookie) =>
  app.inject({ method: "GET", url: `/api/expedientes${query}`, headers });
const pagina = async (query = ""): Promise<Pagina> => {
  const res = await get(query);
  expect(res.statusCode, res.body).toBe(200);
  return res.json();
};
const contar = async (donde: RawBuilder<unknown>): Promise<number> =>
  Number(
    (
      await sql<{ n: string }>`
        SELECT count(*) AS n FROM expedientes_legacy.tbexpedientes e
        LEFT JOIN expedientes_legacy.tborganoscontratacion o
          ON o.idorganocontratacion = e.idorganocontratacion
        WHERE ${donde}`.execute(bd.db)
    ).rows[0]?.n,
  );
const todos = async (query: string): Promise<Item[]> => (await pagina(`?size=200${query}`)).items;

describe("GET /api/expedientes: acceso", () => {
  it("sin sesión responde 401", async () => {
    const res = await app.inject({ method: "GET", url: "/api/expedientes" });
    expect(res.statusCode).toBe(401);
  });

  it("la colección solo admite el alta (POST, tests/alta.test.ts): sin cuerpo válido no crea nada, y PUT y DELETE responden 404", async () => {
    const antes = (await pagina()).total;
    const res = await app.inject({ method: "POST", url: "/api/expedientes", headers: cookie });
    expect(res.statusCode).toBe(400);
    expect((await pagina()).total).toBe(antes);
    for (const method of ["PUT", "DELETE"] as const) {
      const otra = await app.inject({ method, url: "/api/expedientes", headers: cookie });
      expect(otra.statusCode).toBe(404);
    }
  });
});

describe("GET /api/expedientes: paginación", () => {
  it("por defecto devuelve la página 1 de 50 con el total", async () => {
    const p = await pagina();
    expect(p).toMatchObject({ total: 150, page: 1, size: 50, paginas: 3 });
    expect(p.items).toHaveLength(50);
    const [primero] = p.items;
    expect(primero).toMatchObject({
      codigo: expect.stringMatching(/^EXP-\d{4}-\d+$/),
      titulo: expect.any(String),
    });
    expect(Object.keys(primero ?? {}).sort()).toEqual(
      [
        "adjudicacion",
        "adjudicado",
        "codigo",
        "estado",
        "fin",
        "id",
        "importe",
        "oferta",
        "organo",
        "tipo",
        "titulo",
      ].sort(),
    );
  });

  it("las páginas no se solapan y la última lleva el resto", async () => {
    const ids = new Set<number>();
    for (const [n, esperados] of [
      [1, 60],
      [2, 60],
      [3, 30],
    ] as const) {
      const p = await pagina(`?page=${n}&size=60`);
      expect(p.items).toHaveLength(esperados);
      for (const i of p.items) ids.add(i.id);
    }
    expect(ids.size).toBe(150);
  });

  it("una página más allá del final está vacía pero conserva el total", async () => {
    const p = await pagina("?page=4&size=50");
    expect(p).toMatchObject({ total: 150, page: 4, items: [] });
  });

  it("size 200 es el máximo", async () => {
    expect((await pagina("?size=200")).items).toHaveLength(150);
  });

  it.each([["size=201"], ["size=0"], ["size=-1"], ["size=abc"], ["page=0"], ["page=1.5"]])(
    "%s responde 400",
    async (consulta) => {
      const res = await get(`?${consulta}`);
      expect(res.statusCode).toBe(400);
      expect(res.json().error).toEqual(expect.any(String));
    },
  );
});

describe("GET /api/expedientes: orden", () => {
  it("ordena por código ascendente y descendente", async () => {
    const asc = (await todos("&sort=codigo&dir=asc")).map((i) => i.id);
    const desc = (await todos("&sort=codigo&dir=desc")).map((i) => i.id);
    const sql_ = await sql<{ id: number }>`
      SELECT idexpediente AS id FROM expedientes_legacy.tbexpedientes
      ORDER BY codexplargo, idexpediente`.execute(bd.db);
    expect(asc).toEqual(sql_.rows.map((r) => r.id));
    expect(desc).toEqual([...asc].reverse());
  });

  it("por defecto ordena por código ascendente", async () => {
    expect((await todos("")).map((i) => i.id)).toEqual(
      (await todos("&sort=codigo&dir=asc")).map((i) => i.id),
    );
  });

  it("ordena por fecha con los nulos al final", async () => {
    for (const dir of ["asc", "desc"] as const) {
      const fechas = (await todos(`&sort=fin&dir=${dir}`)).map((i) => i.fin);
      const conFecha = fechas.filter((f): f is string => f !== null);
      expect(conFecha.length).toBeGreaterThan(0);
      expect(fechas.slice(0, conFecha.length)).toEqual(conFecha);
      const esperado = [...conFecha].sort();
      expect(conFecha).toEqual(dir === "asc" ? esperado : esperado.reverse());
    }
  });

  it.each([
    "titulo",
    "organo",
    "estado",
    "tipo",
    "adjudicado",
    "importe",
    "adjudicacion",
    "oferta",
  ])("acepta ordenar por %s", async (columna) => {
    const res = await get(`?sort=${columna}`);
    expect(res.statusCode, res.body).toBe(200);
  });

  it.each([
    "sort=idexpediente",
    "sort=observaciones",
    "sort=codigo;DROP TABLE x",
    "sort=",
    "dir=up",
  ])("%s responde 400 sin ejecutar nada", async (consulta) => {
    const res = await get(`?${encodeURI(consulta)}`);
    expect(res.statusCode).toBe(400);
    expect(res.json().error).toEqual(expect.any(String));
  });
});

describe("GET /api/expedientes: filtros", () => {
  it("estado", async () => {
    const esperado = await contar(sql`e.estado = 'Oferta'`);
    expect(esperado).toBeGreaterThan(0);
    const items = await todos("&estado=Oferta");
    expect(items).toHaveLength(esperado);
    for (const i of items) expect(i.estado).toBe("Oferta");
  });

  it.each(ESTADOS_TITULO)(
    "estado %s: el título guardado, con su tilde codificada",
    async (titulo) => {
      const esperado = await contar(sql`e.estado = ${titulo}`);
      expect(esperado).toBeGreaterThan(0);
      const items = await todos(`&estado=${encodeURIComponent(titulo)}`);
      expect(items).toHaveLength(esperado);
      for (const i of items) expect(i.estado).toBe(titulo);
    },
  );

  it("los títulos y los expedientes sin estado (NULL) suman todos los expedientes", async () => {
    let suma = await contar(sql`e.estado IS NULL`);
    expect(suma).toBeGreaterThan(0);
    for (const t of ESTADOS_TITULO) {
      suma += (await pagina(`?estado=${encodeURIComponent(t)}&size=1`)).total;
    }
    expect(suma).toBe(150);
  });

  it("el estado no distingue mayúsculas, como Jet", async () => {
    const exacto = await pagina("?estado=Ejecuci%C3%B3n&size=1");
    expect((await pagina("?estado=EJECUCI%C3%93N&size=1")).total).toBe(exacto.total);
  });

  it("los identificadores de ColEstados no son valores guardados: no devuelven nada", async () => {
    expect((await pagina("?estado=EnEjecucion&size=1")).total).toBe(0);
    expect((await pagina("?estado=EnGarantia&size=1")).total).toBe(0);
  });

  it("no hay lista de «estado desconocido» (tarea=1 da 400), pero «Desconocido» sigue siendo un estado por el que filtrar", async () => {
    expect((await get("?tarea=1")).statusCode).toBe(400);
    const items = await todos("&estado=Desconocido");
    expect(items.length).toBeGreaterThan(0);
    for (const i of items) expect(i.estado).toBe("Desconocido");
  });

  it("órgano de contratación (por id del catálogo)", async () => {
    const organo = await sql<{ id: number; nombre: string }>`
      SELECT idorganocontratacion AS id, organocontratacion AS nombre
      FROM expedientes_legacy.tborganoscontratacion ORDER BY idorganocontratacion LIMIT 1`.execute(
      bd.db,
    );
    const { id, nombre } = organo.rows[0] ?? { id: 0, nombre: "" };
    const esperado = await contar(sql`e.idorganocontratacion = ${id}`);
    expect(esperado).toBeGreaterThan(0);
    const items = await todos(`&organo=${id}`);
    expect(items).toHaveLength(esperado);
    for (const i of items) expect(i.organo).toBe(nombre);
  });

  it.each([
    ["expediente", sql`lower(e.esexpediente) = 'sí'`],
    ["basado", sql`lower(e.esbasado) = 'sí'`],
    ["acuerdo_marco", sql`lower(e.esam) = 'sí'`],
  ] as const)("tipo %s", async (tipo, condicion) => {
    const esperado = await contar(condicion);
    expect(esperado).toBeGreaterThan(0);
    const items = await todos(`&tipo=${tipo}`);
    expect(items).toHaveLength(esperado);
    for (const i of items) expect(i.tipo).toBe(tipo);
  });

  it.each([
    ["Sí", sql`lower(e.adjudicado) = 'sí'`],
    ["No", sql`lower(e.adjudicado) = 'no'`],
  ] as const)("adjudicado %s", async (valor, condicion) => {
    const esperado = await contar(condicion);
    expect(esperado).toBeGreaterThan(0);
    const items = await todos(`&adjudicado=${encodeURIComponent(valor)}`);
    expect(items).toHaveLength(esperado);
    for (const i of items) expect(i.adjudicado).toBe(valor);
  });

  it("rangos de fechas (límites incluidos)", async () => {
    const casos = [
      ["adjudicacion", "fechaadjudicacion"],
      ["fin", "fechafincontrato"],
      ["oferta", "fechaoferta"],
    ] as const;
    for (const [param, columna] of casos) {
      const c = sql.raw(`e.${columna}`);
      const esperado = await contar(sql`${c} >= '2026-01-01'::date AND ${c} < '2026-07-01'::date`);
      const total = (await pagina(`?${param}Desde=2026-01-01&${param}Hasta=2026-06-30&size=1`))
        .total;
      expect(esperado, param).toBeGreaterThan(0);
      expect(total, param).toBe(esperado);
      const soloDesde = await contar(sql`${c} >= '2026-12-01'::date`);
      expect((await pagina(`?${param}Desde=2026-12-01&size=1`)).total, param).toBe(soloDesde);
      const soloHasta = await contar(sql`${c} < '2025-01-01'::date`);
      expect((await pagina(`?${param}Hasta=2024-12-31&size=1`)).total, param).toBe(soloHasta);
    }
  });

  it.each([
    "adjudicacionDesde=2026-13-01",
    "finHasta=ayer",
    "ofertaDesde=2026-12-31&ofertaHasta=2026-01-01",
    "estado=",
    "organo=abc",
    "tipo=otro",
    "adjudicado=talvez",
    "tarea=0",
    "tarea=7",
    "tarea=x",
    "desconocido=1",
  ])("%s responde 400", async (consulta) => {
    const res = await get(`?${consulta}`);
    expect(res.statusCode).toBe(400);
    expect(res.json().error).toEqual(expect.any(String));
  });

  it("tarea=<id> reutiliza las condiciones de las listas de trabajo", async () => {
    const recuentos = (await listas(bd)).slice(1);
    for (const [i, n] of recuentos.entries()) {
      const p = await pagina(`?tarea=${i + 2}&size=1`);
      expect(p.total, `tarea ${i + 2}`).toBe(n);
      expect(n).toBeGreaterThan(0);
    }
  });

  it("tarea=<id> usa el reloj inyectable", async () => {
    await app.close();
    app = await crearApp(bd, { ahora: () => new Date("2026-12-22T09:00:00Z") });
    cookie = await sesionDe(app, TRAMITADORA);
    const recuentos = (await listas(bd, "2026-12-22")).slice(1);
    for (const [i, n] of recuentos.entries()) {
      expect((await pagina(`?tarea=${i + 2}&size=1`)).total, `tarea ${i + 2}`).toBe(n);
    }
  });

  it("los filtros se combinan con AND", async () => {
    const esperado = await contar(sql`e.estado = 'Oferta' AND lower(e.adjudicado) = 'no'`);
    const p = await pagina("?estado=Oferta&adjudicado=No&size=200");
    expect(p.total).toBe(esperado);
    for (const i of p.items) expect([i.estado, i.adjudicado]).toEqual(["Oferta", "No"]);
    expect((await pagina("?tarea=6&estado=Oferta")).total).toBeLessThanOrEqual(
      (await pagina("?tarea=6")).total,
    );
  });
});

describe("GET /api/expedientes: búsqueda q", () => {
  const coincidencias = (fragmento: string) =>
    contar(sql`(
      coalesce(nullif(e.codexplargo, ''), e.codexp, '') ILIKE ${`%${fragmento}%`}
      OR e.titulo ILIKE ${`%${fragmento}%`}
      OR o.organocontratacion ILIKE ${`%${fragmento}%`})`);

  it("busca por código sin distinguir mayúsculas", async () => {
    const { codigo } = (await todos("&sort=codigo")).at(10) ?? { codigo: "" };
    const q = codigo.toLowerCase();
    const items = await todos(`&q=${encodeURIComponent(q)}`);
    expect(items.map((i) => i.codigo)).toContain(codigo);
    expect(items).toHaveLength(await coincidencias(q));
  });

  it("busca por título y por órgano de contratación", async () => {
    for (const fragmento of ["armamento", "ciberespacio", "soporte"]) {
      const esperado = await coincidencias(fragmento);
      expect(esperado, fragmento).toBeGreaterThan(0);
      expect((await pagina(`?q=${fragmento.toUpperCase()}&size=1`)).total, fragmento).toBe(
        esperado,
      );
    }
    const porOrgano = await todos("&q=armamento");
    expect(porOrgano.some((i) => i.organo?.toLowerCase().includes("armamento"))).toBe(true);
  });

  it("ignora los acentos en ambos sentidos", async () => {
    const sinAcento = await pagina("?q=direccion&size=1");
    const conAcento = await pagina(`?q=${encodeURIComponent("DIRECCIÓN")}&size=1`);
    expect(sinAcento.total).toBeGreaterThan(0);
    expect(conAcento.total).toBe(sinAcento.total);
    expect(sinAcento.total).toBe(await coincidencias("dirección"));
  });

  it("varias palabras deben aparecer todas, cada una en código, título u órgano", async () => {
    const una = (await pagina("?q=direccion&size=1")).total;
    const dos = await pagina("?q=direccion+armamento&size=200");
    expect(dos.total).toBeGreaterThan(0);
    expect(dos.total).toBeLessThanOrEqual(una);
    for (const i of dos.items) {
      const texto = `${i.codigo} ${i.titulo} ${i.organo}`.toLowerCase();
      expect(texto).toContain("armamento");
    }
  });

  it("los comodines de SQL se buscan literalmente", async () => {
    expect((await pagina("?q=%25&size=1")).total).toBe(0);
    expect((await pagina("?q=_&size=1")).total).toBe(0);
  });

  it("un texto vacío o de espacios no filtra, y uno demasiado largo es 400", async () => {
    expect((await pagina("?q=%20%20&size=1")).total).toBe(150);
    expect((await get(`?q=${"a".repeat(201)}`)).statusCode).toBe(400);
  });

  it("se combina con los filtros", async () => {
    const esperado = await contar(sql`e.estado = 'Oferta' AND e.titulo ILIKE '%soporte%'`);
    expect((await pagina("?q=soporte&estado=Oferta&size=1")).total).toBe(esperado);
  });
});

describe("GET /api/expedientes/filtros", () => {
  it("sin sesión responde 401", async () => {
    const res = await app.inject({ method: "GET", url: "/api/expedientes/filtros" });
    expect(res.statusCode).toBe(401);
  });

  it("los estados son los títulos del legacy (ColEstadosTitulo), no los textos de tbestados", async () => {
    const res = await app.inject({
      method: "GET",
      url: "/api/expedientes/filtros",
      headers: cookie,
    });
    expect((res.json() as { estados: string[] }).estados).toEqual([...ESTADOS_TITULO]);
  });

  it("devuelve los estados y los órganos de contratación de los catálogos", async () => {
    const res = await app.inject({
      method: "GET",
      url: "/api/expedientes/filtros",
      headers: cookie,
    });
    expect(res.statusCode).toBe(200);
    const cuerpo = res.json() as {
      estados: string[];
      organos: { id: number; nombre: string }[];
    };
    expect(cuerpo.estados).toContain("Oferta");
    expect(cuerpo.estados).toContain("Desconocido");
    expect(cuerpo.organos.length).toBeGreaterThan(3);
    expect(cuerpo.organos.map((o) => o.nombre)).toContain(
      "Dirección General de Armamento y Material",
    );
  });
});

describe("GET /api/expedientes: suplantación", () => {
  it("quien ve como otra persona obtiene lo mismo (las listas son globales)", async () => {
    const admin1 = await sesionDe(app, ADMIN1);
    const sujeto = (
      await bd.db
        .selectFrom("expedientes.usuarios")
        .select("id")
        .where("email", "=", TRAMITADORA)
        .executeTakeFirstOrThrow()
    ).id;
    const inicio = await app.inject({
      method: "POST",
      url: "/api/suplantacion",
      headers: admin1,
      payload: { sujetoId: sujeto, motivo: "Incidencia: revisar su bandeja", minutos: 30 },
    });
    expect(inicio.statusCode).toBe(201);
    const propia = await get("?tarea=2&size=200");
    const vista = await get("?tarea=2&size=200", admin1);
    expect(vista.statusCode).toBe(200);
    expect(vista.json()).toEqual(propia.json());
  });
});
