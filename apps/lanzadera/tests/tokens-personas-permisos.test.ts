import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ordenesSchema } from "@dys/identidad/ordenes";
import type { FastifyInstance } from "fastify";
import { sql } from "kysely";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { TODAS_LAS_ORDENES } from "../src/server/ordenes.js";
import { type ClavesPase, cargarClaves, crearClaves } from "../src/server/pase-claves.js";
import type { DatosEditables, PermisosMarcados, ValoresLegacy } from "../src/shared/personas.js";
import {
  completarObligatorios,
  conBd,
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
  registroEnMemoria,
  sesionDe,
} from "./helpers.js";
import { type Cabeceras, CONTRASENA, crearAppConTokens, todoElEsquema } from "./tokens-ayudas.js";

const EXPEDIENTES = 19;
const SEGURIDAD = 16;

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

let carpeta: string;
let claves: ClavesPase;
let app: FastifyInstance;
let ahora: Date;
let marta: Cabeceras;
let ivan: Cabeceras;
let lucia: Cabeceras;
let martaId: number;
let luciaId: number;
let jorgeId: number;

beforeAll(async () => {
  carpeta = mkdtempSync(join(tmpdir(), "tokens-personas-"));
  await crearClaves(carpeta);
  claves = await cargarClaves(carpeta);
});
afterAll(() => rmSync(carpeta, { recursive: true, force: true }));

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

async function abrir(opciones = {}, vaciar = true) {
  app = await crearAppConTokens(
    [MARTA, IVAN, LUCIA, JORGE],
    {
      ahora: () => ahora,
      clavesPase: claves,
      enlaceCorreo: { direccionPublica: "https://lanzadera.ejemplo.test" },
      ...opciones,
    },
    vaciar,
  );
  await completarObligatorios();
  [marta, ivan, lucia] = await Promise.all([
    sesionDe(app, MARTA),
    sesionDe(app, IVAN),
    sesionDe(app, LUCIA),
  ]);
  [martaId, luciaId, jorgeId] = await Promise.all([idDe(MARTA), idDe(LUCIA), idDe(JORGE)]);
}

beforeEach(async () => {
  ahora = new Date("2030-03-01T10:00:00Z");
  await limpiarSuplantaciones();
  await abrir();
});
afterEach(() => app.close());

const crearToken = async (
  headers: Cabeceras,
  correo: string,
  ambitos: string[],
  nombre = "Asistente de administración",
) => {
  const res = await app.inject({
    method: "POST",
    url: "/api/tokens",
    headers,
    payload: { nombre, dias: 90, ambitos, contrasena: CONTRASENA(correo) },
  });
  expect(res.statusCode, res.body).toBe(201);
  return res.json() as { id: number; valor: string; ambitos: string[] };
};

const bearer = (valor: string, extra: Cabeceras = {}): Cabeceras => ({
  authorization: `Bearer ${valor}`,
  ...extra,
});

/** Simula la CLI `dys`: sin Origin, sin Sec-Fetch-Site y sin Cookie. */
const pedirConToken = (
  valor: string,
  method: "GET" | "POST" | "PUT" | "DELETE",
  url: string,
  payload?: Record<string, unknown>,
  extra: Cabeceras = {},
) =>
  injectSinOrigen(app, {
    method,
    url,
    headers: bearer(valor, extra),
    ...(payload !== undefined ? { payload } : {}),
  });

const confirmacionesEnBd = () =>
  conBd((db) => db.selectFrom("confirmaciones_pendientes").selectAll().orderBy("id").execute());

const auditoriaAdmin = () =>
  conBd((db) => db.selectFrom("auditoria_administracion").selectAll().orderBy("id").execute());

const datosActualesDe = async (sujetoId: number): Promise<DatosEditables> => {
  const res = await app.inject({ url: `/api/admin/personas/${sujetoId}/datos`, headers: marta });
  expect(res.statusCode, res.body).toBe(200);
  return (res.json() as { datos: DatosEditables }).datos;
};

const permisosActualesDe = async (
  sujetoId: number,
  idAplicacion: number,
): Promise<ValoresLegacy | null> => {
  const res = await app.inject({ url: `/api/admin/personas/${sujetoId}/permisos`, headers: marta });
  expect(res.statusCode, res.body).toBe(200);
  const lista = (
    res.json() as { aplicaciones: { idAplicacion: number; valores: ValoresLegacy | null }[] }
  ).aplicaciones;
  return lista.find((a) => a.idAplicacion === idAplicacion)?.valores ?? null;
};

