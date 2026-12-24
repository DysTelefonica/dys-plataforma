import ExcelJS from "exceljs";
import type { FastifyInstance } from "fastify";
import { sql } from "kysely";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { sembrar } from "../src/server/seed-datos.js";
import { ADMIN1, crearApp, limpiarEstado, sesionDe, TRAMITADORA } from "./helpers.js";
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

const XLSX = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
/** Las columnas del informe completo del legacy (Entorno.ColCamposInformeCompleto), en su orden. */
const CABECERAS = [
  "ID",
  "IDExpedientePadre",
  "Contratistas",
  "Nemotécnico",
  "Título",
  "ObjetoContrato",
  "Importe Licitación",
  "Importe Contratación",
  "Cod Proyecto",
  "Nº Exp. Corto",
  "Nº Exp. Largo",
  "CodS4H",
  "Cod. Actividad",
  "Fecha Inicio",
  "Fecha Fin",
  "Garantía (meses)",
  "Fecha Fin Garantía",
  "AM",
  "Lote",
  "Basado",
  "Expediente",
  "Número",
  "Clasificación",
  "OrganoContratación",
  "Oficina de Programa",
  "Ejército",
  "AccesoSharepoint",
  "Observaciones",
  "Se Ejecuta en Defensa",
  "NPedido",
  "Calidad",
  "Seguridad",
  "Para AGEDYS",
  "AGEDYS Genérico",
  "Para HPS",
  "Tipo",
  "CadenaPecal",
  "Pecal",
  "POSTAGEDO",
  "Aplica Estado",
  "F.PreOferta",
  "F.Oferta",
  "F.Adjudicación",
  "F.Firma",
  "F.Certificación",
  "F.Perdida",
  "F.Desestimada",
  "Estado",
  "Jefe Proyecto",
  "Comerciales",
  "Racs",
  "Hitos",
  "EnlazadoE2E",
  "OrdinalE2E",
];

const get = (query = "", headers: { cookie: string } = cookie) =>
  app.inject({ method: "GET", url: `/api/expedientes/exportar.xlsx${query}`, headers });

async function libro(query = "", headers = cookie) {
  const res = await get(query, headers);
  expect(res.statusCode, res.body.slice(0, 300)).toBe(200);
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(res.rawPayload as unknown as ExcelJS.Buffer);
  return wb;
}
/** Las filas de datos de la hoja como objetos por cabecera. */
function filas(wb: ExcelJS.Workbook): Record<string, ExcelJS.CellValue>[] {
  const hoja = wb.getWorksheet("Expedientes");
  if (!hoja) throw new Error("falta la hoja Expedientes");
  const nombres = (hoja.getRow(1).values as ExcelJS.CellValue[]).slice(1) as string[];
  const out: Record<string, ExcelJS.CellValue>[] = [];
  hoja.eachRow((fila, n) => {
    if (n === 1) return;
    out.push(Object.fromEntries(nombres.map((nombre, i) => [nombre, fila.getCell(i + 1).value])));
  });
  return out;
}
const totalBandeja = async (query: string) =>
  (
    await app.inject({ method: "GET", url: `/api/expedientes?size=1${query}`, headers: cookie })
  ).json().total as number;

describe("GET /api/expedientes/exportar.xlsx: respuesta", () => {
  it("sin sesión responde 401", async () => {
    const res = await app.inject({ method: "GET", url: "/api/expedientes/exportar.xlsx" });
    expect(res.statusCode).toBe(401);
  });

  it("es un .xlsx con el nombre expedientes-AAAAMMDD.xlsx", async () => {
    const res = await get();
    expect(res.statusCode).toBe(200);
    expect(res.headers["content-type"]).toBe(XLSX);
    expect(res.headers["content-disposition"]).toBe(
      'attachment; filename="expedientes-20261214.xlsx"',
    );
  });

  it("no tiene escrituras: POST responde 404", async () => {
    const res = await app.inject({
      method: "POST",
      url: "/api/expedientes/exportar.xlsx",
      headers: cookie,
    });
    expect(res.statusCode).toBe(404);
  });
});

