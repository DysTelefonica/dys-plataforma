import Fastify, { type FastifyInstance } from "fastify";
import { sql } from "kysely";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { loadDatabaseUrl } from "../src/server/config.js";
import {
  crearConfirmacion,
  registrarConfirmaciones,
  type SolicitudConfirmacion,
  textoDeConfirmacion,
} from "../src/server/confirmaciones.js";
import { createDb } from "../src/server/db.js";
import { Rechazo } from "../src/server/permisos-personas.js";
import { sembrar } from "../src/server/seed-datos.js";
import type { Comprobado, UsoTokens } from "../src/server/uso-tokens.js";
import type { DatosEditables, PermisosMarcados, ValoresLegacy } from "../src/shared/personas.js";
import {
  CREDENCIALES,
  completarObligatorios,
  conBd,
  construirApp,
  correoNuevo,
  IVAN,
  injectSinOrigen,
  JORGE,
  LUCIA,
  limpiarSuplantaciones,
  MARTA,
  nombreNuevo,
  obligatorios,
  ponerPersona,
  SESSION_SECRET,
  sesionDe,
  vaciarLegacy,
  vaciarUsuarios,
} from "./helpers.js";
import { type Cabeceras, CONTRASENA, idLegacyDe } from "./tokens-ayudas.js";

const EXPEDIENTES = 19;
const SEGURIDAD = 16;
const TAREAS_LEER = "tablero.tareas:leer";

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

const marcar = (...activos: Seis[]): PermisosMarcados =>
  Object.fromEntries(SEIS.map((i) => [i, activos.includes(i)])) as PermisosMarcados;

const valores = (...activos: Seis[]): ValoresLegacy =>
  Object.fromEntries(
    SIETE.map((i) => [i, (activos as string[]).includes(i) ? "Sí" : "No"]),
  ) as ValoresLegacy;

let app: FastifyInstance;
let ahora: Date;
let marta: Cabeceras;
let ivan: Cabeceras;
let lucia: Cabeceras;
let martaId: number;
let ivanId: number;
let luciaId: number;
let jorgeId: number;
let tokenMarta: { id: number; valor: string; nombre: string };
let tokenIvan: { id: number; valor: string; nombre: string };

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

const crearTokenDe = async (headers: Cabeceras, correo: string, nombre: string) => {
  const res = await app.inject({
    method: "POST",
    url: "/api/tokens",
    headers,
    payload: { nombre, dias: 90, ambitos: [TAREAS_LEER], contrasena: CONTRASENA(correo) },
  });
  expect(res.statusCode, res.body).toBe(201);
  const cuerpo = res.json() as { id: number; valor: string };
  return { ...cuerpo, nombre };
};

const pedirCrear = (
  actorId: number,
  token: { id: number; nombre: string },
  solicitud: SolicitudConfirmacion,
  fallarPrecondicion = false,
) =>
  app.inject({
    method: "POST",
    url: "/test/crear-confirmacion",
    payload: { actorId, token, solicitud, fallarPrecondicion },
  });

const datosActualesDe = async (headers: Cabeceras, sujetoId: number): Promise<DatosEditables> => {
  const res = await app.inject({ url: `/api/admin/personas/${sujetoId}/datos`, headers });
  expect(res.statusCode, res.body).toBe(200);
  return (res.json() as { datos: DatosEditables }).datos;
};

const permisosActualesDe = async (
  headers: Cabeceras,
  sujetoId: number,
  idAplicacion: number,
): Promise<ValoresLegacy | null> => {
  const res = await app.inject({ url: `/api/admin/personas/${sujetoId}/permisos`, headers });
  expect(res.statusCode, res.body).toBe(200);
  const lista = (
    res.json() as { aplicaciones: { idAplicacion: number; valores: ValoresLegacy | null }[] }
  ).aplicaciones;
  return lista.find((a) => a.idAplicacion === idAplicacion)?.valores ?? null;
};

const filaConfirmacion = (id: number) =>
  conBd((db) =>
    db.selectFrom("confirmaciones_pendientes").selectAll().where("id", "=", id).executeTakeFirst(),
  );

const observaciones = (correo: string) =>
  conBd(
    async (db) =>
      (
        await sql<{ observaciones: string | null }>`SELECT observaciones
          FROM lanzadera_legacy.tbusuariosaplicaciones WHERE correousuario = ${correo}`.execute(db)
      ).rows[0]?.observaciones,
  );

const auditoria = () =>
  conBd((db) => db.selectFrom("auditoria_administracion").selectAll().orderBy("id").execute());