describe("/api/token/yo y pases para personas y permisos", () => {
  it("expone personas y permisos con base «/» solo con sus ámbitos y nunca emite pase JWT para ellos", async () => {
    const soloPersonas = await crearToken(marta, MARTA, ["personas.datos:leer"]);
    const yoPersonas = await pedirConToken(soloPersonas.valor, "GET", "/api/token/yo");
    expect(yoPersonas.statusCode, yoPersonas.body).toBe(200);
    expect(yoPersonas.json().aplicaciones).toEqual([
      { clave: "personas", nombre: "Personas", base: "/" },
    ]);

    const ambos = await crearToken(marta, MARTA, [
      "tablero.tareas:leer",
      "personas.registro:cambiar",
      "permisos.aplicaciones:leer",
    ]);
    const yoAmbos = await pedirConToken(ambos.valor, "GET", "/api/token/yo");
    expect(yoAmbos.statusCode, yoAmbos.body).toBe(200);
    expect(yoAmbos.json().aplicaciones).toEqual([
      { clave: "tablero", nombre: "Desarrollo", base: "/desarrollo/" },
      { clave: "personas", nombre: "Personas", base: "/" },
      { clave: "permisos", nombre: "Permisos", base: "/" },
    ]);

    // Una persona sin administración nunca obtiene personas ni permisos en /api/token/yo.
    const tokenLucia = await crearToken(lucia, LUCIA, ["tablero.tareas:leer"]);
    const yoLucia = await pedirConToken(tokenLucia.valor, "GET", "/api/token/yo");
    expect(yoLucia.statusCode).toBe(200);
    expect(yoLucia.json().aplicaciones).toEqual([
      { clave: "tablero", nombre: "Desarrollo", base: "/desarrollo/" },
    ]);

    // Nunca se emite pase interno para «personas» ni «permisos» (aud desconocida -> 400).
    for (const aud of ["personas", "permisos"]) {
      const resPase = await app.inject({
        url: "/api/interno/pase",
        headers: bearer(ambos.valor, { "x-puerta-aplicacion": aud, "x-puerta-metodo": "GET" }),
      });
      expect(resPase.statusCode, aud).toBe(400);
      expect(resPase.headers["x-lanzadera-pase"]).toBeUndefined();
    }
  });
});

describe("GET /api/ordenes", () => {
  it("cumple el contrato v1, filtra por ámbitos y marca confirmacionFuerte en todas las escrituras", async () => {
    // Todas las declaraciones pasan el esquema compartido.
    expect(() => ordenesSchema.parse({ version: 1, ordenes: TODAS_LAS_ORDENES })).not.toThrow();

    const completo = await crearToken(marta, MARTA, [
      "personas.datos:cambiar",
      "personas.registro:cambiar",
      "permisos.aplicaciones:cambiar",
      "permisos.administracion-global:cambiar",
    ]);
    const res = await pedirConToken(completo.valor, "GET", "/api/ordenes");
    expect(res.statusCode, res.body).toBe(200);
    expect(res.headers["cache-control"]).toBe("no-store");
    const parsed = ordenesSchema.parse(res.json());
    expect(parsed.ordenes.map((o) => o.nombre)).toEqual([
      "listar-personas",
      "ver-ficha-persona",
      "ver-datos-persona",
      "ver-permisos-persona",
      "ver-opciones-alta",
      "alta-persona",
      "editar-datos-persona",
      "cambiar-permisos-persona",
      "quitar-permisos-persona",
    ]);
    for (const o of parsed.ordenes) {
      expect(o.confirmacionFuerte, o.nombre).toBe(o.metodo !== "GET");
    }

    // Token solo con personas.datos:leer: solo lectura de personas y siguientes filtrados.
    const soloDatosLeer = await crearToken(marta, MARTA, ["personas.datos:leer"]);
    const resDatos = await pedirConToken(soloDatosLeer.valor, "GET", "/api/ordenes");
    expect(resDatos.statusCode).toBe(200);
    const ordenesDatos = ordenesSchema.parse(resDatos.json()).ordenes;
    expect(ordenesDatos.map((o) => o.nombre)).toEqual([
      "listar-personas",
      "ver-ficha-persona",
      "ver-datos-persona",
    ]);
    for (const o of ordenesDatos) {
      for (const sig of o.siguientes) {
        expect(ordenesDatos.map((x) => x.nombre)).toContain(sig);
      }
    }

    // editar-datos-persona se expone con cualquiera de los tres ámbitos :cambiar.
    for (const ambito of [
      "personas.datos:cambiar",
      "personas.registro:cambiar",
      "permisos.administracion-global:cambiar",
    ]) {
      const t = await crearToken(marta, MARTA, [ambito]);
      const r = await pedirConToken(t.valor, "GET", "/api/ordenes");
      expect(r.statusCode).toBe(200);
      const nombres = ordenesSchema.parse(r.json()).ordenes.map((o) => o.nombre);
      expect(nombres, ambito).toContain("editar-datos-persona");
      expect(nombres, ambito).toContain("ver-datos-persona");
    }

    // Token de administración solo con ámbitos del tablero -> lista vacía.
    const soloTablero = await crearToken(marta, MARTA, ["tablero.tareas:leer"]);
    const resVacio = await pedirConToken(soloTablero.valor, "GET", "/api/ordenes");
    expect(resVacio.statusCode).toBe(200);
    expect(resVacio.json()).toEqual({ version: 1, ordenes: [] });
  });

  it("rechaza sin token (401 token_necesario) y con token de persona no administradora (403 token_sin_ambito)", async () => {
    const sinToken = await app.inject({ url: "/api/ordenes" });
    expect(sinToken.statusCode).toBe(401);
    expect(sinToken.json().codigo).toBe("token_necesario");

    const conSesion = await app.inject({ url: "/api/ordenes", headers: marta });
    expect(conSesion.statusCode).toBe(401);
    expect(conSesion.json().codigo).toBe("token_necesario");

    const tokenLucia = await crearToken(lucia, LUCIA, ["tablero.tareas:leer"]);
    const noAdmin = await pedirConToken(tokenLucia.valor, "GET", "/api/ordenes");
    expect(noAdmin.statusCode).toBe(403);
    expect(noAdmin.json().codigo).toBe("token_sin_ambito");
  });
});

