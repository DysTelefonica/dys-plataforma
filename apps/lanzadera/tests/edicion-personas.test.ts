import type { FastifyInstance } from "fastify";
import { type Kysely, sql } from "kysely";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { loadDatabaseUrl } from "../src/server/config.js";
import { createDb, type Database } from "../src/server/db.js";
import { bloquearEdiciones, editarPersona } from "../src/server/edicion-personas.js";
import { Rechazo } from "../src/server/permisos-personas.js";
import {
  conBd,
  correoNuevo,
  crearApp,
  fijarPermisos,
  IVAN,
  JORGE,
  LUCIA,
  limpiarSuplantaciones,
  login,
  MARTA,
  nombreNuevo,
  obligatorios,
  ponerPersona,
  sesionDe,
} from "./helpers.js";

const EXPEDIENTES = 19;
const AHORA = new Date("2030-03-01T10:00:00Z");
const DATOS = "/datos";

type Datos = {
  nombre: string | null;
  matricula: string | null;
  usuarioRed: string | null;
  telefono: string | null;
  movil: string | null;
  responsable: string | null;
  administrador: boolean;
  activado: boolean;
  nuncaCaduca: boolean;
};

let app: FastifyInstance;
let marca = 0;

/** Estado de partida de cada prueba: lo que `crearApp` no restablece de las cinco personas sembradas. */
const PARTIDA: [string, Record<string, string | null>][] = [
  [
    MARTA,
    {
      usuariored: "uprueba01",
      matricula: "M-01",
      telefono: null,
      movil: null,
      jefedelusuario: null,
    },
  ],
  [
    IVAN,
    {
      usuariored: "uprueba02",
      matricula: "M-02",
      telefono: null,
      movil: null,
      jefedelusuario: null,
    },
  ],
  [
    LUCIA,
    {
      usuariored: "uprueba25",
      matricula: "M-25",
      telefono: "900 000 025",
      movil: null,
      jefedelusuario: "uprueba01",
    },
  ],
  [
    JORGE,
    {
      usuariored: "uprueba26",
      matricula: "M-26",
      telefono: null,
      movil: "600 000 026",
      jefedelusuario: "uprueba25",
    },
  ],
];

beforeEach(async () => {
  await limpiarSuplantaciones();
  app = await crearApp(() => AHORA);
  // La fila de Lucía puede haberse guardado con otra grafía del correo en una prueba anterior.
  await conBd((db) =>
    sql`UPDATE lanzadera_legacy.tbusuariosaplicaciones SET correousuario = ${LUCIA}
      WHERE lower(correousuario) = ${LUCIA.toLowerCase()}`.execute(db),
  );
  for (const [correo, cambios] of PARTIDA) {
    await ponerPersona(correo, {
      ...cambios,
      fechabaja: null,
      fechabloqueo: null,
      passwordnuncacaduca: 0,
    });
  }
  marca = await conBd(
    async (db) =>
      (
        await sql<{ n: number }>`SELECT coalesce(max(id), 0)::int AS n
          FROM lanzadera.auditoria_administracion`.execute(db)
      ).rows[0]?.n ?? 0,
  );
});
afterEach(() => app.close());

const idDe = (correo: string) =>
  conBd(
    async (db) =>
      (
        await db
          .selectFrom("usuarios")
          .select("id")
          .where("email", "=", correo)
          .executeTakeFirstOrThrow()
      ).id,
  );

const ver = (cookie: string | undefined, id: number) =>
  app.inject({
    method: "GET",
    url: `/api/admin/personas/${id}${DATOS}`,
    headers: cookie ? { cookie } : {},
  });
const guardar = (
  cookie: string | undefined,
  id: number | string,
  payload: unknown,
  headers: Record<string, string> = {},
) =>
  app.inject({
    method: "PUT",
    url: `/api/admin/personas/${id}${DATOS}`,
    headers: cookie ? { cookie, ...headers } : headers,
    payload: payload as object,
  });
/** Pide los datos que se muestran y guarda esos mismos con los cambios dados, como hace la pantalla. */
async function cambiar(cookie: string, id: number, cambios: Partial<Datos>) {
  const { datos } = (await ver(cookie, id)).json() as { datos: Datos };
  return guardar(cookie, id, { anterior: datos, nuevo: { ...datos, ...cambios } });
}
const comoMarta = async () => (await sesionDe(app, MARTA)).cookie;

/** Todo lo que puede cambiar esta pantalla: tras un rechazo, nada. */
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
    sesiones: await db.selectFrom("sesiones").select("id").orderBy("id").execute(),
    auditoria: await db.selectFrom("auditoria_administracion").selectAll().orderBy("id").execute(),
  }));

const fila = (correo: string) =>
  conBd(
    async (db) =>
      (
        await sql<Record<string, unknown>>`SELECT * FROM lanzadera_legacy.tbusuariosaplicaciones
          WHERE correousuario = ${correo}`.execute(db)
      ).rows[0] as Record<string, unknown>,
  );
const auditoria = () =>
  conBd(async (db) =>
    (
      await db
        .selectFrom("auditoria_administracion")
        .select(["actor_id", "accion", "sujeto_id", "detalle"])
        .where("id", ">", marca)
        .orderBy("id")
        .execute()
    ).map((a) => ({ ...a })),
  );
const nombreWeb = (id: number) =>
  conBd(
    async (db) =>
      (
        await db
          .selectFrom("usuarios")
          .select("nombre")
          .where("id", "=", id)
          .executeTakeFirstOrThrow()
      ).nombre,
  );

/** Mantiene abierta una transacción con un bloqueo tomado, en otra conexión, hasta que se libera. */
async function retener(bloqueo: (trx: Kysely<Database>) => Promise<unknown>) {
  const db = createDb(loadDatabaseUrl());
  let soltar = () => {};
  const puerta = new Promise<void>((r) => {
    soltar = r;
  });
  let tomado = () => {};
  const listo = new Promise<void>((r) => {
    tomado = r;
  });
  const transaccion = db.transaction().execute(async (trx) => {
    await bloqueo(trx);
    tomado();
    await puerta;
  });
  try {
    // Si tomar el bloqueo falla, la transacción se rechaza antes de avisar y no se espera para siempre.
    await Promise.race([listo, transaccion]);
  } catch (error) {
    await db.destroy();
    throw error;
  }
  return {
    liberar: async () => {
      soltar();
      try {
        await transaccion;
      } finally {
        await db.destroy();
      }
    },
  };
}

/** Espera, con un límite, a que alguna conexión esté parada esperando un bloqueo. */
async function esperarUnBloqueo(limiteMs = 4000): Promise<void> {
  const fin = Date.now() + limiteMs;
  while (Date.now() < fin) {
    const esperando = await conBd(
      async (db) =>
        (
          await sql<{ n: number }>`SELECT count(*)::int AS n FROM pg_stat_activity
            WHERE datname = current_database() AND wait_event_type = 'Lock'
              AND pid <> pg_backend_pid()`.execute(db)
        ).rows[0]?.n ?? 0,
    );
    if (esperando > 0) return;
    await new Promise((r) => setTimeout(r, 50));
  }
  throw new Error(`Ninguna conexión esperaba un bloqueo tras ${limiteMs} ms`);
}

/** Las dos fechas tal como están guardadas, sin pasar por la zona del proceso. */
const fechas = (correo: string) =>
  conBd(
    async (db) =>
      (
        await sql<{ alta: string | null; bloqueo: string | null }>`
          SELECT fechaalta::text AS alta, fechabloqueo::text AS bloqueo
          FROM lanzadera_legacy.tbusuariosaplicaciones WHERE correousuario = ${correo}`.execute(db)
      ).rows[0],
  );

/** Vuelve a abrir la aplicación con otro reloj. */
async function reabrir(reloj: () => Date) {
  await app.close();
  app = await crearApp(reloj);
}

describe("las fechas se guardan en hora de Madrid", () => {
  const zonas = { TZ: process.env.TZ, PGOPTIONS: process.env.PGOPTIONS };
  afterEach(() => {
    for (const [clave, valor] of Object.entries(zonas)) {
      if (valor === undefined) delete process.env[clave];
      else process.env[clave] = valor;
    }
  });

  it.each([
    ["en invierno, en UTC", "2030-01-15T23:30:00Z", "2030-01-16 00:30:00", "UTC"],
    ["en verano, en UTC", "2030-07-15T22:30:00Z", "2030-07-16 00:30:00", "UTC"],
    ["en otra zona", "2030-07-15T22:30:00Z", "2030-07-16 00:30:00", "America/New_York"],
  ])("%s, al registrar y al desactivar", async (_caso, instante, enMadrid, zona) => {
    // La zona del proceso y la de la conexión con la base.
    process.env.TZ = zona;
    process.env.PGOPTIONS = `-c TimeZone=${zona}`;
    await reabrir(() => new Date(instante));
    const cookie = await comoMarta();
    const correo = correoNuevo();
    const alta = await app.inject({
      method: "POST",
      url: "/api/admin/personas",
      headers: { cookie },
      payload: { correo, nombre: nombreNuevo(), ...obligatorios() },
    });
    expect(alta.statusCode, alta.body).toBe(201);
    expect(await fechas(correo)).toEqual({ alta: enMadrid, bloqueo: null });

    const { id } = alta.json();
    expect((await cambiar(cookie, id, { activado: false })).statusCode).toBe(200);
    expect(await fechas(correo)).toEqual({ alta: enMadrid, bloqueo: enMadrid });
    expect((await ver(cookie, id)).json().fechaBloqueo).toBe(enMadrid.slice(0, 10));
  });
});

