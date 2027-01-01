import { spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import { encolar } from "@dys/correos";
import { type Kysely, sql } from "kysely";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createDb, type Database } from "../src/server/db.js";
import { fichaDe, perfilDe } from "../src/server/ficha.js";
import {
  administradoresLegacy,
  permisosLegacyDe,
  personaLegacyDe,
} from "../src/server/permisos-legacy.js";
import { personasSinCuenta } from "../src/server/personas-access.js";
import { sembrar } from "../src/server/seed-datos.js";
import { CAMPOS_APLICACION } from "../src/shared/aplicaciones.js";
import { NINGUN_PERMISO } from "../src/shared/permisos.js";
import {
  CREDENCIALES,
  conBd,
  construirApp,
  contrasenaDe,
  correoNuevo,
  JORGE,
  LUCIA,
  MARTA,
  nombreNuevo,
  obligatorios,
  SESSION_SECRET,
  sesionDe,
} from "./helpers.js";

/*
 * S8 y S11: la lectura de `lanzadera_legacy` funciona con un rol que solo tiene los GRANT de
 * config/permisos-rol.sql y no puede leer ninguna columna de contraseña: lo que se aplica es lo que se prueba.
 */
const PERMISOS = readFileSync(new URL("../config/permisos-rol.sql", import.meta.url), "utf8");
const GRANTS = PERMISOS.split("\n").filter((l) => l.startsWith("GRANT "));

/** Las columnas de `tbaplicaciones` que lee la Lanzadera: todas menos `pass`. */
const COLUMNAS_APLICACION = [
  "idaplicacion",
  "nombreaplicacion",
  "nombrecorto",
  "nombreejecutable",
  "nombrearchivodatos",
  "nombrecarpeta",
  "nombrefuncionpublicacion",
  "nombrecarpetatemporal",
  "tituloaplicacion",
  "nombreiconoparaarbol",
  "nombreicono",
  "nombreiconolanzadera",
  "ejecucionenoficina",
  "nombrecarpetadocumentacion",
  "nombredirectorioiconos",
  "nombredirectorioayuda",
  "nombredirectoriorecursos",
  "urldirectorioiconoaplicacion",
  "enpruebas",
  "coniconoenlanzadera",
  "comando",
];

/** Las únicas que modifica. */
const EDITABLES_APLICACION = [
  "nombreaplicacion",
  "nombrecorto",
  "nombreejecutable",
  "nombrearchivodatos",
  "nombrecarpeta",
  "nombrecarpetatemporal",
  "nombreicono",
  "nombreiconolanzadera",
  "nombreiconoparaarbol",
  "ejecucionenoficina",
  "nombrecarpetadocumentacion",
  "nombredirectorioiconos",
  "nombredirectoriorecursos",
  "enpruebas",
  "coniconoenlanzadera",
];

const ROL = `lectura_${randomBytes(6).toString("hex")}`;
const CLAVE = randomBytes(12).toString("hex");

let dueno: Kysely<Database>;
let lector: Kysely<Database>;

beforeAll(async () => {
  dueno = createDb(process.env.DATABASE_URL ?? "");
  await sembrar(dueno, CREDENCIALES);
  await sql.raw(`CREATE ROLE ${ROL} LOGIN PASSWORD '${CLAVE}'`).execute(dueno);
  for (const grant of GRANTS) await sql.raw(grant.replaceAll("<rol>", ROL)).execute(dueno);
  // En la base común el rol es el dueño de su propio esquema `lanzadera`; aquí se le dan esos permisos a mano.
  // Sobre `lanzadera_legacy` solo tiene lo que dice el fichero.
  await sql.raw(`GRANT USAGE ON SCHEMA lanzadera TO ${ROL}`).execute(dueno);
  await sql.raw(`GRANT ALL ON ALL TABLES IN SCHEMA lanzadera TO ${ROL}`).execute(dueno);
  await sql.raw(`GRANT ALL ON ALL SEQUENCES IN SCHEMA lanzadera TO ${ROL}`).execute(dueno);
  const url = new URL(process.env.DATABASE_URL ?? "");
  url.username = ROL;
  url.password = CLAVE;
  lector = createDb(url.href);
});
afterAll(async () => {
  await lector.destroy();
  await sql.raw(`DROP OWNED BY ${ROL}`).execute(dueno);
  await sql.raw(`DROP ROLE ${ROL}`).execute(dueno);
  await dueno.destroy();
});

