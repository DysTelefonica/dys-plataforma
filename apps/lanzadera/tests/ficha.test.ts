import type { FastifyInstance } from "fastify";
import { sql } from "kysely";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { APLICACIONES_LEGACY } from "../src/server/aplicaciones-legacy.js";
import { CORREO_REPETIDO } from "../src/server/permisos-personas.js";
import {
  conBd,
  crearApp,
  ELENA,
  fijarPermisos,
  IVAN,
  JORGE,
  LUCIA,
  limpiarSuplantaciones,
  MARTA,
  ponerPersona,
  registroEnMemoria,
  sesionDe,
} from "./helpers.js";

const CLAVES_FICHA = [
  "activado",
  "administrador",
  "correo",
  "fechaAlta",
  "fechaBaja",
  "fechaBloqueo",
  "matricula",
  "movil",
  "nombre",
  "responsable",
  "telefono",
  "usuarioRed",
];
const CLAVES_PERMISOS = [
  "EsUsuarioAdministrador",
  "EsUsuarioCalidad",
  "EsUsuarioCalidadAvisos",
  "EsUsuarioEconomia",
  "EsUsuarioSecretaria",
  "EsUsuarioSinAcceso",
  "EsUsuarioTecnico",
];
const ID_EXPEDIENTES =
  APLICACIONES_LEGACY.find((a) => a.clave === "expedientes")?.idaplicacion ?? 0;
const SECRETO = "secreto-que-no-sale-1a2b3c";
const MAQUETA = {
  matricula: "M-0001",
  telefono: "900 000 001",
  movil: "600 000 001",
  usuariored: "uprueba25",
  fechaalta: "2029-05-03 08:15:00",
  jefedelusuario: "uprueba01",
  password: SECRETO,
  passincialplana: SECRETO,
};

let app: FastifyInstance;
beforeEach(async () => {
  await limpiarSuplantaciones();
  app = await crearApp();
  await ponerPersona(MARTA, { usuariored: "uprueba01" });
  await ponerPersona(LUCIA, MAQUETA);
});
// Las filas que añaden las pruebas se retiran: la base se comparte entre las pruebas de este fichero.
const FILAS_AJENAS = [LUCIA.toUpperCase(), `otra-${LUCIA}`];
afterEach(async () => {
  await conBd((db) =>
    sql`DELETE FROM lanzadera_legacy.tbusuariosaplicaciones
        WHERE correousuario IN (${sql.join(FILAS_AJENAS)})`.execute(db),
  );
  await app.close();
});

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
const get = (url: string, cookie?: string) =>
  app.inject({ method: "GET", url, headers: cookie ? { cookie } : {} });
const ficha = async (correo: string, quien = MARTA) => {
  const { cookie } = await sesionDe(app, quien);
  return get(`/api/admin/personas/${await idDe(correo)}/ficha`, cookie);
};
const perfil = async (quien: string) => get("/api/perfil", (await sesionDe(app, quien)).cookie);

/** Todo lo que podría cambiar una lectura: tras ella, nada. */
const foto = () =>
  conBd(async (db) => ({
    usuarios: await db.selectFrom("usuarios").selectAll().orderBy("id").execute(),
    legacy: (
      await sql`SELECT * FROM lanzadera_legacy.tbusuariosaplicaciones ORDER BY correousuario`.execute(
        db,
      )
    ).rows,
    permisos: (
      await sql`SELECT * FROM lanzadera_legacy.tbusuariosaplicacionespermisos ORDER BY 1, 2`.execute(
        db,
      )
    ).rows,
    administracion: await db
      .selectFrom("auditoria_administracion")
      .selectAll()
      .orderBy("id")
      .execute(),
  }));

const insertarLegacy = (correo: string, usuariored: string | null = null, nombre = "Otra fila") =>
  conBd((db) =>
    sql`INSERT INTO lanzadera_legacy.tbusuariosaplicaciones
      (correousuario, nombre, usuariored, activado, tienequecambiarlacontrasenia, usuarioimborrable,
       esadministrador, permisosasignados, passwordnuncacaduca, mantenerlanzaderaabierta,
       paratareasprogramadas)
      VALUES (${correo}, ${nombre}, ${usuariored}, -1, 0, 0, 'No', -1, 0, 0, 0)`.execute(db),
  );

