import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type Kysely, sql } from "kysely";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Database } from "../../src/server/db.js";
import { calcularEstadoRiesgo } from "../../src/server/estado-riesgo.js";
import { migrarWeb } from "../../src/server/migrator.js";
import { sembrar } from "../../src/server/seed-datos.js";
import { repartir } from "../../src/server/seed-personas.js";
import { ESTRATEGIAS_MITIGACION } from "../../src/shared/riesgos-escritura.js";
import { type BdTemporal, crearBd, ejecutar, marcarComun } from "./pg.js";

const HOY = "2026-12-29";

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
        await sql`CREATE SCHEMA gestion_riesgos_legacy`.execute(bd.db);
        await sql`CREATE TABLE gestion_riesgos_legacy.tbproyectos (idproyecto integer)`.execute(
          bd.db,
        );
      },
      "no consta que la réplica",
    ],
    ...["0002_otras_aplicaciones_legacy", "0003_expedientes_cliente_rac_legacy"].map(
      (nombre): [string, boolean, (bd: BdTemporal) => Promise<unknown>, string] => [
        `si al registro de la réplica le falta ${nombre}`,
        true,
        (bd) =>
          sql`DELETE FROM gestionriesgos.kysely_migration_replica WHERE name = ${nombre}`.execute(
            bd.db,
          ),
        "no consta que la réplica",
      ],
    ),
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

  it("siembra expediente, proyecto, 2 ediciones, riesgos, planes PM/PC, acciones y biblioteca", async () => {
    const contar = async (tabla: string) => {
      const { rows } = await sql<{
        n: string;
      }>`SELECT count(*) AS n FROM ${sql.table(tabla)}`.execute(bd.db);
      return Number(rows[0]?.n ?? 0);
    };
    expect(await contar("expedientes_legacy.tbexpedientes")).toBe(1);
    expect(await contar("gestion_riesgos_legacy.tbproyectos")).toBe(1);
    expect(await contar("gestion_riesgos_legacy.tbproyectosediciones")).toBe(2);
    expect(await contar("gestion_riesgos_legacy.tbriesgos")).toBe(5);
    expect(await contar("gestion_riesgos_legacy.tbriesgosplanmitigacionppal")).toBe(2);
    expect(await contar("gestion_riesgos_legacy.tbriesgosplanmitigaciondetalle")).toBe(3);
    expect(await contar("gestion_riesgos_legacy.tbriesgosplancontingenciappal")).toBe(1);
    expect(await contar("gestion_riesgos_legacy.tbriesgosplancontingenciadetalle")).toBe(2);
    expect(await contar("gestion_riesgos_legacy.tbbibliotecariesgos")).toBe(3);
  });

  it("siembra el órgano de contratación, los RAC y la fecha de firma como los guarda el origen", async () => {
    const { rows } = await sql`
      SELECT o.organocontratacion, c.correo, p.cliente, p.correorac, p.fechafirmacontrato
      FROM expedientes_legacy.tbexpedientes e
      JOIN expedientes_legacy.tborganoscontratacion o USING (idorganocontratacion)
      JOIN expedientes_legacy.tbexpedientesracs r USING (idexpediente)
      JOIN expedientes_legacy.tbracs c USING (idrac)
      JOIN gestion_riesgos_legacy.tbproyectos p USING (idexpediente)
      ORDER BY idrac`.execute(bd.db);
    const proyecto = {
      organocontratacion: "Organismo Prueba",
      cliente: "Organismo Prueba",
      correorac: "prueba-rac1@empresa.test;prueba-rac2@empresa.test",
      fechafirmacontrato: "12/06/2026",
    };
    expect(rows).toEqual([
      { ...proyecto, correo: "prueba-rac1@empresa.test" },
      { ...proyecto, correo: "prueba-rac2@empresa.test" },
    ]);
  });

  it("cada riesgo lleva el estado que le corresponde y un valor de los catálogos", async () => {
    const db = bd.db as Kysely<Database>;
    const riesgos = await db
      .selectFrom("gestion_riesgos_legacy.tbriesgos")
      .selectAll()
      .orderBy("idriesgo")
      .execute();
    const acciones = await db
      .selectFrom("gestion_riesgos_legacy.tbriesgosplanmitigacionppal as p")
      .innerJoin(
        "gestion_riesgos_legacy.tbriesgosplanmitigaciondetalle as d",
        "d.idmitigacion",
        "p.idmitigacion",
      )
      .select(["p.idriesgo", "d.fechainicio", "d.fechafinprevista", "d.fechafinreal"])
      .execute();
    // Each seeded risk has at most one mitigation plan.
    const calculados = riesgos.map((r) =>
      calcularEstadoRiesgo(r, [acciones.filter((a) => a.idriesgo === r.idriesgo)]),
    );
    expect(riesgos.map((r) => r.estado)).toEqual(calculados);
    const valores = async (tabla: string) =>
      (
        await sql<{ valores: string }>`SELECT valores FROM ${sql.table(tabla)}`.execute(db)
      ).rows.map((f) => f.valores);
    expect(await valores("gestion_riesgos_legacy.tbvaloresposiblesestadoriesgo")).toEqual(
      expect.arrayContaining(calculados),
    );
    expect(ESTRATEGIAS_MITIGACION.map((e) => e.valor)).toEqual(
      expect.arrayContaining(riesgos.flatMap((r) => r.mitigacion ?? [])),
    );
  });

  it("las secuencias de identidad quedan sincronizadas para futuras altas", async () => {
    const { rows } = await sql<{ idproyecto: number }>`
      INSERT INTO gestion_riesgos_legacy.tbproyectos (proyecto, nombreproyecto)
      VALUES ('EXP-PRUEBA-ALTA', 'Proyecto Prueba Alta')
      RETURNING idproyecto`.execute(bd.db);
    expect(rows[0]?.idproyecto).toBeGreaterThan(1);
    await sql`DELETE FROM gestion_riesgos_legacy.tbproyectos WHERE idproyecto = ${rows[0]?.idproyecto}`.execute(
      bd.db,
    );
  });
});

