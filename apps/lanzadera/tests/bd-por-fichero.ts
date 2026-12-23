import { crearBd } from "@dys/pruebas-pg";
import { afterAll } from "vitest";
import { createDb } from "../src/server/db.js";
import { migrateToLatest } from "../src/server/migrator.js";

/*
 * Cada fichero de pruebas tiene su propia base migrada dentro del PostgreSQL desechable. Sustituye siempre
 * a la `DATABASE_URL` del entorno: las pruebas vacían tablas y nunca deben tocar otra base.
 */
const bd = await crearBd({
  conectar: createDb,
  migrar: async (db) => {
    const { error } = await migrateToLatest(db);
    if (error) throw error;
  },
});
process.env.DATABASE_URL = bd.url;
afterAll(bd.cerrar);
