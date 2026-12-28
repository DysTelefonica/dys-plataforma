import { readFileSync } from "node:fs";
import type { FastifyInstance } from "fastify";
import { sql } from "kysely";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { crearLanzadera, permisos } from "../scripts/cert/pases.js";
import { sembrar } from "../src/server/seed-datos.js";
import { condicionTarea } from "../src/server/tareas.js";
import { crearApp, limpiarEstado, sesionDe, TRAMITADORA } from "./helpers.js";
import { type BdTemporal, crearBd } from "./pg.js";

/* GET /api/resumen: los totales de las listas de «Mis tareas», para la portada de la Lanzadera. */

const lanzadera = crearLanzadera();
let bd: BdTemporal;
let app: FastifyInstance;
let ahora: Date;

const DETALLE = "Las listas son las del departamento, no las de cada persona.";
const ADMIN = { permisos: permisos("EsUsuarioAdministrador") };

beforeAll(async () => {
  bd = await crearBd();
  await sembrar(bd.db);
});
afterAll(async () => {
  await bd.cerrar();
});
beforeEach(async () => {
  await limpiarEstado(bd.db);
  await bd.db
    .deleteFrom("expedientes.usuarios")
    .where((eb) => eb.or([eb("id_lanzadera", "<", 900_000), eb("email", "like", "%@pase.invalid")]))
    .execute();
  ahora = new Date("2026-12-14T10:00:00Z");
  app = await crearApp(bd, {
    ahora: () => ahora,
    lanzadera: { jwks: lanzadera.jwks, suplantacionPermitida: true },
  });
});
afterEach(async () => {
  await app.close();
});

/** Un pase válido para el reloj de la prueba, que no es el real. */
const pase = (cambios: Record<string, unknown> = {}) => {
  const iat = Math.floor(ahora.getTime() / 1000);
  return lanzadera.pase({ iat, exp: iat + 60, ...cambios });
};
const como = (modo: "ver" | "actuar") =>
  pase({
    ...ADMIN,
    suplantacion: { actor_id_lanzadera: "502", actor_nombre: "Admin 502", modo },
  });

const pedir = (
  headers: Record<string, string>,
  url = "/api/resumen",
  method: "GET" | "HEAD" | "POST" = "GET",
) => app.inject({ method, url, headers });

const personas = () =>
  bd.db
    .selectFrom("expedientes.usuarios")
    .select(["id", "email", "id_lanzadera"])
    .orderBy("id")
    .execute();
const filas = async () => ({
  personas: await personas(),
  auditoria: await bd.db.selectFrom("expedientes.auditoria").selectAll().execute(),
  avisos: await bd.db.selectFrom("expedientes.avisos_usuario").selectAll().execute(),
  sesiones: await bd.db.selectFrom("expedientes.sesiones").selectAll().execute(),
});

type Tareas = { tareas: { id: number; recuento: number; urgencia: string }[] };
const tareasDelPanel = async (): Promise<Tareas> => {
  const res = await app.inject({ url: "/api/tareas", headers: pase(ADMIN) });
  expect(res.statusCode).toBe(200);
  return res.json();
};

describe("S1: qué devuelve", () => {
  it("solo totales y una línea de detalle, sin guardarse en ninguna caché", async () => {
    const res = await pedir(pase(ADMIN));
    expect(res.statusCode).toBe(200);
    expect(res.headers["cache-control"]).toBe("no-store");
    expect(res.headers["content-type"]).toMatch(/^application\/json/);
    expect(res.json()).toEqual({ pendientes: 33, urgentes: 13, detalle: DETALLE });
    // Ni nombres, ni números de expediente, ni códigos.
    expect(res.json().detalle).not.toMatch(/\d|EXP-/);
  });

  it("sin pase, 401; con un pase de otra aplicación, 401; sin permiso, 403", async () => {
    expect((await pedir({})).statusCode).toBe(401);
    expect((await pedir(pase({ aud: "condor" }))).statusCode).toBe(401);
    const sinPermiso = await pedir(pase({ permisos: permisos("EsUsuarioCalidadAvisos") }));
    expect([sinPermiso.statusCode, sinPermiso.json()]).toEqual([
      403,
      { error: "No tienes acceso a Expedientes. Pídelo a quien administra la Lanzadera." },
    ]);
  });

  it("también lo ve quien solo consulta", async () => {
    const res = await pedir(pase({ permisos: permisos("EsUsuarioTecnico") }));
    expect([res.statusCode, res.json().pendientes]).toEqual([200, 33]);
  });
});