describe("S1 · quién puede", () => {
  it("sin sesión 401 y sin ser administradora global 403, también quien solo administra una aplicación", async () => {
    const id = await idDe(JORGE);
    const cuerpo = { anterior: {}, nuevo: {} };
    expect((await ver(undefined, id)).statusCode).toBe(401);
    expect((await guardar(undefined, id, cuerpo)).statusCode).toBe(401);

    const lucia = (await sesionDe(app, LUCIA)).cookie;
    await fijarPermisos(LUCIA, EXPEDIENTES, { esusuarioadministrador: "Sí" });
    const antes = await foto();
    const sinPermiso = { error: "Solo las personas administradoras pueden hacer esto." };
    for (const res of [await ver(lucia, id), await guardar(lucia, id, cuerpo)]) {
      expect(res.statusCode).toBe(403);
      expect(res.json()).toEqual(sinPermiso);
    }
    expect(await auditoria()).toEqual([]);
    expect(await foto()).toEqual(antes);
  });

  it("viendo o actuando como otra persona no se guarda nada", async () => {
    const id = await idDe(JORGE);
    const cookie = await comoMarta();
    const { datos } = (await ver(cookie, id)).json();
    const cuerpo = { anterior: datos, nuevo: { ...datos, nuncaCaduca: true } };
    const inicio = await app.inject({
      method: "POST",
      url: "/api/suplantacion",
      headers: { cookie },
      payload: { sujetoId: await idDe(LUCIA), motivo: "Comprobar los datos", minutos: 15 },
    });
    expect(inicio.statusCode).toBe(201);
    const antes = await foto();
    expect((await guardar(cookie, id, cuerpo)).statusCode).toBe(403);

    const actuar = await app.inject({
      method: "POST",
      url: "/api/suplantacion/actuar",
      headers: { cookie },
      payload: { motivo: "Reproducir el error con su perfil" },
    });
    expect(actuar.statusCode).toBe(200);
    const res = await guardar(cookie, id, cuerpo, { "x-confirmar-actuar": "1" });
    expect(res.statusCode).toBe(403);
    expect(res.json().error).toContain("mientras se ve o se actúa como otra persona");
    expect(await foto()).toEqual(antes);
  });
});

describe("S2 · S6 · qué se puede cambiar", () => {
  it("guarda los nueve datos, el nombre también en la cuenta de la web, y no toca ninguna otra columna", async () => {
    const id = await idDe(LUCIA);
    await ponerPersona(LUCIA, {
      password: "secreto-1",
      passincialplana: "secreto-2",
      fechaalta: "2029-05-03 08:15:00",
      usuariored: null,
    });
    const antes = await fila(LUCIA);
    const res = await guardar(await comoMarta(), id, {
      anterior: (await ver(await comoMarta(), id)).json().datos,
      nuevo: {
        nombre: "  Persona Pruebanueva  ",
        matricula: "M-99",
        usuarioRed: "unueva",
        telefono: "910 000 000",
        movil: "620 000 000",
        responsable: "uprueba02",
        administrador: true,
        activado: true,
        nuncaCaduca: true,
      },
    });
    expect(res.statusCode, res.body).toBe(200);
    expect(res.json().datos).toEqual({
      nombre: "Persona Pruebanueva",
      matricula: "M-99",
      usuarioRed: "unueva",
      telefono: "910 000 000",
      movil: "620 000 000",
      responsable: "uprueba02",
      administrador: true,
      activado: true,
      nuncaCaduca: true,
    });
    const despues = await fila(LUCIA);
    expect(despues).toMatchObject({
      nombre: "Persona Pruebanueva",
      matricula: "M-99",
      usuariored: "unueva",
      telefono: "910 000 000",
      movil: "620 000 000",
      jefedelusuario: "uprueba02",
      esadministrador: "Sí",
      activado: -1,
      passwordnuncacaduca: -1,
      observaciones: `Usuario actualizado por ${MARTA}`,
    });
    const editables = [
      "observaciones",
      "nombre",
      "matricula",
      "usuariored",
      "telefono",
      "movil",
      "jefedelusuario",
      "esadministrador",
      "passwordnuncacaduca",
    ];
    const sinEditables = (f: Record<string, unknown>) =>
      Object.fromEntries(Object.entries(f).filter(([c]) => !editables.includes(c)));
    // Contraseñas, correo, fecha de alta y el resto de la fila quedan como estaban.
    expect(sinEditables(despues)).toEqual(sinEditables(antes));
    expect(await nombreWeb(id)).toBe("Persona Pruebanueva");
  });

  it("deja en las observaciones quién ha hecho el último cambio, sea cual sea el dato", async () => {
    const id = await idDe(LUCIA);
    for (const [quien, cambios] of [
      [MARTA, { telefono: "900 000 111" }],
      [IVAN, { administrador: true }],
      [MARTA, { administrador: false }],
      [IVAN, { activado: false }],
      [MARTA, { activado: true }],
    ] as const) {
      const { cookie } = await sesionDe(app, quien);
      expect((await cambiar(cookie, id, cambios)).statusCode).toBe(200);
      expect((await fila(LUCIA)).observaciones).toBe(`Usuario actualizado por ${quien}`);
    }
  });

  it("guarda la administración como «Sí» o «No» y la activación como -1 o 0, tal como las leen otras aplicaciones", async () => {
    const id = await idDe(LUCIA);
    const cookie = await comoMarta();
    // Se lee directamente la tabla, no la respuesta de la web.
    const crudo = () =>
      conBd(
        async (db) =>
          (
            await sql<{
              esadministrador: string;
              activado: number;
              fechabloqueo: Date | null;
            }>`SELECT esadministrador, activado, fechabloqueo
              FROM lanzadera_legacy.tbusuariosaplicaciones WHERE correousuario = ${LUCIA}`.execute(
              db,
            )
          ).rows[0],
      );
    expect(await crudo()).toMatchObject({ esadministrador: "No", activado: -1 });
    await cambiar(cookie, id, { administrador: true });
    expect(await crudo()).toMatchObject({ esadministrador: "Sí", activado: -1 });
    await cambiar(cookie, id, { administrador: false });
    expect(await crudo()).toMatchObject({ esadministrador: "No", activado: -1 });
    await cambiar(cookie, id, { activado: false });
    const desactivada = await crudo();
    expect(desactivada).toMatchObject({ esadministrador: "No", activado: 0 });
    expect(desactivada?.fechabloqueo).toBeInstanceOf(Date);
    await cambiar(cookie, id, { activado: true });
    expect(await crudo()).toMatchObject({ activado: -1, fechabloqueo: null });
  });

  it("el correo no se puede cambiar ni se admite ningún campo más", async () => {
    const id = await idDe(LUCIA);
    const cookie = await comoMarta();
    const { datos } = (await ver(cookie, id)).json();
    const antes = await foto();
    for (const extra of [
      { correo: correoNuevo() },
      { password: "x" },
      { fechabaja: "2030-01-01" },
    ]) {
      const res = await guardar(cookie, id, { anterior: datos, nuevo: { ...datos, ...extra } });
      expect(res.statusCode).toBe(400);
    }
    expect(await foto()).toEqual(antes);
  });

  it("los datos incluyen el correo sin permitir editarlo y las personas que se pueden elegir como responsables", async () => {
    const id = await idDe(LUCIA);
    const res = await ver(await comoMarta(), id);
    expect(res.statusCode).toBe(200);
    const cuerpo = res.json();
    expect(cuerpo.correo).toBe(LUCIA);
    expect(cuerpo.datos).toEqual({
      nombre: "Persona Prueba25",
      matricula: "M-25",
      usuarioRed: "uprueba25",
      telefono: "900 000 025",
      movil: null,
      responsable: "uprueba01",
      administrador: false,
      activado: true,
      nuncaCaduca: false,
    });
    expect(res.headers["cache-control"]).toBe("no-store");
    const usuarios = cuerpo.responsables.map((r: { usuarioRed: string }) => r.usuarioRed);
    expect(usuarios).toEqual(expect.arrayContaining(["uprueba01", "uprueba02", "uprueba26"]));
    // Ella misma no se ofrece, ni quien no tiene usuario de red.
    expect(usuarios).not.toContain("uprueba25");
    expect(cuerpo.responsables.every((r: { nombre: string }) => r.nombre.length > 0)).toBe(true);
  });
});

