import type { Kysely } from "kysely";
import { sql } from "kysely";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { APLICACIONES_LEGACY } from "../src/server/aplicaciones-legacy.js";
import type { Database } from "../src/server/db.js";
import { sembrar, USUARIOS } from "../src/server/seed-datos.js";
import { CREDENCIALES, conBd, correoDe, ELENA, LUCIA } from "./helpers.js";

/** Lo que el servidor escribe en la réplica por persona y aplicación (S7). */
const INDICADOR = {
  EsUsuarioAdministrador: "esusuarioadministrador",
  EsUsuarioCalidad: "esusuariocalidad",
  EsUsuarioTecnico: "esusuariotecnico",
} as const;
const SIETE = [
  "esusuarioadministrador",
  "esusuariocalidad",
  "esusuarioeconomia",
  "esusuariosecretaria",
  "esusuariotecnico",
  "esusuariosinacceso",
  "esusuariocalidadavisos",
];
const AJENA = `ajena-${CREDENCIALES.correoBase}`;

const sembrarAhora = () => conBd((db) => sembrar(db, CREDENCIALES));
const personas = (db: Kysely<Database>) =>
  sql<
    Record<string, unknown>
  >`SELECT * FROM lanzadera_legacy.tbusuariosaplicaciones ORDER BY correousuario`
    .execute(db)
    .then((r) => r.rows);
const permisos = (db: Kysely<Database>) =>
  sql<
    Record<string, unknown>
  >`SELECT * FROM lanzadera_legacy.tbusuariosaplicacionespermisos ORDER BY correousuario, idaplicacion`
    .execute(db)
    .then((r) => r.rows);
const catalogo = (db: Kysely<Database>) =>
  sql<Record<string, unknown>>`SELECT * FROM lanzadera_legacy.tbaplicaciones ORDER BY idaplicacion`
    .execute(db)
    .then((r) => r.rows);

const idDe = (clave: string) => {
  const a = APLICACIONES_LEGACY.find((x) => x.clave === clave);
  if (!a) throw new Error(clave);
  return a.idaplicacion;
};

beforeAll(sembrarAhora);
afterEach(async () => {
  await conBd(async (db) => {
    await sql`DROP TRIGGER IF EXISTS falla_permisos ON lanzadera_legacy.tbusuariosaplicacionespermisos`.execute(
      db,
    );
    await sql`DROP FUNCTION IF EXISTS public.falla_permisos()`.execute(db);
    await sql`DELETE FROM lanzadera_legacy.tbusuariosaplicaciones WHERE correousuario = ${AJENA}`.execute(
      db,
    );
    await sql`DELETE FROM lanzadera_legacy.tbaplicaciones WHERE idaplicacion = 99`.execute(db);
  });
});

