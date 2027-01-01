import type { FastifyInstance, FastifyPluginAsync } from "fastify";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import {
  ADMIN1,
  ADMIN2,
  CONSULTA,
  crearApp,
  limpiarEstado,
  sesionDe,
  TRAMITADORA,
} from "./helpers.js";
import { type BdTemporal, crearBd } from "./pg.js";

const MOTIVO = "Incidencia: no ve el expediente de su responsable";
const MOTIVO_ACTUAR = "Reproducir el error con su perfil exacto";
const CARGO_PRUEBA = "Cargo cambiado por la prueba";
const SOLO_LECTURA = { error: "Solo lectura: estás viendo como otra persona" };
const SOLO_ADMIN = { error: "Solo las personas administradoras pueden hacer esto." };
const NOMBRE_ADMINISTRADORA = "Administradora 01";
const NOMBRE_TRAMITADORA = "Tramitadora 01";

let bd: BdTemporal;
let app: FastifyInstance;
let ahora: Date;

/** Rutas que solo existen en las pruebas: una escritura sobre la persona vista y una lectura cualquiera. */
const rutasDePrueba: FastifyPluginAsync = async (instancia) => {
  for (const method of ["POST", "PUT", "PATCH", "DELETE"] as const) {
    instancia.route({
      method,
      url: "/api/pruebas/cargo",
      handler: async (request) => {
        await bd.db
          .updateTable("expedientes.usuarios")
          .set({ cargo: CARGO_PRUEBA })
          .where("id", "=", Number(request.identidad?.usuarioId ?? 0))
          .execute();
        return { ok: true };
      },
    });
  }
  instancia.get("/api/pruebas/lectura", async () => ({ ok: true }));
};

beforeAll(async () => {
  bd = await crearBd();
});
afterAll(async () => {
  await bd.cerrar();
});
beforeEach(async () => {
  await limpiarEstado(bd.db);
  ahora = new Date("2026-12-14T10:00:00Z");
  app = await crearApp(bd, { ahora: () => ahora, plugins: [rutasDePrueba] });
});
afterEach(async () => {
  await app.close();
});

const idDe = async (email: string) =>
  (
    await bd.db
      .selectFrom("expedientes.usuarios")
      .select("id")
      .where("email", "=", email)
      .executeTakeFirstOrThrow()
  ).id;
const cargoDe = async (email: string) =>
  (
    await bd.db
      .selectFrom("expedientes.usuarios")
      .select("cargo")
      .where("email", "=", email)
      .executeTakeFirstOrThrow()
  ).cargo;
const filas = async () => ({
  suplantaciones: await bd.db
    .selectFrom("expedientes.suplantaciones")
    .selectAll()
    .orderBy("id")
    .execute(),
  auditoria: await bd.db.selectFrom("expedientes.auditoria").selectAll().orderBy("id").execute(),
  avisos: await bd.db.selectFrom("expedientes.avisos_usuario").selectAll().orderBy("id").execute(),
});
const avanzar = (minutos: number) => {
  ahora = new Date(ahora.getTime() + minutos * 60_000);
};

type Cabeceras = { cookie: string } & Record<string, string>;

function iniciar(headers: Cabeceras, cuerpo: object) {
  return app.inject({ method: "POST", url: "/api/suplantacion", headers, payload: cuerpo });
}
const actuar = (headers: Cabeceras, motivo: string = MOTIVO_ACTUAR) =>
  app.inject({ method: "POST", url: "/api/suplantacion/actuar", headers, payload: { motivo } });
const salir = (headers: Cabeceras) =>
  app.inject({ method: "POST", url: "/api/suplantacion/salir", headers });
const get = (headers: Cabeceras, url: string) => app.inject({ method: "GET", url, headers });
const escribir = (headers: Cabeceras, method: "POST" | "PUT" | "PATCH" | "DELETE" = "POST") =>
  app.inject({ method, url: "/api/pruebas/cargo", headers });

