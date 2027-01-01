import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { FastifyInstance } from "fastify";
import { sql } from "kysely";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  conBd,
  correoNuevo,
  crearApp,
  fijarPermisos,
  IVAN,
  JORGE,
  LUCIA,
  MARTA,
  nombreNuevo,
  obligatorios,
  sesionDe,
} from "./helpers.js";

/** Expedientes, Condor y Seguridad según `config/aplicaciones.json`; 77 no está en el catálogo. */
const EXPEDIENTES = 19;
const CONDOR = 23;
const SEGURIDAD = 16;
const AJENA = 77;

const SEIS = [
  "EsUsuarioAdministrador",
  "EsUsuarioCalidad",
  "EsUsuarioEconomia",
  "EsUsuarioSecretaria",
  "EsUsuarioTecnico",
  "EsUsuarioCalidadAvisos",
] as const;
type Seis = (typeof SEIS)[number];
const SIETE = [...SEIS, "EsUsuarioSinAcceso"] as const;

/** Lo que se envía: los seis marcados. */
const marcar = (...activos: Seis[]) =>
  Object.fromEntries(SEIS.map((i) => [i, activos.includes(i)]));
/** Lo que queda guardado: «Sí» en los marcados y «No» en el resto, incluido `EsUsuarioSinAcceso`. */
const valores = (...activos: Seis[]) =>
  Object.fromEntries(SIETE.map((i) => [i, (activos as string[]).includes(i) ? "Sí" : "No"]));
const NULOS = Object.fromEntries(SIETE.map((i) => [i, null]));

let app: FastifyInstance;

beforeEach(async () => {
  app = await crearApp(() => new Date("2030-03-01T10:00:00Z"));
});
afterEach(() => app.close());

