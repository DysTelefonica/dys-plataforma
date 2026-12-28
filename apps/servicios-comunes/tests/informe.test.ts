import type { BdTemporal } from "@dys/pruebas-pg";
import type { Kysely } from "kysely";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { Database } from "../src/server/db.js";
import { informeSchema } from "../src/shared/informe.js";
import { APLICACIONES } from "./ayudas.js";
import { type Abierto, abrirBanco } from "./maquinas-ayudas.js";
import { atajos, crearBanco, crearBaseDeDatos, vaciar } from "./tablero-ayudas.js";

let bd: BdTemporal<Kysely<Database>>;
let a: Abierto;
let ayudas: ReturnType<typeof atajos>;

beforeAll(async () => {
  bd = await crearBaseDeDatos();
  a = await abrirBanco(bd);
  ayudas = atajos(a.banco);
});
afterAll(async () => {
  await a.cerrar();
  await bd.cerrar();
});
beforeEach(async () => {
  await vaciar(bd.db);
});

const en = (instante: string) => {
  a.reloj.actual = new Date(instante);
};
const informe = async (consulta = "", quien: Parameters<typeof a.banco.pedir>[0] = "admin") =>
  a.banco.pedir(quien, "GET", `/api/informe${consulta}`);
const put = (quien: Parameters<typeof a.banco.pedir>[0], url: string, cuerpo: object) =>
  a.banco.pedir(quien, "PUT", url, cuerpo);
const post = (quien: Parameters<typeof a.banco.pedir>[0], url: string, cuerpo: object) =>
  a.banco.pedir(quien, "POST", url, cuerpo);

/**
 * Siete tareas con las fechas pensadas para las fronteras (hoy es el 15 de diciembre en Madrid):
 *  A alfa, aprobada el 10 a las 23:30 UTC, es decir el día 11 en Madrid
 *  B alfa propuesta · C alfa planificada a futuro · D beta planificada y retrasada (1 día)
 *  E alfa en desarrollo, prevista hoy (no está retrasada) · F alfa descartada el 12
 *  G alfa para prueba, prevista el 1 (retrasada)
 */
async function sembrar() {
  en("2026-11-30T10:00:00Z");
  // La da de alta quien después envía la ficha: solo quien propuso la tarea o la administración la envían.
  const A = await ayudas.alta("alfa", { solicitantes: ["Ana Ruiz"] });
  en("2026-12-01T10:00:00Z");
  const G = await ayudas.alta("alfa");
  en("2026-12-02T10:00:00Z");
  const B = await ayudas.alta("alfa", { titulo: "Propuesta B" });
  en("2026-12-03T10:00:00Z");
  const C = await ayudas.alta("alfa");
  en("2026-12-07T10:00:00Z");
  const D = await post("admin", "/api/tareas", {
    aplicacion: "beta",
    titulo: "Tarea de beta",
    descripcion: "Texto interno que no sale en el informe.",
    solicitantes: ["ana ruiz"],
  });
  en("2026-12-08T10:00:00Z");
  const E = await ayudas.alta("alfa");
  en("2026-12-09T10:00:00Z");
  const F = await ayudas.alta("alfa");

  en("2026-12-09T12:00:00Z");
  await ayudas.planificar(A);
  await ayudas.issue(A, 1);
  await ayudas.pr(A, 2);
  await ayudas.aPrueba(A);
  en("2026-12-10T23:30:00Z");
  await ayudas.ficha(A, { resultado: "aprobada", probado: "Todo bien." });

  en("2026-12-09T13:00:00Z");
  await ayudas.planificar(C);
  const idD = D.json().id as number;
  await post("admin", `/api/tareas/${idD}/planificar`, {
    fechaPrevista: "2026-12-14",
    motivo: "Prevista.",
  });
  await ayudas.planificar(G);
  await put("admin", `/api/tareas/${G}/fechas`, { fechaPrevista: "2026-12-01", motivo: "Ajuste." });
  await ayudas.issue(G, 3);
  await ayudas.pr(G, 4);
  await ayudas.aPrueba(G);
  await ayudas.planificar(E);
  await ayudas.issue(E, 5);
  await put("admin", `/api/tareas/${E}/fechas`, { fechaPrevista: "2026-12-15", motivo: "Ajuste." });
  await put("admin", `/api/tareas/${E}/personas`, { resolutores: ["Luis Gómez", "Marta Díaz"] });
  await put("admin", `/api/tareas/${A}/personas`, { resolutores: ["Luis Gómez"] });

  en("2026-12-12T09:00:00Z");
  await post("admin", `/api/tareas/${F}/descartar`, { motivo: "Ya no hace falta." });
  await ayudas.alta("alfa", { titulo: "Comentada" }).then(async (id) => {
    await post("admin", `/api/tareas/${id}/comentarios`, { texto: "COMENTARIO-SECRETO" });
  });
  en("2026-12-15T10:00:00Z");
  return { A, B, C, D: idD, E, F, G };
}

