import type { AddressInfo } from "node:net";
import ExcelJS from "exceljs";
import type { FastifyInstance } from "fastify";
import { sql } from "kysely";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { sembrar } from "../src/server/seed-datos.js";
import { ADMIN1, CONSULTA, crearApp, limpiarEstado, sesionDe, TRAMITADORA } from "./helpers.js";
import { type BdTemporal, crearBd } from "./pg.js";

let bd: BdTemporal;
let app: FastifyInstance;
let cookie: { cookie: string };

/**
 * Informes Excel del legacy: Consulta Simple (EXP-049), Informe Unificado (EXP-052) y la completa
 * alineada con el Access (jefes de proyecto con rol, EnlazadoE2E y OrdinalE2E). Expedientes propios
 * (9801..9810, «Zzinf» en el título) sobre la semilla:
 *   9801 AM ▸ 9802 lote ▸ 9803 basado (el completo: 4 responsables, enlace E2E vivo, todo informado)
 *   9801 ▸ 9804 basado (enlace E2E dado de baja, sin responsable de seguridad)  9801 ▸ 9810 basado
 *   9805 individual AGEDYS genérico (solo un técnico)
 *   9806 AM ▸ 9807 lote ▸ 9808 basado; 9806 ▸ 9809 basado
 * Calidad «Persona 05 Calidad»: 9803, 9808, 9809 y 9810.
 */
