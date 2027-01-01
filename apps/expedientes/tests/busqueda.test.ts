import ExcelJS from "exceljs";
import type { FastifyInstance } from "fastify";
import { sql } from "kysely";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { sembrar } from "../src/server/seed-datos.js";
import {
  type OpcionesBusqueda,
  type ResultadoBusqueda,
  resultadoBusquedaSchema,
} from "../src/shared/busqueda.js";
import { ESTADOS_TITULO } from "../src/shared/estados.js";
import { ADMIN1, CONSULTA, crearApp, limpiarEstado, sesionDe, TRAMITADORA } from "./helpers.js";
import { type BdTemporal, crearBd } from "./pg.js";

let bd: BdTemporal;
let app: FastifyInstance;
let cookie: { cookie: string };

/**
 * Seis expedientes propios (ids 9001..9006) con valores únicos, sobre la semilla:
 * AM 9001 ▸ lote 9002 ▸ basado 9003; individual 9004; basado 9005 directo del AM; basado 9006 fuera.
 * Todos llevan «zzfix» en el título para poder acotar los criterios que no son únicos.
 */
beforeAll(async () => {
  bd = await crearBd();
  await sembrar(bd.db);
  await sql`INSERT INTO expedientes_legacy.tbgradosclasificacion (idgradoclasificacion, gradoclasificacion)
    VALUES (9001, 'ZZGRADO')`.execute(bd.db);
  await sql`INSERT INTO expedientes_legacy.tbejercitos (idejercito, ejercito)
    VALUES (9001, 'ZZEJERCITO')`.execute(bd.db);
  await sql`INSERT INTO expedientes.usuarios (id, email, nombre, cargo, perfil, password_hash, id_lanzadera)
    OVERRIDING SYSTEM VALUE
    VALUES (9001, 'personaz3@ejemplo.invalid', 'Persona Z3', 'Cargo', 'Consulta', 'x', 9101),
           (9002, 'personaz2@ejemplo.invalid', 'Persona Z2', 'Cargo', 'Consulta', 'x', 9102),
           (9003, 'personaz1@ejemplo.invalid', 'Persona Z1', 'Cargo', 'Consulta', 'x', 9103)`.execute(
    bd.db,
  );
  await sql`
    INSERT INTO expedientes_legacy.tbexpedientes
      (idexpediente, idexpedientepadre, titulo, nemotecnico, codexp, esam, eslote, esbasado,
       esexpediente, estado, ambito, pecal, postagedo, idgradoclasificacion, idejercito,
       idresponsableseguridad, idresponsablecalidad, fechainiciocontrato)
    VALUES
      (9001, NULL, 'Zzfix marco', 'ZZNEMO1', 'ZZ-0001', 'Sí', 'No', 'No', 'No', 'Cerrado', 'DEFENSA', 'No', NULL, NULL, NULL, NULL, NULL, NULL),
      (9002, 9001, 'Zzfix lote', 'ZZNEMO2', 'ZZ-0002', 'No', 'sí', 'No', 'No', 'Cerrado', 'DEFENSA', 'No', NULL, NULL, NULL, NULL, NULL, NULL),
      (9003, 9002, 'Zzfix basado', 'ZZNEMO3', 'ZZ-0003', 'No', 'No', 'Sí', 'No', 'ZZESTADO', 'ZZAMB', 'Sí', 'Sí', 9001, 9001, 9101, 9102, '2026-01-31'),
      (9004, NULL, 'Zzfix Instalación', 'ZZNEMO4', 'ZZ-0004', 'No', 'No', 'No', 'Sí', 'Cerrado', 'ZZAMB', 'No', 'No', NULL, NULL, 0, 9102, NULL),
      (9005, 9001, 'Zzfix basado directo', 'ZZNEMO5', 'ZZ-0005', 'No', 'No', 'Sí', 'No', 'Cerrado', 'DEFENSA', 'Sí', NULL, NULL, NULL, NULL, NULL, NULL),
      (9006, NULL, 'Zzfix otro', 'ZZNEMO6', 'ZZ-0006', 'No', 'No', 'No', 'Sí', 'Cerrado', 'DEFENSA', 'No', 'No', NULL, NULL, NULL, NULL, NULL)`.execute(
    bd.db,
  );
  await sql`UPDATE expedientes_legacy.tbexpedientes SET ordinal = '07' WHERE idexpediente = 9003`.execute(
    bd.db,
  );
  await sql`INSERT INTO expedientes_legacy.tbsuministradores
      (idsuministrador, nombre, cif, nemotecnico, consorciopropio)
    VALUES (9001, 'ZZCONTRA', 'B9001', 'ZZCONTRA', 'No'),
           (9002, 'OTRA', 'B9002', 'OTRA', 'No')`.execute(bd.db);
  await sql`INSERT INTO expedientes_legacy.tbexpedientessuministradores
      (idexpediente, idsuministrador, idpadre, contratistaprincipal, subcontratista)
    VALUES (9003, 9001, NULL, 'Sí', 'No'),
           (9003, 9002, NULL, 'Sí', 'No'),
           (9004, 9002, NULL, 'Sí', 'No')`.execute(bd.db);
  await sql`INSERT INTO expedientes_legacy.tbcomerciales (idcomercial, comercial)
    VALUES (9001, 'Comercial Zz 01'), (9002, 'Comercial Zz 02')`.execute(bd.db);
  await sql`INSERT INTO expedientes_legacy.tbexpedientescomerciales (idexpediente, idcomercial)
    VALUES (9003, 9001), (9003, 9002)`.execute(bd.db);
  await sql`INSERT INTO expedientes_legacy.tbexpedientesresponsables
      (idexpediente, idusuario, esjefeproyecto, correosiempre)
    VALUES (9003, 9103, 'Sí', 'No')`.execute(bd.db);
  await sql`INSERT INTO expedientes_legacy.tbracs (idrac, rac)
    VALUES (9001, 'Rac Zz')`.execute(bd.db);
  await sql`INSERT INTO expedientes_legacy.tbexpedientesracs (idexpediente, idrac)
    VALUES (9003, 9001)`.execute(bd.db);
});
afterAll(async () => {
  await bd.cerrar();
});
beforeEach(async () => {
  await limpiarEstado(bd.db);
  app = await crearApp(bd, { ahora: () => new Date("2026-12-14T10:00:00Z") });
  // Los criterios se prueban como administradora: a las demás se les fija Post-AGEDO = Sólo (más abajo).
  cookie = await sesionDe(app, ADMIN1);
});
afterEach(async () => {
  await app.close();
});

