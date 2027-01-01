import type { FastifyInstance } from "fastify";
import { sql } from "kysely";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { sembrar } from "../src/server/seed-datos.js";
import { respuestaEmpresaSchema } from "../src/shared/entidades.js";
import {
  arbolSuministradoresSchema,
  catalogoEmpresasSchema,
  MAX_EMPRESAS_CATALOGO,
} from "../src/shared/suministradores.js";
import { ADMIN1, CONSULTA, crearApp, limpiarEstado, sesionDe, TRAMITADORA } from "./helpers.js";
import { type BdTemporal, crearBd } from "./pg.js";

let bd: BdTemporal;
let app: FastifyInstance;
let cookie: { cookie: string };

/** Expediente sintético de las pruebas y otro, para comprobar que no se mezclan. */
const EXP = 9001;
const OTRO = 9002;
/** Empresas sintéticas: ALFA y BETA ajenas, GAMA propia, y «Delta» sin nemotécnico. */
const ALFA = 9001;
const BETA = 9002;
const GAMA = 9003;
const DELTA = 9004;

beforeAll(async () => {
  bd = await crearBd();
  await sembrar(bd.db);
  await sql`INSERT INTO expedientes_legacy.tbexpedientes (idexpediente, titulo, codexp, contratistaprincipal)
    VALUES (${EXP}, 'Colocar empresas', 'SUM/1', 'No'), (${OTRO}, 'Otro expediente', 'SUM/2', 'No')`.execute(
    bd.db,
  );
  await sql`INSERT INTO expedientes_legacy.tbsuministradores
      (idsuministrador, nombre, cif, nemotecnico, consorciopropio)
    VALUES (${ALFA}, 'Alfa Ingeniería', 'B99900001', 'ALFA', 'No'),
           (${BETA}, 'Beta Sistemas', 'B99900002', 'BETA', 'No'),
           (${GAMA}, 'Gamma Propia', 'B99900003', 'GAMA', 'Sí'),
           (${DELTA}, 'Delta', 'B99900004', NULL, 'No')`.execute(bd.db);
});
afterAll(async () => {
  await bd.cerrar();
});
beforeEach(async () => {
  await limpiarEstado(bd.db);
  await sql`DELETE FROM expedientes_legacy.tbexpedientessuministradores
    WHERE idexpediente IN (${EXP}, ${OTRO})`.execute(bd.db);
  await sql`UPDATE expedientes_legacy.tbexpedientes SET contratistaprincipal = 'No'
    WHERE idexpediente IN (${EXP}, ${OTRO})`.execute(bd.db);
  app = await crearApp(bd, { ahora: () => new Date("2026-12-14T10:00:00Z") });
  cookie = await sesionDe(app, TRAMITADORA);
});
afterEach(async () => {
  await app.close();
});

const url = (exp: number, rel?: number) =>
  `/api/expedientes/${exp}/suministradores${rel === undefined ? "" : `/${rel}`}`;
const poner = (exp: number, payload: unknown, headers: Record<string, string> = cookie) =>
  app.inject({ method: "POST", url: url(exp), headers, payload: payload as object });
const mover = (
  exp: number,
  rel: number,
  payload: unknown,
  headers: Record<string, string> = cookie,
) => app.inject({ method: "PATCH", url: url(exp, rel), headers, payload: payload as object });
const quitar = (exp: number, rel: number, headers: Record<string, string> = cookie) =>
  app.inject({ method: "DELETE", url: url(exp, rel), headers });