/** Administradora 01 empieza a ver como la tramitadora; devuelve su cabecera y los ids (los de la BD). */
async function martaVeComoTramitadora(minutos = 30) {
  const headers = await sesionDe(app, ADMIN1);
  const sujeto = await idDe(TRAMITADORA);
  const res = await iniciar(headers, { sujetoId: sujeto, motivo: MOTIVO, minutos });
  expect(res.statusCode).toBe(201);
  return { headers, sujeto, admin1: await idDe(ADMIN1) };
}

describe("POST /api/suplantacion: quién puede y a quién", () => {
  it("sin sesión responde 401", async () => {
    const res = await app.inject({
      method: "POST",
      url: "/api/suplantacion",
      headers: { "sec-fetch-site": "same-origin" },
      payload: { sujetoId: 1, motivo: MOTIVO, minutos: 30 },
    });
    expect(res.statusCode).toBe(401);
    expect((await filas()).suplantaciones).toHaveLength(0);
  });

  it("una persona no administradora recibe 403 y no queda ninguna fila", async () => {
    const headers = await sesionDe(app, TRAMITADORA);
    const res = await iniciar(headers, {
      sujetoId: await idDe(CONSULTA),
      motivo: MOTIVO,
      minutos: 30,
    });
    expect(res.statusCode).toBe(403);
    expect(res.json()).toEqual(SOLO_ADMIN);
    expect(await filas()).toEqual({ suplantaciones: [], auditoria: [], avisos: [] });
    const me = await get(headers, "/api/me");
    expect(me.json().usuario.nombre).toBe(NOMBRE_TRAMITADORA);
  });

  it("no se puede ver como otra persona administradora", async () => {
    const res = await iniciar(await sesionDe(app, ADMIN1), {
      sujetoId: await idDe(ADMIN2),
      motivo: MOTIVO,
      minutos: 30,
    });
    expect(res.statusCode).toBe(403);
    expect(res.json()).toEqual({ error: "No se puede ver como una persona administradora." });
    expect(await filas()).toEqual({ suplantaciones: [], auditoria: [], avisos: [] });
  });

  it("no se puede ver como uno mismo", async () => {
    const res = await iniciar(await sesionDe(app, ADMIN1), {
      sujetoId: await idDe(ADMIN1),
      motivo: MOTIVO,
      minutos: 30,
    });
    expect(res.statusCode).toBe(403);
    expect(res.json()).toEqual({ error: "No puede ver como su propio usuario." });
    expect(await filas()).toEqual({ suplantaciones: [], auditoria: [], avisos: [] });
  });

  it("una persona que no existe responde 404", async () => {
    const res = await iniciar(await sesionDe(app, ADMIN1), {
      sujetoId: 999999,
      motivo: MOTIVO,
      minutos: 30,
    });
    expect(res.statusCode).toBe(404);
    expect(res.json()).toEqual({ error: "La persona no existe." });
    expect(await filas()).toEqual({ suplantaciones: [], auditoria: [], avisos: [] });
  });
});