describe("S3 · obligatorios, recortes y longitudes", () => {
  it("el nombre es obligatorio; teléfono y móvil se pueden vaciar y quedan NULL", async () => {
    const id = await idDe(LUCIA);
    const cookie = await comoMarta();
    const antes = await foto();
    for (const vacio of ["", "   ", null]) {
      const res = await cambiar(cookie, id, { nombre: vacio });
      expect(res.statusCode, `nombre ${vacio}`).toBe(400);
      expect(Object.keys(res.json().campos)).toEqual(["nombre"]);
      expect(res.json().error).toBe(res.json().campos.nombre);
    }
    expect(await foto()).toEqual(antes);

    await ponerPersona(LUCIA, { movil: "600 000 025" });
    const res = await cambiar(cookie, id, { telefono: "   ", movil: null });
    expect(res.statusCode, res.body).toBe(200);
    expect(await fila(LUCIA)).toMatchObject({ telefono: null, movil: null });
    expect(res.json().datos).toMatchObject({ telefono: null, movil: null });
  });

  it("la matrícula no se vacía si tenía valor; si estaba vacía hay que indicarla para guardar", async () => {
    const id = await idDe(LUCIA);
    const cookie = await comoMarta();
    const antes = await foto();
    for (const vacio of ["", "   ", null]) {
      const res = await cambiar(cookie, id, { matricula: vacio });
      expect(res.statusCode, `matrícula ${vacio}`).toBe(400);
      expect(res.json().campos).toEqual({
        matricula: "La matrícula no se puede vaciar: indique otra o deje la actual.",
      });
    }
    expect(await foto()).toEqual(antes);
    expect((await cambiar(cookie, id, { matricula: "M-26B" })).statusCode).toBe(200);

    await ponerPersona(LUCIA, { matricula: null });
    const sinMatricula = await foto();
    for (const cambios of [{ telefono: "900 000 111" }, { matricula: "   " }]) {
      const res = await cambiar(cookie, id, cambios);
      expect(res.statusCode, JSON.stringify(cambios)).toBe(400);
      const matricula = "La matrícula es obligatoria.";
      expect(res.json()).toEqual({ error: matricula, campos: { matricula } });
    }
    expect(await foto()).toEqual(sinMatricula);
    const con = await cambiar(cookie, id, { matricula: "M-25", telefono: "900 000 111" });
    expect(con.statusCode, con.body).toBe(200);
    expect(await fila(LUCIA)).toMatchObject({ matricula: "M-25", telefono: "900 000 111" });
  });

  it("el usuario de red hay que indicarlo si estaba vacío, pero no cambiar ni vaciar si ya tenía valor", async () => {
    const id = await idDe(LUCIA);
    const cookie = await comoMarta();
    const antes = await foto();
    for (const usuarioRed of ["otro", "", "   ", null, "UPRUEBA25"]) {
      const res = await cambiar(cookie, id, { usuarioRed });
      expect(res.statusCode, `${usuarioRed}`).toBe(400);
      expect(res.json().campos).toEqual({
        usuarioRed: "El usuario de red ya está asignado: no se puede cambiar ni vaciar.",
      });
    }
    expect(await foto()).toEqual(antes);
    // Con el mismo valor guardado, el resto de los cambios se guardan.
    expect((await cambiar(cookie, id, { telefono: "900 222 333" })).statusCode).toBe(200);

    await ponerPersona(LUCIA, { usuariored: null });
    const sinUsuario = await foto();
    for (const cambios of [{ telefono: "900 222 444" }, { usuarioRed: "   " }]) {
      const res = await cambiar(cookie, id, cambios);
      expect(res.statusCode, JSON.stringify(cambios)).toBe(400);
      const usuarioRed = "El usuario de red es obligatorio.";
      expect(res.json()).toEqual({ error: usuarioRed, campos: { usuarioRed } });
    }
    expect(await foto()).toEqual(sinUsuario);
    const indicado = await cambiar(cookie, id, { usuarioRed: " ulucia " });
    expect(indicado.statusCode, indicado.body).toBe(200);
    expect((await fila(LUCIA)).usuariored).toBe("ulucia");
    // Quien la tenía de responsable no cambia: nada se reescribe en otras filas.
    expect((await fila(JORGE)).jefedelusuario).toBe("uprueba25");
  });

  it("sin matrícula ni usuario de red se puede desactivar, pero no reactivar ni cambiar algo más", async () => {
    const id = await idDe(LUCIA);
    const cookie = await comoMarta();
    await ponerPersona(LUCIA, { matricula: null, usuariored: null });
    const faltan = {
      matricula: "La matrícula es obligatoria.",
      usuarioRed: "El usuario de red es obligatorio.",
    };
    const activa = await foto();
    const conMas = await cambiar(cookie, id, { activado: false, telefono: "900 333 444" });
    expect(conMas.statusCode).toBe(400);
    expect(conMas.json().campos).toEqual(faltan);
    expect(await foto()).toEqual(activa);

    const baja = await cambiar(cookie, id, { activado: false });
    expect(baja.statusCode, baja.body).toBe(200);
    expect(await fila(LUCIA)).toMatchObject({ activado: 0, matricula: null, usuariored: null });

    const inactiva = await foto();
    const reactivar = await cambiar(cookie, id, { activado: true });
    expect(reactivar.statusCode).toBe(400);
    expect(reactivar.json().campos).toEqual(faltan);
    expect(await foto()).toEqual(inactiva);
  });

  it("los mensajes nombran el campo", async () => {
    const id = await idDe(LUCIA);
    const cookie = await comoMarta();
    const mensaje = async (cambios: Partial<Datos>) =>
      (await cambiar(cookie, id, cambios)).json().campos;
    expect(await mensaje({ nombre: "" })).toEqual({
      nombre: "El nombre es obligatorio y admite hasta 200 caracteres, sin caracteres de control.",
    });
    await ponerPersona(LUCIA, { usuariored: null });
    expect(await mensaje({ usuarioRed: "x".repeat(51) })).toEqual({
      usuarioRed: "El usuario de red admite hasta 50 caracteres, sin caracteres de control.",
    });
    await ponerPersona(LUCIA, { usuariored: "uprueba25" });
    expect(await mensaje({ matricula: "x".repeat(256) })).toEqual({
      matricula: "La matrícula admite hasta 255 caracteres, sin caracteres de control.",
    });
    expect(await mensaje({ telefono: "x".repeat(256) })).toEqual({
      telefono: "El teléfono admite hasta 255 caracteres, sin caracteres de control.",
    });
    expect(await mensaje({ movil: "x".repeat(256) })).toEqual({
      movil: "El móvil admite hasta 255 caracteres, sin caracteres de control.",
    });
  });

  it("rechaza las longitudes de más y los caracteres de control, y admite justo el máximo", async () => {
    await ponerPersona(LUCIA, { usuariored: null });
    const id = await idDe(LUCIA);
    const cookie = await comoMarta();
    const antes = await foto();
    const largos: [keyof Datos, number][] = [
      ["nombre", 201],
      ["usuarioRed", 51],
      ["matricula", 256],
      ["telefono", 256],
      ["movil", 256],
    ];
    for (const [campo, n] of largos) {
      const res = await cambiar(cookie, id, { usuarioRed: "unuevo", [campo]: "x".repeat(n) });
      expect(res.statusCode, campo).toBe(400);
      expect(Object.keys(res.json().campos)).toEqual([campo]);
    }
    for (const [campo, valor] of [
      ["nombre", "Persona\u0000Prueba"],
      ["usuarioRed", "u\nprueba"],
      ["matricula", "M\t1"],
      ["telefono", "9\u0007"],
      ["movil", "6\u200B6"],
    ] as const) {
      const res = await cambiar(cookie, id, { usuarioRed: "unuevo", [campo]: valor });
      expect(res.statusCode, campo).toBe(400);
      expect(Object.keys(res.json().campos)).toEqual([campo]);
    }
    expect(await foto()).toEqual(antes);

    const justo = await cambiar(cookie, id, {
      nombre: "n".repeat(200),
      usuarioRed: "u".repeat(50),
      matricula: "m".repeat(255),
    });
    expect(justo.statusCode, justo.body).toBe(200);
  });
});

