import type { FastifyInstance } from "fastify";
import { sql } from "kysely";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { sembrar } from "../src/server/seed-datos.js";
import { ADMIN1, crearApp, limpiarEstado, sesionDe, TRAMITADORA } from "./helpers.js";
import { listas } from "./listas-sql.js";
import { type BdTemporal, crearBd } from "./pg.js";

let bd: BdTemporal;
let app: FastifyInstance;
let ahora: Date;

beforeAll(async () => {
  bd = await crearBd();
  await sembrar(bd.db);
});
afterAll(async () => {
  await bd.cerrar();
});
beforeEach(async () => {
  await limpiarEstado(bd.db);
  ahora = new Date("2026-12-14T10:00:00Z");
  app = await crearApp(bd, { ahora: () => ahora });
});
afterEach(async () => {
  await app.close();
});

const get = (headers: { cookie: string }, url: string) =>
  app.inject({ method: "GET", url, headers });

type Tarea = {
  id: number;
  nombre: string;
  recuento: number;
  urgencia: string;
  items: { id: number; codigo: string; titulo: string; fecha: string | null }[];
};

describe("GET /api/tareas", () => {
  it("sin sesión responde 401", async () => {
    const res = await app.inject({ method: "GET", url: "/api/tareas" });
    expect(res.statusCode).toBe(401);
  });

  it("devuelve las seis listas con el recuento de las condiciones legacy a 2026-12-14", async () => {
    const res = await get(await sesionDe(app, TRAMITADORA), "/api/tareas");
    expect(res.statusCode).toBe(200);
    const cuerpo = res.json() as { hoy: string; tareas: Tarea[] };
    expect(cuerpo.hoy).toBe("2026-12-14");
    expect(cuerpo.tareas.map((t) => t.id)).toEqual([1, 2, 3, 4, 5, 6]);
    expect(cuerpo.tareas.map((t) => t.recuento)).toEqual(await listas(bd));
    expect(cuerpo.tareas.map((t) => t.recuento)).toEqual([6, 7, 6, 7, 5, 8]);
    expect(cuerpo.tareas.map((t) => t.urgencia)).toEqual([
      "revisar",
      "urgente",
      "urgente",
      "atencion",
      "revisar",
      "atencion",
    ]);
    for (const t of cuerpo.tareas) {
      expect(t.nombre.length).toBeGreaterThan(0);
      expect(t.items).toHaveLength(Math.min(5, t.recuento));
      for (const item of t.items) {
        expect(item.codigo).toMatch(/^EXP-\d{4}-\d+$/);
        expect(item.titulo.length).toBeGreaterThan(0);
        expect(item.fecha).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      }
    }
  });

  it("la fecha de hoy sale del reloj inyectable", async () => {
    ahora = new Date("2026-12-22T09:00:00Z");
    const res = await get(await sesionDe(app, TRAMITADORA), "/api/tareas");
    const cuerpo = res.json() as { hoy: string; tareas: Tarea[] };
    expect(cuerpo.hoy).toBe("2026-12-22");
    expect(cuerpo.tareas.map((t) => t.recuento)).toEqual(await listas(bd, "2026-12-22"));
    expect(cuerpo.tareas.map((t) => t.recuento)).not.toEqual(await listas(bd));
  });

  it("una lista sin miembros pasa a «ok»", async () => {
    ahora = new Date("2030-01-01T09:00:00Z");
    const res = await get(await sesionDe(app, TRAMITADORA), "/api/tareas");
    const t = (res.json() as { tareas: Tarea[] }).tareas.find((x) => x.id === 2);
    expect(t).toMatchObject({ recuento: 0, urgencia: "ok", items: [] });
  });

  it("es global: todas las personas ven las mismas listas", async () => {
    const a = await get(await sesionDe(app, TRAMITADORA), "/api/tareas");
    const b = await get(await sesionDe(app, ADMIN1), "/api/tareas");
    expect((b.json() as { tareas: Tarea[] }).tareas).toEqual(
      (a.json() as { tareas: Tarea[] }).tareas,
    );
  });

  it("mientras Administradora 01 ve como la tramitadora, la identidad efectiva es la del sujeto", async () => {
    const headers = await sesionDe(app, ADMIN1);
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
      headers,
      payload: { sujetoId: sujeto, motivo: "Incidencia: revisar su bandeja", minutos: 30 },
    });
    expect(inicio.statusCode).toBe(201);
    const res = await get(headers, "/api/tareas");
    expect(res.statusCode).toBe(200);
    const cuerpo = res.json() as { usuario: { id: string; nombre: string }; tareas: Tarea[] };
    expect(cuerpo.usuario).toEqual({ id: String(sujeto), nombre: "Tramitadora 01" });
    expect(cuerpo.tareas.map((t) => t.recuento)).toEqual(await listas(bd));
  });
});