/** Todo lo que puede cambiar una petición de esta pantalla: tras un rechazo, nada. */
async function foto() {
  return conBd(async (db) => ({
    usuarios: await db.selectFrom("usuarios").selectAll().orderBy("id").execute(),
    legacy: (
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
    auditoria: await db.selectFrom("auditoria_administracion").selectAll().orderBy("id").execute(),
    enlaces: await db.selectFrom("enlaces_acceso").selectAll().orderBy("id").execute(),
  }));
}

const auditoria = () =>
  conBd((db) => db.selectFrom("auditoria_administracion").selectAll().orderBy("id").execute());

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

/** Filas guardadas de una persona, tal cual están en `lanzadera_legacy`. */
const guardadas = (correo: string) =>
  conBd(
    async (db) =>
      (
        await sql<
          Record<string, unknown>
        >`SELECT * FROM lanzadera_legacy.tbusuariosaplicacionespermisos WHERE correousuario = ${correo} ORDER BY idaplicacion`.execute(
          db,
        )
      ).rows,
  );

/** La fila que debe quedar guardada: los siete indicadores con su columna en minúsculas. */
const fila = (correo: string, idaplicacion: number, ...activos: Seis[]) => ({
  correousuario: correo,
  idaplicacion,
  ...Object.fromEntries(Object.entries(valores(...activos)).map(([k, v]) => [k.toLowerCase(), v])),
});

const ruta = (id: number | string, idApp: number | string) =>
  `/api/admin/personas/${id}/permisos/${idApp}`;
const guardar = (
  cookie: string,
  id: number | string,
  idApp: number | string,
  payload: object | undefined,
  headers: Record<string, string> = {},
) => app.inject({ method: "PUT", url: ruta(id, idApp), headers: { cookie, ...headers }, payload });
const quitar = (
  cookie: string,
  id: number | string,
  idApp: number | string,
  payload: object | undefined,
  headers: Record<string, string> = {},
) =>
  app.inject({ method: "DELETE", url: ruta(id, idApp), headers: { cookie, ...headers }, payload });
const ver = (cookie: string | undefined, id: number | string) =>
  app.inject({
    method: "GET",
    url: `/api/admin/personas/${id}/permisos`,
    headers: cookie ? { cookie } : {},
  });

/** Registra a una persona nueva (sin permisos) como Marta. */
async function registrar() {
  const { cookie } = await sesionDe(app, MARTA);
  const correo = correoNuevo();
  const res = await app.inject({
    method: "POST",
    url: "/api/admin/personas",
    headers: { cookie },
    payload: { correo, nombre: nombreNuevo(), ...obligatorios() },
  });
  expect(res.statusCode).toBe(201);
  return { cookie, correo, id: res.json().id as number };
}

describe("S1, S2, S5 · guardar los permisos de una aplicación", () => {
  it("sin fila previa la crea con los siete indicadores explícitos y anota una auditoría sin datos personales", async () => {
    const { cookie, correo, id } = await registrar();
    const antes = await auditoria();
    const res = await guardar(cookie, id, EXPEDIENTES, {
      anterior: null,
      nuevo: marcar("EsUsuarioTecnico", "EsUsuarioCalidad"),
    });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ permisos: valores("EsUsuarioTecnico", "EsUsuarioCalidad") });
    expect(await guardadas(correo)).toEqual([
      fila(correo, EXPEDIENTES, "EsUsuarioTecnico", "EsUsuarioCalidad"),
    ]);

    const despues = await auditoria();
    expect(despues).toHaveLength(antes.length + 1);
    const ultima = despues.at(-1);
    expect(ultima).toMatchObject({
      accion: "permisos_cambiados",
      actor_id: await idDe(MARTA),
      sujeto_id: id,
      detalle: {
        idAplicacion: EXPEDIENTES,
        antes: null,
        despues: valores("EsUsuarioTecnico", "EsUsuarioCalidad"),
      },
    });
    expect(JSON.stringify(ultima)).not.toContain(correo);
  });

  it("con una fila previa con valores sin rellenar la sustituye, deja «No» donde había NULL y anota los dos estados", async () => {
    const { cookie, correo, id } = await registrar();
    await fijarPermisos(correo, EXPEDIENTES, { esusuariotecnico: "Sí", esusuariosinacceso: "Sí" });
    const previo = { ...NULOS, EsUsuarioTecnico: "Sí", EsUsuarioSinAcceso: "Sí" };
    const res = await guardar(cookie, id, EXPEDIENTES, {
      anterior: previo,
      nuevo: marcar("EsUsuarioEconomia"),
    });
    expect(res.statusCode).toBe(200);
    expect(await guardadas(correo)).toEqual([fila(correo, EXPEDIENTES, "EsUsuarioEconomia")]);
    expect((await auditoria()).at(-1)?.detalle).toEqual({
      idAplicacion: EXPEDIENTES,
      antes: previo,
      despues: valores("EsUsuarioEconomia"),
    });
  });

  it("marcar solo «avisos de calidad» se guarda, pero no da acceso a la aplicación", async () => {
    const { cookie } = await sesionDe(app, MARTA);
    const lucia = await idDe(LUCIA);
    const res = await guardar(cookie, lucia, SEGURIDAD, {
      anterior: null,
      nuevo: marcar("EsUsuarioCalidadAvisos"),
    });
    expect(res.statusCode).toBe(200);
    expect(await guardadas(LUCIA)).toContainEqual(fila(LUCIA, SEGURIDAD, "EsUsuarioCalidadAvisos"));
    const { cookie: deLucia } = await sesionDe(app, LUCIA);
    const me = (
      await app.inject({ method: "GET", url: "/api/me", headers: { cookie: deLucia } })
    ).json();
    expect(me.aplicaciones.map((a: { clave: string }) => a.clave)).not.toContain("seguridad");
    expect(me.otrasAplicaciones.map((a: { clave: string }) => a.clave)).toContain("seguridad");
  });

  it.each([
    ["ninguna casilla marcada", { anterior: null, nuevo: marcar() }],
    ["sin «nuevo»", { anterior: null }],
    ["sin «anterior»", { nuevo: marcar("EsUsuarioTecnico") }],
    [
      "con «EsUsuarioSinAcceso», que no tiene casilla",
      { anterior: null, nuevo: { ...marcar("EsUsuarioTecnico"), EsUsuarioSinAcceso: true } },
    ],
    [
      "con un permiso que no es booleano",
      { anterior: null, nuevo: { ...marcar(), EsUsuarioTecnico: "Sí" } },
    ],
    ["con un campo de más", { anterior: null, nuevo: marcar("EsUsuarioTecnico"), extra: 1 }],
  ])("%s: responde 400 y no cambia nada", async (_caso, payload) => {
    const { cookie, id } = await registrar();
    const antes = await foto();
    const res = await guardar(cookie, id, EXPEDIENTES, payload);
    expect(res.statusCode).toBe(400);
    expect(res.json().error).toEqual(expect.any(String));
    expect(await foto()).toEqual(antes);
  });

  it("sin ninguna casilla marcada el mensaje dice qué hacer", async () => {
    const { cookie, id } = await registrar();
    const res = await guardar(cookie, id, EXPEDIENTES, { anterior: null, nuevo: marcar() });
    expect(res.json().error).toBe(
      "Marque al menos un permiso; para quitarlos todos, use «Quitar permisos».",
    );
  });

  it("una persona se ve en su menú con el cambio en su siguiente petición, y deja de verse al quitarlo", async () => {
    const { cookie } = await sesionDe(app, MARTA);
    const { cookie: deLucia } = await sesionDe(app, LUCIA);
    const lucia = await idDe(LUCIA);
    const claves = async () =>
      (
        (await app.inject({ method: "GET", url: "/api/me", headers: { cookie: deLucia } })).json()
          .aplicaciones as { clave: string }[]
      ).map((a) => a.clave);
    expect(await claves()).not.toContain("seguridad");
    expect(
      (
        await guardar(cookie, lucia, SEGURIDAD, {
          anterior: null,
          nuevo: marcar("EsUsuarioTecnico"),
        })
      ).statusCode,
    ).toBe(200);
    expect(await claves()).toContain("seguridad");
    expect(
      (await quitar(cookie, lucia, SEGURIDAD, { anterior: valores("EsUsuarioTecnico") }))
        .statusCode,
    ).toBe(200);
    expect(await claves()).not.toContain("seguridad");
  });

  it("es una sola transacción: si falla la auditoría no queda el cambio", async () => {
    const { cookie, correo, id } = await registrar();
    const antes = await foto();
    await conBd(async (db) => {
      await sql`CREATE FUNCTION lanzadera.fallo_de_prueba() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'fallo de prueba'; END $$`.execute(
        db,
      );
      await sql`CREATE TRIGGER fallo_de_prueba BEFORE INSERT ON lanzadera.auditoria_administracion FOR EACH ROW EXECUTE FUNCTION lanzadera.fallo_de_prueba()`.execute(
        db,
      );
    });
    try {
      const res = await guardar(cookie, id, EXPEDIENTES, {
        anterior: null,
        nuevo: marcar("EsUsuarioTecnico"),
      });
      expect(res.statusCode).toBe(500);
      expect(await guardadas(correo)).toEqual([]);
      expect(await foto()).toEqual(antes);
    } finally {
      await conBd(async (db) => {
        await sql`DROP TRIGGER fallo_de_prueba ON lanzadera.auditoria_administracion`.execute(db);
        await sql`DROP FUNCTION lanzadera.fallo_de_prueba()`.execute(db);
      });
    }
  });
});