const buscar = (query = "") =>
  app.inject({ method: "GET", url: `/api/busqueda${query}`, headers: cookie });
const resultado = async (query: string): Promise<ResultadoBusqueda> => {
  const res = await buscar(query);
  expect(res.statusCode, res.body).toBe(200);
  return resultadoBusquedaSchema.parse(res.json());
};
/** Ids de los nodos que cumplen los criterios (no los de contexto), ordenados. */
const coinciden = async (query: string) =>
  (await resultado(query)).nodos
    .filter((n) => n.coincide)
    .map((n) => n.id)
    .sort((a, b) => a - b);

describe("GET /api/busqueda: criterios", () => {
  it.each([
    ["q: cada palabra, sin tildes ni mayúsculas", "?q=ZZFIX%20instalacion", [9004]],
    ["q: nemotécnico", "?q=zznemo3", [9003]],
    ["q: Nº Exp", "?q=zz-0005", [9005]],
    ["q: idexpediente", "?q=9005", [9005]],
    ["q: las palabras pueden estar en campos distintos", "?q=zznemo3%20zz-0003", [9003]],
    ["estado calculado de las fechas", "?q=zzfix&estado=Desconocido", [9003]],
    ["el estado guardado no es un criterio", "?estado=ZZESTADO", []],
    ["contratista contiene el nombre", "?contratista=zzcontra", [9003]],
    ["pecal con", "?q=zzfix&pecal=con", [9003, 9005]],
    ["pecal sin", "?q=zzfix&pecal=sin", [9001, 9002, 9004, 9006]],
    ["seguridad por grado", "?seguridad=zzgrado", [9003]],
    ["ámbito sin distinguir mayúsculas", "?ambito=zzamb", [9003, 9004]],
    ["Nº Exp igual al código", "?codigo=ZZ-0005", [9005]],
    ["idexp", "?idexp=9002", [9002]],
    ["técnico de seguridad", "?tecnico=persona%20z3", [9003]],
    ["calidad", "?calidad=Persona%20Z2", [9003, 9004]],
    ["comercial contiene el nombre", "?comercial=zz%2002", [9003]],
    ["jefe de proyecto", "?jp=persona%20z1", [9003]],
    ["rac", "?rac=rac%20zz", [9003]],
    ["post-AGEDO solo", "?q=zzfix&postagedo=solo", [9003]],
    ["post-AGEDO no: No o nulo", "?q=zzfix&postagedo=no", [9001, 9002, 9004, 9005, 9006]],
    ["combinados", "?q=zzfix&ambito=zzamb&pecal=sin", [9004]],
    ["un valor sin coincidencias", "?estado=NoExiste", []],
  ])("%s", async (_nombre, query, ids) => {
    expect(await coinciden(query)).toEqual(ids);
  });

  it("el estado se busca por el título calculado (Ejecución), sin distinguir mayúsculas", async () => {
    // La semilla guarda «Adjudicada» en 37 y 78, pero sus fechas de contrato los ponen en ejecución.
    const esperado = (
      await sql<{ id: number }>`
        SELECT idexpediente AS id FROM expedientes_legacy.tbexpedientes
        WHERE estado = 'Ejecución' OR idexpediente IN (37, 78) ORDER BY idexpediente`.execute(bd.db)
    ).rows.map((r) => r.id);
    expect(esperado.length).toBeGreaterThan(2);
    const encontrados = await coinciden("?estado=Ejecuci%C3%B3n");
    expect(encontrados).toEqual(esperado);
    expect(await coinciden("?estado=EJECUCI%C3%93N")).toEqual(encontrados);
    expect(await coinciden("?estado=EnEjecucion")).toEqual([]);
  });

  it("el tipo sale de esam, eslote, esbasado y, si no, C (sin distinguir mayúsculas)", async () => {
    const { nodos } = await resultado("?q=zzfix");
    expect(nodos.map((n) => [n.id, n.tipo])).toEqual([
      [9001, "AM"],
      [9002, "L"],
      [9003, "B"],
      [9004, "C"],
      [9005, "B"],
      [9006, "C"],
    ]);
  });

  it("sin criterios devuelve todos los expedientes", async () => {
    const { nodos } = await resultado("");
    expect(nodos).toHaveLength(156);
  });

  it("un q en blanco no filtra", async () => {
    expect((await resultado("?q=%20%20")).nodos).toHaveLength(156);
  });
});