const PERIODO = "?desde=2026-11-30&hasta=2026-12-15";

describe("GET /api/informe: cifras", () => {
  it("respeta el esquema compartido y cuenta cada estado una sola vez", async () => {
    await sembrar();
    const res = await informe(PERIODO);
    expect(res.statusCode).toBe(200);
    const i = informeSchema.parse(res.json());
    expect(i.version).toBe(1);
    expect(i.hoy).toBe("2026-12-15");
    expect(i.periodo).toEqual({ desde: "2026-11-30", hasta: "2026-12-15" });
    // La octava tarea, «Comentada», es una propuesta más: 8 en total.
    expect(i.resumen).toEqual({
      total: 8,
      hechas: 1,
      hechasSinFicha: 0,
      enCurso: 2,
      planificadas: 2,
      propuestas: 2,
      retrasadas: 2,
      descartadas: 1,
      creadas: 8,
      sinAsignar: 5,
    });
  });

  it("«hecho» usa el día de Madrid de la ficha enviada, no el de UTC ni el de la tarea", async () => {
    const ids = await sembrar();
    const i = informeSchema.parse((await informe(PERIODO)).json());
    expect(i.hecho.map((t) => [t.id, t.fechaAprobacion])).toEqual([[ids.A, "2026-12-11"]]);
    // El día 10 a las 23:30 UTC ya es el 11 en Madrid: fuera de un periodo que acaba el 10.
    const hasta10 = informeSchema.parse(
      (await informe("?desde=2026-11-30&hasta=2026-12-10")).json(),
    );
    expect(hasta10.hecho).toEqual([]);
    expect(hasta10.resumen.hechas).toBe(0);
    const desde11 = informeSchema.parse(
      (await informe("?desde=2026-12-11&hasta=2026-12-15")).json(),
    );
    expect(desde11.hecho).toHaveLength(1);
  });

  it("retrasada = fecha prevista anterior a hoy y ni aprobada ni descartada; hoy no cuenta", async () => {
    const ids = await sembrar();
    const i = informeSchema.parse((await informe(PERIODO)).json());
    expect(i.retrasadas.map((t) => [t.id, t.diasRetraso])).toEqual([
      [ids.G, 14],
      [ids.D, 1],
    ]);
    const todas = [
      ...i.hecho,
      ...i.enCurso,
      ...i.loQueFalta.planificadas,
      ...i.loQueFalta.propuestas,
    ];
    expect(todas.find((t) => t.id === ids.E)?.retrasada).toBe(false);
    expect(todas.find((t) => t.id === ids.A)?.retrasada).toBe(false);
    // A medianoche en Madrid (23:30 UTC del 15) ya es el 16: la tarea de «hoy» pasa a estar retrasada.
    en("2026-12-15T23:30:00Z");
    const noche = informeSchema.parse((await informe(PERIODO)).json());
    expect(noche.hoy).toBe("2026-12-16");
    expect(noche.retrasadas.map((t) => t.id)).toContain(ids.E);
  });

  it("reparte las secciones: en curso por columna, lo que falta por fecha, propuestas por antigüedad", async () => {
    const ids = await sembrar();
    const i = informeSchema.parse((await informe(PERIODO)).json());
    expect(i.enCurso.map((t) => [t.id, t.columna, t.ronda])).toEqual([
      [ids.E, "desarrollo", 1],
      [ids.G, "prueba", 1],
    ]);
    expect(i.loQueFalta.planificadas.map((t) => t.id)).toEqual([ids.D, ids.C]);
    expect(i.loQueFalta.propuestas.map((t) => t.titulo)).toEqual(["Propuesta B", "Comentada"]);
  });

  it("evolución semanal: de lunes a domingo, recortada al periodo, con pendientes al cierre", async () => {
    await sembrar();
    const i = informeSchema.parse((await informe(PERIODO)).json());
    expect(i.semanas).toEqual([
      { semana: "2026-11-30", creadas: 4, aprobadas: 0, descartadas: 0, pendientes: 4 },
      { semana: "2026-12-07", creadas: 4, aprobadas: 1, descartadas: 1, pendientes: 6 },
      { semana: "2026-12-14", creadas: 0, aprobadas: 0, descartadas: 0, pendientes: 6 },
    ]);
  });

  it("desglose por aplicación, por solicitante y por resolutor (solo con nombres)", async () => {
    await sembrar();
    const i = informeSchema.parse((await informe(`${PERIODO}&nombres=true`)).json());
    expect(i.porAplicacion.map((x) => [x.clave, x.total, x.hechas, x.retrasadas])).toEqual([
      ["alfa", 7, 1, 1],
      ["beta", 1, 0, 1],
      ["gamma", 0, 0, 0],
    ]);
    expect(i.porAplicacion[0]?.semanas.at(-1)?.pendientes).toBe(5);
    const ana = i.porSolicitante?.find((p) => p.nombre === "Ana Ruiz");
    expect(ana).toEqual({
      nombre: "Ana Ruiz",
      hechas: 1,
      hechasSinFicha: 0,
      enCurso: 0,
      planificadas: 1,
      propuestas: 0,
      retrasadas: 1,
    });
    const luis = i.porResolutor?.find((p) => p.nombre === "Luis Gómez");
    expect(luis).toMatchObject({ hechas: 1, enCurso: 1 });
    expect(i.nombresIncluidos).toBe(true);
  });

  it("sin `nombres=true` no sale ningún nombre de persona, ni el autor, ni textos de comentarios o descripciones", async () => {
    await sembrar();
    const res = await informe(PERIODO);
    const i = informeSchema.parse(res.json());
    expect(i.nombresIncluidos).toBe(false);
    expect(i.porSolicitante).toBeNull();
    expect(i.porResolutor).toBeNull();
    expect(i.hecho[0]?.solicitantes).toBeNull();
    expect(i.hecho[0]?.resolutores).toBeNull();
    for (const prohibido of [
      "Ana Ruiz",
      "ana ruiz",
      "Luis Gómez",
      "Persona Prueba0",
      "COMENTARIO-SECRETO",
      "Texto interno",
      "autor",
    ]) {
      expect(res.body).not.toContain(prohibido);
    }
  });

  it("con `nombres=true` cada tarea lleva sus solicitantes y resolutores", async () => {
    const ids = await sembrar();
    const i = informeSchema.parse((await informe(`${PERIODO}&nombres=true`)).json());
    const A = i.hecho.find((t) => t.id === ids.A);
    expect(A?.solicitantes).toEqual(["Ana Ruiz"]);
    expect(A?.resolutores).toEqual(["Luis Gómez"]);
  });

  it("sin `trazabilidad=true` no hay issues ni PR; con ella, las de cada ronda", async () => {
    const ids = await sembrar();
    const sin = await informe(PERIODO);
    expect(sin.body).not.toContain("github.com");
    expect(informeSchema.parse(sin.json()).hecho[0]?.vinculos).toBeNull();
    const con = informeSchema.parse((await informe(`${PERIODO}&trazabilidad=true`)).json());
    expect(con.hecho.find((t) => t.id === ids.A)?.vinculos).toEqual([
      {
        ronda: 1,
        tipo: "issue",
        repositorio: "org-ejemplo/repo-alfa",
        numero: 1,
        url: "https://github.com/org-ejemplo/repo-alfa/issues/1",
      },
      {
        ronda: 1,
        tipo: "pr",
        repositorio: "org-ejemplo/repo-alfa",
        numero: 2,
        url: "https://github.com/org-ejemplo/repo-alfa/pull/2",
      },
    ]);
  });

  it("sin periodo, los últimos 30 días contando hoy y todas las aplicaciones", async () => {
    await sembrar();
    const i = informeSchema.parse((await informe()).json());
    expect(i.periodo).toEqual({ desde: "2026-11-16", hasta: "2026-12-15" });
    expect(i.aplicaciones.map((x) => x.clave)).toEqual(["alfa", "beta", "gamma"]);
  });
});