type Fila = {
  id: number;
  idsuministrador: number;
  idpadre: number | null;
  contratistaprincipal: string | null;
  subcontratista: string | null;
  descripcon: string | null;
};
/** Inserta una relación como la dejaría el Access y devuelve su id. */
async function rel(
  idsuministrador: number,
  idpadre: number | null,
  [principal, sub, descripcon]: [string, string, string] = idpadre === null
    ? ["Sí", "No", "Adjudicatario"]
    : ["No", "Sí", "Subcontratista"],
  exp = EXP,
): Promise<number> {
  const { rows } = await sql<{ id: number }>`
    INSERT INTO expedientes_legacy.tbexpedientessuministradores
      (idexpediente, idsuministrador, idpadre, contratistaprincipal, subcontratista, descripcon)
    VALUES (${exp}, ${idsuministrador}, ${idpadre}, ${principal}, ${sub}, ${descripcon})
    RETURNING idexpedientesuministrador AS id`.execute(bd.db);
  return rows[0]?.id as number;
}
/** Todo lo que las escrituras tocan: las relaciones y la cabecera. */
async function estado(exp = EXP) {
  const filas = await sql<Fila>`
    SELECT idexpedientesuministrador AS id, idsuministrador, idpadre, contratistaprincipal,
           subcontratista, descripcon
    FROM expedientes_legacy.tbexpedientessuministradores WHERE idexpediente = ${exp}
    ORDER BY idexpedientesuministrador`.execute(bd.db);
  const cabecera = await sql<{ principal: string | null }>`
    SELECT contratistaprincipal AS principal FROM expedientes_legacy.tbexpedientes
    WHERE idexpediente = ${exp}`.execute(bd.db);
  return {
    filas: filas.rows,
    principal: cabecera.rows[0]?.principal,
  };
}
const fila = async (id: number) => (await estado()).filas.find((f) => f.id === id);
const sinCambios = async (antes: Awaited<ReturnType<typeof estado>>) =>
  expect(await estado()).toEqual(antes);

describe("POST /api/expedientes/:id/suministradores: colocar", () => {
  it("en la raíz: contratista principal 'Adjudicatario'", async () => {
    const res = await poner(EXP, { idsuministrador: ALFA, idpadre: null });
    expect(res.statusCode, res.body).toBe(201);
    const arbol = arbolSuministradoresSchema.parse(res.json());
    expect(arbol.nodos.map((n) => n.suministradorId)).toEqual([ALFA]);
    const e = await estado();
    expect(e.filas).toEqual([
      {
        id: arbol.nodos[0]?.id,
        idsuministrador: ALFA,
        idpadre: null,
        contratistaprincipal: "Sí",
        subcontratista: "No",
        descripcon: "Adjudicatario",
      },
    ]);
    expect(e.principal).toBe("No");
  });

  it("bajo un contratista principal: subcontratista", async () => {
    const alfa = await rel(ALFA, null);
    const res = await poner(EXP, { idsuministrador: BETA, idpadre: alfa });
    expect(res.statusCode, res.body).toBe(201);
    const e = await estado();
    expect(e.filas[1]).toMatchObject({
      idsuministrador: BETA,
      idpadre: alfa,
      contratistaprincipal: "No",
      subcontratista: "Sí",
      descripcon: "Subcontratista",
    });
    const hijo = arbolSuministradoresSchema.parse(res.json()).nodos[0]?.hijos[0];
    expect(hijo?.suministradorId).toBe(BETA);
  });

  it("bajo un subcontratista: otro nivel", async () => {
    const alfa = await rel(ALFA, null);
    const beta = await rel(BETA, alfa);
    const res = await poner(EXP, { idsuministrador: GAMA, idpadre: beta });
    expect(res.statusCode, res.body).toBe(201);
    expect(await fila(beta + 1)).toMatchObject({
      idsuministrador: GAMA,
      idpadre: beta,
      contratistaprincipal: "No",
      subcontratista: "Sí",
      descripcon: "Subcontratista",
    });
  });

  it("UTE: dos raíces son contratistas principales; una propia marca la cabecera", async () => {
    const a = await poner(EXP, { idsuministrador: ALFA, idpadre: null });
    expect(a.statusCode, a.body).toBe(201);
    expect((await estado()).principal).toBe("No");
    const g = await poner(EXP, { idsuministrador: GAMA, idpadre: null });
    expect(g.statusCode, g.body).toBe(201);
    const e = await estado();
    expect(e.filas.map((f) => [f.idpadre, f.contratistaprincipal, f.subcontratista])).toEqual([
      [null, "Sí", "No"],
      [null, "Sí", "No"],
    ]);
    expect(e.principal).toBe("Sí");
    const nodos = arbolSuministradoresSchema.parse(g.json()).nodos;
    expect(nodos.map((n) => n.socios.length)).toEqual([1, 1]);
  });

  it("la misma empresa dos veces bajo el mismo padre da 409 y no cambia nada", async () => {
    const alfa = await rel(ALFA, null);
    await rel(BETA, alfa);
    const antes = await estado();
    const mensaje = { error: "La empresa ya está vinculada directamente a este nivel." };
    const hijo = await poner(EXP, { idsuministrador: BETA, idpadre: alfa });
    expect(hijo.statusCode).toBe(409);
    expect(hijo.json()).toEqual(mensaje);
    const raiz = await poner(EXP, { idsuministrador: ALFA, idpadre: null });
    expect(raiz.statusCode).toBe(409);
    expect(raiz.json()).toEqual(mensaje);
    await sinCambios(antes);
  });

  it("la misma empresa bajo padres distintos se permite", async () => {
    const alfa = await rel(ALFA, null);
    const beta = await rel(BETA, null);
    expect((await poner(EXP, { idsuministrador: GAMA, idpadre: alfa })).statusCode).toBe(201);
    expect((await poner(EXP, { idsuministrador: GAMA, idpadre: beta })).statusCode).toBe(201);
    expect((await estado()).filas.filter((f) => f.idsuministrador === GAMA)).toHaveLength(2);
  });

  it("dos altas simultáneas en el mismo expediente se serializan", async () => {
    const [a, b] = await Promise.all([
      poner(EXP, { idsuministrador: ALFA, idpadre: null }),
      poner(EXP, { idsuministrador: BETA, idpadre: null }),
    ]);
    expect([a.statusCode, b.statusCode]).toEqual([201, 201]);
    expect((await estado()).filas.map((f) => f.idsuministrador).sort()).toEqual([ALFA, BETA]);
  });
});

