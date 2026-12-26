import ExcelJS from "exceljs";
import type { FastifyInstance } from "fastify";
import { sql } from "kysely";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { cargarFamiliaE2E } from "../src/server/e2e-json/cargar.js";
import { crearApp, sesionDe, TRAMITADORA } from "./helpers.js";
import { type BdTemporal, crearBd } from "./pg.js";

/*
 * El nombre de los responsables sale de la Lanzadera, hayan entrado o no en la web, en todas las salidas. Cada persona
 * es la responsable de calidad, la de seguridad y la jefa de proyecto de su propio expediente, que lleva su mismo id.
 */

type Persona = {
  id: number;
  que: string;
  lanzadera?: string | null;
  web?: string;
  baja?: true;
  /** Lo que se enseña; en la búsqueda no se ofrece quien no está en ningún sitio. */
  nombre: string;
  encontrada: boolean;
};
const PERSONAS: Persona[] = [
  { id: 7001, que: "que no ha entrado nunca", lanzadera: "Zz Sin Entrar", nombre: "Zz Sin Entrar" },
  { id: 7002, que: "de baja", lanzadera: "Zz De Baja", baja: true, nombre: "Zz De Baja" },
  {
    id: 7003,
    que: "con otro nombre en la web",
    lanzadera: "Zz Nombre Bueno",
    web: "Zz Nombre Viejo",
    nombre: "Zz Nombre Bueno",
  },
  { id: 7004, que: "que solo está en la web", web: "Zz Solo Web", nombre: "Zz Solo Web" },
  { id: 7005, que: "que no está en ningún sitio", nombre: "(usuario 7005 no encontrado)" },
  { id: 7006, que: "sin nombre", lanzadera: null, nombre: "(usuario 7006 no encontrado)" },
].map((p) => ({ ...p, encontrada: !p.nombre.startsWith("(") }) as Persona);

let bd: BdTemporal;
let app: FastifyInstance;
let cookie: { cookie: string };

beforeAll(async () => {
  bd = await crearBd();
  app = await crearApp(bd, { ahora: () => new Date("2026-04-01T10:00:00Z") });
  cookie = await sesionDe(app, TRAMITADORA);
  for (const { id, lanzadera, web, baja } of PERSONAS) {
    if (lanzadera !== undefined) {
      await sql`INSERT INTO lanzadera_legacy.tbusuariosaplicaciones
          (id, correousuario, nombre, fechabaja)
        VALUES (${id}, ${`p${id}@ejemplo.invalid`}, ${lanzadera}, ${baja ? "2026-01-01" : null})`.execute(
        bd.db,
      );
    }
    if (web) {
      await sql`INSERT INTO expedientes.usuarios
          (email, nombre, cargo, perfil, password_hash, id_lanzadera)
        VALUES (${`p${id}@ejemplo.invalid`}, ${web}, 'Cargo', 'Consulta', 'x', ${id})`.execute(
        bd.db,
      );
    }
    await sql`INSERT INTO expedientes_legacy.tbexpedientes
        (idexpediente, titulo, nemotecnico, codexp, codexplargo, esam, eslote, esbasado, esexpediente,
         postagedo, agedysgenerico, idresponsablecalidad, idresponsableseguridad, fechafincontrato, garantiameses)
      VALUES (${id}, ${`Zz ${id}`}, ${`ZZ${id}`}, ${`ZZ/${id}`}, ${`ZZ-${id}`}, 'No', 'No', 'No', 'Sí',
         'Sí', 'No', ${id}, ${id}, '2026-04-05', 12)`.execute(bd.db);
    await sql`INSERT INTO expedientes_legacy.tbexpedientesresponsables
        (idexpediente, idusuario, esjefeproyecto, espreventa)
      VALUES (${id}, ${id}, 'Sí', 'No')`.execute(bd.db);
  }
});
afterAll(async () => {
  await app?.close();
  await bd?.cerrar();
});

const pedir = async (url: string) => {
  const res = await app.inject({ url, headers: cookie });
  expect(res.statusCode, `${url}: ${res.body.slice(0, 200)}`).toBe(200);
  return res;
};
const json = async (url: string) => (await pedir(url)).json();
const excel = async (url: string) => {
  const libro = new ExcelJS.Workbook();
  await libro.xlsx.load((await pedir(url)).rawPayload as unknown as ExcelJS.Buffer);
  const hoja = libro.worksheets[0] as ExcelJS.Worksheet;
  const cabeceras = (hoja.getRow(1).values as string[]).slice(1);
  return Object.fromEntries(cabeceras.map((c, i) => [c, hoja.getRow(2).getCell(i + 1).value]));
};