describe("POST /api/suplantacion: datos", () => {
  const ERROR = {
    error: "Indique un motivo de al menos 10 caracteres y una duración de 15, 30 o 60 minutos.",
  };

  it.each([
    ["sin motivo", { minutos: 30 }],
    ["con un motivo de menos de 10 caracteres", { motivo: "corto", minutos: 30 }],
    ["con un motivo que solo son espacios", { motivo: "              ", minutos: 30 }],
    ["con un motivo corto una vez recortado", { motivo: "   corto   ", minutos: 30 }],
    ["con una duración no permitida", { motivo: MOTIVO, minutos: 45 }],
    ["sin duración", { motivo: MOTIVO }],
  ])("%s responde 400 y no crea nada", async (_caso, extra) => {
    const headers = await sesionDe(app, ADMIN1);
    const res = await iniciar(headers, { sujetoId: await idDe(TRAMITADORA), ...extra });
    expect(res.statusCode).toBe(400);
    expect(res.json()).toEqual(ERROR);
    expect(await filas()).toEqual({ suplantaciones: [], auditoria: [], avisos: [] });
  });

  it("empieza en modo ver con el motivo recortado y la duración elegida", async () => {
    const headers = await sesionDe(app, ADMIN1);
    const sujeto = await idDe(TRAMITADORA);
    const admin1 = await idDe(ADMIN1);
    const res = await iniciar(headers, { sujetoId: sujeto, motivo: `  ${MOTIVO}  `, minutos: 15 });
    expect(res.statusCode).toBe(201);
    expect(res.json()).toEqual({
      suplantacion: {
        actor: { id: String(admin1), nombre: NOMBRE_ADMINISTRADORA },
        sujeto: { id: String(sujeto), nombre: NOMBRE_TRAMITADORA },
        motivo: MOTIVO,
        finPrevisto: "2026-12-14T10:15:00.000Z",
        modo: "ver",
      },
    });
    const { suplantaciones, auditoria } = await filas();
    expect(suplantaciones).toHaveLength(1);
    expect(suplantaciones[0]).toMatchObject({
      actor_id: admin1,
      sujeto_id: sujeto,
      motivo: MOTIVO,
      inicio: ahora,
      fin_previsto: new Date("2026-12-14T10:15:00Z"),
      fin_real: null,
      modo_actuar_desde: null,
      motivo_actuar: null,
      finalizada_por: null,
    });
    expect(auditoria).toHaveLength(1);
    expect(auditoria[0]).toMatchObject({
      actor_id: admin1,
      sujeto_id: sujeto,
      suplantacion_id: suplantaciones[0]?.id,
      metodo: "POST",
      ruta: "/api/suplantacion",
      resultado: 201,
      detalle: { evento: "inicio", modo: "ver", motivo: MOTIVO, minutos: 15 },
    });
  });

  it("no permite empezar otra mientras hay una en curso", async () => {
    const { headers, sujeto } = await martaVeComoTramitadora();
    const antes = await filas();
    const res = await iniciar(headers, { sujetoId: sujeto, motivo: MOTIVO, minutos: 30 });
    expect(res.statusCode).toBe(409);
    expect(res.json()).toEqual({ error: "Ya hay una suplantación en curso." });
    expect((await filas()).suplantaciones).toEqual(antes.suplantaciones);
  });
});