describe("S4 · unicidad", () => {
  it("nombre, usuario de red y matrícula no se repiten (sin distinguir mayúsculas ni espacios) y no se dice de quién son", async () => {
    await ponerPersona(LUCIA, { usuariored: null });
    const id = await idDe(LUCIA);
    const cookie = await comoMarta();
    const antes = await foto();
    const casos: [Partial<Datos>, string, string][] = [
      [{ nombre: "  persona prueba02 " }, "nombre", "Ya hay otra persona con ese nombre."],
      [{ nombre: "PERSONA PRUEBA26" }, "nombre", "Ya hay otra persona con ese nombre."],
      [{ usuarioRed: " UPRUEBA26 " }, "usuarioRed", "Ya hay otra persona con ese usuario de red."],
      [{ matricula: "m-26" }, "matricula", "Ya hay otra persona con esa matrícula."],
    ];
    for (const [cambios, campo, texto] of casos) {
      const res = await cambiar(cookie, id, { usuarioRed: "unuevo", ...cambios });
      expect(res.statusCode, JSON.stringify(cambios)).toBe(409);
      expect(res.json()).toEqual({ error: texto, campos: { [campo]: texto } });
      expect(res.body).not.toContain("Prueba02@");
      expect(res.body).not.toContain(IVAN);
      expect(res.body).not.toContain(JORGE);
    }
    expect(await foto()).toEqual(antes);
  });

  it("varios repetidos a la vez se nombran todos", async () => {
    await ponerPersona(LUCIA, { usuariored: null });
    const res = await cambiar(await comoMarta(), await idDe(LUCIA), {
      nombre: "Persona Prueba26",
      usuarioRed: "uprueba26",
    });
    expect(res.statusCode).toBe(409);
    expect(Object.keys(res.json().campos).sort()).toEqual(["nombre", "usuarioRed"]);
  });

  it("no choca con sus propios valores aunque cambie solo las mayúsculas, y lo que no cambia no se vuelve a comprobar", async () => {
    const id = await idDe(LUCIA);
    const cookie = await comoMarta();
    expect((await cambiar(cookie, id, { nombre: "PERSONA PRUEBA25" })).statusCode).toBe(200);
    // Otra fila ya repetida de antes no impide guardar un dato distinto.
    await ponerPersona(JORGE, { matricula: "M-25" });
    expect((await cambiar(cookie, id, { telefono: "900 000 111" })).statusCode).toBe(200);
  });

  it("dos cambios simultáneos al mismo nombre: solo uno se guarda", async () => {
    const cookie = await comoMarta();
    const [a, b] = [await idDe(LUCIA), await idDe(JORGE)];
    const [uno, otro] = await Promise.all([
      cambiar(cookie, a, { nombre: "Persona Repetida" }),
      cambiar(cookie, b, { nombre: "persona repetida " }),
    ]);
    expect([uno.statusCode, otro.statusCode].sort()).toEqual([200, 409]);
    const repetidas = await conBd(
      async (db) =>
        (
          await sql<{
            n: number;
          }>`SELECT count(*)::int AS n FROM lanzadera_legacy.tbusuariosaplicaciones
            WHERE lower(btrim(nombre)) = 'persona repetida'`.execute(db)
        ).rows[0]?.n,
    );
    expect(repetidas).toBe(1);
  });
});

describe("S5 · responsable", () => {
  it("se elige entre las personas registradas con usuario de red y se guarda su usuario de red", async () => {
    const id = await idDe(LUCIA);
    const cookie = await comoMarta();
    // Se escribe con otras mayúsculas: queda lo que tiene guardada esa persona.
    const res = await cambiar(cookie, id, { responsable: " UPRUEBA26 " });
    expect(res.statusCode, res.body).toBe(200);
    expect((await fila(LUCIA)).jefedelusuario).toBe("uprueba26");
    expect(res.json().datos.responsable).toBe("uprueba26");

    expect((await cambiar(cookie, id, { responsable: null })).statusCode).toBe(200);
    expect((await fila(LUCIA)).jefedelusuario).toBeNull();
  });

  it("rechaza una persona que no está registrada, una sin usuario de red y a la propia persona", async () => {
    const id = await idDe(LUCIA);
    const cookie = await comoMarta();
    // Una fila del legacy sin cuenta en la web no es una persona registrada.
    await conBd((db) =>
      sql`INSERT INTO lanzadera_legacy.tbusuariosaplicaciones
          (correousuario, nombre, usuariored, activado, tienequecambiarlacontrasenia, usuarioimborrable,
           esadministrador, permisosasignados, passwordnuncacaduca, mantenerlanzaderaabierta, paratareasprogramadas)
          VALUES (${`sin-cuenta-${correoNuevo()}`}, 'Persona Sincuenta', 'usincuenta', -1, 0, 0, 'No', -1, 0, 0, 0)`.execute(
        db,
      ),
    );
    const antes = await foto();
    for (const responsable of ["nadie", "usincuenta", "uprueba25", "UPRUEBA25"]) {
      const res = await cambiar(cookie, id, { responsable });
      expect(res.statusCode, responsable).toBe(400);
      expect(Object.keys(res.json().campos)).toEqual(["responsable"]);
    }
    expect(await foto()).toEqual(antes);
    // Tampoco se puede elegir su propio usuario de red, recién indicado, en el mismo cambio.
    await ponerPersona(LUCIA, { usuariored: null });
    const propio = await cambiar(cookie, id, { usuarioRed: "ulucia", responsable: "ulucia" });
    expect(propio.statusCode).toBe(400);
    expect(Object.keys(propio.json().campos)).toEqual(["responsable"]);
    expect((await fila(LUCIA)).usuariored).toBeNull();
  });
});

