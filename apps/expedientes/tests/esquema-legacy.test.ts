import { sql } from "kysely";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { ajustarIdentidades } from "../src/server/identidades.js";
import { down } from "../src/server/migrations/replica/0002_expedientes_legacy.js";
import { down as bajar0007 } from "../src/server/migrations/replica/0007_replica_ultimocambio_e2e.js";
import { down as bajar0008 } from "../src/server/migrations/replica/0008_replica_confmostrarestado.js";
import { down as bajar0010 } from "../src/server/migrations/replica/0010_alinear_fk_replica.js";
import { down as bajar0011 } from "../src/server/migrations/replica/0011_alinear_replica_ensayo.js";
import { crearMigratorReplica } from "../src/server/migrator.js";
import { type BdTemporal, crearBd } from "./pg.js";

const TABLAS = [
  "tbestados",
  "tborganoscontratacion",
  "tboficinasprograma",
  "tbejercitos",
  "tbgradosclasificacion",
  "tbcomerciales",
  "tbcpv",
  "tblugaresejecucion",
  "tbpecal",
  "tbracs",
  "tbsuministradores",
  "tbjuridicas",
  "tbresponsablesporrol",
  "tbexpedientes",
  "tbexpedientesconentidades",
  "tbexpedientesanualidades",
  "tbexpedienteshitos",
  "tbexpedientesmodificados",
  "tbexpedientessuministradores",
  "tbexpedientesjuridicas",
  "tbexpedientescomerciales",
  "tbexpedientescpvs",
  "tbexpedienteslugaresejecucion",
  "tbexpedientespecal",
  "tbexpedientesracs",
  "tbexpedientesresponsables",
];

// Réplica completada por 0007 (TbE2ECola, TbE2EEnlaces, TbUltimoCambio).
const TABLAS_0007 = ["tbe2ecola", "tbe2eenlaces", "tbultimocambio"];
// Réplica completada por 0008 (TbConfMostrarEstado).
const TABLAS_0008 = ["tbconfmostrarestado"];
// Réplica completada por 0018 (TbExpedientesAnexos).
const TABLAS_0018 = ["tbexpedientesanexos"];
// Réplica completada por 0022 (TbExpedientesRespCalidad, TbExpedientesRespSeguridad).
const TABLAS_0022 = ["tbexpedientesrespcalidad", "tbexpedientesrespseguridad"];
const TABLAS_REPLICA = [...TABLAS_0007, ...TABLAS_0008, ...TABLAS_0018, ...TABLAS_0022];

async function tablasLegacy(bd: BdTemporal): Promise<string[]> {
  const r = await sql<{ table_name: string }>`
    SELECT table_name FROM information_schema.tables
    WHERE table_schema = 'expedientes_legacy' ORDER BY table_name`.execute(bd.db);
  return r.rows.map((f) => f.table_name);
}

async function columnas(bd: BdTemporal, tabla: string) {
  const r = await sql<{ column_name: string; data_type: string; is_nullable: string }>`
    SELECT column_name, data_type, is_nullable FROM information_schema.columns
    WHERE table_schema = 'expedientes_legacy' AND table_name = ${tabla}
    ORDER BY ordinal_position`.execute(bd.db);
  return r.rows;
}

describe("migración 0002: expedientes_legacy", () => {
  it("se aplica sobre una base vacía y down() la retira entera", async () => {
    const bd = await crearBd(false);
    try {
      const migrator = crearMigratorReplica(bd.db);
      const subida = await migrator.migrateTo("0002_expedientes_legacy");
      expect(subida.error).toBeUndefined();
      expect(subida.results?.map((r) => r.migrationName)).toEqual([
        "0001_schemas",
        "0002_expedientes_legacy",
      ]);
      expect(await tablasLegacy(bd)).toEqual([...TABLAS].sort());

      const bajada = await migrator.migrateDown();
      expect(bajada.error).toBeUndefined();
      expect(bajada.results?.[0]).toMatchObject({
        migrationName: "0002_expedientes_legacy",
        status: "Success",
      });
      expect(await tablasLegacy(bd)).toEqual([]);

      // El esquema es de 0001 y sigue ahí; volver a subir funciona.
      expect((await migrator.migrateToLatest()).error).toBeUndefined();
      expect(await tablasLegacy(bd)).toHaveLength(TABLAS.length + TABLAS_REPLICA.length);
    } finally {
      await bd.cerrar();
    }
  }, 60_000);
});