beforeEach(async () => {
  ahora = new Date("2030-03-01T10:00:00Z");
  await limpiarSuplantaciones();
  await vaciarUsuarios();
  await vaciarLegacy();
  const db = createDb(loadDatabaseUrl());
  await sembrar(db, CREDENCIALES);
  await completarObligatorios();
  const personas = await Promise.all([MARTA, IVAN, LUCIA].map(idLegacyDe));
  const deps = { db, ahora: () => ahora };
  app = await construirApp({
    commit: "test",
    db,
    sessionSecret: SESSION_SECRET,
    ahora: () => ahora,
    tokensPersonas: personas,
    plugins: [
      async (instancia) => {
        instancia.post("/test/crear-confirmacion", async (request, reply) => {
          const cuerpo = request.body as {
            actorId: number;
            token: { id: number; nombre: string };
            solicitud: SolicitudConfirmacion;
            fallarPrecondicion?: boolean;
          };
          try {
            return await crearConfirmacion(deps, reply, {
              actorId: cuerpo.actorId,
              token: cuerpo.token,
              solicitud: cuerpo.solicitud,
              comprobarPrecondiciones: async () => {
                if (cuerpo.fallarPrecondicion) {
                  throw new Rechazo(409, "Precondición incumplida.");
                }
              },
            });
          } catch (error) {
            if (error instanceof Rechazo) {
              return reply.code(error.estado).send({ error: error.message });
            }
            throw error;
          }
        });
      },
    ],
  });
  [marta, ivan, lucia] = await Promise.all([
    sesionDe(app, MARTA),
    sesionDe(app, IVAN),
    sesionDe(app, LUCIA),
  ]);
  [martaId, ivanId, luciaId, jorgeId] = await Promise.all([
    idDe(MARTA),
    idDe(IVAN),
    idDe(LUCIA),
    idDe(JORGE),
  ]);
  tokenMarta = await crearTokenDe(marta, MARTA, "Asistente de Marta");
  tokenIvan = await crearTokenDe(ivan, IVAN, "Asistente de Iván");
});

afterEach(() => app.close());

describe("textoDeConfirmacion", () => {
  it("redacta un resumen en castellano formal para las cuatro operaciones sin copiar valores libres arbitrarios", () => {
    const apps = new Map<number, string>([
      [EXPEDIENTES, "Expedientes"],
      [SEGURIDAD, "Seguridad"],
    ]);

    const textoAltaSinPermisos = textoDeConfirmacion("Asistente de pruebas", {
      orden: "alta-persona",
      datos: {
        correo: "nueva@ejemplo.invalid",
        nombre: "Persona Nueva",
        telefono: "900 123 456",
      },
    });
    expect(textoAltaSinPermisos).toBe(
      "Registrar a «Persona Nueva» (nueva@ejemplo.invalid) en la Lanzadera mediante su asistente «Asistente de pruebas».",
    );
    expect(textoAltaSinPermisos).not.toContain("900 123 456");

    const textoAltaConPermisos = textoDeConfirmacion(
      "Asistente de pruebas",
      {
        orden: "alta-persona",
        datos: {
          correo: "nueva@ejemplo.invalid",
          nombre: "Persona Nueva",
          permisos: [{ idAplicacion: EXPEDIENTES, permisos: marcar("EsUsuarioTecnico") }],
        },
      },
      { aplicaciones: apps },
    );
    expect(textoAltaConPermisos).toBe(
      "Registrar a «Persona Nueva» (nueva@ejemplo.invalid) en la Lanzadera con permisos en «Expedientes» mediante su asistente «Asistente de pruebas».",
    );

    const base: DatosEditables = {
      nombre: "Persona Prueba25",
      matricula: "M-25",
      usuarioRed: "uprueba25",
      telefono: "900 000 025",
      movil: null,
      responsable: null,
      administrador: false,
      activado: true,
    };
    const textoEdicion = textoDeConfirmacion(
      "Asistente de pruebas",
      {
        orden: "editar-datos-persona",
        sujetoId: 25,
        datos: {
          anterior: base,
          nuevo: {
            ...base,
            telefono: "TEXTO-INYECTADO-600",
            administrador: true,
            activado: false,
          },
        },
      },
      { sujeto: { nombre: "Persona Prueba25", correo: "persona25@ejemplo.invalid" } },
    );
    expect(textoEdicion).toBe(
      "Modificar los datos de «Persona Prueba25» (persona25@ejemplo.invalid) (teléfono, conceder administración global, desactivar cuenta) mediante su asistente «Asistente de pruebas».",
    );
    expect(textoEdicion).not.toContain("TEXTO-INYECTADO-600");

    const textoPermisos = textoDeConfirmacion(
      "Asistente de pruebas",
      {
        orden: "cambiar-permisos-persona",
        sujetoId: 25,
        datos: {
          idAplicacion: SEGURIDAD,
          anterior: null,
          nuevo: marcar("EsUsuarioTecnico", "EsUsuarioCalidad"),
        },
      },
      {
        sujeto: { nombre: "Persona Prueba25", correo: "persona25@ejemplo.invalid" },
        aplicacionNombre: "Seguridad",
      },
    );
    expect(textoPermisos).toBe(
      "Cambiar los permisos de «Persona Prueba25» (persona25@ejemplo.invalid) en «Seguridad» (Calidad, Técnico) mediante su asistente «Asistente de pruebas».",
    );

    const textoQuitar = textoDeConfirmacion(
      "Asistente de pruebas",
      {
        orden: "quitar-permisos-persona",
        sujetoId: 25,
        datos: {
          idAplicacion: EXPEDIENTES,
          anterior: valores("EsUsuarioTecnico"),
        },
      },
      {
        sujeto: { nombre: "Persona Prueba25", correo: "persona25@ejemplo.invalid" },
        aplicacionNombre: "Expedientes",
      },
    );
    expect(textoQuitar).toBe(
      "Quitar todos los permisos de «Persona Prueba25» (persona25@ejemplo.invalid) en «Expedientes» mediante su asistente «Asistente de pruebas».",
    );
  });
});