describe("S7 · administrador global", () => {
  it("se da y se quita; la persona lo nota en su siguiente petición", async () => {
    const id = await idDe(LUCIA);
    const lucia = (await sesionDe(app, LUCIA)).cookie;
    const esAdmin = async () =>
      (await app.inject({ method: "GET", url: "/api/me", headers: { cookie: lucia } })).json()
        .esAdmin;
    expect(await esAdmin()).toBe(false);
    const cookie = await comoMarta();
    expect((await cambiar(cookie, id, { administrador: true })).statusCode).toBe(200);
    expect((await fila(LUCIA)).esadministrador).toBe("Sí");
    expect(await esAdmin()).toBe(true);
    expect((await cambiar(cookie, id, { administrador: false })).statusCode).toBe(200);
    expect((await fila(LUCIA)).esadministrador).toBe("No");
    expect(await esAdmin()).toBe(false);
    expect((await auditoria()).map(({ accion, detalle }) => [accion, detalle])).toEqual([
      ["administrador_concedido", { administrador: true }],
      ["administrador_retirado", { administrador: false }],
    ]);
  });

  it("al quitar la administración o desactivar, una sesión ya abierta lo nota en su siguiente petición", async () => {
    const [idMarta, idIvan] = [await idDe(MARTA), await idDe(IVAN)];
    const ivan = (await sesionDe(app, IVAN)).cookie;
    const cookie = await comoMarta();
    const { datos } = (await ver(ivan, idMarta)).json();
    expect(datos).toBeDefined();

    expect((await cambiar(cookie, idIvan, { administrador: false })).statusCode).toBe(200);
    const sinAdministrar = await ver(ivan, idMarta);
    expect(sinAdministrar.statusCode).toBe(403);
    const intento = await guardar(ivan, idMarta, {
      anterior: datos,
      nuevo: { ...datos, movil: "600" },
    });
    expect(intento.statusCode).toBe(403);
    expect((await fila(MARTA)).movil).toBeNull();

    await ponerPersona(IVAN, { esadministrador: "Sí" });
    expect((await ver(ivan, idMarta)).statusCode).toBe(200);
    expect((await cambiar(cookie, idIvan, { activado: false })).statusCode).toBe(200);
    expect((await ver(ivan, idMarta)).statusCode).toBe(401);
  });

  it("nadie cambia su propia administración ni su propia activación, pero sí el resto de sus datos", async () => {
    const id = await idDe(MARTA);
    const cookie = await comoMarta();
    const antes = await foto();
    for (const cambios of [{ administrador: false }, { activado: false }]) {
      const res = await cambiar(cookie, id, cambios);
      expect(res.statusCode).toBe(409);
      expect(res.json().error).toMatch(/^No puede cambiar su propia/);
    }
    expect(await foto()).toEqual(antes);
    expect((await cambiar(cookie, id, { telefono: "900 000 001" })).statusCode).toBe(200);
  });

  it("no se quita ni se desactiva a la última persona administradora global activa", async () => {
    const marta = await idDe(MARTA);
    // Quien actúa no cuenta como administradora activa (como en una carrera con otra petición).
    await ponerPersona(IVAN, { activado: 0 });
    const actual = (await ver(await comoMarta(), marta)).json().datos as Datos;
    const antes = await foto();
    for (const cambios of [{ administrador: false }, { activado: false }]) {
      const error = await conBd((db) =>
        db
          .transaction()
          .execute((trx) =>
            editarPersona(trx, {
              momento: AHORA,
              actorId: 0,
              actorCorreo: IVAN,
              sujetoId: marta,
              anterior: actual,
              nuevo: { ...actual, ...cambios },
            }),
          )
          .then(
            () => null,
            (e: unknown) => e,
          ),
      );
      expect(error).toBeInstanceOf(Rechazo);
      expect((error as Rechazo).estado).toBe(409);
      expect((error as Rechazo).message).toBe(
        "Es la última persona administradora global activa: no se le puede quitar la administración ni desactivarla.",
      );
    }
    expect(await foto()).toEqual(antes);
  });

  it("dos peticiones simultáneas que se quitan la administración una a otra: queda una", async () => {
    const [marta, ivan] = [await comoMarta(), (await sesionDe(app, IVAN)).cookie];
    const [idMarta, idIvan] = [await idDe(MARTA), await idDe(IVAN)];
    const [a, b] = await Promise.all([
      cambiar(marta, idIvan, { administrador: false }),
      cambiar(ivan, idMarta, { administrador: false }),
    ]);
    const estados = [a.statusCode, b.statusCode].sort();
    expect(estados[0]).toBe(200);
    expect([403, 409]).toContain(estados[1]);
    const quedan = await conBd(
      async (db) =>
        (
          await sql<{
            n: number;
          }>`SELECT count(*)::int AS n FROM lanzadera_legacy.tbusuariosaplicaciones
            WHERE esadministrador = 'Sí' AND activado = -1`.execute(db)
        ).rows[0]?.n,
    );
    expect(quedan).toBe(1);
  });

  it("la siguiente petición retira la sesión desactivada y exige un nuevo acceso", async () => {
    const ivan = (await sesionDe(app, IVAN)).cookie;
    const idMarta = await idDe(MARTA);
    expect((await ver(ivan, idMarta)).statusCode).toBe(200);
    // La siguiente petición comprueba también los cambios hechos directamente en el legacy.
    await ponerPersona(IVAN, { activado: 0 });
    expect((await ver(ivan, idMarta)).statusCode).toBe(401);
    await ponerPersona(IVAN, { activado: -1, esadministrador: "No" });
    expect((await ver(ivan, idMarta)).statusCode).toBe(401);
    expect((await ver((await sesionDe(app, IVAN)).cookie, idMarta)).statusCode).toBe(403);
  });

  it("dos peticiones simultáneas que se desactivan una a otra: queda una activa", async () => {
    const [marta, ivan] = [await comoMarta(), (await sesionDe(app, IVAN)).cookie];
    const [idMarta, idIvan] = [await idDe(MARTA), await idDe(IVAN)];
    const [a, b] = await Promise.all([
      cambiar(marta, idIvan, { activado: false }),
      cambiar(ivan, idMarta, { activado: false }),
    ]);
    const estados = [a.statusCode, b.statusCode].sort();
    expect(estados[0]).toBe(200);
    expect([401, 403, 409]).toContain(estados[1]);
    const quedan = await conBd(
      async (db) =>
        (
          await sql<{
            n: number;
          }>`SELECT count(*)::int AS n FROM lanzadera_legacy.tbusuariosaplicaciones
            WHERE esadministrador = 'Sí' AND activado = -1`.execute(db)
        ).rows[0]?.n,
    );
    expect(quedan).toBe(1);
  });

  it("dos cambios simultáneos dentro del servidor, sin pasar por la identidad: el segundo ve lo que dejó el primero", async () => {
    const [idMarta, idIvan] = [await idDe(MARTA), await idDe(IVAN)];
    const actual = async (id: number) =>
      (await ver((await sesionDe(app, MARTA)).cookie, id)).json().datos as Datos;
    const [deMarta, deIvan] = [await actual(idMarta), await actual(idIvan)];
    const quitar = (actorId: number, sujetoId: number, datos: Datos) =>
      conBd((db) =>
        db.transaction().execute((trx) =>
          editarPersona(trx, {
            momento: AHORA,
            actorId,
            actorCorreo: MARTA,
            sujetoId,
            anterior: datos,
            nuevo: { ...datos, administrador: false },
          }),
        ),
      );
    const resultados = await Promise.allSettled([
      quitar(idMarta, idIvan, deIvan),
      quitar(idIvan, idMarta, deMarta),
    ]);
    expect(resultados.map((r) => r.status).sort()).toEqual(["fulfilled", "rejected"]);
    const rechazado = resultados.find((r) => r.status === "rejected") as PromiseRejectedResult;
    expect(rechazado.reason).toBeInstanceOf(Rechazo);
    expect((rechazado.reason as Rechazo).estado).toBe(409);
  });
});

describe("S8 · desactivar y reactivar", () => {
  it("desactivar pone la fecha de bloqueo, cierra sus sesiones y no la deja entrar; reactivar la quita", async () => {
    const id = await idDe(LUCIA);
    const cookie = await comoMarta();
    const lucia = (await sesionDe(app, LUCIA)).cookie;
    await sesionDe(app, LUCIA);
    const me = () => app.inject({ method: "GET", url: "/api/me", headers: { cookie: lucia } });
    expect((await me()).statusCode).toBe(200);

    const res = await cambiar(cookie, id, { activado: false });
    expect(res.statusCode, res.body).toBe(200);
    expect(res.json().datos.activado).toBe(false);
    expect(await fila(LUCIA)).toMatchObject({ activado: 0, fechabaja: null });
    expect(String((await fila(LUCIA)).fechabloqueo)).toContain("2030");
    expect((await me()).statusCode).toBe(401);
    expect((await login(app, LUCIA)).statusCode).toBe(401);
    expect(
      await conBd(
        async (db) =>
          (await db.selectFrom("sesiones").select("id").where("usuario_id", "=", id).execute())
            .length,
      ),
    ).toBe(0);
    expect(await auditoria()).toEqual([
      expect.objectContaining({
        accion: "persona_desactivada",
        sujeto_id: id,
        detalle: { activa: false, sesionesCerradas: 2 },
      }),
    ]);

    expect((await cambiar(cookie, id, { activado: true })).statusCode).toBe(200);
    expect(await fila(LUCIA)).toMatchObject({ activado: -1, fechabloqueo: null, fechabaja: null });
    expect((await sesionDe(app, LUCIA)).cookie).toContain("=");
    expect((await auditoria()).map(({ accion, detalle }) => [accion, detalle])).toEqual([
      ["persona_desactivada", { activa: false, sesionesCerradas: 2 }],
      [
        "persona_activada",
        {
          activa: true,
          anterior: { activado: 0, fechabloqueo: "2030-03-01T11:00:00", fechabaja: null },
        },
      ],
    ]);
  });

  it("cada desactivación anota su propio momento, no el de una anterior", async () => {
    let momento = new Date("2030-01-15T10:00:00Z");
    await reabrir(() => momento);
    const id = await idDe(LUCIA);
    expect((await cambiar(await comoMarta(), id, { activado: false })).statusCode).toBe(200);
    expect((await fechas(LUCIA))?.bloqueo).toBe("2030-01-15 11:00:00");
    expect((await cambiar(await comoMarta(), id, { activado: true })).statusCode).toBe(200);
    expect((await fechas(LUCIA))?.bloqueo).toBeNull();
    momento = new Date("2030-07-15T10:00:00Z");
    expect((await cambiar(await comoMarta(), id, { activado: false })).statusCode).toBe(200);
    expect((await fechas(LUCIA))?.bloqueo).toBe("2030-07-15 12:00:00");
  });

  it("guardar otra vez no renueva la fecha de bloqueo ni la anota", async () => {
    const id = await idDe(LUCIA);
    const cookie = await comoMarta();
    await ponerPersona(LUCIA, {
      activado: 0,
      fechabloqueo: "2029-01-02 03:04:05",
      observaciones: "Nota previa",
    });
    const antes = await fila(LUCIA);
    expect((await cambiar(cookie, id, { activado: false })).statusCode).toBe(200);
    expect(await auditoria()).toEqual([]);
    expect(await fila(LUCIA)).toEqual(antes);
    // Cambiar otro dato de una persona desactivada tampoco la toca.
    expect((await cambiar(cookie, id, { telefono: "900 123 123" })).statusCode).toBe(200);
    expect((await fila(LUCIA)).fechabloqueo).toEqual(antes.fechabloqueo);
    expect((await fila(LUCIA)).activado).toBe(0);
  });
});