describe.each(PERSONAS)("una persona $que", ({ id, nombre, encontrada, lanzadera }) => {
  it("sale en la ficha", async () => {
    const ficha = await json(`/api/expedientes/${id}`);
    const campo = (clave: string) =>
      ficha.general.find((c: { clave: string }) => c.clave === clave)?.valor;
    expect(campo("responsablecalidad")).toBe(nombre);
    expect(campo("responsableseguridad")).toBe(nombre);
    expect(ficha.entidades.responsables.map((r: { nombre: string }) => r.nombre)).toEqual([nombre]);
  });

  it("sale en el informe de la tarea", async () => {
    const { columnas, filas } = await json("/api/tareas/2/informe");
    const fila = JSON.stringify(filas.find((f: unknown) => JSON.stringify(f).includes(`Zz ${id}`)));
    expect(columnas).toContain("RESP. CALIDAD");
    expect(fila.split(JSON.stringify(nombre))).toHaveLength(3);
  });

  it.each([
    ["simple", "/api/busqueda/exportar?consulta=simple&ids="],
    ["completo", "/api/busqueda/exportar?consulta=completa&ids="],
    ["de la búsqueda técnica", "/api/expedientes/tecnica/exportar.xlsx?codexp=ZZ/"],
  ])("sale en el Excel %s", async (_cual, url) => {
    expect(await excel(url + id)).toMatchObject({
      "Jefe Proyecto": `${nombre} (JP)`,
      Calidad: nombre,
      Seguridad: nombre,
    });
  });

  it("se puede buscar por ella, en las dos búsquedas, si se sabe quién es", async () => {
    const opciones = await json("/api/busqueda/opciones");
    const tecnica = await json("/api/expedientes/tecnica/opciones");
    for (const lista of [opciones.tecnicos, opciones.calidad, opciones.jps, tecnica.miembros]) {
      expect(lista.includes(nombre)).toBe(encontrada);
    }
    if (!encontrada) return;
    const q = encodeURIComponent(nombre);
    for (const criterio of ["calidad", "tecnico", "jp"]) {
      const { nodos } = await json(`/api/busqueda?${criterio}=${q}`);
      expect([criterio, nodos.map((n: { id: number }) => n.id)]).toEqual([criterio, [id]]);
    }
    const resultado = (await pedir(`/api/expedientes/tecnica?miembro=${q}`)).body;
    expect(PERSONAS.filter((p) => resultado.includes(`Zz ${p.id}`)).map((p) => p.id)).toEqual([id]);
  });

  it("sigue elegida al editar el expediente", async () => {
    const { calidad, seguridad } = await json(`/api/expedientes/${id}/edicion`);
    for (const lista of [calidad, seguridad]) expect(lista).toEqual([{ id, nombre }]);
  });

  it("en el JSON de E2E va lo que dice la Lanzadera, como en el Access", async () => {
    const texto = JSON.stringify(await cargarFamiliaE2E(bd.db, [id]));
    if (lanzadera) expect(texto).toContain(lanzadera);
    expect(texto).not.toContain("no encontrado");
    expect(texto).not.toMatch(/Zz Nombre Viejo|Zz Solo Web/);
  });
});

it("los combos de calidad y seguridad ofrecen a quien tiene el papel, haya entrado o no, y a nadie de baja", async () => {
  await sql`INSERT INTO expedientes_legacy.tbresponsablesporrol (idresponsableporrol, idusuario, rol)
    SELECT 7000 + 10 * r.n + u, 7000 + u, r.rol
    FROM (VALUES (1, 'Calidad'), (2, 'Seguridad')) r (n, rol), generate_series(1, 5) u`.execute(
    bd.db,
  );
  try {
    const { calidad, seguridad } = await json("/api/expedientes/7003/edicion");
    for (const lista of [calidad, seguridad]) {
      expect(lista).toEqual([
        { id: 7003, nombre: "Zz Nombre Bueno" },
        { id: 7001, nombre: "Zz Sin Entrar" },
        { id: 7004, nombre: "Zz Solo Web" },
      ]);
    }
  } finally {
    await sql`DELETE FROM expedientes_legacy.tbresponsablesporrol
      WHERE idresponsableporrol BETWEEN 7000 AND 7099`.execute(bd.db);
  }
});

it("sin responsable de seguridad sigue saliendo «N/A», y sin el de calidad, nada", async () => {
  await sql`INSERT INTO expedientes_legacy.tbexpedientes
      (idexpediente, titulo, codexplargo, esam, eslote, esbasado, esexpediente,
       idresponsablecalidad, idresponsableseguridad)
    VALUES (7010, 'Zz 7010', 'ZZ-7010', 'No', 'No', 'No', 'Sí', NULL, NULL),
           (7011, 'Zz 7011', 'ZZ-7011', 'No', 'No', 'No', 'Sí', 0, 0)`.execute(bd.db);
  for (const id of [7010, 7011]) {
    const fila = await excel(`/api/busqueda/exportar?consulta=simple&ids=${id}`);
    expect([fila.Calidad, fila.Seguridad, fila["Jefe Proyecto"]]).toEqual([null, "N/A", null]);
    const { general } = await json(`/api/expedientes/${id}`);
    const vacios = general.filter((c: { clave: string }) => c.clave.startsWith("responsable"));
    expect(vacios.map((c: { valor: unknown }) => c.valor)).toEqual([null, null]);
  }
});
