import type { FastifyInstance } from "fastify";
import { type RawBuilder, sql } from "kysely";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { sembrar } from "../src/server/seed-datos.js";
import type { InformeTarea } from "../src/shared/informe-tarea.js";
import { ADMIN1, CONSULTA, crearApp, limpiarEstado, sesionDe, TRAMITADORA } from "./helpers.js";
import { listas } from "./listas-sql.js";
import { type BdTemporal, crearBd } from "./pg.js";

let bd: BdTemporal;
let app: FastifyInstance;
let ahora: Date;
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
  ahora = new Date("2026-12-14T10:00:00Z");
  app = await crearApp(bd, { ahora: () => ahora });
  cookie = await sesionDe(app, TRAMITADORA);
});
afterEach(async () => {
  await app.close();
});

const informe = async (tipo: number | string, headers = cookie) => {
  const res = await app.inject({ method: "GET", url: `/api/tareas/${tipo}/informe`, headers });
  return { res, cuerpo: res.json() as InformeTarea };
};

/** Lo que dice el legacy (`FUNCIONES UTILES.bas:4187-4804`): título y cabeceras de cada plantilla. */
const COMUNES = ["IDExp", "CÓDIGO", "NEMOTÉCNICO", "TÍTULO", "RESP. CALIDAD", "RESP. SEGURIDAD"];
const PLANTILLAS: Record<number, { titulo: string; columnas: string[] }> = {
  1: {
    titulo: "EXPEDIENTES CON ESTADO DESCONOCIDO",
    columnas: [...COMUNES, "F.INICIO", "F.FIN", "GARANTIAMESES", "Estado"],
  },
  2: {
    titulo: "EXPEDIENTES A PUNTO DE FINALIZAR/RECEPCIONAR",
    columnas: [
      ...COMUNES,
      "F.INICIO",
      "F.FIN",
      "F.FIN GARANTÍA",
      "MESES GARANTÍA",
      "F.CERTIFICACIÓN",
      "Días para el FIN",
    ],
  },
  3: {
    titulo: "HITOS A PUNTO DE FINALIZAR/RECEPCIONAR",
    columnas: [
      ...COMUNES,
      "F.INICIO",
      "F.FIN",
      "F.FIN GARANTÍA",
      "MESES GARANTÍA",
      "DESC. HITO",
      "F.HITO",
      "Días para el FIN",
    ],
  },
  4: {
    titulo: "EXPEDIENTES ADJUDICADOS SIN DATOS DE CONTRATO",
    columnas: [...COMUNES, "F.INICIO", "F.FIN", "F.ADJUDICACIÓN"],
  },
  5: {
    titulo: "EXPEDIENTES ADJUDICADOS DE TSOL SIN DATOS DE CodS4H",
    columnas: [...COMUNES, "F.INICIO", "F.FIN", "F.ADJUDICACIÓN"],
  },
  6: {
    titulo: "EXPEDIENTES EN FASE DE OFERTA SIN RESOLUCIÓN POR MÁS DE 45 DÍAS",
    columnas: [...COMUNES, "F.OFERTA"],
  },
};

const fecha = (c: string): RawBuilder<unknown> =>
  sql.raw(`coalesce(to_char(${c}, 'DD/MM/YYYY'), '')`);

/**
 * Las celdas que se esperan, calculadas con SQL propio (no el del servidor) sobre los mismos
 * expedientes. El nemotécnico solo se fija aquí en los que no tienen padre (en los derivados lo
 * calcula el legacy: véase la prueba de nemotécnicos).
 */