describe("crearConfirmacion: idempotencia, caducidad y auditoría", () => {
  it("crea una confirmación con caducidad de 30 min, reutiliza la misma si se repite y audita sin valor ni nombre del token", async () => {
    const solicitud: SolicitudConfirmacion = {
      orden: "alta-persona",
      datos: {
        correo: correoNuevo(),
        nombre: nombreNuevo(),
        permisos: [{ idAplicacion: SEGURIDAD, permisos: marcar("EsUsuarioTecnico") }],
      },
    };

    const primera = await pedirCrear(martaId, tokenMarta, solicitud);
    expect(primera.statusCode, primera.body).toBe(202);
    expect(primera.headers["cache-control"]).toBe("no-store");
    const cuerpo1 = primera.json() as {
      codigo: string;
      confirmacionId: number;
      caducaEn: string;
      mensaje: string;
    };
    expect(cuerpo1).toEqual({
      codigo: "confirmacion_pendiente",
      confirmacionId: expect.any(Number),
      caducaEn: new Date(ahora.getTime() + 30 * 60_000).toISOString(),
      mensaje: "Esta operación requiere su confirmación en la Lanzadera.",
    });

    // Repetir la misma petición vigente devuelve la misma confirmación sin crear otra fila ni duplicar auditoría.
    ahora = new Date(ahora.getTime() + 5 * 60_000);
    const segunda = await pedirCrear(martaId, tokenMarta, solicitud);
    expect(segunda.statusCode, segunda.body).toBe(202);
    expect(segunda.json()).toEqual(cuerpo1);

    const filas = await conBd((db) =>
      db.selectFrom("confirmaciones_pendientes").selectAll().execute(),
    );
    expect(filas).toHaveLength(1);
    expect(filas[0]?.texto).toContain("«Seguridad»");
    expect(filas[0]?.texto).toContain(tokenMarta.nombre);

    const anotadas = (await auditoria()).filter((a) => a.accion === "confirmacion_creada");
    expect(anotadas).toHaveLength(1);
    expect(anotadas[0]).toMatchObject({
      actor_id: martaId,
      sujeto_id: martaId,
      detalle: {
        confirmacionId: cuerpo1.confirmacionId,
        orden: "alta-persona",
        asistenteId: tokenMarta.id,
      },
    });
    const textoAuditoria = JSON.stringify(anotadas);
    expect(textoAuditoria).not.toContain(tokenMarta.valor);
    expect(textoAuditoria).not.toContain(tokenMarta.nombre);
  });

  it("si las precondiciones fallan, no guarda ninguna confirmación ni audita", async () => {
    const res = await pedirCrear(
      martaId,
      tokenMarta,
      { orden: "alta-persona", datos: { correo: correoNuevo(), nombre: nombreNuevo() } },
      true,
    );
    expect(res.statusCode).toBe(409);
    expect(
      await conBd((db) => db.selectFrom("confirmaciones_pendientes").selectAll().execute()),
    ).toEqual([]);
    expect((await auditoria()).filter((a) => a.accion === "confirmacion_creada")).toEqual([]);
  });
});

describe("GET /api/confirmaciones y GET /api/confirmaciones/:id", () => {
  it("lista solo las confirmaciones pendientes vigentes de la propia persona administradora", async () => {
    const cMarta = (
      await pedirCrear(martaId, tokenMarta, {
        orden: "alta-persona",
        datos: { correo: correoNuevo(), nombre: nombreNuevo() },
      })
    ).json() as { confirmacionId: number };

    const cIvan = (
      await pedirCrear(ivanId, tokenIvan, {
        orden: "alta-persona",
        datos: { correo: correoNuevo(), nombre: nombreNuevo() },
      })
    ).json() as { confirmacionId: number };

    // Creamos una segunda de Marta que luego caducará antes de consultar.
    ahora = new Date(ahora.getTime() + 10 * 60_000);
    const cMartaReciente = (
      await pedirCrear(martaId, tokenMarta, {
        orden: "alta-persona",
        datos: { correo: correoNuevo(), nombre: nombreNuevo() },
      })
    ).json() as { confirmacionId: number };

    // A los 31 minutos desde la primera, la primera ha caducado y solo sigue vigente la segunda.
    ahora = new Date("2030-03-01T10:31:00Z");

    const lista = await app.inject({ url: "/api/confirmaciones", headers: marta });
    expect(lista.statusCode, lista.body).toBe(200);
    expect(lista.headers["cache-control"]).toBe("no-store");
    const cuerpo = lista.json() as {
      confirmaciones: {
        id: number;
        aplicacion: string;
        texto: string;
        creadoEn: string;
        caducaEn: string;
      }[];
    };
    expect(cuerpo.confirmaciones).toHaveLength(1);
    expect(cuerpo.confirmaciones[0]).toMatchObject({
      id: cMartaReciente.confirmacionId,
      aplicacion: "Lanzadera",
    });

    // El detalle de la caducada refleja estado "caducada".
    const detalleCaducada = await app.inject({
      url: `/api/confirmaciones/${cMarta.confirmacionId}`,
      headers: marta,
    });
    expect(detalleCaducada.statusCode, detalleCaducada.body).toBe(200);
    expect(detalleCaducada.json()).toMatchObject({
      id: cMarta.confirmacionId,
      orden: "alta-persona",
      aplicacion: "Lanzadera",
      estado: "caducada",
      resueltoEn: null,
    });

    // El detalle de la confirmación de otra persona administradora devuelve 404.
    const ajena = await app.inject({
      url: `/api/confirmaciones/${cIvan.confirmacionId}`,
      headers: marta,
    });
    expect(ajena.statusCode).toBe(404);

    // Un identificador no válido devuelve 404.
    expect((await app.inject({ url: "/api/confirmaciones/abc", headers: marta })).statusCode).toBe(
      404,
    );
  });

  it("exige sesión web de administración en nombre propio: 401 sin sesión, 403 no admin, 403 suplantando y 403 con token", async () => {
    const cMarta = (
      await pedirCrear(martaId, tokenMarta, {
        orden: "alta-persona",
        datos: { correo: correoNuevo(), nombre: nombreNuevo() },
      })
    ).json() as { confirmacionId: number };

    expect((await app.inject({ url: "/api/confirmaciones" })).statusCode).toBe(401);
    expect(
      (await app.inject({ url: `/api/confirmaciones/${cMarta.confirmacionId}` })).statusCode,
    ).toBe(401);

    expect((await app.inject({ url: "/api/confirmaciones", headers: lucia })).statusCode).toBe(403);
    expect(
      (await app.inject({ url: `/api/confirmaciones/${cMarta.confirmacionId}`, headers: lucia }))
        .statusCode,
    ).toBe(403);

    expect(
      (
        await app.inject({
          url: "/api/confirmaciones",
          headers: { authorization: `Bearer ${tokenMarta.valor}` },
        })
      ).statusCode,
    ).toBe(403);

    // Iniciar suplantación en modo «ver» bloquea la consulta con 403.
    const supl = await app.inject({
      method: "POST",
      url: "/api/suplantacion",
      headers: marta,
      payload: { sujetoId: jorgeId, motivo: "Comprobación de confirmaciones", minutos: 30 },
    });
    expect(supl.statusCode, supl.body).toBe(201);
    expect((await app.inject({ url: "/api/confirmaciones", headers: marta })).statusCode).toBe(403);
    expect(
      (await app.inject({ url: `/api/confirmaciones/${cMarta.confirmacionId}`, headers: marta }))
        .statusCode,
    ).toBe(403);
  });
});