describe("migración 0007: réplica de TbUltimoCambio y la cola E2E", () => {
  it("crea solo esas tres tablas y down() retira solo esas", async () => {
    const bd = await crearBd(false);
    try {
      const migrator = crearMigratorReplica(bd.db);
      expect((await migrator.migrateTo("0007_replica_ultimocambio_e2e")).error).toBeUndefined();
      expect(await tablasLegacy(bd)).toEqual([...TABLAS, ...TABLAS_0007].sort());

      const bajada = await migrator.migrateTo("0006_catalogo_funciones");
      expect(bajada.error).toBeUndefined();
      expect(bajada.results?.map((r) => r.migrationName)).toEqual([
        "0007_replica_ultimocambio_e2e",
      ]);
      expect(await tablasLegacy(bd)).toEqual([...TABLAS].sort());
    } finally {
      await bd.cerrar();
    }
  }, 60_000);
});

describe("migración 0008: réplica de TbConfMostrarEstado", () => {
  it("solo la crea esa tabla y down() retira solo esa", async () => {
    const bd = await crearBd(false);
    try {
      const migrator = crearMigratorReplica(bd.db);
      const subida = await migrator.migrateTo("0008_replica_confmostrarestado");
      expect(subida.error).toBeUndefined();
      expect(await tablasLegacy(bd)).toEqual([...TABLAS, ...TABLAS_0007, ...TABLAS_0008].sort());
      const bajada = await migrator.migrateDown();
      expect(bajada.error).toBeUndefined();
      expect(bajada.results?.[0]).toMatchObject({
        migrationName: "0008_replica_confmostrarestado",
        status: "Success",
      });
      expect(await tablasLegacy(bd)).toEqual([...TABLAS, ...TABLAS_0007].sort());
    } finally {
      await bd.cerrar();
    }
  }, 60_000);
});

describe("migración 0010: claves foráneas alineadas con el ensayo", () => {
  it("down() restaura las 13 FK de 0002 y up() vuelve a alinearlas", async () => {
    const bd = await crearBd(false);
    try {
      const migrator = crearMigratorReplica(bd.db);
      // Hasta 0010 exacta: el test no depende de que sea la última migración.
      expect((await migrator.migrateTo("0010_alinear_fk_replica")).error).toBeUndefined();
      const nombres = async () =>
        (
          await sql<{ n: string }>`
            SELECT conname AS n FROM pg_constraint
            WHERE contype = 'f' AND connamespace = 'expedientes_legacy'::regnamespace
            ORDER BY 1`.execute(bd.db)
        ).rows.map((f) => f.n);
      const alineadas = await nombres();
      expect(alineadas).toHaveLength(11);

      const bajada = await migrator.migrateDown();
      expect(bajada.error).toBeUndefined();
      expect(bajada.results?.[0]).toMatchObject({
        migrationName: "0010_alinear_fk_replica",
        status: "Success",
      });
      const antiguas = await nombres();
      expect(antiguas).toHaveLength(13);
      expect(antiguas).toContain("tbexpedienteshitos_idexpediente_fk");
      expect(antiguas).toContain("tbexpedientessuministradores_idsuministrador_fk");

      expect((await migrator.migrateTo("0010_alinear_fk_replica")).error).toBeUndefined();
      expect(await nombres()).toEqual(alineadas);
    } finally {
      await bd.cerrar();
    }
  }, 60_000);
});

describe("migración 0011: réplica alineada con el ensayo", () => {
  const hashes = async (bd: BdTemporal) =>
    (
      await sql<{ c: string; t: string }>`
        SELECT column_name AS c, character_maximum_length::text AS t FROM information_schema.columns
        WHERE table_schema = 'expedientes_legacy' AND table_name = 'tbexpedientes'
          AND column_name IN ('hashactual', 'hashultimaexportacion') ORDER BY 1`.execute(bd.db)
    ).rows;
  const pk = async (bd: BdTemporal) =>
    (
      await sql<{ n: string }>`
        SELECT conname AS n FROM pg_constraint
        WHERE contype = 'p' AND conrelid = 'expedientes_legacy.tbcpv'::regclass`.execute(bd.db)
    ).rows[0]?.n;

  it("down() restaura varchar(64) y los nombres de 0010, y up() vuelve a alinearlos", async () => {
    const bd = await crearBd(false);
    try {
      const migrator = crearMigratorReplica(bd.db);
      expect((await migrator.migrateTo("0011_alinear_replica_ensayo")).error).toBeUndefined();
      expect(await hashes(bd)).toEqual([
        { c: "hashactual", t: "255" },
        { c: "hashultimaexportacion", t: "255" },
      ]);
      expect(await pk(bd)).toBe("tbcpv_primarykey");

      const bajada = await migrator.migrateDown();
      expect(bajada.error).toBeUndefined();
      expect(bajada.results?.[0]).toMatchObject({
        migrationName: "0011_alinear_replica_ensayo",
        status: "Success",
      });
      expect(await hashes(bd)).toEqual([
        { c: "hashactual", t: "64" },
        { c: "hashultimaexportacion", t: "64" },
      ]);
      expect(await pk(bd)).toBe("tbcpv_pkey");

      expect((await migrator.migrateTo("0011_alinear_replica_ensayo")).error).toBeUndefined();
      expect(await hashes(bd)).toEqual([
        { c: "hashactual", t: "255" },
        { c: "hashultimaexportacion", t: "255" },
      ]);
    } finally {
      await bd.cerrar();
    }
  }, 60_000);
});