describe("S4 · concurrencia optimista", () => {
  it("si lo guardado difiere de lo mostrado responde 409 con los valores reales y no cambia nada", async () => {
    const { cookie, correo, id } = await registrar();
    await fijarPermisos(correo, EXPEDIENTES, { esusuariotecnico: "Sí" });
    const antes = await foto();
    const real = { ...NULOS, EsUsuarioTecnico: "Sí" };

    for (const anterior of [
      null,
      valores("EsUsuarioCalidad"),
      { ...real, EsUsuarioTecnico: "No" },
    ]) {
      const res = await guardar(cookie, id, EXPEDIENTES, {
        anterior,
        nuevo: marcar("EsUsuarioEconomia"),
      });
      expect(res.statusCode).toBe(409);
      expect(res.json()).toEqual({ error: expect.stringContaining("han cambiado"), actual: real });
      expect(await foto()).toEqual(antes);
    }
  });

  it("NULL y «No» son distintos: lo mostrado con «No» no vale si lo guardado es NULL, y al revés", async () => {
    const { cookie, correo, id } = await registrar();
    await fijarPermisos(correo, EXPEDIENTES, { esusuariotecnico: "Sí" });
    const antes = await foto();
    const conNo = { ...valores("EsUsuarioTecnico") };
    const conNulos = { ...NULOS, EsUsuarioTecnico: "Sí" };

    const rechazada = await guardar(cookie, id, EXPEDIENTES, {
      anterior: conNo,
      nuevo: marcar("EsUsuarioCalidad"),
    });
    expect(rechazada.statusCode).toBe(409);
    expect(rechazada.json().actual).toEqual(conNulos);
    expect(await foto()).toEqual(antes);

    expect(
      (
        await guardar(cookie, id, EXPEDIENTES, {
          anterior: conNulos,
          nuevo: marcar("EsUsuarioCalidad"),
        })
      ).statusCode,
    ).toBe(200);

    // Ahora lo guardado es «No» explícito: lo mostrado con NULL ya no vale.
    const otra = await guardar(cookie, id, EXPEDIENTES, {
      anterior: conNulos,
      nuevo: marcar("EsUsuarioEconomia"),
    });
    expect(otra.statusCode).toBe(409);
    expect(otra.json().actual).toEqual(valores("EsUsuarioCalidad"));
  });

  it("si la fila desapareció o apareció desde que se mostró, también responde 409", async () => {
    const { cookie, correo, id } = await registrar();
    // Se mostró una fila que ya no existe.
    const sinFila = await guardar(cookie, id, EXPEDIENTES, {
      anterior: valores("EsUsuarioTecnico"),
      nuevo: marcar("EsUsuarioCalidad"),
    });
    expect(sinFila.statusCode).toBe(409);
    expect(sinFila.json().actual).toBeNull();
    expect(await guardadas(correo)).toEqual([]);
    // Se mostró «sin fila» y ya existe otra.
    await fijarPermisos(correo, EXPEDIENTES, { esusuariocalidad: "Sí" });
    const antes = await foto();
    const conFila = await guardar(cookie, id, EXPEDIENTES, {
      anterior: null,
      nuevo: marcar("EsUsuarioTecnico"),
    });
    expect(conFila.statusCode).toBe(409);
    expect(conFila.json().actual).toEqual({ ...NULOS, EsUsuarioCalidad: "Sí" });
    expect(await foto()).toEqual(antes);
  });

  it("dos peticiones simultáneas sobre lo mismo: una gana, la otra recibe 409 con lo que dejó la primera", async () => {
    const { cookie, correo, id } = await registrar();
    const antes = await foto();
    const respuestas = await Promise.all([
      guardar(cookie, id, EXPEDIENTES, { anterior: null, nuevo: marcar("EsUsuarioTecnico") }),
      guardar(cookie, id, EXPEDIENTES, { anterior: null, nuevo: marcar("EsUsuarioCalidad") }),
    ]);
    expect(respuestas.map((r) => r.statusCode).sort()).toEqual([200, 409]);
    const ganadora = respuestas.find((r) => r.statusCode === 200);
    const perdedora = respuestas.find((r) => r.statusCode === 409);
    const guardado = await guardadas(correo);
    expect(guardado).toHaveLength(1);
    expect(perdedora?.json().actual).toEqual(ganadora?.json().permisos);
    expect(guardado[0]).toMatchObject(
      Object.fromEntries(
        Object.entries(ganadora?.json().permisos as Record<string, string>).map(([k, v]) => [
          k.toLowerCase(),
          v,
        ]),
      ),
    );
    expect((await foto()).auditoria).toHaveLength(antes.auditoria.length + 1);
  });

  it("dos peticiones simultáneas que parten de la misma fila: una gana y la otra no la pisa", async () => {
    const { cookie, correo, id } = await registrar();
    await fijarPermisos(correo, EXPEDIENTES, { esusuariotecnico: "Sí" });
    const anterior = { ...NULOS, EsUsuarioTecnico: "Sí" };
    const respuestas = await Promise.all([
      guardar(cookie, id, EXPEDIENTES, { anterior, nuevo: marcar("EsUsuarioEconomia") }),
      quitar(cookie, id, EXPEDIENTES, { anterior }),
    ]);
    expect(respuestas.map((r) => r.statusCode).sort()).toEqual([200, 409]);
    const filas = await guardadas(correo);
    expect(filas).toHaveLength(respuestas[1]?.statusCode === 200 ? 0 : 1);
  });

  it("si Access crea la fila a la vez, sin nuestro bloqueo, responde 409 con sus valores y no la pisa", async () => {
    const { cookie, correo, id } = await registrar();
    const antes = await auditoria();
    const res = await conBd(async (db) => {
      let peticion: ReturnType<typeof guardar> | undefined;
      await db.transaction().execute(async (trx) => {
        await sql`INSERT INTO lanzadera_legacy.tbusuariosaplicacionespermisos
          (correousuario, idaplicacion, esusuariotecnico) VALUES (${correo}, ${CONDOR}, 'Sí')`.execute(
          trx,
        );
        // La petición no ve la fila sin confirmar y se queda esperando en su INSERT.
        peticion = guardar(cookie, id, CONDOR, {
          anterior: null,
          nuevo: marcar("EsUsuarioCalidad"),
        });
        peticion.then(() => undefined);
        await new Promise((r) => setTimeout(r, 500));
      });
      return peticion;
    });
    expect(res?.statusCode).toBe(409);
    expect(res?.json().actual).toEqual({ ...NULOS, EsUsuarioTecnico: "Sí" });
    expect(await guardadas(correo)).toHaveLength(1);
    expect((await guardadas(correo))[0]).toMatchObject({ esusuariotecnico: "Sí" });
    expect(await auditoria()).toEqual(antes);
  });

  it("guardar lo mismo que ya hay responde 200 y no anota nada", async () => {
    const { cookie, id } = await registrar();
    const nuevo = marcar("EsUsuarioCalidad");
    expect((await guardar(cookie, id, CONDOR, { anterior: null, nuevo })).statusCode).toBe(200);
    const antes = await foto();
    const res = await guardar(cookie, id, CONDOR, {
      anterior: valores("EsUsuarioCalidad"),
      nuevo,
    });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ permisos: valores("EsUsuarioCalidad") });
    expect(await foto()).toEqual(antes);
  });
});