describe("modo «Ver como»: solo lectura", () => {
  it("el puerto y /api/me responden como la persona vista, con los datos de la suplantación", async () => {
    const { headers, sujeto, admin1 } = await martaVeComoTramitadora();
    const res = await get(headers, "/api/me");
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({
      ahora: "2026-12-14T10:00:00.000Z",
      usuario: { id: String(sujeto), nombre: NOMBRE_TRAMITADORA },
      perfil: "Tramitación",
      esAdmin: false,
      porLanzadera: false,
      suplantacion: {
        actor: { id: String(admin1), nombre: NOMBRE_ADMINISTRADORA },
        sujeto: { id: String(sujeto), nombre: NOMBRE_TRAMITADORA },
        motivo: MOTIVO,
        finPrevisto: "2026-12-14T10:30:00.000Z",
        modo: "ver",
      },
    });
  });

  it("/api/me sin suplantación lleva suplantacion: null", async () => {
    const res = await get(await sesionDe(app, ADMIN1), "/api/me");
    expect(res.json().suplantacion).toBeNull();
    expect(res.json().esAdmin).toBe(true);
  });

  it.each(["POST", "PUT", "PATCH", "DELETE"] as const)(
    "%s se rechaza con 403 y la base de datos no cambia",
    async (metodo) => {
      const { headers } = await martaVeComoTramitadora();
      const cargoAntes = await cargoDe(TRAMITADORA);
      const antes = await filas();
      const res = await escribir(headers, metodo);
      expect(res.statusCode).toBe(403);
      expect(res.json()).toEqual(SOLO_LECTURA);
      expect(await cargoDe(TRAMITADORA)).toBe(cargoAntes);
      const despues = await filas();
      expect(despues.suplantaciones).toEqual(antes.suplantaciones);
      expect(despues.avisos).toEqual([]);
    },
  );

  it("la escritura rechazada queda auditada con ambos ids y su 403", async () => {
    const { headers, sujeto, admin1 } = await martaVeComoTramitadora();
    await escribir(headers);
    const { auditoria } = await filas();
    expect(auditoria.at(-1)).toMatchObject({
      actor_id: admin1,
      sujeto_id: sujeto,
      metodo: "POST",
      ruta: "/api/pruebas/cargo",
      resultado: 403,
    });
  });

  it("también rechaza la escritura mandando la cabecera de confirmación", async () => {
    const { headers } = await martaVeComoTramitadora();
    const res = await escribir({ ...headers, "x-confirmar-actuar": "1" });
    expect(res.statusCode).toBe(403);
    expect(res.json()).toEqual(SOLO_LECTURA);
    expect(await cargoDe(TRAMITADORA)).not.toBe(CARGO_PRUEBA);
  });

  it("el historial funciona durante la suplantación, evaluado como la persona administradora", async () => {
    const { headers, sujeto, admin1 } = await martaVeComoTramitadora();
    const res = await get(headers, "/api/suplantaciones");
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({
      suplantaciones: [
        {
          id: expect.any(Number),
          actor: { id: String(admin1), nombre: NOMBRE_ADMINISTRADORA },
          sujeto: { id: String(sujeto), nombre: NOMBRE_TRAMITADORA },
          motivo: MOTIVO,
          inicio: "2026-12-14T10:00:00.000Z",
          finPrevisto: "2026-12-14T10:30:00.000Z",
          fin: null,
          duracionSegundos: 0,
          modo: "ver",
          motivoActuar: null,
          finalizadaPor: null,
          enCurso: true,
        },
      ],
    });
  });

  it("salir está permitido y devuelve el resumen", async () => {
    const { headers, sujeto } = await martaVeComoTramitadora();
    const res = await salir(headers);
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ sujeto: { id: String(sujeto) }, modo: "ver" });
  });

  it("una persona sin suplantación no puede usar «actuar» ni «salir»", async () => {
    const headers = await sesionDe(app, ADMIN1);
    const a = await actuar(headers);
    expect(a.statusCode).toBe(409);
    expect(a.json()).toEqual({ error: "No hay ninguna suplantación en curso." });
    const s = await salir(headers);
    expect(s.statusCode).toBe(409);
    expect(s.json()).toEqual({ error: "No hay ninguna suplantación en curso." });
  });

  it("sin suplantación la persona administradora escribe con normalidad, sin auditoría de suplantación", async () => {
    const headers = await sesionDe(app, ADMIN1);
    const res = await escribir(headers);
    expect(res.statusCode).toBe(200);
    await get(headers, "/api/me");
    expect(await filas()).toEqual({ suplantaciones: [], auditoria: [], avisos: [] });
  });
});

