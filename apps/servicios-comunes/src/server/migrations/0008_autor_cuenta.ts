import { type Kysely, sql } from "kysely";

/*
 * La cuenta de quien dio de alta la tarea, para saber quién propuso y por tanto quién envía la ficha de prueba. Solo se
 * añade: una columna que admite vacío. No se rellena en las tareas que ya había (su autor solo consta por el nombre) ni
 * en las que da de alta un cliente máquina: ahí queda vacía y solo la administración general envía su ficha.
 */
export async function up(db: Kysely<unknown>): Promise<void> {
  await sql`ALTER TABLE desarrollo.tareas ADD COLUMN autor_id text`.execute(db);
}

/** Solo para desarrollo y pruebas: borra la cuenta guardada de cada tarea. */
export async function down(db: Kysely<unknown>): Promise<void> {
  if (process.env.NODE_ENV !== "development" && process.env.NODE_ENV !== "test") {
    throw new Error("down solo se admite en development y test");
  }
  await sql`ALTER TABLE desarrollo.tareas DROP COLUMN autor_id`.execute(db);
}
