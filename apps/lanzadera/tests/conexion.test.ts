import { createLogger } from "@dys/registro";
import { sql } from "kysely";
import { afterAll, expect, it } from "vitest";
import { loadDatabaseUrl } from "../src/server/config.js";
import { createDb } from "../src/server/db.js";

const url = loadDatabaseUrl();
const bd = { url, db: createDb(url) };
afterAll(() => bd.db.destroy());

// Con registro también sale `dependency.call`, la línea de siempre de cada consulta fallida: esa no se cuenta.
function conRegistro() {
  const lineas: string[] = [];
  const destino = { write: (linea: string) => void lineas.push(linea) };
  const logger = createLogger({
    serviceName: "prueba",
    environment: "test",
    stdout: destino,
    stderr: destino,
  });
  return {
    db: createDb(bd.url, { logger }),
    avisos: () =>
      lineas.filter((linea) => /dependency\.(connection_closed|pool_error)/.test(linea)),
  };
}

it.each([
  ["parada", "SELECT 1"],
  ["con una consulta en curso", "SELECT pg_sleep(5)"],
])(
  "perder una conexión %s en una transacción solo hace fallar esa transacción",
  async (caso, consulta) => {
    await sql`CREATE TABLE IF NOT EXISTS public.prueba_conexion (n int)`.execute(bd.db);
    const { db, avisos } = conRegistro();
    const sinAtender: unknown[] = [];
    const alFallar = (error: unknown) => void sinAtender.push(error);
    process.on("uncaughtException", alFallar);
    try {
      const cortada = db.transaction().execute(async (trx) => {
        const { rows } = await sql<{ pid: number }>`SELECT pg_backend_pid() AS pid`.execute(trx);
        await sql`INSERT INTO public.prueba_conexion VALUES (1)`.execute(trx);
        const cortar = async () => {
          await new Promise((sigue) => setTimeout(sigue, 200));
          await sql`SELECT pg_terminate_backend(${rows[0]?.pid})`.execute(bd.db);
          await new Promise((sigue) => setTimeout(sigue, 300));
        };
        // Sin ninguna consulta en curso es cuando el error no tiene quien lo reciba.
        if (caso === "parada") await cortar();
        await Promise.all([
          sql.raw(consulta).execute(trx),
          caso === "parada" ? undefined : cortar(),
        ]);
      });
      await expect(cortada).rejects.toThrow();
      expect(sinAtender).toEqual([]);
      // La siguiente responde, y de la cortada no ha quedado nada.
      const { rows } = await sql`SELECT n FROM public.prueba_conexion`.execute(db);
      expect(rows).toEqual([]);
      expect(avisos()).toHaveLength(1);
      const { hostname, port, pathname } = new URL(bd.url);
      for (const dato of [hostname, port, pathname.slice(1)])
        expect(avisos()[0]).not.toContain(dato);
    } finally {
      process.off("uncaughtException", alFallar);
      await db.destroy();
    }
  },
);

it("perder una conexión libre se registra como hasta ahora", async () => {
  const { db, avisos } = conRegistro();
  const sinAtender: unknown[] = [];
  const alFallar = (error: unknown) => void sinAtender.push(error);
  process.on("uncaughtException", alFallar);
  try {
    const { rows } = await sql<{ pid: number }>`SELECT pg_backend_pid() AS pid`.execute(db);
    await sql`SELECT pg_terminate_backend(${rows[0]?.pid})`.execute(bd.db);
    await new Promise((sigue) => setTimeout(sigue, 300));
    expect(sinAtender).toEqual([]);
    expect((await sql`SELECT 1 AS n`.execute(db)).rows).toEqual([{ n: 1 }]);
    expect(avisos()).toHaveLength(1);
    expect(avisos()[0]).toContain("dependency.pool_error");
  } finally {
    process.off("uncaughtException", alFallar);
    await db.destroy();
  }
});