describe("modo «Actuar como»", () => {
  it.each([
    ["sin motivo", undefined],
    ["con un motivo de menos de 10 caracteres", "corto"],
    ["con un motivo de espacios", "            "],
  ])("escalar %s responde 400 y sigue en modo ver", async (_caso, motivo) => {
    const { headers } = await martaVeComoTramitadora();
    const res = await app.inject({
      method: "POST",
      url: "/api/suplantacion/actuar",
      headers,
      payload: motivo === undefined ? {} : { motivo },
    });
    expect(res.statusCode).toBe(400);
    expect(res.json()).toEqual({ error: "Indique un motivo de al menos 10 caracteres." });
    const { suplantaciones } = await filas();
    expect(suplantaciones[0]).toMatchObject({ modo_actuar_desde: null, motivo_actuar: null });
    expect((await get(headers, "/api/me")).json().suplantacion.modo).toBe("ver");
  });

  it("escalar con motivo pasa a modo actuar y lo deja registrado", async () => {
    const { headers, sujeto, admin1 } = await martaVeComoTramitadora();
    avanzar(5);
    const res = await actuar(headers, `  ${MOTIVO_ACTUAR}  `);
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({
      suplantacion: {
        actor: { id: String(admin1), nombre: NOMBRE_ADMINISTRADORA },
        sujeto: { id: String(sujeto), nombre: NOMBRE_TRAMITADORA },
        motivo: MOTIVO,
        finPrevisto: "2026-12-14T10:30:00.000Z",
        modo: "actuar",
      },
    });
    const { suplantaciones, auditoria } = await filas();
    expect(suplantaciones[0]).toMatchObject({
      modo_actuar_desde: ahora,
      motivo_actuar: MOTIVO_ACTUAR,
    });
    expect(auditoria.at(-1)).toMatchObject({
      actor_id: admin1,
      sujeto_id: sujeto,
      ruta: "/api/suplantacion/actuar",
      resultado: 200,
      detalle: { evento: "actuar", modo: "ver", motivo: MOTIVO_ACTUAR },
    });
    expect((await get(headers, "/api/me")).json().suplantacion.modo).toBe("actuar");
  });

  it("no se puede escalar dos veces", async () => {
    const { headers } = await martaVeComoTramitadora();
    await actuar(headers);
    const res = await actuar(headers, "Otro motivo distinto del primero");
    expect(res.statusCode).toBe(409);
    expect(res.json()).toEqual({ error: "Ya está actuando como esta persona." });
    expect((await filas()).suplantaciones[0]?.motivo_actuar).toBe(MOTIVO_ACTUAR);
  });

  it("una escritura sin X-Confirmar-Actuar responde 428 y no cambia nada", async () => {
    const { headers } = await martaVeComoTramitadora();
    await actuar(headers);
    const antes = await filas();
    const res = await escribir(headers);
    expect(res.statusCode).toBe(428);
    expect(res.json()).toEqual({
      error: "Confirme la acción: falta la cabecera X-Confirmar-Actuar.",
    });
    expect(await cargoDe(TRAMITADORA)).not.toBe(CARGO_PRUEBA);
    const despues = await filas();
    expect(despues.avisos).toEqual([]);
    expect(despues.suplantaciones).toEqual(antes.suplantaciones);
    expect(despues.auditoria.at(-1)).toMatchObject({ metodo: "POST", resultado: 428 });
  });

  it("una confirmación distinta de 1 tampoco vale", async () => {
    const { headers } = await martaVeComoTramitadora();
    await actuar(headers);
    const res = await escribir({ ...headers, "x-confirmar-actuar": "0" });
    expect(res.statusCode).toBe(428);
    expect(await cargoDe(TRAMITADORA)).not.toBe(CARGO_PRUEBA);
  });

  it("con la confirmación la escritura se hace, se audita con ambos ids y avisa a la persona", async () => {
    const { headers, sujeto, admin1 } = await martaVeComoTramitadora();
    await actuar(headers);
    const res = await escribir({ ...headers, "x-confirmar-actuar": "1" });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ ok: true });
    expect(await cargoDe(TRAMITADORA)).toBe(CARGO_PRUEBA);

    const { suplantaciones, auditoria, avisos } = await filas();
    expect(auditoria.at(-1)).toMatchObject({
      actor_id: admin1,
      sujeto_id: sujeto,
      suplantacion_id: suplantaciones[0]?.id,
      metodo: "POST",
      ruta: "/api/pruebas/cargo",
      ip: "127.0.0.1",
      resultado: 200,
      detalle: { modo: "actuar", escritura: true },
    });
    expect(avisos).toHaveLength(1);
    expect(avisos[0]).toMatchObject({
      usuario_id: sujeto,
      momento: ahora,
      leido: false,
      texto: `${NOMBRE_ADMINISTRADORA} realizó POST /api/pruebas/cargo actuando como tú. Motivo: ${MOTIVO_ACTUAR}`,
    });
  });

  it("las lecturas no necesitan confirmación ni generan avisos", async () => {
    const { headers } = await martaVeComoTramitadora();
    await actuar(headers);
    expect((await get(headers, "/api/me")).statusCode).toBe(200);
    expect((await get(headers, "/api/suplantaciones")).statusCode).toBe(200);
    expect((await filas()).avisos).toEqual([]);
  });

  it("salir no pide confirmación en modo actuar", async () => {
    const { headers } = await martaVeComoTramitadora();
    await actuar(headers);
    expect((await salir(headers)).statusCode).toBe(200);
  });
});

