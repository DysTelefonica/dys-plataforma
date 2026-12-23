import { sql } from "kysely";
import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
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
