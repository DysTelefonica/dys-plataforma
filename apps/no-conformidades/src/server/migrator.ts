import { promises as fs } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { type Kysely, sql } from "kysely";
import { FileMigrationProvider, type MigrationResultSet, Migrator } from "kysely/migration";

/*
 * Dos cadenas de migraciones, cada una con su registro en el esquema propio `noconformidades`:
 *  - `migrations/web/`: el esquema propio. Es lo único que corre en el PostgreSQL común.
 *  - `migrations/replica/`: reproduce los esquemas `*_legacy` y solo construye bases desechables.
 */
const REGISTROS = { web: "kysely_migration", replica: "kysely_migration_replica" };
type Cadena = keyof typeof REGISTROS;

/** Los esquemas de la réplica y la migración que crea las tablas de cada uno. */
const OTRAS_APLICACIONES = "0002_otras_aplicaciones_legacy";
const CREADO_POR = {
  noconformidades_legacy: "0001_noconformidades_legacy",
  expedientes_legacy: OTRAS_APLICACIONES,
  gestion_riesgos_legacy: OTRAS_APLICACIONES,
  lanzadera_legacy: OTRAS_APLICACIONES,
  correos_legacy: "0004_cola_de_correo",
};

/** Ajuste de base de datos con el que se marca el PostgreSQL común: `ALTER DATABASE … SET noconformidades.base_comun = 'on'`. */
const MARCA_BASE_COMUN = "noconformidades.base_comun";

/**
 * La aplicación se niega a migrar o sembrar esa base. Su texto lo escribimos aquí y no lleva datos: es el único mensaje
 * de error que `migrate.ts` y `seed.ts` enseñan.
 */
export class MigracionRechazada extends Error {}

export const proveedor = (cadena: Cadena) =>
  new FileMigrationProvider({
    fs,
    path,
    migrationFolder: path.join(import.meta.dirname, "migrations", cadena),
    // Ruta absoluta de Windows (C:\...) no es una URL válida para import() dinámico.
    import: (ruta) => import(pathToFileURL(ruta).href),
  });

const migrar = (db: Kysely<unknown>, cadena: Cadena): Promise<MigrationResultSet> =>
  new Migrator({
    db,
    provider: proveedor(cadena),
    migrationTableSchema: "noconformidades",
    migrationTableName: REGISTROS[cadena],
  }).migrateToLatest();

async function rechazarBaseComun(db: Kysely<unknown>): Promise<void> {
  const marca = await sql<{ valor: string | null }>`
    SELECT current_setting(${MARCA_BASE_COMUN}, true) AS valor`.execute(db);
  if (marca.rows[0]?.valor === "on") {
    throw new MigracionRechazada(
      `La base lleva la marca de base común (${MARCA_BASE_COMUN}): la réplica y la semilla solo sirven para bases desechables y no se ejecutan aquí.`,
    );
  }
}

/** Las migraciones de la réplica que constan como aplicadas en su registro; ninguna si no hay registro. */
async function replicaAplicada(db: Kysely<unknown>): Promise<string[]> {
  const registro = `noconformidades.${REGISTROS.replica}`;
  const { rows } = await sql<{ existe: boolean }>`
    SELECT to_regclass(${registro}) IS NOT NULL AS existe`.execute(db);
  if (!rows[0]?.existe) return [];
  const aplicadas = await sql<{ name: string }>`SELECT name FROM ${sql.table(registro)}`.execute(
    db,
  );
  return aplicadas.rows.map((r) => r.name);
}

/** Falla cerrado y solo lee: lanza si la base es la común o si un esquema de la réplica tiene tablas ajenas. */
async function exigirBaseDesechable(db: Kysely<unknown>): Promise<void> {
  await rechazarBaseComun(db);
  const aplicadas = await replicaAplicada(db);
  const { rows } = await sql<{ esquema: string }>`
    SELECT DISTINCT s.nspname AS esquema FROM pg_class c JOIN pg_namespace s ON s.oid = c.relnamespace
    WHERE c.relkind IN ('r', 'p')`.execute(db);
  const conTablas = new Set(rows.map((r) => r.esquema));
  for (const [esquema, migracion] of Object.entries(CREADO_POR)) {
    if (conTablas.has(esquema) && !aplicadas.includes(migracion)) {
      throw new MigracionRechazada(
        `El esquema ${esquema} ya contiene tablas que la réplica no ha creado: solo construye bases desechables y no se ejecuta aquí.`,
      );
    }
  }
}

/** Para la semilla. Que una tabla esté vacía no prueba nada: tiene que constar que la réplica creó todas. Solo lee. */
export async function exigirReplica(db: Kysely<unknown>): Promise<void> {
  await rechazarBaseComun(db);
  const aplicadas = await replicaAplicada(db);
  if (!Object.values(CREADO_POR).every((migracion) => aplicadas.includes(migracion))) {
    throw new MigracionRechazada(
      "En esta base no consta que la réplica haya creado las tablas legacy: la semilla solo sirve para bases desechables y no se ejecuta aquí.",
    );
  }
}

/** Solo el esquema propio; nunca toca `*_legacy`. */
export const migrarWeb = (db: Kysely<unknown>) => migrar(db, "web");

/** La réplica y después el esquema propio, para bases desechables. Como Kysely, no lanza: devuelve `{ error }`. */
export async function migrarReplica(db: Kysely<unknown>): Promise<MigrationResultSet> {
  try {
    await exigirBaseDesechable(db);
  } catch (error) {
    return { error };
  }
  const replica = await migrar(db, "replica");
  if (replica.error) return replica;
  const web = await migrarWeb(db);
  return { ...web, results: [...(replica.results ?? []), ...(web.results ?? [])] };
}
