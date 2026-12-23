import type { FastifyInstance, FastifyPluginAsync } from "fastify";
import { sql } from "kysely";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import {
  ID_LANZADERA_BASE,
  sembrarUsuarios,
  USUARIOS,
} from "../src/server/identidad/provisional/seed-usuarios.js";
import { crearMigratorReplica } from "../src/server/migrator.js";
import { PASSWORD_PRUEBAS } from "./contrasena-pruebas.js";
import { crearApp, limpiarEstado, MARTA, sesionDe, TRAMITADORA } from "./helpers.js";
import { type BdTemporal, crearBd } from "./pg.js";

let bd: BdTemporal;
let app: FastifyInstance;

/** Ruta solo de pruebas: devuelve lo que el resto de la aplicación ve del puerto. */
const rutaIdentidad: FastifyPluginAsync = async (instancia) => {
  instancia.get("/api/pruebas/identidad", async (request) => ({ identidad: request.identidad }));
};

beforeAll(async () => {
  bd = await crearBd();
});
afterAll(async () => {
  await bd.cerrar();
});
beforeEach(async () => {
  await limpiarEstado(bd.db);
  app = await crearApp(bd, { plugins: [rutaIdentidad] });
});
afterEach(async () => {
  await app.close();
});

const identidad = async (email: string) => {
  const headers = await sesionDe(app, email);
  return (await app.inject({ method: "GET", url: "/api/pruebas/identidad", headers })).json()
    .identidad;
};

describe("puerto de identidad", () => {
  it("expone usuarioId opaco, nombre, perfil y esAdmin, sin suplantación", async () => {
    expect(await identidad(TRAMITADORA)).toEqual({
      usuarioId: expect.any(String),
      nombre: "Persona Prueba06",
      perfil: "Tramitación",
      esAdmin: false,
      idLanzadera: expect.any(Number),
      usuarioRed: "persona.prueba06",
    });
  });

  it("todo usuario sembrado tiene mapeo a la Lanzadera: id en el rango reservado y usuario de red único", async () => {
    const filas = await bd.db
      .selectFrom("expedientes.usuarios")
      .select(["email", "id_lanzadera", "usuario_red"])
      .execute();
    expect(filas).toHaveLength(USUARIOS.length);
    // La regla de la semilla es la lista de ejemplo, no el correo guardado (SEED_* puede sustituirlo).
    const esperado = (nombre: string) => {
      const i = USUARIOS.findIndex((u) => u.nombre === nombre);
      return { id: ID_LANZADERA_BASE + i + 1, red: (USUARIOS[i]?.email ?? "").split("@")[0] };
    };
    const nombres = new Map(
      (await bd.db.selectFrom("expedientes.usuarios").select(["email", "nombre"]).execute()).map(
        (u) => [u.email, u.nombre],
      ),
    );
    for (const f of filas) {
      const e = esperado(nombres.get(f.email) ?? "");
      expect(f.id_lanzadera).toBe(e.id);
      expect(f.usuario_red).toBe(e.red);
    }
    expect(new Set(filas.map((f) => f.id_lanzadera)).size).toBe(filas.length);
    expect(new Set(filas.map((f) => f.usuario_red)).size).toBe(filas.length);
  });

  it("sembrar no falla si las filas existen en otro orden o ya las rellenó 0009", async () => {
    const otra = await crearBd(false);
    try {
      const migrator = crearMigratorReplica(otra.db);
      await migrator.migrateTo("0006_catalogo_funciones");
      // Alta en orden inverso: el relleno de 0009 asigna ids y usuarios de red cruzados con los de la semilla.
      for (const u of [...USUARIOS].reverse()) {
        await sql`INSERT INTO expedientes.usuarios (email, nombre, cargo, perfil, es_admin, password_hash)
          VALUES (${u.email}, ${u.nombre}, ${u.cargo}, ${u.perfil}, ${u.esAdmin}, 'x')`.execute(
          otra.db,
        );
      }
      expect((await migrator.migrateToLatest()).error).toBeUndefined();
      await expect(
        sembrarUsuarios(otra.db, PASSWORD_PRUEBAS, PASSWORD_PRUEBAS),
      ).resolves.toBeUndefined();
      const filas = await otra.db
        .selectFrom("expedientes.usuarios")
        .select(["email", "id_lanzadera", "usuario_red"])
        .execute();
      expect(filas).toHaveLength(USUARIOS.length);
      const porCorreo = new Map(filas.map((f) => [f.email, f]));
      USUARIOS.forEach((u, i) => {
        expect(porCorreo.get(u.email)).toMatchObject({
          id_lanzadera: ID_LANZADERA_BASE + i + 1,
          usuario_red: u.email.split("@")[0],
        });
      });
    } finally {
      await otra.cerrar();
    }
  }, 60_000);

  it("el sujeto de una suplantación aporta su idLanzadera y su usuarioRed, no los del actor", async () => {
    const headers = await sesionDe(app, MARTA);
    const sujeto = await bd.db
      .selectFrom("expedientes.usuarios")
      .select(["id", "id_lanzadera"])
      .where("email", "=", TRAMITADORA)
      .executeTakeFirstOrThrow();
    const res = await app.inject({
      method: "POST",
      url: "/api/suplantacion",
      headers,
      payload: { sujetoId: sujeto.id, motivo: "Incidencia: no ve su expediente", minutos: 30 },
    });
    expect(res.statusCode).toBe(201);
    const { identidad: visto } = (
      await app.inject({ method: "GET", url: "/api/pruebas/identidad", headers })
    ).json();
    expect(visto).toMatchObject({
      nombre: "Persona Prueba06",
      idLanzadera: sujeto.id_lanzadera,
      usuarioRed: "persona.prueba06",
    });
  });

  it("una persona administradora lo es también para el puerto", async () => {
    expect(await identidad(MARTA)).toMatchObject({ nombre: "Persona Prueba01", esAdmin: true });
  });

  it("sin sesión no hay identidad: la petición ni llega a la ruta", async () => {
    const res = await app.inject({ method: "GET", url: "/api/pruebas/identidad" });
    expect(res.statusCode).toBe(401);
  });
});