describe("S9 · la fila del legacy", () => {
  it("se localiza por el correo de la cuenta aunque cambie la grafía, y no se crea otra fila", async () => {
    const id = await idDe(LUCIA);
    await conBd((db) =>
      sql`UPDATE lanzadera_legacy.tbusuariosaplicaciones SET correousuario = ${LUCIA.toUpperCase()}
        WHERE correousuario = ${LUCIA}`.execute(db),
    );
    const filas = () =>
      conBd(
        async (db) =>
          (
            await sql<{
              n: number;
            }>`SELECT count(*)::int AS n FROM lanzadera_legacy.tbusuariosaplicaciones`.execute(db)
          ).rows[0]?.n,
      );
    const antes = await filas();
    const res = await cambiar(await comoMarta(), id, { telefono: "900 555 555" });
    expect(res.statusCode, res.body).toBe(200);
    expect(await filas()).toBe(antes);
    expect(await fila(LUCIA.toUpperCase())).toMatchObject({ telefono: "900 555 555" });
  });

  it("sin fila en el legacy responde 409 y no crea nada", async () => {
    const correo = correoNuevo();
    const { id } = await conBd((db) =>
      db
        .insertInto("usuarios")
        .values({ email: correo, nombre: "Persona Sinfila", cargo: "", password_hash: "x" })
        .returning("id")
        .executeTakeFirstOrThrow(),
    );
    const cookie = await comoMarta();
    const antes = await foto();
    const dato: Datos = {
      nombre: "Persona Sinfila",
      matricula: null,
      usuarioRed: null,
      telefono: null,
      movil: null,
      responsable: null,
      administrador: false,
      activado: false,
      nuncaCaduca: false,
    };
    expect((await ver(cookie, id)).statusCode).toBe(409);
    const res = await guardar(cookie, id, {
      anterior: dato,
      nuevo: { ...dato, nombre: "Persona Otra", usuarioRed: "uotra" },
    });
    expect(res.statusCode).toBe(409);
    expect(res.json().error).toBe(
      "Esa persona no figura en el legacy: no se pueden modificar sus datos desde aquí.",
    );
    expect(await foto()).toEqual(antes);
  });

  it("una persona que no existe responde 404", async () => {
    const cookie = await comoMarta();
    expect((await ver(cookie, 999999)).statusCode).toBe(404);
    const { datos } = (await ver(cookie, await idDe(LUCIA))).json();
    expect((await guardar(cookie, 999999, { anterior: datos, nuevo: datos })).statusCode).toBe(404);
    expect((await ver(cookie, 0)).statusCode).toBe(400);
  });
});

describe("S10 · cambios simultáneos y cambios iguales", () => {
  it("si lo guardado ya no es lo que se vio, responde 409 con los valores actuales y no escribe nada", async () => {
    const id = await idDe(LUCIA);
    const cookie = await comoMarta();
    const { datos } = (await ver(cookie, id)).json();
    // Otra persona cambia el teléfono antes de que se guarde.
    await ponerPersona(LUCIA, { telefono: "900 999 999" });
    const antes = await foto();
    const res = await guardar(cookie, id, {
      anterior: datos,
      nuevo: { ...datos, nombre: "Persona Otranombre" },
    });
    expect(res.statusCode).toBe(409);
    expect(res.json()).toEqual({
      error:
        "Los datos de esta persona han cambiado desde que se mostraron. Se muestran los valores actuales; revíselos y vuelva a intentarlo.",
      actual: { ...datos, telefono: "900 999 999" },
    });
    expect(await foto()).toEqual(antes);
  });

  it("guardar lo que ya está guardado no escribe ni anota nada", async () => {
    const id = await idDe(LUCIA);
    const cookie = await comoMarta();
    const antes = await foto();
    const { datos } = (await ver(cookie, id)).json();
    // Con otros espacios y mayúsculas solo en el recorte: lo guardado es lo mismo.
    const res = await guardar(cookie, id, {
      anterior: datos,
      nuevo: { ...datos, nombre: ` ${datos.nombre} `, movil: "  " },
    });
    expect(res.statusCode, res.body).toBe(200);
    expect(res.json().datos).toEqual(datos);
    expect(await foto()).toEqual(antes);
  });
});

describe("S11 · auditoría", () => {
  it("anota quién, a quién y los nombres de los campos, nunca los valores", async () => {
    const id = await idDe(LUCIA);
    const marta = await idDe(MARTA);
    const res = await cambiar(await comoMarta(), id, {
      nombre: "Persona Auditada",
      telefono: "910 777 888",
      responsable: "uprueba02",
      administrador: true,
    });
    expect(res.statusCode, res.body).toBe(200);
    const filas = await auditoria();
    expect(filas).toEqual([
      {
        actor_id: marta,
        accion: "persona_datos_cambiados",
        sujeto_id: id,
        detalle: { campos: ["nombre", "telefono", "responsable"] },
      },
      {
        actor_id: marta,
        accion: "administrador_concedido",
        sujeto_id: id,
        detalle: { administrador: true },
      },
    ]);
    const texto = JSON.stringify(filas);
    for (const valor of ["Persona Auditada", "910 777 888", "uprueba02", LUCIA]) {
      expect(texto).not.toContain(valor);
    }
  });
});

describe("contraseña que nunca caduca", () => {
  const conFila = (antes: Awaited<ReturnType<typeof foto>>, cambios: Record<string, unknown>) =>
    antes.legacy.map((f) => (f.correousuario === LUCIA ? { ...f, ...cambios } : f));
  const cambiada = (actor: number, id: number, anterior: number, nuevo: number) => ({
    actor_id: actor,
    accion: "persona_datos_cambiados",
    sujeto_id: id,
    detalle: { campos: ["nuncaCaduca"], nuncaCaduca: { anterior, nuevo } },
  });

  it("se marca con -1 y se quita con 0, con el valor anterior y el nuevo en la auditoría, y nada más cambia", async () => {
    const id = await idDe(LUCIA);
    const marta = await idDe(MARTA);
    const cookie = await comoMarta();
    await ponerPersona(LUCIA, { password: "secreto-1", tienequecambiarlacontrasenia: -1 });
    const antes = await foto();
    const observaciones = `Usuario actualizado por ${MARTA}`;
    for (const [nuncaCaduca, guardado] of [
      [true, -1],
      [false, 0],
    ] as const) {
      const res = await cambiar(cookie, id, { nuncaCaduca });
      expect(res.statusCode, res.body).toBe(200);
      expect(res.json().datos.nuncaCaduca).toBe(nuncaCaduca);
      const despues = await foto();
      expect(despues).toEqual({
        ...antes,
        auditoria: despues.auditoria,
        legacy: conFila(antes, { passwordnuncacaduca: guardado, observaciones }),
      });
    }
    expect(await auditoria()).toEqual([cambiada(marta, id, 0, -1), cambiada(marta, id, -1, 0)]);
  });

  it("cualquier valor distinto de 0 es una marca: no se reescribe al cambiar otro dato y se quita con 0", async () => {
    const id = await idDe(LUCIA);
    const cookie = await comoMarta();
    const regla = sql`tbusuariosaplicaciones_passwordnuncacaduca_ck`;
    const tabla = sql`lanzadera_legacy.tbusuariosaplicaciones`;
    await conBd((db) => sql`ALTER TABLE ${tabla} DROP CONSTRAINT ${regla}`.execute(db));
    try {
      await ponerPersona(LUCIA, { passwordnuncacaduca: 1 });
      expect((await ver(cookie, id)).json().datos.nuncaCaduca).toBe(true);
      expect((await cambiar(cookie, id, { telefono: "900 000 108" })).statusCode).toBe(200);
      expect(await fila(LUCIA)).toMatchObject({ telefono: "900 000 108", passwordnuncacaduca: 1 });
      expect((await cambiar(cookie, id, { nuncaCaduca: false })).statusCode).toBe(200);
      expect(await fila(LUCIA)).toMatchObject({ passwordnuncacaduca: 0 });
      expect((await auditoria())[1]).toEqual(cambiada(await idDe(MARTA), id, 1, 0));
    } finally {
      await ponerPersona(LUCIA, { passwordnuncacaduca: 0 });
      await conBd((db) =>
        sql`ALTER TABLE ${tabla} ADD CONSTRAINT ${regla} CHECK (passwordnuncacaduca IN (0, -1))`.execute(
          db,
        ),
      );
    }
  });

  it("si la marca cambió desde que se mostró, 409 con los valores actuales y sin escribir", async () => {
    const id = await idDe(LUCIA);
    const cookie = await comoMarta();
    const { datos } = (await ver(cookie, id)).json();
    await ponerPersona(LUCIA, { passwordnuncacaduca: -1 });
    const antes = await foto();
    const res = await guardar(cookie, id, {
      anterior: datos,
      nuevo: { ...datos, telefono: "900 000 108" },
    });
    expect(res.statusCode).toBe(409);
    expect(res.json().actual).toEqual({ ...datos, nuncaCaduca: true });
    expect(await foto()).toEqual(antes);
  });

  it("una pantalla anterior, que no envía la marca, tiene que recargar: no se escribe nada", async () => {
    const id = await idDe(LUCIA);
    const cookie = await comoMarta();
    await ponerPersona(LUCIA, { passwordnuncacaduca: -1 });
    const { datos } = (await ver(cookie, id)).json();
    const { nuncaCaduca: _sin, ...viejos } = datos;
    const antes = await foto();
    for (const cuerpo of [
      { anterior: viejos, nuevo: { ...viejos, telefono: "900 000 108" } },
      { anterior: datos, nuevo: viejos },
    ]) {
      const res = await guardar(cookie, id, cuerpo);
      expect(res.statusCode).toBe(400);
      expect(res.json()).toEqual({
        error:
          "Esta pantalla está desactualizada y no se ha guardado nada. Recargue la página y vuelva a introducir los cambios.",
      });
    }
    expect(await foto()).toEqual(antes);
  });
});

