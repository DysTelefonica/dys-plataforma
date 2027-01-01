import type { FastifyInstance } from "fastify";
import { sql } from "kysely";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  conBd,
  correoNuevo,
  crearApp,
  JORGE,
  LUCIA,
  limpiarSuplantaciones,
  MARTA,
  nombreNuevo,
  obligatorios,
  ponerPersona,
  sesionDe,
} from "./helpers.js";

const EXPEDIENTES = 19;
const CONDOR = 23;
const SEIS = [
  "EsUsuarioAdministrador",
  "EsUsuarioCalidad",
  "EsUsuarioEconomia",
  "EsUsuarioSecretaria",
  "EsUsuarioTecnico",
  "EsUsuarioCalidadAvisos",
] as const;
const marcar = (...activos: (typeof SEIS)[number][]) =>
  Object.fromEntries(SEIS.map((i) => [i, activos.includes(i)]));

let app: FastifyInstance;
beforeEach(async () => {
  await limpiarSuplantaciones();
  app = await crearApp(() => new Date("2030-03-01T10:00:00Z"));
  await ponerPersona(MARTA, { usuariored: "uprueba01", matricula: "M-01" });
  await ponerPersona(JORGE, { usuariored: "uprueba26", matricula: "M-26" });
});
afterEach(() => app.close());

const comoMarta = async () => (await sesionDe(app, MARTA)).cookie;
const alta = (cookie: string | undefined, payload: unknown) =>
  app.inject({
    method: "POST",
    url: "/api/admin/personas",
    headers: cookie ? { cookie } : {},
    payload: payload as object,
  });

/** Todo lo que puede cambiar un alta: tras un rechazo, nada. */
const foto = () =>
  conBd(async (db) => ({
    usuarios: await db.selectFrom("usuarios").selectAll().orderBy("id").execute(),
    legacy: (
      await sql<Record<string, unknown>>`SELECT * FROM lanzadera_legacy.tbusuariosaplicaciones
        ORDER BY correousuario`.execute(db)
    ).rows,
    permisos: (
      await sql<
        Record<string, unknown>
      >`SELECT * FROM lanzadera_legacy.tbusuariosaplicacionespermisos
        ORDER BY 1, 2`.execute(db)
    ).rows,
    enlaces: await db.selectFrom("enlaces_acceso").selectAll().orderBy("id").execute(),
    auditoria: await db.selectFrom("auditoria_administracion").selectAll().orderBy("id").execute(),
  }));
const fila = (correo: string) =>
  conBd(
    async (db) =>
      (
        await sql<Record<string, unknown>>`SELECT * FROM lanzadera_legacy.tbusuariosaplicaciones
          WHERE correousuario = ${correo}`.execute(db)
      ).rows[0],
  );
const auditoriaDe = (correo: string) =>
  conBd((db) =>
    sql<{ accion: string; detalle: Record<string, unknown> }>`
      SELECT a.accion, a.detalle FROM lanzadera.auditoria_administracion a
      JOIN lanzadera.usuarios u ON u.id = a.sujeto_id
      WHERE u.email = ${correo} ORDER BY a.id`
      .execute(db)
      .then((r) => r.rows),
  );

let n = 0;
/** Datos completos y nuevos en cada llamada: la base se comparte entre las pruebas del fichero. */
const COMPLETO = () => ({
  correo: correoNuevo(),
  nombre: nombreNuevo(),
  matricula: ` M-9${++n} `,
  usuarioRed: `unuevo9${n}`,
  telefono: "910 000 900",
  movil: "620 000 900",
  responsable: "UPRUEBA01",
  permisos: [
    { idAplicacion: EXPEDIENTES, permisos: marcar("EsUsuarioTecnico") },
    { idAplicacion: CONDOR, permisos: marcar("EsUsuarioCalidad", "EsUsuarioEconomia") },
  ],
});

