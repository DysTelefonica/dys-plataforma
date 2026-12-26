import { sql } from "kysely";
import { afterAll, beforeAll, expect, it } from "vitest";
import { type BdTemporal, crearBd } from "./pg.js";

let bd: BdTemporal;
beforeAll(async () => {
  bd = await crearBd(true);
});
afterAll(() => bd.cerrar());

const anotar = (
  actor: number | null,
  sujeto: number | null,
  modo: string,
  correlacion: string | null = "c1",
) =>
  sql`INSERT INTO noconformidades.auditoria (momento, actor_id, sujeto_id, modo, metodo, ruta, correlacion)
      VALUES (now(), ${actor}, ${sujeto}, ${modo}, 'GET', '/api/me', ${correlacion})`.execute(
    bd.db,
  );

it("guarda a las dos personas por su identificador, con la correlación de la petición", async () => {
  await anotar(1, 2, "ver");
  const { rows } = await sql`SELECT actor_id, sujeto_id, modo, correlacion
    FROM noconformidades.auditoria`.execute(bd.db);
  expect(rows).toEqual([{ actor_id: 1, sujeto_id: 2, modo: "ver", correlacion: "c1" }]);
});

it.each([
  ["sin quien actúa", null, 2, "ver"],
  ["sin la persona vista", 1, null, "ver"],
  ["con otro modo", 1, 2, "editar"],
  ["sin correlación", 1, 2, "ver", null],
])("rechaza una fila %s", async (_caso, actor, sujeto, modo, correlacion?: string | null) => {
  await expect(anotar(actor, sujeto, modo, correlacion)).rejects.toThrow();
});
