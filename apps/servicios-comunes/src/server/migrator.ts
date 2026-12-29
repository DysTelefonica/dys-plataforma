import type { Kysely } from "kysely";
import { type Migration, Migrator } from "kysely/migration";
import * as m0001 from "./migrations/0001_esquema.js";
import * as m0002 from "./migrations/0002_tablero.js";
import * as m0003 from "./migrations/0003_clientes.js";
import * as m0004 from "./migrations/0004_catalogo.js";
import * as m0005 from "./migrations/0005_retirar_pantallazo.js";
import * as m0006 from "./migrations/0006_respuestas_quitadas.js";
import * as m0007 from "./migrations/0007_recolocar.js";
import * as m0008 from "./migrations/0008_autor_cuenta.js";
import * as m0009 from "./migrations/0009_editar.js";
import * as m0010 from "./migrations/0010_asistente.js";
import * as m0011 from "./migrations/0011_confirmaciones_pendientes.js";
import * as m0012 from "./migrations/0012_vinculos_commit.js";

/** Esquema del PostgreSQL común que es de esta aplicación; es el único que toca. */
export const ESQUEMA = "desarrollo";

const migraciones: Record<string, Migration> = {
  "0001_esquema": m0001,
  "0002_tablero": m0002,
  "0003_clientes": m0003,
  "0004_catalogo": m0004,
  "0005_retirar_pantallazo": m0005,
  "0006_respuestas_quitadas": m0006,
  "0007_recolocar": m0007,
  "0008_autor_cuenta": m0008,
  "0009_editar": m0009,
  "0010_asistente": m0010,
  "0011_confirmaciones_pendientes": m0011,
  "0012_vinculos_commit": m0012,
};

/** Las migraciones y su registro (`desarrollo.kysely_migration`) viven solo en el esquema propio. */
export function crearMigrator<DB>(db: Kysely<DB>): Migrator {
  return new Migrator({
    db,
    provider: { getMigrations: async () => migraciones },
    migrationTableSchema: ESQUEMA,
  });
}