describe("rutas de lectura de personas y permisos con token", () => {
  it("permite cada lectura con su ámbito (:cambiar implica :leer) y la rechaza con 403 token_sin_ambito sin él", async () => {
    const soloTablero = await crearToken(marta, MARTA, ["tablero.tareas:leer"]);
    const datosLeer = await crearToken(marta, MARTA, ["personas.datos:leer"]);
    const registroCambiar = await crearToken(marta, MARTA, ["personas.registro:cambiar"]);
    const permisosLeer = await crearToken(marta, MARTA, ["permisos.aplicaciones:leer"]);
    const adminGlobalLeer = await crearToken(marta, MARTA, ["permisos.administracion-global:leer"]);

    // GET /api/personas
    expect((await pedirConToken(soloTablero.valor, "GET", "/api/personas")).statusCode).toBe(403);
    expect((await pedirConToken(soloTablero.valor, "GET", "/api/personas")).json().codigo).toBe(
      "token_sin_ambito",
    );
    for (const t of [datosLeer, registroCambiar, permisosLeer, adminGlobalLeer]) {
      const r = await pedirConToken(t.valor, "GET", "/api/personas");
      expect(r.statusCode, r.body).toBe(200);
      expect(r.headers["cache-control"]).toBe("no-store");
      expect(r.json().personas.length).toBeGreaterThan(0);
    }

    // GET /api/admin/personas/:id/ficha -> requiere personas.datos:leer
    const fichaOk = await pedirConToken(
      datosLeer.valor,
      "GET",
      `/api/admin/personas/${luciaId}/ficha`,
    );
    expect(fichaOk.statusCode, fichaOk.body).toBe(200);
    expect(fichaOk.json().correo).toBe(LUCIA);
    for (const t of [soloTablero, registroCambiar, permisosLeer, adminGlobalLeer]) {
      const r = await pedirConToken(t.valor, "GET", `/api/admin/personas/${luciaId}/ficha`);
      expect(r.statusCode).toBe(403);
      expect(r.json().codigo).toBe("token_sin_ambito");
    }

    // GET /api/admin/personas/:id/datos -> personas.datos:leer | personas.registro:leer | permisos.administracion-global:leer
    for (const t of [datosLeer, registroCambiar, adminGlobalLeer]) {
      const r = await pedirConToken(t.valor, "GET", `/api/admin/personas/${luciaId}/datos`);
      expect(r.statusCode, r.body).toBe(200);
      expect(r.json().correo).toBe(LUCIA);
    }
    for (const t of [soloTablero, permisosLeer]) {
      const r = await pedirConToken(t.valor, "GET", `/api/admin/personas/${luciaId}/datos`);
      expect(r.statusCode).toBe(403);
      expect(r.json().codigo).toBe("token_sin_ambito");
    }

    // GET /api/admin/personas/:id/permisos -> permisos.aplicaciones:leer
    const permOk = await pedirConToken(
      permisosLeer.valor,
      "GET",
      `/api/admin/personas/${luciaId}/permisos`,
    );
    expect(permOk.statusCode, permOk.body).toBe(200);
    expect(Array.isArray(permOk.json().aplicaciones)).toBe(true);
    for (const t of [soloTablero, datosLeer, registroCambiar, adminGlobalLeer]) {
      const r = await pedirConToken(t.valor, "GET", `/api/admin/personas/${luciaId}/permisos`);
      expect(r.statusCode).toBe(403);
      expect(r.json().codigo).toBe("token_sin_ambito");
    }

    // GET /api/admin/alta/opciones -> personas.registro:leer (:cambiar implica :leer)
    const opcOk = await pedirConToken(registroCambiar.valor, "GET", "/api/admin/alta/opciones");
    expect(opcOk.statusCode, opcOk.body).toBe(200);
    expect(Array.isArray(opcOk.json().aplicaciones)).toBe(true);
    for (const t of [soloTablero, datosLeer, permisosLeer, adminGlobalLeer]) {
      const r = await pedirConToken(t.valor, "GET", "/api/admin/alta/opciones");
      expect(r.statusCode).toBe(403);
      expect(r.json().codigo).toBe("token_sin_ambito");
    }

    // Ningún rechazo anotó último uso en el token soloTablero.
    const filaTablero = await conBd((db) =>
      db
        .selectFrom("tokens_personales")
        .select("ultimo_uso")
        .where("id", "=", soloTablero.id)
        .executeTakeFirstOrThrow(),
    );
    expect(filaTablero.ultimo_uso).toBeNull();
  });
});