describe("forma legacy", () => {
  let bd: BdTemporal;
  beforeAll(async () => {
    bd = await crearBd();
  });
  afterAll(async () => {
    await bd?.cerrar();
  });

  it("borrar un expediente arrastra sus 10 hijas y deja hitos y modificados (sin FK, como el ensayo)", async () => {
    const q = async (t: string) =>
      (await sql.raw(t).execute(bd.db)).rows as Record<string, unknown>[];
    const insertar = async (tabla: string, valores: Record<string, string>) => {
      const obligatorias = await q(
        `SELECT column_name c, data_type d FROM information_schema.columns
         WHERE table_schema = 'expedientes_legacy' AND table_name = '${tabla}'
           AND is_nullable = 'NO' AND column_default IS NULL AND is_identity = 'NO'`,
      );
      const todas: Record<string, string> = {};
      for (const r of obligatorias) {
        const tipo = String(r.d);
        todas[String(r.c)] = /int|numeric|double|real/.test(tipo)
          ? "1"
          : /time|date/.test(tipo)
            ? "now()"
            : "'x'";
      }
      Object.assign(todas, valores);
      await q(
        `INSERT INTO expedientes_legacy.${tabla} (${Object.keys(todas).join(",")}) VALUES (${Object.values(todas).join(",")})`,
      );
    };
    const hijas = [
      "tbexpedientesanualidades",
      "tbexpedientescomerciales",
      "tbexpedientesconentidades",
      "tbexpedientescpvs",
      "tbexpedientesjuridicas",
      "tbexpedienteslugaresejecucion",
      "tbexpedientespecal",
      "tbexpedientesracs",
      "tbexpedientesresponsables",
      "tbexpedientessuministradores",
    ];
    const [s] = await q(
      "INSERT INTO expedientes_legacy.tbsuministradores (cif) VALUES ('B00000000') RETURNING idsuministrador AS id",
    );
    const [e] = await q(
      "INSERT INTO expedientes_legacy.tbexpedientes DEFAULT VALUES RETURNING idexpediente AS id",
    );
    const id = String(e?.id);
    for (const h of hijas) {
      await insertar(h, {
        ...(h === "tbexpedientessuministradores" ? { idsuministrador: String(s?.id) } : {}),
        idexpediente: id,
      });
    }
    await insertar("tbexpedienteshitos", { idexpediente: id });
    await insertar("tbexpedientesmodificados", { idexpediente: id });
    await q(`DELETE FROM expedientes_legacy.tbexpedientes WHERE idexpediente = ${id}`);
    for (const h of hijas) {
      const [f] = await q(
        `SELECT count(*)::int n FROM expedientes_legacy.${h} WHERE idexpediente = ${id}`,
      );
      expect(f?.n, h).toBe(0);
    }
    for (const h of ["tbexpedienteshitos", "tbexpedientesmodificados"]) {
      const [f] = await q(
        `SELECT count(*)::int n FROM expedientes_legacy.${h} WHERE idexpediente = ${id}`,
      );
      expect(f?.n, h).toBe(1);
    }
    await insertar("tbexpedientesmodificados", { idexpediente: "999998" });
  });

  it("down() se niega fuera de tests sin ALLOW_LEGACY_DOWN y no borra nada", async () => {
    const entorno = process.env.NODE_ENV;
    process.env.NODE_ENV = "production";
    try {
      await expect(down(bd.db as unknown as Parameters<typeof down>[0])).rejects.toThrow(
        /ALLOW_LEGACY_DOWN/,
      );
    } finally {
      if (entorno === undefined) delete process.env.NODE_ENV;
      else process.env.NODE_ENV = entorno;
    }
    expect(await tablasLegacy(bd)).toEqual([...TABLAS, ...TABLAS_REPLICA].sort());
  });

  it("down() de 0007 se niega fuera de tests sin ALLOW_LEGACY_DOWN y no borra nada", async () => {
    const entorno = process.env.NODE_ENV;
    const permiso = process.env.ALLOW_LEGACY_DOWN;
    process.env.NODE_ENV = "production";
    delete process.env.ALLOW_LEGACY_DOWN;
    try {
      await expect(bajar0007(bd.db as unknown as Parameters<typeof bajar0007>[0])).rejects.toThrow(
        /ALLOW_LEGACY_DOWN/,
      );
    } finally {
      if (entorno === undefined) delete process.env.NODE_ENV;
      else process.env.NODE_ENV = entorno;
      if (permiso !== undefined) process.env.ALLOW_LEGACY_DOWN = permiso;
    }
    expect(await tablasLegacy(bd)).toEqual([...TABLAS, ...TABLAS_REPLICA].sort());
  });

  it("down() de 0008 se niega fuera de tests sin ALLOW_LEGACY_DOWN y no borra nada", async () => {
    const entorno = process.env.NODE_ENV;
    const permiso = process.env.ALLOW_LEGACY_DOWN;
    process.env.NODE_ENV = "production";
    delete process.env.ALLOW_LEGACY_DOWN;
    try {
      await expect(bajar0008(bd.db as unknown as Parameters<typeof bajar0008>[0])).rejects.toThrow(
        /ALLOW_LEGACY_DOWN/,
      );
    } finally {
      if (entorno === undefined) delete process.env.NODE_ENV;
      else process.env.NODE_ENV = entorno;
      if (permiso !== undefined) process.env.ALLOW_LEGACY_DOWN = permiso;
    }
    expect(await tablasLegacy(bd)).toEqual([...TABLAS, ...TABLAS_REPLICA].sort());
  });

  it("0008 reproduce la secuencia y el índice del DDL certificado, sin valor por defecto", async () => {
    const secuencia = await sql<{ s: string }>`
      SELECT pg_get_serial_sequence('expedientes_legacy.tbconfmostrarestado', 'id') AS s`.execute(
      bd.db,
    );
    expect(secuencia.rows[0]?.s).toBe("expedientes_legacy.tbconfmostrarestado_id_seq");
    // GENERATED BY DEFAULT: el id se genera desde 1 y también admite uno explícito (ids legacy).
    const ins = await sql<{ id: number }>`
      INSERT INTO expedientes_legacy.tbconfmostrarestado (usuariored, mostrarestado)
      VALUES ('prueba', 'Sí') RETURNING id`.execute(bd.db);
    expect(ins.rows).toEqual([{ id: 1 }]);
    await sql`INSERT INTO expedientes_legacy.tbconfmostrarestado (id, usuariored)
      VALUES (50, 'otra')`.execute(bd.db);
    await sql`DELETE FROM expedientes_legacy.tbconfmostrarestado`.execute(bd.db);
    const opciones = await sql<{ n: string }>`
      SELECT sequencename AS n FROM pg_sequences WHERE schemaname = 'expedientes_legacy'
        AND sequencename = 'tbconfmostrarestado_id_seq'
        AND start_value = 1 AND increment_by = 1 AND min_value = 1 AND max_value = 2147483647
        AND cache_size = 1 AND NOT cycle`.execute(bd.db);
    expect(opciones.rows).toHaveLength(1);
    const indices = await sql<{ d: string }>`
      SELECT indexdef AS d FROM pg_indexes WHERE schemaname = 'expedientes_legacy'
        AND tablename = 'tbconfmostrarestado' ORDER BY indexname`.execute(bd.db);
    expect(indices.rows.map((r) => r.d)).toEqual([
      "CREATE INDEX tbconfmostrarestado_id ON expedientes_legacy.tbconfmostrarestado USING btree (id)",
      "CREATE UNIQUE INDEX tbconfmostrarestado_primarykey ON expedientes_legacy.tbconfmostrarestado USING btree (id)",
    ]);
    const defecto = await sql<{ d: string | null }>`
      SELECT column_default AS d FROM information_schema.columns
      WHERE table_schema = 'expedientes_legacy' AND table_name = 'tbconfmostrarestado'
        AND column_name = 'mostrarestado'`.execute(bd.db);
    expect(defecto.rows).toEqual([{ d: null }]);
  });

  it("down() de 0010 se niega fuera de tests sin ALLOW_LEGACY_DOWN y no toca las FK", async () => {
    const entorno = process.env.NODE_ENV;
    const permiso = process.env.ALLOW_LEGACY_DOWN;
    process.env.NODE_ENV = "production";
    delete process.env.ALLOW_LEGACY_DOWN;
    try {
      await expect(bajar0010(bd.db as unknown as Parameters<typeof bajar0010>[0])).rejects.toThrow(
        /ALLOW_LEGACY_DOWN/,
      );
    } finally {
      if (entorno === undefined) delete process.env.NODE_ENV;
      else process.env.NODE_ENV = entorno;
      if (permiso !== undefined) process.env.ALLOW_LEGACY_DOWN = permiso;
    }
    const r = await sql<{ n: string }>`
      SELECT count(*)::text AS n FROM pg_constraint
      WHERE contype = 'f' AND connamespace = 'expedientes_legacy'::regnamespace`.execute(bd.db);
    // Las 11 de 0010, la de tbexpedientesanexos (0018) y las 4 de 0022.
    expect(r.rows[0]?.n).toBe("16");
  });

  it("down() de 0011 se niega fuera de tests sin ALLOW_LEGACY_DOWN y no toca nada", async () => {
    const entorno = process.env.NODE_ENV;
    const permiso = process.env.ALLOW_LEGACY_DOWN;
    process.env.NODE_ENV = "production";
    delete process.env.ALLOW_LEGACY_DOWN;
    try {
      await expect(bajar0011(bd.db as unknown as Parameters<typeof bajar0011>[0])).rejects.toThrow(
        /ALLOW_LEGACY_DOWN/,
      );
    } finally {
      if (entorno === undefined) delete process.env.NODE_ENV;
      else process.env.NODE_ENV = entorno;
      if (permiso !== undefined) process.env.ALLOW_LEGACY_DOWN = permiso;
    }
    const r = await sql<{ t: string }>`
      SELECT character_maximum_length::text AS t FROM information_schema.columns
      WHERE table_schema = 'expedientes_legacy' AND table_name = 'tbexpedientes'
        AND column_name = 'hashactual'`.execute(bd.db);
    expect(r.rows).toEqual([{ t: "255" }]);
  });

  it("0011 deja hashactual y hashultimaexportacion en 255 y acepta valores largos", async () => {
    const largo = "h".repeat(255);
    const fila = await bd.db
      .insertInto("expedientes_legacy.tbexpedientes")
      .values({ hashactual: largo, hashultimaexportacion: largo })
      .returning(["hashactual", "hashultimaexportacion"])
      .executeTakeFirstOrThrow();
    expect(fila).toEqual({ hashactual: largo, hashultimaexportacion: largo });
    await expect(
      bd.db
        .insertInto("expedientes_legacy.tbexpedientes")
        .values({ hashactual: "h".repeat(256) })
        .execute(),
    ).rejects.toMatchObject({ code: "22001" });
  });

  it("0011 nombra las claves primarias como el ensayo y no cambia sus columnas", async () => {
    const r = await sql<{ t: string; n: string }>`
      SELECT conrelid::regclass::text AS t, conname AS n FROM pg_constraint
      WHERE contype = 'p' AND connamespace = 'expedientes_legacy'::regnamespace`.execute(bd.db);
    expect(r.rows).toHaveLength(33);
    for (const { t, n } of r.rows) {
      const tabla = t.replace("expedientes_legacy.", "");
      expect(n, tabla).toBe(
        tabla === "tbresponsablesporrol"
          ? "tbresponsablesporrol_pk_tbresponsablesporrol"
          : tabla === "tbexpedientesrespcalidad" || tabla === "tbexpedientesrespseguridad"
            ? `${tabla}_pkey`
            : `${tabla}_primarykey`,
      );
    }
  });

  it("0011 crea los índices del ensayo que no cambian el comportamiento", async () => {
    const r = await sql<{ d: string }>`
      SELECT indexdef AS d FROM pg_indexes WHERE schemaname = 'expedientes_legacy'
        AND indexname IN ('tbexpedientes_idexpediente1', 'tbexpedientessuministradores_idexpedientejuridica',
                          'tbexpedientesresponsables_sec') ORDER BY indexname`.execute(bd.db);
    expect(r.rows.map((f) => f.d)).toEqual([
      "CREATE INDEX tbexpedientes_idexpediente1 ON expedientes_legacy.tbexpedientes USING btree (idexpedientepadre)",
      "CREATE INDEX tbexpedientesresponsables_sec ON expedientes_legacy.tbexpedientesresponsables USING btree (idexpediente, idusuario)",
      "CREATE UNIQUE INDEX tbexpedientessuministradores_idexpedientejuridica ON expedientes_legacy.tbexpedientessuministradores USING btree (idexpedientesuministrador)",
    ]);
  });

  it("borrar una empresa del catálogo arrastra sus relaciones en expedientes", async () => {
    const [sum] = (
      await sql<{ id: number }>`
        INSERT INTO expedientes_legacy.tbsuministradores (cif) VALUES ('A00000000') RETURNING idsuministrador AS id`.execute(
        bd.db,
      )
    ).rows;
    const [exp] = (
      await sql<{ id: number }>`
        INSERT INTO expedientes_legacy.tbexpedientes DEFAULT VALUES RETURNING idexpediente AS id`.execute(
        bd.db,
      )
    ).rows;
    await sql`INSERT INTO expedientes_legacy.tbexpedientessuministradores (idexpediente, idsuministrador)
      VALUES (${exp?.id}, ${sum?.id})`.execute(bd.db);
    await sql`DELETE FROM expedientes_legacy.tbsuministradores WHERE idsuministrador = ${sum?.id}`.execute(
      bd.db,
    );
    const r = await sql<{ n: string }>`
      SELECT count(*)::text AS n FROM expedientes_legacy.tbexpedientessuministradores
      WHERE idexpediente = ${exp?.id}`.execute(bd.db);
    expect(r.rows[0]?.n).toBe("0");
  });

  it("0007 reproduce las secuencias e índices del DDL certificado", async () => {
    const secuencias = await sql<{ s: string }>`
      SELECT pg_get_serial_sequence('expedientes_legacy.' || t, c) AS s FROM (VALUES
        ('tbe2ecola', 'idcola'), ('tbe2eenlaces', 'idenlace'), ('tbultimocambio', 'id')) v(t, c)`.execute(
      bd.db,
    );
    expect(secuencias.rows.map((r) => r.s)).toEqual([
      "expedientes_legacy.tbe2ecola_idcola_seq",
      "expedientes_legacy.tbe2eenlaces_idenlace_seq",
      "expedientes_legacy.tbultimocambio_id_seq",
    ]);
    const opciones = await sql<{ n: string }>`
      SELECT sequencename AS n FROM pg_sequences WHERE schemaname = 'expedientes_legacy'
        AND sequencename IN ('tbe2ecola_idcola_seq', 'tbe2eenlaces_idenlace_seq', 'tbultimocambio_id_seq')
        AND start_value = 1 AND increment_by = 1 AND min_value = 1 AND max_value = 2147483647
        AND cache_size = 1 AND NOT cycle`.execute(bd.db);
    expect(opciones.rows).toHaveLength(3);
    const indices = await sql<{ d: string }>`
      SELECT indexdef AS d FROM pg_indexes WHERE schemaname = 'expedientes_legacy'
        AND tablename IN ('tbe2ecola', 'tbe2eenlaces', 'tbultimocambio') ORDER BY indexname`.execute(
      bd.db,
    );
    expect(indices.rows.map((r) => r.d)).toEqual([
      "CREATE UNIQUE INDEX tbe2ecola_idcola ON expedientes_legacy.tbe2ecola USING btree (idcola)",
      "CREATE UNIQUE INDEX tbe2ecola_primarykey ON expedientes_legacy.tbe2ecola USING btree (idcola)",
      "CREATE UNIQUE INDEX tbe2ecola_ux_tbe2ecola_ordinale2e ON expedientes_legacy.tbe2ecola USING btree (ordinale2e)",
      "CREATE UNIQUE INDEX tbe2eenlaces_idenlace ON expedientes_legacy.tbe2eenlaces USING btree (idenlace)",
      "CREATE UNIQUE INDEX tbe2eenlaces_primarykey ON expedientes_legacy.tbe2eenlaces USING btree (idenlace)",
      "CREATE INDEX tbultimocambio_id1 ON expedientes_legacy.tbultimocambio USING btree (id)",
      "CREATE INDEX tbultimocambio_idexpediente ON expedientes_legacy.tbultimocambio USING btree (idexpediente)",
      "CREATE INDEX tbultimocambio_idusuariocambio ON expedientes_legacy.tbultimocambio USING btree (idusuariocambio)",
      "CREATE UNIQUE INDEX tbultimocambio_primarykey ON expedientes_legacy.tbultimocambio USING btree (id)",
    ]);
  });

  it("conserva los nombres legacy en minúsculas, incluido el typo y la ñ", async () => {
    const exp = await columnas(bd, "tbexpedientes");
    expect(exp).toHaveLength(61);
    expect(exp[0]?.column_name).toBe("idexpediente");
    expect(exp.map((c) => c.column_name)).toEqual(
      expect.arrayContaining(["aplicaestado", "aplicatareas4h", "fechaoferta", "ordinale2e"]),
    );
    expect(await columnas(bd, "tbexpedientesconentidades")).toHaveLength(23);
    const sum = (await columnas(bd, "tbexpedientessuministradores")).map((c) => c.column_name);
    expect(sum).toContain("descripcon");
    const anu = (await columnas(bd, "tbexpedientesanualidades")).map((c) => c.column_name);
    expect(anu).toContain("año");
    for (const tabla of TABLAS) {
      for (const c of await columnas(bd, tabla)) {
        expect(c.column_name).toBe(c.column_name.toLowerCase());
      }
    }
  });

  it("los Sí/No de estas tablas son texto de 2 caracteres, no Yes/No: aceptan 'Sí' y 'No'", async () => {
    // Access los guarda como Text(2) (las consultas legacy comparan con el literal 'Sí'); el
    // smallint 0/-1 con CHECK es solo para columnas Yes/No de Access (esprincipal en 0022).
    const r = await sql<{ table_name: string; column_name: string }>`
      SELECT table_name, column_name FROM information_schema.columns
      WHERE table_schema = 'expedientes_legacy' AND data_type = 'smallint'
      ORDER BY table_name, column_name`.execute(bd.db);
    expect(r.rows).toEqual([
      { table_name: "tbexpedientesanualidades", column_name: "año" },
      { table_name: "tbexpedientesrespcalidad", column_name: "esprincipal" },
      { table_name: "tbexpedientesrespseguridad", column_name: "esprincipal" },
    ]);

    const ins = await bd.db
      .insertInto("expedientes_legacy.tbexpedientes")
      .values({ aplicaestado: "Sí", adjudicado: "No" })
      .returning(["aplicaestado", "adjudicado"])
      .executeTakeFirstOrThrow();
    expect(ins).toEqual({ aplicaestado: "Sí", adjudicado: "No" });
    await expect(
      sql`INSERT INTO expedientes_legacy.tbexpedientes (aplicaestado) VALUES ('Sí, claro')`.execute(
        bd.db,
      ),
    ).rejects.toMatchObject({ code: "22001" });
  });

  it("los autonuméricos aceptan ids legacy explícitos y continúan tras el máximo", async () => {
    const t = "expedientes_legacy.tbejercitos" as const;
    await bd.db
      .insertInto(t)
      .values([
        { idejercito: 100, ejercito: "Tierra" },
        { idejercito: 250, ejercito: "Aire" },
      ])
      .execute();
    await ajustarIdentidades(bd.db, "expedientes_legacy");
    const nuevo = await bd.db
      .insertInto(t)
      .values({ ejercito: "Armada" })
      .returning("idejercito")
      .executeTakeFirstOrThrow();
    expect(nuevo.idejercito).toBe(251);
  });

  it("ajustarIdentidades deja las tablas vacías en 1 sin consumirlo", async () => {
    await ajustarIdentidades(bd.db, "expedientes_legacy");
    const primero = await bd.db
      .insertInto("expedientes_legacy.tbcpv")
      .values({ cpv: "35000000-4" })
      .returning("idcpv")
      .executeTakeFirstOrThrow();
    expect(primero.idcpv).toBe(1);
  });

  it("el índice único sobre lower() rechaza duplicados que solo difieren en mayúsculas", async () => {
    const t = "expedientes_legacy.tbresponsablesporrol" as const;
    await bd.db
      .insertInto(t)
      .values({ idresponsableporrol: 1, idusuario: 7, rol: "Calidad" })
      .execute();
    await expect(
      bd.db
        .insertInto(t)
        .values({ idresponsableporrol: 2, idusuario: 7, rol: "calidad" })
        .execute(),
    ).rejects.toMatchObject({
      code: "23505",
      constraint: "tbresponsablesporrol_ux_tbresponsablesporrol_usuariorol_ci",
    });
    await expect(
      bd.db
        .insertInto(t)
        .values({ idresponsableporrol: 2, idusuario: 7, rol: "Calidad" })
        .execute(),
    ).rejects.toMatchObject({ code: "23505" });
    // Otro usuario con el mismo rol, y el mismo usuario con otro rol, sí entran.
    await bd.db
      .insertInto(t)
      .values([
        { idresponsableporrol: 3, idusuario: 8, rol: "calidad" },
        { idresponsableporrol: 4, idusuario: 7, rol: "Técnico" },
      ])
      .execute();
  });

  it("ordinale2e es único; varios nulos conviven", async () => {
    const t = "expedientes_legacy.tbexpedientes" as const;
    await bd.db
      .insertInto(t)
      .values([{ ordinale2e: null }, { ordinale2e: null }])
      .execute();
    await bd.db.insertInto(t).values({ ordinale2e: 5 }).execute();
    await expect(bd.db.insertInto(t).values({ ordinale2e: 5 }).execute()).rejects.toMatchObject({
      code: "23505",
      constraint: "tbexpedientes_unico",
    });
  });

  it("las claves foráneas son exactamente las del ensayo a2w_expedientes", async () => {
    const r = await sql<{ origen: string; nombre: string; definicion: string }>`
      SELECT conrelid::regclass::text AS origen, conname AS nombre,
             pg_get_constraintdef(oid) AS definicion
      FROM pg_constraint WHERE contype = 'f' AND connamespace = 'expedientes_legacy'::regnamespace
      ORDER BY 1, 2`.execute(bd.db);
    const hacia = "REFERENCES expedientes_legacy.tbexpedientes(idexpediente)";
    const cascada = "ON UPDATE CASCADE ON DELETE CASCADE";
    const hijas = [
      "tbexpedientesanualidades",
      "tbexpedientescomerciales",
      "tbexpedientesconentidades",
      "tbexpedientescpvs",
      "tbexpedientesjuridicas",
      "tbexpedienteslugaresejecucion",
      "tbexpedientespecal",
      "tbexpedientesracs",
      "tbexpedientesresponsables",
      "tbexpedientessuministradores",
    ];
    const esperadas = hijas.map((h) => ({
      origen: `expedientes_legacy.${h}`,
      nombre: `fk_tbexpedientes${h}`,
      definicion: `FOREIGN KEY (idexpediente) ${hacia} ${cascada}`,
    }));
    esperadas.push({
      origen: "expedientes_legacy.tbexpedientessuministradores",
      nombre: "fk_tbsuministradorestbexpedientessuministradores",
      definicion: `FOREIGN KEY (idsuministrador) REFERENCES expedientes_legacy.tbsuministradores(idsuministrador) ${cascada}`,
    });
    // 0018: la clave ajena de los anexos conserva el nombre del DDL de SANEAMIENTO.
    esperadas.push({
      origen: "expedientes_legacy.tbexpedientesanexos",
      nombre: "fk_tbexpedientestbexpedientesdocrequeridos",
      definicion: `FOREIGN KEY (idexpediente) ${hacia} ${cascada}`,
    });
    // 0022: responsables múltiples de Calidad y Seguridad (ON DELETE CASCADE y FK a Lanzadera).
    esperadas.push(
      {
        origen: "expedientes_legacy.tbexpedientesrespcalidad",
        nombre: "tbexpedientesrespcalidad_idexpediente_fkey",
        definicion: `FOREIGN KEY (idexpediente) ${hacia} ON DELETE CASCADE`,
      },
      {
        origen: "expedientes_legacy.tbexpedientesrespcalidad",
        nombre: "tbexpedientesrespcalidad_idusuario_fkey",
        definicion:
          "FOREIGN KEY (idusuario) REFERENCES lanzadera_legacy.tbusuariosaplicaciones(id)",
      },
      {
        origen: "expedientes_legacy.tbexpedientesrespseguridad",
        nombre: "tbexpedientesrespseguridad_idexpediente_fkey",
        definicion: `FOREIGN KEY (idexpediente) ${hacia} ON DELETE CASCADE`,
      },
      {
        origen: "expedientes_legacy.tbexpedientesrespseguridad",
        nombre: "tbexpedientesrespseguridad_idusuario_fkey",
        definicion:
          "FOREIGN KEY (idusuario) REFERENCES lanzadera_legacy.tbusuariosaplicaciones(id)",
      },
    );
    const orden = (a: { origen: string; nombre: string }, b: { origen: string; nombre: string }) =>
      `${a.origen} ${a.nombre}`.localeCompare(`${b.origen} ${b.nombre}`, "en");
    expect([...r.rows].sort(orden)).toEqual(esperadas.sort(orden));

    // Sin FK hacia usuarios: un id de usuario opaco cualquiera es válido.
    await bd.db
      .insertInto("expedientes_legacy.tbexpedientes")
      .values({ idresponsablecalidad: 987654, idusuariocreacion: "usr-0001" })
      .execute();

    await expect(
      bd.db
        .insertInto("expedientes_legacy.tbexpedientesracs")
        .values({ idexpediente: 999999, idrac: 1 })
        .execute(),
    ).rejects.toMatchObject({ code: "23503" });
    // Sin FK en hitos: el ensayo no la tiene.
    await bd.db
      .insertInto("expedientes_legacy.tbexpedienteshitos")
      .values({ idexpediente: 999999 })
      .execute();
  });

  it("existen las columnas de las seis listas de Mis tareas", async () => {
    const necesarias: Record<string, string[]> = {
      tbexpedientes: [
        "aplicaestado",
        "estado",
        "fechafincontrato",
        "esbasado",
        "esexpediente",
        "fechainiciocontrato",
        "garantiameses",
        "fechaadjudicacion",
        "adjudicado",
        "cods4h",
        "aplicatareas4h",
        "fechaoferta",
        "fechaperdida",
        "fechadesestimada",
      ],
      tbexpedienteshitos: ["idexpediente", "fechahito"],
      tbexpedientesconentidades: ["idexpediente", "cadenacontratistas"],
    };
    for (const [tabla, esperadas] of Object.entries(necesarias)) {
      const reales = (await columnas(bd, tabla)).map((c) => c.column_name);
      expect(reales).toEqual(expect.arrayContaining(esperadas));
    }
  });
});