describe("GET /api/expedientes/exportar.xlsx: hoja", () => {
  it("la hoja se llama Expedientes, con la cabecera del legacy, fija y con autofiltro", async () => {
    const wb = await libro();
    expect(wb.worksheets.map((h) => h.name)).toEqual(["Expedientes"]);
    const hoja = wb.getWorksheet("Expedientes") as ExcelJS.Worksheet;
    expect((hoja.getRow(1).values as ExcelJS.CellValue[]).slice(1)).toEqual(CABECERAS);
    expect(hoja.views[0]).toMatchObject({ state: "frozen", ySplit: 1 });
    expect(hoja.autoFilter).toBe("A1:BB1");
  });

  it("sin filtros trae tantas filas como el total de la bandeja", async () => {
    const wb = await libro();
    expect(filas(wb)).toHaveLength(await totalBandeja(""));
    expect(filas(wb)).toHaveLength(150);
  });

  it("las celdas están tipadas: números, fechas y euros", async () => {
    const wb = await libro("?sort=codigo");
    const hoja = wb.getWorksheet("Expedientes") as ExcelJS.Worksheet;
    const columna = (nombre: string) => CABECERAS.indexOf(nombre) + 1;
    const conContrato = filas(wb).findIndex((f) => f["Fecha Fin"] instanceof Date);
    expect(conContrato).toBeGreaterThanOrEqual(0);
    const fila = hoja.getRow(conContrato + 2);

    const fin = fila.getCell(columna("Fecha Fin"));
    expect(fin.value).toBeInstanceOf(Date);
    expect(fin.numFmt).toBe("dd/mm/yyyy");
    const importe = fila.getCell(columna("Importe Contratación"));
    expect(typeof importe.value).toBe("number");
    expect(importe.numFmt).toContain("€");
    expect(typeof fila.getCell(columna("ID")).value).toBe("number");
    expect(typeof fila.getCell(columna("Título")).value).toBe("string");
  });

  it("los valores coinciden con la bandeja y con expedientes_legacy", async () => {
    const wb = await libro();
    const lista = (
      await app.inject({ method: "GET", url: "/api/expedientes?size=200", headers: cookie })
    ).json().items as {
      id: number;
      codigo: string;
      titulo: string;
      importe: number | null;
      fin: string | null;
    }[];
    const exportadas = filas(wb);
    expect(exportadas.map((f) => f.ID)).toEqual(lista.map((l) => l.id));
    const primera = lista[0];
    const fila = exportadas[0];
    expect(fila?.Título).toBe(primera?.titulo);
    expect(fila?.["Importe Contratación"] ?? null).not.toBeUndefined();
    const { rows } = await sql<{ imp: number | null; fin: string | null; codexp: string }>`
      SELECT importecontratacion AS imp, to_char(fechafincontrato, 'YYYY-MM-DD') AS fin, codexp
      FROM expedientes_legacy.tbexpedientes WHERE idexpediente = ${primera?.id}`.execute(bd.db);
    expect(fila?.["Importe Contratación"] ?? null).toBe(rows[0]?.imp ?? null);
    expect(fila?.["Nº Exp. Corto"] ?? null).toBe(rows[0]?.codexp ?? null);
    const fin = fila?.["Fecha Fin"];
    expect(fin instanceof Date ? fin.toISOString().slice(0, 10) : null).toBe(rows[0]?.fin ?? null);
  });

  it("el estado sale con su texto, no con su identificador", async () => {
    const wb = await libro();
    const estados = new Set(filas(wb).map((f) => f.Estado));
    expect(estados.has("En ejecución")).toBe(true);
    expect([...estados].some((e) => e === "EnEjecucion" || e === "Ejecución")).toBe(false);
    expect(estados.has("No aplica")).toBe(true);
    expect(estados.has("NoAPlica")).toBe(false);
  });
});