describe("S3 · quitar los permisos de una aplicación", () => {
  it("borra la fila, anota los valores anteriores y deja intactas las demás aplicaciones", async () => {
    const { cookie, correo, id } = await registrar();
    expect(
      (
        await guardar(cookie, id, EXPEDIENTES, {
          anterior: null,
          nuevo: marcar("EsUsuarioTecnico"),
        })
      ).statusCode,
    ).toBe(200);
    expect(
      (await guardar(cookie, id, CONDOR, { anterior: null, nuevo: marcar("EsUsuarioCalidad") }))
        .statusCode,
    ).toBe(200);
    const antes = await auditoria();

    const res = await quitar(cookie, id, EXPEDIENTES, { anterior: valores("EsUsuarioTecnico") });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ permisos: null });
    expect(await guardadas(correo)).toEqual([fila(correo, CONDOR, "EsUsuarioCalidad")]);
    const despues = await auditoria();
    expect(despues).toHaveLength(antes.length + 1);
    expect(despues.at(-1)).toMatchObject({
      accion: "permisos_cambiados",
      sujeto_id: id,
      detalle: { idAplicacion: EXPEDIENTES, antes: valores("EsUsuarioTecnico"), despues: null },
    });
  });

  it("con lo mostrado desfasado responde 409 con los valores reales y no borra nada", async () => {
    const { cookie, correo, id } = await registrar();
    await fijarPermisos(correo, EXPEDIENTES, { esusuariotecnico: "Sí" });
    const antes = await foto();
    const res = await quitar(cookie, id, EXPEDIENTES, { anterior: valores("EsUsuarioTecnico") });
    expect(res.statusCode).toBe(409);
    expect(res.json().actual).toEqual({ ...NULOS, EsUsuarioTecnico: "Sí" });
    expect(await foto()).toEqual(antes);
  });

  it("si no hay fila responde 409 y no cambia nada; sin cuerpo válido, 400", async () => {
    const { cookie, id } = await registrar();
    const antes = await foto();
    const sinFila = await quitar(cookie, id, EXPEDIENTES, { anterior: null });
    expect(sinFila.statusCode).toBe(409);
    expect(sinFila.json().error).toContain("nada que quitar");
    expect(
      (await quitar(cookie, id, EXPEDIENTES, { anterior: null, nuevo: marcar() })).statusCode,
    ).toBe(400);
    expect((await quitar(cookie, id, EXPEDIENTES, {})).statusCode).toBe(400);
    expect(await foto()).toEqual(antes);
  });
});