describe("GET /api/busqueda: el estado es el calculado (EXP-016)", () => {
  /**
   * 9011 guardado «Oferta» y en ejecución hasta el 31/12/2026; 9012 sin estado guardado (Oferta); 9013 con el
   * cálculo fallido (contrato vencido y sin fin de garantía); 9014 guardado «Ejecución» con APLICAESTADO = No.
   */
  const conExpedientes = async (prueba: () => Promise<void>) => {
    try {
      await sql`
        INSERT INTO expedientes_legacy.tbexpedientes
          (idexpediente, titulo, codexp, esexpediente, estado, aplicaestado, ambito, fechaadjudicacion,
           fechainiciocontrato, fechafincontrato, garantiameses, fechafingarantia)
        VALUES
          (9011, 'Zzcalc ejecución', 'ZC/11', 'Sí', 'Oferta', 'Sí', 'ZZAMB', '2026-01-01', '2026-01-31', '2026-12-31', 12, '2027-12-31'),
          (9012, 'Zzcalc sin estado', 'ZC/12', 'Sí', NULL, 'Sí', 'DEFENSA', NULL, NULL, NULL, NULL, NULL),
          (9013, 'Zzcalc fallido', 'ZC/13', 'Sí', 'Cerrado', 'Sí', 'DEFENSA', '2025-01-01', '2025-01-31', '2025-12-31', 12, NULL),
          (9014, 'Zzcalc no aplica', 'ZC/14', 'Sí', 'Ejecución', 'No', 'DEFENSA', '2026-01-01', '2026-01-31', '2026-12-31', 12, '2027-12-31')`.execute(
        bd.db,
      );
      await prueba();
    } finally {
      await sql`DELETE FROM expedientes_legacy.tbexpedientes
        WHERE idexpediente BETWEEN 9011 AND 9014`.execute(bd.db);
    }
  };

  it("coincide por el calculado, no por el guardado, y la lista enseña el guardado", () =>
    conExpedientes(async () => {
      const guardados = async (query: string) =>
        (await resultado(query)).nodos.map((n) => [n.id, n.estado]);
      expect(await guardados("?q=zzcalc&estado=Ejecuci%C3%B3n")).toEqual([[9011, "Oferta"]]);
      expect(await guardados("?q=zzcalc&estado=EJECUCI%C3%93N")).toEqual([[9011, "Oferta"]]);
      expect(await guardados("?q=zzcalc&estado=Oferta")).toEqual([[9012, null]]);
      expect(await guardados("?q=zzcalc&estado=NoAPlica")).toEqual([[9014, "Ejecución"]]);
    }));

  it("si el cálculo falla, no cumple ningún estado, pero sin ese criterio sale", () =>
    conExpedientes(async () => {
      for (const estado of ESTADOS_TITULO) {
        const ids = await coinciden(`?q=zzcalc&estado=${encodeURIComponent(estado)}`);
        expect(ids, estado).not.toContain(9013);
      }
      expect(await coinciden("?q=zzcalc")).toEqual([9011, 9012, 9013, 9014]);
    }));

  it("se combina con los demás criterios", () =>
    conExpedientes(async () => {
      expect(await coinciden("?q=zzcalc&estado=Ejecuci%C3%B3n&ambito=zzamb")).toEqual([9011]);
      expect(await coinciden("?q=zzcalc&estado=Ejecuci%C3%B3n&ambito=defensa")).toEqual([]);
    }));

  it("usa el día de hoy en Madrid", () =>
    conExpedientes(async () => {
      await app.close();
      app = await crearApp(bd, { ahora: () => new Date("2026-12-31T23:30:00Z") });
      cookie = await sesionDe(app, ADMIN1);
      expect(await coinciden("?q=zzcalc&estado=Ejecuci%C3%B3n")).toEqual([]);
      expect(await coinciden("?q=zzcalc&estado=Garant%C3%ADa")).toEqual([9011]);
    }));

  it("la exportación por criterios aplica la misma regla y conserva el estado guardado", () =>
    conExpedientes(async () => {
      const res = await app.inject({
        method: "GET",
        url: "/api/busqueda/exportar?consulta=simple&q=zzcalc&estado=Ejecuci%C3%B3n",
        headers: cookie,
      });
      expect(res.statusCode, res.body).toBe(200);
      const libro = new ExcelJS.Workbook();
      await libro.xlsx.load(res.rawPayload as unknown as ArrayBuffer);
      const hoja = libro.worksheets[0] as ExcelJS.Worksheet;
      const columna = (hoja.getRow(1).values as string[]).indexOf("Estado");
      expect(hoja.rowCount).toBe(2);
      expect(hoja.getRow(2).getCell(3).value).toBe("Zzcalc ejecución");
      expect(hoja.getRow(2).getCell(columna).value).toBe("Oferta");
    }));
});