describe("caducidad", () => {
  it("pasado fin_previsto /api/me vuelve a ser la persona administradora y la fila queda «caducada»", async () => {
    const { headers, sujeto, admin1 } = await martaVeComoTramitadora(15);
    avanzar(14);
    expect((await get(headers, "/api/me")).json().usuario.id).toBe(String(sujeto));

    avanzar(1);
    const res = await get(headers, "/api/me");
    expect(res.statusCode).toBe(200);
    expect(res.json().usuario.id).toBe(String(admin1));
    expect(res.json().esAdmin).toBe(true);
    expect(res.json().suplantacion).toBeNull();

    const { suplantaciones, auditoria } = await filas();
    expect(suplantaciones[0]).toMatchObject({
      fin_real: new Date("2026-12-14T10:15:00Z"),
      finalizada_por: "caducada",
    });
    const caducada = auditoria.filter((a) => a.detalle.evento === "caducada");
    expect(caducada).toHaveLength(1);
    expect(caducada[0]).toMatchObject({
      actor_id: admin1,
      sujeto_id: sujeto,
      suplantacion_id: suplantaciones[0]?.id,
    });
  });

  it("tras caducar las escrituras ya no se rechazan por solo lectura", async () => {
    const { headers } = await martaVeComoTramitadora(15);
    avanzar(16);
    const res = await escribir(headers);
    expect(res.statusCode).toBe(200);
    expect(await cargoDe(ADMIN1)).toBe(CARGO_PRUEBA);
    expect(await cargoDe(TRAMITADORA)).not.toBe(CARGO_PRUEBA);
  });

  it("el historial cierra como caducadas las que vencieron sin que nadie las usara", async () => {
    const { sujeto, admin1 } = await martaVeComoTramitadora(15);
    avanzar(20);
    const otra = await sesionDe(app, ADMIN1);
    const res = await get(otra, "/api/suplantaciones");
    expect(res.json().suplantaciones).toEqual([
      expect.objectContaining({
        actor: { id: String(admin1), nombre: NOMBRE_ADMINISTRADORA },
        sujeto: { id: String(sujeto), nombre: NOMBRE_TRAMITADORA },
        fin: "2026-12-14T10:15:00.000Z",
        duracionSegundos: 900,
        finalizadaPor: "caducada",
        enCurso: false,
      }),
    ]);
  });

  it("no se puede escalar una suplantación caducada", async () => {
    const { headers } = await martaVeComoTramitadora(15);
    avanzar(16);
    const res = await actuar(headers);
    expect(res.statusCode).toBe(409);
    expect((await filas()).suplantaciones[0]?.modo_actuar_desde).toBeNull();
  });
});

describe("salir y cerrar sesión", () => {
  it("salir devuelve duración y escrituras, y restablece la sesión", async () => {
    const { headers, sujeto, admin1 } = await martaVeComoTramitadora();
    await get(headers, "/api/pruebas/lectura");
    await get(headers, "/api/me");
    avanzar(2);
    await actuar(headers);
    await escribir({ ...headers, "x-confirmar-actuar": "1" });
    await escribir(headers); // 428: no cuenta como escritura hecha
    avanzar(3);

    const res = await salir(headers);
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({
      actor: { id: String(admin1), nombre: NOMBRE_ADMINISTRADORA },
      sujeto: { id: String(sujeto), nombre: NOMBRE_TRAMITADORA },
      motivo: MOTIVO,
      modo: "actuar",
      inicio: "2026-12-14T10:00:00.000Z",
      fin: "2026-12-14T10:05:00.000Z",
      duracionSegundos: 300,
      escrituras: 1,
    });

    const { suplantaciones, auditoria } = await filas();
    expect(suplantaciones[0]).toMatchObject({
      fin_real: ahora,
      finalizada_por: "actor",
    });
    expect(auditoria.at(-1)).toMatchObject({
      actor_id: admin1,
      sujeto_id: sujeto,
      ruta: "/api/suplantacion/salir",
      resultado: 200,
      detalle: { evento: "salir" },
    });
    const me = (await get(headers, "/api/me")).json();
    expect(me.usuario.id).toBe(String(admin1));
    expect(me.suplantacion).toBeNull();
    const sesion = await bd.db
      .selectFrom("expedientes.sesiones")
      .select("suplantacion_id")
      .execute();
    expect(sesion).toEqual([{ suplantacion_id: null }]);
  });

  it("cerrar sesión durante la suplantación la termina (finalizada por la persona) y cierra la sesión", async () => {
    const { headers, sujeto, admin1 } = await martaVeComoTramitadora();
    avanzar(4);
    const out = await app.inject({ method: "POST", url: "/api/auth/logout", headers });
    expect(out.statusCode).toBe(204);

    const { suplantaciones, auditoria } = await filas();
    expect(suplantaciones[0]).toMatchObject({ fin_real: ahora, finalizada_por: "actor" });
    expect(auditoria.at(-1)).toMatchObject({
      actor_id: admin1,
      sujeto_id: sujeto,
      ruta: "/api/auth/logout",
      resultado: 204,
      detalle: { evento: "logout" },
    });
    expect((await get(headers, "/api/me")).statusCode).toBe(401);
    expect(await bd.db.selectFrom("expedientes.sesiones").selectAll().execute()).toEqual([]);
  });

  it("al volver a entrar la persona administradora ya no está suplantando", async () => {
    const { headers } = await martaVeComoTramitadora();
    await app.inject({ method: "POST", url: "/api/auth/logout", headers });
    const nueva = await sesionDe(app, ADMIN1);
    const me = (await get(nueva, "/api/me")).json();
    expect(me.suplantacion).toBeNull();
    expect(me.esAdmin).toBe(true);
  });
});