describe("PATCH /api/expedientes/:id/suministradores/:rel: mover", () => {
  it("de la raíz a debajo de un nodo y de vuelta: cambian los roles y la descripción", async () => {
    const alfa = await rel(ALFA, null);
    const gama = await rel(GAMA, null);
    expect((await estado()).principal).toBe("No");

    const baja = await mover(EXP, gama, { idpadre: alfa });
    expect(baja.statusCode, baja.body).toBe(200);
    expect(await fila(gama)).toMatchObject({
      idpadre: alfa,
      contratistaprincipal: "No",
      subcontratista: "Sí",
      descripcon: "Subcontratista",
    });
    let e = await estado();
    expect(e.principal).toBe("No");
    const hijo = arbolSuministradoresSchema.parse(baja.json()).nodos[0]?.hijos[0];
    expect(hijo?.suministradorId).toBe(GAMA);

    const sube = await mover(EXP, gama, { idpadre: null });
    expect(sube.statusCode, sube.body).toBe(200);
    expect(await fila(gama)).toMatchObject({
      idpadre: null,
      contratistaprincipal: "Sí",
      subcontratista: "No",
      descripcon: "Adjudicatario",
    });
    e = await estado();
    expect(e.principal).toBe("Sí");
  });

  it("como el Access, solo reescribe la fila movida, también si su descripción era otra; ni sus dependientes ni las demás empresas cambian", async () => {
    const alfa = await rel(ALFA, null, ["Sí", "No", "Descripción de prueba A"]);
    const beta = await rel(BETA, alfa, ["No", "Sí", "Descripción de prueba B"]);
    await rel(GAMA, beta, ["No", "Sí", "Descripción de prueba C"]);
    const antes = await estado();
    const [filaAlfa, filaBeta, filaGama] = antes.filas;

    expect((await mover(EXP, beta, { idpadre: null })).statusCode).toBe(200);
    // GAMA es del consorcio, pero cuelga de BETA: la cabecera sigue en «No».
    expect(await estado()).toEqual({
      principal: "No",
      filas: [
        filaAlfa,
        {
          ...filaBeta,
          idpadre: null,
          contratistaprincipal: "Sí",
          subcontratista: "No",
          descripcon: "Adjudicatario",
        },
        filaGama,
      ],
    });

    expect((await mover(EXP, beta, { idpadre: alfa })).statusCode).toBe(200);
    expect(await estado()).toEqual({
      principal: "No",
      filas: [filaAlfa, { ...filaBeta, descripcon: "Subcontratista" }, filaGama],
    });
  });

  it("una participación movida a la raíz queda como «Adjudicatario» y contratista principal", async () => {
    const hps = await rel(GAMA, null, ["No", "Sí", "Participación Telefónica"]);
    expect((await mover(EXP, hps, { idpadre: null })).statusCode).toBe(200);
    expect(await estado()).toMatchObject({
      principal: "Sí",
      filas: [
        {
          idpadre: null,
          contratistaprincipal: "Sí",
          subcontratista: "No",
          descripcon: "Adjudicatario",
        },
      ],
    });
  });

  it("sobre sí mismo o sobre un descendiente da 409 (ciclo) y no cambia nada", async () => {
    const alfa = await rel(ALFA, null);
    const beta = await rel(BETA, alfa);
    const gama = await rel(GAMA, beta);
    const antes = await estado();
    for (const destino of [alfa, beta, gama]) {
      const res = await mover(EXP, alfa, { idpadre: destino });
      expect(res.statusCode, `destino ${destino}`).toBe(409);
      expect(res.json()).toEqual({
        error: "No se puede mover una empresa dentro de sí misma ni de sus dependientes.",
      });
    }
    await sinCambios(antes);
  });

  it("no deja la misma empresa dos veces bajo el mismo padre", async () => {
    const alfa = await rel(ALFA, null);
    await rel(BETA, alfa);
    const otraBeta = await rel(BETA, null);
    const antes = await estado();
    const res = await mover(EXP, otraBeta, { idpadre: alfa });
    expect(res.statusCode).toBe(409);
    expect(res.json()).toEqual({
      error: "La empresa ya está vinculada directamente a este nivel.",
    });
    await sinCambios(antes);
  });
});

