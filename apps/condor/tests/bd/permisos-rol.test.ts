import { randomBytes } from "node:crypto";
import { createLogger } from "@dys/registro";
import { sql } from "kysely";
import { expect, it, onTestFinished } from "vitest";
import { buildApp } from "../../src/server/app.js";
import { loadConfig } from "../../src/server/config.js";
import { createDb, type Database } from "../../src/server/db.js";
import { migrarReplica } from "../../src/server/migrator.js";
import { CABECERA_PASE, crearClaves, firmarPase } from "../ayudas.js";
import { darPermisos } from "./permisos-rol.js";
import { crearBd, ejecutar } from "./pg.js";

it("el rol de la aplicación puede listar, pero no escribir ni leer de más en las tablas legacy", async () => {
  const bd = await crearBd();
  onTestFinished(() => bd.cerrar());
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
  onTestFinished(() => app.close());
  const pase = await firmarPase(claves, { EsUsuarioTecnico: true }, { sub: "900003" });
  const res = await app.inject({ url: "/api/solicitudes", headers: { [CABECERA_PASE]: pase } });
  expect([res.statusCode, res.json().total]).toEqual([200, 4]);
  const filtro = "/api/solicitudes?suministrador=1";
  const filtrada = await app.inject({ url: filtro, headers: { [CABECERA_PASE]: pase } });
  expect([filtrada.statusCode, filtrada.json().total]).toEqual([200, 2]);
  const calidad = await firmarPase(claves, { EsUsuarioCalidad: true }, { sub: "900002" });
  const deCalidad = { [CABECERA_PASE]: calidad };
  const opciones = await app.inject({ url: "/api/solicitudes/opciones", headers: deCalidad });
  expect(opciones.statusCode, opciones.body).toBe(200);
  expect(opciones.json().responsablesCalidad).toHaveLength(2);
  for (const orden of [
    "INSERT INTO condor_legacy.tbestados (idestado, nombreestado) VALUES (99, 'x')",
    "DELETE FROM expedientes_legacy.tbexpedientesresponsables",
    "SELECT usuariored FROM lanzadera_legacy.tbusuariosaplicaciones",
    "SELECT esusuarioadministrador FROM lanzadera_legacy.tbusuariosaplicacionespermisos",
    "SELECT importecontratacion FROM expedientes_legacy.tbexpedientes",
  ]) {
    await expect(sql.raw(orden).execute(db), orden).rejects.toMatchObject({ code: "42501" });
  }
  // Closed list by column: any extra privilege, also on a whole table, breaks it.
  const { rows } = await sql<{ tabla: string; permiso: string; columnas: string }>`
    SELECT c.oid::regclass::text AS tabla, p AS permiso,
      string_agg(a.attname, ' ' ORDER BY a.attname) AS columnas
    FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
      JOIN pg_attribute a ON a.attrelid = c.oid AND a.attnum > 0 AND NOT a.attisdropped,
      unnest(ARRAY['SELECT', 'INSERT', 'UPDATE', 'DELETE', 'TRUNCATE']) p
    WHERE c.relkind = 'r' AND n.nspname LIKE '%\\_legacy' AND CASE
      WHEN p IN ('DELETE', 'TRUNCATE') THEN has_table_privilege(c.oid, p)
      ELSE has_column_privilege(c.oid, a.attnum, p) END
    GROUP BY c.oid, p`.execute(db);
  expect(Object.fromEntries(rows.map((r) => [`${r.permiso} ${r.tabla}`, r.columnas]))).toEqual({
    "SELECT condor_legacy.tbestados": "idestado nombreestado orden",
    "SELECT condor_legacy.tbsolicitudes":
      "codigosolicitud fechacreacion idestadointerno idexpediente idsolicitud tiposolicitud",
    "SELECT expedientes_legacy.tbexpedientes":
      "codexp idexpediente idresponsablecalidad nemotecnico pecal",
    "SELECT expedientes_legacy.tbexpedientesresponsables": "esjefeproyecto idexpediente idusuario",
    "SELECT expedientes_legacy.tbexpedientessuministradores": "idexpediente idsuministrador",
    "SELECT expedientes_legacy.tbsuministradores": "idsuministrador nemotecnico nombre",
    "SELECT lanzadera_legacy.tbusuariosaplicaciones": "correousuario fechabaja id nombre",
    "SELECT lanzadera_legacy.tbusuariosaplicacionespermisos":
      "correousuario esusuariocalidad idaplicacion",
  });
});