describe("escrituras con token: siempre 202 confirmacion_pendiente y confirmación web", () => {
  it("alta-persona, editar-datos-persona, cambiar-permisos-persona y quitar-permisos-persona nunca escriben directo y aplican al confirmar en web", async () => {
    const token = await crearToken(marta, MARTA, [
      "personas.datos:cambiar",
      "personas.registro:cambiar",
      "permisos.aplicaciones:cambiar",
      "permisos.administracion-global:cambiar",
    ]);

    // 1. POST /api/admin/personas (con permisos iniciales)
    const correo = correoNuevo();
    const nombre = nombreNuevo();
    const altaRes = await pedirConToken(token.valor, "POST", "/api/admin/personas", {
      correo,
      nombre,
      ...obligatorios(),
      telefono: "910 111 222",
      permisos: [{ idAplicacion: SEGURIDAD, permisos: marcar("EsUsuarioTecnico") }],
    });
    expect(altaRes.statusCode, altaRes.body).toBe(202);
    expect(altaRes.json()).toMatchObject({
      codigo: "confirmacion_pendiente",
      confirmacionId: expect.any(Number),
    });
    const altaConfId = altaRes.json().confirmacionId as number;

    // La persona NO existe aún en la base de datos.
    const antesConfirmarAlta = await conBd((db) =>
      db.selectFrom("usuarios").select("id").where("email", "=", correo).executeTakeFirst(),
    );
    expect(antesConfirmarAlta).toBeUndefined();

    // El token puede consultar el estado de su confirmación (pendiente).
    const pollAntes = await pedirConToken(token.valor, "GET", `/api/confirmaciones/${altaConfId}`);
    expect(pollAntes.statusCode, pollAntes.body).toBe(200);
    expect(pollAntes.json()).toMatchObject({
      id: altaConfId,
      orden: "alta-persona",
      estado: "pendiente",
    });

    // Confirmación web aplica el alta y anota asistenteId.
    const confAlta = await app.inject({
      method: "POST",
      url: `/api/confirmaciones/${altaConfId}/confirmar`,
      headers: marta,
    });
    expect(confAlta.statusCode, confAlta.body).toBe(200);
    const nuevaPersonaId = confAlta.json().resultado.id as number;
    expect(nuevaPersonaId).toBeGreaterThan(0);

    const pollDespues = await pedirConToken(
      token.valor,
      "GET",
      `/api/confirmaciones/${altaConfId}`,
    );
    expect(pollDespues.statusCode).toBe(200);
    expect(pollDespues.json().estado).toBe("confirmada");

    // Otra persona administradora no ve esa confirmación con su token (404).
    const tokenIvan = await crearToken(ivan, IVAN, ["personas.registro:cambiar"]);
    const ajena = await pedirConToken(tokenIvan.valor, "GET", `/api/confirmaciones/${altaConfId}`);
    expect(ajena.statusCode).toBe(404);

    // 2. PUT /api/admin/personas/:id/datos
    const anterior = await datosActualesDe(luciaId);
    const nuevo: DatosEditables = { ...anterior, telefono: "911 444 555" };
    const editRes = await pedirConToken(
      token.valor,
      "PUT",
      `/api/admin/personas/${luciaId}/datos`,
      { anterior, nuevo },
    );
    expect(editRes.statusCode, editRes.body).toBe(202);
    expect(editRes.json().codigo).toBe("confirmacion_pendiente");
    expect((await datosActualesDe(luciaId)).telefono).toBe(anterior.telefono);

    const editConfId = editRes.json().confirmacionId as number;
    expect(
      (
        await app.inject({
          method: "POST",
          url: `/api/confirmaciones/${editConfId}/confirmar`,
          headers: marta,
        })
      ).statusCode,
    ).toBe(200);
    expect((await datosActualesDe(luciaId)).telefono).toBe("911 444 555");

    // 3. PUT /api/admin/personas/:id/permisos/:idAplicacion
    const permAntes = await permisosActualesDe(luciaId, SEGURIDAD);
    expect(permAntes).toBeNull();
    const putPermRes = await pedirConToken(
      token.valor,
      "PUT",
      `/api/admin/personas/${luciaId}/permisos/${SEGURIDAD}`,
      { anterior: permAntes, nuevo: marcar("EsUsuarioTecnico", "EsUsuarioCalidad") },
    );
    expect(putPermRes.statusCode, putPermRes.body).toBe(202);
    expect(putPermRes.json().codigo).toBe("confirmacion_pendiente");
    expect(await permisosActualesDe(luciaId, SEGURIDAD)).toBeNull();

    const putPermConfId = putPermRes.json().confirmacionId as number;
    expect(
      (
        await app.inject({
          method: "POST",
          url: `/api/confirmaciones/${putPermConfId}/confirmar`,
          headers: marta,
        })
      ).statusCode,
    ).toBe(200);
    const esperadoPerm = valores("EsUsuarioTecnico", "EsUsuarioCalidad");
    expect(await permisosActualesDe(luciaId, SEGURIDAD)).toEqual(esperadoPerm);

    // 4. DELETE /api/admin/personas/:id/permisos/:idAplicacion
    const delPermRes = await pedirConToken(
      token.valor,
      "DELETE",
      `/api/admin/personas/${luciaId}/permisos/${SEGURIDAD}`,
      { anterior: esperadoPerm },
    );
    expect(delPermRes.statusCode, delPermRes.body).toBe(202);
    expect(delPermRes.json().codigo).toBe("confirmacion_pendiente");
    expect(await permisosActualesDe(luciaId, SEGURIDAD)).toEqual(esperadoPerm);

    const delPermConfId = delPermRes.json().confirmacionId as number;
    expect(
      (
        await app.inject({
          method: "POST",
          url: `/api/confirmaciones/${delPermConfId}/confirmar`,
          headers: marta,
        })
      ).statusCode,
    ).toBe(200);
    expect(await permisosActualesDe(luciaId, SEGURIDAD)).toBeNull();

    // Todas las acciones aplicadas llevan asistenteId en auditoria_administracion.
    const eventos = (await auditoriaAdmin()).filter((e) =>
      [
        "persona_registrada",
        "persona_datos_cambiados",
        "permisos_cambiados",
        "confirmacion_creada",
        "confirmacion_confirmada",
      ].includes(e.accion),
    );
    expect(eventos.length).toBeGreaterThanOrEqual(12);
    for (const evento of eventos) {
      expect(evento.detalle.asistenteId, evento.accion).toBe(token.id);
    }
  });
});

