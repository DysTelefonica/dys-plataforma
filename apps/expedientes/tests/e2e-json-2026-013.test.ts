import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { sql } from "kysely";
import { afterAll, beforeAll, expect, it } from "vitest";
import { generarJsonE2E } from "../src/server/e2e-json/index.js";
import { crearBd } from "./pg.js";

/**
 * Paridad con el Access certificado 2026-013 (`be25d43`), que incluye el grado de clasificación y el órgano de
 * contratación. Referencia generada con su binario sobre datos sintéticos; la comparte Automatización y está en
 * `tests/fixtures/paridad-e2e-2026-013` del repositorio del Access. Solo se sustituyó el usuario del `meta`.
 */
const SHA256 = {
  "2026-013-seed-data": "6cf776acb6038aacd6baf96b87bfc2b4ef87e32db9e627fa5c3810146f98684f",
  "2026-013-json-generado": "5f0fd6f23a0dd1833e8afc92c670610815bd0a4ca617bdc8179a6b4b6f3a88a7",
} as const;
const HASH = "0073311028";
/** Instante, usuario y ordinal de la referencia: 18:19:13, hora de Madrid. */
const META = {
  generadoEn: new Date("2026-12-31T17:19:13Z"),
  usuario: "usuario-prueba",
  ordinal: 36,
};
/** El ordinal que el Access asignó al primer miembro; los demás son correlativos. */
const PRIMER_ORDINAL = 102;

const TABLAS = {
  comerciales: "tbcomerciales",
  lugares: "tblugaresejecucion",
  pecal: "tbpecal",
  racs: "tbracs",
  suministradores: "tbsuministradores",
  grados: "tbgradosclasificacion",
  organos: "tborganoscontratacion",
};
const COLECCIONES = {
  anualidades: "tbexpedientesanualidades",
  comerciales: "tbexpedientescomerciales",
  lugaresEjecucion: "tbexpedienteslugaresejecucion",
  pecal: "tbexpedientespecal",
  racs: "tbexpedientesracs",
  responsables: "tbexpedientesresponsables",
  suministradores: "tbexpedientessuministradores",
  modificados: "tbexpedientesmodificados",
  hitos: "tbexpedienteshitos",
};

type Fila = Record<string, unknown>;
type Semilla = {
  usuarios: Fila[];
  lookups: Record<string, Fila[]>;
  expedientes: (Fila & { colecciones: Record<string, Fila | Fila[]> })[];
};

function leer(nombre: keyof typeof SHA256): string {
  const ruta = new URL(`./fixtures/e2e/${nombre}.gz.b64`, import.meta.url);
  const bytes = gunzipSync(Buffer.from(readFileSync(ruta, "utf8").trim(), "base64"));
  expect(createHash("sha256").update(bytes).digest("hex")).toBe(SHA256[nombre]);
  return bytes.toString("utf8");
}

const bd = await crearBd();
const semilla = JSON.parse(leer("2026-013-seed-data")) as Semilla;

async function insertar(tabla: string, fila: Fila) {
  await sql`INSERT INTO ${sql.table(`expedientes_legacy.${tabla}`)}
    (${sql.join(Object.keys(fila).map((c) => sql.id(c.toLowerCase())))})
    VALUES (${sql.join(Object.values(fila).map((v) => sql`${v}`))})`.execute(bd.db);
}

beforeAll(async () => {
  for (const u of semilla.usuarios) {
    await sql`INSERT INTO lanzadera_legacy.tbusuariosaplicaciones (id, correousuario, nombre)
      VALUES (${u.ID}, ${u.CorreoUsuario}, ${u.Nombre})`.execute(bd.db);
  }
  await insertar("tbestados", { IDEstado: 1, Estado: "Adjudicado" });
  for (const [clave, tabla] of Object.entries(TABLAS)) {
    for (const fila of semilla.lookups[clave] ?? []) await insertar(tabla, fila);
  }
  for (const [i, e] of semilla.expedientes.entries()) {
    const { key: _key, colecciones, ...cabecera } = e;
    await insertar("tbexpedientes", { ...cabecera, OrdinalE2E: PRIMER_ORDINAL + i });
    for (const [clave, tabla] of Object.entries(COLECCIONES)) {
      for (const fila of [colecciones[clave] ?? []].flat()) await insertar(tabla, fila);
    }
  }
});

afterAll(async () => {
  await bd.cerrar();
});

it("con grado, órgano, los dos, ninguno o fuera del catálogo, el JSON y la huella son los del Access", async () => {
  const ids = semilla.expedientes.map((e) => e.IDExpediente as number);
  const r = await generarJsonE2E(bd.db, ids, META);
  const data = (JSON.parse(r.json) as { data: Fila[] }).data;
  expect(data.map((m) => [m.gradoclasificacion, m.organocontratacion])).toEqual([
    [
      "TEST-PARITY-GRADO-1 Difusión limitada, O'Brien",
      'TEST-PARITY-ORGANO-1 Dirección Añil & \\ / "q"',
    ],
    ['TEST-PARITY-GRADO-2 "Ñ" C:\\x', null],
    [null, "TEST-PARITY-ORGANO-2 O'Brien\tcamión"],
    [null, null],
    [null, null],
  ]);
  expect(r.json).toBe(leer("2026-013-json-generado"));
  expect(r.hash).toBe(HASH);
});