describe("DELETE /api/expedientes/:id/suministradores/:rel: quitar", () => {
  it("una hoja que no es raíz se borra", async () => {
    const alfa = await rel(ALFA, null);
    const gama = await rel(GAMA, alfa);
    const res = await quitar(EXP, gama);
    expect(res.statusCode, res.body).toBe(200);
    expect(arbolSuministradoresSchema.parse(res.json()).nodos[0]?.hijos).toEqual([]);
    expect(await estado()).toMatchObject({
      filas: [{ id: alfa, idsuministrador: ALFA, idpadre: null }],
      principal: "No",
    });
  });

  it("como el legacy, un socio de UTE sin suministradores se quita y deja de haber UTE", async () => {
    // En el legacy solo el nodo del órgano es «la raíz» (FES:572, clave ROOT_ORGANO); las empresas
    // raíz son «K<id>» (FES:315) y se pueden eliminar si no tienen hijos.
    const alfa = await rel(ALFA, null);
    const beta = await rel(BETA, null);
    const res = await quitar(EXP, beta);
    expect(res.statusCode, res.body).toBe(200);
    expect(await estado()).toMatchObject({
      filas: [{ id: alfa, idsuministrador: ALFA, idpadre: null }],
      principal: "No",
    });
  });

  it("un nodo con hijos da 409 «Tiene dependencias.» y no cambia nada", async () => {
    const alfa = await rel(ALFA, null);
    const beta = await rel(BETA, alfa);
    await rel(GAMA, beta);
    const antes = await estado();
    const res = await quitar(EXP, beta);
    expect(res.statusCode).toBe(409);
    expect(res.json()).toEqual({ error: "Tiene dependencias." });
    await sinCambios(antes);
  });
});

