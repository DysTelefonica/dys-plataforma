import { sql } from "kysely";
import { describe, expect, it } from "vitest";
import { crearMigratorReplica, crearMigratorWeb } from "../src/server/migrator.js";
import { crearBd } from "./pg.js";

/*
 * Migración 0015: réplica de las seis tablas de otras aplicaciones que referencian a la empresa
 * (odd/tasks/fase3-catalogos.md L9, DDL de SANEAMIENTO del 2026-12-21). Los nombres de las claves ajenas, de los
 * índices y de las columnas están copiados a propósito del DDL de SANEAMIENTO, no de la migración.
 */

const ESQUEMAS = ["gestion_riesgos_legacy", "hpst_legacy", "solicitudes_hps_legacy"];
const TABLAS: Record<string, string[]> = {
  "gestion_riesgos_legacy.tbproyectosedicionessuministradores": [
    "id",
    "idedicion",
    "idsuministrador",
    "idanexo",
  ],
  "hpst_legacy.tbusuarios": ["id", "dni", "idempresausuario", "idempresahps", "referenciabaja"],
  "hpst_legacy.tbusuarioshistoricos": ["id", "dni", "idempresausuario", "idempresahps"],
  "hpst_legacy.tbusuariossica": ["id", "idhps", "idhpshistorico", "idempresatramitadora"],
  "hpst_legacy.tbusuariossubcontratas": [
    "idsubcontrata",
    "idempresausuario",
    "idempresatramitadora",
  ],
  "solicitudes_hps_legacy.tbsolicitudes": [
    "idsolicitud",
    "idempresausuario",
    "idempresatramitadora",
    "nemotecnico",
  ],
};
/** Las 10 claves ajenas a la empresa: tabla, columna y nombre en el ensayo. */
const CLAVES_AJENAS = [
  [
    "gestion_riesgos_legacy.tbproyectosedicionessuministradores",
    "idsuministrador",
    "fk_tbproyedsum_idsuministrador_tbsuministradores",
  ],
  ["hpst_legacy.tbusuarios", "idempresahps", "fk_tbusuarios_idempresahps_tbsuministradores"],
  [
    "hpst_legacy.tbusuarios",
    "idempresausuario",
    "fk_tbusuarios_idempresausuario_tbsuministradores",
  ],
  [
    "hpst_legacy.tbusuarioshistoricos",
    "idempresahps",
    "fk_tbusuarioshistoricos_idempresahps_tbsuministradores",
  ],
  [
    "hpst_legacy.tbusuarioshistoricos",
    "idempresausuario",
    "fk_tbusuarioshistoricos_idempresausuario_tbsuministradores",
  ],
  [
    "hpst_legacy.tbusuariossica",
    "idempresatramitadora",
    "fk_tbusuariossica_idempresatramitadora_tbsuministradores",
  ],
  [
    "hpst_legacy.tbusuariossubcontratas",
    "idempresatramitadora",
    "fk_tbusuariossubcontratas_idempresatramitadora_tbsuministradore",
  ],
  [
    "hpst_legacy.tbusuariossubcontratas",
    "idempresausuario",
    "fk_tbusuariossubcontratas_idempresausuario_tbsuministradores",
  ],
  [
    "solicitudes_hps_legacy.tbsolicitudes",
    "idempresatramitadora",
    "fk_tbsolicitudes_idempresatramitadora_tbsuministradores",
  ],
  [
    "solicitudes_hps_legacy.tbsolicitudes",
    "idempresausuario",
    "fk_tbsolicitudes_idempresausuario_tbsuministradores",
  ],
] as const;
/** Claves ajenas del DDL a tablas que no se replican: no deben existir. */
const CLAVES_QUITADAS = [
  "fk_tbproyectosedicionestbproyectosedicionessuministradores",
  "fk_tbjustificacionestbsolicitudes",
  "fk_tbresponsablestbsolicitudes",
];
/** Índices del DDL (nombre, sin los de las claves primarias), por tabla. */
const INDICES: Record<string, string[]> = {
  "gestion_riesgos_legacy.tbproyectosedicionessuministradores": [
    "tbproyectosedicionessuministradores_id",
    "tbproyectosedicionessuministradores_idedicion",
    "tbproyectosedicionessuministradores_idsuministrador",
    "tbproyectosedicionessuministradores_tbproyectosedicion_08edfe2b",
  ],
  "hpst_legacy.tbusuarios": [
    "tbusuarios_dni",
    "tbusuarios_dni_ci",
    "tbusuarios_id",
    "tbusuarios_idempresahps",
    "tbusuarios_idempresahps1",
    "tbusuarios_idempresausuario",
    "tbusuarios_idexpediente1",
    "tbusuarios_idsolicitud",
  ],
  "hpst_legacy.tbusuarioshistoricos": [
    "tbusuarioshistoricos_dni",
    "tbusuarioshistoricos_dni_ci",
    "tbusuarioshistoricos_id",
    "tbusuarioshistoricos_idempresahps",
    "tbusuarioshistoricos_idempresausuario",
    "tbusuarioshistoricos_idexpedientenuevo",
    "tbusuarioshistoricos_idjuridicacontrato",
    "tbusuarioshistoricos_idsolicitud",
  ],
  "hpst_legacy.tbusuariossica": [
    "tbusuariossica_id",
    "tbusuariossica_idhps",
    "tbusuariossica_idhps1",
  ],
  "hpst_legacy.tbusuariossubcontratas": [
    "tbusuariossubcontratas_idexpediente",
    "tbusuariossubcontratas_idexpediente1",
    "tbusuariossubcontratas_idexpediente2",
    "tbusuariossubcontratas_idexpediente3",
    "tbusuariossubcontratas_idexpediente4",
    "tbusuariossubcontratas_idsubcontrata",
  ],
  "solicitudes_hps_legacy.tbsolicitudes": [
    "tbsolicitudes_idexpedientenuevo",
    "tbsolicitudes_idjustificacion",
    "tbsolicitudes_idprevia",
    "tbsolicitudes_idusuariohps",
    "tbsolicitudes_tbjustificacionestbsolicitudes",
    "tbsolicitudes_tbresponsablestbsolicitudes",
  ],
};
const IDENTIDADES = [
  ["gestion_riesgos_legacy.tbproyectosedicionessuministradores", "id"],
  ["hpst_legacy.tbusuariossubcontratas", "idsubcontrata"],
] as const;