beforeAll(async () => {
  bd = await crearBd();
  await sembrar(bd.db);
  await sql`INSERT INTO expedientes.usuarios (id, email, nombre, cargo, perfil, password_hash, id_lanzadera)
    OVERRIDING SYSTEM VALUE
    VALUES (9801, 'persona01@ejemplo.invalid', 'Persona 01 JP', 'Cargo', 'Consulta', 'x', 9811),
           (9802, 'persona02@ejemplo.invalid', 'Persona 02 Preventa', 'Cargo', 'Consulta', 'x', 9812),
           (9803, 'persona03@ejemplo.invalid', 'Persona 03 Tecnica', 'Cargo', 'Consulta', 'x', 9813),
           (9804, 'persona04@ejemplo.invalid', 'Persona 04 Doble', 'Cargo', 'Consulta', 'x', 9814),
           (9805, 'persona05@ejemplo.invalid', 'Persona 05 Calidad', 'Cargo', 'Consulta', 'x', 9815),
           (9806, 'persona06@ejemplo.invalid', 'Persona 06 Seguridad', 'Cargo', 'Consulta', 'x', 9816),
           (9807, 'persona07@ejemplo.invalid', 'Persona 07 Generico', 'Cargo', 'Consulta', 'x', 9817)`.execute(
    bd.db,
  );
  await sql`INSERT INTO expedientes_legacy.tbejercitos (idejercito, ejercito)
    VALUES (9801, 'ZZEJERCITO')`.execute(bd.db);
  await sql`
    INSERT INTO expedientes_legacy.tbexpedientes
      (idexpediente, idexpedientepadre, titulo, nemotecnico, codexp, codexplargo, esam, eslote,
       esbasado, esexpediente, tipo, estado, ambito, agedysgenerico, idejercito,
       idresponsablecalidad, idresponsableseguridad, fechainiciocontrato, fechafincontrato,
       ordinale2e)
    VALUES
      (9801, NULL, 'Zzinf marco', 'ZZINF1', 'ZI/01', 'ZZI-0001', 'Sí', 'No', 'No', 'No', 'Marco', 'Oferta', 'DEFENSA', 'No', NULL, NULL, NULL, NULL, NULL, NULL),
      (9802, 9801, 'Zzinf lote', 'ZZINF2', 'ZI/02', 'ZZI-0002', 'No', 'Sí', 'No', 'No', 'Lote', 'Oferta', 'DEFENSA', 'No', NULL, NULL, NULL, NULL, NULL, NULL),
      (9803, 9802, 'Zzinf basado completo', 'ZZINF3', 'ZI/03', 'ZZI-0003', 'No', 'No', 'Sí', 'No', 'Basado', 'Ejecución', 'DEFENSA', 'No', 9801, 9815, 9816, '2026-01-31', '2027-03-05', 77),
      (9804, 9801, 'Zzinf basado sin enlace', 'ZZINF4', 'ZI/04', 'ZZI-0004', 'No', 'No', 'Sí', 'No', 'Basado', 'Cerrado', 'DEFENSA', 'No', NULL, NULL, 0, NULL, NULL, 55),
      (9805, NULL, 'Zzinf genérico', 'ZZINF5', 'ZI/05', 'ZZI-0005', 'No', 'No', 'No', 'Sí', 'Individual', 'Oferta', 'ZZAMB', 'Sí', NULL, NULL, NULL, NULL, NULL, NULL),
      (9806, NULL, 'Zzinf marco dos', 'ZZINF6', 'ZI/06', 'ZZI-0006', 'Sí', 'No', 'No', 'No', 'Marco', 'Oferta', 'DEFENSA', 'No', NULL, NULL, NULL, NULL, NULL, NULL),
      (9807, 9806, 'Zzinf lote dos', 'ZZINF7', 'ZI/07', 'ZZI-0007', 'No', 'Sí', 'No', 'No', 'Lote', 'Oferta', 'DEFENSA', 'No', NULL, NULL, NULL, NULL, NULL, NULL),
      (9808, 9807, 'Zzinf basado del lote dos', 'ZZINF8', 'ZI/08', 'ZZI-0008', 'No', 'No', 'Sí', 'No', 'Basado', 'Oferta', 'DEFENSA', 'No', NULL, 9815, NULL, NULL, NULL, NULL),
      (9809, 9806, 'Zzinf basado directo dos', 'ZZINF9', 'ZI/09', 'ZZI-0009', 'No', 'No', 'Sí', 'No', 'Basado', 'Oferta', 'DEFENSA', 'No', NULL, 9815, NULL, NULL, NULL, NULL),
      (9810, 9801, 'Zzinf basado directo uno', 'ZZINF10', 'ZI/10', 'ZZI-0010', 'No', 'No', 'Sí', 'No', 'Basado', 'Oferta', 'DEFENSA', 'No', NULL, 9815, NULL, NULL, NULL, NULL)`.execute(
    bd.db,
  );
  await sql`INSERT INTO expedientes_legacy.tbsuministradores
      (idsuministrador, nombre, cif, nemotecnico, consorciopropio)
    VALUES (9801, 'Zzinf Sociedad', 'B9801', 'ZZINFEMP', 'No')`.execute(bd.db);
  await sql`INSERT INTO expedientes_legacy.tbexpedientessuministradores
      (idexpediente, idsuministrador, idpadre, contratistaprincipal, subcontratista)
    VALUES (9803, 9801, NULL, 'Sí', 'No')`.execute(bd.db);
  // El orden de alta es el del informe: JP, Preventa, Técnico (ambas marcas a No), JP y Preventa.
  await sql`INSERT INTO expedientes_legacy.tbexpedientesresponsables
      (idexpediente, idusuario, esjefeproyecto, espreventa, correosiempre)
    VALUES (9803, 9811, 'Sí', 'No', 'No'),
           (9803, 9812, 'No', 'Sí', 'No'),
           (9803, 9813, 'No', 'No', 'No'),
           (9803, 9814, 'sí', 'SÍ', 'No'),
           (9805, 9817, 'No', NULL, 'No')`.execute(bd.db);
  await sql`INSERT INTO expedientes_legacy.tbe2eenlaces
      (idexpediente, ordinale2e, fechaalta, fechabaja, idusuarioalta)
    VALUES (9803, 77, '2026-01-01 00:00:00', NULL, 1),
           (9804, 55, '2026-01-01 00:00:00', '2026-02-01 00:00:00', 1)`.execute(bd.db);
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

const XLSX = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
type Celda = ExcelJS.CellValue;

/** Las 13 columnas de `Entorno.ColCamposInformeSimple` con los rótulos acordados (S6: «Estado»). */
const CABECERAS_SIMPLE = [
  "Contratistas",
  "Tipo",
  "Título",
  "Nº Exp. Corto",
  "Ejército",
  "Estado",
  "Fecha Inicio",
  "Fecha Fin",
  "Jefe Proyecto",
  "Calidad",
  "Seguridad",
  "EnlazadoE2E",
  "OrdinalE2E",
];

async function leer(url: string, headers: { cookie: string } = cookie) {
  const res = await app.inject({ method: "GET", url, headers });
  expect(res.statusCode, res.body.slice(0, 300)).toBe(200);
  expect(res.headers["content-type"]).toBe(XLSX);
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(res.rawPayload as unknown as ExcelJS.Buffer);
  const hoja = wb.worksheets[0];
  if (!hoja) throw new Error("sin hoja");
  const cabeceras = (hoja.getRow(1).values as Celda[]).slice(1) as string[];
  const filas: Record<string, Celda>[] = [];
  hoja.eachRow((fila, n) => {
    if (n > 1) {
      filas.push(Object.fromEntries(cabeceras.map((c, i) => [c, fila.getCell(i + 1).value])));
    }
  });
  return { res, hoja, cabeceras, filas };
}
const titulos = (filas: Record<string, Celda>[]) => filas.map((f) => String(f["Título"]));

const NOMBRES: Record<number, string> = {
  9801: "Zzinf marco",
  9802: "Zzinf lote",
  9803: "Zzinf basado completo",
  9804: "Zzinf basado sin enlace",
  9805: "Zzinf genérico",
  9806: "Zzinf marco dos",
  9807: "Zzinf lote dos",
  9808: "Zzinf basado del lote dos",
  9809: "Zzinf basado directo dos",
  9810: "Zzinf basado directo uno",
};
const enOrden = (...ids: number[]) => ids.map((i) => NOMBRES[i]);

describe("GET /api/busqueda/exportar?consulta=simple (EXP-049)", () => {
  const simple = (query: string, headers = cookie) =>
    leer(`/api/busqueda/exportar?consulta=simple&${query}`, headers);

  it("tiene las 13 columnas de la consulta simple, en su orden, y la cabecera «Estado»", async () => {
    const { hoja, cabeceras } = await simple("ids=9803");
    expect(cabeceras).toEqual(CABECERAS_SIMPLE);
    expect(hoja.name).toBe("Expedientes");
    expect(hoja.views[0]).toMatchObject({ state: "frozen", ySplit: 1 });
    expect(hoja.autoFilter).toBe("A1:M1");
  });

  it("escribe los valores del expediente: fechas reales, jefes de proyecto con rol y E2E", async () => {
    const { hoja, filas } = await simple("ids=9803");
    expect(filas).toHaveLength(1);
    const f = filas[0] as Record<string, Celda>;
    expect(f).toMatchObject({
      Contratistas: "ZZINFEMP",
      Tipo: "Basado",
      Título: "Zzinf basado completo",
      "Nº Exp. Corto": "ZI/03",
      Ejército: "ZZEJERCITO",
      Estado: "En ejecución",
      "Jefe Proyecto":
        "Persona 01 JP (JP)|Persona 02 Preventa (Preventa)|Persona 03 Tecnica (Técnico)|Persona 04 Doble (JP) (Preventa)",
      Calidad: "Persona 05 Calidad",
      Seguridad: "Persona 06 Seguridad",
      EnlazadoE2E: "Sí",
      OrdinalE2E: 77,
    });
    expect(f["Fecha Inicio"]).toEqual(new Date("2026-01-31T00:00:00Z"));
    expect(f["Fecha Fin"]).toEqual(new Date("2027-03-05T00:00:00Z"));
    expect(hoja.getRow(2).getCell(7).numFmt).toBe("dd/mm/yyyy");
  });

  it("sin responsable de seguridad, «N/A»; con el enlace dado de baja, «No» y sin ordinal", async () => {
    const { filas } = await simple("ids=9804");
    expect(filas[0]).toMatchObject({ Seguridad: "N/A", EnlazadoE2E: "No", OrdinalE2E: null });
    expect(filas[0]?.["Jefe Proyecto"] ?? null).toBeNull();
    expect(filas[0]?.Ejército ?? null).toBeNull();
  });

  it("con seguridad vacía (sin id) también «N/A»", async () => {
    const { filas } = await simple("ids=9801");
    expect(filas[0]?.Seguridad).toBe("N/A");
  });

  it("las filas son las de la lista y en el orden de la lista, sin repetirse", async () => {
    const { filas } = await simple("ids=9810,9803,9801,9803");
    expect(titulos(filas)).toEqual(enOrden(9810, 9803, 9801));
  });

  it("sigue exigiendo sesión y deja la misma auditoría para quien ve como otra persona", async () => {
    const sinSesion = await app.inject({
      method: "GET",
      url: "/api/busqueda/exportar?consulta=simple&ids=9803",
    });
    expect(sinSesion.statusCode).toBe(401);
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
      payload: { sujetoId: sujeto, motivo: "Incidencia: revisar su exportación", minutos: 30 },
    });
    expect(inicio.statusCode).toBe(201);
    const propio = (await simple("ids=9803,9801")).filas;
    const visto = (await simple("ids=9803,9801", admin1)).filas;
    expect(visto).toEqual(propio);
    const tecnico = await sesionDe(app, CONSULTA);
    expect((await simple("ids=9803", tecnico)).filas).toHaveLength(1);
  });

  it("una consulta que no es completa ni simple responde 400 y no exporta", async () => {
    const res = await app.inject({
      method: "GET",
      url: "/api/busqueda/exportar?consulta=otra&ids=9803",
      headers: cookie,
    });
    expect(res.statusCode).toBe(400);
    expect(res.json()).toEqual({ error: "Parámetros no válidos: consulta." });
  });
});

