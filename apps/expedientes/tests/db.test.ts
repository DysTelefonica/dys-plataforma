import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { sql } from "kysely";
import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createDb } from "../src/server/db.js";
import { createLogger } from "../src/server/logging/index.js";
import { type BdTemporal, crearBd } from "./pg.js";

let bd: BdTemporal;

beforeAll(async () => {
  bd = await crearBd(false);
});

afterAll(async () => {
  await bd.cerrar();
});

describe("createDb", () => {
  it("no tumba el proceso si PostgreSQL corta una conexión inactiva (57P01) y recupera el pool", async () => {
    const { rows } = await sql<{ pid: number }>`SELECT pg_backend_pid() AS pid`.execute(bd.db);
    const pid = rows[0]?.pid;
    expect(pid).toBeTypeOf("number");

    const admin = new pg.Client({ connectionString: bd.url });
    await admin.connect();
    try {
      await admin.query("SELECT pg_terminate_backend($1)", [pid]);
    } finally {
      await admin.end();
    }

    // Dar margen a que el socket reciba el 57P01 en estado inactivo.
    await new Promise((r) => setTimeout(r, 150));

    const res = await sql<{ ok: number }>`SELECT 1 AS ok`.execute(bd.db);
    expect(res.rows).toEqual([{ ok: 1 }]);
  });
});

describe("createDb: plazo de transacción inactiva (idle_in_transaction_session_timeout)", () => {
  const plazo = async (db: typeof bd.db) =>
    (
      await sql<{
        v: string;
      }>`SELECT current_setting('idle_in_transaction_session_timeout') AS v`.execute(db)
    ).rows[0]?.v;

  it("sin la opción (migraciones, semilla y órdenes de consola) la base no pone plazo", async () => {
    const db = createDb(bd.url);
    try {
      expect(await plazo(db)).toBe("0");
    } finally {
      await db.destroy();
    }
  });

  it("con la opción, la base corta la transacción que se queda inactiva y el pool sigue sirviendo", async () => {
    const lineas: string[] = [];
    const logger = createLogger({
      serviceName: "expedientes-web",
      environment: "test",
      stdout: { write: (l) => lineas.push(l) },
      stderr: { write: (l) => lineas.push(l) },
    });
    const db = createDb(bd.url, { logger, idleInTransactionTimeoutMs: 300 });
    try {
      expect(await plazo(db)).toBe("300ms");
      await expect(
        db.transaction().execute(async (trx) => {
          await sql`SELECT 1`.execute(trx);
          await new Promise((r) => setTimeout(r, 1_000));
          await sql`SELECT 2`.execute(trx);
        }),
      ).rejects.toThrow();
      // El corte no tumba el proceso (una excepción sin capturar fallaría la ejecución) y queda en el registro.
      expect(lineas.join("")).toContain("PostgreSQL closed a connection in use");
      expect((await sql<{ ok: number }>`SELECT 1 AS ok`.execute(db)).rows).toEqual([{ ok: 1 }]);
      // Una consulta larga no está inactiva: el plazo no la corta.
      const larga = await sql<{ ok: number }>`SELECT 1 AS ok FROM pg_sleep(0.6)`.execute(db);
      expect(larga.rows).toEqual([{ ok: 1 }]);
    } finally {
      await db.destroy();
    }
  });

  it("solo el servidor lo pide: ningún otro punto de entrada que comparte createDb pasa la opción", async () => {
    const aqui = join(import.meta.dirname, "..");
    const conLaOpcion: string[] = [];
    for (const carpeta of ["src/server", "scripts"]) {
      for (const f of await readdir(join(aqui, carpeta), { recursive: true })) {
        if (!f.endsWith(".ts")) continue;
        const texto = await readFile(join(aqui, carpeta, f), "utf8");
        if (texto.includes("idleInTransactionTimeoutMs")) conLaOpcion.push(`${carpeta}/${f}`);
      }
    }
    expect(conLaOpcion.sort()).toEqual(["src/server/db.ts", "src/server/index.ts"]);
  });
});