describe("GET /api/busqueda: Nº Exp e ID completos, sobre CodExp (docs#264)", () => {
  const conExpedientes = async (prueba: () => Promise<void>) => {
    try {
      await sql`
        INSERT INTO expedientes_legacy.tbexpedientes
          (idexpediente, titulo, codexp, codexplargo, esexpediente)
        VALUES
          (9021, 'Zzcod Radar de costa', '12', 'ZZLARGO-0021', 'Sí'),
          (9022, 'Zzcod Instalación', '412', '12', 'Sí'),
          (9023, 'Zzcod Mantenimiento', 'AB 12 C ', NULL, 'Sí'),
          (9024, 'Zzcod sin código', NULL, 'ZZLARGO-0024', 'Sí')`.execute(bd.db);
      await prueba();
    } finally {
      await sql`DELETE FROM expedientes_legacy.tbexpedientes
        WHERE idexpediente BETWEEN 9021 AND 9024`.execute(bd.db);
    }
  };
  const propios = (ids: number[]) => ids.filter((id) => id >= 9021 && id <= 9024);
  const exportados = async (query: string) => {
    const url = `/api/busqueda/exportar${query}`;
    const res = await app.inject({ method: "GET", url, headers: cookie });
    expect(res.statusCode, res.body).toBe(200);
    const libro = new ExcelJS.Workbook();
    await libro.xlsx.load(res.rawPayload as unknown as ArrayBuffer);
    const columna = libro.worksheets[0]?.getColumn(1).values ?? [];
    return columna.map(Number).sort((a, b) => a - b);
  };

  it.each([
    ["el código 12 no es el 412", "q", "12", [9021]],
    ["un trozo del código no basta", "q", "41", []],
    ["un código con espacios, escrito entero", "q", "ab 12 c", [9023]],
    ["las palabras, en cualquier orden", "q", " costa   radar ", [9021]],
    ["con tilde", "q", "instalación", [9022]],
    ["sin tilde y en mayúsculas", "q", "INSTALACION", [9022]],
    ["una palabra del título y el código exacto", "q", "412 zzcod", [9022]],
    ["el código largo no se mira", "q", "ZZLARGO-0021", []],
    ["el id completo", "q", "9024", [9024]],
    ["un trozo del id no basta", "q", "902", []],
    ["criterio Nº Exp", "codigo", "412", [9022]],
    ["criterio Nº Exp: con espacios", "codigo", "ab 12 c", [9023]],
    ["criterio Nº Exp: el código largo no se mira", "codigo", "ZZLARGO-0021", []],
  ])("%s, en la lista y en el Excel", (_nombre, criterio, valor, ids) =>
    conExpedientes(async () => {
      const query = `?${criterio}=${encodeURIComponent(valor)}`;
      expect(propios(await coinciden(query))).toEqual(ids);
      expect(propios(await exportados(query))).toEqual(ids);
    }),
  );

  it("la lista y el desplegable enseñan CodExp; sin él, la fila sale con el código nulo", () =>
    conExpedientes(async () => {
      const { nodos } = await resultado("?q=zzcod");
      expect(nodos.map((n) => [n.id, n.codigo])).toEqual([
        [9021, "12"],
        [9022, "412"],
        [9023, "AB 12 C"],
        [9024, null],
      ]);
      const url = "/api/busqueda/opciones";
      const { codigos } = (await app.inject({ method: "GET", url, headers: cookie })).json();
      expect(codigos).toEqual(expect.arrayContaining(["12", "412", "AB 12 C"]));
      expect(codigos.filter((c: string) => c.startsWith("ZZLARGO"))).toEqual([]);
    }));
});