describe("comprobación granular de ámbitos en escrituras", () => {
  it("editar-datos-persona exige el ámbito exacto de cada cambio (datos, activado, administrador) y no se puede burlar", async () => {
    const soloDatos = await crearToken(marta, MARTA, ["personas.datos:cambiar"]);
    const soloRegistro = await crearToken(marta, MARTA, ["personas.registro:cambiar"]);
    const soloAdminGlobal = await crearToken(marta, MARTA, [
      "permisos.administracion-global:cambiar",
    ]);
    const soloLectura = await crearToken(marta, MARTA, [
      "personas.datos:leer",
      "personas.registro:leer",
      "permisos.administracion-global:leer",
    ]);

    const anterior = await datosActualesDe(luciaId);

    // Solo lectura: 403 token_sin_ambito en cualquier cambio.
    const rLectura = await pedirConToken(
      soloLectura.valor,
      "PUT",
      `/api/admin/personas/${luciaId}/datos`,
      { anterior, nuevo: { ...anterior, telefono: "900 111 111" } },
    );
    expect(rLectura.statusCode).toBe(403);
    expect(rLectura.json().codigo).toBe("token_sin_ambito");

    // personas.datos:cambiar NO puede cambiar activado ni administrador.
    for (const nuevo of [
      { ...anterior, activado: false },
      { ...anterior, administrador: true },
      { ...anterior, telefono: "900 222 222", activado: false },
    ]) {
      const r = await pedirConToken(
        soloDatos.valor,
        "PUT",
        `/api/admin/personas/${luciaId}/datos`,
        { anterior, nuevo },
      );
      expect(r.statusCode).toBe(403);
      expect(r.json().codigo).toBe("token_sin_ambito");
    }

    // Falsificar anterior.administrador=true con solo personas.datos:cambiar falla con 409 (no puede colar el cambio).
    const falsificado = await pedirConToken(
      soloDatos.valor,
      "PUT",
      `/api/admin/personas/${luciaId}/datos`,
      {
        anterior: { ...anterior, administrador: true },
        nuevo: { ...anterior, administrador: true, telefono: "900 333 333" },
      },
    );
    expect(falsificado.statusCode).toBe(409);

    // personas.registro:cambiar NO puede cambiar datos de perfil ni administrador, pero SÍ activado.
    for (const nuevo of [
      { ...anterior, telefono: "900 444 444" },
      { ...anterior, administrador: true },
    ]) {
      const r = await pedirConToken(
        soloRegistro.valor,
        "PUT",
        `/api/admin/personas/${luciaId}/datos`,
        { anterior, nuevo },
      );
      expect(r.statusCode).toBe(403);
      expect(r.json().codigo).toBe("token_sin_ambito");
    }
    const desactivarOk = await pedirConToken(
      soloRegistro.valor,
      "PUT",
      `/api/admin/personas/${luciaId}/datos`,
      { anterior, nuevo: { ...anterior, activado: false } },
    );
    expect(desactivarOk.statusCode, desactivarOk.body).toBe(202);

    // permisos.administracion-global:cambiar NO puede cambiar perfil ni activado, pero SÍ administrador.
    for (const nuevo of [
      { ...anterior, telefono: "900 555 555" },
      { ...anterior, activado: false },
    ]) {
      const r = await pedirConToken(
        soloAdminGlobal.valor,
        "PUT",
        `/api/admin/personas/${luciaId}/datos`,
        { anterior, nuevo },
      );
      expect(r.statusCode).toBe(403);
      expect(r.json().codigo).toBe("token_sin_ambito");
    }
    const adminOk = await pedirConToken(
      soloAdminGlobal.valor,
      "PUT",
      `/api/admin/personas/${luciaId}/datos`,
      { anterior, nuevo: { ...anterior, administrador: true } },
    );
    expect(adminOk.statusCode, adminOk.body).toBe(202);

    // Sin ningún cambio -> 400 sin crear confirmación.
    const antesConfs = (await confirmacionesEnBd()).length;
    const sinCambio = await pedirConToken(
      soloDatos.valor,
      "PUT",
      `/api/admin/personas/${luciaId}/datos`,
      { anterior, nuevo: { ...anterior } },
    );
    expect(sinCambio.statusCode).toBe(400);
    expect((await confirmacionesEnBd()).length).toBe(antesConfs);
  });

  it("con token no se cambia si la contraseña nunca caduca; quien no envía ese dato sigue como antes y la marca no se toca", async () => {
    const { valor } = await crearToken(marta, MARTA, ["personas.datos:cambiar"]);
    const ruta = `/api/admin/personas/${luciaId}/datos`;
    const anterior = await datosActualesDe(luciaId);
    const { nuncaCaduca: _sin, ...viejos } = anterior;
    const antes = await confirmacionesEnBd();
    for (const cuerpo of [
      { anterior, nuevo: { ...anterior, nuncaCaduca: true } },
      { anterior: viejos, nuevo: { ...viejos, telefono: "900 000 108", nuncaCaduca: true } },
    ]) {
      const res = await pedirConToken(valor, "PUT", ruta, cuerpo);
      expect(res.statusCode).toBe(400);
      expect(res.json().error).toBe(
        "«Contraseña: nunca caduca» solo se cambia desde la ficha de la persona, en la Lanzadera.",
      );
    }
    expect(await confirmacionesEnBd()).toEqual(antes);
    expect(await datosActualesDe(luciaId)).toEqual(anterior);

    // Pedido sin el dato, como una confirmación que ya estuviera pendiente, y marcada mientras tanto en la ficha.
    const nuevo = { ...viejos, telefono: "900 000 108" };
    const pedida = await pedirConToken(valor, "PUT", ruta, { anterior: viejos, nuevo });
    expect(pedida.statusCode, pedida.body).toBe(202);
    await ponerPersona(LUCIA, { passwordnuncacaduca: -1 });
    try {
      const confirmada = await app.inject({
        method: "POST",
        url: `/api/confirmaciones/${pedida.json().confirmacionId}/confirmar`,
        headers: marta,
      });
      expect(confirmada.statusCode, confirmada.body).toBe(200);
      expect(await datosActualesDe(luciaId)).toEqual({ ...nuevo, nuncaCaduca: true });
    } finally {
      await ponerPersona(LUCIA, { passwordnuncacaduca: 0, telefono: anterior.telefono });
    }
  });

  it("con token no se reactiva a quien tiene fecha de baja, ni al pedirlo ni al confirmar algo anterior a la baja", async () => {
    const { valor } = await crearToken(marta, MARTA, ["personas.registro:cambiar"]);
    const ruta = `/api/admin/personas/${luciaId}/datos`;
    await ponerPersona(LUCIA, { activado: 0 });
    const anterior = await datosActualesDe(luciaId);
    const cambio = { anterior, nuevo: { ...anterior, activado: true } };
    // Pedido sin baja y confirmado cuando ya la tiene: quien confirma no ha visto la fecha.
    const pedida = await pedirConToken(valor, "PUT", ruta, cambio);
    expect(pedida.statusCode, pedida.body).toBe(202);
    await ponerPersona(LUCIA, { fechabaja: "2029-03-15 00:00:00" });
    const confirmada = await app.inject({
      method: "POST",
      url: `/api/confirmaciones/${pedida.json().confirmacionId}/confirmar`,
      headers: marta,
    });
    expect(confirmada.statusCode).toBe(409);
    expect(confirmada.json().codigo).toBe("confirmacion_obsoleta");

    const antes = await confirmacionesEnBd();
    const sinVer = await pedirConToken(valor, "PUT", ruta, cambio);
    expect(sinVer.statusCode).toBe(409);
    expect(sinVer.json().error).toContain("solo se reactiva desde su ficha");
    const bajaVista = { fechaBaja: "2029-03-15", fechaBloqueo: null };
    const conVista = await pedirConToken(valor, "PUT", ruta, { ...cambio, bajaVista });
    expect(conVista.statusCode).toBe(400);
    expect(await confirmacionesEnBd()).toEqual(antes);
    expect(await datosActualesDe(luciaId)).toEqual(anterior);
  });

  it("alta-persona con permisos iniciales exige además permisos.aplicaciones:cambiar", async () => {
    const soloRegistro = await crearToken(marta, MARTA, ["personas.registro:cambiar"]);
    const registroYPermisos = await crearToken(marta, MARTA, [
      "personas.registro:cambiar",
      "permisos.aplicaciones:cambiar",
    ]);

    const conPermisosDenegado = await pedirConToken(
      soloRegistro.valor,
      "POST",
      "/api/admin/personas",
      {
        correo: correoNuevo(),
        nombre: nombreNuevo(),
        permisos: [{ idAplicacion: SEGURIDAD, permisos: marcar("EsUsuarioTecnico") }],
      },
    );
    expect(conPermisosDenegado.statusCode).toBe(403);
    expect(conPermisosDenegado.json().codigo).toBe("token_sin_ambito");
    expect(await confirmacionesEnBd()).toEqual([]);

    // Sin permisos iniciales, personas.registro:cambiar es suficiente.
    const sinPermisosOk = await pedirConToken(soloRegistro.valor, "POST", "/api/admin/personas", {
      correo: correoNuevo(),
      nombre: nombreNuevo(),
      ...obligatorios(),
    });
    expect(sinPermisosOk.statusCode, sinPermisosOk.body).toBe(202);

    // Con ambos ámbitos, alta con permisos iniciales crea confirmación (202).
    const conPermisosOk = await pedirConToken(
      registroYPermisos.valor,
      "POST",
      "/api/admin/personas",
      {
        correo: correoNuevo(),
        nombre: nombreNuevo(),
        ...obligatorios(),
        permisos: [{ idAplicacion: SEGURIDAD, permisos: marcar("EsUsuarioTecnico") }],
      },
    );
    expect(conPermisosOk.statusCode, conPermisosOk.body).toBe(202);
  });

  it("alta-persona sin usuario de red ni matrícula se rechaza con 400 y sus campos, sin dejar nada pendiente", async () => {
    const token = await crearToken(marta, MARTA, ["personas.registro:cambiar"]);
    const correo = correoNuevo();
    const antes = await auditoriaAdmin();
    const res = await pedirConToken(token.valor, "POST", "/api/admin/personas", {
      correo,
      nombre: nombreNuevo(),
    });
    expect(res.statusCode, res.body).toBe(400);
    expect(res.json().campos).toEqual({
      usuarioRed: "El usuario de red es obligatorio.",
      matricula: "La matrícula es obligatoria.",
    });
    expect(await confirmacionesEnBd()).toEqual([]);
    expect(await auditoriaAdmin()).toEqual(antes);
    const { rows } = await conBd((db) =>
      sql`SELECT email FROM lanzadera.usuarios WHERE email = ${correo} UNION ALL
        SELECT correousuario FROM lanzadera_legacy.tbusuariosaplicaciones WHERE correousuario = ${correo}`.execute(
        db,
      ),
    );
    expect(rows).toEqual([]);
  });

  it("permisos PUT y DELETE exigen permisos.aplicaciones:cambiar", async () => {
    const soloLeer = await crearToken(marta, MARTA, ["permisos.aplicaciones:leer"]);
    const actualExp = await permisosActualesDe(luciaId, EXPEDIENTES);

    const putRes = await pedirConToken(
      soloLeer.valor,
      "PUT",
      `/api/admin/personas/${luciaId}/permisos/${EXPEDIENTES}`,
      { anterior: actualExp, nuevo: marcar("EsUsuarioCalidad") },
    );
    expect(putRes.statusCode).toBe(403);
    expect(putRes.json().codigo).toBe("token_sin_ambito");

    const delRes = await pedirConToken(
      soloLeer.valor,
      "DELETE",
      `/api/admin/personas/${luciaId}/permisos/${EXPEDIENTES}`,
      { anterior: actualExp },
    );
    expect(delRes.statusCode).toBe(403);
    expect(delRes.json().codigo).toBe("token_sin_ambito");
    expect(await confirmacionesEnBd()).toEqual([]);
  });
});

