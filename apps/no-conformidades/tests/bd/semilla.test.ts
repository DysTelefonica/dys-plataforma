import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { sql } from "kysely";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { migrarWeb } from "../../src/server/migrator.js";
import { sembrar } from "../../src/server/seed-datos.js";
import { repartir } from "../../src/server/seed-personas.js";
import { type BdTemporal, crearBd, ejecutar, marcarComun } from "./pg.js";

const HOY = "2026-03-15";

/** Todas las filas de todas las tablas de la base, por tabla. */
async function volcado({ db }: BdTemporal): Promise<Record<string, string[]>> {
  const { rows: tablas } = await sql<{ tabla: string }>`
    SELECT schemaname || '.' || tablename AS tabla FROM pg_tables
    WHERE schemaname NOT IN ('pg_catalog', 'information_schema') ORDER BY 1`.execute(db);
  const filas: Record<string, string[]> = {};
  for (const { tabla } of tablas) {
    const { rows } = await sql<{ fila: string }>`
      SELECT to_jsonb(t)::text AS fila FROM ${sql.table(tabla)} t ORDER BY 1`.execute(db);
    filas[tabla] = rows.map((r) => r.fila);
  }
  return filas;
}

describe("se niega y no escribe nada", () => {
  it.each<[string, boolean, (bd: BdTemporal) => Promise<unknown>, string]>([
    ["en una base marcada como común", true, marcarComun, "marca de base común"],
    [
      "en una base solo con el esquema propio",
      false,
      (bd) => migrarWeb(bd.db),
      "no consta que la réplica",
    ],
    [
      "si las tablas legacy no las creó la réplica, aunque estén vacías",
      false,
      async (bd) => {
        await migrarWeb(bd.db);
        await sql`CREATE SCHEMA noconformidades_legacy`.execute(bd.db);
        await sql`CREATE TABLE noconformidades_legacy.tbnoconformidades (idnoconformidad integer)`.execute(
          bd.db,
        );
      },
      "no consta que la réplica",
    ],
    [
      "si al registro de la réplica le falta una migración",
      true,
      (bd) =>
        sql`DELETE FROM noconformidades.kysely_migration_replica
            WHERE name = '0002_otras_aplicaciones_legacy'`.execute(bd.db),
      "no consta que la réplica",
    ],
  ])("%s", async (_caso, conReplica, preparar, motivo) => {
    const bd = await crearBd(conReplica);
    try {
      await preparar(bd);
      const antes = await volcado(bd);
      const { status, stdout, stderr } = ejecutar(bd, "seed.ts");
      expect([status, stdout]).toEqual([1, ""]);
      expect(stderr).toContain(motivo);
      expect(await volcado(bd)).toEqual(antes);
    } finally {
      await bd.cerrar();
    }
  });
});