describe("GET /api/expedientes?tarea=: la guarda APLICAESTADO", () => {
  // La semilla ya no guarda «Desconocido»/«Adjudicada» con APLICAESTADO = 'No' (el legacy calcula
  // «NoAPlica»), así que las filas que prueban la guarda se insertan aquí a propósito.
  it("las tareas 1 y 4 excluyen los expedientes con APLICAESTADO = 'No' y conservan los de 'Sí'", async () => {
    await sql`
      INSERT INTO expedientes_legacy.tbexpedientes
        (idexpediente, titulo, estado, aplicaestado, fechaadjudicacion)
      VALUES
        (9101, 'Zzguarda desconocido no', 'Desconocido', 'No', NULL),
        (9102, 'Zzguarda desconocido si', 'Desconocido', 'Sí', NULL),
        (9103, 'Zzguarda adjudicada no', 'Adjudicada', 'No', '2026-11-01'),
        (9104, 'Zzguarda adjudicada si', 'Adjudicada', 'Sí', '2026-11-01')`.execute(bd.db);
    try {
      const cookie = await sesionDe(app, TRAMITADORA);
      const ids = async (tarea: number) =>
        (
          (await get(cookie, `/api/expedientes?tarea=${tarea}&size=200`)).json() as {
            items: { id: number }[];
          }
        ).items.map((i) => i.id);
      const t1 = await ids(1);
      expect(t1).toContain(9102);
      expect(t1).not.toContain(9101);
      const t4 = await ids(4);
      expect(t4).toContain(9104);
      expect(t4).not.toContain(9103);
    } finally {
      await sql`DELETE FROM expedientes_legacy.tbexpedientes
        WHERE idexpediente IN (9101, 9102, 9103, 9104)`.execute(bd.db);
    }
  });
});

describe("GET /api/proximos", () => {
  it("sin sesión responde 401", async () => {
    const res = await app.inject({ method: "GET", url: "/api/proximos" });
    expect(res.statusCode).toBe(401);
  });

  it("lista hitos, fines de contrato y fines de garantía de los próximos 30 días, por fecha", async () => {
    const res = await get(await sesionDe(app, TRAMITADORA), "/api/proximos");
    expect(res.statusCode).toBe(200);
    const cuerpo = res.json() as {
      desde: string;
      hasta: string;
      eventos: { tipo: string; fecha: string; id: number; codigo: string; titulo: string }[];
    };
    expect(cuerpo.desde).toBe("2026-12-14");
    expect(cuerpo.hasta).toBe("2027-01-12");
    const esperado = await sql<{ tipo: string; n: string }>`
      SELECT tipo, count(*) AS n FROM (
        SELECT 'hito' AS tipo, h.fechahito::date AS f FROM expedientes_legacy.tbexpedienteshitos h
        UNION ALL SELECT 'fin_contrato', fechafincontrato::date FROM expedientes_legacy.tbexpedientes
        UNION ALL SELECT 'fin_garantia', fechafingarantia::date FROM expedientes_legacy.tbexpedientes
      ) x WHERE f >= '2026-12-14'::date AND f < '2026-12-14'::date + 30
      GROUP BY tipo ORDER BY tipo`.execute(bd.db);
    const obtenido = new Map<string, number>();
    for (const e of cuerpo.eventos) obtenido.set(e.tipo, (obtenido.get(e.tipo) ?? 0) + 1);
    expect([...obtenido].sort()).toEqual(esperado.rows.map((r) => [r.tipo, Number(r.n)]).sort());
    expect(esperado.rows.length).toBeGreaterThan(0);
    const fechas = cuerpo.eventos.map((e) => e.fecha);
    expect(fechas).toEqual([...fechas].sort());
    for (const f of fechas) {
      expect(f >= "2026-12-14" && f <= "2027-01-12").toBe(true);
    }
  });
});
