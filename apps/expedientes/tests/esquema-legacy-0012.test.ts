import { sql } from "kysely";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { ajustarIdentidades } from "../src/server/identidades.js";
import { down as bajar0012 } from "../src/server/migrations/replica/0012_alinear_replica_ensayo_2.js";
import { crearMigratorReplica } from "../src/server/migrator.js";
import { type BdTemporal, crearBd } from "./pg.js";

const ESQUEMA = "expedientes_legacy";

describe("migración 0012: down() y up()", () => {
  const forma = async (bd: BdTemporal) =>
    (
      await sql<{ unicos: number; identidades: number; e2e: number }>`
        SELECT
          (SELECT count(*)::int FROM pg_indexes WHERE schemaname = 'expedientes_legacy'
             AND indexname = 'tbcpv_cpv_ci') AS unicos,
          (SELECT count(*)::int FROM information_schema.columns
             WHERE table_schema = 'expedientes_legacy' AND table_name = 'tbestados'
               AND is_identity = 'YES') AS identidades,
          (SELECT count(*)::int FROM information_schema.columns
             WHERE table_schema = 'expedientes_legacy' AND table_name = 'tbexpedientesconentidades'
               AND column_name IN ('enlazadoe2e', 'ordinale2e')) AS e2e`.execute(bd.db)
    ).rows[0];

  it("down() restaura la forma de 0011 (con identidades) y up() vuelve a alinearla", async () => {
    const bd = await crearBd(false);
    try {
      const migrator = crearMigratorReplica(bd.db);
      expect((await migrator.migrateTo("0012_alinear_replica_ensayo_2")).error).toBeUndefined();
      expect(await forma(bd)).toEqual({ unicos: 1, identidades: 0, e2e: 2 });

      const bajada = await migrator.migrateDown();
      expect(bajada.error).toBeUndefined();
      expect(bajada.results?.[0]).toMatchObject({
        migrationName: "0012_alinear_replica_ensayo_2",
        status: "Success",
      });
      expect(await forma(bd)).toEqual({ unicos: 0, identidades: 1, e2e: 0 });
      // La identidad vuelve: el alta sin id funciona de nuevo.
      await sql`INSERT INTO expedientes_legacy.tbestados (estado) VALUES ('Vuelve')`.execute(bd.db);

      expect((await migrator.migrateTo("0012_alinear_replica_ensayo_2")).error).toBeUndefined();
      expect(await forma(bd)).toEqual({ unicos: 1, identidades: 0, e2e: 2 });
    } finally {
      await bd.cerrar();
    }
  }, 60_000);
});

