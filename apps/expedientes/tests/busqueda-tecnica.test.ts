import ExcelJS from "exceljs";
import type { FastifyInstance } from "fastify";
import { sql } from "kysely";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { sembrar } from "../src/server/seed-datos.js";
import {
  type OpcionesTecnicas,
  opcionesTecnicasSchema,
  type ResultadoTecnico,
  resultadoTecnicoSchema,
} from "../src/shared/busqueda-tecnica.js";
import { ESTADOS_TITULO } from "../src/shared/estados.js";
import { ADMIN1, CONSULTA, crearApp, limpiarEstado, sesionDe, TRAMITADORA } from "./helpers.js";
import { type BdTemporal, crearBd } from "./pg.js";

let bd: BdTemporal;
let app: FastifyInstance;
let cookie: { cookie: string };

const XLSX = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

/**
 * Nueve expedientes propios (ids 9101..9109, «Zzt» en el título) sobre la semilla, con «hoy» =
 * 2026-12-14. El estado guardado no coincide con el calculado en el lote 9102 (guarda «PreOferta» y
 * calcula «Ejecución»): la lista debe usar el calculado, como `GetESTADOCalculado`.
 *   9101 AM sin estado (APLICAESTADO = No → NoAPlica)      9106 individual con PreOferta
 *   9102 lote en ejecución                                   9107 individual adjudicado sin fin
 *   9103 basado cerrado (genérico de AGEDYS)                 9108 individual cuyo cálculo falla
 *   9104 basado en garantía                                  9109 individual desestimado
 *   9105 individual en oferta
 */