describe("«Post AGEDO» solo lo elige la persona administradora", () => {
  const TODAS = [9001, 9002, 9003, 9004, 9005, 9006];
  const PETICIONES = ["?q=zzfix", "?q=zzfix&postagedo=no", "?q=zzfix&postagedo=solo"];
  const filasExportadas = async (query: string) => {
    const res = await app.inject({
      method: "GET",
      url: `/api/busqueda/exportar${query}`,
      headers: cookie,
    });
    expect(res.statusCode, res.body).toBe(200);
    const libro = new ExcelJS.Workbook();
    await libro.xlsx.load(res.rawPayload as unknown as ArrayBuffer);
    const hoja = libro.worksheets[0] as ExcelJS.Worksheet;
    return Array.from({ length: hoja.rowCount - 1 }, (_, i) => hoja.getRow(i + 2).getCell(1).value);
  };

  it("la administradora ve también los anteriores", async () => {
    expect(await coinciden("?q=zzfix")).toEqual(TODAS);
    expect(await filasExportadas("?q=zzfix")).toEqual(TODAS);
  });

  it.each([
    ["tramitadora", TRAMITADORA],
    ["técnica", CONSULTA],
  ])(
    "la persona %s solo encuentra y exporta los posteriores, pida lo que pida",
    async (_n, email) => {
      cookie = await sesionDe(app, email);
      for (const query of PETICIONES) {
        expect(await coinciden(query), query).toEqual([9003]);
        expect(await filasExportadas(query), query).toEqual([9003]);
      }
    },
  );

  it("la tramitadora exporta las filas que le enseña una lista aunque sean derivados anteriores", async () => {
    cookie = await sesionDe(app, TRAMITADORA);
    expect(await filasExportadas("?ids=9005,9003")).toEqual([9005, 9003]);
  });

  it("la administradora que ve como la tramitadora encuentra lo mismo que ella", async () => {
    const sujeto = await bd.db
      .selectFrom("expedientes.usuarios")
      .select("id")
      .where("email", "=", TRAMITADORA)
      .executeTakeFirstOrThrow();
    const inicio = await app.inject({
      method: "POST",
      url: "/api/suplantacion",
      headers: cookie,
      payload: { sujetoId: sujeto.id, motivo: "Incidencia: revisar su búsqueda", minutos: 30 },
    });
    expect(inicio.statusCode).toBe(201);
    expect(await coinciden("?q=zzfix&postagedo=no")).toEqual([9003]);
  });
});

describe("GET /api/busqueda: criterio E2E (enlace vivo = fechabaja nula)", () => {
  // 9001 con enlace vivo; 9002 con una baja y un enlace vivo posterior; 9003 solo con una baja; el resto, sin enlaces.
  beforeEach(async () => {
    await sql`DELETE FROM expedientes_legacy.tbe2eenlaces`.execute(bd.db);
    await sql`INSERT INTO expedientes_legacy.tbe2eenlaces
      (idexpediente, ordinale2e, fechaalta, fechabaja, idusuarioalta)
      VALUES (9001, 1, '2026-01-01 00:00:00', NULL, 1),
             (9002, 2, '2026-01-01 00:00:00', '2026-02-01 00:00:00', 1),
             (9002, 3, '2026-03-01 00:00:00', NULL, 1),
             (9003, 4, '2026-01-01 00:00:00', '2026-02-01 00:00:00', 1)`.execute(bd.db);
    // Un ordinal residual no cuenta como enlace.
    await sql`UPDATE expedientes_legacy.tbexpedientes SET ordinale2e = 4
      WHERE idexpediente = 9003`.execute(bd.db);
  });
  afterEach(async () => {
    await sql`DELETE FROM expedientes_legacy.tbe2eenlaces`.execute(bd.db);
    await sql`UPDATE expedientes_legacy.tbexpedientes SET ordinale2e = NULL
      WHERE idexpediente = 9003`.execute(bd.db);
  });

  it.each([
    ["Sí: con un enlace vivo", "?q=zzfix&e2e=si", [9001, 9002]],
    [
      "No: sin enlace vivo (la baja y el ordinal residual no cuentan)",
      "?q=zzfix&e2e=no",
      [9003, 9004, 9005, 9006],
    ],
    ["Todos (por defecto): sin filtrar", "?q=zzfix", [9001, 9002, 9003, 9004, 9005, 9006]],
  ])("%s", async (_nombre, query, ids) => {
    expect(await coinciden(query)).toEqual(ids);
  });

  it("se combina con los demás criterios", async () => {
    expect(await coinciden("?q=zzfix&e2e=si&idexp=9002")).toEqual([9002]);
    expect(await coinciden("?q=zzfix&e2e=no&pecal=sin")).toEqual([9004, 9006]);
  });

  it("la exportación de una lista respeta el criterio", async () => {
    const res = await app.inject({
      method: "GET",
      url: "/api/busqueda/exportar?q=zzfix&e2e=si",
      headers: cookie,
    });
    expect(res.statusCode, res.body).toBe(200);
    const libro = new ExcelJS.Workbook();
    await libro.xlsx.load(res.rawPayload as unknown as ArrayBuffer);
    expect((libro.worksheets[0]?.rowCount ?? 0) - 1).toBe(2);
  });
});