describe("S1 · S2 · S4 · alta completa", () => {
  it("guarda de una vez los datos, los permisos y la auditoría, sin valores en el detalle", async () => {
    const cookie = await comoMarta();
    const datos = COMPLETO();
    const res = await alta(cookie, datos);
    expect(res.statusCode, res.body).toBe(201);
    expect(await fila(datos.correo)).toMatchObject({
      nombre: datos.nombre,
      matricula: datos.matricula.trim(),
      usuariored: datos.usuarioRed,
      telefono: "910 000 900",
      movil: "620 000 900",
      jefedelusuario: "uprueba01",
      esadministrador: "No",
      activado: -1,
      password: null,
      passincialplana: null,
    });
    const permisos = await conBd(
      async (db) =>
        (
          await sql<{ idaplicacion: number; esusuariotecnico: string; esusuariocalidad: string }>`
            SELECT idaplicacion, esusuariotecnico, esusuariocalidad
            FROM lanzadera_legacy.tbusuariosaplicacionespermisos
            WHERE correousuario = ${datos.correo} ORDER BY idaplicacion`.execute(db)
        ).rows,
    );
    expect(permisos).toEqual([
      { idaplicacion: EXPEDIENTES, esusuariotecnico: "Sí", esusuariocalidad: "No" },
      { idaplicacion: CONDOR, esusuariotecnico: "No", esusuariocalidad: "Sí" },
    ]);
    const filas = await auditoriaDe(datos.correo);
    expect(filas.map((a) => a.accion)).toEqual([
      "persona_registrada",
      "permisos_cambiados",
      "permisos_cambiados",
    ]);
    expect(filas[0]?.detalle).toEqual({
      filaLegacy: "creada",
      campos: ["matricula", "usuarioRed", "telefono", "movil", "responsable"],
    });
    const texto = JSON.stringify(filas[0]);
    for (const valor of [
      datos.matricula.trim(),
      datos.usuarioRed,
      "910 000 900",
      "620 000 900",
      "uprueba01",
    ]) {
      expect(texto).not.toContain(valor);
    }
  });

  it("solo con los datos obligatorios se registra, y el resto queda sin valor", async () => {
    const cookie = await comoMarta();
    const correo = correoNuevo();
    const { matricula, usuarioRed } = obligatorios();
    const res = await alta(cookie, { correo, nombre: nombreNuevo(), matricula, usuarioRed });
    expect(res.statusCode, res.body).toBe(201);
    expect(await fila(correo)).toMatchObject({
      matricula,
      usuariored: usuarioRed,
      telefono: null,
      movil: null,
      jefedelusuario: null,
    });
    expect(await auditoriaDe(correo)).toEqual([
      {
        accion: "persona_registrada",
        detalle: { filaLegacy: "creada", campos: ["matricula", "usuarioRed"] },
      },
    ]);
  });

  it("los textos opcionales vacíos o con espacios no se guardan", async () => {
    const correo = correoNuevo();
    const res = await alta(await comoMarta(), {
      correo,
      nombre: nombreNuevo(),
      ...obligatorios(),
      telefono: "  ",
      responsable: "",
      movil: null,
    });
    expect(res.statusCode, res.body).toBe(201);
    expect(await fila(correo)).toMatchObject({
      telefono: null,
      movil: null,
      jefedelusuario: null,
    });
    expect((await auditoriaDe(correo))[0]?.detalle).toEqual({
      filaLegacy: "creada",
      campos: ["matricula", "usuarioRed"],
    });
  });

  it("no admite administrador ni activación en el alta", async () => {
    const antes = await foto();
    for (const extra of [{ administrador: true }, { activado: false }]) {
      const res = await alta(await comoMarta(), { ...COMPLETO(), ...extra });
      // Los campos que no son del alta no se leen: la persona queda sin administración y activa.
      expect(res.statusCode, res.body).toBe(201);
    }
    const filas = (await foto()).legacy.filter(
      (f) =>
        !(antes.legacy as { correousuario: string }[]).some(
          (a) => a.correousuario === f.correousuario,
        ),
    );
    expect(filas.every((f) => f.esadministrador === "No" && f.activado === -1)).toBe(true);
  });
});

