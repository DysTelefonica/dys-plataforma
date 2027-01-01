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
  JORGE,
  LUCIA,
  limpiarSuplantaciones,
  MARTA,
  ponerPersona,
  registroEnMemoria,
  sesionDe,
  vaciarLegacy,
} from "./helpers.js";
import { CONTRASENA, crearAppConTokens } from "./tokens-ayudas.js";

const LISTA = "/api/admin/personas-sin-cuenta";
const SECRETO = "secreto-que-no-sale-1a2b3c";
const FECHA = "2029-06-01 09:00:00";
const SOLO_ADMIN = { error: "Solo las personas administradoras pueden hacer esto." };

let app: FastifyInstance;
beforeEach(async () => {
  await limpiarSuplantaciones();
  await vaciarLegacy();
  app = await crearApp();
});
afterEach(async () => {
  await vaciarLegacy();
  await app.close();
});

/** Una fila de Access sin cuenta en la web, con contraseñas que nunca deben salir; devuelve su `id`. */
const ponerEnAccess = (correo: string, cambios: Record<string, string | number | null> = {}) =>
  conBd(async (db) => {
    const fila = { correousuario: correo, activado: -1, password: SECRETO, ...cambios };
    const { rows } = await sql<{ id: number }>`
      INSERT INTO lanzadera_legacy.tbusuariosaplicaciones
        (passincialplana, ${sql.join(Object.keys(fila).map((c) => sql.ref(c)))})
      VALUES (${SECRETO}, ${sql.join(Object.values(fila))}) RETURNING id`.execute(db);
    return rows[0]?.id ?? 0;
  });
const get = async (url: string, quien = MARTA) =>
  app.inject({ url, headers: await sesionDe(app, quien) });
const lista = async () => (await get(LISTA)).json().personas;

describe("GET /api/admin/personas-sin-cuenta", () => {
  it("lista a quienes están en Access sin cuenta, en cualquier estado, y a nadie más", async () => {
    const activa = await ponerEnAccess("p1@ejemplo.invalid", { nombre: "Persona A" });
    const apagada = await ponerEnAccess("p2@ejemplo.invalid", { nombre: "Persona B", activado: 0 });
    const baja = await ponerEnAccess("p3@ejemplo.invalid", {
      nombre: "Persona C",
      fechabaja: FECHA,
    });
    const bloqueada = await ponerEnAccess("p4@ejemplo.invalid", {
      nombre: "Persona D",
      fechabloqueo: FECHA,
    });
    const administra = await ponerEnAccess("p5@ejemplo.invalid", {
      nombre: "Persona E",
      esadministrador: "Sí",
    });
    const res = await get(LISTA);
    expect(res.statusCode).toBe(200);
    expect(res.headers["cache-control"]).toBe("no-store");
    // La igualdad exacta comprueba también que no viaja ninguna otra columna.
    expect(res.json()).toEqual({
      personas: [
        [activa, "A", "p1", false, true],
        [apagada, "B", "p2", false, false],
        [baja, "C", "p3", false, false],
        [bloqueada, "D", "p4", false, false],
        [administra, "E", "p5", true, true],
      ].map(([id, letra, correo, esAdmin, activa]) => ({
        id,
        nombre: `Persona ${letra}`,
        email: `${correo}@ejemplo.invalid`,
        esAdmin,
        activa,
      })),
    });
    expect(res.body).not.toContain(SECRETO);
  });

  it("no repite a quien tiene cuenta aunque su correo cambie en mayúsculas o espacios", async () => {
    await ponerPersona(LUCIA, { correousuario: ` ${LUCIA.toUpperCase()} ` });
    await ponerEnAccess(JORGE.toUpperCase());
    expect(await lista()).toEqual([]);
  });

  it("un correo repetido sin cuenta sale una vez, como no activo, y su ficha dice por qué", async () => {
    const id = await ponerEnAccess("doble@ejemplo.invalid", { nombre: "Persona Doble" });
    await ponerEnAccess(" DOBLE@ejemplo.invalid", { nombre: "Persona Doble" });
    expect(await lista()).toEqual([
      {
        id,
        nombre: "Persona Doble",
        email: "doble@ejemplo.invalid",
        esAdmin: false,
        activa: false,
      },
    ]);
    const ficha = await get(`${LISTA}/${id}/ficha`);
    expect(ficha.statusCode).toBe(409);
    expect(ficha.json()).toEqual({ error: CORREO_REPETIDO });
  });

  it("las filas sin correo, sin nombre o con el nombre repetido se ven todas", async () => {
    await ponerEnAccess("", { nombre: null });
    await ponerEnAccess("  ", { nombre: "Persona Igual" });
    await ponerEnAccess("igual@ejemplo.invalid", { nombre: "Persona Igual" });
    await ponerEnAccess("solo-correo@ejemplo.invalid", { nombre: "  " });
    const vistas = (await lista()).map((p: { nombre: string; email: string }) => [
      p.nombre,
      p.email,
    ]);
    expect(vistas).toEqual([
      ["Persona Igual", ""],
      ["Persona Igual", "igual@ejemplo.invalid"],
      ["Sin nombre", ""],
      ["solo-correo@ejemplo.invalid", "solo-correo@ejemplo.invalid"],
    ]);
  });

  it("no cambia /api/personas, que también se da por token, ni ofrece a estas personas en «Ver como»", async () => {
    await ponerEnAccess("p1@ejemplo.invalid");
    const { personas } = (await get("/api/personas")).json();
    expect(personas).toHaveLength(5);
    expect(JSON.stringify(personas)).not.toContain("p1@ejemplo.invalid");
  });
});