describe("POST /api/confirmaciones/:id/confirmar", () => {
  it("ejecuta alta-persona con permisos iniciales y anota asistenteId en toda la auditoría", async () => {
    const correo = correoNuevo();
    const nombre = nombreNuevo();
    const creada = (
      await pedirCrear(martaId, tokenMarta, {
        orden: "alta-persona",
        datos: {
          correo,
          nombre,
          ...obligatorios(),
          telefono: "910 000 123",
          permisos: [{ idAplicacion: SEGURIDAD, permisos: marcar("EsUsuarioTecnico") }],
        },
      })
    ).json() as { confirmacionId: number };

    const res = await app.inject({
      method: "POST",
      url: `/api/confirmaciones/${creada.confirmacionId}/confirmar`,
      headers: marta,
    });
    expect(res.statusCode, res.body).toBe(200);
    expect(res.headers["cache-control"]).toBe("no-store");
    const cuerpo = res.json() as {
      confirmacionId: number;
      estado: string;
      resultado: { id: number; correo: string; nombre: string };
    };
    expect(cuerpo).toEqual({
      confirmacionId: creada.confirmacionId,
      estado: "confirmada",
      resultado: { id: expect.any(Number), correo, nombre },
    });

    const usuario = await conBd((db) =>
      db
        .selectFrom("usuarios")
        .selectAll()
        .where("id", "=", cuerpo.resultado.id)
        .executeTakeFirst(),
    );
    expect(usuario).toMatchObject({ email: correo, nombre });
    expect(await observaciones(correo)).toBe(`Usuario dado de Registrar por ${MARTA}`);

    const permisos = await conBd(
      async (db) =>
        (
          await sql<{ idaplicacion: number; esusuariotecnico: string | null }>`
            SELECT idaplicacion, esusuariotecnico FROM lanzadera_legacy.tbusuariosaplicacionespermisos
            WHERE correousuario = ${correo}`.execute(db)
        ).rows,
    );
    expect(permisos).toEqual([{ idaplicacion: SEGURIDAD, esusuariotecnico: "Sí" }]);

    const fila = await filaConfirmacion(creada.confirmacionId);
    expect(fila).toMatchObject({ estado: "confirmada", resuelto_en: ahora });

    const eventos = (await auditoria()).filter((a) => a.sujeto_id === cuerpo.resultado.id);
    expect(eventos.map((e) => e.accion)).toEqual([
      "persona_registrada",
      "permisos_cambiados",
      "confirmacion_confirmada",
    ]);
    for (const evento of eventos) {
      expect(evento.detalle.asistenteId).toBe(tokenMarta.id);
      expect(JSON.stringify(evento.detalle)).not.toContain(tokenMarta.valor);
      expect(JSON.stringify(evento.detalle)).not.toContain(tokenMarta.nombre);
    }
  });

  it("ejecuta editar-datos-persona y anota asistenteId en auditoria_administracion", async () => {
    const anterior = await datosActualesDe(marta, luciaId);
    const nuevo: DatosEditables = { ...anterior, telefono: "911 222 333" };
    const creada = (
      await pedirCrear(martaId, tokenMarta, {
        orden: "editar-datos-persona",
        sujetoId: luciaId,
        datos: { anterior, nuevo },
      })
    ).json() as { confirmacionId: number };

    const res = await app.inject({
      method: "POST",
      url: `/api/confirmaciones/${creada.confirmacionId}/confirmar`,
      headers: marta,
    });
    expect(res.statusCode, res.body).toBe(200);
    expect(res.json()).toEqual({
      confirmacionId: creada.confirmacionId,
      estado: "confirmada",
      resultado: { datos: nuevo },
    });

    expect((await datosActualesDe(marta, luciaId)).telefono).toBe("911 222 333");
    expect(await observaciones(LUCIA)).toBe(`Usuario actualizado por ${MARTA}`);

    const eventos = (await auditoria()).filter(
      (a) =>
        a.sujeto_id === luciaId &&
        (a.accion === "persona_datos_cambiados" || a.accion === "confirmacion_confirmada"),
    );
    expect(eventos.map((e) => e.accion)).toEqual([
      "persona_datos_cambiados",
      "confirmacion_confirmada",
    ]);
    for (const evento of eventos) {
      expect(evento.detalle.asistenteId).toBe(tokenMarta.id);
    }
  });

  it("ejecuta cambiar-permisos-persona y quitar-permisos-persona anotando asistenteId", async () => {
    const anteriorSeguridad = await permisosActualesDe(marta, luciaId, SEGURIDAD);
    expect(anteriorSeguridad).toBeNull();
    const creadaCambiar = (
      await pedirCrear(martaId, tokenMarta, {
        orden: "cambiar-permisos-persona",
        sujetoId: luciaId,
        datos: {
          idAplicacion: SEGURIDAD,
          anterior: anteriorSeguridad,
          nuevo: marcar("EsUsuarioTecnico", "EsUsuarioCalidad"),
        },
      })
    ).json() as { confirmacionId: number };

    const resCambiar = await app.inject({
      method: "POST",
      url: `/api/confirmaciones/${creadaCambiar.confirmacionId}/confirmar`,
      headers: marta,
    });
    expect(resCambiar.statusCode, resCambiar.body).toBe(200);
    const esperado = valores("EsUsuarioTecnico", "EsUsuarioCalidad");
    expect(resCambiar.json()).toEqual({
      confirmacionId: creadaCambiar.confirmacionId,
      estado: "confirmada",
      resultado: { permisos: esperado },
    });
    expect(await permisosActualesDe(marta, luciaId, SEGURIDAD)).toEqual(esperado);

    const creadaQuitar = (
      await pedirCrear(martaId, tokenMarta, {
        orden: "quitar-permisos-persona",
        sujetoId: luciaId,
        datos: {
          idAplicacion: SEGURIDAD,
          anterior: esperado,
        },
      })
    ).json() as { confirmacionId: number };

    const resQuitar = await app.inject({
      method: "POST",
      url: `/api/confirmaciones/${creadaQuitar.confirmacionId}/confirmar`,
      headers: marta,
    });
    expect(resQuitar.statusCode, resQuitar.body).toBe(200);
    expect(resQuitar.json()).toEqual({
      confirmacionId: creadaQuitar.confirmacionId,
      estado: "confirmada",
      resultado: { permisos: null },
    });
    expect(await permisosActualesDe(marta, luciaId, SEGURIDAD)).toBeNull();

    const eventosPermisos = (await auditoria()).filter(
      (a) => a.sujeto_id === luciaId && a.accion === "permisos_cambiados",
    );
    expect(eventosPermisos).toHaveLength(2);
    for (const evento of eventosPermisos) {
      expect(evento.detalle.asistenteId).toBe(tokenMarta.id);
    }
  });

  it("marca obsoleta (409) cuando los datos o permisos anteriores han cambiado antes de confirmar", async () => {
    const anterior = await datosActualesDe(marta, luciaId);
    const creada = (
      await pedirCrear(martaId, tokenMarta, {
        orden: "editar-datos-persona",
        sujetoId: luciaId,
        datos: { anterior, nuevo: { ...anterior, telefono: "911 000 111" } },
      })
    ).json() as { confirmacionId: number };

    // Alguien modifica el teléfono mientras tanto.
    await ponerPersona(LUCIA, { telefono: "922 000 222" });

    const res = await app.inject({
      method: "POST",
      url: `/api/confirmaciones/${creada.confirmacionId}/confirmar`,
      headers: marta,
    });
    expect(res.statusCode, res.body).toBe(409);
    expect(res.json()).toMatchObject({
      codigo: "confirmacion_obsoleta",
      error: expect.any(String),
    });
    expect((await datosActualesDe(marta, luciaId)).telefono).toBe("922 000 222");
    expect(await filaConfirmacion(creada.confirmacionId)).toMatchObject({
      estado: "obsoleta",
      resuelto_en: ahora,
    });

    // También en permisos: si Expedientes cambia antes de confirmar, queda obsoleta sin pisar.
    const permisosAntes = await permisosActualesDe(marta, luciaId, EXPEDIENTES);
    const creadaPermisos = (
      await pedirCrear(martaId, tokenMarta, {
        orden: "cambiar-permisos-persona",
        sujetoId: luciaId,
        datos: {
          idAplicacion: EXPEDIENTES,
          anterior: permisosAntes,
          nuevo: marcar("EsUsuarioSecretaria"),
        },
      })
    ).json() as { confirmacionId: number };
    const cambioDirecto = await app.inject({
      method: "PUT",
      url: `/api/admin/personas/${luciaId}/permisos/${EXPEDIENTES}`,
      headers: marta,
      payload: { anterior: permisosAntes, nuevo: marcar("EsUsuarioCalidad") },
    });
    expect(cambioDirecto.statusCode, cambioDirecto.body).toBe(200);

    const resPermisos = await app.inject({
      method: "POST",
      url: `/api/confirmaciones/${creadaPermisos.confirmacionId}/confirmar`,
      headers: marta,
    });
    expect(resPermisos.statusCode, resPermisos.body).toBe(409);
    expect(resPermisos.json().codigo).toBe("confirmacion_obsoleta");
    expect(await permisosActualesDe(marta, luciaId, EXPEDIENTES)).toEqual(
      valores("EsUsuarioCalidad"),
    );
    expect((await filaConfirmacion(creadaPermisos.confirmacionId))?.estado).toBe("obsoleta");
  });

  it("marca obsoleta (409) si se intenta quitar la propia administración, la propia activación o duplicar un alta", async () => {
    // Propia administración.
    const datosMarta = await datosActualesDe(marta, martaId);
    const creadaPropia = (
      await pedirCrear(martaId, tokenMarta, {
        orden: "editar-datos-persona",
        sujetoId: martaId,
        datos: { anterior: datosMarta, nuevo: { ...datosMarta, administrador: false } },
      })
    ).json() as { confirmacionId: number };

    const resPropia = await app.inject({
      method: "POST",
      url: `/api/confirmaciones/${creadaPropia.confirmacionId}/confirmar`,
      headers: marta,
    });
    expect(resPropia.statusCode, resPropia.body).toBe(409);
    expect(resPropia.json().codigo).toBe("confirmacion_obsoleta");
    expect((await datosActualesDe(marta, martaId)).administrador).toBe(true);
    expect((await filaConfirmacion(creadaPropia.confirmacionId))?.estado).toBe("obsoleta");

    // Propia activación.
    const creadaActivacion = (
      await pedirCrear(martaId, tokenMarta, {
        orden: "editar-datos-persona",
        sujetoId: martaId,
        datos: { anterior: datosMarta, nuevo: { ...datosMarta, activado: false } },
      })
    ).json() as { confirmacionId: number };

    const resActivacion = await app.inject({
      method: "POST",
      url: `/api/confirmaciones/${creadaActivacion.confirmacionId}/confirmar`,
      headers: marta,
    });
    expect(resActivacion.statusCode, resActivacion.body).toBe(409);
    expect(resActivacion.json().codigo).toBe("confirmacion_obsoleta");
    expect((await datosActualesDe(marta, martaId)).activado).toBe(true);
    expect((await filaConfirmacion(creadaActivacion.confirmacionId))?.estado).toBe("obsoleta");

    // Alta duplicada mientras tanto: la transacción se revierte entera y la confirmación queda obsoleta.
    const correoDup = correoNuevo();
    const creadaAlta = (
      await pedirCrear(martaId, tokenMarta, {
        orden: "alta-persona",
        datos: {
          correo: correoDup,
          nombre: nombreNuevo(),
          permisos: [{ idAplicacion: SEGURIDAD, permisos: marcar("EsUsuarioTecnico") }],
        },
      })
    ).json() as { confirmacionId: number };

    // Mientras tanto se registra el mismo correo directamente.
    const altaDirecta = await app.inject({
      method: "POST",
      url: "/api/admin/personas",
      headers: marta,
      payload: { correo: correoDup, nombre: "Ya Registrada", ...obligatorios() },
    });
    expect(altaDirecta.statusCode, altaDirecta.body).toBe(201);

    const resDup = await app.inject({
      method: "POST",
      url: `/api/confirmaciones/${creadaAlta.confirmacionId}/confirmar`,
      headers: marta,
    });
    expect(resDup.statusCode, resDup.body).toBe(409);
    expect(resDup.json().codigo).toBe("confirmacion_obsoleta");
    expect((await filaConfirmacion(creadaAlta.confirmacionId))?.estado).toBe("obsoleta");
  });

  it("marca obsoleta (409) un alta sin usuario de red ni matrícula de quien no está en el legacy, y no escribe nada", async () => {
    const correo = correoNuevo();
    const creada = (
      await pedirCrear(martaId, tokenMarta, {
        orden: "alta-persona",
        datos: { correo, nombre: nombreNuevo() },
      })
    ).json() as { confirmacionId: number };
    const guardado = () =>
      conBd(async (db) => ({
        usuarios: await db.selectFrom("usuarios").selectAll().orderBy("id").execute(),
        legacy: (
          await sql`SELECT * FROM lanzadera_legacy.tbusuariosaplicaciones ORDER BY id`.execute(db)
        ).rows,
        auditoria: await auditoria(),
      }));
    const antes = await guardado();
    const confirmar = () =>
      app.inject({
        method: "POST",
        url: `/api/confirmaciones/${creada.confirmacionId}/confirmar`,
        headers: marta,
      });
    const res = await confirmar();
    expect(res.statusCode, res.body).toBe(409);
    expect(res.json()).toMatchObject({
      codigo: "confirmacion_obsoleta",
      error: "El usuario de red es obligatorio. La matrícula es obligatoria.",
    });
    expect(await guardado()).toEqual(antes);
    expect((await filaConfirmacion(creada.confirmacionId))?.estado).toBe("obsoleta");
  });

  it("en doble confirmación concurrente solo una triunfa (200) y la otra recibe 409 confirmacion_ya_resuelta", async () => {
    const anterior = await datosActualesDe(marta, luciaId);
    const creada = (
      await pedirCrear(martaId, tokenMarta, {
        orden: "editar-datos-persona",
        sujetoId: luciaId,
        datos: { anterior, nuevo: { ...anterior, telefono: "915 555 555" } },
      })
    ).json() as { confirmacionId: number };

    const [r1, r2] = await Promise.all([
      app.inject({
        method: "POST",
        url: `/api/confirmaciones/${creada.confirmacionId}/confirmar`,
        headers: marta,
      }),
      app.inject({
        method: "POST",
        url: `/api/confirmaciones/${creada.confirmacionId}/confirmar`,
        headers: marta,
      }),
    ]);

    const codigos = [r1.statusCode, r2.statusCode].sort();
    expect(codigos).toEqual([200, 409]);
    const rechazada = r1.statusCode === 409 ? r1 : r2;
    expect(rechazada.json().codigo).toBe("confirmacion_ya_resuelta");
  });

  it("devuelve 410 confirmacion_caducada cuando ya ha vencido y actualiza el estado en BD", async () => {
    const creada = (
      await pedirCrear(martaId, tokenMarta, {
        orden: "alta-persona",
        datos: { correo: correoNuevo(), nombre: nombreNuevo() },
      })
    ).json() as { confirmacionId: number };

    ahora = new Date(ahora.getTime() + 30 * 60_000);
    const res = await app.inject({
      method: "POST",
      url: `/api/confirmaciones/${creada.confirmacionId}/confirmar`,
      headers: marta,
    });
    expect(res.statusCode, res.body).toBe(410);
    expect(res.json().codigo).toBe("confirmacion_caducada");
    expect(await filaConfirmacion(creada.confirmacionId)).toMatchObject({
      estado: "caducada",
      resuelto_en: ahora,
    });
  });

  it("protege confirmar con mismo origen y rechaza tokens personales", async () => {
    const creada = (
      await pedirCrear(martaId, tokenMarta, {
        orden: "alta-persona",
        datos: { correo: correoNuevo(), nombre: nombreNuevo() },
      })
    ).json() as { confirmacionId: number };

    const sinOrigen = await injectSinOrigen(app, {
      method: "POST",
      url: `/api/confirmaciones/${creada.confirmacionId}/confirmar`,
      headers: marta,
    });
    expect(sinOrigen.statusCode).toBe(403);

    const conToken = await app.inject({
      method: "POST",
      url: `/api/confirmaciones/${creada.confirmacionId}/confirmar`,
      headers: { authorization: `Bearer ${tokenMarta.valor}` },
    });
    expect(conToken.statusCode).toBe(403);
    expect((await filaConfirmacion(creada.confirmacionId))?.estado).toBe("pendiente");
  });
});