describe("GET /api/busqueda: árbol", () => {
  it("un basado bajo un lote bajo un AM que no coinciden trae AM ▸ lote ▸ basado", async () => {
    const { nodos } = await resultado("?idexp=9003");
    expect(nodos.map((n) => [n.id, n.padre, n.coincide])).toEqual([
      [9001, null, false],
      [9002, 9001, false],
      [9003, 9002, true],
    ]);
  });

  it("si coinciden varios, los ancestros no se repiten y se ordena por código", async () => {
    const { nodos } = await resultado("?q=zzfix&ambito=defensa");
    expect(nodos.map((n) => [n.id, n.padre, n.coincide])).toEqual([
      [9001, null, true],
      [9002, 9001, true],
      [9005, 9001, true],
      [9006, null, true],
    ]);
  });

  it("los campos del nodo salen de la cabecera y de las tablas normalizadas", async () => {
    const { nodos } = await resultado("?idexp=9003");
    expect(nodos.find((n) => n.id === 9003)).toEqual({
      id: 9003,
      padre: 9002,
      tipo: "B",
      codigo: "ZZ-0003",
      titulo: "Zzfix basado",
      nemotecnico: "ZZNEMO3",
      ordinal: "07",
      estado: "ZZESTADO",
      organo: null,
      ejercito: "ZZEJERCITO",
      inicio: "2026-01-31",
      fin: null,
      contratista: "OTRA|ZZCONTRA",
      coincide: true,
    });
  });

  it("recuentos cuenta solo las coincidencias, no el contexto", async () => {
    expect((await resultado("?idexp=9003")).recuentos).toEqual({
      am: 0,
      individuales: 0,
      lotes: 0,
      basados: 1,
    });
    expect((await resultado("?q=zzfix")).recuentos).toEqual({
      am: 1,
      individuales: 2,
      lotes: 1,
      basados: 2,
    });
  });

  it("un valor con comillas o SQL es solo un valor", async () => {
    const res = await buscar(
      `?q=${encodeURIComponent("x'; DROP TABLE expedientes_legacy.tbexpedientes;--")}`,
    );
    expect(res.statusCode).toBe(200);
    expect((await resultado("?idexp=9001")).nodos).toHaveLength(1);
  });
});

describe("GET /api/busqueda: errores", () => {
  it.each([
    ["pecal fuera de su lista", "?pecal=otro"],
    ["idexp no numérico", "?idexp=abc"],
    ["idexp negativo", "?idexp=-3"],
    ["un parámetro desconocido", "?foo=1"],
    ["la paginación de la bandeja no existe aquí", "?page=2"],
    ["e2e fuera de su lista", "?e2e=quizas"],
  ])("%s responde 400", async (_nombre, query) => {
    const res = await buscar(query);
    expect(res.statusCode).toBe(400);
    expect(res.json().error).toMatch(/^Parámetros no válidos: /);
  });

  it("nombra el parámetro no válido", async () => {
    expect((await buscar("?pecal=otro")).json()).toEqual({
      error: "Parámetros no válidos: pecal.",
    });
  });

  it.each(["/api/busqueda", "/api/busqueda/opciones", "/api/busqueda/exportar"])(
    "%s sin sesión responde 401",
    async (url) => {
      expect((await app.inject({ method: "GET", url })).statusCode).toBe(401);
    },
  );
});

describe("GET /api/busqueda/opciones", () => {
  const opciones = async (): Promise<OpcionesBusqueda> => {
    const res = await app.inject({ method: "GET", url: "/api/busqueda/opciones", headers: cookie });
    expect(res.statusCode, res.body).toBe(200);
    return res.json();
  };

  it("los estados son los diez títulos de ColEstadosTitulo en el orden del legacy, no los de los datos", async () => {
    const o = await opciones();
    expect(o.estados).toEqual([...ESTADOS_TITULO]);
    expect(o.estados).not.toContain("ZZESTADO");
  });

  it("trae los valores de las tablas normalizadas sin concatenar", async () => {
    const o = await opciones();
    expect(o.contratistas).toEqual(expect.arrayContaining(["ZZCONTRA", "OTRA"]));
    expect(o.contratistas).not.toContain("OTRA|ZZCONTRA");
    expect(o.seguridad).toContain("ZZGRADO");
    expect(o.ambitos).toEqual(expect.arrayContaining(["ZZAMB", "DEFENSA"]));
    expect(o.codigos).toContain("ZZ-0003");
    expect(o.ids).toEqual(expect.arrayContaining([1, 150, 9001, 9006]));
    expect(o.tecnicos).toContain("Persona Z3");
    expect(o.calidad).toContain("Persona Z2");
    expect(o.comerciales).toEqual(expect.arrayContaining(["Comercial Zz 01", "Comercial Zz 02"]));
    expect(o.jps).toContain("Persona Z1");
    expect(o.racs).toContain("Rac Zz");
  });

  it("sin vacíos ni «0», sin repetidos y ordenados", async () => {
    const o = await opciones();
    for (const [nombre, lista] of Object.entries(o)) {
      if (nombre === "ids") {
        expect(lista).toEqual([...(lista as number[])].sort((a, b) => a - b));
        expect(new Set<unknown>(lista).size).toBe(lista.length);
        continue;
      }
      const textos = lista as string[];
      expect(
        textos.every((t) => t.trim() !== ""),
        nombre,
      ).toBe(true);
      expect(new Set(textos).size, nombre).toBe(textos.length);
      // `estados` va en el orden del combo del legacy, no alfabético (test propio).
      if (nombre === "estados") continue;
      expect(textos, nombre).toEqual([...textos].sort(new Intl.Collator("es").compare));
    }
    expect(o.tecnicos).not.toContain("0");
  });
});