describe("migración 0012: segunda alineación con el ensayo", () => {
  let bd: BdTemporal;
  beforeAll(async () => {
    bd = await crearBd();
  });
  afterAll(async () => {
    await bd?.cerrar();
  });

  it("down() se niega fuera de tests sin ALLOW_LEGACY_DOWN y no toca nada", async () => {
    const entorno = process.env.NODE_ENV;
    const permiso = process.env.ALLOW_LEGACY_DOWN;
    process.env.NODE_ENV = "production";
    delete process.env.ALLOW_LEGACY_DOWN;
    try {
      await expect(bajar0012(bd.db as unknown as Parameters<typeof bajar0012>[0])).rejects.toThrow(
        /ALLOW_LEGACY_DOWN/,
      );
    } finally {
      if (entorno === undefined) delete process.env.NODE_ENV;
      else process.env.NODE_ENV = entorno;
      if (permiso !== undefined) process.env.ALLOW_LEGACY_DOWN = permiso;
    }
    const r = await sql<{ n: string }>`
      SELECT count(*)::text AS n FROM pg_indexes
      WHERE schemaname = ${ESQUEMA} AND indexname = 'tbcpv_cpv_ci'`.execute(bd.db);
    expect(r.rows[0]?.n).toBe("1");
  });

  it("crea los 30 índices únicos del ensayo con sus nombres literales", async () => {
    const e = `ON ${ESQUEMA}`;
    const esperados: Record<string, string> = {
      tbcomerciales_comercial: `${e}.tbcomerciales USING btree (comercial)`,
      tbcomerciales_comercial_ci: `${e}.tbcomerciales USING btree (lower((comercial)::text))`,
      tbcpv_cpv: `${e}.tbcpv USING btree (cpv)`,
      tbcpv_cpv_ci: `${e}.tbcpv USING btree (lower((cpv)::text))`,
      tbejercitos_ejercito: `${e}.tbejercitos USING btree (ejercito)`,
      tbejercitos_ejercito_ci: `${e}.tbejercitos USING btree (lower((ejercito)::text))`,
      tbestados_juridica: `${e}.tbestados USING btree (estado)`,
      tbestados_juridica_ci: `${e}.tbestados USING btree (lower((estado)::text))`,
      tbexpedientesanualidades_secundario: `${e}.tbexpedientesanualidades USING btree (idexpediente, "año")`,
      tbexpedientescomerciales_sec: `${e}.tbexpedientescomerciales USING btree (idcomercial, idexpediente)`,
      tbexpedientescpvs_sec: `${e}.tbexpedientescpvs USING btree (idcpv, idexpediente)`,
      tbexpedientesjuridicas_sec: `${e}.tbexpedientesjuridicas USING btree (idexpediente, idjuridica)`,
      tbexpedientespecal_sec: `${e}.tbexpedientespecal USING btree (idexpediente, idpecal)`,
      tbexpedientesracs_sec: `${e}.tbexpedientesracs USING btree (idexpediente, idrac)`,
      tbgradosclasificacion_gradoclasificacion: `${e}.tbgradosclasificacion USING btree (gradoclasificacion)`,
      tbgradosclasificacion_gradoclasificacion_ci: `${e}.tbgradosclasificacion USING btree (lower((gradoclasificacion)::text))`,
      tbjuridicas_juridica: `${e}.tbjuridicas USING btree (juridica)`,
      tbjuridicas_juridica_ci: `${e}.tbjuridicas USING btree (lower((juridica)::text))`,
      tblugaresejecucion_lugarejecucion: `${e}.tblugaresejecucion USING btree (lugarejecucion)`,
      tblugaresejecucion_lugarejecucion_ci: `${e}.tblugaresejecucion USING btree (lower(lugarejecucion))`,
      tboficinasprograma_oficinadeprograma: `${e}.tboficinasprograma USING btree (oficinaprograma)`,
      tboficinasprograma_oficinadeprograma_ci: `${e}.tboficinasprograma USING btree (lower((oficinaprograma)::text))`,
      tborganoscontratacion_organocontratacion: `${e}.tborganoscontratacion USING btree (organocontratacion)`,
      tborganoscontratacion_organocontratacion_ci: `${e}.tborganoscontratacion USING btree (lower((organocontratacion)::text))`,
      tbpecal_pecal: `${e}.tbpecal USING btree (pecal)`,
      tbpecal_pecal_ci: `${e}.tbpecal USING btree (lower((pecal)::text))`,
      tbracs_pecal: `${e}.tbracs USING btree (rac)`,
      tbracs_pecal_ci: `${e}.tbracs USING btree (lower((rac)::text))`,
      tbsuministradores_cif: `${e}.tbsuministradores USING btree (cif)`,
      tbsuministradores_cif_ci: `${e}.tbsuministradores USING btree (lower((cif)::text))`,
    };
    const r = await sql<{ n: string; d: string }>`
      SELECT indexname AS n, indexdef AS d FROM pg_indexes
      WHERE schemaname = ${ESQUEMA} AND indexname IN (${sql.join(Object.keys(esperados))})`.execute(
      bd.db,
    );
    expect(Object.keys(esperados)).toHaveLength(30);
    expect(Object.fromEntries(r.rows.map((f) => [f.n, f.d]))).toEqual(
      Object.fromEntries(
        Object.entries(esperados).map(([n, d]) => [n, `CREATE UNIQUE INDEX ${n} ${d}`]),
      ),
    );
  });

  it("los catálogos rechazan duplicados, también si solo difieren en mayúsculas", async () => {
    await sql`INSERT INTO expedientes_legacy.tbsuministradores (cif) VALUES ('Z11111111')`.execute(
      bd.db,
    );
    await expect(
      sql`INSERT INTO expedientes_legacy.tbsuministradores (cif) VALUES ('z11111111')`.execute(
        bd.db,
      ),
    ).rejects.toMatchObject({ code: "23505", constraint: "tbsuministradores_cif_ci" });
    await expect(
      sql`INSERT INTO expedientes_legacy.tbcomerciales (comercial) VALUES ('Persona 1'), ('Persona 1')`.execute(
        bd.db,
      ),
    ).rejects.toMatchObject({
      code: "23505",
      constraint: expect.stringMatching(/^tbcomerciales_comercial/),
    });
    await expect(
      sql`INSERT INTO expedientes_legacy.tbracs (rac) VALUES ('Persona 1'), ('PERSONA 1')`.execute(
        bd.db,
      ),
    ).rejects.toMatchObject({ code: "23505", constraint: "tbracs_pecal_ci" });
    // Nada de lo rechazado ha quedado guardado.
    const n = await sql<{ n: string }>`
      SELECT (SELECT count(*) FROM expedientes_legacy.tbcomerciales)
           + (SELECT count(*) FROM expedientes_legacy.tbracs) AS n`.execute(bd.db);
    expect(n.rows[0]?.n).toBe("0");
  });

  it("no se repite el par (expediente, entidad) en las relaciones", async () => {
    const [e] = (
      await sql<{ id: number }>`
        INSERT INTO expedientes_legacy.tbexpedientes DEFAULT VALUES RETURNING idexpediente AS id`.execute(
        bd.db,
      )
    ).rows;
    let sigId = 100;
    const pares: [string, string, string][] = [
      ["tbexpedientescomerciales", "idcomercial", "tbexpedientescomerciales_sec"],
      ["tbexpedientescpvs", "idcpv", "tbexpedientescpvs_sec"],
      ["tbexpedientespecal", "idpecal", "tbexpedientespecal_sec"],
      ["tbexpedientesracs", "idrac", "tbexpedientesracs_sec"],
      ["tbexpedientesjuridicas", "idjuridica", "tbexpedientesjuridicas_sec"],
    ];
    for (const [tabla, col, indice] of pares) {
      // tbexpedientesjuridicas no tiene identidad: el alta da su propio id.
      const propio = tabla === "tbexpedientesjuridicas";
      const insertar = () =>
        sql
          .raw(
            `INSERT INTO ${ESQUEMA}.${tabla} (idexpediente, ${col}${propio ? ", idexpedientejuridica" : ""})
             VALUES (${e?.id}, 7${propio ? `, ${++sigId}` : ""})`,
          )
          .execute(bd.db);
      await insertar();
      await expect(insertar(), tabla).rejects.toMatchObject({ code: "23505", constraint: indice });
    }
    const insertarAnio = () =>
      sql`INSERT INTO expedientes_legacy.tbexpedientesanualidades (idexpediente, "año") VALUES (${e?.id}, 2026)`.execute(
        bd.db,
      );
    await insertarAnio();
    await expect(insertarAnio()).rejects.toMatchObject({
      code: "23505",
      constraint: "tbexpedientesanualidades_secundario",
    });
  });

  it("campos requeridos NOT NULL y lugarejecucion nula", async () => {
    const r = await sql<{ t: string; c: string; nulo: string }>`
      SELECT table_name AS t, column_name AS c, is_nullable AS nulo FROM information_schema.columns
      WHERE table_schema = ${ESQUEMA} AND (
        (table_name = 'tbexpedientescomerciales' AND column_name = 'idcomercial') OR
        (table_name = 'tbexpedientescpvs' AND column_name IN ('idcpv', 'idexpediente')) OR
        (table_name = 'tbexpedienteslugaresejecucion'
           AND column_name IN ('idexpediente', 'idlugarejecucion')) OR
        (table_name = 'tbexpedientespecal' AND column_name IN ('idexpediente', 'idpecal')) OR
        (table_name = 'tbexpedientesracs' AND column_name IN ('idexpediente', 'idrac')) OR
        (table_name = 'tblugaresejecucion' AND column_name = 'lugarejecucion'))
      ORDER BY 1, 2`.execute(bd.db);
    expect(r.rows.map((f) => `${f.t}.${f.c}=${f.nulo}`)).toEqual([
      "tbexpedientescomerciales.idcomercial=NO",
      "tbexpedientescpvs.idcpv=NO",
      "tbexpedientescpvs.idexpediente=NO",
      "tbexpedienteslugaresejecucion.idexpediente=NO",
      "tbexpedienteslugaresejecucion.idlugarejecucion=NO",
      "tbexpedientespecal.idexpediente=NO",
      "tbexpedientespecal.idpecal=NO",
      "tbexpedientesracs.idexpediente=NO",
      "tbexpedientesracs.idrac=NO",
      "tblugaresejecucion.lugarejecucion=YES",
    ]);
    await expect(
      sql`INSERT INTO expedientes_legacy.tbexpedientescpvs (idcpv) VALUES (1)`.execute(bd.db),
    ).rejects.toMatchObject({ code: "23502" });
    // Varios lugares sin nombre conviven (los nulos no chocan en un índice único).
    await sql`INSERT INTO expedientes_legacy.tblugaresejecucion (lugarejecucion) VALUES (NULL), (NULL)`.execute(
      bd.db,
    );
  });

  it("sin identidad ni secuencia en las cuatro tablas: el id lo da quien inserta", async () => {
    const c = await sql<{ t: string; c: string; id: string; nulo: string; d: string | null }>`
      SELECT table_name AS t, column_name AS c, is_identity AS id, is_nullable AS nulo,
             column_default AS d
      FROM information_schema.columns WHERE table_schema = ${ESQUEMA}
        AND (table_name, column_name) IN (
          ('tbestados', 'idestado'), ('tbjuridicas', 'idjuridica'),
          ('tbresponsablesporrol', 'idresponsableporrol'),
          ('tbexpedientesjuridicas', 'idexpedientejuridica')) ORDER BY 1`.execute(bd.db);
    expect(c.rows).toEqual([
      { t: "tbestados", c: "idestado", id: "NO", nulo: "NO", d: null },
      { t: "tbexpedientesjuridicas", c: "idexpedientejuridica", id: "NO", nulo: "NO", d: "0" },
      { t: "tbjuridicas", c: "idjuridica", id: "NO", nulo: "NO", d: null },
      { t: "tbresponsablesporrol", c: "idresponsableporrol", id: "NO", nulo: "NO", d: null },
    ]);
    const s = await sql<{ n: string }>`
      SELECT relname AS n FROM pg_class
      WHERE relkind = 'S' AND relnamespace = ${ESQUEMA}::regnamespace
        AND relname IN ('tbestados_idestado_seq', 'tbjuridicas_idjuridica_seq',
          'tbresponsablesporrol_idresponsableporrol_seq',
          'tbexpedientesjuridicas_idexpedientejuridica_seq')`.execute(bd.db);
    expect(s.rows).toEqual([]);
    await expect(
      sql`INSERT INTO expedientes_legacy.tbestados (estado) VALUES ('Sin id')`.execute(bd.db),
    ).rejects.toMatchObject({ code: "23502" });
    await expect(
      sql`INSERT INTO expedientes_legacy.tbjuridicas (juridica) VALUES ('Sin id')`.execute(bd.db),
    ).rejects.toMatchObject({ code: "23502" });
    await expect(
      sql`INSERT INTO expedientes_legacy.tbresponsablesporrol (idusuario, rol) VALUES (1, 'Sin id')`.execute(
        bd.db,
      ),
    ).rejects.toMatchObject({ code: "23502" });
  });

  it("tbexpedientesjuridicas tiene DEFAULT 0 en id, expediente y jurídica", async () => {
    const r = await sql<{ c: string; d: string | null }>`
      SELECT column_name AS c, column_default AS d FROM information_schema.columns
      WHERE table_schema = ${ESQUEMA} AND table_name = 'tbexpedientesjuridicas'
        AND column_name IN ('idexpedientejuridica', 'idexpediente', 'idjuridica') ORDER BY 1`.execute(
      bd.db,
    );
    expect(r.rows).toEqual([
      { c: "idexpediente", d: "0" },
      { c: "idexpedientejuridica", d: "0" },
      { c: "idjuridica", d: "0" },
    ]);
  });

  it("añade a tbexpedientesconentidades la caché del enlace E2E, nula", async () => {
    const r = await sql<{ c: string; t: string; l: number; nulo: string }>`
      SELECT column_name AS c, data_type AS t, character_maximum_length AS l, is_nullable AS nulo
      FROM information_schema.columns
      WHERE table_schema = ${ESQUEMA} AND table_name = 'tbexpedientesconentidades'
        AND column_name IN ('enlazadoe2e', 'ordinale2e') ORDER BY 1`.execute(bd.db);
    expect(r.rows).toEqual([
      { c: "enlazadoe2e", t: "character varying", l: 2, nulo: "YES" },
      { c: "ordinale2e", t: "character varying", l: 255, nulo: "YES" },
    ]);
  });

  it("ajustarIdentidades ignora las cuatro tablas sin identidad", async () => {
    await sql`INSERT INTO expedientes_legacy.tbestados (idestado, estado) VALUES (500, 'Z-ajuste')`.execute(
      bd.db,
    );
    await expect(ajustarIdentidades(bd.db, ESQUEMA)).resolves.toBeUndefined();
  });
});
