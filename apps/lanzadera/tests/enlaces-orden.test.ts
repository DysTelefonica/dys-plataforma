import type { Kysely } from "kysely";
import { sql } from "kysely";
import { expect, it } from "vitest";
import type { Database } from "../src/server/db.js";
import { cancelarEnlaces, crearEnlace, usarEnlace } from "../src/server/enlaces.js";
import { conBd, contrasenaNueva, crearApp, LUCIA } from "./helpers.js";

const AHORA = new Date("2030-03-01T10:00:00Z");

/** Espera a que alguna conexión de esta base esté parada en un bloqueo. */
async function hayAlguienEsperando(db: Kysely<Database>): Promise<void> {
  for (let i = 0; i < 200; i++) {
    const { rows } = await sql`SELECT 1 FROM pg_stat_activity
      WHERE datname = current_database() AND wait_event_type = 'Lock'`.execute(db);
    if (rows.length > 0) return;
    await new Promise((r) => setTimeout(r, 25));
  }
  throw new Error("Nadie ha llegado a esperar");
}

it("usar un enlace mientras se cancela no se interbloquea: gana la cancelación", async () => {
  // Siembra las cuentas de prueba.
  await (await crearApp()).close();
  await conBd(async (db) => {
    const { id: usuarioId, password_hash: antes } = await db
      .selectFrom("usuarios")
      .select(["id", "password_hash"])
      .where("email", "=", LUCIA)
      .executeTakeFirstOrThrow();
    const { token } = await db
      .transaction()
      .execute((trx) => crearEnlace(trx, { usuarioId, actorId: null, ahora: AHORA }));

    // Lo mismo que hacen cambiar la contraseña propia y crear otro enlace: primero la persona, luego sus enlaces.
    let uso: ReturnType<typeof usarEnlace> | undefined;
    const canceladas = await db.transaction().execute(async (trx) => {
      await trx
        .selectFrom("usuarios")
        .select("id")
        .where("id", "=", usuarioId)
        .forUpdate()
        .execute();
      uso = usarEnlace(db, { token, password: contrasenaNueva(), ahora: AHORA });
      uso.catch(() => undefined);
      await hayAlguienEsperando(db);
      return cancelarEnlaces(trx, usuarioId, AHORA);
    });

    expect(canceladas).toBe(1);
    expect(await uso).toEqual({ tipo: "enlace-no-valido" });
    const { password_hash: despues } = await db
      .selectFrom("usuarios")
      .select("password_hash")
      .where("id", "=", usuarioId)
      .executeTakeFirstOrThrow();
    expect(despues).toBe(antes);
  });
});