describe("S2 · GET /api/admin/personas/:id/ficha", () => {
  it("sin sesión responde 401 y una persona no administradora, 403", async () => {
    const id = await idDe(JORGE);
    expect((await get(`/api/admin/personas/${id}/ficha`)).statusCode).toBe(401);
    const res = await get(`/api/admin/personas/${id}/ficha`, (await sesionDe(app, LUCIA)).cookie);
    expect(res.statusCode).toBe(403);
    expect(res.json()).toEqual({ error: "Solo las personas administradoras pueden hacer esto." });
    expect(res.body).not.toContain(JORGE);
  });

  it("una persona que solo administra una aplicación, sin ser administradora general, recibe 403", async () => {
    const id = await idDe(JORGE);
    await fijarPermisos(LUCIA, ID_EXPEDIENTES, { esusuarioadministrador: "Sí" });
    await ponerPersona(LUCIA, { esadministrador: "No" });
    const res = await get(`/api/admin/personas/${id}/ficha`, (await sesionDe(app, LUCIA)).cookie);
    expect(res.statusCode).toBe(403);
    expect(res.json()).toEqual({ error: "Solo las personas administradoras pueden hacer esto." });
    expect(res.body).not.toContain(JORGE);
  });

  it.each(["abc", "0", "-3", "1.5"])("con el identificador %s responde 400", async (id) => {
    const { cookie } = await sesionDe(app, MARTA);
    const res = await get(`/api/admin/personas/${id}/ficha`, cookie);
    expect(res.statusCode).toBe(400);
    expect(res.json()).toEqual({ error: "Identificador no válido." });
  });

  it("con una persona que no existe responde 404", async () => {
    const { cookie } = await sesionDe(app, MARTA);
    const res = await get("/api/admin/personas/999999/ficha", cookie);
    expect(res.statusCode).toBe(404);
    expect(res.json()).toEqual({ error: "La persona no existe." });
  });

  it("devuelve exactamente los datos de una persona activa, sin caché y sin secretos", async () => {
    const res = await ficha(LUCIA);
    expect(res.statusCode).toBe(200);
    expect(res.headers["cache-control"]).toBe("no-store");
    const cuerpo = res.json();
    expect(Object.keys(cuerpo).sort()).toEqual(CLAVES_FICHA);
    expect(cuerpo).toEqual({
      nombre: "Persona Prueba25",
      correo: LUCIA,
      matricula: "M-0001",
      telefono: "900 000 001",
      movil: "600 000 001",
      usuarioRed: "uprueba25",
      administrador: false,
      activado: true,
      fechaAlta: "2029-05-03",
      fechaBaja: null,
      fechaBloqueo: null,
      responsable: "Persona Prueba01",
    });
    expect(res.body).not.toContain(SECRETO);
  });

  it("muestra a una persona desactivada, con sus fechas de baja y de bloqueo", async () => {
    await ponerPersona(JORGE, {
      activado: 0,
      fechabaja: "2029-06-01 00:00:00",
      fechabloqueo: "2029-06-02 09:00:00",
    });
    const res = await ficha(JORGE);
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({
      activado: false,
      administrador: false,
      fechaBaja: "2029-06-01",
      fechaBloqueo: "2029-06-02",
    });
  });

  it("«activado» coincide con la lista de personas en cada combinación de activación, bloqueo y baja", async () => {
    const fecha = new Date("2029-05-03T08:15:00Z");
    const { cookie } = await sesionDe(app, MARTA);
    for (const [activado, fechabloqueo, fechabaja] of [
      [-1, null, null],
      [-1, fecha, null],
      [0, fecha, null],
      [0, null, null],
      [-1, null, fecha],
      [-1, fecha, fecha],
    ] as const) {
      await ponerPersona(LUCIA, { activado, fechabloqueo, fechabaja });
      const delaFicha = (await ficha(LUCIA)).json().activado;
      const lista = (await get("/api/personas", cookie)).json().personas as {
        email: string;
        activa: boolean;
      }[];
      const delaLista = lista.find((p) => p.email === LUCIA)?.activa;
      expect(delaFicha, `${activado} ${fechabloqueo} ${fechabaja}`).toBe(delaLista);
    }
  });

  it("muestra a una persona administradora, también a otra distinta de quien la pide", async () => {
    const res = await ficha(IVAN, MARTA);
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ administrador: true, activado: true, correo: IVAN });
    expect(Object.keys(res.json()).sort()).toEqual(CLAVES_FICHA);
  });

  it("los valores vacíos o solo con espacios llegan como null", async () => {
    await ponerPersona(LUCIA, { matricula: "   ", telefono: "", movil: null });
    expect(await ficha(LUCIA).then((r) => r.json())).toMatchObject({
      matricula: null,
      telefono: null,
      movil: null,
    });
  });

  it("con el correo repetido en el legacy responde 409 con el mensaje de siempre", async () => {
    await insertarLegacy(LUCIA.toUpperCase());
    const res = await ficha(LUCIA);
    expect(res.statusCode).toBe(409);
    expect(res.json()).toEqual({ error: CORREO_REPETIDO });
    expect(CORREO_REPETIDO).toMatch(/^El Access tiene ese correo repetido/);
    expect(CORREO_REPETIDO).not.toContain("legacy");
  });

  it("sin fila en el legacy devuelve solo lo de la cuenta, como persona no activada", async () => {
    await conBd((db) =>
      sql`DELETE FROM lanzadera_legacy.tbusuariosaplicaciones WHERE correousuario = ${ELENA}`.execute(
        db,
      ),
    );
    const res = await ficha(ELENA);
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({
      nombre: "Persona Prueba27",
      correo: ELENA,
      matricula: null,
      telefono: null,
      movil: null,
      usuarioRed: null,
      administrador: false,
      activado: false,
      fechaAlta: null,
      fechaBaja: null,
      fechaBloqueo: null,
      responsable: null,
    });
  });

  it("solo lee: no cambia nada en ninguna tabla", async () => {
    const antes = await foto();
    await ficha(LUCIA);
    await ficha(IVAN);
    const { cookie } = await sesionDe(app, MARTA);
    await get("/api/admin/personas/999999/ficha", cookie);
    // El inicio de sesión sí escribe (sesiones y entradas): se compara solo lo que la ficha podría tocar.
    expect(await foto()).toEqual(antes);
  });

  it("el registro no lleva nombres, correos ni teléfonos", async () => {
    const { lineas, logger } = registroEnMemoria("DEBUG");
    await app.close();
    app = await crearApp(undefined, undefined, undefined, undefined, undefined, logger);
    await ficha(LUCIA);
    await perfil(LUCIA);
    const texto = lineas.join("\n");
    for (const dato of ["Persona Prueba25", LUCIA, "900 000 001", "600 000 001", "M-0001", SECRETO])
      expect(texto).not.toContain(dato);
  });
});