describe("GET /api/busqueda/exportar: la completa alineada con el Access (S7)", () => {
  it("sin indicar consulta es la completa, con EnlazadoE2E y OrdinalE2E al final", async () => {
    const { cabeceras, hoja } = await leer("/api/busqueda/exportar?ids=9803");
    expect(cabeceras).toHaveLength(54);
    expect(cabeceras.slice(-6)).toEqual([
      "Jefe Proyecto",
      "Comerciales",
      "Racs",
      "Hitos",
      "EnlazadoE2E",
      "OrdinalE2E",
    ]);
    expect(hoja.autoFilter).toBe("A1:BB1");
  });

  it("consulta=completa es lo mismo que no indicarla", async () => {
    const a = await leer("/api/busqueda/exportar?ids=9803,9801");
    const b = await leer("/api/busqueda/exportar?consulta=completa&ids=9803,9801");
    expect(b.cabeceras).toEqual(a.cabeceras);
    expect(b.filas).toEqual(a.filas);
  });

  it("«Jefe Proyecto»: todos los responsables con usuario, unidos con «|» y con su rol", async () => {
    const { filas } = await leer("/api/busqueda/exportar?ids=9803,9801");
    expect(filas[0]?.["Jefe Proyecto"]).toBe(
      "Persona 01 JP (JP)|Persona 02 Preventa (Preventa)|Persona 03 Tecnica (Técnico)|Persona 04 Doble (JP) (Preventa)",
    );
    expect(filas[1]?.["Jefe Proyecto"] ?? null).toBeNull();
  });

  it("«Jefe Proyecto» no excluye al AGEDYS genérico ni a quien no es jefe de proyecto", async () => {
    const { filas } = await leer("/api/busqueda/exportar?ids=9805");
    expect(filas[0]?.["AGEDYS Genérico"]).toBe("Sí");
    expect(filas[0]?.["Jefe Proyecto"]).toBe("Persona 07 Generico (Técnico)");
  });

  it("EnlazadoE2E por enlace vivo y OrdinalE2E solo con enlace vivo", async () => {
    const { filas } = await leer("/api/busqueda/exportar?ids=9803,9804,9801");
    expect(filas.map((f) => [f.EnlazadoE2E, f.OrdinalE2E ?? null])).toEqual([
      ["Sí", 77],
      ["No", null],
      ["No", null],
    ]);
  });

  it("el resto de las columnas no cambia", async () => {
    const { filas } = await leer("/api/busqueda/exportar?ids=9803");
    expect(filas[0]).toEqual({
      ID: 9803,
      IDExpedientePadre: 9802,
      Contratistas: "ZZINFEMP",
      Nemotécnico: "ZZINF3",
      Título: "Zzinf basado completo",
      ObjetoContrato: null,
      "Importe Licitación": null,
      "Importe Contratación": null,
      "Cod Proyecto": null,
      "Nº Exp. Corto": "ZI/03",
      "Nº Exp. Largo": "ZZI-0003",
      CodS4H: null,
      "Cod. Actividad": null,
      "Fecha Inicio": new Date("2026-01-31T00:00:00Z"),
      "Fecha Fin": new Date("2027-03-05T00:00:00Z"),
      "Garantía (meses)": null,
      "Fecha Fin Garantía": null,
      AM: "No",
      Lote: "No",
      Basado: "Sí",
      Expediente: "No",
      Número: null,
      Clasificación: null,
      OrganoContratación: null,
      "Oficina de Programa": null,
      Ejército: "ZZEJERCITO",
      AccesoSharepoint: null,
      Observaciones: null,
      "Se Ejecuta en Defensa": "DEFENSA",
      NPedido: null,
      Calidad: "Persona 05 Calidad",
      Seguridad: "Persona 06 Seguridad",
      "Para AGEDYS": null,
      "AGEDYS Genérico": "No",
      "Para HPS": null,
      Tipo: "Basado",
      CadenaPecal: null,
      Pecal: null,
      POSTAGEDO: null,
      "Aplica Estado": null,
      "F.PreOferta": null,
      "F.Oferta": null,
      "F.Adjudicación": null,
      "F.Firma": null,
      "F.Certificación": null,
      "F.Perdida": null,
      "F.Desestimada": null,
      Estado: "En ejecución",
      "Jefe Proyecto":
        "Persona 01 JP (JP)|Persona 02 Preventa (Preventa)|Persona 03 Tecnica (Técnico)|Persona 04 Doble (JP) (Preventa)",
      Comerciales: null,
      Racs: null,
      Hitos: null,
      EnlazadoE2E: "Sí",
      OrdinalE2E: 77,
    });
  });

  it("las filas siguen el orden de ids de la lista", async () => {
    const { filas } = await leer("/api/busqueda/exportar?ids=9810,9803,9801");
    expect(titulos(filas)).toEqual(enOrden(9810, 9803, 9801));
  });

  it("la bandeja exporta la misma completa alineada", async () => {
    const { cabeceras, filas } = await leer("/api/expedientes/exportar.xlsx?q=ZZI-0003");
    expect(cabeceras.slice(-6)).toEqual([
      "Jefe Proyecto",
      "Comerciales",
      "Racs",
      "Hitos",
      "EnlazadoE2E",
      "OrdinalE2E",
    ]);
    expect(filas).toHaveLength(1);
    expect(filas[0]).toMatchObject({ EnlazadoE2E: "Sí", OrdinalE2E: 77 });
    expect(filas[0]?.["Jefe Proyecto"]).toContain("Persona 01 JP (JP)");
  });
});