describe("S6, S10, S11 · quién puede y sobre quién", () => {
  const cuerpo = { anterior: null, nuevo: marcar("EsUsuarioTecnico") };

  it("sin sesión responde 401 y una persona que no es administradora, 403; no cambia nada", async () => {
    const { id } = await registrar();
    const { cookie } = await sesionDe(app, JORGE);
    const antes = await foto();
    for (const metodo of ["PUT", "DELETE"] as const) {
      const sinSesion = await app.inject({
        method: metodo,
        url: ruta(id, EXPEDIENTES),
        payload: cuerpo,
      });
      expect(sinSesion.statusCode).toBe(401);
    }
    expect((await guardar(cookie, id, EXPEDIENTES, cuerpo)).statusCode).toBe(403);
    expect((await quitar(cookie, id, EXPEDIENTES, { anterior: null })).statusCode).toBe(403);
    expect((await ver(cookie, id)).statusCode).toBe(403);
    expect((await ver(undefined, id)).statusCode).toBe(401);
    expect(await foto()).toEqual(antes);
  });

  it("durante «Ver como» y «Actuar como» responde 403 y no cambia nada", async () => {
    const { id } = await registrar();
    const { cookie } = await sesionDe(app, MARTA);
    const inicio = await app.inject({
      method: "POST",
      url: "/api/suplantacion",
      headers: { cookie },
      payload: { sujetoId: await idDe(LUCIA), motivo: "Comprobar los permisos", minutos: 15 },
    });
    expect(inicio.statusCode).toBe(201);
    const antes = await foto();
    expect((await guardar(cookie, id, EXPEDIENTES, cuerpo)).statusCode).toBe(403);
    expect((await quitar(cookie, id, EXPEDIENTES, { anterior: null })).statusCode).toBe(403);

    const actuar = await app.inject({
      method: "POST",
      url: "/api/suplantacion/actuar",
      headers: { cookie },
      payload: { motivo: "Reproducir el error con su perfil" },
    });
    expect(actuar.statusCode).toBe(200);
    const confirmar = { "x-confirmar-actuar": "1" };
    expect((await guardar(cookie, id, EXPEDIENTES, cuerpo, confirmar)).statusCode).toBe(403);
    expect((await quitar(cookie, id, EXPEDIENTES, { anterior: null }, confirmar)).statusCode).toBe(
      403,
    );
    expect(await foto()).toEqual(antes);
  });

  it.each(["same-site", "cross-site", "none"])(
    "rechaza una escritura que el navegador declara «%s», aunque lleve la sesión",
    async (origen) => {
      const { cookie, correo, id } = await registrar();
      const antes = await foto();
      const cabecera = { "sec-fetch-site": origen };
      expect((await guardar(cookie, id, EXPEDIENTES, cuerpo, cabecera)).statusCode).toBe(403);
      expect((await quitar(cookie, id, EXPEDIENTES, { anterior: null }, cabecera)).statusCode).toBe(
        403,
      );
      expect(await foto()).toEqual(antes);
      expect(
        (await guardar(cookie, id, EXPEDIENTES, cuerpo, { "sec-fetch-site": "same-origin" }))
          .statusCode,
      ).toBe(200);
      expect(await guardadas(correo)).toHaveLength(1);
    },
  );

  it("a una persona administradora general no se le gestionan los permisos y la respuesta lo explica", async () => {
    const { cookie } = await sesionDe(app, MARTA);
    const ivan = await idDe(IVAN);
    const antes = await foto();
    for (const res of [
      await guardar(cookie, ivan, EXPEDIENTES, cuerpo),
      await quitar(cookie, ivan, EXPEDIENTES, { anterior: valores("EsUsuarioAdministrador") }),
      await ver(cookie, ivan),
    ]) {
      expect(res.statusCode).toBe(409);
      expect(res.json().error).toContain("administradora general");
    }
    expect(await foto()).toEqual(antes);
  });

  it("la única administradora general activa no puede dejar de serlo desde la web, ni por sí misma", async () => {
    const { cookie } = await sesionDe(app, MARTA);
    const marta = await idDe(MARTA);
    const activar = (activado: number) =>
      conBd((db) =>
        sql`UPDATE lanzadera_legacy.tbusuariosaplicaciones SET activado = ${activado} WHERE correousuario = ${IVAN}`.execute(
          db,
        ),
      );
    await activar(0);
    try {
      const antes = await foto();
      for (const res of [
        await guardar(cookie, marta, EXPEDIENTES, cuerpo),
        await quitar(cookie, marta, EXPEDIENTES, { anterior: valores("EsUsuarioAdministrador") }),
        await app.inject({
          method: "POST",
          url: "/api/admin/personas",
          headers: { cookie },
          payload: { correo: MARTA, nombre: nombreNuevo() },
        }),
      ]) {
        expect(res.statusCode).toBe(409);
      }
      expect(await foto()).toEqual(antes);
      const yo = await app.inject({ method: "GET", url: "/api/me", headers: { cookie } });
      expect(yo.json().esAdmin).toBe(true);
    } finally {
      await activar(-1);
    }
  });

  it("ninguna ruta cambia ni borra la ficha de una persona: quien lo añada debe proteger a la última administradora", () => {
    const carpeta = join(import.meta.dirname, "../src/server");
    // En SQL y con el constructor de consultas, que es como escriben casi todas las rutas.
    const ESCRITURA =
      /(UPDATE|DELETE\s+FROM)\s+lanzadera_legacy\.tbusuariosaplicaciones\b|(updateTable|deleteFrom)\(\s*["'`](lanzadera_legacy\.)?tbusuariosaplicaciones\b/i;
    const escriben = readdirSync(carpeta)
      .filter((f) => f.endsWith(".ts"))
      .filter((f) => ESCRITURA.test(readFileSync(join(carpeta, f), "utf8")));
    // La siembra de datos ficticios, que no es una ruta y se niega si ya hay personas, y la edición de datos, que
    // protege a la última administradora dentro de su transacción (tests/edicion-personas.test.ts).
    expect(escriben).toEqual(["edicion-personas.ts", "seed-datos.ts"]);
  });

  it.each([
    ["dada de baja", { fechabaja: new Date("2020-01-01T00:00:00Z") }],
    ["bloqueada", { fechabloqueo: new Date("2020-01-01T00:00:00Z") }],
    ["sin activar", { activado: 0 }],
  ])("una persona %s en el legacy se rechaza con 409 y no cambia nada", async (_caso, columnas) => {
    const { cookie, correo, id } = await registrar();
    await conBd((db) =>
      sql`UPDATE lanzadera_legacy.tbusuariosaplicaciones
        SET ${sql.join(Object.entries(columnas).map(([c, v]) => sql`${sql.ref(c)} = ${v}`))}
        WHERE correousuario = ${correo}`.execute(db),
    );
    const antes = await foto();
    for (const res of [await guardar(cookie, id, EXPEDIENTES, cuerpo), await ver(cookie, id)]) {
      expect(res.statusCode).toBe(409);
      expect(res.json().error).toContain("no figura como activa");
    }
    expect(await foto()).toEqual(antes);
  });

  it("si el legacy tiene su correo repetido por mayúsculas, responde 409 y no cambia nada", async () => {
    const { cookie, correo, id } = await registrar();
    await conBd((db) =>
      sql`INSERT INTO lanzadera_legacy.tbusuariosaplicaciones
        (correousuario, nombre, activado, tienequecambiarlacontrasenia, usuarioimborrable,
         esadministrador, permisosasignados, passwordnuncacaduca, mantenerlanzaderaabierta, paratareasprogramadas)
        VALUES (${correo.toUpperCase()}, 'Repetida', -1, 0, 0, 'No', -1, 0, 0, 0)`.execute(db),
    );
    const antes = await foto();
    const res = await guardar(cookie, id, EXPEDIENTES, cuerpo);
    expect(res.statusCode).toBe(409);
    expect(res.json().error).toContain("mayúsculas");
    expect(await foto()).toEqual(antes);
  });

  it("una persona que no existe da 404, un identificador no válido 400, y no cambia nada", async () => {
    const { cookie } = await sesionDe(app, MARTA);
    const antes = await foto();
    expect((await guardar(cookie, 999_999, EXPEDIENTES, cuerpo)).statusCode).toBe(404);
    expect((await quitar(cookie, 999_999, EXPEDIENTES, { anterior: null })).statusCode).toBe(404);
    expect((await ver(cookie, 999_999)).statusCode).toBe(404);
    for (const malo of ["abc", "0", "-1", "1.5"]) {
      expect((await guardar(cookie, malo, EXPEDIENTES, cuerpo)).statusCode).toBe(400);
      expect((await guardar(cookie, await idDe(LUCIA), malo, cuerpo)).statusCode).toBe(400);
    }
    expect(await foto()).toEqual(antes);
  });

  it("una aplicación fuera del catálogo da 404 y sus filas no se tocan ni se muestran", async () => {
    const { cookie, correo, id } = await registrar();
    await fijarPermisos(correo, AJENA, { esusuariotecnico: "Sí" });
    const antes = await foto();
    expect((await guardar(cookie, id, AJENA, cuerpo)).statusCode).toBe(404);
    expect(
      (await quitar(cookie, id, AJENA, { anterior: valores("EsUsuarioTecnico") })).statusCode,
    ).toBe(404);
    expect(await foto()).toEqual(antes);

    const lista = (await ver(cookie, id)).json().aplicaciones as { idAplicacion: number }[];
    expect(lista.map((a) => a.idAplicacion)).not.toContain(AJENA);
    // Y las del catálogo siguen funcionando junto a ella.
    expect((await guardar(cookie, id, EXPEDIENTES, cuerpo)).statusCode).toBe(200);
    expect((await guardadas(correo)).map((f) => f.idaplicacion)).toEqual([EXPEDIENTES, AJENA]);
  });

  it("la lista da el catálogo con los valores guardados, NULL incluido, y «sin fila» como null", async () => {
    const { cookie, correo, id } = await registrar();
    await fijarPermisos(correo, CONDOR, { esusuariocalidad: "Sí" });
    const res = await ver(cookie, id);
    expect(res.statusCode).toBe(200);
    expect(res.headers["cache-control"]).toBe("no-store");
    const { aplicaciones } = res.json() as {
      aplicaciones: { idAplicacion: number; clave: string; nombre: string; valores: unknown }[];
    };
    expect(aplicaciones).toHaveLength(12);
    expect(aplicaciones.find((a) => a.idAplicacion === CONDOR)).toMatchObject({
      clave: "condor",
      valores: { ...NULOS, EsUsuarioCalidad: "Sí" },
    });
    expect(aplicaciones.find((a) => a.idAplicacion === EXPEDIENTES)?.valores).toBeNull();
  });

  it("guarda la persona con la grafía de su correo en tbusuariosaplicaciones, aunque difiera de la de la web", async () => {
    const { cookie, correo, id } = await registrar();
    const guardado = correo.toUpperCase();
    await conBd((db) =>
      sql`UPDATE lanzadera_legacy.tbusuariosaplicaciones SET correousuario = ${guardado}
        WHERE correousuario = ${correo}`.execute(db),
    );
    const res = await guardar(cookie, id, EXPEDIENTES, cuerpo);
    expect(res.statusCode).toBe(200);
    expect(await guardadas(correo)).toEqual([]);
    expect(await guardadas(guardado)).toEqual([fila(guardado, EXPEDIENTES, "EsUsuarioTecnico")]);
    expect((await ver(cookie, id)).json().aplicaciones).toContainEqual(
      expect.objectContaining({ idAplicacion: EXPEDIENTES, valores: valores("EsUsuarioTecnico") }),
    );
  });
});

describe("S8 · registrar a una persona con sus primeros permisos", () => {
  const alta = (cookie: string, payload: object) =>
    app.inject({ method: "POST", url: "/api/admin/personas", headers: { cookie }, payload });

  it("guarda la persona y sus permisos en una transacción, con una auditoría por cada cambio", async () => {
    const { cookie } = await sesionDe(app, MARTA);
    const correo = correoNuevo();
    const antes = await auditoria();
    const res = await alta(cookie, {
      correo,
      nombre: nombreNuevo(),
      ...obligatorios(),
      permisos: [
        { idAplicacion: CONDOR, permisos: marcar("EsUsuarioCalidad") },
        {
          idAplicacion: EXPEDIENTES,
          permisos: marcar("EsUsuarioTecnico", "EsUsuarioCalidadAvisos"),
        },
      ],
    });
    expect(res.statusCode).toBe(201);
    expect(await guardadas(correo)).toEqual([
      fila(correo, EXPEDIENTES, "EsUsuarioTecnico", "EsUsuarioCalidadAvisos"),
      fila(correo, CONDOR, "EsUsuarioCalidad"),
    ]);
    const nuevas = (await auditoria()).slice(antes.length);
    expect(nuevas.map((a) => a.accion)).toEqual([
      "persona_registrada",
      "permisos_cambiados",
      "permisos_cambiados",
    ]);
    expect(nuevas.every((a) => a.sujeto_id === res.json().id)).toBe(true);
    expect(nuevas[1]?.detalle).toEqual({
      idAplicacion: CONDOR,
      antes: null,
      despues: valores("EsUsuarioCalidad"),
    });
  });

  it("sin permisos, o con una lista vacía, se comporta como antes y no crea filas de permisos", async () => {
    const { cookie } = await sesionDe(app, MARTA);
    const sin = correoNuevo();
    const vacia = correoNuevo();
    for (const cuerpo of [{ correo: sin }, { correo: vacia, permisos: [] }]) {
      const res = await alta(cookie, { nombre: nombreNuevo(), ...obligatorios(), ...cuerpo });
      expect(res.statusCode, res.body).toBe(201);
    }
    expect(await guardadas(sin)).toEqual([]);
    expect(await guardadas(vacia)).toEqual([]);
  });

  it.each([
    ["sin casilla marcada", [{ idAplicacion: CONDOR, permisos: marcar() }]],
    [
      "con una aplicación repetida",
      [
        { idAplicacion: CONDOR, permisos: marcar("EsUsuarioCalidad") },
        { idAplicacion: CONDOR, permisos: marcar("EsUsuarioTecnico") },
      ],
    ],
    [
      "con una aplicación fuera del catálogo",
      [{ idAplicacion: AJENA, permisos: marcar("EsUsuarioTecnico") }],
    ],
    [
      "con un permiso válido y otro no",
      [
        { idAplicacion: CONDOR, permisos: marcar("EsUsuarioCalidad") },
        { idAplicacion: EXPEDIENTES, permisos: marcar() },
      ],
    ],
    [
      "con «EsUsuarioSinAcceso»",
      [
        {
          idAplicacion: CONDOR,
          permisos: { ...marcar("EsUsuarioCalidad"), EsUsuarioSinAcceso: true },
        },
      ],
    ],
    ["que no es una lista", { idAplicacion: CONDOR, permisos: marcar("EsUsuarioCalidad") }],
  ])("%s: responde 400 y no se registra ni la persona", async (_caso, permisos) => {
    const { cookie } = await sesionDe(app, MARTA);
    const antes = await foto();
    const res = await alta(cookie, { correo: correoNuevo(), nombre: nombreNuevo(), permisos });
    expect(res.statusCode).toBe(400);
    expect(res.json().error).toContain("permisos no son válidos");
    expect(await foto()).toEqual(antes);
  });

  it("si falla al guardar un permiso no queda ni la persona ni lo anterior", async () => {
    const { cookie } = await sesionDe(app, MARTA);
    const antes = await foto();
    await conBd(async (db) => {
      await sql`CREATE FUNCTION lanzadera.fallo_permisos() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF NEW.idaplicacion = ${sql.raw(String(CONDOR))} THEN RAISE EXCEPTION 'fallo de prueba'; END IF; RETURN NEW; END $$`.execute(
        db,
      );
      await sql`CREATE TRIGGER fallo_permisos BEFORE INSERT ON lanzadera_legacy.tbusuariosaplicacionespermisos FOR EACH ROW EXECUTE FUNCTION lanzadera.fallo_permisos()`.execute(
        db,
      );
    });
    try {
      const res = await alta(cookie, {
        correo: correoNuevo(),
        nombre: nombreNuevo(),
        ...obligatorios(),
        permisos: [
          { idAplicacion: EXPEDIENTES, permisos: marcar("EsUsuarioTecnico") },
          { idAplicacion: CONDOR, permisos: marcar("EsUsuarioCalidad") },
        ],
      });
      expect(res.statusCode).toBe(500);
      expect(await foto()).toEqual(antes);
    } finally {
      await conBd(async (db) => {
        await sql`DROP TRIGGER fallo_permisos ON lanzadera_legacy.tbusuariosaplicacionespermisos`.execute(
          db,
        );
        await sql`DROP FUNCTION lanzadera.fallo_permisos()`.execute(db);
      });
    }
  });

  it("si la persona ya está en el legacy sin cuenta, usa la grafía guardada de su correo", async () => {
    const { cookie } = await sesionDe(app, MARTA);
    const correo = correoNuevo();
    const guardado = correo.toUpperCase();
    await conBd((db) =>
      sql`INSERT INTO lanzadera_legacy.tbusuariosaplicaciones
        (correousuario, nombre, activado, tienequecambiarlacontrasenia, usuarioimborrable,
         esadministrador, permisosasignados, passwordnuncacaduca, mantenerlanzaderaabierta, paratareasprogramadas)
        VALUES (${guardado}, 'Del legacy', -1, 0, 0, 'No', -1, 0, 0, 0)`.execute(db),
    );
    const res = await alta(cookie, {
      correo,
      nombre: nombreNuevo(),
      permisos: [{ idAplicacion: CONDOR, permisos: marcar("EsUsuarioCalidad") }],
    });
    expect(res.statusCode).toBe(201);
    expect(await guardadas(guardado)).toEqual([fila(guardado, CONDOR, "EsUsuarioCalidad")]);
    expect(await guardadas(correo)).toEqual([]);
  });

  it("si la persona del legacy ya tenía permisos en esa aplicación responde 409 y no los pisa", async () => {
    const { cookie } = await sesionDe(app, MARTA);
    const correo = correoNuevo();
    await conBd(async (db) => {
      await sql`INSERT INTO lanzadera_legacy.tbusuariosaplicaciones
        (correousuario, nombre, activado, tienequecambiarlacontrasenia, usuarioimborrable,
         esadministrador, permisosasignados, passwordnuncacaduca, mantenerlanzaderaabierta, paratareasprogramadas)
        VALUES (${correo}, 'Del legacy', -1, 0, 0, 'No', -1, 0, 0, 0)`.execute(db);
      await sql`INSERT INTO lanzadera_legacy.tbusuariosaplicacionespermisos
        (correousuario, idaplicacion, esusuariotecnico) VALUES (${correo}, ${CONDOR}, 'Sí')`.execute(
        db,
      );
    });
    const antes = await foto();
    const res = await alta(cookie, {
      correo,
      nombre: nombreNuevo(),
      permisos: [{ idAplicacion: CONDOR, permisos: marcar("EsUsuarioCalidad") }],
    });
    expect(res.statusCode).toBe(409);
    expect(res.json().error).toContain("ya tiene permisos guardados");
    expect(await foto()).toEqual(antes);
  });

  it("si la persona del legacy es administradora general responde 409 y no cambia nada", async () => {
    const { cookie } = await sesionDe(app, MARTA);
    const correo = correoNuevo();
    await conBd((db) =>
      sql`INSERT INTO lanzadera_legacy.tbusuariosaplicaciones
        (correousuario, nombre, activado, tienequecambiarlacontrasenia, usuarioimborrable,
         esadministrador, permisosasignados, passwordnuncacaduca, mantenerlanzaderaabierta, paratareasprogramadas)
        VALUES (${correo}, 'Administradora', -1, 0, 0, 'Sí', -1, 0, 0, 0)`.execute(db),
    );
    const antes = await foto();
    const res = await alta(cookie, {
      correo,
      nombre: nombreNuevo(),
      permisos: [{ idAplicacion: CONDOR, permisos: marcar("EsUsuarioCalidad") }],
    });
    expect(res.statusCode).toBe(409);
    expect(res.json().error).toContain("administradora general");
    expect(await foto()).toEqual(antes);
  });
});