describe("datos guardados que ya no cumplen los límites", () => {
  const LARGO = "u".repeat(60);
  const CONTROL = "6\u0007 000";
  const columnas = () =>
    fila(LUCIA).then((f) => ({ usuariored: f.usuariored, movil: f.movil, nombre: f.nombre }));

  it("la persona se puede desactivar, quitar la administración y cambiar el teléfono, y esos valores no se tocan", async () => {
    await ponerPersona(LUCIA, { usuariored: LARGO, movil: CONTROL, esadministrador: "Sí" });
    const id = await idDe(LUCIA);
    const cookie = await comoMarta();
    const guardados = await columnas();
    expect(guardados).toMatchObject({ usuariored: LARGO, movil: CONTROL });

    const telefono = await cambiar(cookie, id, { telefono: "900 123 456" });
    expect(telefono.statusCode, telefono.body).toBe(200);
    const sinAdministrar = await cambiar(cookie, id, { administrador: false });
    expect(sinAdministrar.statusCode, sinAdministrar.body).toBe(200);
    const desactivada = await cambiar(cookie, id, { activado: false });
    expect(desactivada.statusCode, desactivada.body).toBe(200);
    expect(await fila(LUCIA)).toMatchObject({
      telefono: "900 123 456",
      esadministrador: "No",
      activado: 0,
    });
    expect(await columnas()).toEqual(guardados);
  });

  it("cambiar uno de esos campos a otro valor no válido sigue rechazado", async () => {
    await ponerPersona(LUCIA, { usuariored: null, movil: CONTROL });
    const id = await idDe(LUCIA);
    const cookie = await comoMarta();
    const antes = await foto();
    for (const [campo, valor] of [
      ["movil", "5\u0008"],
      ["movil", "x".repeat(256)],
      ["usuarioRed", "u".repeat(51)],
    ] as const) {
      const res = await cambiar(cookie, id, { usuarioRed: "unuevo", [campo]: valor });
      expect(res.statusCode, campo).toBe(400);
      expect(Object.keys(res.json().campos)).toEqual([campo]);
    }
    expect(await foto()).toEqual(antes);
  });
});

describe("bloqueo de ediciones compartido con el alta", () => {
  it("un alta espera al mismo bloqueo que las ediciones y termina al soltarse", async () => {
    const cookie = await comoMarta();
    const retenido = await retener((trx) => bloquearEdiciones(trx));
    let alta!: Promise<Awaited<ReturnType<typeof app.inject>>>;
    let terminada = false;
    try {
      alta = Promise.resolve(
        app.inject({
          method: "POST",
          url: "/api/admin/personas",
          headers: { cookie },
          payload: {
            correo: correoNuevo(),
            nombre: `Persona Nueva ${Date.now()}`,
            ...obligatorios(),
          },
        }),
      );
      alta.then(() => {
        terminada = true;
      });
      await esperarUnBloqueo();
      expect(terminada).toBe(false);
    } finally {
      await retenido.liberar();
    }
    expect((await alta).statusCode).toBe(201);
  });

  it("un alta que no consigue el bloqueo responde 503, sin cuenta, fila, enlace ni auditoría, y funciona al soltarlo", async () => {
    const cookie = await comoMarta();
    const correo = correoNuevo();
    const payload = { correo, nombre: `Persona Ocupada ${Date.now()}`, ...obligatorios() };
    const enlaces = () =>
      conBd(async (db) => (await db.selectFrom("enlaces_acceso").select("id").execute()).length);
    const antes = await foto();
    const enlacesAntes = await enlaces();
    const retenido = await retener((trx) => bloquearEdiciones(trx));
    let res: Awaited<ReturnType<typeof app.inject>>;
    const inicio = Date.now();
    try {
      res = await app.inject({
        method: "POST",
        url: "/api/admin/personas",
        headers: { cookie },
        payload,
      });
    } finally {
      await retenido.liberar();
    }
    expect(res.statusCode, res.body).toBe(503);
    expect(Date.now() - inicio).toBeLessThan(9000);
    expect(res.json()).toEqual({
      error:
        "La ficha está ocupada en este momento. No se ha guardado ningún cambio; vuelva a intentarlo.",
    });
    expect(await foto()).toEqual(antes);
    expect(await enlaces()).toBe(enlacesAntes);
    expect(
      (
        await conBd((db) =>
          sql`SELECT 1 FROM lanzadera_legacy.tbusuariosaplicaciones
              WHERE lower(correousuario) = ${correo}`.execute(db),
        )
      ).rows,
    ).toEqual([]);

    const despues = await app.inject({
      method: "POST",
      url: "/api/admin/personas",
      headers: { cookie },
      payload,
    });
    expect(despues.statusCode, despues.body).toBe(201);
  }, 25_000);

  it("si otra conexión retiene la ficha, la edición responde 503 dentro del límite, sin escribir ni anotar nada, y funciona al soltarla", async () => {
    const id = await idDe(LUCIA);
    const cookie = await comoMarta();
    const antes = await foto();
    const retenido = await retener((trx) =>
      sql`SELECT 1 FROM lanzadera_legacy.tbusuariosaplicaciones
          WHERE correousuario = ${LUCIA} FOR UPDATE`.execute(trx),
    );
    const inicio = Date.now();
    let res: Awaited<ReturnType<typeof cambiar>>;
    try {
      res = await cambiar(cookie, id, { telefono: "900 777 666" });
    } finally {
      await retenido.liberar();
    }
    const tardanza = Date.now() - inicio;
    expect(res.statusCode, res.body).toBe(503);
    expect(res.json()).toEqual({
      error:
        "La ficha está ocupada en este momento. No se ha guardado ningún cambio; vuelva a intentarlo.",
    });
    expect(tardanza).toBeLessThan(9000);
    expect(await foto()).toEqual(antes);
    expect(await auditoria()).toEqual([]);

    const despues = await cambiar(cookie, id, { telefono: "900 777 666" });
    expect(despues.statusCode, despues.body).toBe(200);
    expect((await fila(LUCIA)).telefono).toBe("900 777 666");
  }, 25_000);
});

describe("persona bloqueada desde Access", () => {
  const BLOQUEO = "2029-05-03 08:15:00";
  /** Como la deja Access: sigue con `activado = -1` y escribe la fecha de bloqueo. */
  const bloquear = () => ponerPersona(LUCIA, { activado: -1, fechabloqueo: BLOQUEO });

  it("el formulario la da por no activada con su fecha de bloqueo, y desbloquear la deja entrar, en un solo paso", async () => {
    await bloquear();
    const id = await idDe(LUCIA);
    const cookie = await comoMarta();
    expect((await login(app, LUCIA)).statusCode).toBe(401);
    const vista = (await ver(cookie, id)).json();
    expect(vista.datos.activado).toBe(false);
    expect(vista.fechaBloqueo).toBe("2029-05-03");

    const res = await cambiar(cookie, id, { activado: true });
    expect(res.statusCode, res.body).toBe(200);
    expect(await fila(LUCIA)).toMatchObject({ activado: -1, fechabloqueo: null, fechabaja: null });
    expect((await login(app, LUCIA)).statusCode).toBe(204);
    expect(await auditoria()).toEqual([
      expect.objectContaining({
        accion: "persona_activada",
        sujeto_id: id,
        detalle: {
          activa: true,
          anterior: { activado: -1, fechabloqueo: "2029-05-03T08:15:00", fechabaja: null },
        },
      }),
    ]);
  });

  it("un bloqueo puesto o quitado desde Access con el formulario abierto da 409 con los valores actuales y no escribe nada", async () => {
    const id = await idDe(LUCIA);
    const cookie = await comoMarta();
    // Se abre sin bloqueo; Access bloquea antes de guardar.
    const abierta = (await ver(cookie, id)).json().datos as Datos;
    await bloquear();
    let antes = await foto();
    let res = await guardar(cookie, id, {
      anterior: abierta,
      nuevo: { ...abierta, telefono: "900 111 000" },
    });
    expect(res.statusCode).toBe(409);
    expect(res.json().actual).toEqual({ ...abierta, activado: false });
    expect(await foto()).toEqual(antes);

    // Se abre bloqueada; Access la desbloquea antes de guardar.
    const bloqueada = (await ver(cookie, id)).json().datos as Datos;
    await ponerPersona(LUCIA, { fechabloqueo: null });
    antes = await foto();
    res = await guardar(cookie, id, {
      anterior: bloqueada,
      nuevo: { ...bloqueada, activado: true },
    });
    expect(res.statusCode).toBe(409);
    expect(res.json().actual).toEqual({ ...bloqueada, activado: true });
    expect(await foto()).toEqual(antes);
  });

  it("cambiar otros datos de una persona bloqueada no toca el bloqueo", async () => {
    await bloquear();
    const id = await idDe(LUCIA);
    const antes = await fila(LUCIA);
    const res = await cambiar(await comoMarta(), id, { telefono: "900 222 333" });
    expect(res.statusCode, res.body).toBe(200);
    const despues = await fila(LUCIA);
    expect(despues).toMatchObject({ telefono: "900 222 333", activado: -1 });
    expect(despues.fechabloqueo).toEqual(antes.fechabloqueo);
    expect(await auditoria()).toEqual([
      expect.objectContaining({ accion: "persona_datos_cambiados" }),
    ]);
  });
});