async function esperadas(tipo: number, hoy: string): Promise<(string | null)[][]> {
  const dia = sql`${hoy}::date`;
  const dias = (final: string) => sql.raw(`((${final})::date - '${hoy}'::date)`);
  const comunes = sql`e.idexpediente::text, coalesce(e.codexp, ''),
    CASE WHEN e.idexpedientepadre IS NULL THEN coalesce(e.nemotecnico, '') END,
    coalesce(e.titulo, ''), coalesce(uc.nombre, ''), coalesce(us.nombre, '')`;
  const desde = sql`expedientes_legacy.tbexpedientes e
    LEFT JOIN expedientes.usuarios uc ON uc.id_lanzadera = e.idresponsablecalidad
    LEFT JOIN expedientes.usuarios us ON us.id_lanzadera = e.idresponsableseguridad`;
  const diasFin = sql`CASE WHEN e.fechafincontrato IS NOT NULL AND e.garantiameses IS NOT NULL
      THEN (greatest(e.fechafincontrato, coalesce(e.fechacertificacion, e.fechafincontrato))::date
            - ${dia})::text ELSE '' END`;
  const consultas: Record<number, RawBuilder<unknown>> = {
    2: sql`SELECT jsonb_build_array(${comunes}, ${fecha("e.fechainiciocontrato")}, ${fecha("e.fechafincontrato")},
        ${fecha("e.fechafingarantia")}, coalesce(e.garantiameses::text, ''),
        ${fecha("e.fechacertificacion")}, ${diasFin}) AS r
      FROM ${desde}
      WHERE e.fechafincontrato >= ${dia} AND e.fechafincontrato < ${dia} + 15
        AND (lower(e.esbasado) = 'sí' OR lower(e.esexpediente) = 'sí')
      ORDER BY e.idexpediente`,
    3: sql`SELECT jsonb_build_array(${comunes}, ${fecha("e.fechainiciocontrato")}, ${fecha("e.fechafincontrato")},
        ${fecha("e.fechafingarantia")}, coalesce(e.garantiameses::text, ''),
        coalesce(h.descripcion, ''), ${fecha("h.fechahito")}, ${dias("h.fechahito")}::text) AS r
      FROM ${desde}
      JOIN expedientes_legacy.tbexpedienteshitos h ON h.idexpediente = e.idexpediente
      WHERE h.fechahito >= ${dia} AND h.fechahito < ${dia} + 15
      ORDER BY e.idexpediente, h.fechahito, h.idhitoexpediente`,
    4: sql`SELECT jsonb_build_array(${comunes}, ${fecha("e.fechainiciocontrato")}, ${fecha("e.fechafincontrato")},
        ${fecha("e.fechaadjudicacion")}) AS r
      FROM ${desde}
      WHERE e.fechainiciocontrato IS NULL AND e.garantiameses IS NULL AND e.fechafincontrato IS NULL
        AND e.fechaadjudicacion IS NOT NULL AND lower(e.aplicaestado) <> 'no'
      ORDER BY e.idexpediente`,
    6: sql`SELECT jsonb_build_array(${comunes}, ${fecha("e.fechaoferta")}) AS r
      FROM ${desde}
      WHERE e.fechaoferta IS NOT NULL AND e.fechaperdida IS NULL AND e.fechadesestimada IS NULL
        AND e.fechaadjudicacion IS NULL AND (${dia} - e.fechaoferta::date) >= 45
      ORDER BY e.idexpediente`,
  };
  const consulta = consultas[tipo];
  if (!consulta) throw new Error(`sin consulta para el tipo ${tipo}`);
  const { rows } = await sql<{ r: (string | null)[] }>`${consulta}`.execute(bd.db);
  return rows.map((x) => x.r);
}