describe("GET /api/expedientes/tecnica/exportar.xlsx?consulta=simple", () => {
  it("tiene las 13 columnas de la simple, por id, con el estado calculado de la lista", async () => {
    const { cabeceras, filas } = await leer(
      "/api/expedientes/tecnica/exportar.xlsx?consulta=simple&q=zzinf",
    );
    expect(cabeceras).toEqual(CABECERAS_SIMPLE);
    expect(titulos(filas)).toEqual(
      enOrden(9801, 9802, 9803, 9804, 9805, 9806, 9807, 9808, 9809, 9810),
    );
    const lista = (
      await app.inject({ method: "GET", url: "/api/expedientes/tecnica?q=zzinf", headers: cookie })
    ).json().filas as { id: number; estado: string | null }[];
    expect(filas.map((f) => f.Estado ?? null)).toEqual(lista.map((l) => l.estado));
    expect(filas[2]).toMatchObject({
      EnlazadoE2E: "Sí",
      OrdinalE2E: 77,
      Seguridad: "Persona 06 Seguridad",
    });
  });

  it("sin consulta sigue siendo la completa y una consulta no válida responde 400", async () => {
    const { cabeceras } = await leer("/api/expedientes/tecnica/exportar.xlsx?q=zzinf");
    expect(cabeceras).toHaveLength(54);
    const res = await app.inject({
      method: "GET",
      url: "/api/expedientes/tecnica/exportar.xlsx?consulta=otra",
      headers: cookie,
    });
    expect(res.statusCode).toBe(400);
  });

  it("la lista de la técnica no acepta el parámetro consulta", async () => {
    const res = await app.inject({
      method: "GET",
      url: "/api/expedientes/tecnica?consulta=simple",
      headers: cookie,
    });
    expect(res.statusCode).toBe(400);
  });
});