describe("S2: los mismos números que el panel", () => {
  it("la suma de las cinco listas de /api/tareas y la de las urgentes", async () => {
    const { tareas } = await tareasDelPanel();
    expect(tareas.map((t) => t.id)).toEqual([2, 3, 4, 5, 6]);
    const suma = (lista: typeof tareas) => lista.reduce((s, t) => s + t.recuento, 0);
    const resumen = (await pedir(pase(ADMIN))).json();
    expect(resumen.pendientes).toBe(suma(tareas));
    expect(resumen.urgentes).toBe(suma(tareas.filter((t) => t.urgencia === "urgente")));
  });

  it("un expediente en dos listas cuenta dos veces, como en el panel", async () => {
    const hoy = "2026-12-14";
    // Uno de los de «A punto de recepcionar» pasa también a «En fase de oferta por mucho tiempo»; luego se deja como estaba.
    const elegido = await sql<{ id: number }>`
      SELECT e.idexpediente AS id FROM expedientes_legacy.tbexpedientes e
      WHERE ${condicionTarea(2, hoy)} ORDER BY e.idexpediente LIMIT 1`.execute(bd.db);
    const id = elegido.rows[0]?.id;
    const original = await sql<Record<string, string | null>>`
      SELECT fechaoferta::text, fechaperdida::text, fechadesestimada::text, fechaadjudicacion::text
      FROM expedientes_legacy.tbexpedientes WHERE idexpediente = ${id}`.execute(bd.db);
    const antes = original.rows[0] ?? {};
    try {
      await sql`UPDATE expedientes_legacy.tbexpedientes
        SET fechaoferta = '2026-01-01', fechaperdida = NULL, fechadesestimada = NULL, fechaadjudicacion = NULL
        WHERE idexpediente = ${id}`.execute(bd.db);
      const distintos = await sql<{ n: string }>`
        SELECT count(*) AS n FROM expedientes_legacy.tbexpedientes e
        WHERE ${condicionTarea(2, hoy)} OR ${condicionTarea(3, hoy)} OR ${condicionTarea(4, hoy)}
           OR ${condicionTarea(5, hoy)} OR ${condicionTarea(6, hoy)}`.execute(bd.db);
      const { tareas } = await tareasDelPanel();
      const { pendientes } = (await pedir(pase(ADMIN))).json();
      expect(pendientes).toBe(tareas.reduce((s, t) => s + t.recuento, 0));
      expect(Number(distintos.rows[0]?.n)).toBe(pendientes - 1);
    } finally {
      await sql`UPDATE expedientes_legacy.tbexpedientes
        SET fechaoferta = ${antes.fechaoferta ?? null}, fechaperdida = ${antes.fechaperdida ?? null},
            fechadesestimada = ${antes.fechadesestimada ?? null},
            fechaadjudicacion = ${antes.fechaadjudicacion ?? null}
        WHERE idexpediente = ${id}`.execute(bd.db);
    }
  });

  it("sigue al reloj: otro día, otros números, los del panel", async () => {
    ahora = new Date("2026-12-22T09:00:00Z");
    const { tareas } = await tareasDelPanel();
    const resumen = (await pedir(pase(ADMIN))).json();
    expect(resumen.pendientes).toBe(tareas.reduce((s, t) => s + t.recuento, 0));
    expect(resumen.pendientes).not.toBe(33);
  });

  it("con las listas vacías, ceros", async () => {
    ahora = new Date("2031-01-01T09:00:00Z");
    const { tareas } = await tareasDelPanel();
    const resumen = (await pedir(pase(ADMIN))).json();
    expect(resumen.pendientes).toBe(tareas.reduce((s, t) => s + t.recuento, 0));
    expect(resumen.urgentes).toBe(0);
  });
});

describe("S3 y S5: mirar la portada no es entrar", () => {
  it("la persona que no existe aún no se crea, y no queda ninguna fila", async () => {
    const antes = await filas();
    const res = await pedir(pase(ADMIN));
    expect([res.statusCode, res.json().pendientes]).toEqual([200, 33]);
    expect(await personas()).toEqual(antes.personas);
    expect(await filas()).toEqual(antes);
  });

  it("si la persona ya existe, no se le escribe nada aunque haya cambiado sus datos", async () => {
    await app.inject({ url: "/api/me", headers: pase(ADMIN) });
    const usuarios = () =>
      bd.db.selectFrom("expedientes.usuarios").selectAll().orderBy("id").execute();
    const antes = await filas();
    const filasDeUsuarios = await usuarios();
    expect(filasDeUsuarios.filter((p) => p.id_lanzadera === 501)).toHaveLength(1);
    const res = await pedir(pase({ ...ADMIN, nombre: "Otro nombre", usuario_red: "otra" }));
    expect(res.statusCode).toBe(200);
    expect(await usuarios()).toEqual(filasDeUsuarios);
    expect(await filas()).toEqual(antes);
  });

  it("con el correo de una cuenta que ya existía sin enlazar, no la enlaza", async () => {
    const antes = await filas();
    const res = await pedir(
      pase({ ...ADMIN, sub: "777", correo: "tramitadora01@ejemplo.invalid" }),
    );
    expect(res.statusCode).toBe(200);
    expect(await filas()).toEqual(antes);
  });

  it("no abre sesión ni deja cookie", async () => {
    const res = await pedir(pase(ADMIN));
    expect(res.cookies).toEqual([]);
    expect(res.headers["set-cookie"]).toBeUndefined();
  });
});