describe("Participación Telefónica", () => {
  it("una raíz de participación no se toca al editar el resto y no marca contratista principal", async () => {
    const alfa = await rel(ALFA, null);
    const hps = await rel(GAMA, null, ["No", "Sí", "Participación Telefónica (HPS)"]);
    const antesHps = await fila(hps);
    expect((await poner(EXP, { idsuministrador: BETA, idpadre: alfa })).statusCode).toBe(201);
    const beta = (await estado()).filas.find((f) => f.idsuministrador === BETA)?.id as number;
    expect((await mover(EXP, beta, { idpadre: null })).statusCode).toBe(200);
    expect((await mover(EXP, beta, { idpadre: alfa })).statusCode).toBe(200);
    expect((await quitar(EXP, beta)).statusCode).toBe(200);
    expect(await fila(hps)).toEqual(antesHps);
    const e = await estado();
    // Una propia que solo participa no es contratista principal.
    expect(e.principal).toBe("No");
  });
});

describe("permisos y suplantación", () => {
  const casos = (alfa: number) =>
    [
      ["POST", url(EXP), { idsuministrador: BETA, idpadre: null }],
      ["PATCH", url(EXP, alfa), { idpadre: null }],
      ["DELETE", url(EXP, alfa), undefined],
    ] as const;

  it("sin sesión responde 401 y no cambia nada", async () => {
    const alfa = await rel(ALFA, null);
    const antes = await estado();
    for (const [method, u, payload] of casos(alfa)) {
      const res = await app.inject({
        method,
        url: u,
        headers: { "sec-fetch-site": "same-origin" },
        payload: payload as object,
      });
      expect(res.statusCode, method).toBe(401);
    }
    await sinCambios(antes);
  });

  it("un perfil Consulta (permiso Técnico) recibe 403 y no cambia nada", async () => {
    const alfa = await rel(ALFA, null);
    const antes = await estado();
    const headers = await sesionDe(app, CONSULTA);
    for (const [method, u, payload] of casos(alfa)) {
      const res = await app.inject({ method, url: u, headers, payload: payload as object });
      expect(res.statusCode, method).toBe(403);
      expect(res.json()).toEqual({
        error: "Solo las personas tramitadoras pueden modificar las empresas del expediente.",
      });
    }
    await sinCambios(antes);
  });

  it("una cuenta con perfil Responsable (permiso Tramitador) también puede; no hace falta es_admin", async () => {
    const headers = await sesionDe(app, ADMIN1);
    const res = await poner(EXP, { idsuministrador: ALFA, idpadre: null }, headers);
    expect(res.statusCode, res.body).toBe(201);
  });

  async function suplantar(modo: "ver" | "actuar") {
    const headers = await sesionDe(app, ADMIN1);
    const { id } = await bd.db
      .selectFrom("expedientes.usuarios")
      .select("id")
      .where("email", "=", TRAMITADORA)
      .executeTakeFirstOrThrow();
    const inicio = await app.inject({
      method: "POST",
      url: "/api/suplantacion",
      headers,
      payload: { sujetoId: id, motivo: "Revisar la ficha de una tramitadora", minutos: 30 },
    });
    expect(inicio.statusCode, inicio.body).toBe(201);
    if (modo === "actuar") {
      const a = await app.inject({
        method: "POST",
        url: "/api/suplantacion/actuar",
        headers,
        payload: { motivo: "Corregir las empresas de un expediente" },
      });
      expect(a.statusCode, a.body).toBe(200);
    }
    return headers;
  }

  it("«Ver como» no escribe: 403 de solo lectura y no cambia nada", async () => {
    const alfa = await rel(ALFA, null);
    const antes = await estado();
    const headers = await suplantar("ver");
    for (const [method, u, payload] of casos(alfa)) {
      const res = await app.inject({ method, url: u, headers, payload: payload as object });
      expect(res.statusCode, method).toBe(403);
      expect(res.json().error).toMatch(/^Solo lectura/);
    }
    await sinCambios(antes);
  });

  it("«Actuar como» sin confirmar da 428 y no cambia nada; confirmando, escribe y audita", async () => {
    const antes = await estado();
    const headers = await suplantar("actuar");
    const sin = await poner(EXP, { idsuministrador: ALFA, idpadre: null }, headers);
    expect(sin.statusCode).toBe(428);
    await sinCambios(antes);

    const con = await poner(
      EXP,
      { idsuministrador: ALFA, idpadre: null },
      {
        ...headers,
        "x-confirmar-actuar": "1",
      },
    );
    expect(con.statusCode, con.body).toBe(201);
    expect((await estado()).filas).toHaveLength(1);
    const { rows } = await sql<{ metodo: string; ruta: string; resultado: number | null }>`
      SELECT metodo, ruta, resultado FROM expedientes.auditoria
      WHERE metodo = 'POST' AND ruta LIKE '/api/expedientes/%/suministradores'
      ORDER BY id`.execute(bd.db);
    expect(rows).toEqual([
      { metodo: "POST", ruta: `/api/expedientes/${EXP}/suministradores`, resultado: 428 },
      { metodo: "POST", ruta: `/api/expedientes/${EXP}/suministradores`, resultado: 201 },
    ]);
  });
});