it("db:seed es idempotente al repetirse", async () => {
  const bd = await crearBd(true);
  try {
    expect(ejecutar(bd, "seed.ts")).toMatchObject({
      status: 0,
      stdout: "Semilla inventada lista.\n",
    });
    const antes = await volcado(bd);
    expect(antes["gestion_riesgos_legacy.tbproyectos"]).not.toEqual([]);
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

  it("asigna los datos a esas personas y repetirla con otra solo añade a esa persona", async () => {
    const bd = await crearBd(true);
    try {
      await sembrar(bd.db, HOY, repartir(LISTA));
      const { rows } = await sql`
        SELECT elaborado, nombreusuariocalidad FROM gestion_riesgos_legacy.tbproyectos`.execute(
        bd.db,
      );
      expect(rows).toEqual([
        { elaborado: "Persona Prueba07", nombreusuariocalidad: "Persona Prueba12" },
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

  it("se niega si hay proyectos que no puso la semilla y no escribe nada", async () => {
    const bd = await crearBd(true);
    try {
      await sql`INSERT INTO gestion_riesgos_legacy.tbproyectos (idproyecto, proyecto)
        VALUES (500, 'EXP-AJENO-01')`.execute(bd.db);
      const antes = await volcado(bd);
      await expect(sembrar(bd.db, HOY)).rejects.toThrow("que no ha puesto la semilla");
      expect(await volcado(bd)).toEqual(antes);
    } finally {
      await bd.cerrar();
    }
  });

  it("db:seed --personas lee el fichero con BOM y rechaza listas no válidas", async () => {
    const bd = await crearBd(true);
    const carpeta = mkdtempSync(join(tmpdir(), "gr-personas-"));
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