describe("en una réplica recién creada", () => {
  let bd: BdTemporal;
  beforeAll(async () => {
    bd = await crearBd(true);
    await sembrar(bd.db, HOY);
  });
  afterAll(() => bd.cerrar());

  it("guarda cada estado como lo calcularía el Access en esa fecha, y están los diez", async () => {
    // El árbol de decisión del Access (NCProyecto.cls:474, modNCAuditoriaEstados.bas:115), escrito aparte.
    const { rows } = await sql<{ origen: string; id: number; estado: string; calculado: string }>`
      WITH nc AS (
        SELECT 'proyecto' AS origen, idnoconformidad AS id, estado, borrado, 'Sí' AS requiereac,
               requierecontroleficacia AS requierece, controleficacia, fechacontroleficacia,
               fechaprevistacontroleficacia, conformecontroleficacia
        FROM noconformidades_legacy.tbnoconformidades
        UNION ALL
        SELECT 'auditoria', id, estado, borrado, requiereaccioncorrectiva, requierecontroleficacia,
               controleficacia, fechacontroleficacia, fechaprevistacontroleficacia, conformecontroleficacia
        FROM noconformidades_legacy.tbnoconformidadesauditoria
      ), tareas AS (
        SELECT 'proyecto' AS origen, c.idnoconformidad AS id, a.idaccionrealizada, a.fechainicio,
               a.fechafinprevista, a.fechafinreal
        FROM noconformidades_legacy.tbncaccioncorrectivas c
        LEFT JOIN noconformidades_legacy.tbncaccionesrealizadas a USING (idaccioncorrectiva)
        UNION ALL
        SELECT 'auditoria', c.id, a.idaccionrealizada, a.fechainicio, a.fechafinprevista, a.fechafinreal
        FROM noconformidades_legacy.tbncauditoriaaccioncorrectivas c
        LEFT JOIN noconformidades_legacy.tbncauditoriaaccionesrealizadas a USING (idaccioncorrectiva)
      ), hechos AS (
        SELECT origen, id, bool_or(idaccionrealizada IS NULL) AS sintareas,
               count(fechainicio) AS coninicio,
               count(idaccionrealizada) FILTER (WHERE fechafinreal IS NULL) AS abiertas,
               count(*) FILTER (WHERE fechafinreal IS NULL AND fechafinprevista < ${HOY}::date) AS vencidas
        FROM tareas GROUP BY origen, id
      )
      SELECT nc.origen, nc.id, nc.estado, CASE
        WHEN borrado = -1 THEN 'BORRADA'
        WHEN requiereac = 'No' THEN 'Cerrada'
        WHEN h.id IS NULL THEN 'REGISTRADA'
        WHEN sintareas THEN 'ACSSINTAREAS'
        WHEN coninicio = 0 THEN 'PLANIFICADA'
        WHEN vencidas > 0 THEN 'ENEJECUCIONFUERADEPLAZO'
        WHEN abiertas > 0 THEN 'ENEJECUCION'
        WHEN requierece <> 'Sí' THEN 'Cerrada'
        WHEN controleficacia IS NULL THEN 'CERRADAPTECE'
        WHEN fechacontroleficacia IS NULL AND fechaprevistacontroleficacia < ${HOY}::date
          THEN 'CERRADAPTECECADUCADA'
        WHEN fechacontroleficacia IS NULL THEN 'CERRADAPTECE'
        WHEN conformecontroleficacia = 'No' THEN 'CERRADACENOCONFORME'
        ELSE 'Cerrada' END AS calculado
      FROM nc LEFT JOIN hechos h USING (origen, id)`.execute(bd.db);
    expect(rows.filter((r) => r.estado !== r.calculado)).toEqual([]);
    const estados = rows.filter((r) => r.origen === "proyecto").map((r) => r.estado);
    expect([...new Set(estados)].sort()).toEqual([
      "ACSSINTAREAS",
      "BORRADA",
      "CERRADACENOCONFORME",
      "CERRADAPTECE",
      "CERRADAPTECECADUCADA",
      "Cerrada",
      "ENEJECUCION",
      "ENEJECUCIONFUERADEPLAZO",
      "PLANIFICADA",
      "REGISTRADA",
    ]);
  });

  it("tiene fin previsto y control de eficacia previsto para ayer, hoy y mañana", async () => {
    const { rows } = await sql<{ dias: number; tarea: string; control: string }>`
      SELECT d AS dias,
        (SELECT min(n.estado) FROM noconformidades_legacy.tbnoconformidades n
         JOIN noconformidades_legacy.tbncaccioncorrectivas USING (idnoconformidad)
         JOIN noconformidades_legacy.tbncaccionesrealizadas a USING (idaccioncorrectiva)
         WHERE n.borrado = 0 AND a.fechafinreal IS NULL AND a.fechafinprevista = ${HOY}::date + d) AS tarea,
        (SELECT min(estado) FROM noconformidades_legacy.tbnoconformidades
         WHERE fechacontroleficacia IS NULL
           AND fechaprevistacontroleficacia = ${HOY}::date + d) AS control
      FROM generate_series(-1, 1) AS d ORDER BY d`.execute(bd.db);
    expect(rows).toEqual([
      { dias: -1, tarea: "ENEJECUCIONFUERADEPLAZO", control: "CERRADAPTECECADUCADA" },
      { dias: 0, tarea: "ENEJECUCION", control: "CERRADAPTECE" },
      { dias: 1, tarea: "ENEJECUCION", control: "CERRADAPTECE" },
    ]);
  });

  it("cada NC de proyecto casa con su expediente, su técnico, su responsable de Calidad y sus riesgos", async () => {
    const { rows } = await sql`
      SELECT n.codigonoconformidad FROM noconformidades_legacy.tbnoconformidades n
      LEFT JOIN expedientes_legacy.tbexpedientes e USING (idexpediente)
      LEFT JOIN lanzadera_legacy.tbusuariosaplicaciones c ON c.id = e.idresponsablecalidad
      LEFT JOIN lanzadera_legacy.tbusuariosaplicaciones t ON t.usuariored = n.responsabletelefonica
      WHERE t.id IS NULL
         OR (n.codexp, n.nemotecnico, n.responsablecalidad)
            IS DISTINCT FROM (e.codexp, e.nemotecnico, c.nombre)
         OR n.juridicaexp IS DISTINCT FROM (
              SELECT string_agg(j.juridica, '|' ORDER BY ej.idexpedientejuridica)
              FROM expedientes_legacy.tbexpedientesjuridicas ej
              JOIN expedientes_legacy.tbjuridicas j USING (idjuridica)
              WHERE ej.idexpediente = n.idexpediente)
         OR n.codigoriesgo IS DISTINCT FROM (
              SELECT string_agg(r.codigoriesgo, '|' ORDER BY rn.id)
              FROM gestion_riesgos_legacy.tbriesgosnc rn
              JOIN gestion_riesgos_legacy.tbriesgos r USING (idriesgo)
              WHERE rn.idnc = n.idnoconformidad)`.execute(bd.db);
    expect(rows).toEqual([]);
  });

  it("repetirla otro día no cambia ninguna fila, tampoco la que cambió una persona", async () => {
    await sql`UPDATE noconformidades_legacy.tbnoconformidades
      SET notas = 'Cambiada por una persona' WHERE idnoconformidad = 4`.execute(bd.db);
    const antes = await volcado(bd);
    await sembrar(bd.db, "2026-04-20");
    expect(await volcado(bd)).toEqual(antes);
  });
});

