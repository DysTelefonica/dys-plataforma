import type { FastifyInstance } from "fastify";
import { sql } from "kysely";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { sembrar } from "../src/server/seed-datos.js";
import { CLAVES_ENTIDAD, type ListaEntidad, listaEntidadSchema } from "../src/shared/entidades.js";
import { CONSULTA, crearApp, limpiarEstado, MARTA, sesionDe, TRAMITADORA } from "./helpers.js";
import { type BdTemporal, crearBd } from "./pg.js";

let bd: BdTemporal;
let app: FastifyInstance;
let cookie: { cookie: string };

beforeAll(async () => {
  bd = await crearBd();
  await sembrar(bd.db);
  await sql`INSERT INTO expedientes_legacy.tbsuministradores (idsuministrador, nombre, cif, descripcion)
    VALUES (9001, 'Zzfix Ingeniería', 'B99900001', 'Empresa de prueba'),
           (9002, 'Otra zzfix', 'B99900002', NULL),
           (9003, 'Sin coincidencia', 'ZZCIF0003', NULL)`.execute(bd.db);
  await sql`INSERT INTO expedientes_legacy.tbracs (idrac, rac, correo)
    VALUES (9001, 'Zzfix Rac', 'rac.zz@ejemplo.invalid')`.execute(bd.db);
  await sql`INSERT INTO expedientes_legacy.tbejercitos (idejercito, ejercito, descripcion)
    VALUES (9001, 'ZZFIX ÉJERCITO', 'Desc zz'), (9002, 'aazz en minúsculas', NULL)`.execute(bd.db);
});
afterAll(async () => {
  await bd.cerrar();
});
beforeEach(async () => {
  await limpiarEstado(bd.db);
  app = await crearApp(bd);
  cookie = await sesionDe(app, TRAMITADORA);
});
afterEach(async () => {
  await app.close();
});

async function lista(url: string): Promise<ListaEntidad> {
  const res = await app.inject({ method: "GET", url, headers: cookie });
  expect(res.statusCode).toBe(200);
  return listaEntidadSchema.parse(res.json());
}