describe("rol de solo lectura sobre lanzadera_legacy (S8)", () => {
  it("el fichero lista los GRANT que se prueban", () => {
    expect(GRANTS.length).toBeGreaterThanOrEqual(3);
    expect(GRANTS.every((g) => g.includes("<rol>"))).toBe(true);
  });

  it("las funciones de lectura de la aplicación funcionan con él", async () => {
    expect(await permisosLegacyDe(lector, LUCIA)).toEqual(
      expect.arrayContaining([
        { idAplicacion: 19, permisos: { ...NINGUN_PERMISO, EsUsuarioTecnico: true } },
      ]),
    );
    expect(await personaLegacyDe(lector, LUCIA)).toEqual({ activa: true, esAdministrador: false });
    expect(await personaLegacyDe(lector, MARTA)).toEqual({ activa: true, esAdministrador: true });
    expect(await administradoresLegacy(lector, [LUCIA, MARTA, JORGE])).toEqual(new Set([MARTA]));
  });

  it("la ficha y el perfil de una persona se leen con él", async () => {
    const cuenta = { email: LUCIA, nombre: "Lucía" };
    // Con una persona responsable, que se busca en otra consulta.
    await sql`UPDATE lanzadera_legacy.tbusuariosaplicaciones SET jefedelusuario = 'red-de-nadie'
      WHERE correousuario = ${LUCIA}`.execute(dueno);
    expect(await fichaDe(lector, cuenta)).toEqual(await fichaDe(dueno, cuenta));
    expect(await perfilDe(lector, cuenta)).toEqual(await perfilDe(dueno, cuenta));
  });

  it("las personas de Access sin cuenta en la web se leen con él", async () => {
    await expect(personasSinCuenta(lector)).resolves.toEqual([]);
  });

  it.each([
    "SELECT password FROM lanzadera_legacy.tbusuariosaplicaciones",
    "SELECT passincialplana FROM lanzadera_legacy.tbusuariosaplicaciones",
    "SELECT observaciones FROM lanzadera_legacy.tbusuariosaplicaciones",
    "SELECT * FROM lanzadera_legacy.tbusuariosaplicaciones",
    "SELECT pass FROM lanzadera_legacy.tbaplicaciones",
    "SELECT * FROM lanzadera_legacy.tbaplicaciones",
  ])("«%s» falla con permiso denegado", async (consulta) => {
    await expect(sql.raw(consulta).execute(lector)).rejects.toThrow(/permission denied/);
  });

  it("puede leer las columnas del catálogo de aplicaciones salvo pass y modificar solo las quince de la ficha", async () => {
    const id = 20_000 + Math.floor(Math.random() * 800);
    const FALSA = `falsa-${randomBytes(4).toString("hex")}`;
    await sql`INSERT INTO lanzadera_legacy.tbaplicaciones
      (idaplicacion, nombreaplicacion, nombrecorto, pass, comando)
      VALUES (${id}, ${`Aplicación ${id}`}, ${`Corta ${id}`}, ${FALSA}, ${"ejecutar x"})`.execute(
      dueno,
    );
    const estado = async () =>
      (
        await sql<Record<string, unknown>>`
          SELECT idaplicacion, nombreaplicacion, nombrecorto, pass, comando
          FROM lanzadera_legacy.tbaplicaciones WHERE idaplicacion = ${id}`.execute(dueno)
      ).rows;
    const antes = await estado();
    try {
      for (const columna of COLUMNAS_APLICACION) {
        const { rows } = await sql
          .raw(`SELECT ${columna} FROM lanzadera_legacy.tbaplicaciones WHERE idaplicacion = ${id}`)
          .execute(lector);
        expect(rows, columna).toHaveLength(1);
      }
      for (const orden of [
        `SELECT pass FROM lanzadera_legacy.tbaplicaciones WHERE idaplicacion = ${id}`,
        `SELECT idaplicacion, pass FROM lanzadera_legacy.tbaplicaciones`,
        `SELECT * FROM lanzadera_legacy.tbaplicaciones`,
        `SELECT count(pass) FROM lanzadera_legacy.tbaplicaciones`,
        `INSERT INTO lanzadera_legacy.tbaplicaciones (idaplicacion, nombreaplicacion, nombrecorto) VALUES (${id + 1000}, 'x', 'x')`,
        `INSERT INTO lanzadera_legacy.tbaplicaciones (idaplicacion, nombreaplicacion, nombrecorto, pass) VALUES (${id + 1000}, 'x', 'x', 'x')`,
        `UPDATE lanzadera_legacy.tbaplicaciones SET nombrecorto = 'x', pass = 'x' WHERE idaplicacion = ${id}`,
        `UPDATE lanzadera_legacy.tbaplicaciones SET pass = 'x' WHERE idaplicacion = ${id}`,
        `UPDATE lanzadera_legacy.tbaplicaciones SET comando = 'x'`,
        `DELETE FROM lanzadera_legacy.tbaplicaciones WHERE idaplicacion = ${id}`,
        "DELETE FROM lanzadera_legacy.tbaplicaciones",
      ]) {
        await expect(sql.raw(orden).execute(lector), orden).rejects.toThrow(/permission denied/);
      }
      expect(await estado()).toEqual(antes);
      const { rows } = await sql<{ columna: string }>`
        SELECT column_name AS columna FROM information_schema.columns
        WHERE table_schema = 'lanzadera_legacy' AND table_name = 'tbaplicaciones'
          AND has_column_privilege(${ROL}, 'lanzadera_legacy.tbaplicaciones', column_name, 'UPDATE')`.execute(
        dueno,
      );
      expect(rows.map((r) => r.columna).sort()).toEqual([...EDITABLES_APLICACION].sort());
    } finally {
      await sql`DELETE FROM lanzadera_legacy.tbaplicaciones WHERE idaplicacion = ${id}`.execute(
        dueno,
      );
    }
  });

  it("solo puede escribir las columnas de la edición: ninguna otra de la tabla", async () => {
    for (const orden of [
      "UPDATE lanzadera_legacy.tbusuariosaplicaciones SET correousuario = 'x@ejemplo.invalid'",
      "UPDATE lanzadera_legacy.tbusuariosaplicaciones SET fechaalta = now()",
      "UPDATE lanzadera_legacy.tbusuariosaplicaciones SET id = id + 1000",
      "UPDATE lanzadera_legacy.tbusuariosaplicaciones SET permisosasignados = 0",
      "UPDATE lanzadera_legacy.tbusuariosaplicaciones SET usuarioimborrable = -1",
    ]) {
      await expect(sql.raw(orden).execute(lector), orden).rejects.toThrow(/permission denied/);
    }
    expect(await conBd((db) => personaLegacyDe(db, LUCIA))).toEqual({
      activa: true,
      esAdministrador: false,
    });
  });

  it("las contraseñas de las personas no se pueden leer ni escribir", async () => {
    const antes = await conBd((db) => personaLegacyDe(db, LUCIA));
    for (const orden of [
      "INSERT INTO lanzadera_legacy.tbusuariosaplicaciones (correousuario, password) VALUES ('x@ejemplo.invalid', 'x')",
      "INSERT INTO lanzadera_legacy.tbusuariosaplicaciones (correousuario, passincialplana) VALUES ('x@ejemplo.invalid', 'x')",
      `UPDATE lanzadera_legacy.tbusuariosaplicaciones SET password = 'x' WHERE correousuario = '${LUCIA}'`,
      `UPDATE lanzadera_legacy.tbusuariosaplicaciones SET passincialplana = 'x' WHERE correousuario = '${LUCIA}'`,
      // Aunque se escriba una columna permitida en la misma orden.
      `UPDATE lanzadera_legacy.tbusuariosaplicaciones SET nombre = 'x', password = 'x' WHERE correousuario = '${LUCIA}'`,
    ]) {
      await expect(sql.raw(orden).execute(lector), orden).rejects.toThrow(/permission denied/);
    }
    const filas = await sql<{ password: string | null; passincialplana: string | null }>`
      SELECT password, passincialplana FROM lanzadera_legacy.tbusuariosaplicaciones
      WHERE correousuario = ${LUCIA}`.execute(dueno);
    expect(filas.rows[0]).toEqual({ password: null, passincialplana: null });
    expect(await conBd((db) => personaLegacyDe(db, LUCIA))).toEqual(antes);
  });

  it("no puede borrar personas ni cambiar su clave o su fecha de alta", async () => {
    const nombre = async () =>
      (
        await sql<{ nombre: string }>`SELECT nombre FROM lanzadera_legacy.tbusuariosaplicaciones
          WHERE correousuario = ${LUCIA}`.execute(dueno)
      ).rows[0]?.nombre;
    const antes = await nombre();
    for (const orden of [
      `UPDATE lanzadera_legacy.tbusuariosaplicaciones SET correousuario = 'otro@ejemplo.invalid' WHERE correousuario = '${LUCIA}'`,
      `UPDATE lanzadera_legacy.tbusuariosaplicaciones SET fechaalta = now() WHERE correousuario = '${LUCIA}'`,
      `DELETE FROM lanzadera_legacy.tbusuariosaplicaciones WHERE correousuario = '${LUCIA}'`,
      "DELETE FROM lanzadera_legacy.tbusuariosaplicaciones",
    ]) {
      await expect(sql.raw(orden).execute(lector), orden).rejects.toThrow(/permission denied/);
    }
    expect(await nombre()).toBe(antes);
  });

  it("gestionar permisos (S9) funciona con él, con todo lo demás de la tabla y de sus vecinas cerrado", async () => {
    const url = new URL(process.env.DATABASE_URL ?? "");
    url.username = ROL;
    url.password = CLAVE;
    const app = await construirApp({
      commit: "test",
      db: createDb(url.href),
      sessionSecret: SESSION_SECRET,
    });
    const marcados = (...activos: string[]) =>
      Object.fromEntries(
        [
          "EsUsuarioAdministrador",
          "EsUsuarioCalidad",
          "EsUsuarioEconomia",
          "EsUsuarioSecretaria",
          "EsUsuarioTecnico",
          "EsUsuarioCalidadAvisos",
        ].map((i) => [i, activos.includes(i)]),
      );
    const guardadas = async (correo: string) =>
      (
        await sql<{ idaplicacion: number; esusuariotecnico: string; esusuariocalidad: string }>`
          SELECT idaplicacion, esusuariotecnico, esusuariocalidad, esusuariosinacceso
          FROM lanzadera_legacy.tbusuariosaplicacionespermisos
          WHERE correousuario = ${correo} ORDER BY idaplicacion`.execute(dueno)
      ).rows;
    try {
      const entrada = await app.inject({
        method: "POST",
        url: "/api/auth/login",
        payload: { email: MARTA, password: contrasenaDe(MARTA) },
      });
      expect(entrada.statusCode).toBe(204);
      const c = entrada.cookies[0];
      const cookie = `${c?.name}=${c?.value}`;
      const correo = correoNuevo();
      const alta = await app.inject({
        method: "POST",
        url: "/api/admin/personas",
        headers: { cookie },
        payload: {
          correo,
          nombre: nombreNuevo(),
          ...obligatorios(),
          permisos: [{ idAplicacion: 19, permisos: marcados("EsUsuarioTecnico") }],
        },
      });
      expect(alta.statusCode).toBe(201);
      const id = alta.json().id;
      const siete = (activo: string) => ({
        EsUsuarioAdministrador: "No",
        EsUsuarioCalidad: activo === "calidad" ? "Sí" : "No",
        EsUsuarioEconomia: "No",
        EsUsuarioSecretaria: "No",
        EsUsuarioTecnico: activo === "tecnico" ? "Sí" : "No",
        EsUsuarioSinAcceso: "No",
        EsUsuarioCalidadAvisos: "No",
      });
      // UPDATE, INSERT en otra aplicación y DELETE, con la conexión del rol.
      const cambio = await app.inject({
        method: "PUT",
        url: `/api/admin/personas/${id}/permisos/19`,
        headers: { cookie },
        payload: { anterior: siete("tecnico"), nuevo: marcados("EsUsuarioCalidad") },
      });
      expect(cambio.statusCode).toBe(200);
      const otra = await app.inject({
        method: "PUT",
        url: `/api/admin/personas/${id}/permisos/23`,
        headers: { cookie },
        payload: { anterior: null, nuevo: marcados("EsUsuarioTecnico") },
      });
      expect(otra.statusCode).toBe(200);
      expect(await guardadas(correo)).toEqual([
        {
          idaplicacion: 19,
          esusuariotecnico: "No",
          esusuariocalidad: "Sí",
          esusuariosinacceso: "No",
        },
        {
          idaplicacion: 23,
          esusuariotecnico: "Sí",
          esusuariocalidad: "No",
          esusuariosinacceso: "No",
        },
      ]);
      const quitada = await app.inject({
        method: "DELETE",
        url: `/api/admin/personas/${id}/permisos/19`,
        headers: { cookie },
        payload: { anterior: siete("calidad") },
      });
      expect(quitada.statusCode).toBe(200);
      const antes = await guardadas(correo);
      expect(antes.map((f) => f.idaplicacion)).toEqual([23]);

      // Lo demás sigue cerrado: ni la clave de la fila, ni el catálogo de aplicaciones.
      for (const orden of [
        `UPDATE lanzadera_legacy.tbusuariosaplicacionespermisos SET correousuario = 'x@ejemplo.invalid' WHERE correousuario = '${correo}'`,
        `UPDATE lanzadera_legacy.tbusuariosaplicacionespermisos SET idaplicacion = 6 WHERE correousuario = '${correo}'`,
        "INSERT INTO lanzadera_legacy.tbaplicaciones (idaplicacion) VALUES (9999)",
        "UPDATE lanzadera_legacy.tbaplicaciones SET idaplicacion = idaplicacion + 1000",
        "DELETE FROM lanzadera_legacy.tbaplicaciones",
      ]) {
        await expect(sql.raw(orden).execute(lector), orden).rejects.toThrow(/permission denied/);
      }
      expect(await guardadas(correo)).toEqual(antes);
    } finally {
      await app.close();
    }
  });

  it("modificar los datos de una persona funciona con él, con todo lo demás de la tabla cerrado", async () => {
    const url = new URL(process.env.DATABASE_URL ?? "");
    url.username = ROL;
    url.password = CLAVE;
    const app = await construirApp({
      commit: "test",
      db: createDb(url.href),
      sessionSecret: SESSION_SECRET,
    });
    const legacy = async (correo: string) =>
      (
        await sql<Record<string, unknown>>`
          SELECT * FROM lanzadera_legacy.tbusuariosaplicaciones WHERE correousuario = ${correo}`.execute(
          dueno,
        )
      ).rows[0] as Record<string, unknown>;
    try {
      const entrada = await app.inject({
        method: "POST",
        url: "/api/auth/login",
        payload: { email: MARTA, password: contrasenaDe(MARTA) },
      });
      expect(entrada.statusCode).toBe(204);
      const c = entrada.cookies[0];
      const cookie = `${c?.name}=${c?.value}`;
      const registrar = async () => {
        const correo = correoNuevo();
        const alta = await app.inject({
          method: "POST",
          url: "/api/admin/personas",
          headers: { cookie },
          payload: { correo, nombre: nombreNuevo(), ...obligatorios() },
        });
        expect(alta.statusCode).toBe(201);
        // Como una fila antigua de Access, sin usuario de red: así se comprueba que el rol puede escribirlo.
        await sql`UPDATE lanzadera_legacy.tbusuariosaplicaciones SET usuariored = NULL
          WHERE correousuario = ${correo}`.execute(dueno);
        return { correo, id: alta.json().id as number };
      };
      await sql`UPDATE lanzadera_legacy.tbusuariosaplicaciones SET usuariored = 'uprueba01'
        WHERE correousuario = ${MARTA}`.execute(dueno);
      const persona = await registrar();
      const dependiente = await registrar();
      const ruta = (id: number) => `/api/admin/personas/${id}/datos`;
      const datosDe = async (id: number) => {
        const res = await app.inject({ method: "GET", url: ruta(id), headers: { cookie } });
        expect(res.statusCode, res.body).toBe(200);
        return res.json().datos as Record<string, unknown>;
      };
      const guardar = async (
        id: number,
        cambios: Record<string, unknown>,
        bajaVista?: { fechaBaja: string; fechaBloqueo: null },
      ) => {
        const anterior = await datosDe(id);
        return app.inject({
          method: "PUT",
          url: ruta(id),
          headers: { cookie },
          payload: { anterior, nuevo: { ...anterior, ...cambios }, bajaVista },
        });
      };
      const sufijo = randomBytes(4).toString("hex");
      // Cada persona recibe su usuario de red (no tenían) y la segunda elige a la primera de responsable.
      expect((await guardar(persona.id, { usuarioRed: `u${sufijo}` })).statusCode).toBe(200);
      expect(
        (await guardar(dependiente.id, { usuarioRed: `d${sufijo}`, responsable: `u${sufijo}` }))
          .statusCode,
      ).toBe(200);
      const sinEditables = (f: Record<string, unknown>) =>
        Object.fromEntries(
          Object.entries(f).filter(
            ([k]) =>
              ![
                "nombre",
                "matricula",
                "usuariored",
                "telefono",
                "movil",
                "jefedelusuario",
                "esadministrador",
                "activado",
                "fechabloqueo",
                "observaciones",
              ].includes(k),
          ),
        );
      const antes = sinEditables(await legacy(persona.correo));

      const nombre = nombreNuevo();
      const todo = await guardar(persona.id, {
        nombre,
        matricula: `M-${sufijo}`,
        telefono: "910 000 000",
        movil: "620 000 000",
        responsable: "uprueba01",
        administrador: true,
      });
      expect(todo.statusCode, todo.body).toBe(200);
      expect(await legacy(persona.correo)).toMatchObject({
        nombre,
        matricula: `M-${sufijo}`,
        usuariored: `u${sufijo}`,
        telefono: "910 000 000",
        movil: "620 000 000",
        jefedelusuario: "uprueba01",
        esadministrador: "Sí",
        observaciones: `Usuario actualizado por ${MARTA}`,
      });
      expect((await legacy(dependiente.correo)).jefedelusuario).toBe(`u${sufijo}`);
      expect((await guardar(persona.id, { administrador: false })).statusCode).toBe(200);

      // Desactivar (también cierra sus sesiones) y reactivar.
      expect((await guardar(persona.id, { activado: false })).statusCode).toBe(200);
      expect(await legacy(persona.correo)).toMatchObject({ activado: 0 });
      expect((await legacy(persona.correo)).fechabloqueo).not.toBeNull();
      expect((await guardar(persona.id, { activado: true })).statusCode).toBe(200);
      expect(await legacy(persona.correo)).toMatchObject({ activado: -1, fechabloqueo: null });
      // Bloqueada desde Access (`activado` sigue en -1): se desbloquea en un solo paso con el mismo rol.
      await sql`UPDATE lanzadera_legacy.tbusuariosaplicaciones SET fechabloqueo = now()
        WHERE correousuario = ${persona.correo}`.execute(dueno);
      expect((await datosDe(persona.id)).activado).toBe(false);
      expect((await guardar(persona.id, { activado: true })).statusCode).toBe(200);
      expect(await legacy(persona.correo)).toMatchObject({ activado: -1, fechabloqueo: null });
      // Con fecha de baja: el rol puede vaciar esa columna.
      await sql`UPDATE lanzadera_legacy.tbusuariosaplicaciones SET activado = 0, fechabaja = '2029-03-15'
        WHERE correousuario = ${persona.correo}`.execute(dueno);
      const vista = { fechaBaja: "2029-03-15", fechaBloqueo: null };
      const reactivada = await guardar(persona.id, { activado: true }, vista);
      expect(reactivada.statusCode, reactivada.body).toBe(200);
      expect(await legacy(persona.correo)).toMatchObject({ activado: -1, fechabaja: null });
      expect((await guardar(persona.id, { telefono: null, movil: null })).statusCode).toBe(200);
      expect(await legacy(persona.correo)).toMatchObject({ telefono: null, movil: null });

      // Ni contraseñas, ni correo, ni fechas, ni el resto de la fila se han tocado.
      expect(sinEditables(await legacy(persona.correo))).toEqual(antes);
      expect(
        (
          await sql<{
            nombre: string;
          }>`SELECT nombre FROM lanzadera.usuarios WHERE id = ${persona.id}`.execute(dueno)
        ).rows[0]?.nombre,
      ).toBe(nombre);

      // Y lo demás sigue cerrado con la conexión del rol.
      for (const orden of [
        `UPDATE lanzadera_legacy.tbusuariosaplicaciones SET password = 'x' WHERE correousuario = '${persona.correo}'`,
        `UPDATE lanzadera_legacy.tbusuariosaplicaciones SET passincialplana = 'x' WHERE correousuario = '${persona.correo}'`,
        `UPDATE lanzadera_legacy.tbusuariosaplicaciones SET correousuario = 'x@ejemplo.invalid' WHERE correousuario = '${persona.correo}'`,
        `UPDATE lanzadera_legacy.tbusuariosaplicaciones SET fechaalta = now() WHERE correousuario = '${persona.correo}'`,
        `DELETE FROM lanzadera_legacy.tbusuariosaplicaciones WHERE correousuario = '${persona.correo}'`,
      ]) {
        await expect(sql.raw(orden).execute(lector), orden).rejects.toThrow(/permission denied/);
      }
      expect(sinEditables(await legacy(persona.correo))).toEqual(antes);
    } finally {
      await app.close();
    }
  });

  it("«Ver como» y «Actuar como» funcionan sin poder modificar ni borrar su auditoría", async () => {
    const tablas = ["lanzadera.auditoria", "lanzadera.auditoria_resultados"];
    for (const tabla of tablas) {
      await sql.raw(`REVOKE ALL ON ${tabla} FROM ${ROL}`).execute(dueno);
      await sql.raw(`GRANT SELECT, INSERT ON ${tabla} TO ${ROL}`).execute(dueno);
      for (const orden of [
        `UPDATE ${tabla} SET resultado = 200`,
        `DELETE FROM ${tabla}`,
        `TRUNCATE ${tabla} CASCADE`,
      ])
        await expect(sql.raw(orden).execute(lector), orden).rejects.toThrow(/permission denied/);
    }
    const url = new URL(process.env.DATABASE_URL ?? "");
    url.username = ROL;
    url.password = CLAVE;
    const app = await construirApp({
      commit: "test",
      db: createDb(url.href),
      sessionSecret: SESSION_SECRET,
      plugins: [
        async (instancia) => {
          instancia.put("/api/pruebas/hecha", async () => ({ ok: true }));
          instancia.put("/api/pruebas/rechazada", async (_request, reply) =>
            reply.code(409).send({ error: "No se puede." }),
          );
        },
      ],
    });
    try {
      const headers = await sesionDe(app, MARTA);
      const { id: sujetoId } = await dueno
        .selectFrom("usuarios")
        .select("id")
        .where("email", "=", LUCIA)
        .executeTakeFirstOrThrow();
      const pedir = async (method: "POST" | "PUT", ruta: string, payload?: object) => {
        const confirmar = method === "PUT" ? { "x-confirmar-actuar": "1" } : {};
        return app.inject({ method, url: ruta, headers: { ...headers, ...confirmar }, payload });
      };
      const motivo = "Comprobar los permisos del rol";
      const inicio = await pedir("POST", "/api/suplantacion", { sujetoId, motivo, minutos: 15 });
      expect(inicio.statusCode, inicio.body).toBe(201);
      // En solo lectura se rechaza antes de llegar a la ruta; actuando, la propia ruta puede rechazarla.
      expect((await pedir("PUT", "/api/pruebas/hecha")).statusCode).toBe(403);
      expect((await pedir("POST", "/api/suplantacion/actuar", { motivo })).statusCode).toBe(200);
      expect((await pedir("PUT", "/api/pruebas/hecha")).statusCode).toBe(200);
      expect((await pedir("PUT", "/api/pruebas/rechazada")).statusCode).toBe(409);
      const salida = await pedir("POST", "/api/suplantacion/salir");
      expect(salida.statusCode, salida.body).toBe(200);
      expect(salida.json()).toMatchObject({ modo: "actuar", escrituras: 1 });
      const res = await app.inject({ method: "GET", url: "/api/suplantaciones", headers });
      expect(res.json().suplantaciones).toEqual([
        expect.objectContaining({ finalizadaPor: "actor", escriturasSinResultado: 0 }),
      ]);
    } finally {
      await app.close();
    }
  });

  it("ver las aplicaciones funciona con él: la lista y la ficha, sin la contraseña", async () => {
    const id = 30_000 + Math.floor(Math.random() * 90);
    const FALSA = `falsa-${randomBytes(4).toString("hex")}`;
    await sql`INSERT INTO lanzadera_legacy.tbaplicaciones
      (idaplicacion, nombreaplicacion, nombrecorto, pass, comando, enpruebas)
      VALUES (${id}, ${`Aplicación ${id}`}, ${`Corta ${id}`}, ${FALSA}, 'ejecutar x', 'Sí')`.execute(
      dueno,
    );
    const url = new URL(process.env.DATABASE_URL ?? "");
    url.username = ROL;
    url.password = CLAVE;
    const app = await construirApp({
      commit: "test",
      db: createDb(url.href),
      sessionSecret: SESSION_SECRET,
    });
    try {
      const entrada = await app.inject({
        method: "POST",
        url: "/api/auth/login",
        payload: { email: MARTA, password: contrasenaDe(MARTA) },
      });
      expect(entrada.statusCode).toBe(204);
      const c = entrada.cookies[0];
      const headers = { cookie: `${c?.name}=${c?.value}` };
      const lista = await app.inject({ method: "GET", url: "/api/admin/aplicaciones", headers });
      expect(lista.statusCode, lista.body).toBe(200);
      expect(lista.json().aplicaciones).toEqual(
        expect.arrayContaining([
          { id, nombre: `Aplicación ${id}`, nombreCorto: `Corta ${id}`, titulo: null },
        ]),
      );
      const ficha = await app.inject({
        method: "GET",
        url: `/api/admin/aplicaciones/${id}`,
        headers,
      });
      expect(ficha.statusCode, ficha.body).toBe(200);
      expect(ficha.json()).toMatchObject({ id, comando: "ejecutar x", enPruebas: true });
      // Modificarla le basta con esos permisos y con INSERT y SELECT en su auditoría.
      await sql
        .raw(`REVOKE UPDATE, DELETE, TRUNCATE ON lanzadera.auditoria_aplicaciones FROM ${ROL}`)
        .execute(dueno);
      const anterior = Object.fromEntries(CAMPOS_APLICACION.map((c) => [c, ficha.json()[c]]));
      const nuevo = Object.fromEntries(
        CAMPOS_APLICACION.map((c) => [c, typeof anterior[c] === "boolean" ? false : `${c} ${id}`]),
      );
      Object.assign(nuevo, { enOficina: true, conIconoEnLanzadera: true });
      const cambio = await app.inject({
        method: "PUT",
        url: `/api/admin/aplicaciones/${id}`,
        headers,
        payload: { anterior, nuevo },
      });
      expect(cambio.statusCode, cambio.body).toBe(200);
      const { rows } = await sql<{ detalle: object }>`
        SELECT detalle FROM lanzadera.auditoria_aplicaciones WHERE idaplicacion = ${id}`.execute(
        lector,
      );
      expect(rows.map((r) => Object.keys(r.detalle).sort())).toEqual([
        [...EDITABLES_APLICACION].sort(),
      ]);
      for (const orden of [
        "UPDATE lanzadera.auditoria_aplicaciones SET accion = 'x'",
        "DELETE FROM lanzadera.auditoria_aplicaciones",
      ])
        await expect(sql.raw(orden).execute(lector), orden).rejects.toThrow(/permission denied/);
      for (const res of [lista, ficha]) expect(res.body).not.toContain(FALSA);
    } finally {
      await app.close();
      await sql`DELETE FROM lanzadera_legacy.tbaplicaciones WHERE idaplicacion = ${id}`.execute(
        dueno,
      );
    }
  });

  it("alta-admin funciona con él: no escribe en tbaplicaciones", { timeout: 30_000 }, async () => {
    await sql`UPDATE lanzadera_legacy.tbusuariosaplicaciones SET esadministrador = 'No'`.execute(
      dueno,
    );
    const url = new URL(process.env.DATABASE_URL ?? "");
    url.username = ROL;
    url.password = CLAVE;
    const correo = correoNuevo();
    try {
      const r = spawnSync(process.execPath, ["--import", "tsx", "src/server/alta-admin.ts"], {
        env: {
          ...process.env,
          DATABASE_URL: url.href,
          LANZADERA_ADMIN_EMAIL: correo,
          LANZADERA_ADMIN_NOMBRE: nombreNuevo(),
          LANZADERA_ADMIN_PASSWORD: `${CREDENCIALES.administradores}-alta`,
        },
        encoding: "utf8",
      });
      expect(r.stderr).toBe("");
      expect(r.status).toBe(0);
      expect(await personaLegacyDe(lector, correo)).toEqual({
        activa: true,
        esAdministrador: true,
      });
    } finally {
      // Las personas sembradas vuelven a su estado inicial.
      await sembrar(dueno, CREDENCIALES);
    }
  });

  it("registrar a una persona (S1) funciona con él, sin ids explícitos ni contraseñas", async () => {
    // La aplicación completa, con la conexión del rol: lo que se aplica es lo que se prueba.
    await sql`UPDATE lanzadera_legacy.tbusuariosaplicaciones SET usuariored = 'uprueba01'
      WHERE correousuario = ${MARTA}`.execute(dueno);
    const url = new URL(process.env.DATABASE_URL ?? "");
    url.username = ROL;
    url.password = CLAVE;
    const app = await construirApp({
      commit: "test",
      db: createDb(url.href),
      sessionSecret: SESSION_SECRET,
    });
    try {
      const entrada = await app.inject({
        method: "POST",
        url: "/api/auth/login",
        payload: { email: MARTA, password: contrasenaDe(MARTA) },
      });
      expect(entrada.statusCode).toBe(204);
      const c = entrada.cookies[0];
      const correo = correoNuevo();
      const nombre = nombreNuevo();
      const res = await app.inject({
        method: "POST",
        url: "/api/admin/personas",
        headers: { cookie: `${c?.name}=${c?.value}` },
        payload: {
          correo,
          nombre,
          matricula: `M-${correo.slice(1, 9)}`,
          usuarioRed: `urol${correo.slice(1, 7)}`,
          telefono: "910 000 777",
          movil: "620 000 777",
          responsable: "uprueba01",
          permisos: [
            {
              idAplicacion: 19,
              permisos: {
                EsUsuarioAdministrador: false,
                EsUsuarioCalidad: false,
                EsUsuarioEconomia: false,
                EsUsuarioSecretaria: false,
                EsUsuarioTecnico: true,
                EsUsuarioCalidadAvisos: false,
              },
            },
          ],
        },
      });
      expect(res.statusCode, res.body).toBe(201);
      const { rows } = await sql<Record<string, unknown>>`
        SELECT * FROM lanzadera_legacy.tbusuariosaplicaciones
        WHERE correousuario = ${correo}`.execute(dueno);
      expect(rows).toHaveLength(1);
      expect(rows[0]).toMatchObject({
        nombre,
        activado: -1,
        esadministrador: "No",
        matricula: `M-${correo.slice(1, 9)}`,
        telefono: "910 000 777",
        movil: "620 000 777",
        jefedelusuario: "uprueba01",
        observaciones: `Usuario dado de Registrar por ${MARTA}`,
        password: null,
        passincialplana: null,
      });
      expect(rows[0]?.id).toEqual(expect.any(Number));
      expect(await conBd((db) => personaLegacyDe(db, correo))).toEqual({
        activa: true,
        esAdministrador: false,
      });
      // Una instalación sin permiso sobre los datos opcionales: el registro con los obligatorios sigue funcionando.
      const nuevas = "(telefono, movil, jefedelusuario)";
      const tabla = "lanzadera_legacy.tbusuariosaplicaciones";
      await sql.raw(`REVOKE INSERT ${nuevas} ON ${tabla} FROM ${ROL}`).execute(dueno);
      try {
        const sencillo = await app.inject({
          method: "POST",
          url: "/api/admin/personas",
          headers: { cookie: `${c?.name}=${c?.value}` },
          payload: { correo: correoNuevo(), nombre: nombreNuevo(), ...obligatorios() },
        });
        expect(sencillo.statusCode, sencillo.body).toBe(201);
      } finally {
        await sql.raw(`GRANT INSERT ${nuevas} ON ${tabla} TO ${ROL}`).execute(dueno);
      }
    } finally {
      await app.close();
    }
  });
});