describe("GET /api/tareas/:tipo/informe", () => {
  it("sin sesión responde 401", async () => {
    const res = await app.inject({ method: "GET", url: "/api/tareas/1/informe" });
    expect(res.statusCode).toBe(401);
  });

  it.each(["0", "7", "abc"])("el tipo «%s» no existe: 400", async (tipo) => {
    const { res, cuerpo } = await informe(tipo);
    expect(res.statusCode).toBe(400);
    expect(cuerpo).toEqual({ error: "Tipo de tarea no codificada" });
  });

  it.each([1, 2, 3, 4, 5, 6])(
    "tipo %i: título y cabeceras son los de la plantilla del legacy",
    async (tipo) => {
      const { res, cuerpo } = await informe(tipo);
      expect(res.statusCode).toBe(200);
      expect(cuerpo).toMatchObject({ tipo, hoy: "2026-12-14", ...PLANTILLAS[tipo] });
      for (const fila of cuerpo.filas)
        expect(fila).toHaveLength(PLANTILLAS[tipo]?.columnas.length ?? 0);
    },
  );

  it("tiene las mismas filas que la lista de la tarea en la bandeja, ordenadas por IDExp", async () => {
    const recuentos = await listas(bd);
    for (const tipo of [1, 2, 4, 5, 6]) {
      const { cuerpo } = await informe(tipo);
      const bandeja = await app.inject({
        method: "GET",
        url: `/api/expedientes?tarea=${tipo}&size=200`,
        headers: cookie,
      });
      const ids = cuerpo.filas.map((f) => Number(f[0]));
      expect(ids, `tipo ${tipo}`).toEqual([...ids].sort((a, b) => a - b));
      expect(ids).toHaveLength(recuentos[tipo - 1] ?? -1);
      expect(new Set(ids)).toEqual(
        new Set((bandeja.json() as { items: { id: number }[] }).items.map((x) => x.id)),
      );
    }
  });

  it.each([2, 3, 4, 6])(
    "tipo %i: cada celda coincide con la base (fechas dd/mm/aaaa, vacías en blanco)",
    async (tipo) => {
      const { cuerpo } = await informe(tipo);
      const esperado = await esperadas(tipo, "2026-12-14");
      expect(cuerpo.filas.length).toBeGreaterThan(0);
      expect(cuerpo.filas).toHaveLength(esperado.length);
      cuerpo.filas.forEach((fila, i) => {
        const e = esperado[i] ?? [];
        fila.forEach((celda, j) => {
          if (e[j] !== null) expect(celda, `tipo ${tipo} fila ${i} columna ${j}`).toBe(e[j]);
        });
      });
      for (const celda of cuerpo.filas.flat())
        expect(celda).not.toMatch(/\d{4}-\d{2}-\d{2}|null|undefined/);
    },
  );

  it("tipo 3: una fila por hito, no por expediente, con la descripción y los días del propio hito", async () => {
    const hitos = await sql<{ n: string; e: string }>`
      SELECT count(*) AS n, count(DISTINCT idexpediente) AS e FROM expedientes_legacy.tbexpedienteshitos
      WHERE fechahito >= '2026-12-14'::date AND fechahito < '2026-12-14'::date + 15`.execute(bd.db);
    const { cuerpo } = await informe(3);
    expect(cuerpo.filas).toHaveLength(Number(hitos.rows[0]?.n));
    // La lista de la tarea cuenta expedientes; el informe, hitos.
    expect(new Set(cuerpo.filas.map((f) => f[0])).size).toBe(Number(hitos.rows[0]?.e));
    for (const f of cuerpo.filas) {
      expect(f[10]).not.toBe("");
      expect(Number(f[12])).toBeGreaterThanOrEqual(0);
      expect(Number(f[12])).toBeLessThan(15);
    }
  });

  it("tipo 3: un expediente con dos hitos en la ventana da dos filas, por fecha", async () => {
    const { rows } = await sql<{ id: number }>`
      SELECT idexpediente AS id FROM expedientes_legacy.tbexpedienteshitos
      WHERE fechahito >= '2026-12-14'::date AND fechahito < '2026-12-14'::date + 15 LIMIT 1`.execute(
      bd.db,
    );
    const id = rows[0]?.id as number;
    const nuevo = await sql<{ idhitoexpediente: number }>`
      INSERT INTO expedientes_legacy.tbexpedienteshitos (idexpediente, descripcion, fechahito)
      VALUES (${id}, 'Hito añadido <b>en la prueba</b>', '2026-12-15') RETURNING idhitoexpediente`.execute(
      bd.db,
    );
    try {
      const { cuerpo } = await informe(3);
      const suyas = cuerpo.filas.filter((f) => f[0] === String(id));
      expect(suyas.length).toBeGreaterThanOrEqual(2);
      const fila = suyas.find((f) => f[10] === "Hito añadido <b>en la prueba</b>");
      expect(fila?.[11]).toBe("15/12/2026");
      expect(fila?.[12]).toBe("1");
      expect(suyas.map((f) => f[11])).toEqual([...suyas.map((f) => f[11])].sort(porFecha));
    } finally {
      await sql`DELETE FROM expedientes_legacy.tbexpedienteshitos
        WHERE idhitoexpediente = ${nuevo.rows[0]?.idhitoexpediente ?? 0}`.execute(bd.db);
    }
  });

  it("tipo 6: lista las ofertas sin resolución, no los adjudicados de TSOL", async () => {
    const { cuerpo } = await informe(6);
    const ofertas = await esperadas(6, "2026-12-14");
    expect(cuerpo.filas.map((f) => f[0])).toEqual(ofertas.map((f) => f[0]));
    expect(cuerpo.filas.length).toBeGreaterThan(0);
    const tsol = await informe(5);
    const idsTsol = new Set(tsol.cuerpo.filas.map((f) => f[0]));
    for (const f of cuerpo.filas) {
      expect(idsTsol.has(f[0] ?? "")).toBe(false);
      expect(f[6]).toMatch(/^\d{2}\/\d{2}\/\d{4}$/);
    }
  });

  it("el nemotécnico es el calculado: un basado de AM, el del padre con _CBnn y el ejército", async () => {
    const candidato = await sql<{ id: number; padre: number }>`
      SELECT e.idexpediente AS id, p.idexpediente AS padre
      FROM expedientes_legacy.tbexpedientes e
      JOIN expedientes_legacy.tbexpedientes p ON p.idexpediente = e.idexpedientepadre
      WHERE lower(e.esbasado) = 'sí' AND lower(p.esam) = 'sí' AND p.nemotecnico IS NOT NULL
        AND e.fechaoferta IS NOT NULL AND e.fechaperdida IS NULL AND e.fechadesestimada IS NULL
        AND e.fechaadjudicacion IS NULL AND e.fechaoferta < '2026-12-14'::date - 44
      LIMIT 1`.execute(bd.db);
    let id = candidato.rows[0]?.id;
    if (id === undefined) {
      const otro = await sql<{ id: number }>`
        SELECT e.idexpediente AS id FROM expedientes_legacy.tbexpedientes e
        JOIN expedientes_legacy.tbexpedientes p ON p.idexpediente = e.idexpedientepadre
        WHERE lower(e.esbasado) = 'sí' AND lower(p.esam) = 'sí' AND p.nemotecnico IS NOT NULL
        LIMIT 1`.execute(bd.db);
      id = otro.rows[0]?.id as number;
    }
    const antes = await sql<Record<string, unknown>>`
      SELECT fechaoferta, fechaperdida, fechadesestimada, fechaadjudicacion, ordinal, idejercito
      FROM expedientes_legacy.tbexpedientes WHERE idexpediente = ${id}`.execute(bd.db);
    const previo = antes.rows[0] as Record<string, unknown>;
    const ejercito = await sql<{ id: number; nombre: string }>`
      SELECT idejercito AS id, ejercito AS nombre FROM expedientes_legacy.tbejercitos
      WHERE ejercito <> 'N/A' ORDER BY idejercito LIMIT 1`.execute(bd.db);
    const ej = ejercito.rows[0] as { id: number; nombre: string };
    await sql`UPDATE expedientes_legacy.tbexpedientes
      SET fechaoferta = '2026-01-02', fechaperdida = NULL, fechadesestimada = NULL,
          fechaadjudicacion = NULL, ordinal = '3', idejercito = ${ej.id}
      WHERE idexpediente = ${id}`.execute(bd.db);
    try {
      const { cuerpo } = await informe(6);
      const fila = cuerpo.filas.find((f) => f[0] === String(id));
      const padre = await sql<{ nemotecnico: string }>`
        SELECT p.nemotecnico FROM expedientes_legacy.tbexpedientes p
        JOIN expedientes_legacy.tbexpedientes e ON e.idexpedientepadre = p.idexpediente
        WHERE e.idexpediente = ${id}`.execute(bd.db);
      expect(fila?.[2]).toBe(`${padre.rows[0]?.nemotecnico}_CB03_${ej.nombre}`);
    } finally {
      await sql`UPDATE expedientes_legacy.tbexpedientes
        SET fechaoferta = ${previo.fechaoferta as string | null},
            fechaperdida = ${previo.fechaperdida as string | null},
            fechadesestimada = ${previo.fechadesestimada as string | null},
            fechaadjudicacion = ${previo.fechaadjudicacion as string | null},
            ordinal = ${previo.ordinal as string | null},
            idejercito = ${previo.idejercito as number | null}
        WHERE idexpediente = ${id}`.execute(bd.db);
    }
  });

  it("tipo 1: Estado es el título calculado y nunca queda un texto sin sentido", async () => {
    const { cuerpo } = await informe(1);
    const titulos = new Set([
      "En fase de PreOferta",
      "En fase de Oferta",
      "Adjudicada",
      "En fase de Ejecución",
      "En Garantía",
      "Cerrado",
      "Desestimado",
      "Perdido",
      "NoAPlica",
      "Desconocido",
      "",
    ]);
    expect(cuerpo.filas.length).toBeGreaterThan(0);
    for (const f of cuerpo.filas) expect(titulos.has(f[9] ?? "?")).toBe(true);
  });

  it("con la lista vacía devuelve el título y las cabeceras sin filas", async () => {
    ahora = new Date("2030-01-01T09:00:00Z");
    const { res, cuerpo } = await informe(2, await sesionDe(app, TRAMITADORA));
    expect(res.statusCode).toBe(200);
    expect(cuerpo).toEqual({ tipo: 2, hoy: "2030-01-01", ...PLANTILLAS[2], filas: [] });
  });

  it("es de lectura: no cambia ninguna tabla", async () => {
    const huella = () =>
      sql<{ n: string }>`SELECT (SELECT count(*) FROM expedientes_legacy.tbexpedientes)
        + (SELECT count(*) FROM expedientes_legacy.tbexpedienteshitos) AS n`.execute(bd.db);
    const antes = await huella();
    for (const tipo of [1, 2, 3, 4, 5, 6]) await informe(tipo);
    expect(await huella()).toEqual(antes);
  });

  it("lo ve una persona técnica, y quien ve como otra persona recibe lo mismo", async () => {
    const base = (await informe(3)).cuerpo;
    const tecnica = await informe(3, await sesionDe(app, CONSULTA));
    expect(tecnica.res.statusCode).toBe(200);
    expect(tecnica.cuerpo).toEqual(base);

    const headers = await sesionDe(app, ADMIN1);
    const sujeto = await bd.db
      .selectFrom("expedientes.usuarios")
      .select("id")
      .where("email", "=", TRAMITADORA)
      .executeTakeFirstOrThrow();
    const inicio = await app.inject({
      method: "POST",
      url: "/api/suplantacion",
      headers,
      payload: { sujetoId: sujeto.id, motivo: "Incidencia: revisar su informe", minutos: 30 },
    });
    expect(inicio.statusCode).toBe(201);
    const comoOtra = await informe(3, headers);
    expect(comoOtra.res.statusCode).toBe(200);
    expect(comoOtra.cuerpo).toEqual(base);
  });
});