describe("GET /api/busqueda/informe-unificado (EXP-052)", () => {
  const unificado = (query: string, headers = cookie) =>
    leer(`/api/busqueda/informe-unificado?consulta=simple&${query}`, headers);

  it("AM, luego Lotes, luego Basados; cada fila va seguida de sus derivados, sin repetir ninguno", async () => {
    const { cabeceras, filas, res } = await unificado("am=9806,9801&lo=9807&ba=9803");
    expect(res.headers["content-disposition"]).toBe(
      'attachment; filename="informe-unificado-20261214.xlsx"',
    );
    expect(cabeceras).toEqual(CABECERAS_SIMPLE);
    expect(titulos(filas)).toEqual(enOrden(9806, 9807, 9808, 9809, 9801, 9802, 9803, 9804, 9810));
  });

  it("los derivados de una fila se ordenan por id y los de un derivado van antes del siguiente", async () => {
    const { filas } = await unificado("am=9801");
    expect(titulos(filas)).toEqual(enOrden(9801, 9802, 9803, 9804, 9810));
  });

  it("una fila de Lotes o Basados que ya salió como derivado de un AM no se repite", async () => {
    const { filas } = await unificado("lo=9802&am=9801&ba=9810");
    expect(titulos(filas)).toEqual(enOrden(9801, 9802, 9803, 9804, 9810));
  });

  it("sin criterios entran todos los derivados; con criterios, solo los que los cumplen", async () => {
    const todos = await unificado("am=9801,9806");
    expect(titulos(todos.filas)).toEqual(
      enOrden(9801, 9802, 9803, 9804, 9810, 9806, 9807, 9808, 9809),
    );
    // La calidad es de las que filtran: el lote 9802 no la cumple y su basado 9803 queda fuera con él.
    const filtrados = await unificado("am=9801,9806&calidad=Persona%2005%20Calidad");
    expect(titulos(filtrados.filas)).toEqual(enOrden(9801, 9810, 9806, 9809));
  });

  it("las filas de las listas entran siempre; los criterios solo acotan los derivados", async () => {
    const { filas } = await unificado("am=9801&lo=9802&ba=9803&calidad=Persona%2005%20Calidad");
    expect(titulos(filas)).toEqual(enOrden(9801, 9810, 9802, 9803));
  });

  it("los criterios que el legacy no usa para los derivados (estado, ámbito, palabra clave) no los filtran", async () => {
    const { filas } = await unificado("am=9801&estado=Cerrado&ambito=ZZAMB&q=nada");
    expect(titulos(filas)).toEqual(enOrden(9801, 9802, 9803, 9804, 9810));
  });

  it("con la consulta completa lleva las 54 columnas", async () => {
    const { cabeceras, filas } = await leer(
      "/api/busqueda/informe-unificado?consulta=completa&am=9801",
    );
    expect(cabeceras).toHaveLength(54);
    expect(filas).toHaveLength(5);
    expect(filas[2]).toMatchObject({ ID: 9803, EnlazadoE2E: "Sí", OrdinalE2E: 77 });
  });

  it("listas vacías dan solo la cabecera", async () => {
    const { filas } = await unificado("");
    expect(filas).toEqual([]);
  });

  it("exige sesión; ve como otra persona exporta lo mismo; la técnica también", async () => {
    expect(
      (await app.inject({ method: "GET", url: "/api/busqueda/informe-unificado?am=9801" }))
        .statusCode,
    ).toBe(401);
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
      payload: { sujetoId: sujeto, motivo: "Incidencia: revisar su informe", minutos: 30 },
    });
    expect(inicio.statusCode).toBe(201);
    const propio = (await unificado("am=9801")).filas;
    expect((await unificado("am=9801", admin1)).filas).toEqual(propio);
    const tecnico = await sesionDe(app, CONSULTA);
    expect((await unificado("am=9801", tecnico)).filas).toHaveLength(5);
    const auditoria = await bd.db
      .selectFrom("expedientes.auditoria")
      .select(["metodo", "ruta", "resultado", "sujeto_id"])
      .where("ruta", "=", "/api/busqueda/informe-unificado")
      .where("sujeto_id", "=", sujeto)
      .execute();
    expect(auditoria).toEqual([
      { metodo: "GET", ruta: "/api/busqueda/informe-unificado", resultado: 200, sujeto_id: sujeto },
    ]);
  });

  it.each([
    ["una lista con un id no válido", "am=9801,abc"],
    ["una lista vacía", "am="],
    ["un parámetro desconocido", "foo=1"],
    ["una consulta no válida", "consulta=otra&am=9801"],
    [
      "más de 2.000 ids entre las tres listas",
      `am=${Array.from({ length: 1000 }, (_, i) => i + 1).join(",")}&lo=${Array.from({ length: 1001 }, (_, i) => i + 1).join(",")}`,
    ],
  ])("%s responde 400 y no exporta", async (_nombre, query) => {
    const res = await app.inject({
      method: "GET",
      url: `/api/busqueda/informe-unificado?${query}`,
      headers: cookie,
    });
    expect(res.statusCode).toBe(400);
    expect(res.headers["content-type"]).toContain("application/json");
  });
});

