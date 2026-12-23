import { crearBd } from "@dys/pruebas-pg";
import { afterAll } from "vitest";
import { createDb } from "../src/server/db.js";
import { migrar } from "../src/server/migrator.js";

/*
 * Cada fichero de pruebas tiene su propia base migrada, con la réplica de `lanzadera_legacy`, dentro del PostgreSQL desechable. Sustituye siempre
 * a la `DATABASE_URL` del entorno: las pruebas vacían tablas y nunca deben tocar otra base.
 */
const bd = await crearBd({
  conectar: createDb,
  migrar: async (db) => {
    const { error } = await migrar(db, { replica: true });
    if (error) throw error;
  },
});
process.env.DATABASE_URL = bd.url;
afterAll(bd.cerrar);