describe("cola de correo con el rol (B2)", () => {
  const COLA = "correos_legacy.tbcorreosenviados";
  const cuantas = async () =>
    (
      await sql<{
        n: number;
      }>`SELECT count(*)::int AS n FROM correos_legacy.tbcorreosenviados`.execute(dueno)
    ).rows[0]?.n;

  it("solo puede añadir filas, con las columnas que rellena: ni leer, ni cambiar, ni borrar", async () => {
    const asunto = `Prueba ${randomBytes(4).toString("hex")}`;
    const antes = await cuantas();
    await encolar(lector, {
      aplicacion: "Lanzadera",
      originador: "",
      para: "a@ejemplo.invalid",
      copia: "",
      oculta: "oculta@ejemplo.invalid",
      asunto,
      cuerpo: "Cuerpo de prueba",
      momento: "2026-12-28 10:00:00",
    });
    const { rows } = await sql<Record<string, unknown>>`
      SELECT * FROM correos_legacy.tbcorreosenviados WHERE asunto = ${asunto}`.execute(dueno);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      aplicacion: "Lanzadera",
      destinatarios: "a@ejemplo.invalid",
      destinatariosconcopia: null,
      destinatariosconcopiaoculta: "oculta@ejemplo.invalid",
      cuerpo: "Cuerpo de prueba",
      cuerpohtml: 0,
      fechaenvio: null,
    });
    expect(rows[0]?.idcorreo).toEqual(expect.any(Number));
    expect(await cuantas()).toBe((antes ?? 0) + 1);

    const cerradas = [
      `SELECT asunto FROM ${COLA}`,
      `SELECT * FROM ${COLA}`,
      `SELECT count(*) FROM ${COLA}`,
      `INSERT INTO ${COLA} (asunto) VALUES ('x') RETURNING idcorreo`,
      `UPDATE ${COLA} SET asunto = 'x'`,
      `UPDATE ${COLA} SET fechaenvio = now()`,
      `DELETE FROM ${COLA}`,
      `TRUNCATE ${COLA}`,
      // Lo que rellena la web es de la web; lo demás, del programa que envía.
      `INSERT INTO ${COLA} (idcorreo, asunto) VALUES (999999, 'x')`,
      `INSERT INTO ${COLA} (asunto, urladjunto) VALUES ('x', 'u')`,
      `INSERT INTO ${COLA} (asunto, fechaenvio) VALUES ('x', now())`,
      `INSERT INTO ${COLA} (asunto, observaciones) VALUES ('x', 'o')`,
      `INSERT INTO ${COLA} (asunto, idedicion) VALUES ('x', 1)`,
    ];
    for (const orden of cerradas) {
      await expect(sql.raw(orden).execute(lector), orden).rejects.toThrow(/permission denied/);
    }
    expect(await cuantas()).toBe((antes ?? 0) + 1);
    const despues =
      await sql`SELECT * FROM correos_legacy.tbcorreosenviados WHERE asunto = ${asunto}`.execute(
        dueno,
      );
    expect(despues.rows).toEqual(rows);
  });

  it("no tiene permiso sobre la secuencia de la cola: la numera la identidad de la tabla", async () => {
    const { rows } = await sql<{ n: string }>`
      SELECT c.relname AS n FROM pg_class c JOIN pg_namespace s ON s.oid = c.relnamespace
      WHERE s.nspname = 'correos_legacy' AND c.relkind = 'S'`.execute(dueno);
    for (const { n } of rows) {
      await expect(
        sql.raw(`SELECT nextval('correos_legacy.${n}')`).execute(lector),
        n,
      ).rejects.toThrow(/permission denied/);
    }
    expect(GRANTS.filter((g) => /SEQUENCE/i.test(g) && g.includes("correos_legacy"))).toEqual([]);
  });
});