describe("reactivar a quien tiene fecha de baja", () => {
  const BAJA = "2029-03-15 00:00:00";
  const BLOQUEO = "2029-05-03 08:15:00";
  const VISTA = { fechaBaja: "2029-03-15", fechaBloqueo: null as string | null };
  const SIN_VER =
    "Esa persona tiene fecha de baja en el legacy: solo se reactiva desde su ficha, en la Lanzadera, confirmando esa fecha.";
  const CAMBIADOS =
    "Los datos de esta persona han cambiado desde que se mostraron. Se muestran los valores actuales; revíselos y vuelva a intentarlo.";

  async function reactivar(cookie: string, id: number, bajaVista?: unknown) {
    const { datos } = (await ver(cookie, id)).json() as { datos: Datos };
    return guardar(cookie, id, {
      anterior: datos,
      nuevo: { ...datos, activado: true },
      ...(bajaVista !== undefined && { bajaVista }),
    });
  }

  it.each<[string, number, string | null, string | null]>([
    ["desactivada, con baja", 0, null, BAJA],
    ["desactivada y bloqueada, con baja", 0, BLOQUEO, BAJA],
    ["activada, con baja", -1, null, BAJA],
    ["activada y bloqueada, con baja", -1, BLOQUEO, BAJA],
    ["activada, con baja futura", -1, null, "2031-06-01 00:00:00"],
    ["desactivada y bloqueada, sin baja", 0, BLOQUEO, null],
  ])(
    "%s: queda activa en el Access y en la web, y entra",
    async (_caso, activado, fechabloqueo, fechabaja) => {
      const id = await idDe(LUCIA);
      const cookie = await comoMarta();
      await ponerPersona(LUCIA, { activado, fechabloqueo, fechabaja });
      // La cuenta de la web, además, bloqueada por fallos de contraseña.
      await conBd((db) =>
        db
          .updateTable("usuarios")
          .set({ fallos_login: 50, bloqueado_hasta: new Date(AHORA.getTime() + 600_000) })
          .where("id", "=", id)
          .execute(),
      );
      expect((await login(app, LUCIA)).statusCode).toBe(401);
      const antes = await foto();
      const { fechaBaja, fechaBloqueo } = (await ver(cookie, id)).json();

      const res = await reactivar(cookie, id, fechaBaja ? { fechaBaja, fechaBloqueo } : undefined);
      expect(res.statusCode, res.body).toBe(200);
      expect(await auditoria()).toEqual([
        {
          actor_id: await idDe(MARTA),
          accion: "persona_activada",
          sujeto_id: id,
          detalle: {
            activa: true,
            anterior: {
              activado,
              fechabloqueo: fechabloqueo?.replace(" ", "T") ?? null,
              fechabaja: fechabaja?.replace(" ", "T") ?? null,
            },
          },
        },
      ]);
      // Cambia eso y nada más: ni la contraseña, ni los permisos, ni las demás personas.
      const despues = await foto();
      expect(despues).toEqual({
        ...antes,
        auditoria: despues.auditoria,
        usuarios: antes.usuarios.map((u) =>
          u.id === id ? { ...u, fallos_login: 0, bloqueado_hasta: null } : u,
        ),
        legacy: antes.legacy.map((f) =>
          f.correousuario === LUCIA
            ? {
                ...f,
                activado: -1,
                fechabloqueo: null,
                fechabaja: null,
                observaciones: `Usuario actualizado por ${MARTA}`,
              }
            : f,
        ),
      });
      expect((await login(app, LUCIA)).statusCode).toBe(204);
    },
  );

  it("también olvida los fallos de contraseña desde una dirección", async () => {
    const id = await idDe(LUCIA);
    const cookie = await comoMarta();
    for (let i = 0; i < 5; i++) await login(app, LUCIA, "no-es-la-suya");
    expect((await login(app, LUCIA)).statusCode).toBe(401);
    await ponerPersona(LUCIA, { activado: 0, fechabaja: BAJA });
    expect((await reactivar(cookie, id, VISTA)).statusCode).toBe(200);
    expect((await login(app, LUCIA)).statusCode).toBe(204);
  });

  it.each<[string, Record<string, string | null>, unknown, number, string]>([
    ["sin haber visto la baja", {}, undefined, 409, SIN_VER],
    ["con otra fecha de baja", {}, { ...VISTA, fechaBaja: "2029-03-14" }, 409, CAMBIADOS],
    ["con un bloqueo que no se vio", { fechabloqueo: BLOQUEO }, VISTA, 409, CAMBIADOS],
    ["si la baja ya no está", { fechabaja: null }, VISTA, 409, CAMBIADOS],
    ["sin usuario de red", { usuariored: null }, VISTA, 400, "El usuario de red es obligatorio."],
    ["sin matrícula", { matricula: null }, VISTA, 400, "La matrícula es obligatoria."],
    ["con una baja mal formada", {}, { fechaBaja: 1 }, 400, "Los datos no son válidos."],
  ])("%s se rechaza y no cambia nada", async (_caso, cambios, vista, estado, error) => {
    const id = await idDe(LUCIA);
    const cookie = await comoMarta();
    await ponerPersona(LUCIA, { activado: 0, fechabaja: BAJA, ...cambios });
    const antes = await foto();
    const res = await reactivar(cookie, id, vista);
    expect(res.statusCode, res.body).toBe(estado);
    expect(res.json().error).toBe(error);
    expect(await foto()).toEqual(antes);
  });

  it("si otra aplicación cambia la baja mientras se guarda, no se escribe nada", async () => {
    const id = await idDe(LUCIA);
    const cookie = await comoMarta();
    await ponerPersona(LUCIA, { activado: 0, fechabaja: BAJA });
    const retenido = await retener((trx) =>
      sql`UPDATE lanzadera_legacy.tbusuariosaplicaciones SET fechabaja = '2029-04-01'
        WHERE correousuario = ${LUCIA}`.execute(trx),
    );
    const pedida = reactivar(cookie, id, VISTA);
    try {
      await esperarUnBloqueo();
    } finally {
      await retenido.liberar();
    }
    const res = await pedida;
    expect(res.statusCode).toBe(409);
    expect(res.json()).toMatchObject({ error: CAMBIADOS, actual: { activado: false } });
    expect(await fila(LUCIA)).toMatchObject({ activado: 0 });
    expect((await ver(cookie, id)).json().fechaBaja).toBe("2029-04-01");
    expect(await auditoria()).toEqual([]);
  });

  it("si la cuenta de la web está retenida, tampoco cambia el Access", async () => {
    const id = await idDe(LUCIA);
    const cookie = await comoMarta();
    await ponerPersona(LUCIA, { activado: 0, fechabaja: BAJA });
    const antes = await foto();
    // NO KEY: no frena la clave ajena de la auditoría, solo el UPDATE de la cuenta.
    const retenido = await retener((trx) =>
      sql`SELECT 1 FROM lanzadera.usuarios WHERE id = ${id} FOR NO KEY UPDATE`.execute(trx),
    );
    try {
      expect((await reactivar(cookie, id, VISTA)).statusCode).toBe(503);
    } finally {
      await retenido.liberar();
    }
    expect(await foto()).toEqual(antes);
  }, 25_000);

  it("dos administradoras a la vez: solo una reactivación se guarda y se anota", async () => {
    const id = await idDe(LUCIA);
    const marta = await comoMarta();
    const ivan = (await sesionDe(app, IVAN)).cookie;
    await ponerPersona(LUCIA, { activado: 0, fechabaja: BAJA });
    const { datos } = (await ver(marta, id)).json() as { datos: Datos };
    const cuerpo = { anterior: datos, nuevo: { ...datos, activado: true }, bajaVista: VISTA };
    const res = await Promise.all([guardar(marta, id, cuerpo), guardar(ivan, id, cuerpo)]);
    expect(res.map((r) => r.statusCode).sort()).toEqual([200, 409]);
    expect(await auditoria()).toHaveLength(1);
  });

  it("cambiar otros datos no toca la fecha de baja", async () => {
    const id = await idDe(LUCIA);
    await ponerPersona(LUCIA, { activado: 0, fechabaja: BAJA });
    const antes = await fila(LUCIA);
    const res = await cambiar(await comoMarta(), id, { telefono: "900 000 000" });
    expect(res.statusCode, res.body).toBe(200);
    expect(await fila(LUCIA)).toMatchObject({ activado: 0, fechabaja: antes.fechabaja });
  });
});