describe("GET /api/busqueda/hijos", () => {
  const hijos = (query: string) =>
    app.inject({ method: "GET", url: `/api/busqueda/hijos${query}`, headers: cookie });
  const de = async (id: number) => {
    const res = await hijos(`?id=${id}`);
    expect(res.statusCode, res.body).toBe(200);
    return (res.json() as { nodos: ResultadoBusqueda["nodos"] }).nodos;
  };

  it("un AM devuelve sus lotes y sus basados directos, no los de sus lotes", async () => {
    expect((await de(9001)).map((n) => [n.id, n.tipo, n.padre])).toEqual([
      [9002, "L", 9001],
      [9005, "B", 9001],
    ]);
  });

  it("un lote devuelve sus basados", async () => {
    expect((await de(9002)).map((n) => [n.id, n.tipo, n.padre])).toEqual([[9003, "B", 9002]]);
  });

  it("no filtra por criterios: salen también los que no coincidirían con ninguna búsqueda", async () => {
    const nodos = await de(9002);
    expect(nodos[0]).toMatchObject({
      id: 9003,
      estado: "ZZESTADO",
      ejercito: "ZZEJERCITO",
      ordinal: "07",
    });
  });

  it("sin hijos devuelve una lista vacía", async () => {
    expect(await de(9006)).toEqual([]);
  });

  it.each(["", "?id=", "?id=abc", "?id=0", "?id=1&otro=2"])("%s responde 400", async (query) => {
    expect((await hijos(query)).statusCode).toBe(400);
  });
});

describe("GET /api/busqueda/exportar", () => {
  const exportar = (query = "") =>
    app.inject({ method: "GET", url: `/api/busqueda/exportar${query}`, headers: cookie });
  const libro = async (query: string) => {
    const res = await exportar(query);
    expect(res.statusCode, res.body).toBe(200);
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(res.rawPayload as unknown as ArrayBuffer);
    return { res, hoja: wb.getWorksheet("Expedientes") as ExcelJS.Worksheet };
  };

  it("es un .xlsx con una fila por coincidencia, sin los ancestros de contexto", async () => {
    const { res, hoja } = await libro("?idexp=9003");
    expect(res.headers["content-type"]).toBe(
      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    );
    expect(res.headers["content-disposition"]).toBe(
      'attachment; filename="busqueda-expedientes-20261214.xlsx"',
    );
    expect(hoja.rowCount).toBe(2);
    expect(hoja.getRow(1).getCell(1).value).toBe("ID");
    expect(hoja.getRow(2).getCell(1).value).toBe(9003);
  });

  it("tiene las mismas columnas que la exportación de la bandeja", async () => {
    const { hoja } = await libro("?q=zzfix");
    expect(hoja.rowCount).toBe(7);
    expect(hoja.columnCount).toBe(54);
    expect(hoja.getRow(1).getCell(3).value).toBe("Contratistas");
    expect(hoja.getRow(1).getCell(52).value).toBe("Hitos");
    expect(hoja.getRow(1).getCell(54).value).toBe("OrdinalE2E");
  });

  it("filas igual a las coincidencias de la búsqueda", async () => {
    const consulta = "?ambito=defensa";
    const { hoja } = await libro(consulta);
    expect(hoja.rowCount - 1).toBe((await coinciden(consulta)).length);
  });

  it("un parámetro no válido responde 400", async () => {
    expect((await exportar("?foo=1")).statusCode).toBe(400);
  });

  it("ids restringe la exportación a esos expedientes, en el orden de la lista", async () => {
    const { hoja } = await libro("?ids=9004,9002,9003");
    expect(hoja.rowCount).toBe(4);
    expect([2, 3, 4].map((f) => hoja.getRow(f).getCell(1).value)).toEqual([9004, 9002, 9003]);
  });

  it("ids se combina con los criterios: solo salen los que cumplen ambas cosas", async () => {
    const { hoja } = await libro("?ids=9002,9003,9004&estado=Desconocido");
    expect(hoja.rowCount).toBe(2);
    expect(hoja.getRow(2).getCell(1).value).toBe(9003);
  });

  it.each([
    ["vacío", "?ids="],
    ["no numérico", "?ids=9002,abc"],
    ["con un id no positivo", "?ids=0"],
    ["con más de 2.000 ids", `?ids=${Array.from({ length: 2001 }, (_, i) => i + 1).join(",")}`],
  ])("ids %s responde 400 y no exporta nada", async (_nombre, query) => {
    const res = await exportar(query);
    expect(res.statusCode).toBe(400);
    expect(res.headers["content-type"]).toContain("application/json");
  });
});

