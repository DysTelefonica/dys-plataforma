import { sql } from "kysely";
import { afterAll, beforeAll, expect, it } from "vitest";
import { sembrar } from "../../src/server/seed-datos.js";
import { type BdTemporal, crearBd } from "./pg.js";

const HOY = "2026-03-15";
let bd: BdTemporal;
beforeAll(async () => {
  bd = await crearBd(true);
  await sembrar(bd.db, HOY);
});
afterAll(() => bd.cerrar());

const nuevaAccion = (nc: number, numero: number, texto = `Alta ${nc}.${numero}`) => sql<{
  id: number;
}>`
  INSERT INTO noconformidades_legacy.tbncaccioncorrectivas
    (idnoconformidad, naccion, accioncorrectiva, fechaaccioncorrectiva)
  VALUES (${nc}, ${numero}, ${texto}, ${HOY})
  RETURNING idaccioncorrectiva AS id`;

it("tras la semilla, el contador de cada tabla da un número que nadie tiene, también al repetirla", async () => {
  await sembrar(bd.db, HOY);
  const { rows } = await sql<{ tabla: string; columna: string }>`
    SELECT table_schema || '.' || table_name AS tabla, column_name AS columna
    FROM information_schema.columns
    WHERE table_schema = 'noconformidades_legacy' AND is_identity = 'YES'`.execute(bd.db);
  expect(rows.length).toBe(16);
  for (const { tabla, columna } of rows) {
    const { rows: siguiente } = await sql<{ libre: boolean }>`
      SELECT nextval(pg_get_serial_sequence(${tabla}, ${columna}))
        > coalesce((SELECT max(${sql.ref(columna)}) FROM ${sql.table(tabla)}), 0) AS libre`.execute(
      bd.db,
    );
    expect([tabla, siguiente[0]?.libre]).toEqual([tabla, true]);
  }
});

it("repetir la semilla no hace bajar el contador", async () => {
  const siguiente = async () =>
    Number(
      (
        await sql<{ n: string }>`
          SELECT nextval(pg_get_serial_sequence('noconformidades_legacy.tblog', 'idlog')) AS n`.execute(
          bd.db,
        )
      ).rows[0]?.n,
    );
  const antes = await siguiente();
  await sembrar(bd.db, HOY);
  expect(await siguiente()).toBe(antes + 1);
});

it("tampoco baja si solo queda la fila 1 y las siguientes se borraron", async () => {
  await sql`INSERT INTO noconformidades_legacy.tblogcache (idlog, idnoconformidad) VALUES (1, 1)`.execute(
    bd.db,
  );
  await sql`SELECT setval(pg_get_serial_sequence('noconformidades_legacy.tblogcache', 'idlog'), 5)`.execute(
    bd.db,
  );
  await sembrar(bd.db, HOY);
  const { rows } = await sql<{ id: number }>`
    INSERT INTO noconformidades_legacy.tblogcache (idnoconformidad) VALUES (1)
    RETURNING idlog AS id`.execute(bd.db);
  expect(rows[0]?.id).toBe(6);
});

it("dos altas a la vez reciben identificadores distintos", async () => {
  const ids = await Promise.all([1, 2, 3, 4].map((n) => nuevaAccion(1, n).execute(bd.db)));
  expect(new Set(ids.map((r) => r.rows[0]?.id)).size).toBe(4);
});

it("dos altas a la vez con el mismo número: entra una y la otra se rechaza", async () => {
  const altas = await Promise.allSettled(
    ["Una", "Otra"].map((texto) => nuevaAccion(2, 7, texto).execute(bd.db)),
  );
  const rechazadas = altas.flatMap((a) => (a.status === "rejected" ? [a.reason] : []));
  expect(rechazadas).toHaveLength(1);
  // El que tendrá que reintentar la web, y ningún otro.
  expect(rechazadas[0]).toMatchObject({
    code: "23505",
    constraint: "tbncaccioncorrectivas_numeracion",
  });
});

it("la misma acción con otro número la rechaza el índice del Access, que no se arregla reintentando", async () => {
  await nuevaAccion(3, 8, "Repetida").execute(bd.db);
  await expect(nuevaAccion(3, 9, "Repetida").execute(bd.db)).rejects.toMatchObject({
    code: "23505",
    constraint: "tbncaccioncorrectivas_segunda",
  });
});