describe("entradas no válidas", () => {
  it("rechaza el cuerpo mal formado con 400 y no cambia nada", async () => {
    const alfa = await rel(ALFA, null);
    const antes = await estado();
    for (const cuerpo of [
      {},
      { idsuministrador: ALFA },
      { idsuministrador: "9001", idpadre: null },
      { idsuministrador: ALFA, idpadre: null, extra: 1 },
      { idsuministrador: ALFA, idpadre: "x" },
      { idsuministrador: 0, idpadre: null },
    ]) {
      expect((await poner(EXP, cuerpo)).statusCode, JSON.stringify(cuerpo)).toBe(400);
    }
    for (const cuerpo of [{}, { idpadre: "1" }, { idpadre: null, extra: 1 }]) {
      expect((await mover(EXP, alfa, cuerpo)).statusCode, JSON.stringify(cuerpo)).toBe(400);
    }
    expect((await app.inject({ method: "POST", url: url(EXP), headers: cookie })).statusCode).toBe(
      400,
    );
    expect(
      (await app.inject({ method: "DELETE", url: `${url(EXP)}/abc`, headers: cookie })).statusCode,
    ).toBe(400);
    expect(
      (
        await app.inject({
          method: "DELETE",
          url: "/api/expedientes/abc/suministradores/1",
          headers: cookie,
        })
      ).statusCode,
    ).toBe(400);
    await sinCambios(antes);
  });

  it("expediente, relación, empresa o padre inexistentes dan 404 y no cambian nada", async () => {
    const alfa = await rel(ALFA, null);
    const ajena = await rel(BETA, null, undefined, OTRO);
    const antes = await estado();
    const antesOtro = await estado(OTRO);
    const respuestas = await Promise.all([
      poner(8999, { idsuministrador: ALFA, idpadre: null }),
      poner(EXP, { idsuministrador: 8999, idpadre: null }),
      poner(EXP, { idsuministrador: BETA, idpadre: 999999 }),
      poner(EXP, { idsuministrador: BETA, idpadre: ajena }),
      mover(8999, alfa, { idpadre: null }),
      mover(EXP, 999999, { idpadre: null }),
      mover(EXP, ajena, { idpadre: null }),
      mover(EXP, alfa, { idpadre: 999999 }),
      mover(EXP, alfa, { idpadre: ajena }),
      quitar(8999, alfa),
      quitar(EXP, 999999),
      quitar(EXP, ajena),
    ]);
    expect(respuestas.map((r) => r.statusCode)).toEqual(Array(respuestas.length).fill(404));
    await sinCambios(antes);
    expect(await estado(OTRO)).toEqual(antesOtro);
  });
});

