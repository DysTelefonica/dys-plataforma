import { createLogger } from "@dys/registro";
import { sql } from "kysely";
import { afterAll, beforeAll, expect, it } from "vitest";
import { createDb } from "../../src/server/db.js";
import { type BdTemporal, crearBd } from "./pg.js";

let bd: BdTemporal;
beforeAll(async () => {
  bd = await crearBd(false);
});
afterAll(() => bd.cerrar());

it("perder una conexión en mitad de una transacción solo hace fallar esa transacción", async () => {
  const lineas: string[] = [];
  const destino = { write: (linea: string) => void lineas.push(linea) };
  const db = createDb(
    bd.url,
    createLogger({
      serviceName: "prueba",
      environment: "test",
      stdout: destino,
      stderr: destino,
    }),
  );
  const sinAtender: unknown[] = [];
  const alFallar = (error: unknown) => void sinAtender.push(error);
  process.on("uncaughtException", alFallar);
  try {
    const cortada = db.transaction().execute(async (trx) => {
      const { rows } = await sql<{ pid: number }>`SELECT pg_backend_pid() AS pid`.execute(trx);
      await sql`SELECT pg_terminate_backend(${rows[0]?.pid})`.execute(bd.db);
      // Sin ninguna consulta en curso: es cuando el error no tiene quien lo reciba.
      await new Promise((sigue) => setTimeout(sigue, 300));
      await sql`SELECT 1`.execute(trx);
    });
    await expect(cortada).rejects.toThrow();
    expect(sinAtender).toEqual([]);
    expect((await sql<{ n: number }>`SELECT 1 AS n`.execute(db)).rows).toEqual([{ n: 1 }]);
  } finally {
    process.off("uncaughtException", alFallar);
    await db.destroy();
  }
});