describe("GET /api/informe: quién y qué", () => {
  it("una persona solo ve sus aplicaciones; pedir otra es 404 y el filtro acota", async () => {
    await sembrar();
    const i = informeSchema.parse((await informe(PERIODO, "alfa")).json());
    expect(i.aplicaciones.map((x) => x.clave)).toEqual(["alfa"]);
    expect(i.resumen.total).toBe(7);
    const ajena = await informe(`${PERIODO}&aplicacion=beta`, "alfa");
    expect(ajena.statusCode).toBe(404);
    expect(ajena.json()).toEqual({ error: "La aplicación no existe." });
    const filtrada = informeSchema.parse((await informe(`${PERIODO}&aplicacion=beta`)).json());
    expect(filtrada.resumen.total).toBe(1);
    expect(filtrada.aplicaciones.map((x) => x.clave)).toEqual(["beta"]);
  });

  it("sin papel es 403", async () => {
    expect((await informe("", "sinPapel")).statusCode).toBe(403);
  });

  it("una máquina con `leer` lo ve; sin `leer`, 403", async () => {
    await sembrar();
    const lector = await a.darDeAlta("ia-lector", ["leer"]);
    const ok = await a.api(lector.token, "GET", `/api/informe${PERIODO}`);
    expect(ok.statusCode).toBe(200);
    expect(informeSchema.parse(ok.json()).resumen.total).toBe(8);
    const escritor = await a.darDeAlta("ia-escritor", ["actualizar"]);
    const no = await a.api(escritor.token, "GET", `/api/informe${PERIODO}`);
    expect(no.statusCode).toBe(403);
    expect(no.json()).toEqual({ error: "No tienes permiso para hacer esto." });
  });

  it("rechaza fechas o consultas no válidas con 400 y nombra el campo", async () => {
    for (const [consulta, campo] of [
      ["?desde=ayer", "desde"],
      ["?desde=2026-02-30", "desde"],
      ["?desde=2026-12-15&hasta=2026-12-01", "hasta"],
      ["?desde=2020-01-01&hasta=2026-12-15", "desde"],
      ["?nombres=si", "nombres"],
      ["?sorpresa=1", "Petición no válida"],
    ] as const) {
      const res = await informe(consulta);
      expect(res.statusCode, consulta).toBe(400);
      expect(res.json().error, consulta).toContain(campo);
    }
  });
});