describe("S4 · el responsable", () => {
  const responsable = async () => (await ficha(LUCIA)).json().responsable;

  it("se resuelve por el usuario de red, sin distinguir mayúsculas", async () => {
    await ponerPersona(LUCIA, { jefedelusuario: "UPrueba01" });
    expect(await responsable()).toBe("Persona Prueba01");
  });

  it("sin valor guardado no hay responsable", async () => {
    await ponerPersona(LUCIA, { jefedelusuario: null });
    expect(await responsable()).toBeNull();
    await ponerPersona(LUCIA, { jefedelusuario: "  " });
    expect(await responsable()).toBeNull();
  });

  it("si no se resuelve y lo guardado es un nombre, se muestra", async () => {
    await ponerPersona(LUCIA, { jefedelusuario: "Persona Ejemplo Responsable" });
    expect(await responsable()).toBe("Persona Ejemplo Responsable");
  });

  it("si no se resuelve y lo guardado no es un nombre, no se muestra ni falla", async () => {
    for (const valor of ["uinexistente9", "u123456", "uprueba@ejemplo.invalid", "123 456"]) {
      await ponerPersona(LUCIA, { jefedelusuario: valor });
      const res = await ficha(LUCIA);
      expect(res.statusCode, valor).toBe(200);
      expect(res.json().responsable, valor).toBeNull();
    }
  });

  it("con el usuario de red repetido no se sabe cuál es y se trata como no resuelto", async () => {
    await insertarLegacy(`otra-${LUCIA}`, "uprueba01");
    const res = await ficha(LUCIA);
    expect(res.statusCode).toBe(200);
    expect(res.json().responsable).toBeNull();
  });
});