describe("GET /api/entidades/:clave", () => {
  it("sin sesión responde 401", async () => {
    const res = await app.inject({ method: "GET", url: "/api/entidades/comerciales" });
    expect(res.statusCode).toBe(401);
  });

  it("como en el legacy (EsAdministrador), un técnico no lo ve", async () => {
    const res = await app.inject({
      method: "GET",
      url: "/api/entidades/comerciales",
      headers: await sesionDe(app, CONSULTA),
    });
    expect(res.statusCode).toBe(403);
    expect(res.json()).toEqual({
      error: "Solo las personas tramitadoras pueden consultar las entidades.",
    });
  });

  it("una administradora de plataforma en «Ver como» de un técnico recibe 403", async () => {
    const admin = await sesionDe(app, MARTA);
    const { id } = await bd.db
      .selectFrom("expedientes.usuarios")
      .select("id")
      .where("email", "=", CONSULTA)
      .executeTakeFirstOrThrow();
    const inicio = await app.inject({
      method: "POST",
      url: "/api/suplantacion",
      headers: admin,
      payload: { sujetoId: id, motivo: "Revisar lo que ve en entidades", minutos: 30 },
    });
    expect(inicio.statusCode).toBe(201);
    const res = await app.inject({
      method: "GET",
      url: "/api/entidades/comerciales",
      headers: admin,
    });
    expect(res.statusCode).toBe(403);
  });

  it.each(CLAVES_ENTIDAD)("lista el catálogo %s sembrado", async (clave) => {
    const { clave: devuelta, filas } = await lista(`/api/entidades/${clave}`);
    expect(devuelta).toBe(clave);
    expect(filas.length).toBeGreaterThan(0);
  });

  it("ordena por nombre sin distinguir mayúsculas", async () => {
    const { filas } = await lista("/api/entidades/ejercitos");
    expect(filas[0]).toEqual({ id: 9002, nombre: "aazz en minúsculas", descripcion: null });
    expect(filas.at(-1)?.id).toBe(9001);
  });

  it("un catálogo desconocido responde 404", async () => {
    const res = await app.inject({
      method: "GET",
      url: "/api/entidades/usuarios",
      headers: cookie,
    });
    expect(res.statusCode).toBe(404);
    expect(res.json()).toEqual({ error: "Catálogo desconocido." });
  });

  it("un parámetro no previsto responde 400", async () => {
    const res = await app.inject({
      method: "GET",
      url: "/api/entidades/comerciales?orden=x",
      headers: cookie,
    });
    expect(res.statusCode).toBe(400);
    expect(res.json()).toEqual({ error: "Parámetros no válidos: consulta." });
  });

  it("filtra por nombre que contiene el texto, sin distinguir mayúsculas ni tildes", async () => {
    const { filas } = await lista("/api/entidades/ejercitos?q=zzfix%20ejercito");
    expect(filas).toEqual([{ id: 9001, nombre: "ZZFIX ÉJERCITO", descripcion: "Desc zz" }]);
  });

  it("en Empresas filtra por nombre o CIF y devuelve el CIF", async () => {
    const porNombre = await lista("/api/entidades/empresas?q=ZZFIX");
    expect(porNombre.filas).toEqual([
      { id: 9002, nombre: "Otra zzfix", descripcion: null, cif: "B99900002" },
      { id: 9001, nombre: "Zzfix Ingeniería", descripcion: "Empresa de prueba", cif: "B99900001" },
    ]);
    const porCif = await lista("/api/entidades/empresas?q=zzcif");
    expect(porCif.filas.map((f) => f.id)).toEqual([9003]);
  });

  it("en RAC devuelve el correo", async () => {
    const { filas } = await lista("/api/entidades/racs?q=zzfix");
    expect(filas).toEqual([
      { id: 9001, nombre: "Zzfix Rac", descripcion: null, correo: "rac.zz@ejemplo.invalid" },
    ]);
  });

  it("sin coincidencias devuelve una lista vacía", async () => {
    expect((await lista("/api/entidades/cpv?q=no-existe-zz")).filas).toEqual([]);
  });

  it("Empresas es de solo lectura (aún no acepta escrituras)", async () => {
    const res = await app.inject({
      method: "POST",
      url: "/api/entidades/empresas",
      headers: { ...cookie, "content-type": "application/json" },
      payload: { nombre: "Nuevo" },
    });
    expect(res.statusCode).toBe(404);
    const { count } = await sql<{ count: string }>`
      SELECT count(*) FROM expedientes_legacy.tbsuministradores WHERE nombre = 'Nuevo'`
      .execute(bd.db)
      .then((r) => r.rows[0] ?? { count: "?" });
    expect(count).toBe("0");
  });

  it("una administradora de plataforma con perfil Responsable sí lo ve", async () => {
    const res = await app.inject({
      method: "GET",
      url: "/api/entidades/comerciales",
      headers: await sesionDe(app, MARTA),
    });
    expect(res.statusCode).toBe(200);
  });

  it("a un técnico se le niega antes de validar el catálogo o los parámetros", async () => {
    const h = await sesionDe(app, CONSULTA);
    for (const url of ["/api/entidades/noexiste", "/api/entidades/comerciales?x=1"]) {
      const res = await app.inject({ method: "GET", url, headers: h });
      expect(res.statusCode, url).toBe(403);
      expect(res.json()).toEqual({
        error: "Solo las personas tramitadoras pueden consultar las entidades.",
      });
    }
  });

  it("los perfiles Tramitación y Responsable sin es_admin lo ven", async () => {
    const filas = await bd.db
      .selectFrom("expedientes.usuarios")
      .select(["email", "perfil", "es_admin"])
      .execute();
    for (const perfil of ["Tramitación", "Responsable"]) {
      const usuario = filas.find((f) => f.perfil === perfil && !f.es_admin);
      expect(usuario, perfil).toBeTruthy();
      const res = await app.inject({
        method: "GET",
        url: "/api/entidades/cpv",
        headers: await sesionDe(app, usuario?.email as string),
      });
      expect(res.statusCode, perfil).toBe(200);
    }
  });

  it("en «Ver como» de una tramitadora, la administradora sí lo ve", async () => {
    const admin = await sesionDe(app, MARTA);
    const { id } = await bd.db
      .selectFrom("expedientes.usuarios")
      .select("id")
      .where("email", "=", TRAMITADORA)
      .executeTakeFirstOrThrow();
    const inicio = await app.inject({
      method: "POST",
      url: "/api/suplantacion",
      headers: admin,
      payload: { sujetoId: id, motivo: "Revisar lo que ve en entidades", minutos: 30 },
    });
    expect(inicio.statusCode).toBe(201);
    const res = await app.inject({
      method: "GET",
      url: "/api/entidades/comerciales",
      headers: admin,
    });
    expect(res.statusCode).toBe(200);
  });
});
