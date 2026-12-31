import { randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import { createLogger } from "@dys/registro";
import { sql } from "kysely";
import { createDb, type Database } from "../../src/server/db.js";
import type { BdTemporal } from "./pg.js";

const PERMISOS = new URL("../../config/permisos-rol.sql", import.meta.url);

/** Applies every GRANT statement from config/permisos-rol.sql to `rol`. */
export async function darPermisos(rol: string, ejecutar: (orden: string) => Promise<unknown>) {
  for (const orden of readFileSync(PERMISOS, "utf8").split("\n")) {
    if (orden.startsWith("GRANT ")) await ejecutar(orden.replaceAll("<rol>", rol));
  }
}

/**
 * Connects as a login role holding only the grants in config/permisos-rol.sql, so a route that
 * writes without its GRANT fails with 42501 instead of passing as the database owner.
 */
export async function conectarConRolRestringido(bd: BdTemporal) {
  const rol = `gr_${randomBytes(6).toString("hex")}`;
  const clave = randomBytes(12).toString("hex");
  await sql.raw(`CREATE ROLE ${rol} LOGIN PASSWORD '${clave}'`).execute(bd.db);
  await darPermisos(rol, (orden) => sql.raw(orden).execute(bd.db));
  const url = new URL(bd.url);
  url.username = rol;
  url.password = clave;
  return {
    db: createDb<Database>(
      url.toString(),
      createLogger({ serviceName: "prueba", environment: "test", enabled: false }),
    ),
    retirarRol: async () => {
      await sql.raw(`DROP OWNED BY ${rol}`).execute(bd.db);
      await sql.raw(`DROP ROLE ${rol}`).execute(bd.db);
    },
  };
}
