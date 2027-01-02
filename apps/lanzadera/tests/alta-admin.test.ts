import { spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import type { FastifyInstance } from "fastify";
import { sql } from "kysely";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { APLICACIONES_LEGACY, APLICACIONES_UNIFICADAS } from "../src/server/aplicaciones-legacy.js";
import { insertarPersonaLegacy, ponerAplicacionesLegacy } from "../src/server/seed-datos.js";
import {
  CREDENCIALES,
  conBd,
  contrasenaDe,
  crearApp,
  fijarPermisos,
  IVAN,
  LUCIA,
  login,
  ponerPersona,
  quitarPermisos,
  sesionDe,
  urlDelRol,
} from "./helpers.js";

/** Cada pareja unificada ocupa un solo sitio en el menú. */
const EN_EL_MENU = APLICACIONES_LEGACY.length - APLICACIONES_UNIFICADAS.length;

/** La persona que se da de alta: otra en cada prueba, porque su fila del legacy no se borra. */
let nueva = "";
beforeEach(() => {
  nueva = `n${randomUUID()}@ejemplo.invalid`;
});

/** Cada prueba arranca un proceso `tsx`, lento con la máquina cargada. */
const LIMITE = { timeout: 30_000 };
const DATOS = {
  DATABASE_URL: urlDelRol(),
  LANZADERA_ADMIN_NOMBRE: "Persona Administradora",
  LANZADERA_ADMIN_PASSWORD: `${CREDENCIALES.administradores}-alta`,
};

/** Los siete indicadores de cada fila de permisos que crea la orden. */
const SIETE_PERMISOS = {
  esusuarioadministrador: "Sí",
  esusuariocalidad: "No",
  esusuarioeconomia: "No",
  esusuariosecretaria: "No",
  esusuariotecnico: "No",
  esusuariosinacceso: "No",
  esusuariocalidadavisos: "No",
};

function alta(variables: Record<string, string | undefined> = {}) {
  return spawnSync(process.execPath, ["--import", "tsx", "src/server/alta-admin.ts"], {
    env: { ...process.env, LANZADERA_ADMIN_EMAIL: nueva.toUpperCase(), ...DATOS, ...variables },
    encoding: "utf8",
  });
}

/** Lo que hay en la web y en la réplica del legacy: tras un rechazo, o para otras personas, no cambia. */
async function estado() {
  return conBd(async (db) => ({
    usuarios: await db.selectFrom("usuarios").selectAll().orderBy("id").execute(),
    aplicaciones: await db.selectFrom("aplicaciones").selectAll().orderBy("id").execute(),
    sesiones: await db.selectFrom("sesiones").selectAll().orderBy("id").execute(),
    auditoria: await db.selectFrom("auditoria_administracion").selectAll().orderBy("id").execute(),
    personas: (
      await sql<
        Record<string, unknown>
      >`SELECT * FROM lanzadera_legacy.tbusuariosaplicaciones ORDER BY correousuario`.execute(db)
    ).rows,
    permisos: (
      await sql<
        Record<string, unknown>
      >`SELECT * FROM lanzadera_legacy.tbusuariosaplicacionespermisos ORDER BY correousuario, idaplicacion`.execute(
        db,
      )
    ).rows,
    catalogo: (
      await sql<
        Record<string, unknown>
      >`SELECT * FROM lanzadera_legacy.tbaplicaciones ORDER BY idaplicacion`.execute(db)
    ).rows,
  }));
}

const de = (correo: string) => (f: Record<string, unknown>) => f.correousuario === correo;

async function yo(app: FastifyInstance, email: string, password: string) {
  const entrada = await login(app, email, password);
  expect(entrada.statusCode).toBe(204);
  const c = entrada.cookies[0];
  const me = await app.inject({ url: "/api/me", headers: { cookie: `${c?.name}=${c?.value}` } });
  return me.json();
}

/** El alta solo funciona sin ninguna persona administradora general activa: la siembra deja dos. */
const sinAdministradores = () =>
  conBd((db) =>
    sql`UPDATE lanzadera_legacy.tbusuariosaplicaciones SET esadministrador = 'No'
      WHERE esadministrador = 'Sí'`.execute(db),
  );

let app: FastifyInstance;
afterEach(() => app.close());

describe("alta de la persona administradora", () => {
  it(
    "entra como administradora de todas las aplicaciones y no toca a nadie más",
    LIMITE,
    async () => {
      app = await crearApp();
      await sinAdministradores();
      const antes = await estado();
      const r = alta();
      expect(r.stderr).toBe("");
      expect(r.status).toBe(0);
      expect(r.stdout).not.toContain(DATOS.LANZADERA_ADMIN_PASSWORD);
      expect(r.stdout.toLowerCase()).not.toContain(nueva);

      const me = await yo(app, nueva, DATOS.LANZADERA_ADMIN_PASSWORD);
      expect(me.esAdmin).toBe(true);
      expect(me.usuario.nombre).toBe(DATOS.LANZADERA_ADMIN_NOMBRE);
      expect(me.otrasAplicaciones).toEqual([]);
      expect(me.aplicaciones).toHaveLength(EN_EL_MENU);
      for (const a of me.aplicaciones) expect(a.permisos.EsUsuarioAdministrador).toBe(true);

      const despues = await estado();
      expect(despues.usuarios.slice(0, -1)).toEqual(antes.usuarios);
      expect(despues.catalogo).toEqual(antes.catalogo);
      // En el legacy: una fila de persona y una de permisos por aplicación del fichero, y nada más cambia.
      expect(despues.personas.filter((f) => f.correousuario !== nueva)).toEqual(antes.personas);
      expect(despues.permisos.filter((f) => f.correousuario !== nueva)).toEqual(antes.permisos);
      const fila = despues.personas.find(de(nueva));
      expect(fila).toMatchObject({
        nombre: DATOS.LANZADERA_ADMIN_NOMBRE,
        esadministrador: "Sí",
        activado: -1,
        fechabaja: null,
        fechabloqueo: null,
        mantenerlanzaderaabierta: -1,
        observaciones: null,
        password: null,
        passincialplana: null,
      });
      const suyos = despues.permisos.filter(de(nueva));
      expect(suyos.map((f) => f.idaplicacion).sort()).toEqual(
        APLICACIONES_LEGACY.map((a) => a.idaplicacion).sort(),
      );
      for (const f of suyos) expect(f).toMatchObject(SIETE_PERMISOS);
    },
  );

  it(
    "se niega si el correo ya tiene cuenta, aunque la hayan cambiado, y no cambia nada",
    LIMITE,
    async () => {
      app = await crearApp();
      await sinAdministradores();
      // Una persona ha cambiado su contraseña, su nombre y un permiso, y tiene una sesión abierta.
      await sesionDe(app, LUCIA);
      await conBd(async (db) => {
        await db
          .updateTable("usuarios")
          .set({ password_hash: "hash-cambiado-por-la-persona", nombre: "Nombre cambiado" })
          .where("email", "=", LUCIA)
          .execute();
        await sql`UPDATE lanzadera_legacy.tbusuariosaplicacionespermisos
          SET esusuariotecnico = 'No', esusuariocalidad = 'Sí' WHERE correousuario = ${LUCIA}`.execute(
          db,
        );
      });
      const antes = await estado();
      expect(antes.sesiones.length).toBeGreaterThan(0);
      const r = alta({ LANZADERA_ADMIN_EMAIL: LUCIA });
      expect(r.status).toBe(1);
      expect(r.stdout).toBe("");
      expect(r.stderr).toContain("alta-admin: rechazado");
      expect(r.stderr).toContain("ya tiene cuenta");
      expect(r.stderr).toContain("enlace-admin");
      expect(r.stderr).not.toContain(DATOS.LANZADERA_ADMIN_PASSWORD);
      expect(await estado()).toEqual(antes);
    },
  );

  /** Una persona que solo existe en la réplica del legacy, sin cuenta en la Lanzadera. */
  const soloLegacy = async (
    esAdministrador: boolean,
    cambios: Record<string, string | number | Date | null> = {},
  ) => {
    await conBd((db) =>
      insertarPersonaLegacy(db, {
        correo: nueva,
        nombre: "Nombre en el legacy",
        esAdministrador,
        permisosAsignados: 0,
        fechaAlta: new Date("2020-01-01T00:00:00Z"),
      }),
    );
    if (Object.keys(cambios).length > 0) await ponerPersona(nueva, cambios);
  };

  it(
    "con la persona solo en el legacy como administradora general activa, crea su cuenta y añade solo los permisos que faltan",
    LIMITE,
    async () => {
      app = await crearApp();
      await soloLegacy(true);
      const [primera, ...resto] = APLICACIONES_LEGACY;
      await fijarPermisos(nueva, primera?.idaplicacion ?? 0, {
        esusuarioadministrador: "No",
        esusuariotecnico: "Sí",
        esusuariosinacceso: "Sí",
      });
      const antes = await estado();
      const r = alta();
      expect(r.stderr).toBe("");
      expect(r.status).toBe(0);
      const despues = await estado();
      // Su cuenta es nueva; el resto de la web no cambia.
      expect(despues.usuarios.slice(0, -1)).toEqual(antes.usuarios);
      expect(despues.usuarios.at(-1)).toMatchObject({
        email: nueva,
        nombre: DATOS.LANZADERA_ADMIN_NOMBRE,
      });
      expect(despues.sesiones).toEqual(antes.sesiones);
      // Su fila del legacy (nombre, alta, activación, baja, bloqueo, administrador) queda tal cual.
      expect(despues.personas).toEqual(antes.personas);
      expect(despues.catalogo).toEqual(antes.catalogo);
      // Sus permisos previos no cambian y solo se añaden los de las aplicaciones que no tenía.
      const previos = antes.permisos.filter(de(nueva));
      expect(previos).toHaveLength(1);
      const suyos = despues.permisos.filter(de(nueva));
      expect(suyos).toHaveLength(APLICACIONES_LEGACY.length);
      expect(suyos.find((f) => f.idaplicacion === primera?.idaplicacion)).toEqual(previos[0]);
      for (const { idaplicacion } of resto) {
        expect(suyos.find((f) => f.idaplicacion === idaplicacion)).toMatchObject(SIETE_PERMISOS);
      }
      expect(despues.permisos.filter((f) => f.correousuario !== nueva)).toEqual(
        antes.permisos.filter((f) => f.correousuario !== nueva),
      );
    },
  );

  it.each([
    ["no es administradora general", false, {}, "ser administradora general"],
    [
      "está dada de baja",
      true,
      { activado: 0, fechabaja: new Date("2026-01-01T00:00:00Z") },
      "estar activa",
    ],
    ["está bloqueada", true, { fechabloqueo: new Date("2026-01-02T00:00:00Z") }, "estar activa"],
  ] as [string, boolean, Record<string, string | number | Date | null>, string][])(
    "se niega si la persona solo en el legacy %s y no cambia nada",
    LIMITE,
    async (_caso, esAdministrador, cambios, falta) => {
      app = await crearApp();
      await soloLegacy(esAdministrador, cambios);
      const antes = await estado();
      const r = alta();
      expect(r.status).toBe(1);
      expect(r.stdout).toBe("");
      expect(r.stderr).toContain("alta-admin: rechazado");
      expect(r.stderr).toContain(falta);
      expect(await estado()).toEqual(antes);
    },
  );

  it(
    "se niega si ya hay una persona administradora general activa y no cambia nada",
    LIMITE,
    async () => {
      app = await crearApp();
      const antes = await estado();
      const r = alta();
      expect(r.status).toBe(1);
      expect(r.stdout).toBe("");
      expect(r.stderr).toContain("alta-admin: rechazado");
      expect(r.stderr).toContain("administradora general activa");
      expect(r.stderr).not.toContain(DATOS.LANZADERA_ADMIN_PASSWORD);
      expect(await estado()).toEqual(antes);
    },
  );

  it.each([
    ["falta una aplicación", [5], ["5 (Gestión de Riesgos)"]],
    ["faltan dos", [5, 6], ["5 (Gestión de Riesgos)", "6 (BRASS)"]],
    [
      "faltan todas",
      APLICACIONES_LEGACY.map((a) => a.idaplicacion),
      APLICACIONES_LEGACY.map((a) => `${a.idaplicacion} (`),
    ],
  ])(
    "se niega si en tbaplicaciones %s, dice cuáles y no cambia nada",
    LIMITE,
    async (_caso, ids, textos) => {
      app = await crearApp();
      await sinAdministradores();
      await conBd(async (db) => {
        await sql`DELETE FROM lanzadera_legacy.tbaplicaciones WHERE idaplicacion IN (${sql.join(ids)})`.execute(
          db,
        );
        // El catálogo propio de la web tampoco se registra si el alta se niega.
        await db.deleteFrom("aplicaciones").where("clave", "=", "nc").execute();
      });
      const antes = await estado();
      const r = alta();
      expect(r.status).toBe(1);
      expect(r.stdout).toBe("");
      expect(r.stderr).toContain("alta-admin: rechazado");
      expect(r.stderr).toContain("traslado del Access");
      for (const texto of textos) expect(r.stderr).toContain(texto);
      expect(r.stderr.match(/\d+ \(/g)).toHaveLength(ids.length);
      expect(await estado()).toEqual(antes);
    },
  );

  it(
    "se niega sin cambiar nada si faltan filas y, en cuanto se ponen, el alta funciona",
    LIMITE,
    async () => {
      app = await crearApp();
      await sinAdministradores();
      await conBd((db) =>
        sql`DELETE FROM lanzadera_legacy.tbaplicaciones WHERE idaplicacion IN (5, 6)`.execute(db),
      );
      const antes = await estado();
      expect(alta().status).toBe(1);
      expect(await estado()).toEqual(antes);

      await conBd((db) => ponerAplicacionesLegacy(db));
      const r = alta();
      expect(r.stderr).toBe("");
      expect(r.status).toBe(0);
      const me = await yo(app, nueva, DATOS.LANZADERA_ADMIN_PASSWORD);
      expect(me.esAdmin).toBe(true);
      expect(me.aplicaciones).toHaveLength(EN_EL_MENU);
      const despues = await estado();
      expect(despues.permisos.filter(de(nueva))).toHaveLength(APLICACIONES_LEGACY.length);
      expect(despues.auditoria.slice(0, -1)).toEqual(antes.auditoria);
      expect(despues.auditoria.at(-1)).toMatchObject({ accion: "administrador_registrado" });
    },
  );

  it("queda en la auditoría", LIMITE, async () => {
    app = await crearApp();
    await sinAdministradores();
    expect(alta().status).toBe(0);
    const ultima = await conBd((db) =>
      db
        .selectFrom("auditoria_administracion as a")
        .innerJoin("usuarios as u", "u.id", "a.sujeto_id")
        .select([
          "a.accion",
          "a.actor_id",
          "a.detalle",
          "a.momento",
          "u.email",
          "u.contrasena_desde",
        ])
        .orderBy("a.id", "desc")
        .limit(1)
        .executeTakeFirst(),
    );
    expect(ultima).toEqual({
      accion: "administrador_registrado",
      actor_id: null,
      detalle: {},
      email: nueva,
      momento: expect.any(Date),
      // El mismo reloj y el mismo momento que la contraseña.
      contrasena_desde: ultima?.momento,
    });
  });

  it("funciona si las administradoras que hay no están activas", LIMITE, async () => {
    app = await crearApp();
    await conBd((db) =>
      sql`UPDATE lanzadera_legacy.tbusuariosaplicaciones SET activado = 0
        WHERE esadministrador = 'Sí' AND correousuario <> ${IVAN}`.execute(db),
    );
    await ponerPersona(IVAN, { fechabaja: new Date("2026-01-01T00:00:00Z") });
    expect(alta().status).toBe(0);
  });

  it.each([
    ["sin correo", { LANZADERA_ADMIN_EMAIL: undefined }, "LANZADERA_ADMIN_EMAIL"],
    ["con un correo no válido", { LANZADERA_ADMIN_EMAIL: "sin-arroba" }, "LANZADERA_ADMIN_EMAIL"],
    ["sin nombre", { LANZADERA_ADMIN_NOMBRE: "  " }, "LANZADERA_ADMIN_NOMBRE"],
    ["sin contraseña", { LANZADERA_ADMIN_PASSWORD: undefined }, "LANZADERA_ADMIN_PASSWORD"],
    ["con 11 caracteres", { LANZADERA_ADMIN_PASSWORD: "x".repeat(11) }, "LANZADERA_ADMIN_PASSWORD"],
    ["demasiado fácil", { LANZADERA_ADMIN_PASSWORD: "Contraseña2026!" }, "fácil de adivinar"],
    ["con más de 200", { LANZADERA_ADMIN_PASSWORD: "x".repeat(201) }, "LANZADERA_ADMIN_PASSWORD"],
  ] as [string, Record<string, string | undefined>, string][])(
    "se niega %s y no toca la BD",
    LIMITE,
    async (_caso, cambio, variable) => {
      app = await crearApp();
      const antes = await estado();
      const r = alta(cambio);
      expect(r.status).toBe(1);
      expect(r.stderr).toContain(variable);
      expect(r.stdout).toBe("");
      expect(await estado()).toEqual(antes);
    },
  );

  it("una persona dada de alta sin permisos entra en la Lanzadera", async () => {
    app = await crearApp();
    await quitarPermisos(LUCIA);
    const me = await yo(app, LUCIA, contrasenaDe(LUCIA));
    expect(me.aplicaciones).toEqual([]);
    expect(me.otrasAplicaciones.length).toBeGreaterThan(0);
  });
});
