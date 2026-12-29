import { crearBd } from "@dys/pruebas-pg";
import pg from "pg";
import { expect, it } from "vitest";
import { createDb } from "../src/server/db.js";

it("al borrar la base de pruebas se espera a las conexiones que se están cerrando, sin cortarlas", async () => {
  const bd = await crearBd({ conectar: createDb, migrar: async () => {} });
  const rezagada = new pg.Client({ connectionString: bd.url });
  const errores: string[] = [];
  rezagada.on("error", (e: Error & { code?: string }) => errores.push(e.code ?? e.message));
  await rezagada.connect();

  const cierre = bd.cerrar();
  await new Promise((listo) => setTimeout(listo, 300));
  await rezagada.end();
  await cierre;

  expect(errores).toEqual([]);
});