describe("auditoría de cada petición", () => {
  it("registra todas, también las lecturas, con ambos ids, método, ruta, ip y resultado", async () => {
    const { headers, sujeto, admin1 } = await martaVeComoTramitadora();
    await get(headers, "/api/me");
    await get(headers, "/api/pruebas/lectura?x=1");
    await get(headers, "/api/no-existe");
    await escribir(headers);
    await get(headers, "/api/suplantaciones");

    const { suplantaciones, auditoria } = await filas();
    const id = suplantaciones[0]?.id;
    expect(
      auditoria.map((a) => [
        a.metodo,
        a.ruta,
        a.resultado,
        a.actor_id,
        a.sujeto_id,
        a.suplantacion_id,
        a.ip,
      ]),
    ).toEqual([
      ["POST", "/api/suplantacion", 201, admin1, sujeto, id, "127.0.0.1"],
      ["GET", "/api/me", 200, admin1, sujeto, id, "127.0.0.1"],
      ["GET", "/api/pruebas/lectura", 200, admin1, sujeto, id, "127.0.0.1"],
      ["GET", "/api/no-existe", 404, admin1, sujeto, id, "127.0.0.1"],
      ["POST", "/api/pruebas/cargo", 403, admin1, sujeto, id, "127.0.0.1"],
      ["GET", "/api/suplantaciones", 200, admin1, sujeto, id, "127.0.0.1"],
    ]);
    for (const a of auditoria) expect(a.momento).toEqual(ahora);
  });

  it("la ip es la de la petición", async () => {
    const { headers } = await martaVeComoTramitadora();
    await app.inject({ method: "GET", url: "/api/me", headers, remoteAddress: "10.1.2.3" });
    expect((await filas()).auditoria.at(-1)?.ip).toBe("10.1.2.3");
  });

  it("las peticiones anteriores o posteriores a la suplantación no se auditan", async () => {
    const headers = await sesionDe(app, ADMIN1);
    await get(headers, "/api/me");
    await iniciar(headers, { sujetoId: await idDe(TRAMITADORA), motivo: MOTIVO, minutos: 30 });
    await salir(headers);
    const antes = (await filas()).auditoria.length;
    await get(headers, "/api/me");
    expect((await filas()).auditoria).toHaveLength(antes);
    expect(antes).toBe(2); // inicio + salir
  });
});

