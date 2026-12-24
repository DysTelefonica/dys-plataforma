import { promises as fs } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { type Kysely, sql } from "kysely";
import {
  FileMigrationProvider,
  type Migration,
  type MigrationProvider,
  type MigrationResultSet,
  Migrator,
} from "kysely/migration";

/*
 * Dos cadenas de migraciones con un único registro (`expedientes.kysely_migration`, nombres 0001…0012;
 * antes estaba en `public`, de donde se adopta):
 *  - `migrations/web/`: esquema propio `expedientes`, aditivo. Es lo único que corre en el PostgreSQL común.
 *  - `migrations/replica/`: reproduce `expedientes_legacy` y solo construye bases desechables.
 * La cadena de la réplica incluye también la web, en el orden de siempre, de modo que una base
 * desechable acaba idéntica a la de antes y una base ya migrada con la cadena única se reconoce.
 */

const CARPETA = path.join(import.meta.dirname, "migrations");

/** Ajuste de base de datos con el que SANEAMIENTO marca el PostgreSQL común: `ALTER DATABASE … SET expedientes.base_comun = 'on'`. */
export const MARCA_BASE_COMUN = "expedientes.base_comun";

const proveedor = (carpeta: string) =>
  new FileMigrationProvider({
    fs,
    path,
    migrationFolder: path.join(CARPETA, carpeta),
    // Ruta absoluta de Windows (C:\...) no es una URL válida para import() dinámico.
    import: (ruta) => import(pathToFileURL(ruta).href),
  });

async function cargar(...carpetas: string[]): Promise<Record<string, Migration>> {
  const todas: Record<string, Migration> = {};
  for (const c of carpetas) Object.assign(todas, await proveedor(c).getMigrations());
  return todas;
}

const REGISTRO = "expedientes.kysely_migration";
/** Registro de la cadena única anterior; solo se lee, la web no crea ni toca nada en `public`. */
const REGISTRO_ANTIGUO = "public.kysely_migration";

const existeTabla = async <DB>(db: Kysely<DB>, nombre: string) =>
  (await sql<{ e: boolean }>`SELECT to_regclass(${nombre}) IS NOT NULL AS e`.execute(db)).rows[0]
    ?.e === true;

/** Nombres registrados: los del registro nuevo y, mientras este no tenga filas, los del antiguo. */
async function nombresRegistrados<DB>(db: Kysely<DB>): Promise<string[]> {
  if (await existeTabla(db, REGISTRO)) {
    const { rows } = await sql<{
      name: string;
    }>`SELECT name FROM expedientes.kysely_migration`.execute(db);
    if (rows.length > 0) return rows.map((r) => r.name);
  }
  if (!(await existeTabla(db, REGISTRO_ANTIGUO))) return [];
  const { rows } = await sql<{ name: string }>`SELECT name FROM public.kysely_migration`.execute(
    db,
  );
  return rows.map((r) => r.name);
}

/** Clave fija del cerrojo de sesión que serializa la adopción del registro antiguo entre procesos. */
const CLAVE_ADOPCION = 7421903110;

/**
 * Una base migrada con la cadena única tiene el registro en `public`. Si el registro nuevo está
 * vacío se copian sus filas con sus marcas de tiempo originales (Kysely ordena por ellas); el
 * antiguo queda intacto. Todo ocurre en una transacción con un cerrojo consultivo, de modo que
 * procesos concurrentes copian una sola vez. Las tablas se crean aquí, con el DDL de Kysely 0.29.9
 * (nunca con una operación de migración, que podría deshacer lo registrado); la fila del cerrojo
 * de Kysely la añade él mismo.
 */
async function adoptarRegistroAntiguo<DB>(db: Kysely<DB>): Promise<void> {
  await db.transaction().execute(async (trx) => {
    await sql`SELECT pg_advisory_xact_lock(${CLAVE_ADOPCION})`.execute(trx);
    await sql`CREATE SCHEMA IF NOT EXISTS expedientes`.execute(trx);
    if (!(await existeTabla(trx, REGISTRO_ANTIGUO))) return;
    await sql`CREATE TABLE IF NOT EXISTS expedientes.kysely_migration (
      name varchar(255) NOT NULL PRIMARY KEY, timestamp varchar(255) NOT NULL)`.execute(trx);
    await sql`CREATE TABLE IF NOT EXISTS expedientes.kysely_migration_lock (
      id varchar(255) NOT NULL PRIMARY KEY, is_locked integer NOT NULL DEFAULT 0)`.execute(trx);
    await sql`
      INSERT INTO expedientes.kysely_migration (name, timestamp)
      SELECT name, timestamp FROM public.kysely_migration
      WHERE NOT EXISTS (SELECT 1 FROM expedientes.kysely_migration)`.execute(trx);
  });
}