describe("POST /api/confirmaciones/:id/rechazar y bloqueo durante suplantación", () => {
  it("marca rechazada sin cambiar los datos objetivo y una confirmación posterior da 409", async () => {
    const anterior = await datosActualesDe(marta, luciaId);
    const creada = (
      await pedirCrear(martaId, tokenMarta, {
        orden: "editar-datos-persona",
        sujetoId: luciaId,
        datos: { anterior, nuevo: { ...anterior, telefono: "999 000 111" } },
      })
    ).json() as { confirmacionId: number };

    const res = await app.inject({
      method: "POST",
      url: `/api/confirmaciones/${creada.confirmacionId}/rechazar`,
      headers: marta,
    });
    expect(res.statusCode, res.body).toBe(200);
    expect(res.headers["cache-control"]).toBe("no-store");
    expect(res.json()).toEqual({
      confirmacionId: creada.confirmacionId,
      estado: "rechazada",
    });

    expect((await datosActualesDe(marta, luciaId)).telefono).toBe(anterior.telefono);
    expect(await filaConfirmacion(creada.confirmacionId)).toMatchObject({
      estado: "rechazada",
      resuelto_en: ahora,
    });

    const anotadas = (await auditoria()).filter((a) => a.accion === "confirmacion_rechazada");
    expect(anotadas).toHaveLength(1);
    expect(anotadas[0]).toMatchObject({
      actor_id: martaId,
      sujeto_id: luciaId,
      detalle: {
        confirmacionId: creada.confirmacionId,
        orden: "editar-datos-persona",
        asistenteId: tokenMarta.id,
      },
    });

    const confirmarLuego = await app.inject({
      method: "POST",
      url: `/api/confirmaciones/${creada.confirmacionId}/confirmar`,
      headers: marta,
    });
    expect(confirmarLuego.statusCode).toBe(409);
    expect(confirmarLuego.json().codigo).toBe("confirmacion_ya_resuelta");
  });

  it("bloquea confirmar y rechazar con 403 durante suplantación en «ver» y en «actuar» incluso con X-Confirmar-Actuar", async () => {
    const anterior = await datosActualesDe(marta, luciaId);
    const creada = (
      await pedirCrear(martaId, tokenMarta, {
        orden: "editar-datos-persona",
        sujetoId: luciaId,
        datos: { anterior, nuevo: { ...anterior, telefono: "988 000 111" } },
      })
    ).json() as { confirmacionId: number };

    // Modo «ver».
    const iniciar = await app.inject({
      method: "POST",
      url: "/api/suplantacion",
      headers: marta,
      payload: { sujetoId: jorgeId, motivo: "Comprobar bloqueo ver", minutos: 30 },
    });
    expect(iniciar.statusCode, iniciar.body).toBe(201);

    expect(
      (
        await app.inject({
          method: "POST",
          url: `/api/confirmaciones/${creada.confirmacionId}/confirmar`,
          headers: marta,
        })
      ).statusCode,
    ).toBe(403);
    expect(
      (
        await app.inject({
          method: "POST",
          url: `/api/confirmaciones/${creada.confirmacionId}/rechazar`,
          headers: marta,
        })
      ).statusCode,
    ).toBe(403);

    // Escalamos a «actuar» y enviamos X-Confirmar-Actuar: 1; sigue prohibido con 403 y sin dejar avisos.
    const actuar = await app.inject({
      method: "POST",
      url: "/api/suplantacion/actuar",
      headers: marta,
      payload: { motivo: "Comprobar bloqueo actuar" },
    });
    expect(actuar.statusCode, actuar.body).toBe(200);

    const headersActuar = { ...marta, "x-confirmar-actuar": "1" };
    expect(
      (
        await app.inject({
          method: "POST",
          url: `/api/confirmaciones/${creada.confirmacionId}/confirmar`,
          headers: headersActuar,
        })
      ).statusCode,
    ).toBe(403);
    expect(
      (
        await app.inject({
          method: "POST",
          url: `/api/confirmaciones/${creada.confirmacionId}/rechazar`,
          headers: headersActuar,
        })
      ).statusCode,
    ).toBe(403);

    expect((await filaConfirmacion(creada.confirmacionId))?.estado).toBe("pendiente");
    const avisosJorge = await conBd((db) =>
      db.selectFrom("avisos_usuario").selectAll().where("usuario_id", "=", jorgeId).execute(),
    );
    expect(avisosJorge).toEqual([]);
  });

  it("con token personal, GET /api/confirmaciones/:id solo devuelve la confirmación al mismo token que la creó y da 404 a otro token de la misma persona administradora", async () => {
    const otroToken = await crearTokenDe(marta, MARTA, "Otro token de lectura");

    const anterior = await datosActualesDe(marta, luciaId);
    const creada = (
      await pedirCrear(martaId, tokenMarta, {
        orden: "editar-datos-persona",
        sujetoId: luciaId,
        datos: { anterior, nuevo: { ...anterior, telefono: "977 000 111" } },
      })
    ).json() as { confirmacionId: number };

    const dbToken = createDb(loadDatabaseUrl());
    const appToken = Fastify();
    appToken.decorateRequest("identidad", null);
    appToken.decorateRequest("tokenValor", null);
    appToken.addHook("onRequest", async (req) => {
      const auth = req.headers.authorization;
      if (auth?.startsWith("Bearer ")) req.tokenValor = auth.slice("Bearer ".length);
    });
    const fichaAdmin = {
      id: 1,
      correo: MARTA,
      nombre: "Marta",
      usuarioRed: null,
      esAdministrador: true,
      activa: true,
      fechaAlta: null,
      fechaBaja: null,
      fechaBloqueo: null,
      matricula: null,
      telefono: null,
      movil: null,
      responsable: null,
    };
    const tokensPrueba = new Map<string, Comprobado>([
      [
        "token-a",
        {
          ok: true,
          id: tokenMarta.id,
          usuarioId: martaId,
          nombre: tokenMarta.nombre,
          caducaEn: new Date(ahora.getTime() + 86_400_000),
          ultimoUso: null,
          ultimoUsoIp: null,
          correo: MARTA,
          ficha: fichaAdmin,
          ambitos: [TAREAS_LEER],
        },
      ],
      [
        "token-b",
        {
          ok: true,
          id: otroToken.id,
          usuarioId: martaId,
          nombre: "Otro token de lectura",
          caducaEn: new Date(ahora.getTime() + 86_400_000),
          ultimoUso: null,
          ultimoUsoIp: null,
          correo: MARTA,
          ficha: fichaAdmin,
          ambitos: [TAREAS_LEER],
        },
      ],
    ]);
    const usoPrueba: UsoTokens = {
      activo: true,
      aplicaciones: [],
      versionMinima: "0.0.0",
      comprobar: async (valor) =>
        tokensPrueba.get(valor) ?? { ok: false, codigo: "token_desconocido" },
      anotarUso: async () => {},
    };
    registrarConfirmaciones(appToken, { db: dbToken, ahora: () => ahora }, usoPrueba);

    try {
      const mismoToken = await appToken.inject({
        method: "GET",
        url: `/api/confirmaciones/${creada.confirmacionId}`,
        headers: { authorization: "Bearer token-a" },
      });
      expect(mismoToken.statusCode, mismoToken.body).toBe(200);
      expect(mismoToken.json().id).toBe(creada.confirmacionId);

      const otroTokenLectura = await appToken.inject({
        method: "GET",
        url: `/api/confirmaciones/${creada.confirmacionId}`,
        headers: { authorization: "Bearer token-b" },
      });
      expect(otroTokenLectura.statusCode, otroTokenLectura.body).toBe(404);
      expect(otroTokenLectura.body).not.toContain(LUCIA);
      expect(otroTokenLectura.body).not.toContain("Modificar");
    } finally {
      await appToken.close();
      await dbToken.destroy();
    }
  });
});
