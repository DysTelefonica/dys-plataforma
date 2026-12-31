import { randomBytes } from "node:crypto";
import { createLogger } from "@dys/registro";
import { sql } from "kysely";
import { expect, it } from "vitest";
import { buildApp } from "../../src/server/app.js";
import { loadConfig } from "../../src/server/config.js";
import { createDb, type Database } from "../../src/server/db.js";
import { migrarReplica } from "../../src/server/migrator.js";
import { CABECERA_PASE, crearClaves, firmarPase } from "../ayudas.js";
import { darPermisos } from "./permisos-rol.js";
import { crearBd, ejecutar } from "./pg.js";

it("el rol de la aplicación puede listar, pero no escribir ni leer de más en las tablas legacy", async () => {
  const bd = await crearBd();
  expect((await migrarReplica(bd.db)).error).toBeUndefined();
  expect(ejecutar(bd, "seed.ts").status).toBe(0);
  const url = new URL(bd.url);
  url.username = `condor_${randomBytes(6).toString("hex")}`;
  url.password = randomBytes(12).toString("hex");
  const alta = `CREATE ROLE ${url.username} LOGIN PASSWORD '${url.password}'`;
  await sql.raw(alta).execute(bd.db);
  await darPermisos(url.username, (orden) => sql.raw(orden).execute(bd.db));

  const logger = createLogger({ serviceName: "prueba", environment: "test", enabled: false });
  const claves = await crearClaves();
  const config = loadConfig({ LANZADERA_JWKS: JSON.stringify(claves.jwks) });
  const db = createDb<Database>(url.href, logger);
  const app = await buildApp(config, { logger, db });
  const pase = await firmarPase(claves, { EsUsuarioTecnico: true }, { sub: "900003" });
  const res = await app.inject({ url: "/api/solicitudes", headers: { [CABECERA_PASE]: pase } });
  expect([res.statusCode, res.json().total]).toEqual([200, 4]);
  for (const orden of [
    "INSERT INTO condor_legacy.tbestados (idestado, nombreestado) VALUES (99, 'x')",
    "DELETE FROM expedientes_legacy.tbexpedientesresponsables",
    "SELECT usuariored FROM lanzadera_legacy.tbusuariosaplicaciones",
  ]) {
    await expect(sql.raw(orden).execute(db), orden).rejects.toMatchObject({ code: "42501" });
  }
  await app.close();
  await bd.cerrar();
});