describe("la siembra escribe el catálogo, las personas y los permisos en la réplica (S7)", () => {
  it("el catálogo son las aplicaciones del fichero, con sus ids", async () => {
    const filas = await conBd(catalogo);
    expect(filas.map((f) => f.idaplicacion)).toEqual(
      APLICACIONES_LEGACY.map((a) => a.idaplicacion).sort((a, b) => a - b),
    );
    expect(filas.find((f) => f.idaplicacion === 2)).toMatchObject({
      nombreaplicacion: "AGEDYS ECO",
      enpruebas: "No",
      ejecucionenoficina: "Sí",
      coniconoenlanzadera: "Sí",
    });
    expect(filas.find((f) => f.idaplicacion === 3)).toMatchObject({
      nombreaplicacion: "AGEDYS TEC",
    });
    expect(filas.find((f) => f.idaplicacion === 21)).toBeUndefined();
  });

  it("cada persona es una fila activa, con los NOT NULL asignados y sin ninguna contraseña", async () => {
    const filas = await conBd(personas);
    for (const u of USUARIOS) {
      const fila = filas.find((f) => f.correousuario === correoDe(u.cuenta));
      expect(fila, u.cuenta).toMatchObject({
        nombre: u.nombre,
        activado: -1,
        fechabaja: null,
        fechabloqueo: null,
        esadministrador: u.esAdmin ? "Sí" : "No",
        password: null,
        passincialplana: null,
        tienequecambiarlacontrasenia: -1,
        usuarioimborrable: 0,
        passwordnuncacaduca: 0,
        mantenerlanzaderaabierta: -1,
        observaciones: null,
        paratareasprogramadas: 0,
      });
      expect(typeof fila?.permisosasignados).toBe("number");
    }
  });

  it("los permisos de cada persona coinciden con sus accesos de hoy", async () => {
    const filas = await conBd(permisos);
    for (const u of USUARIOS) {
      const suyas = filas.filter((f) => f.correousuario === correoDe(u.cuenta));
      expect(suyas.map((f) => f.idaplicacion).sort()).toEqual(
        Object.keys(u.accesos).map(idDe).sort(),
      );
      for (const [clave, indicador] of Object.entries(u.accesos)) {
        const fila = suyas.find((f) => f.idaplicacion === idDe(clave));
        const esperado = Object.fromEntries(
          SIETE.map((c) => [c, c === INDICADOR[indicador] ? "Sí" : "No"]),
        );
        expect(fila).toMatchObject(esperado);
      }
    }
  });

  it("los ids de las personas salen de la identidad, no de un valor explícito", async () => {
    const { rows } = await conBd((db) =>
      sql<{ ok: boolean }>`
        SELECT (SELECT max(id) FROM lanzadera_legacy.tbusuariosaplicaciones)
             <= (SELECT last_value FROM lanzadera_legacy.tbusuariosaplicaciones_id_seq) AS ok`.execute(
        db,
      ),
    );
    expect(rows[0]?.ok).toBe(true);
  });

  it("repetirla deja lo mismo y no toca a nadie más", async () => {
    await conBd(async (db) => {
      await sql`INSERT INTO lanzadera_legacy.tbaplicaciones (idaplicacion, nombreaplicacion, nombrecorto) VALUES (99, 'Ajena', 'Ajena')`.execute(
        db,
      );
      await sql`INSERT INTO lanzadera_legacy.tbusuariosaplicaciones
        (correousuario, nombre, password, passincialplana, activado, esadministrador, tienequecambiarlacontrasenia,
         usuarioimborrable, permisosasignados, passwordnuncacaduca, mantenerlanzaderaabierta, paratareasprogramadas)
        VALUES (${AJENA}, 'Persona ajena', 'secreto-a', 'secreto-b', 0, 'No', 0, 0, 0, 0, 0, 0)`.execute(
        db,
      );
      await sql`INSERT INTO lanzadera_legacy.tbusuariosaplicacionespermisos (correousuario, idaplicacion, esusuariosinacceso)
        VALUES (${AJENA}, 99, 'Sí')`.execute(db);
    });
    const ajenos = (filas: Record<string, unknown>[]) =>
      filas.filter((f) => f.idaplicacion === 99 || f.correousuario === AJENA);
    const antes = await conBd(async (db) => ({
      p: await personas(db),
      x: await permisos(db),
      c: await catalogo(db),
    }));
    await sembrarAhora();
    const despues = await conBd(async (db) => ({
      p: await personas(db),
      x: await permisos(db),
      c: await catalogo(db),
    }));
    expect(despues).toEqual(antes);
    expect(ajenos(despues.p).length + ajenos(despues.x).length + ajenos(despues.c).length).toBe(3);
  });

  it("al volver a poner la contraseña sembrada, su fecha empieza de nuevo", async () => {
    const antigua = new Date("2020-01-01T00:00:00Z");
    await conBd((db) => db.updateTable("usuarios").set({ contrasena_desde: antigua }).execute());
    const inicio = Date.now();
    await sembrarAhora();
    const filas = await conBd((db) =>
      db.selectFrom("usuarios").select("contrasena_desde").execute(),
    );
    expect(filas).toHaveLength(USUARIOS.length);
    for (const f of filas) expect(f.contrasena_desde.getTime()).toBeGreaterThanOrEqual(inicio);
  });

  it("no escribe en las columnas de contraseña de una fila que ya las tiene", async () => {
    await conBd((db) =>
      sql`UPDATE lanzadera_legacy.tbusuariosaplicaciones SET password = 'a', passincialplana = 'b' WHERE correousuario = ${LUCIA}`.execute(
        db,
      ),
    );
    await sembrarAhora();
    const fila = (await conBd(personas)).find((f) => f.correousuario === LUCIA);
    expect(fila).toMatchObject({ password: "a", passincialplana: "b" });
    await conBd((db) =>
      sql`UPDATE lanzadera_legacy.tbusuariosaplicaciones SET password = NULL, passincialplana = NULL WHERE correousuario = ${LUCIA}`.execute(
        db,
      ),
    );
  });

  it("restablece a una persona sembrada que estaba dada de baja", async () => {
    await conBd((db) =>
      sql`UPDATE lanzadera_legacy.tbusuariosaplicaciones SET activado = 0, fechabaja = now(), esadministrador = 'Sí' WHERE correousuario = ${LUCIA}`.execute(
        db,
      ),
    );
    await sembrarAhora();
    expect((await conBd(personas)).find((f) => f.correousuario === LUCIA)).toMatchObject({
      activado: -1,
      fechabaja: null,
      esadministrador: "No",
    });
  });

  it("todo va en una transacción: si falla a mitad no queda nada a medias", async () => {
    await conBd((db) =>
      sql`UPDATE lanzadera_legacy.tbusuariosaplicaciones SET nombre = 'Cambiada' WHERE correousuario = ${LUCIA}`.execute(
        db,
      ),
    );
    const instantanea = () =>
      conBd(async (db) => ({
        p: await personas(db),
        x: await permisos(db),
        c: await catalogo(db),
        u: await db
          .selectFrom("usuarios")
          .select(["email", "cargo", "nombre"])
          .orderBy("id")
          .execute(),
        a: await db
          .selectFrom("aplicaciones")
          .select(["clave", "nombre", "descripcion"])
          .orderBy("id")
          .execute(),
      }));
    const antes = await instantanea();
    await conBd(async (db) => {
      await sql
        .raw(`CREATE FUNCTION public.falla_permisos() RETURNS trigger LANGUAGE plpgsql AS $$
        BEGIN
          IF NEW.correousuario = '${ELENA}' THEN RAISE EXCEPTION 'fallo de prueba'; END IF;
          RETURN NEW;
        END $$`)
        .execute(db);
      await sql
        .raw(`CREATE TRIGGER falla_permisos BEFORE INSERT ON lanzadera_legacy.tbusuariosaplicacionespermisos
        FOR EACH ROW EXECUTE FUNCTION public.falla_permisos()`)
        .execute(db);
    });
    await expect(sembrarAhora()).rejects.toThrow(/fallo de prueba/);
    expect(await instantanea()).toEqual(antes);
  });
});
