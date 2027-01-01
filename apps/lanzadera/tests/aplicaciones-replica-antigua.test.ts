import type { FastifyInstance } from "fastify";
import { sql } from "kysely";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { createDb } from "../src/server/db.js";
import { sembrar } from "../src/server/seed-datos.js";
import {
  CREDENCIALES,
  conBd,
  construirApp,
  limpiarSuplantaciones,
  MARTA,
  registroEnMemoria,
  SESSION_SECRET,
  sesionDe,
} from "./helpers.js";

/*
 * Una réplica de una versión anterior, arrancada SIN MIGRAR_REPLICA: la web no ejecuta DDL, y la ficha de una
 * aplicación dice con claridad que los datos no están al día en lugar de fallar con un error genérico.
 */
const ID = 9300;
const NOMBRE = "Aplicación de réplica antigua";
const NUEVAS = [
  "nombreejecutable",
  "nombrearchivodatos",
  "pass",
  "nombrecarpeta",
  "nombrefuncionpublicacion",
  "nombrecarpetatemporal",
  "nombreiconoparaarbol",
  "nombreicono",
  "nombreiconolanzadera",
  "ejecucionenoficina",
  "nombrecarpetadocumentacion",
  "nombredirectorioiconos",
  "nombredirectorioayuda",
  "nombredirectoriorecursos",
  "urldirectorioiconoaplicacion",
  "coniconoenlanzadera",
  "comando",
];
const MENSAJE =
  "Los datos de las aplicaciones de esta instalación no están actualizados. Avise a quien la administra.";

const columnas = () =>
  conBd(async (db) =>
    (
      await sql<{ n: string }>`SELECT column_name AS n FROM information_schema.columns
        WHERE table_schema = 'lanzadera_legacy' AND table_name = 'tbaplicaciones'
        ORDER BY ordinal_position`.execute(db)
    ).rows.map((r) => r.n),
  );

beforeAll(async () => {
  await conBd(async (db) => {
    // Las personas se siembran antes de dejar la réplica antigua: la siembra pone las filas completas.
    await sembrar(db, CREDENCIALES);
    await sql
      .raw(
        `ALTER TABLE lanzadera_legacy.tbaplicaciones ${NUEVAS.map((c) => `DROP COLUMN ${c}`).join(", ")}`,
      )
      .execute(db);
    await sql`INSERT INTO lanzadera_legacy.tbaplicaciones (idaplicacion, nombreaplicacion, nombrecorto)
      VALUES (${ID}, ${NOMBRE}, 'Antigua')`.execute(db);
  });
});

let app: FastifyInstance;
afterEach(() => app.close());

describe("réplica anterior sin MIGRAR_REPLICA", () => {
  it("la ficha responde 503 con un mensaje claro y una sola línea de registro, sin DDL; la lista sigue funcionando", async () => {
    await limpiarSuplantaciones();
    const registro = registroEnMemoria();
    app = await construirApp({
      commit: "test",
      db: createDb(process.env.DATABASE_URL ?? ""),
      sessionSecret: SESSION_SECRET,
      logger: registro.logger,
    });
    const { cookie } = await sesionDe(app, MARTA);
    const antes = await columnas();
    const ficha = await app.inject({
      method: "GET",
      url: `/api/admin/aplicaciones/${ID}`,
      headers: { cookie },
    });
    expect(ficha.statusCode, ficha.body).toBe(503);
    expect(ficha.json()).toEqual({ error: MENSAJE });
    const lineas = registro.lineas.filter((l) => l.includes("no están actualizados"));
    expect(lineas).toHaveLength(1);
    expect(lineas[0]).not.toContain(NOMBRE);
    expect(lineas[0]).not.toMatch(/comando|nombreejecutable/);

    const lista = await app.inject({
      method: "GET",
      url: "/api/admin/aplicaciones",
      headers: { cookie },
    });
    expect(lista.statusCode).toBe(200);
    expect(lista.json().aplicaciones.map((a: { id: number }) => a.id)).toContain(ID);
    expect(await columnas()).toEqual(antes);
  });
});
