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

it.each([
  ["idle", "SELECT 1"],
  ["with a query running", "SELECT pg_sleep(5)"],
])("losing a connection %s in a transaction only fails that transaction", async (kind, query) => {
  await sql`CREATE TABLE IF NOT EXISTS public.connection_test (n int)`.execute(bd.db);
  const lines: string[] = [];
  const sink = { write: (line: string) => void lines.push(line) };
  const db = createDb(
    bd.url,
    createLogger({
      serviceName: "prueba",
      environment: "test",
      stdout: sink,
      stderr: sink,
    }),
  );
  const unhandled: unknown[] = [];
  const onError = (error: unknown) => void unhandled.push(error);
  process.on("uncaughtException", onError);
  try {
    const cut = db.transaction().execute(async (trx) => {
      const { rows } = await sql<{ pid: number }>`SELECT pg_backend_pid() AS pid`.execute(trx);
      await sql`INSERT INTO public.connection_test VALUES (1)`.execute(trx);
      const cutIt = async () => {
        await new Promise((done) => setTimeout(done, 200));
        await sql`SELECT pg_terminate_backend(${rows[0]?.pid})`.execute(bd.db);
        await new Promise((done) => setTimeout(done, 300));
      };
      // Without a query running nobody receives the error.
      if (kind === "idle") await cutIt();
      await Promise.all([sql.raw(query).execute(trx), kind === "idle" ? undefined : cutIt()]);
    });
    await expect(cut).rejects.toThrow();
    expect(unhandled).toEqual([]);
    // The next one answers, and nothing is left of the one that was cut.
    const { rows } = await sql`SELECT n FROM public.connection_test`.execute(db);
    expect(rows).toEqual([]);
    const warnings = lines.filter((line) => line.includes("dependency."));
    expect(warnings).toHaveLength(1);
    const { hostname, port, pathname } = new URL(bd.url);
    for (const part of [hostname, port, pathname.slice(1)]) expect(warnings[0]).not.toContain(part);
  } finally {
    process.off("uncaughtException", onError);
    await db.destroy();
  }
});