/**
 * La aplicación se niega a migrar esa base. Su texto lo escribimos aquí y no lleva datos: es el único mensaje de
 * error que `migrate.ts` enseña.
 */
export class MigracionRechazada extends Error {}

/**
 * Solo la cadena web. Kysely exige que toda migración ya registrada exista en el proveedor: las de
 * la réplica que consten en el registro (una base migrada con la cadena única) se declaran como
 * historial inerte. Nunca están pendientes y no se pueden ejecutar ni deshacer desde aquí.
 */
function proveedorWeb<DB>(db: Kysely<DB>): MigrationProvider {
  return {
    async getMigrations() {
      const web = await cargar("web");
      for (const nombre of await nombresRegistrados(db)) {
        if (nombre in web) continue;
        const rechazar = async () => {
          throw new MigracionRechazada(
            `La migración ${nombre} es de la réplica legacy: la web no la ejecuta.`,
          );
        };
        web[nombre] = { up: rechazar, down: rechazar };
      }
      return web;
    },
  };
}

const proveedorReplica: MigrationProvider = { getMigrations: () => cargar("web", "replica") };

type Previo = () => Promise<Error | undefined>;

/** Migrator que ejecuta una comprobación previa y no toca nada si esta devuelve un error. */
class MigratorConPrevio extends Migrator {
  readonly #previo: Previo;

  constructor(props: ConstructorParameters<typeof Migrator>[0], previo: Previo) {
    super(props);
    this.#previo = previo;
  }

  async #si(accion: () => Promise<MigrationResultSet>): Promise<MigrationResultSet> {
    // Como Kysely, nunca lanza: cualquier fallo vuelve como `{ error }`.
    try {
      const error = await this.#previo();
      return error ? { error } : await accion();
    } catch (error) {
      return { error };
    }
  }
  override migrateToLatest() {
    return this.#si(() => super.migrateToLatest());
  }
  override migrateTo(destino: Parameters<Migrator["migrateTo"]>[0]) {
    return this.#si(() => super.migrateTo(destino));
  }
  override migrateUp() {
    return this.#si(() => super.migrateUp());
  }
  override migrateDown() {
    return this.#si(() => super.migrateDown());
  }
}

/** Cadena web: el esquema `expedientes` es de la web y se crea si falta; no toca `*_legacy`. */
export function crearMigratorWeb<DB>(db: Kysely<DB>): Migrator {
  return new MigratorConPrevio(
    { db, provider: proveedorWeb(db), migrationTableSchema: "expedientes" },
    async () => {
      await adoptarRegistroAntiguo(db);
      return undefined;
    },
  );
}

/**
 * Comprobación de la cadena de la réplica (falla cerrado): se niega si la base lleva la marca de
 * base común o si `expedientes_legacy` ya tiene tablas y el registro no consta que las creara la
 * migración 0002, o si la base solo tiene la cadena web. Solo lee; no ejecuta DDL.
 */
export async function comprobarBaseDesechable<DB>(db: Kysely<DB>): Promise<Error | undefined> {
  const marca = await sql<{ valor: string | null }>`
    SELECT current_setting(${MARCA_BASE_COMUN}, true) AS valor`.execute(db);
  if (marca.rows[0]?.valor === "on") {
    return new MigracionRechazada(
      `La base lleva la marca de base común (${MARCA_BASE_COMUN}): las migraciones de la réplica legacy solo construyen bases desechables y no se ejecutan aquí.`,
    );
  }
  const tablas = await sql<{ n: number }>`
    SELECT count(*)::int AS n FROM pg_class c JOIN pg_namespace s ON s.oid = c.relnamespace
    WHERE s.nspname = 'expedientes_legacy' AND c.relkind IN ('r', 'p')`.execute(db);
  const registradas = await nombresRegistrados(db);
  const propias = registradas.includes("0002_expedientes_legacy");
  if ((tablas.rows[0]?.n ?? 0) > 0 && !propias) {
    return new MigracionRechazada(
      "El esquema expedientes_legacy ya contiene tablas que la réplica no ha creado: las migraciones de la réplica legacy solo construyen bases desechables y no se ejecutan aquí.",
    );
  }
  const web = Object.keys(await cargar("web"));
  if (!propias && registradas.some((n) => web.includes(n))) {
    return new MigracionRechazada(
      "La base se migró solo con la cadena web y la réplica legacy no se puede añadir después: use una base nueva y ejecute `pnpm db:migrate:replica`.",
    );
  }
  return undefined;
}

/** Cadena completa (web y réplica, en el orden de siempre) para bases desechables; falla cerrado. */
export function crearMigratorReplica<DB>(db: Kysely<DB>): Migrator {
  return new MigratorConPrevio(
    { db, provider: proveedorReplica, migrationTableSchema: "expedientes" },
    async () => {
      const error = await comprobarBaseDesechable(db);
      if (error) return error;
      await adoptarRegistroAntiguo(db);
      return undefined;
    },
  );
}