describe("GET /api/suministradores: catálogo de empresas", () => {
  const catalogo = async (consulta = "", headers: Record<string, string> = cookie) => {
    const res = await app.inject({
      method: "GET",
      url: `/api/suministradores${consulta}`,
      headers,
    });
    expect(res.statusCode, res.body).toBe(200);
    return catalogoEmpresasSchema.parse(res.json());
  };

  it("sin sesión responde 401", async () => {
    expect((await app.inject({ method: "GET", url: "/api/suministradores" })).statusCode).toBe(401);
  });

  it("un perfil Consulta recibe 403 y una persona tramitadora recibe 200", async () => {
    const consulta = await app.inject({
      method: "GET",
      url: "/api/suministradores?q=alfa",
      headers: await sesionDe(app, CONSULTA),
    });
    expect(consulta.statusCode, consulta.body).toBe(403);
    expect(consulta.json()).toEqual({
      error: "Solo las personas tramitadoras pueden consultar las entidades.",
    });

    const { empresas } = await catalogo("?q=alfa");
    expect(empresas.map((e) => e.id)).toEqual([ALFA]);
  });

  it("busca por nombre, CIF o nemotécnico, sin distinguir mayúsculas ni tildes", async () => {
    expect((await catalogo("?q=alfa INGENIERIA")).empresas.map((e) => e.id)).toEqual([ALFA]);
    expect((await catalogo("?q=b99900002")).empresas.map((e) => e.id)).toEqual([BETA]);
    expect((await catalogo("?q=gama")).empresas.map((e) => e.id)).toEqual([GAMA]);
    expect(await catalogo("?q=zzznoexiste")).toEqual({ empresas: [], truncada: false });
  });

  it("devuelve id, nombre, nemotécnico, CIF y si es propia, ordenado por nombre", async () => {
    const { empresas } = await catalogo("?q=B999000");
    expect(empresas).toEqual([
      { id: ALFA, nombre: "Alfa Ingeniería", nemotecnico: "ALFA", cif: "B99900001", propia: false },
      { id: BETA, nombre: "Beta Sistemas", nemotecnico: "BETA", cif: "B99900002", propia: false },
      { id: DELTA, nombre: "Delta", nemotecnico: null, cif: "B99900004", propia: false },
      { id: GAMA, nombre: "Gamma Propia", nemotecnico: "GAMA", cif: "B99900003", propia: true },
    ]);
  });

  it("propias=1 deja solo las de consorciopropio 'Sí' (sin distinguir mayúsculas)", async () => {
    await sql`UPDATE expedientes_legacy.tbsuministradores SET consorciopropio = 'sí'
      WHERE idsuministrador = ${BETA}`.execute(bd.db);
    const { empresas } = await catalogo("?q=B999000&propias=1");
    expect(empresas.map((e) => e.id)).toEqual([BETA, GAMA]);
    expect(empresas.every((e) => e.propia)).toBe(true);
  });

  it(`devuelve como máximo ${MAX_EMPRESAS_CATALOGO} y avisa de que hay más`, async () => {
    await sql`INSERT INTO expedientes_legacy.tbsuministradores (idsuministrador, nombre, cif)
      SELECT 9100 + n, 'Relleno ' || n, 'R9990' || n FROM generate_series(1, 60) n`.execute(bd.db);
    try {
      const { empresas, truncada } = await catalogo("?q=relleno");
      expect(empresas).toHaveLength(MAX_EMPRESAS_CATALOGO);
      expect(truncada).toBe(true);
      expect((await catalogo("?q=relleno 60")).truncada).toBe(false);
    } finally {
      await sql`DELETE FROM expedientes_legacy.tbsuministradores WHERE idsuministrador > 9100`.execute(
        bd.db,
      );
    }
  });

  it("rechaza parámetros desconocidos con 400", async () => {
    const res = await app.inject({
      method: "GET",
      url: "/api/suministradores?x=1",
      headers: cookie,
    });
    expect(res.statusCode).toBe(400);
  });
});