describe("GET /api/expedientes/exportar.xlsx: mismos filtros, búsqueda y orden que la bandeja", () => {
  it.each([
    ["estado", "?estado=Ejecuci%C3%B3n"],
    ["tipo", "?tipo=basado"],
    ["adjudicado", "?adjudicado=S%C3%AD"],
    ["texto", "?q=radar"],
    ["lista de tarea", "?tarea=2"],
    ["rango de fechas", "?finDesde=2026-12-01&finHasta=2027-06-30"],
    ["combinados", "?estado=Ejecuci%C3%B3n&tipo=expediente&adjudicado=S%C3%AD"],
  ])("filtro %s: %s", async (_nombre, query) => {
    const total = await totalBandeja(query.replace("?", "&"));
    const exportadas = filas(await libro(query));
    expect(total).toBeGreaterThan(0);
    expect(exportadas).toHaveLength(total);
    const lista = (
      await app.inject({
        method: "GET",
        url: `/api/expedientes?size=200${query.replace("?", "&")}`,
        headers: cookie,
      })
    ).json().items as { id: number }[];
    expect(exportadas.map((f) => f.ID)).toEqual(lista.map((l) => l.id));
  });

  it.each([
    "?sort=importe&dir=desc",
    "?sort=titulo",
    "?sort=fin&dir=desc&estado=Ejecuci%C3%B3n",
    "?sort=organo",
  ])("el orden %s es el de la bandeja", async (query) => {
    const exportadas = filas(await libro(query));
    const lista = (
      await app.inject({
        method: "GET",
        url: `/api/expedientes?size=200&${query.slice(1)}`,
        headers: cookie,
      })
    ).json().items as { id: number }[];
    expect(exportadas.map((f) => f.ID)).toEqual(lista.map((l) => l.id));
  });

  it("un filtro sin resultados da solo la cabecera", async () => {
    const wb = await libro("?q=zzzz-no-existe");
    expect(filas(wb)).toEqual([]);
    expect(wb.getWorksheet("Expedientes")?.getRow(1).getCell(1).value).toBe("ID");
  });

  it.each([
    ["una ordenación fuera de la lista blanca", "?sort=idexpediente"],
    ["un tipo desconocido", "?tipo=otro"],
    ["un rango invertido", "?finDesde=2027-01-01&finHasta=2026-01-01"],
    ["una fecha inválida", "?finDesde=ayer"],
    ["un parámetro desconocido", "?foo=1"],
    ["la paginación, que no existe", "?page=2"],
    ["el tamaño de página, que no existe", "?size=10"],
  ])("rechaza %s con 400", async (_nombre, query) => {
    const res = await get(query);
    expect(res.statusCode).toBe(400);
    expect(res.json().error).toMatch(/^Parámetros no válidos: /);
  });
});

describe("GET /api/expedientes/exportar.xlsx: tope de filas", () => {
  beforeAll(async () => {
    await sql`
      INSERT INTO expedientes_legacy.tbexpedientes (titulo, codexp, estado)
      SELECT 'Relleno ' || n, 'REL/' || n, 'Cerrado' FROM generate_series(1, 9900) n`.execute(
      bd.db,
    );
  });
  afterAll(async () => {
    await sql`DELETE FROM expedientes_legacy.tbexpedientes WHERE codexp LIKE 'REL/%'`.execute(
      bd.db,
    );
  });

  it("por encima de 10.000 filas responde 400 y no genera el libro", async () => {
    expect(await totalBandeja("")).toBe(10_050);
    const res = await get();
    expect(res.statusCode).toBe(400);
    expect(res.headers["content-type"]).toMatch(/json/);
    expect(res.json()).toEqual({
      error:
        "La exportación admite como máximo 10.000 expedientes y hay 10.050 con estos filtros. Acota la búsqueda.",
    });
  });

  it("acotando el filtro vuelve a funcionar", async () => {
    const res = await get("?estado=Ejecuci%C3%B3n");
    expect(res.statusCode).toBe(200);
  });

  it("exactamente 10.000 filas se exporta", async () => {
    await sql`
      DELETE FROM expedientes_legacy.tbexpedientes
      WHERE codexp LIKE 'REL/%' AND substring(codexp from 5)::int > 9850`.execute(bd.db);
    expect(await totalBandeja("")).toBe(10_000);
    const res = await get();
    expect(res.statusCode).toBe(200);
  });
});

describe("GET /api/expedientes/exportar.xlsx: suplantación", () => {
  it("quien ve como otra persona exporta lo mismo y queda auditado como GET", async () => {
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
    const propio = filas(await libro("?estado=Ejecuci%C3%B3n"));
    const visto = filas(await libro("?estado=Ejecuci%C3%B3n", admin1));
    expect(visto).toEqual(propio);
    const auditoria = await bd.db
      .selectFrom("expedientes.auditoria")
      .selectAll()
      .where("metodo", "=", "GET")
      .execute();
    expect(auditoria).toHaveLength(1);
    expect(auditoria[0]).toMatchObject({
      ruta: "/api/expedientes/exportar.xlsx",
      resultado: 200,
      sujeto_id: sujeto,
    });
  });
});
