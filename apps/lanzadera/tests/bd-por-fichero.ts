import { randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import { crearBd } from "@dys/pruebas-pg";
import { sql } from "kysely";
import { afterAll } from "vitest";
import { createDb } from "../src/server/db.js";
import { migrar } from "../src/server/migrator.js";
import { aplicarPermisosPropios } from "../src/server/permisos-rol-propio.js";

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

/*
 * El servidor de las pruebas (`crearApp`, `crearAppConTokens`) no se conecta con ese rol, que es dueño de todo, sino con
 * el que atiende: solo los permisos de los dos ficheros de `config/`. El rol desaparece con el PostgreSQL desechable.
 */
const atiende = new URL(bd.url);
atiende.username = `atiende_${randomBytes(6).toString("hex")}`;
atiende.password = randomBytes(12).toString("hex");
const legacy = readFileSync(new URL("../config/permisos-rol.sql", import.meta.url), "utf8");
await sql
  .raw(`CREATE ROLE ${atiende.username} LOGIN PASSWORD '${atiende.password}'`)
  .execute(bd.db);
await sql.raw(legacy.replaceAll("<rol>", atiende.username)).execute(bd.db);
await aplicarPermisosPropios(bd.db, atiende.username);
process.env.DATABASE_URL_ATIENDE = atiende.href;

afterAll(bd.cerrar);