describe("GET /api/busqueda: tope", () => {
  beforeAll(async () => {
    await sql`
      INSERT INTO expedientes_legacy.tbexpedientes (idexpediente, titulo, codexp, estado, ambito)
      SELECT 20000 + n, 'Relleno ' || n, 'REL/' || n, 'Cerrado', 'RELLENO' FROM generate_series(1, 10001) n`.execute(
      bd.db,
    );
  });
  afterAll(async () => {
    await sql`DELETE FROM expedientes_legacy.tbexpedientes WHERE codexp LIKE 'REL/%'`.execute(
      bd.db,
    );
  });

  it("por encima de 2.000 coincidencias la búsqueda responde 400 y pide acotar", async () => {
    const res = await buscar("?ambito=relleno");
    expect(res.statusCode).toBe(400);
    expect(res.json().error).toBe(
      "La búsqueda admite como máximo 2000 resultados y hay 10.001 con estos criterios. Acota la búsqueda.",
    );
  });

  it("el tope se aplica después del estado calculado", async () => {
    expect(await coinciden("?ambito=relleno&estado=Cerrado")).toEqual([]);
    const res = await buscar("?ambito=relleno&estado=Oferta");
    expect(res.statusCode).toBe(400);
    expect(res.json().error).toBe(
      "La búsqueda admite como máximo 2000 resultados y hay 10.001 con estos criterios. Acota la búsqueda.",
    );
  });

  it("por encima de 10.000 la exportación responde 400 y pide acotar", async () => {
    const res = await app.inject({
      method: "GET",
      url: "/api/busqueda/exportar?ambito=relleno",
      headers: cookie,
    });
    expect(res.statusCode).toBe(400);
    expect(res.json().error).toBe(
      "La exportación admite como máximo 10.000 expedientes y hay 10.001 con estos filtros. Acota la búsqueda.",
    );
  });
});

describe("semilla: jerarquía", () => {
  const SEMILLA = sql`idexpediente <= 150`;
  const filasSemilla = async () =>
    (
      await sql<{
        id: number;
        padre: number | null;
        tipo: string;
      }>`
        SELECT idexpediente AS id, idexpedientepadre AS padre,
          CASE WHEN esam = 'Sí' THEN 'AM' WHEN eslote = 'Sí' THEN 'L'
               WHEN esbasado = 'Sí' THEN 'B' ELSE 'C' END AS tipo
        FROM expedientes_legacy.tbexpedientes WHERE ${SEMILLA}`.execute(bd.db)
    ).rows;

  it("AM con 2 a 4 lotes, basados de un AM o de un lote, individuales sin padre", async () => {
    const filas = await filasSemilla();
    const tipoDe = new Map(filas.map((f) => [f.id, f.tipo]));
    const lotesPorAm = new Map<number, number>();
    for (const f of filas) {
      if (f.tipo === "L") {
        expect(f.padre !== null && tipoDe.get(f.padre) === "AM", `lote ${f.id}`).toBe(true);
        lotesPorAm.set(f.padre as number, (lotesPorAm.get(f.padre as number) ?? 0) + 1);
      }
      if (f.tipo === "B") expect(["AM", "L"], `basado ${f.id}`).toContain(tipoDe.get(f.padre ?? 0));
      if (f.tipo === "C" || f.tipo === "AM") expect(f.padre, `${f.tipo} ${f.id}`).toBeNull();
    }
    expect(lotesPorAm.size).toBeGreaterThan(0);
    for (const n of lotesPorAm.values()) {
      expect(n).toBeGreaterThanOrEqual(2);
      expect(n).toBeLessThanOrEqual(4);
    }
    const basadosDeLote = filas.filter((f) => f.tipo === "B" && tipoDe.get(f.padre ?? 0) === "L");
    const basadosDeAm = filas.filter((f) => f.tipo === "B" && tipoDe.get(f.padre ?? 0) === "AM");
    expect(basadosDeLote.length).toBeGreaterThan(0);
    expect(basadosDeAm.length).toBeGreaterThan(0);
  });

  it("hay postagedo Sí y una mezcla de ámbitos", async () => {
    const r = await sql<{ p: string; a: string }>`
      SELECT count(*) FILTER (WHERE postagedo = 'Sí')::text AS p,
             count(DISTINCT ambito)::text AS a
      FROM expedientes_legacy.tbexpedientes WHERE ${SEMILLA}`.execute(bd.db);
    expect(Number(r.rows[0]?.p)).toBeGreaterThan(0);
    expect(Number(r.rows[0]?.a)).toBeGreaterThanOrEqual(3);
  });
});