describe("GET /api/suministradores/:id: detalle de una empresa («Ver detalle» de la ficha)", () => {
  const detalle = (id: string | number, headers: Record<string, string> = cookie) =>
    app.inject({ method: "GET", url: `/api/suministradores/${id}`, headers });

  beforeEach(async () => {
    await sql`UPDATE expedientes_legacy.tbsuministradores
      SET direccion = 'Calle Ficticia 1', cp = '28001', ciudad = 'Madrid', tramitadorahps = 'Sí',
          descripcion = 'Interna'
      WHERE idsuministrador = ${ALFA}`.execute(bd.db);
  });

  it("devuelve todos los campos del formulario de la empresa a una persona tramitadora", async () => {
    const res = await detalle(ALFA);
    expect(res.statusCode, res.body).toBe(200);
    expect(respuestaEmpresaSchema.parse(res.json())).toEqual({
      id: ALFA,
      nombre: "Alfa Ingeniería",
      cif: "B99900001",
      nemotecnico: "ALFA",
      direccion: "Calle Ficticia 1",
      cp: "28001",
      ciudad: "Madrid",
      tramitadoraHps: "Sí",
      descripcion: "Interna",
    });
  });

  it("lo ve también un perfil Consulta (permiso Técnico): el legacy abre la ficha de la empresa a cualquiera", async () => {
    const res = await detalle(BETA, await sesionDe(app, CONSULTA));
    expect(res.statusCode, res.body).toBe(200);
    expect(res.json()).toMatchObject({ id: BETA, nombre: "Beta Sistemas", cif: "B99900002" });
  });

  it("una empresa sin los campos opcionales los devuelve a null y «Tramitadora de HPS» como «No»", async () => {
    const res = await detalle(DELTA);
    expect(res.statusCode, res.body).toBe(200);
    expect(respuestaEmpresaSchema.parse(res.json())).toEqual({
      id: DELTA,
      nombre: "Delta",
      cif: "B99900004",
      nemotecnico: null,
      direccion: null,
      cp: null,
      ciudad: null,
      tramitadoraHps: "No",
      descripcion: null,
    });
  });

  it("sin sesión responde 401", async () => {
    const res = await app.inject({ method: "GET", url: `/api/suministradores/${ALFA}` });
    expect(res.statusCode).toBe(401);
  });

  it("una empresa inexistente da 404 «No se ha encontrado ese registro.»", async () => {
    const res = await detalle(987654321);
    expect(res.statusCode).toBe(404);
    expect(res.json()).toEqual({ error: "No se ha encontrado ese registro." });
  });

  it.each(["0", "-1", "abc", "1.5"])("el id «%s» no es válido: 400", async (id) => {
    const res = await detalle(id);
    expect(res.statusCode).toBe(400);
    expect(res.json()).toEqual({ error: "Parámetros no válidos: id." });
  });

  it("no escribe nada: la empresa queda como estaba", async () => {
    const antes = await sql`SELECT * FROM expedientes_legacy.tbsuministradores
      WHERE idsuministrador = ${ALFA}`.execute(bd.db);
    await detalle(ALFA);
    const despues = await sql`SELECT * FROM expedientes_legacy.tbsuministradores
      WHERE idsuministrador = ${ALFA}`.execute(bd.db);
    expect(despues.rows).toEqual(antes.rows);
  });
});