describe("S6: «Ver como» y «Actuar como»", () => {
  it.each(["ver", "actuar"] as const)(
    "%s: devuelve los totales y no deja ninguna fila, ni de la persona vista ni de quien suplanta",
    async (modo) => {
      const antes = await filas();
      const res = await pedir(como(modo));
      expect([res.statusCode, res.json()]).toEqual([
        200,
        { pendientes: 33, urgentes: 13, detalle: DETALLE },
      ]);
      expect(await filas()).toEqual(antes);
      expect(await personas()).toEqual(antes.personas);
    },
  );

  it("la misma persona vista deja su fila de auditoría en cualquier otra lectura", async () => {
    const res = await app.inject({ url: "/api/tareas", headers: como("ver") });
    expect(res.statusCode).toBe(200);
    const auditoria = await bd.db
      .selectFrom("expedientes.auditoria")
      .select(["metodo", "ruta"])
      .execute();
    expect(auditoria).toEqual([{ metodo: "GET", ruta: "/api/tareas" }]);
  });

  it("los permisos son los de la persona vista", async () => {
    const sinPermiso = pase({
      permisos: permisos("EsUsuarioCalidadAvisos"),
      suplantacion: { actor_id_lanzadera: "502", actor_nombre: "Admin 502", modo: "ver" },
    });
    const res = await pedir(sinPermiso);
    expect(res.statusCode).toBe(403);
  });

  it("si este entorno no permite suplantar, 401 y nada escrito", async () => {
    const cerrada = await crearApp(bd, {
      ahora: () => ahora,
      lanzadera: { jwks: lanzadera.jwks, suplantacionPermitida: false },
    });
    try {
      const antes = await filas();
      const res = await cerrada.inject({ url: "/api/resumen", headers: como("ver") });
      expect(res.statusCode).toBe(401);
      expect(await filas()).toEqual(antes);
    } finally {
      await cerrada.close();
    }
  });
});

describe("S4: solo esa ruta, solo GET y sin consulta", () => {
  const entra = async (
    headers: Record<string, string>,
    url: string,
    method: "GET" | "HEAD" | "POST",
  ) => {
    await pedir(headers, url, method);
    return (await personas()).filter((p) => p.id_lanzadera === 501);
  };

  it.each([
    ["con consulta", "GET", "/api/resumen?x=1"],
    ["con barra final", "GET", "/api/resumen/"],
    ["HEAD", "HEAD", "/api/resumen"],
    ["POST", "POST", "/api/resumen"],
    ["otra ruta", "GET", "/api/tareas"],
  ] as const)(
    "%s se atiende como una entrada: da de alta a la persona",
    async (_caso, metodo, url) => {
      expect(await entra(pase(ADMIN), url, metodo)).toHaveLength(1);
    },
  );

  it("con consulta los totales siguen siendo los mismos", async () => {
    const res = await pedir(pase(ADMIN), "/api/resumen?x=1");
    expect(res.json()).toEqual({ pendientes: 33, urgentes: 13, detalle: DETALLE });
  });

  it.each(["/API/resumen", "/api/Resumen", "/api%2Fresumen", "/api/resumen%2F", "//api/resumen"])(
    "%s no es la ruta: nunca devuelve los totales",
    async (url) => {
      const res = await pedir(pase(ADMIN), url);
      expect(res.json()).not.toHaveProperty("pendientes");
    },
  );
});

describe("S7: lo que existía sigue igual", () => {
  it("/api/tareas, con sesión de la entrada provisional, devuelve el mismo cuerpo de siempre", async () => {
    const provisional = await crearApp(bd, { ahora: () => ahora });
    try {
      const res = await provisional.inject({
        url: "/api/tareas",
        headers: await sesionDe(provisional, TRAMITADORA),
      });
      expect(res.statusCode).toBe(200);
      // El fichero está formateado para leerse; el cuerpo, serializado a la manera de siempre, es el de antes de este cambio.
      const esperado = JSON.stringify(
        JSON.parse(
          readFileSync(new URL("./fixtures/tareas-2026-12-14.json", import.meta.url), "utf8"),
        ),
      );
      expect(res.body).toBe(esperado);
    } finally {
      await provisional.close();
    }
  });

  it("las demás rutas siguen dando de alta a la persona en su primera entrada", async () => {
    expect((await personas()).filter((p) => p.id_lanzadera === 501)).toEqual([]);
    expect((await app.inject({ url: "/api/tareas", headers: pase(ADMIN) })).statusCode).toBe(200);
    expect((await personas()).filter((p) => p.id_lanzadera === 501)).toHaveLength(1);
  });

  it("durante «Ver como», las demás lecturas siguen auditándose", async () => {
    await app.inject({ url: "/api/tareas", headers: como("actuar") });
    const auditoria = await bd.db.selectFrom("expedientes.auditoria").select("ruta").execute();
    expect(auditoria).toEqual([{ ruta: "/api/tareas" }]);
  });
});