beforeAll(async () => {
  bd = await crearBd();
  await sembrar(bd.db);
  await sql`INSERT INTO expedientes.usuarios (id, email, nombre, cargo, perfil, password_hash, id_lanzadera)
    OVERRIDING SYSTEM VALUE
    VALUES (9101, 'personaz1@ejemplo.invalid', 'Persona Z1', 'Cargo', 'Consulta', 'x', 9201),
           (9102, 'personaz2@ejemplo.invalid', 'Persona Z2', 'Cargo', 'Consulta', 'x', 9202),
           (9103, 'personaz3@ejemplo.invalid', 'Persona Z3', 'Cargo', 'Consulta', 'x', 9203)`.execute(
    bd.db,
  );
  await sql`
    INSERT INTO expedientes_legacy.tbexpedientes
      (idexpediente, idexpedientepadre, titulo, nemotecnico, codexp, codexplargo, esam, eslote,
       esbasado, esexpediente, estado, aplicaestado, agedysgenerico, fechapreoferta, fechaoferta,
       fechaadjudicacion, fechadesestimada, fechainiciocontrato, fechafincontrato, garantiameses,
       fechafingarantia)
    VALUES
      (9101, NULL, 'Zzt marco Ávila', 'ZZTN1', 'ZT/01', 'ZZT-0001', 'Sí', 'No', 'No', 'No', 'NoAPlica', 'No', 'No', NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL),
      (9102, 9101, 'Zzt lote', 'ZZTN2', 'ZT/02', 'ZZT-0002', 'No', 'sí', 'No', 'No', 'PreOferta', 'Sí', 'No', NULL, NULL, '2026-01-10', NULL, '2026-01-01', '2027-01-01', 12, '2028-01-01'),
      (9103, 9102, 'Zzt basado cerrado', 'ZZTN3', 'ZT/03', 'ZZT-0003', 'No', 'No', 'Sí', 'No', 'Cerrado', 'Sí', 'Sí', NULL, NULL, '2024-01-10', NULL, '2024-01-01', '2025-01-01', 12, '2026-01-01'),
      (9104, 9101, 'Zzt basado garantía', 'ZZTN4', 'ZT/04', 'ZZT-0004', 'No', 'No', 'Sí', 'No', 'Garantía', 'Sí', 'No', NULL, NULL, '2025-01-10', NULL, '2025-01-01', '2026-06-01', 12, '2027-06-01'),
      (9105, NULL, 'Zzt oferta', 'ZZTN5', 'ZT/05', 'ZZT-0005', 'No', 'No', 'No', 'Sí', 'Oferta', 'Sí', 'No', NULL, '2026-05-01', NULL, NULL, NULL, NULL, NULL, NULL),
      (9106, NULL, 'Zzt preoferta', 'ZZTN6', 'ZT/06', 'ZZT-0006', 'No', 'No', 'No', 'Sí', 'PreOferta', 'Sí', 'No', '2026-05-01', NULL, NULL, NULL, NULL, NULL, NULL, NULL),
      (9107, NULL, 'Zzt adjudicada', 'ZZTN7', 'ZT/07', 'ZZT-0007', 'No', 'No', 'No', 'Sí', 'Adjudicada', 'Sí', 'No', NULL, NULL, '2026-05-01', NULL, NULL, NULL, NULL, NULL),
      (9108, NULL, 'Zzt falla', 'ZZTN8', 'ZT/08', 'ZZT-0008', 'No', 'No', 'No', 'Sí', 'Cerrado', 'Sí', 'No', NULL, NULL, '2024-01-10', NULL, '2024-01-01', '2025-01-01', 12, NULL),
      (9109, NULL, 'Zzt desestimado', 'ZZTN9', 'ZT/09', 'ZZT-0009', 'No', 'No', 'No', 'Sí', 'Desestimado', 'Sí', 'No', NULL, NULL, NULL, '2026-03-01', NULL, NULL, NULL, NULL)`.execute(
    bd.db,
  );
  await sql`INSERT INTO expedientes_legacy.tbsuministradores
      (idsuministrador, nombre, cif, nemotecnico, consorciopropio)
    VALUES (9101, 'Zzemp Sociedad', 'B9101', 'ZZEMP', 'No'),
           (9102, 'Zzotra Nombre', 'B9102', NULL, 'No'),
           (9103, 'Zzsub Sociedad', 'B9103', 'ZZSUB', 'No')`.execute(bd.db);
  // 9102: ZZEMP y Zzotra Nombre (sin nemotécnico: va primero); 9103: ZZEMP y un subcontratista;
  // 9104: ZZEMP que no es principal.
  await sql`INSERT INTO expedientes_legacy.tbexpedientessuministradores
      (idexpediente, idsuministrador, idpadre, contratistaprincipal, subcontratista)
    VALUES (9102, 9101, NULL, 'Sí', 'No'),
           (9102, 9102, NULL, 'Sí', 'No'),
           (9103, 9101, NULL, 'Sí', 'No'),
           (9104, 9101, NULL, 'No', 'No')`.execute(bd.db);
  await sql`INSERT INTO expedientes_legacy.tbexpedientessuministradores
      (idexpediente, idsuministrador, idpadre, contratistaprincipal, subcontratista)
    SELECT 9103, 9103, idexpedientesuministrador, 'No', 'Sí'
    FROM expedientes_legacy.tbexpedientessuministradores
    WHERE idexpediente = 9103 AND idsuministrador = 9101`.execute(bd.db);
  // 9102: Persona Z1 es JP y Persona Z3 no; 9103 (AGEDYS genérico): Persona Z2 es JP.
  await sql`INSERT INTO expedientes_legacy.tbexpedientesresponsables
      (idexpediente, idusuario, esjefeproyecto, correosiempre)
    VALUES (9102, 9201, 'Sí', 'No'), (9102, 9203, 'No', 'No'), (9103, 9202, 'sí', 'No')`.execute(
    bd.db,
  );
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

const pedir = (url: string, headers: { cookie: string } = cookie) =>
  app.inject({ method: "GET", url: `/api/expedientes/tecnica${url}`, headers });
const lista = async (query = "") => {
  const res = await pedir(query);
  expect(res.statusCode, res.body).toBe(200);
  return resultadoTecnicoSchema.parse(res.json()) satisfies ResultadoTecnico;
};
const ids = async (query: string) => (await lista(query)).filas.map((f) => f.id);
const opciones = async (headers: { cookie: string } = cookie): Promise<OpcionesTecnicas> => {
  const res = await pedir("/opciones", headers);
  expect(res.statusCode, res.body).toBe(200);
  return opcionesTecnicasSchema.parse(res.json());
};
const contar = async () =>
  Number(
    (
      await sql<{ n: string }>`SELECT count(*) AS n FROM expedientes_legacy.tbexpedientes`.execute(
        bd.db,
      )
    ).rows[0]?.n,
  );

describe("GET /api/expedientes/tecnica: universo, orden y columnas", () => {
  it("sin criterios devuelve todos los expedientes por id, con las ocho columnas", async () => {
    const { filas } = await lista();
    const esperado = (
      await sql<{ id: number }>`SELECT idexpediente AS id FROM expedientes_legacy.tbexpedientes
        ORDER BY idexpediente`.execute(bd.db)
    ).rows.map((r) => r.id);
    expect(filas.map((f) => f.id)).toEqual(esperado);
    expect(filas.length).toBe(await contar());
    expect(Object.keys(filas[0] ?? {}).sort()).toEqual(
      ["codExp", "estado", "fin", "finGarantia", "id", "inicio", "tipo", "titulo"].sort(),
    );
  });

  it("no tiene tope: devuelve más de 2.000 filas", async () => {
    const antes = await contar();
    await sql`INSERT INTO expedientes_legacy.tbexpedientes
        (idexpediente, titulo, esam, eslote, esbasado, esexpediente, aplicaestado)
      SELECT 100000 + g, 'Zzbulk ' || g, 'No', 'No', 'No', 'Sí', 'No'
      FROM generate_series(1, 2100) g`.execute(bd.db);
    try {
      const { filas } = await lista();
      expect(filas.length).toBe(antes + 2100);
      expect(filas.length).toBeGreaterThan(2000);
      expect((await lista("?q=zzbulk")).filas.length).toBe(2100);
      const orden = filas.map((f) => f.id);
      expect(orden).toEqual([...orden].sort((a, b) => a - b));
    } finally {
      await sql`DELETE FROM expedientes_legacy.tbexpedientes WHERE idexpediente > 100000`.execute(
        bd.db,
      );
    }
  });

  it("el tipo es AM, L, B o C en todas las filas (el legacy deja vacío el de lotes y basados)", async () => {
    const tipos = Object.fromEntries((await lista("?q=zzt")).filas.map((f) => [f.id, f.tipo]));
    expect(tipos).toEqual({
      9101: "AM",
      9102: "L",
      9103: "B",
      9104: "B",
      9105: "C",
      9106: "C",
      9107: "C",
      9108: "C",
      9109: "C",
    });
  });

  it("cada fila lleva Nº Exp (CodExp), título y las tres fechas", async () => {
    const fila = (await lista("?q=zt/02")).filas[0];
    expect(fila).toEqual({
      id: 9102,
      tipo: "L",
      codExp: "ZT/02",
      titulo: "Zzt lote",
      inicio: "2026-01-01",
      fin: "2027-01-01",
      finGarantia: "2028-01-01",
      estado: "Ejecución",
    });
    expect((await lista("?q=zt/05")).filas[0]).toMatchObject({
      inicio: null,
      fin: null,
      finGarantia: null,
    });
  });
});

describe("GET /api/expedientes/tecnica: criterios", () => {
  it.each([
    ["palabra clave: título", "?q=zzt%20lote", [9102]],
    ["palabra clave: sin mayúsculas ni tildes", "?q=AVILA", [9101]],
    [
      "palabra clave: cada palabra por separado, en cualquier orden",
      "?q=ávila%20zzt%20marco",
      [9101],
    ],
    ["palabra clave: palabras en campos distintos", "?q=zztn3%20zt/03", [9103]],
    ["palabra clave: nemotécnico", "?q=zztn4", [9104]],
    ["palabra clave: id", "?q=9105", [9105]],
    ["palabra clave: una palabra que falta lo excluye", "?q=zzt%20inexistente", []],
    ["Nº Exp: CodExp igual, sin mayúsculas", "?codexp=zt/02", [9102]],
    ["Nº Exp: no es «contiene»", "?codexp=zt/0", []],
    ["Nº Exp: no se busca por el código largo", "?codexp=ZZT-0002", []],
    [
      "estado calculado: Ejecución (el guardado del lote es PreOferta)",
      "?estado=Ejecuci%C3%B3n&q=zzt",
      [9102],
    ],
    ["estado calculado: sin mayúsculas", "?estado=EJECUCI%C3%93N&q=zzt", [9102]],
    [
      "estado calculado: PreOferta no devuelve el lote que lo guarda",
      "?estado=PreOferta&q=zzt",
      [9106],
    ],
    ["estado calculado: Oferta", "?estado=Oferta&q=zzt", [9105]],
    ["estado calculado: Adjudicada", "?estado=Adjudicada&q=zzt", [9107]],
    ["estado calculado: Garantía", "?estado=Garant%C3%ADa&q=zzt", [9104]],
    ["estado calculado: Cerrado (el cálculo fallido no cuenta)", "?estado=Cerrado&q=zzt", [9103]],
    ["estado calculado: Desestimado", "?estado=Desestimado&q=zzt", [9109]],
    ["estado calculado: NoAPlica", "?estado=NoAPlica&q=zzt", [9101]],
    ["estado calculado: un valor que no es estado", "?estado=EnEjecucion", []],
    ["miembro: jefe de proyecto, sin mayúsculas", "?miembro=persona%20z1", [9102]],
    ["miembro: lo es también en un expediente AGEDYS genérico", "?miembro=Persona%20Z2", [9103]],
    ["miembro: quien figura sin ser jefe de proyecto no cuenta", "?miembro=Persona%20Z3", []],
    ["miembro: igualdad, no «contiene»", "?miembro=Persona", []],
    ["empresa: contratista principal raíz por nemotécnico", "?empresa=zzemp", [9102, 9103]],
    ["empresa: sin nemotécnico, por nombre", "?empresa=Zzotra%20Nombre", [9102]],
    ["empresa: la cadena exige cada elemento", "?empresa=Zzotra%20Nombre%7CZZEMP", [9102]],
    ["empresa: un subcontratista no es una empresa", "?empresa=ZZSUB", []],
    [
      "empresa: un elemento que no es principal descarta el expediente",
      "?empresa=ZZEMP%7CZZSUB",
      [],
    ],
    ["empresa: igualdad, no «contiene»", "?empresa=ZZE", []],
    [
      "criterios combinados en AND",
      "?q=zzt&estado=Ejecuci%C3%B3n&codexp=ZT/02&miembro=Persona%20Z1&empresa=ZZEMP",
      [9102],
    ],
    ["criterios combinados sin resultado", "?q=zzt&estado=Cerrado&miembro=Persona%20Z1", []],
  ])("%s", async (_nombre, query, esperado) => {
    expect(await ids(query)).toEqual(esperado);
  });

  it("el estado de la lista es el calculado; el cálculo fallido sale vacío y no entra en un filtro de estado", async () => {
    const estados = Object.fromEntries((await lista("?q=zzt")).filas.map((f) => [f.id, f.estado]));
    expect(estados).toEqual({
      9101: "NoAPlica",
      9102: "Ejecución",
      9103: "Cerrado",
      9104: "Garantía",
      9105: "Oferta",
      9106: "PreOferta",
      9107: "Adjudicada",
      9108: null,
      9109: "Desestimado",
    });
    for (const estado of ESTADOS_TITULO) {
      for (const f of (await lista(`?q=zzt&estado=${encodeURIComponent(estado)}`)).filas) {
        expect(f.estado).toBe(estado);
      }
    }
  });

  it("rechaza parámetros desconocidos o vacíos con 400", async () => {
    for (const query of ["?pecal=con", "?codexp=", "?estado=", "?miembro=", "?empresa="]) {
      const res = await pedir(query);
      expect(res.statusCode, query).toBe(400);
      expect(res.json().error).toMatch(/^Parámetros no válidos: /);
    }
  });
});

describe("GET /api/expedientes/tecnica: Nº Exp e ID completos, sobre CodExp (docs#264)", () => {
  it.each([
    ["el código 12 no es el 412", "q", "12", [9121]],
    ["un trozo del código no basta", "q", "41", []],
    ["un código con espacios, escrito entero", "q", "ab 12 c", [9123]],
    ["las palabras, en cualquier orden", "q", "costa radar", [9121]],
    ["con tilde", "q", "instalación", [9122]],
    ["sin tilde y en mayúsculas", "q", "INSTALACION", [9122]],
    ["una palabra del título y el código exacto", "q", "412 zzcod", [9122]],
    ["el código largo no se mira", "q", "ZZLARGO-0021", []],
    ["un trozo del id no basta", "q", "912", []],
    ["criterio Nº Exp: con espacios", "codexp", "ab 12 c", [9123]],
  ])("%s, en la lista y en el Excel", async (_nombre, criterio, valor, esperado) => {
    try {
      await sql`INSERT INTO expedientes_legacy.tbexpedientes
          (idexpediente, titulo, codexp, codexplargo, esexpediente)
        VALUES (9121, 'Zzcod Radar de costa', '12', 'ZZLARGO-0021', 'Sí'),
               (9122, 'Zzcod Instalación', '412', '12', 'Sí'),
               (9123, 'Zzcod Mantenimiento', 'AB 12 C ', NULL, 'Sí')`.execute(bd.db);
      const propios = (xs: number[]) => xs.filter((id) => id >= 9121 && id <= 9123);
      const query = `?${criterio}=${encodeURIComponent(valor)}`;
      expect(propios(await ids(query))).toEqual(esperado);
      const res = await pedir(`/exportar.xlsx${query}`);
      expect(res.statusCode).toBe(200);
      const libro = new ExcelJS.Workbook();
      await libro.xlsx.load(res.rawPayload as unknown as ArrayBuffer);
      const columna = libro.worksheets[0]?.getColumn(1).values ?? [];
      expect(propios(columna.map(Number))).toEqual(esperado);
    } finally {
      await sql`DELETE FROM expedientes_legacy.tbexpedientes
        WHERE idexpediente BETWEEN 9121 AND 9123`.execute(bd.db);
    }
  });
});

describe("GET /api/expedientes/tecnica/opciones", () => {
  it("estados: los títulos del legacy", async () => {
    expect((await opciones()).estados).toEqual([...ESTADOS_TITULO]);
  });

  it("Nº Exp: CodExp por id, sin vacíos ni repetidos", async () => {
    const { codigos } = await opciones();
    const esperado: string[] = [];
    const vistos = new Set<string>();
    const filas = await sql<{ c: string | null }>`SELECT codexp AS c
      FROM expedientes_legacy.tbexpedientes ORDER BY idexpediente`.execute(bd.db);
    for (const { c } of filas.rows) {
      const v = c?.trim() ?? "";
      if (v && !vistos.has(v.toLowerCase())) {
        vistos.add(v.toLowerCase());
        esperado.push(v);
      }
    }
    expect(codigos).toEqual(esperado);
    expect(codigos).toEqual(expect.arrayContaining(["ZT/01", "ZT/09"]));
  });

  it("miembros: quien es jefe de proyecto fuera de los AGEDYS genéricos, ordenados y sin repetir", async () => {
    const { miembros } = await opciones();
    expect(miembros).toContain("Persona Z1");
    expect(miembros).not.toContain("Persona Z2");
    expect(miembros).not.toContain("Persona Z3");
    expect(miembros).toEqual([...miembros].sort(new Intl.Collator("es").compare));
    expect(new Set(miembros.map((m) => m.toLowerCase())).size).toBe(miembros.length);
    // Cada opción devuelve al menos un expediente.
    for (const m of miembros) {
      expect((await ids(`?miembro=${encodeURIComponent(m)}`)).length, m).toBeGreaterThan(0);
    }
  });

  it("empresas: la cadena de principales raíz de cada expediente, unida con «|»", async () => {
    const { empresas } = await opciones();
    expect(empresas).toEqual(expect.arrayContaining(["Zzotra Nombre|ZZEMP", "ZZEMP"]));
    expect(empresas).not.toContain("ZZSUB");
    expect(empresas.some((e) => e.includes("ZZSUB"))).toBe(false);
    expect(empresas).toEqual([...empresas].sort(new Intl.Collator("es").compare));
    for (const e of empresas) {
      expect((await ids(`?empresa=${encodeURIComponent(e)}`)).length, e).toBeGreaterThan(0);
    }
  });
});

describe("GET /api/expedientes/tecnica/exportar.xlsx", () => {
  const descargar = async (query: string, headers: { cookie: string } = cookie) => {
    const res = await pedir(`/exportar.xlsx${query}`, headers);
    expect(res.statusCode).toBe(200);
    const libro = new ExcelJS.Workbook();
    await libro.xlsx.load(res.rawPayload as unknown as ArrayBuffer);
    const hoja = libro.worksheets[0];
    if (!hoja) throw new Error("sin hoja");
    return { res, hoja };
  };
  const columna = (hoja: ExcelJS.Worksheet, cabecera: string) => {
    const fila = hoja.getRow(1);
    for (let c = 1; c <= hoja.columnCount; c++) if (fila.getCell(c).value === cabecera) return c;
    throw new Error(`falta la columna ${cabecera}`);
  };

  it("descarga el informe de los expedientes filtrados, por id, con el estado calculado", async () => {
    const { res, hoja } = await descargar("?q=zzt");
    expect(res.headers["content-type"]).toBe(XLSX);
    expect(res.headers["content-disposition"]).toBe(
      'attachment; filename="busqueda-simplificada-20261214.xlsx"',
    );
    const idCol = columna(hoja, "ID");
    const estadoCol = columna(hoja, "Estado");
    const filas: [number, string | null][] = [];
    hoja.eachRow((fila, n) => {
      if (n > 1) {
        const estado = fila.getCell(estadoCol).value;
        filas.push([Number(fila.getCell(idCol).value), estado === null ? null : String(estado)]);
      }
    });
    expect(filas).toEqual([
      [9101, "No aplica"],
      [9102, "En ejecución"],
      [9103, "Cerrado"],
      [9104, "En garantía"],
      [9105, "Oferta"],
      [9106, "Preoferta"],
      [9107, "Adjudicada"],
      [9108, null],
      [9109, "Desestimado"],
    ]);
  });

  it("aplica los mismos criterios que la lista y no tiene tope", async () => {
    const { hoja } = await descargar("?estado=Ejecuci%C3%B3n&miembro=Persona%20Z1");
    expect(hoja.rowCount).toBe(2);
    expect(hoja.getRow(2).getCell(columna(hoja, "ID")).value).toBe(9102);
    const todas = await descargar("");
    expect(todas.hoja.rowCount).toBe((await contar()) + 1);
  });

  it("una búsqueda sin resultados descarga solo la cabecera", async () => {
    const { hoja } = await descargar("?q=zzt%20inexistente");
    expect(hoja.rowCount).toBe(1);
  });

  it("rechaza parámetros no válidos con 400", async () => {
    const res = await pedir("/exportar.xlsx?pecal=con");
    expect(res.statusCode).toBe(400);
  });

  it("rechaza más de 20 empresas separadas por «|» con 400 (5.4)", async () => {
    const veinte = Array.from({ length: 20 }, (_, i) => `E${i}`).join("|");
    const veintiuna = Array.from({ length: 21 }, (_, i) => `E${i}`).join("|");
    expect((await pedir(`?empresa=${encodeURIComponent(veinte)}`)).statusCode).toBe(200);
    expect((await pedir(`?empresa=${encodeURIComponent(veintiuna)}`)).statusCode).toBe(400);
    expect(
      (await pedir(`/exportar.xlsx?empresa=${encodeURIComponent(veintiuna)}`)).statusCode,
    ).toBe(400);
  });

  it("por encima de 10.000 filas la exportación responde 400 y pide acotar (5.4)", async () => {
    await sql`INSERT INTO expedientes_legacy.tbexpedientes
        (idexpediente, titulo, esam, eslote, esbasado, esexpediente, aplicaestado)
      SELECT 200000 + g, 'Zztope ' || g, 'No', 'No', 'No', 'Sí', 'No'
      FROM generate_series(1, 10001) g`.execute(bd.db);
    try {
      const res = await pedir("/exportar.xlsx?q=zztope");
      expect(res.statusCode).toBe(400);
      expect(res.json()).toEqual({
        error:
          "La exportación admite como máximo 10.000 expedientes y hay 10.001 con estos filtros. Acota la búsqueda.",
      });
    } finally {
      await sql`DELETE FROM expedientes_legacy.tbexpedientes WHERE idexpediente > 200000`.execute(
        bd.db,
      );
    }
  });
});

describe("permisos", () => {
  const rutas = ["", "/opciones", "/exportar.xlsx"];

  it.each(rutas)("sin sesión %s → 401", async (ruta) => {
    const res = await app.inject({ method: "GET", url: `/api/expedientes/tecnica${ruta}` });
    expect(res.statusCode).toBe(401);
  });

  it.each(rutas)("un técnico (perfil Consulta) %s → 200", async (ruta) => {
    const tecnico = await sesionDe(app, CONSULTA);
    const res = await pedir(ruta, tecnico);
    expect(res.statusCode, res.body).toBe(200);
  });

  it.each(rutas)("una persona tramitadora %s → 200", async (ruta) => {
    expect((await pedir(ruta)).statusCode).toBe(200);
  });

  it.each(rutas)("«Ver como» %s → 200 con la misma lista", async (ruta) => {
    const admin = await sesionDe(app, ADMIN1);
    const sujeto = await bd.db
      .selectFrom("expedientes.usuarios")
      .select("id")
      .where("email", "=", CONSULTA)
      .executeTakeFirstOrThrow();
    const inicio = await app.inject({
      method: "POST",
      url: "/api/suplantacion",
      headers: admin,
      payload: { sujetoId: sujeto.id, motivo: "Revisar la búsqueda técnica", minutos: 30 },
    });
    expect(inicio.statusCode, inicio.body).toBe(201);
    const res = await pedir(ruta, admin);
    expect(res.statusCode, res.body).toBe(200);
    if (ruta === "") expect((await ids("")).length).toBe(await contar());
  });

  it("es de solo lectura: no hay escritura en la ruta y las consultas no cambian los datos", async () => {
    const antes = (
      await sql<{ n: string }>`SELECT md5(string_agg(t::text, '|' ORDER BY idexpediente)) AS n
        FROM expedientes_legacy.tbexpedientes t`.execute(bd.db)
    ).rows[0]?.n;
    for (const ruta of rutas) await pedir(ruta);
    for (const method of ["POST", "PUT", "DELETE"] as const) {
      const res = await app.inject({
        method,
        url: "/api/expedientes/tecnica",
        headers: cookie,
        payload: {},
      });
      expect(res.statusCode, method).toBeGreaterThanOrEqual(400);
    }
    const despues = (
      await sql<{ n: string }>`SELECT md5(string_agg(t::text, '|' ORDER BY idexpediente)) AS n
        FROM expedientes_legacy.tbexpedientes t`.execute(bd.db)
    ).rows[0]?.n;
    expect(despues).toBe(antes);
  });
});