it("con un token personal se rechazan la lista y la ficha, también con el de una administradora global", async () => {
  await app.close();
  app = await crearAppConTokens([MARTA]);
  const id = await ponerEnAccess("p1@ejemplo.invalid", { nombre: "Persona A" });
  expect((await get(LISTA)).statusCode).toBe(200);
  const creado = await app.inject({
    method: "POST",
    url: "/api/tokens",
    headers: await sesionDe(app, MARTA),
    payload: {
      nombre: "Asistente",
      dias: 90,
      ambitos: ["personas.datos:leer"],
      contrasena: CONTRASENA(MARTA),
    },
  });
  expect(creado.statusCode, creado.body).toBe(201);
  const headers = { authorization: `Bearer ${creado.json().valor}` };
  for (const url of [LISTA, `${LISTA}/${id}/ficha`]) {
    const res = await app.inject({ url, headers });
    expect([res.statusCode, res.json().codigo], url).toEqual([403, "token_no_admitido"]);
    expect(res.body).not.toContain("Persona A");
  }
});

describe("GET /api/admin/personas-sin-cuenta/:id/ficha", () => {
  it("devuelve los mismos datos que la ficha de las demás, sin contraseñas", async () => {
    await ponerPersona(MARTA, { usuariored: "uprueba01" });
    const id = await ponerEnAccess("p1@ejemplo.invalid", {
      nombre: "Persona A",
      matricula: "M-0001",
      telefono: "900 000 001",
      movil: "",
      usuariored: "uprueba25",
      esadministrador: "Sí",
      activado: 0,
      fechaalta: "2029-05-03 08:15:00",
      fechabaja: FECHA,
      jefedelusuario: "uprueba01",
    });
    const res = await get(`${LISTA}/${id}/ficha`);
    expect(res.statusCode).toBe(200);
    expect(res.headers["cache-control"]).toBe("no-store");
    expect(res.json()).toEqual({
      nombre: "Persona A",
      correo: "p1@ejemplo.invalid",
      matricula: "M-0001",
      telefono: "900 000 001",
      movil: null,
      usuarioRed: "uprueba25",
      administrador: true,
      activado: false,
      nuncaCaduca: false,
      fechaAlta: "2029-05-03",
      fechaBaja: "2029-06-01",
      fechaBloqueo: null,
      responsable: "Persona Prueba01",
    });
  });

  it("una fila sin correo ni nombre tiene ficha", async () => {
    const id = await ponerEnAccess("");
    const res = await get(`${LISTA}/${id}/ficha`);
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ nombre: null, correo: "", activado: true });
  });

  it("no da la de quien ya tiene cuenta ni la de un identificador que no existe o no vale", async () => {
    const conCuenta = await conBd(async (db) => {
      const { rows } = await sql<{ id: number }>`
        SELECT id FROM lanzadera_legacy.tbusuariosaplicaciones WHERE correousuario = ${LUCIA}`.execute(
        db,
      );
      return rows[0]?.id;
    });
    for (const [id, estado] of [
      [conCuenta, 404],
      ["-3", 404],
      ["abc", 400],
      ["1.5", 400],
      ["99999999999", 400],
    ]) {
      expect((await get(`${LISTA}/${id}/ficha`)).statusCode, String(id)).toBe(estado);
    }
  });
});

describe("quién puede verlas", () => {
  it("401 sin sesión y 403 a una persona corriente y a quien solo administra una aplicación", async () => {
    const id = await ponerEnAccess("p1@ejemplo.invalid");
    const expedientes = APLICACIONES_LEGACY.find((a) => a.clave === "expedientes");
    await fijarPermisos(ELENA, expedientes?.idaplicacion ?? 0, { esusuarioadministrador: "Sí" });
    for (const url of [LISTA, `${LISTA}/${id}/ficha`]) {
      expect((await app.inject({ url })).statusCode).toBe(401);
      for (const quien of [LUCIA, ELENA]) {
        const res = await get(url, quien);
        expect(res.statusCode).toBe(403);
        expect(res.json()).toEqual(SOLO_ADMIN);
      }
    }
  });

  it("en «Ver como» responde igual que la lista de personas, también a la persona vista", async () => {
    const headers = await sesionDe(app, MARTA);
    const sujeto = await conBd((db) =>
      db.selectFrom("usuarios").select("id").where("email", "=", LUCIA).executeTakeFirstOrThrow(),
    );
    const inicio = await app.inject({
      method: "POST",
      url: "/api/suplantacion",
      headers,
      payload: { sujetoId: sujeto.id, motivo: "Comprobar la lista", minutos: 15 },
    });
    expect(inicio.statusCode).toBe(201);
    const deSiempre = (await app.inject({ url: "/api/personas", headers })).statusCode;
    expect((await app.inject({ url: LISTA, headers })).statusCode).toBe(deSiempre);
    expect((await get(LISTA, LUCIA)).statusCode).toBe(403);
  });

  it("el registro no lleva datos de las personas", async () => {
    const id = await ponerEnAccess("p1@ejemplo.invalid", { nombre: "Persona A" });
    const { lineas, logger } = registroEnMemoria("DEBUG");
    await app.close();
    app = await crearApp(undefined, undefined, undefined, undefined, undefined, logger);
    await get(LISTA);
    await get(`${LISTA}/${id}/ficha`);
    const texto = lineas.join("\n");
    expect(texto).toContain("personas-sin-cuenta");
    for (const dato of ["p1@ejemplo.invalid", "Persona A", SECRETO])
      expect(texto).not.toContain(dato);
  });
});