describe("GET /api/suplantaciones y GET /api/personas", () => {
  it("sin sesión responde 401", async () => {
    expect((await app.inject({ method: "GET", url: "/api/suplantaciones" })).statusCode).toBe(401);
    expect((await app.inject({ method: "GET", url: "/api/personas" })).statusCode).toBe(401);
  });

  it("una persona no administradora recibe 403", async () => {
    const headers = await sesionDe(app, TRAMITADORA);
    const h = await get(headers, "/api/suplantaciones");
    expect(h.statusCode).toBe(403);
    expect(h.json()).toEqual(SOLO_ADMIN);
    const p = await get(headers, "/api/personas");
    expect(p.statusCode).toBe(403);
    expect(p.json()).toEqual(SOLO_ADMIN);
  });

  it("la persona vista no puede usar el historial aunque la persona administradora sí", async () => {
    await martaVeComoTramitadora();
    const vista = await sesionDe(app, TRAMITADORA);
    expect((await get(vista, "/api/suplantaciones")).statusCode).toBe(403);
  });

  it("lista las más recientes primero, con modo y motivo de actuar", async () => {
    const { headers, sujeto, admin1 } = await martaVeComoTramitadora();
    await actuar(headers);
    avanzar(10);
    await salir(headers);
    avanzar(5);
    const otro = await idDe(CONSULTA);
    await iniciar(headers, {
      sujetoId: otro,
      motivo: "Revisar sus listas de Expedientes",
      minutos: 60,
    });
    avanzar(1);

    const res = await get(headers, "/api/suplantaciones");
    const lista = res.json().suplantaciones;
    expect(lista.map((s: { sujeto: { id: string } }) => s.sujeto.id)).toEqual([
      String(otro),
      String(sujeto),
    ]);
    expect(lista[0]).toMatchObject({
      actor: { id: String(admin1), nombre: NOMBRE_ADMINISTRADORA },
      motivo: "Revisar sus listas de Expedientes",
      inicio: "2026-12-14T10:15:00.000Z",
      finPrevisto: "2026-12-14T11:15:00.000Z",
      fin: null,
      duracionSegundos: 60,
      modo: "ver",
      enCurso: true,
    });
    expect(lista[1]).toMatchObject({
      motivo: MOTIVO,
      modo: "actuar",
      motivoActuar: MOTIVO_ACTUAR,
      fin: "2026-12-14T10:10:00.000Z",
      duracionSegundos: 600,
      finalizadaPor: "actor",
      enCurso: false,
    });
  });

  it("/api/personas lista a todas las personas con su perfil y su condición de administradora", async () => {
    const res = await get(await sesionDe(app, ADMIN1), "/api/personas");
    expect(res.statusCode).toBe(200);
    const personas = res.json().personas as {
      email: string;
      esAdmin: boolean;
      perfil: string;
    }[];
    expect(personas).toHaveLength(18);
    expect(personas.filter((p) => p.esAdmin).map((p) => p.email)).toEqual([ADMIN1, ADMIN2]);
    expect(personas.find((p) => p.email === TRAMITADORA)).toMatchObject({
      esAdmin: false,
      perfil: "Tramitación",
    });
    expect(Object.keys(personas[0] ?? {}).sort()).toEqual([
      "cargo",
      "email",
      "esAdmin",
      "id",
      "nombre",
      "perfil",
    ]);
  });
});

describe("puerto de identidad durante una suplantación", () => {
  it("expone al sujeto como usuario y a ambos en suplantacion", async () => {
    let vista: unknown;
    const espia: FastifyPluginAsync = async (instancia) => {
      instancia.get("/api/pruebas/identidad", async (request) => {
        vista = request.identidad;
        return {};
      });
    };
    await app.close();
    app = await crearApp(bd, { ahora: () => ahora, plugins: [espia] });
    const { headers, sujeto, admin1 } = await martaVeComoTramitadora();
    await get(headers, "/api/pruebas/identidad");
    expect(vista).toEqual({
      usuarioId: String(sujeto),
      nombre: NOMBRE_TRAMITADORA,
      perfil: "Tramitación",
      esAdmin: false,
      idLanzadera: expect.any(Number),
      usuarioRed: "tramitadora01",
      suplantacion: {
        actor: { id: String(admin1), nombre: NOMBRE_ADMINISTRADORA },
        sujeto: { id: String(sujeto), nombre: NOMBRE_TRAMITADORA },
        motivo: MOTIVO,
        finPrevisto: new Date("2026-12-14T10:30:00Z"),
        modo: "ver",
      },
    });
  });
});