/**
 * Las fronteras de las ventanas con «hoy» = 2026-12-14: el fin de contrato y los hitos entran en
 * [hoy, hoy+15) (el último día es el 28) y una oferta sin resolver, a partir de 45 días (la del 30/10).
 */
describe("informe de la tarea: fronteras de las ventanas de aviso y de oferta", () => {
  const IDS = [9601, 9602, 9603, 9604, 9605, 9606, 9607, 9608, 9609];
  beforeAll(async () => {
    await sql`
      INSERT INTO expedientes_legacy.tbexpedientes
        (idexpediente, titulo, nemotecnico, codexp, codexplargo, esam, eslote, esbasado, esexpediente,
         estado, aplicaestado, agedysgenerico, fechaoferta, fechaperdida, fechafincontrato, garantiameses)
      VALUES
        (9601, 'Frontera fin hoy', 'FRN1', 'FR/01', 'FRN-0001', 'No', 'No', 'No', 'Sí', 'Ejecución', 'Sí', 'No', NULL, NULL, '2026-12-14', 12),
        (9602, 'Frontera fin hoy+14', 'FRN2', 'FR/02', 'FRN-0002', 'No', 'No', 'No', 'Sí', 'Ejecución', 'Sí', 'No', NULL, NULL, '2026-12-28', 0),
        (9603, 'Frontera fin hoy+15', 'FRN3', 'FR/03', 'FRN-0003', 'No', 'No', 'No', 'Sí', 'Ejecución', 'Sí', 'No', NULL, NULL, '2026-12-29', 12),
        (9604, 'Frontera fin ayer', 'FRN4', 'FR/04', 'FRN-0004', 'No', 'No', 'No', 'Sí', 'Ejecución', 'Sí', 'No', NULL, NULL, '2026-12-13', 12),
        (9605, 'Frontera acuerdo marco', 'FRN5', 'FR/05', 'FRN-0005', 'Sí', 'No', 'No', 'No', 'Ejecución', 'Sí', 'No', NULL, NULL, '2026-12-20', 12),
        (9606, 'Frontera hitos', 'FRN6', 'FR/06', 'FRN-0006', 'No', 'No', 'No', 'Sí', 'Oferta', 'Sí', 'No', NULL, NULL, NULL, NULL),
        (9607, 'Frontera oferta 45 días', 'FRN7', 'FR/07', 'FRN-0007', 'No', 'No', 'No', 'Sí', 'Oferta', 'Sí', 'No', '2026-10-30', NULL, NULL, NULL),
        (9608, 'Frontera oferta 44 días', 'FRN8', 'FR/08', 'FRN-0008', 'No', 'No', 'No', 'Sí', 'Oferta', 'Sí', 'No', '2026-10-31', NULL, NULL, NULL),
        (9609, 'Frontera oferta perdida', 'FRN9', 'FR/09', 'FRN-0009', 'No', 'No', 'No', 'Sí', 'Perdido', 'Sí', 'No', '2026-10-01', '2026-11-01', NULL, NULL)`.execute(
      bd.db,
    );
    await sql`
      INSERT INTO expedientes_legacy.tbexpedienteshitos (idexpediente, descripcion, fechahito)
      VALUES (9606, 'Hito de hoy', '2026-12-14'), (9606, 'Hito del día 28 A', '2026-12-28'),
             (9606, 'Hito del día 28 B', '2026-12-28'), (9606, 'Hito del día 29', '2026-12-29'),
             (9606, 'Hito de ayer', '2026-12-13')`.execute(bd.db);
  });
  afterAll(async () => {
    await sql`DELETE FROM expedientes_legacy.tbexpedienteshitos WHERE idexpediente = ANY(${IDS}::int[])`.execute(
      bd.db,
    );
    await sql`DELETE FROM expedientes_legacy.tbexpedientes WHERE idexpediente = ANY(${IDS}::int[])`.execute(
      bd.db,
    );
  });
  const propios = (filas: string[][], desde = 9601, hasta = 9609) =>
    filas.filter((f) => Number(f[0]) >= desde && Number(f[0]) <= hasta);

  it("tipo 2: entra el fin de hoy y el de hoy+14 (con «Días para el FIN» 0 y 14), no el de ayer, el de hoy+15 ni un acuerdo marco", async () => {
    const { cuerpo } = await informe(2);
    expect(propios(cuerpo.filas).map((f) => [f[0], f.at(-1)])).toEqual([
      ["9601", "0"],
      ["9602", "14"],
    ]);
    // Con 0 meses de garantía hay dato: «MESES GARANTÍA» «0» y no queda en blanco.
    expect(propios(cuerpo.filas).map((f) => f[9])).toEqual(["12", "0"]);
  });

  it("tipo 3: entran los hitos de hoy y de hoy+14 (el empate, por id), no el de hoy+15 ni el de ayer", async () => {
    const { cuerpo } = await informe(3);
    expect(propios(cuerpo.filas).map((f) => [f[10], f[11], f[12]])).toEqual([
      ["Hito de hoy", "14/12/2026", "0"],
      ["Hito del día 28 A", "28/12/2026", "14"],
      ["Hito del día 28 B", "28/12/2026", "14"],
    ]);
  });

  it("tipo 6: entra la oferta de hace 45 días, no la de hace 44 ni la que ya está perdida", async () => {
    const { cuerpo } = await informe(6);
    expect(propios(cuerpo.filas).map((f) => [f[0], f[6]])).toEqual([["9607", "30/10/2026"]]);
  });
});

/** `dd/mm/aaaa` → orden cronológico. */
function porFecha(a: string | undefined, b: string | undefined): number {
  const k = (x: string | undefined) => (x ?? "").split("/").reverse().join("");
  return k(a).localeCompare(k(b));
}
