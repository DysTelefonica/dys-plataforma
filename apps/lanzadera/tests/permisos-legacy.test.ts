import { type ControlledTransaction, type Kysely, sql } from "kysely";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { loadDatabaseUrl } from "../src/server/config.js";
import { createDb, type Database } from "../src/server/db.js";
import { permisosLegacyDe } from "../src/server/permisos-legacy.js";
import { NINGUN_PERMISO, permisosAplicacionSchema } from "../src/shared/permisos.js";
import { DESCONOCIDA, LUCIA } from "./helpers.js";

/*
 * Forma real de la tabla (DDL de SANEAMIENTO, el mismo que replica Expedientes en su migración 0017),
 * sin claves ajenas: aquí solo se lee. Vive dentro de una transacción que siempre se deshace, de modo que
 * la prueba no deja nada en la base, y si el esquema ya existe falla en lugar de tocarlo.
 */
const DDL = `
  CREATE SCHEMA lanzadera_legacy;
  CREATE TABLE lanzadera_legacy.tbusuariosaplicacionespermisos (
    correousuario character varying(255) NOT NULL,
    idaplicacion integer NOT NULL,
    esusuarioadministrador character varying(2),
    esusuariocalidad character varying(2),
    esusuarioeconomia character varying(2),
    esusuariosecretaria character varying(2),
    esusuariotecnico character varying(2),
    esusuariosinacceso character varying(2),
    esusuariocalidadavisos character varying(2),
    PRIMARY KEY (correousuario, idaplicacion)
  )`;

const COLUMNA = {
  EsUsuarioAdministrador: "esusuarioadministrador",
  EsUsuarioCalidad: "esusuariocalidad",
  EsUsuarioEconomia: "esusuarioeconomia",
  EsUsuarioSecretaria: "esusuariosecretaria",
  EsUsuarioTecnico: "esusuariotecnico",
  EsUsuarioSinAcceso: "esusuariosinacceso",
  EsUsuarioCalidadAvisos: "esusuariocalidadavisos",
} as const;

const PERSONA = LUCIA;

describe("permisosLegacyDe", () => {
  let db: Kysely<Database>;
  let trx: ControlledTransaction<Database>;

  const insertar = (correo: string, app: number, valores: Record<string, string | null> = {}) =>
    sql`INSERT INTO lanzadera_legacy.tbusuariosaplicacionespermisos ${sql.raw(
      `(${["correousuario", "idaplicacion", ...Object.keys(valores)].join(", ")})`,
    )} VALUES (${sql.join([correo, app, ...Object.values(valores)])})`.execute(trx);

  beforeAll(() => {
    db = createDb(loadDatabaseUrl());
  });
  afterAll(() => db.destroy());
  beforeEach(async () => {
    trx = await db.startTransaction().execute();
    await sql.raw(DDL).execute(trx);
  });
  afterEach(() => trx.rollback().execute());

  it.each(Object.entries(COLUMNA))("%s sale de su propia columna", async (permiso, columna) => {
    await insertar(PERSONA, 19, { [columna]: "Sí" });
    expect(await permisosLegacyDe(trx, PERSONA)).toEqual([
      { idAplicacion: 19, permisos: { ...NINGUN_PERMISO, [permiso]: true } },
    ]);
  });

  it("«No» y NULL son falso, y la fila se devuelve igualmente", async () => {
    await insertar(PERSONA, 19, { esusuariotecnico: "No", esusuariocalidad: null });
    expect(await permisosLegacyDe(trx, PERSONA)).toEqual([
      { idAplicacion: 19, permisos: NINGUN_PERMISO },
    ]);
  });

  it("devuelve una entrada por aplicación, ordenadas, y nunca las de otra persona", async () => {
    await insertar(PERSONA, 19, { esusuariotecnico: "Sí" });
    await insertar(PERSONA, 6, { esusuariosinacceso: "Sí" });
    await insertar(DESCONOCIDA, 23, { esusuarioadministrador: "Sí" });
    expect(await permisosLegacyDe(trx, PERSONA)).toEqual([
      { idAplicacion: 6, permisos: { ...NINGUN_PERMISO, EsUsuarioSinAcceso: true } },
      { idAplicacion: 19, permisos: { ...NINGUN_PERMISO, EsUsuarioTecnico: true } },
    ]);
  });

  it("compara el correo y los valores sin distinguir mayúsculas, como el legacy", async () => {
    await insertar(PERSONA.toUpperCase(), 19, { esusuariosinacceso: "SÍ" });
    expect(await permisosLegacyDe(trx, PERSONA)).toEqual([
      { idAplicacion: 19, permisos: { ...NINGUN_PERMISO, EsUsuarioSinAcceso: true } },
    ]);
  });

  it("una persona sin filas no tiene permisos", async () => {
    expect(await permisosLegacyDe(trx, PERSONA)).toEqual([]);
  });
});

describe("permisosAplicacionSchema", () => {
  it("exige los siete permisos y rechaza cualquier otro dato", () => {
    expect(Object.keys(NINGUN_PERMISO)).toEqual(Object.keys(COLUMNA));
    expect(permisosAplicacionSchema.safeParse(NINGUN_PERMISO).success).toBe(true);
    const { EsUsuarioSinAcceso: _, ...seis } = NINGUN_PERMISO;
    expect(permisosAplicacionSchema.safeParse(seis).success).toBe(false);
    expect(permisosAplicacionSchema.safeParse({ ...NINGUN_PERMISO, perfil: "x" }).success).toBe(
      false,
    );
  });
});
