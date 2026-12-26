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

it.each([
  ["cambiarla", "UPDATE noconformidades.auditoria SET actor_id = 3"],
  ["borrarla", "DELETE FROM noconformidades.auditoria"],
  ["vaciarla", "TRUNCATE noconformidades.auditoria"],
])("la base no deja %s", async (_caso, sentencia) => {
  await anotar(1, 2, "ver");
  const filas = () => sql`SELECT * FROM noconformidades.auditoria ORDER BY id`.execute(bd.db);
  const { rows: antes } = await filas();
  await expect(sql.raw(sentencia).execute(bd.db)).rejects.toThrow("solo admite inserciones");
  expect((await filas()).rows).toEqual(antes);
});