describe("revocación de administración global, rutas prohibidas y ausencia de fugas", () => {
  it("si la persona pierde la administración global, el token queda denegado al instante en todas las rutas", async () => {
    const token = await crearToken(marta, MARTA, [
      "personas.datos:cambiar",
      "personas.registro:cambiar",
      "permisos.aplicaciones:cambiar",
      "permisos.administracion-global:cambiar",
    ]);

    // Creamos una confirmación mientras todavía es administradora.
    const altaRes = await pedirConToken(token.valor, "POST", "/api/admin/personas", {
      correo: correoNuevo(),
      nombre: nombreNuevo(),
      ...obligatorios(),
    });
    expect(altaRes.statusCode).toBe(202);
    const confId = altaRes.json().confirmacionId as number;

    // Se revoca su condición de administradora global en el legacy.
    await ponerPersona(MARTA, { esadministrador: "No" });
    try {
      const yo = await pedirConToken(token.valor, "GET", "/api/token/yo");
      expect(yo.statusCode).toBe(200);
      expect(yo.json().token.ambitos).toEqual([]);
      expect(yo.json().aplicaciones).toEqual([]);

      const anterior = await datosActualesDe(luciaId).catch(() => null);
      for (const [metodo, url, cuerpo] of [
        ["GET", "/api/ordenes"],
        ["GET", `/api/confirmaciones/${confId}`],
        ["GET", "/api/personas"],
        ["GET", "/api/admin/alta/opciones"],
        ["GET", `/api/admin/personas/${luciaId}/ficha`],
        ["GET", `/api/admin/personas/${luciaId}/datos`],
        ["GET", `/api/admin/personas/${luciaId}/permisos`],
        ["POST", "/api/admin/personas", { correo: correoNuevo(), nombre: nombreNuevo() }],
        [
          "PUT",
          `/api/admin/personas/${luciaId}/datos`,
          anterior ? { anterior, nuevo: { ...anterior, telefono: "900 999 999" } } : {},
        ],
        [
          "PUT",
          `/api/admin/personas/${luciaId}/permisos/${SEGURIDAD}`,
          { anterior: null, nuevo: marcar("EsUsuarioTecnico") },
        ],
        ["DELETE", `/api/admin/personas/${luciaId}/permisos/${EXPEDIENTES}`, { anterior: null }],
      ] as const) {
        const r = await pedirConToken(token.valor, metodo, url, cuerpo);
        expect(r.statusCode, `${metodo} ${url}`).toBe(403);
        expect(r.json().codigo, `${metodo} ${url}`).toBe("token_sin_ambito");
      }
    } finally {
      await ponerPersona(MARTA, { esadministrador: "Sí" });
    }
  });

  it("bloquea estrictamente con 403 token_no_admitido todas las rutas sensibles prohibidas", async () => {
    const token = await crearToken(marta, MARTA, [
      "personas.datos:cambiar",
      "personas.registro:cambiar",
      "permisos.aplicaciones:cambiar",
      "permisos.administracion-global:cambiar",
    ]);

    const altaRes = await pedirConToken(token.valor, "POST", "/api/admin/personas", {
      correo: correoNuevo(),
      nombre: nombreNuevo(),
      ...obligatorios(),
    });
    expect(altaRes.statusCode).toBe(202);
    const confId = altaRes.json().confirmacionId as number;

    const prohibidas: readonly [
      "GET" | "POST" | "PUT" | "DELETE",
      string,
      Record<string, unknown>?,
    ][] = [
      ["GET", "/api/confirmaciones"],
      ["POST", `/api/confirmaciones/${confId}/confirmar`],
      ["POST", `/api/confirmaciones/${confId}/rechazar`],
      ["POST", `/api/admin/personas/${luciaId}/enlace`],
      ["POST", `/api/admin/personas/${luciaId}/enlace-correo`],
      ["GET", "/api/tokens"],
      ["POST", "/api/tokens", { nombre: "Otro", dias: 30, ambitos: ["tablero.tareas:leer"] }],
      ["POST", `/api/tokens/${token.id}/retirar`],
      ["GET", "/api/tokens/catalogo"],
      ["GET", "/api/admin/tokens"],
      [
        "POST",
        "/api/suplantacion",
        { sujetoId: jorgeId, motivo: "Intento con token", minutos: 15 },
      ],
      ["POST", "/api/suplantacion/actuar", { motivo: "Intento con token" }],
      ["GET", "/api/suplantaciones"],
      ["POST", "/api/auth/login", { email: MARTA, password: CONTRASENA(MARTA) }],
      ["POST", "/api/auth/logout"],
      ["GET", "/api/me"],
      ["POST", "/api/contrasena", { actual: CONTRASENA(MARTA), nueva: "OtraClaveSegura2030!" }],
      ["GET", "/api/avisos"],
      ["POST", "/api/avisos/1/leido"],
    ];

    for (const [metodo, url, cuerpo] of prohibidas) {
      const r = await pedirConToken(token.valor, metodo, url, cuerpo);
      expect(r.statusCode, `${metodo} ${url}`).toBe(403);
      expect(r.json(), `${metodo} ${url}`).toEqual({
        codigo: "token_no_admitido",
        error: expect.any(String),
      });
    }

    // La confirmación sigue pendiente (el token no pudo confirmarla ni rechazarla).
    expect((await confirmacionesEnBd())[0]?.estado).toBe("pendiente");
  });

  it("no filtra el valor del token en respuestas, base de datos, auditoría ni registro", async () => {
    await app.close();
    const { lineas, logger } = registroEnMemoria("DEBUG");
    await abrir({ logger });

    const token = await crearToken(
      marta,
      MARTA,
      [
        "personas.datos:cambiar",
        "personas.registro:cambiar",
        "permisos.aplicaciones:cambiar",
        "permisos.administracion-global:cambiar",
      ],
      "Asistente confidencial",
    );
    const anterior = await datosActualesDe(luciaId);
    const respuestas = [
      await pedirConToken(token.valor, "GET", "/api/token/yo"),
      await pedirConToken(token.valor, "GET", "/api/ordenes"),
      await pedirConToken(token.valor, "GET", "/api/personas"),
      await pedirConToken(token.valor, "GET", `/api/admin/personas/${luciaId}/ficha`),
      await pedirConToken(token.valor, "GET", `/api/admin/personas/${luciaId}/datos`),
      await pedirConToken(token.valor, "GET", `/api/admin/personas/${luciaId}/permisos`),
      await pedirConToken(token.valor, "GET", "/api/admin/alta/opciones"),
      await pedirConToken(token.valor, "PUT", `/api/admin/personas/${luciaId}/datos`, {
        anterior,
        nuevo: { ...anterior, telefono: "910 777 888" },
      }),
      await pedirConToken(token.valor, "POST", "/api/confirmaciones/1/confirmar"),
      await pedirConToken(token.valor, "POST", `/api/admin/personas/${martaId}/enlace`),
    ];
    const confId = respuestas[7]?.json().confirmacionId as number;
    respuestas.push(await pedirConToken(token.valor, "GET", `/api/confirmaciones/${confId}`));
    respuestas.push(
      await app.inject({
        method: "POST",
        url: `/api/confirmaciones/${confId}/confirmar`,
        headers: marta,
      }),
    );

    const resto = token.valor.slice(8);
    for (const r of respuestas) {
      expect(r.body).not.toContain(token.valor);
      expect(r.body).not.toContain(resto);
    }
    const esquema = await todoElEsquema();
    expect(esquema).not.toContain(token.valor);
    expect(esquema).not.toContain(resto);
    const registro = lineas.join("\n");
    expect(registro).not.toContain(token.valor);
    expect(registro).not.toContain(resto);
    expect(registro).not.toContain("Asistente confidencial");
    const audTexto = JSON.stringify(await auditoriaAdmin());
    expect(audTexto).not.toContain(token.valor);
    expect(audTexto).not.toContain(resto);
    expect(audTexto).not.toContain("Asistente confidencial");
  });
});