const nombres = (tabla: string) => tabla.split(".") as [string, string];

async function hasta0014() {
  const bd = await crearBd(false);
  const migrator = crearMigratorReplica(bd.db);
  expect((await migrator.migrateTo("0014_replica_ordinale2e_expediente")).error).toBeUndefined();
  return { bd, migrator };
}

const esquemasExistentes = async (bd: Awaited<ReturnType<typeof crearBd>>) =>
  (
    await sql<{ n: string }>`SELECT nspname AS n FROM pg_namespace
      WHERE nspname = ANY(${ESQUEMAS}::text[]) ORDER BY 1`.execute(bd.db)
  ).rows.map((r) => r.n);

describe("migración 0015: réplica de las tablas que referencian a la empresa", () => {
  it("crea los tres esquemas y las seis tablas con sus columnas, claves primarias, índices e identidades del DDL", async () => {
    const { bd, migrator } = await hasta0014();
    try {
      expect(await esquemasExistentes(bd)).toEqual([]);
      const subida = await migrator.migrateUp();
      expect(subida.error).toBeUndefined();
      expect(subida.results?.map((r) => r.migrationName)).toEqual(["0015_replica_tablas_empresa"]);
      expect(await esquemasExistentes(bd)).toEqual(ESQUEMAS);

      for (const [tabla, columnas] of Object.entries(TABLAS)) {
        const [esquema, nombre] = nombres(tabla);
        const { rows } = await sql<{ c: string }>`SELECT column_name AS c
          FROM information_schema.columns WHERE table_schema = ${esquema} AND table_name = ${nombre}`.execute(
          bd.db,
        );
        expect(
          rows.map((r) => r.c),
          tabla,
        ).toEqual(expect.arrayContaining(columnas));
        const claves = await sql<{ n: string }>`SELECT conname AS n FROM pg_constraint
          WHERE conrelid = ${tabla}::regclass AND contype = 'p'`.execute(bd.db);
        expect(claves.rows.map((r) => r.n)).toEqual([`${nombre}_primarykey`]);
        const indices = await sql<{ n: string }>`SELECT indexname AS n FROM pg_indexes
          WHERE schemaname = ${esquema} AND tablename = ${nombre} AND indexname <> ${`${nombre}_primarykey`}
          ORDER BY 1`.execute(bd.db);
        expect(
          indices.rows.map((r) => r.n),
          tabla,
        ).toEqual([...(INDICES[tabla] ?? [])].sort());
      }

      // Tipos que importan para el recuento: los ids de empresa son enteros y el `id` de SICA es texto.
      const tipos = await sql<{
        t: string;
        c: string;
      }>`SELECT table_name || '.' || column_name AS c,
        data_type || coalesce('(' || character_maximum_length || ')', '') AS t
        FROM information_schema.columns
        WHERE table_schema = 'hpst_legacy' AND (table_name, column_name) IN
          (('tbusuariossica', 'id'), ('tbusuarios', 'idempresausuario'), ('tbusuarios', 'cursoenvigor'))
        ORDER BY 1`.execute(bd.db);
      expect(tipos.rows).toEqual([
        { c: "tbusuarios.cursoenvigor", t: "character varying(2)" },
        { c: "tbusuarios.idempresausuario", t: "integer" },
        { c: "tbusuariossica.id", t: "character varying(255)" },
      ]);

      for (const [tabla, columna] of IDENTIDADES) {
        const [esquema, nombre] = nombres(tabla);
        const { rows } = await sql<{
          i: string;
        }>`SELECT is_identity AS i FROM information_schema.columns
          WHERE table_schema = ${esquema} AND table_name = ${nombre} AND column_name = ${columna}`.execute(
          bd.db,
        );
        expect(rows[0]?.i, `${tabla}.${columna}`).toBe("YES");
      }
    } finally {
      await bd.cerrar();
    }
  }, 60_000);

  it("conserva solo las 10 claves ajenas a la empresa, sin ON DELETE (NO ACTION), y la de históricos.idempresausuario es NOT VALID", async () => {
    const { bd, migrator } = await hasta0014();
    try {
      expect((await migrator.migrateUp()).error).toBeUndefined();
      const { rows } = await sql<{
        tabla: string;
        nombre: string;
        columna: string;
        borrado: string;
        validada: boolean;
        destino: string;
      }>`SELECT c.conrelid::regclass::text AS tabla, c.conname AS nombre, a.attname AS columna,
          c.confdeltype::text AS borrado, c.convalidated AS validada, c.confrelid::regclass::text AS destino
        FROM pg_constraint c JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = c.conkey[1]
        WHERE c.contype = 'f' AND c.conrelid::regclass::text = ANY(${Object.keys(TABLAS)}::text[])
        ORDER BY 1, 2`.execute(bd.db);
      expect(rows).toHaveLength(CLAVES_AJENAS.length);
      expect(rows.map((r) => r.nombre).sort()).toEqual(CLAVES_AJENAS.map(([, , n]) => n).sort());
      for (const [tabla, columna, nombre] of CLAVES_AJENAS) {
        const fk = rows.find((r) => r.nombre === nombre);
        expect(fk, nombre).toMatchObject({
          tabla,
          columna,
          borrado: "a",
          destino: "expedientes_legacy.tbsuministradores",
        });
        expect(fk?.validada, nombre).toBe(
          nombre !== "fk_tbusuarioshistoricos_idempresausuario_tbsuministradores",
        );
      }
      for (const quitada of CLAVES_QUITADAS) {
        expect(rows.map((r) => r.nombre)).not.toContain(quitada);
      }
    } finally {
      await bd.cerrar();
    }
  }, 60_000);

  it("un DELETE directo de una empresa que alguna de las seis tablas referencia lo rechaza la clave ajena y no borra nada", async () => {
    const bd = await crearBd();
    try {
      await sql`INSERT INTO expedientes_legacy.tbsuministradores (idsuministrador, nombre, cif)
        VALUES (99800001, 'UAT mig libre', 'UATM-1'), (99800002, 'UAT mig usada', 'UATM-2')`.execute(
        bd.db,
      );
      // Una fila de cada tabla que usa la empresa 99800002, una columna cada vez (las 10).
      const filas: Record<string, string> = {
        "gestion_riesgos_legacy.tbproyectosedicionessuministradores.idsuministrador":
          "INSERT INTO gestion_riesgos_legacy.tbproyectosedicionessuministradores (id, idsuministrador) VALUES (1, 99800002)",
        "hpst_legacy.tbusuarios.idempresahps":
          "INSERT INTO hpst_legacy.tbusuarios (id, idempresahps, idexpediente) VALUES (1, 99800002, NULL)",
        "hpst_legacy.tbusuarios.idempresausuario":
          "INSERT INTO hpst_legacy.tbusuarios (id, idempresausuario, idexpediente) VALUES (2, 99800002, NULL)",
        "hpst_legacy.tbusuarioshistoricos.idempresahps":
          "INSERT INTO hpst_legacy.tbusuarioshistoricos (id, idempresahps, idexpediente) VALUES (1, 99800002, NULL)",
        "hpst_legacy.tbusuarioshistoricos.idempresausuario":
          "INSERT INTO hpst_legacy.tbusuarioshistoricos (id, idempresausuario, idexpediente) VALUES (2, 99800002, NULL)",
        "hpst_legacy.tbusuariossica.idempresatramitadora":
          "INSERT INTO hpst_legacy.tbusuariossica (id, idempresatramitadora) VALUES ('a', 99800002)",
        "hpst_legacy.tbusuariossubcontratas.idempresatramitadora":
          "INSERT INTO hpst_legacy.tbusuariossubcontratas (idempresatramitadora, idexpediente) VALUES (99800002, NULL)",
        "hpst_legacy.tbusuariossubcontratas.idempresausuario":
          "INSERT INTO hpst_legacy.tbusuariossubcontratas (idempresausuario, idexpediente) VALUES (99800002, NULL)",
        "solicitudes_hps_legacy.tbsolicitudes.idempresatramitadora":
          "INSERT INTO solicitudes_hps_legacy.tbsolicitudes (idsolicitud, idempresatramitadora, idempresausuario, idexpediente) VALUES (1, 99800002, NULL, NULL)",
        "solicitudes_hps_legacy.tbsolicitudes.idempresausuario":
          "INSERT INTO solicitudes_hps_legacy.tbsolicitudes (idsolicitud, idempresausuario, idempresatramitadora, idexpediente) VALUES (2, 99800002, NULL, NULL)",
      };
      expect(Object.keys(filas)).toHaveLength(CLAVES_AJENAS.length);
      for (const insercion of Object.values(filas)) await sql.raw(insercion).execute(bd.db);

      // Las dos columnas de empresa de TbSolicitudes valen 0 por defecto (como en el ensayo): sin una empresa 0, no cabe omitirlas.
      await expect(
        sql
          .raw(
            "INSERT INTO solicitudes_hps_legacy.tbsolicitudes (idsolicitud, idexpediente) VALUES (3, NULL)",
          )
          .execute(bd.db),
      ).rejects.toMatchObject({ code: "23503" });

      // Una referencia a una empresa inexistente también se rechaza (la clave está validada).
      await expect(
        sql
          .raw(
            "INSERT INTO hpst_legacy.tbusuarios (id, idempresausuario, idexpediente) VALUES (3, 99899999, NULL)",
          )
          .execute(bd.db),
      ).rejects.toMatchObject({ code: "23503" });

      await expect(
        sql`DELETE FROM expedientes_legacy.tbsuministradores WHERE idsuministrador = 99800002`.execute(
          bd.db,
        ),
      ).rejects.toMatchObject({ code: "23503" });
      const { rows } = await sql<{ n: number }>`SELECT count(*)::int AS n
        FROM expedientes_legacy.tbsuministradores WHERE idsuministrador IN (99800001, 99800002)`.execute(
        bd.db,
      );
      expect(rows[0]?.n).toBe(2);
      // La libre sí se puede borrar.
      await sql`DELETE FROM expedientes_legacy.tbsuministradores WHERE idsuministrador = 99800001`.execute(
        bd.db,
      );
    } finally {
      await bd.cerrar();
    }
  }, 60_000);

  it("down() retira las seis tablas y los tres esquemas, solo en tests, y up() vuelve a crearlos", async () => {
    const { bd, migrator } = await hasta0014();
    try {
      expect((await migrator.migrateUp()).error).toBeUndefined();
      await sql`INSERT INTO hpst_legacy.tbusuarios (id, idexpediente) VALUES (1, NULL)`.execute(
        bd.db,
      );

      const bajada = await migrator.migrateDown();
      expect(bajada.error).toBeUndefined();
      expect(bajada.results?.[0]).toMatchObject({
        migrationName: "0015_replica_tablas_empresa",
        status: "Success",
      });
      expect(await esquemasExistentes(bd)).toEqual([]);
      // Las tablas de expedientes_legacy no se tocan.
      expect(
        (await sql`SELECT 1 FROM expedientes_legacy.tbsuministradores LIMIT 1`.execute(bd.db)).rows,
      ).toEqual([]);

      expect((await migrator.migrateUp()).error).toBeUndefined();
      expect(await esquemasExistentes(bd)).toEqual(ESQUEMAS);
    } finally {
      await bd.cerrar();
    }
  }, 60_000);

  it("la cadena web (la del PostgreSQL común) no crea esos esquemas ni esas tablas", async () => {
    const bd = await crearBd(false);
    try {
      expect((await crearMigratorWeb(bd.db).migrateToLatest()).error).toBeUndefined();
      expect(await esquemasExistentes(bd)).toEqual([]);
    } finally {
      await bd.cerrar();
    }
  }, 60_000);
});