describe("GET /api/busqueda/exportar: el tope de ids por HTTP real", () => {
  it("2.000 ids de nueve cifras (una URL de unos 20 KB) llegan a la ruta y no los corta el límite de cabeceras", async () => {
    // `inject` no pasa por el analizador HTTP de Node, que rechaza con 431 las cabeceras de más de 16 KB:
    // hace falta un servidor de verdad. Los ids son los más largos que admite la validación.
    await app.listen({ port: 0, host: "127.0.0.1" });
    const { port } = app.server.address() as AddressInfo;
    const ids = Array.from({ length: 2000 }, (_, i) => 999_998_000 + i).join(",");
    const url = `http://127.0.0.1:${port}/api/busqueda/exportar?consulta=simple&ids=${ids}`;
    expect(url.length).toBeGreaterThan(20_000);
    const res = await fetch(url, { headers: cookie });
    expect(res.status).toBe(200);
    expect(res.headers.get("content-disposition")).toMatch(
      /^attachment; filename="busqueda-expedientes-\d{8}\.xlsx"$/,
    );
    const libro = new ExcelJS.Workbook();
    await libro.xlsx.load((await res.arrayBuffer()) as ExcelJS.Buffer);
    // Ningún id existe: solo la fila de cabeceras.
    expect(libro.worksheets[0]?.rowCount).toBe(1);
  });
});