describe("S3 · todo o nada", () => {
  const rechazada = async (payload: unknown) => {
    const cookie = await comoMarta();
    const antes = await foto();
    const res = await alta(cookie, payload);
    expect(await foto()).toEqual(antes);
    return res;
  };

  it("a quien no está en el legacy se le exigen el usuario de red y la matrícula, y sin ellos no se guarda nada", async () => {
    const usuarioRed = "El usuario de red es obligatorio.";
    const matricula = "La matrícula es obligatoria.";
    for (const [cambios, campos] of [
      [
        { usuarioRed: undefined, matricula: undefined },
        { usuarioRed, matricula },
      ],
      [{ usuarioRed: "   " }, { usuarioRed }],
      [{ matricula: null }, { matricula }],
    ] as const) {
      const res = await rechazada({ ...COMPLETO(), ...cambios });
      expect(res.statusCode, JSON.stringify(cambios)).toBe(400);
      expect(res.json()).toEqual({ error: Object.values(campos).join(" "), campos });
    }
  });

  it("un dato no válido rechaza el alta, nombra el campo y no guarda nada", async () => {
    for (const [campo, valor] of [
      ["movil", "6\u0007"],
      ["telefono", "x".repeat(256)],
      ["matricula", "M\t1"],
      ["usuarioRed", "u".repeat(51)],
    ] as const) {
      const res = await rechazada({ ...COMPLETO(), [campo]: valor });
      expect(res.statusCode, campo).toBe(400);
      expect(Object.keys(res.json().campos)).toEqual([campo]);
    }
  });

  it("una matrícula o un usuario de red ya usados (sin distinguir mayúsculas) rechazan el alta entera, permisos incluidos", async () => {
    const res = await rechazada({ ...COMPLETO(), matricula: "m-26", usuarioRed: " UPRUEBA01 " });
    expect(res.statusCode).toBe(409);
    expect(res.json().campos).toEqual({
      matricula: "Ya hay otra persona con esa matrícula.",
      usuarioRed: "Ya hay otra persona con ese usuario de red.",
    });
    expect(res.body).not.toContain(JORGE);
  });

  it("un permiso incorrecto rechaza el alta entera", async () => {
    for (const permisos of [
      [{ idAplicacion: 77, permisos: marcar("EsUsuarioTecnico") }],
      [{ idAplicacion: EXPEDIENTES, permisos: marcar() }],
      [
        { idAplicacion: EXPEDIENTES, permisos: marcar("EsUsuarioTecnico") },
        { idAplicacion: EXPEDIENTES, permisos: marcar("EsUsuarioCalidad") },
      ],
    ]) {
      const res = await rechazada({ ...COMPLETO(), permisos });
      expect(res.statusCode).toBe(400);
    }
  });

  it("un responsable que no es de la lista, o ella misma, rechaza el alta", async () => {
    for (const propio of [false, true]) {
      const datos = COMPLETO();
      const responsable = propio ? datos.usuarioRed : "nadie";
      const res = await rechazada({ ...datos, responsable });
      expect(res.statusCode, responsable).toBe(400);
      expect(Object.keys(res.json().campos)).toEqual(["responsable"]);
    }
  });

  it("un alta y una edición que piden el mismo usuario de red a la vez: solo una se guarda", async () => {
    const cookie = await comoMarta();
    await ponerPersona(LUCIA, { usuariored: null, matricula: "M-25" });
    const { datos } = (
      await app.inject({
        method: "GET",
        url: `/api/admin/personas/${await conBd(async (db) => (await db.selectFrom("usuarios").select("id").where("email", "=", LUCIA).executeTakeFirstOrThrow()).id)}/datos`,
        headers: { cookie },
      })
    ).json();
    const id = await conBd(
      async (db) =>
        (
          await db
            .selectFrom("usuarios")
            .select("id")
            .where("email", "=", LUCIA)
            .executeTakeFirstOrThrow()
        ).id,
    );
    const correo = correoNuevo();
    const [a, b] = await Promise.all([
      alta(cookie, {
        correo,
        nombre: nombreNuevo(),
        ...obligatorios(),
        usuarioRed: "ucarrera",
      }),
      app.inject({
        method: "PUT",
        url: `/api/admin/personas/${id}/datos`,
        headers: { cookie },
        payload: { anterior: datos, nuevo: { ...datos, usuarioRed: "UCARRERA" } },
      }),
    ]);
    // Una sola de las dos prospera (el alta con 201 o la edición con 200); la otra recibe el duplicado.
    const resultados = [
      a.statusCode === 201 ? "ok" : a.statusCode,
      b.statusCode === 200 ? "ok" : b.statusCode,
    ];
    expect(resultados.filter((r) => r === "ok")).toHaveLength(1);
    expect(resultados.filter((r) => r === 409)).toHaveLength(1);
    const dueños = await conBd(
      async (db) =>
        (
          await sql<{
            n: number;
          }>`SELECT count(*)::int AS n FROM lanzadera_legacy.tbusuariosaplicaciones
            WHERE lower(usuariored) = 'ucarrera'`.execute(db)
        ).rows[0]?.n,
    );
    expect(dueños).toBe(1);
  });
});