it("db:seed siembra, y repetirlo no cambia nada", async () => {
  const bd = await crearBd(true);
  try {
    expect(ejecutar(bd, "seed.ts")).toMatchObject({
      status: 0,
      stdout: "Semilla inventada lista.\n",
    });
    const antes = await volcado(bd);
    expect(antes["noconformidades_legacy.tbnoconformidades"]).not.toEqual([]);
    expect(ejecutar(bd, "seed.ts").status).toBe(0);
    expect(await volcado(bd)).toEqual(antes);
  } finally {
    await bd.cerrar();
  }
});

describe("con la lista de personas de la Lanzadera", () => {
  const LISTA = [
    { id: 12, nombre: "Persona Prueba12", papel: "calidad" },
    { id: 7, nombre: "Persona Prueba07", papel: "tecnico" },
    { id: 30, nombre: "Persona Prueba30", papel: "administrador" },
  ];

  it("todo es de ellas, y repetirla con otra más solo añade a esa persona", async () => {
    const bd = await crearBd(true);
    try {
      await sembrar(bd.db, HOY, repartir(LISTA));
      const { rows } = await sql`
        SELECT DISTINCT n.responsablecalidad, n.responsabletelefonica, a.responsableimplantacion
        FROM noconformidades_legacy.tbnoconformidades n
        CROSS JOIN noconformidades_legacy.tbnoconformidadesauditoria a`.execute(bd.db);
      expect(rows).toEqual([
        {
          responsablecalidad: "Persona Prueba12",
          responsabletelefonica: "lanzadera7",
          responsableimplantacion: "Persona Prueba12",
        },
      ]);
      const personas = async () =>
        (
          await sql<{ id: number }>`SELECT id FROM lanzadera_legacy.tbusuariosaplicaciones
            ORDER BY id`.execute(bd.db)
        ).rows.map((f) => f.id);
      expect(await personas()).toEqual([7, 12, 30]);
      await sembrar(
        bd.db,
        HOY,
        repartir([...LISTA, { id: 31, nombre: "Persona Prueba31", papel: "tecnico" }]),
      );
      expect(await personas()).toEqual([7, 12, 30, 31]);
    } finally {
      await bd.cerrar();
    }
  });

  it("repetirla cuando ya se ha usado la web solo añade personas: ni cambia ni devuelve nada", async () => {
    const bd = await crearBd(true);
    try {
      await sembrar(bd.db, HOY, repartir(LISTA));
      // Lo que se hace en la web: un alta, un cambio, otro tipo en una de auditoría, que le cambia el número, y borrados.
      for (const orden of [
        `INSERT INTO noconformidades_legacy.tbnoconformidades (codigonoconformidad, expediente)
          VALUES ('NC0999', '')`,
        "UPDATE noconformidades_legacy.tbnoconformidades SET notas = 'De una persona' WHERE idnoconformidad = 4",
        "UPDATE noconformidades_legacy.tbnoconformidadesauditoria SET numero = '77' WHERE id = 1",
        "DELETE FROM noconformidades_legacy.tbncaccionesrealizadas WHERE idaccionrealizada = 411",
        "DELETE FROM noconformidades_legacy.tbncdocumentos",
      ]) {
        await sql.raw(orden).execute(bd.db);
      }
      const antes = await volcado(bd);
      const nueva = { id: 31, nombre: "Persona Prueba31", papel: "tecnico" };
      await sembrar(bd.db, "2026-04-20", repartir([...LISTA, nueva]));
      const despues = await volcado(bd);
      const cambian = Object.keys(antes).filter((t) => `${antes[t]}` !== `${despues[t]}`);
      expect(cambian).toEqual([
        "lanzadera_legacy.tbusuariosaplicaciones",
        "lanzadera_legacy.tbusuariosaplicacionespermisos",
      ]);
      for (const tabla of cambian) {
        expect(despues[tabla]).toHaveLength((antes[tabla]?.length ?? 0) + 1);
        expect(despues[tabla]).toEqual(expect.arrayContaining(antes[tabla] ?? []));
      }
    } finally {
      await bd.cerrar();
    }
  });

  it("se niega si hay no conformidades que no puso ella, y no escribe nada", async () => {
    const bd = await crearBd(true);
    try {
      await sql`INSERT INTO noconformidades_legacy.tbnoconformidades
        (idnoconformidad, codigonoconformidad, expediente) VALUES (500, 'NC0500', '')`.execute(
        bd.db,
      );
      const antes = await volcado(bd);
      await expect(sembrar(bd.db, HOY)).rejects.toThrow("que no ha puesto la semilla");
      expect(await volcado(bd)).toEqual(antes);
    } finally {
      await bd.cerrar();
    }
  });

  it("db:seed --personas lee el fichero, aunque lleve la marca de Windows, y dice por qué no vale", async () => {
    const bd = await crearBd(true);
    const carpeta = mkdtempSync(join(tmpdir(), "nc-personas-"));
    const fichero = join(carpeta, "personas.json");
    try {
      writeFileSync(fichero, `\uFEFF${JSON.stringify(LISTA)}`);
      expect(ejecutar(bd, "seed.ts", "--personas", fichero)).toMatchObject({
        status: 0,
        stdout: "Semilla inventada lista.\n",
      });
      writeFileSync(fichero, "[]");
      const { status, stdout, stderr } = ejecutar(bd, "seed.ts", "--personas", fichero);
      expect(status).toBe(1);
      expect(stdout + stderr).toContain("La lista de personas no es válida");
      expect(ejecutar(bd, "seed.ts", "--personas", join(carpeta, "no-esta")).status).toBe(1);
    } finally {
      rmSync(carpeta, { recursive: true });
      await bd.cerrar();
    }
  });
});
