import { sql } from "kysely";
import { afterAll, beforeAll, expect, it } from "vitest";
import { type BdTemporal, crearBd } from "./pg.js";

let bd: BdTemporal;
beforeAll(async () => {
  bd = await crearBd(true);
});
afterAll(() => bd.cerrar());

const anotar = (actor: number | null, sujeto: number | null, modo: string) =>
  sql`INSERT INTO noconformidades.auditoria (momento, actor_id, sujeto_id, modo, metodo, ruta)
      VALUES (now(), ${actor}, ${sujeto}, ${modo}, 'GET', '/api/me')`.execute(bd.db);

it("guarda a las dos personas por su identificador, con el resultado pendiente", async () => {
  await anotar(1, 2, "ver");
  const { rows } = await sql`SELECT actor_id, sujeto_id, modo, resultado
    FROM noconformidades.auditoria`.execute(bd.db);
  expect(rows).toEqual([{ actor_id: 1, sujeto_id: 2, modo: "ver", resultado: null }]);
});

it.each([
  ["sin quien actúa", null, 2, "ver"],
  ["sin la persona vista", 1, null, "ver"],
  ["con otro modo", 1, 2, "editar"],
])("rechaza una fila %s", async (_caso, actor, sujeto, modo) => {
  await expect(anotar(actor, sujeto, modo)).rejects.toThrow();
});