describe("S6 · persona que solo figura en el legacy", () => {
  it("sin datos nuevos se registra como hasta ahora y no toca su fila", async () => {
    const correo = correoNuevo();
    await conBd((db) =>
      sql`INSERT INTO lanzadera_legacy.tbusuariosaplicaciones
          (correousuario, nombre, usuariored, activado, tienequecambiarlacontrasenia, usuarioimborrable,
           esadministrador, permisosasignados, passwordnuncacaduca, mantenerlanzaderaabierta, paratareasprogramadas)
          VALUES (${correo}, 'Persona Solo Legacy', 'ulegacy1', -1, 0, 0, 'No', -1, 0, 0, 0)`.execute(
        db,
      ),
    );
    const antes = await fila(correo);
    const res = await alta(await comoMarta(), { correo, nombre: "Persona Con Cuenta" });
    expect(res.statusCode, res.body).toBe(201);
    expect(await fila(correo)).toEqual(antes);
    expect((await auditoriaDe(correo))[0]?.detalle).toEqual({ filaLegacy: "existente" });
  });

  it("con datos nuevos no se sobrescribe nada: se rechaza el alta entera", async () => {
    const correo = correoNuevo();
    await conBd((db) =>
      sql`INSERT INTO lanzadera_legacy.tbusuariosaplicaciones
          (correousuario, nombre, usuariored, activado, tienequecambiarlacontrasenia, usuarioimborrable,
           esadministrador, permisosasignados, passwordnuncacaduca, mantenerlanzaderaabierta, paratareasprogramadas)
          VALUES (${correo}, 'Persona Solo Legacy', 'ulegacy2', -1, 0, 0, 'No', -1, 0, 0, 0)`.execute(
        db,
      ),
    );
    const antes = await foto();
    const res = await alta(await comoMarta(), {
      correo,
      nombre: "Persona Con Cuenta",
      telefono: "910 111 222",
    });
    expect(res.statusCode).toBe(409);
    expect(res.json().error).toContain("ya tiene datos en la Lanzadera de Access");
    expect(await foto()).toEqual(antes);
  });
});

describe("opciones del alta", () => {
  it("solo las ve una persona administradora y traen el catálogo y a quien se puede elegir de responsable", async () => {
    const url = "/api/admin/alta/opciones";
    expect((await app.inject({ method: "GET", url })).statusCode).toBe(401);
    const lucia = (await sesionDe(app, LUCIA)).cookie;
    expect((await app.inject({ method: "GET", url, headers: { cookie: lucia } })).statusCode).toBe(
      403,
    );
    const res = await app.inject({ method: "GET", url, headers: { cookie: await comoMarta() } });
    expect(res.statusCode).toBe(200);
    const { aplicaciones, responsables } = res.json();
    expect(aplicaciones).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ idAplicacion: EXPEDIENTES, nombre: "Expedientes" }),
        expect.objectContaining({ idAplicacion: CONDOR, nombre: "Condor" }),
      ]),
    );
    expect(responsables.map((r: { usuarioRed: string }) => r.usuarioRed)).toEqual(
      expect.arrayContaining(["uprueba01", "uprueba26"]),
    );
  });
});