describe("GET /api/informe: aplicación retirada de la configuración", () => {
  it("conserva sus tareas y solo las ve el administrador general", async () => {
    await post("admin", "/api/tareas", {
      aplicacion: "gamma",
      titulo: "Tarea de una aplicación retirada",
      descripcion: "Texto.",
      solicitantes: ["Persona Prueba01"],
    });
    const { banco, cerrar } = await crearBanco(bd, {
      aplicaciones: APLICACIONES.filter((x) => x.clave !== "gamma"),
      ahora: () => a.reloj.actual,
    });
    try {
      const admin = informeSchema.parse((await banco.pedir("admin", "GET", "/api/informe")).json());
      expect(admin.aplicaciones.map((x) => x.clave)).toEqual(["alfa", "beta", "gamma"]);
      expect(admin.aplicaciones[2]).toEqual({ clave: "gamma", nombre: "gamma" });
      expect(admin.resumen.total).toBe(1);
      expect(admin.loQueFalta.propuestas[0]?.aplicacion).toBe("gamma");
      const persona = informeSchema.parse(
        (await banco.pedir("alfa", "GET", "/api/informe")).json(),
      );
      expect(persona.resumen.total).toBe(0);
      expect(persona.aplicaciones.map((x) => x.clave)).toEqual(["alfa"]);
    } finally {
      await cerrar();
    }
  });
});

describe("GET /api/tareas: filtros solicitante y resolutor", () => {
  it("coinciden con el nombre exacto, sin distinguir mayúsculas", async () => {
    const ids = await sembrar();
    const lista = async (q: string) =>
      ((await a.banco.pedir("admin", "GET", `/api/tareas${q}`)).json() as { id: number }[])
        .map((t) => t.id)
        .sort((x, y) => x - y);
    expect(await lista("?solicitante=ANA%20ruiz")).toEqual([ids.A, ids.D].sort((x, y) => x - y));
    expect(await lista("?resolutor=luis%20g%C3%B3mez")).toEqual(
      [ids.A, ids.E].sort((x, y) => x - y),
    );
    expect(await lista("?resolutor=Luis")).toEqual([]);
    expect(await lista("?solicitante=Ana&resolutor=Luis%20G%C3%B3mez")).toEqual([]);
    expect(
      await lista("?solicitante=Ana%20Ruiz&resolutor=Luis%20G%C3%B3mez&columna=aprobada"),
    ).toEqual([ids.A]);
  });

  it("un nombre vacío o repetido es 400 y sin filtro todo sigue igual", async () => {
    await sembrar();
    expect((await a.banco.pedir("admin", "GET", "/api/tareas?solicitante=")).statusCode).toBe(400);
    expect(
      (await a.banco.pedir("admin", "GET", "/api/tareas?resolutor=a&resolutor=b")).statusCode,
    ).toBe(400);
    expect(((await a.banco.pedir("admin", "GET", "/api/tareas")).json() as unknown[]).length).toBe(
      8,
    );
  });
});