describe("S3 · GET /api/perfil", () => {
  it("sin sesión responde 401", async () => {
    const res = await get("/api/perfil");
    expect(res.statusCode).toBe(401);
    expect(res.json()).toEqual({ error: "Sesión no iniciada." });
  });

  it("devuelve los datos de quien lo pide y sus permisos por aplicación, sin caché ni secretos", async () => {
    const res = await perfil(LUCIA);
    expect(res.statusCode).toBe(200);
    expect(res.headers["cache-control"]).toBe("no-store");
    const cuerpo = res.json();
    expect(Object.keys(cuerpo).sort()).toEqual([...CLAVES_FICHA, "aplicaciones"].sort());
    expect(cuerpo).toMatchObject({
      nombre: "Persona Prueba25",
      correo: LUCIA,
      matricula: "M-0001",
      administrador: false,
      activado: true,
      responsable: "Persona Prueba01",
    });
    const apps = cuerpo.aplicaciones as { clave: string; nombre: string; permisos: unknown }[];
    expect(apps.length).toBeGreaterThan(0);
    for (const a of apps) expect(Object.keys(a).sort()).toEqual(["clave", "nombre", "permisos"]);
    const expedientes = apps.find((a) => a.clave === "expedientes");
    expect(Object.keys(expedientes?.permisos as object).sort()).toEqual(CLAVES_PERMISOS);
    expect(expedientes?.permisos).toMatchObject({
      EsUsuarioTecnico: true,
      EsUsuarioCalidad: false,
    });
    // Sin acceso a Seguridad: no hay fila de permisos.
    expect(apps.find((a) => a.clave === "seguridad")?.permisos).toBeNull();
    expect(res.body).not.toContain(SECRETO);
  });

  it("no hay forma de pedir los datos de otra persona", async () => {
    const { cookie } = await sesionDe(app, LUCIA);
    const otra = await idDe(MARTA);
    for (const url of [
      `/api/perfil?id=${otra}`,
      `/api/perfil?correo=${MARTA}`,
      `/api/perfil?personaId=${otra}`,
    ]) {
      const res = await get(url, cookie);
      expect(res.statusCode, url).toBe(200);
      expect(res.json().correo, url).toBe(LUCIA);
    }
    expect((await get(`/api/perfil/${otra}`, cookie)).statusCode).toBe(404);
  });

  it("una persona administradora ve su propio perfil como administradora", async () => {
    const res = await perfil(MARTA);
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ administrador: true, correo: MARTA });
  });

  it("viendo o actuando como otra persona muestra a esa persona, y al salir vuelve la propia", async () => {
    const { cookie } = await sesionDe(app, MARTA);
    const sujetoId = await idDe(LUCIA);
    const inicio = await app.inject({
      method: "POST",
      url: "/api/suplantacion",
      headers: { cookie },
      payload: { sujetoId, motivo: "Comprobar su perfil", minutos: 15 },
    });
    expect(inicio.statusCode).toBe(201);
    const viendo = await get("/api/perfil", cookie);
    expect(viendo.json()).toMatchObject({ correo: LUCIA, administrador: false });

    const actuando = await app.inject({
      method: "POST",
      url: "/api/suplantacion/actuar",
      headers: { cookie },
      payload: { motivo: "Reproducir lo que ve" },
    });
    expect(actuando.statusCode).toBe(200);
    expect((await get("/api/perfil", cookie)).json()).toMatchObject({ correo: LUCIA });

    const salida = await app.inject({
      method: "POST",
      url: "/api/suplantacion/salir",
      headers: { cookie },
    });
    expect(salida.statusCode).toBe(200);
    expect((await get("/api/perfil", cookie)).json()).toMatchObject({
      correo: MARTA,
      administrador: true,
    });
  });

  it("solo lee: no cambia nada en ninguna tabla", async () => {
    await fijarPermisos(LUCIA, ID_EXPEDIENTES, { esusuariocalidad: "Sí" });
    const antes = await foto();
    await perfil(LUCIA);
    expect(await foto()).toEqual(antes);
  });
});
