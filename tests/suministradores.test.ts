import type { FastifyInstance } from "fastify";
import { sql } from "kysely";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { sembrar } from "../src/server/seed-datos.js";
import {
  arbolSuministradoresSchema,
  catalogoEmpresasSchema,
  MAX_EMPRESAS_CATALOGO,
} from "../src/shared/suministradores.js";
import { CONSULTA, crearApp, limpiarEstado, MARTA, sesionDe, TRAMITADORA } from "./helpers.js";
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
  await sql`DELETE FROM expedientes_legacy.tbexpedientesconentidades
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
/** Todo lo que las escrituras tocan: las relaciones, la cabecera y la caché de cadenas. */
async function estado(exp = EXP) {
  const filas = await sql<Fila>`
    SELECT idexpedientesuministrador AS id, idsuministrador, idpadre, contratistaprincipal,
           subcontratista, descripcon
    FROM expedientes_legacy.tbexpedientessuministradores WHERE idexpediente = ${exp}
    ORDER BY idexpedientesuministrador`.execute(bd.db);
  const cabecera = await sql<{ principal: string | null }>`
    SELECT contratistaprincipal AS principal FROM expedientes_legacy.tbexpedientes
    WHERE idexpediente = ${exp}`.execute(bd.db);
  const cache = await sql<{ contratistas: string | null; subcontratistas: string | null }>`
    SELECT cadenacontratistas AS contratistas, cadenasubcontratistas AS subcontratistas
    FROM expedientes_legacy.tbexpedientesconentidades WHERE idexpediente = ${exp}`.execute(bd.db);
  return {
    filas: filas.rows,
    principal: cabecera.rows[0]?.principal,
    cadenas: cache.rows[0] ?? null,
  };
}
const fila = async (id: number) => (await estado()).filas.find((f) => f.id === id);
const sinCambios = async (antes: Awaited<ReturnType<typeof estado>>) =>
  expect(await estado()).toEqual(antes);

describe("POST /api/expedientes/:id/suministradores: colocar", () => {
  it("en la raíz: contratista principal 'Adjudicatario' y cadenas con el formato del legacy", async () => {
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
    // La fila de la caché no existía y se crea; sin subcontratistas la cadena es NULL, no ''.
    expect(e.cadenas).toEqual({ contratistas: "ALFA", subcontratistas: null });
    expect(e.principal).toBe("No");
  });

  it("sin fila en la caché, colocar una empresa la crea entera (ámbito Todo), no solo las cadenas", async () => {
    expect((await poner(EXP, { idsuministrador: ALFA, idpadre: null })).statusCode).toBe(201);
    const { rows } = await sql`SELECT * FROM expedientes_legacy.tbexpedientesconentidades
      WHERE idexpediente = ${EXP}`.execute(bd.db);
    expect(rows).toEqual([
      {
        idexpediente: EXP,
        clasificacion: null,
        organocontratacion: null,
        oficinaprograma: null,
        ejercito: null,
        estado: null,
        responsablecalidad: null,
        responsableseguridad: null,
        cadenapecal: null,
        pecal: "No",
        cadenacontratistas: "ALFA",
        cadenasubcontratistas: null,
        cadenasuministradores: null,
        cadenacomerciales: null,
        cadenajps: null,
        cadenaracs: null,
        cadenacorreoracs: null,
        cadenahitos: null,
        tipoparalista: null,
        cadenalugares: null,
        cadenajuridicas: null,
        enlazadoe2e: "No",
        ordinale2e: null,
      },
    ]);
  });

  it("con una fila de caché obsoleta y datos hijos, colocar, mover y quitar recalculan todas las columnas (Todo)", async () => {
    await sql`INSERT INTO expedientes.usuarios (id, email, nombre, cargo, perfil, password_hash)
      OVERRIDING SYSTEM VALUE
      VALUES (9501, 'jp9501@ejemplo.invalid', 'Juan JP', 'Cargo', 'Consulta', 'x'),
             (9502, 'no9502@ejemplo.invalid', 'Eva Técnica', 'Cargo', 'Consulta', 'x')`.execute(bd.db);
    await sql`INSERT INTO expedientes_legacy.tbpecal (idpecal, pecal) VALUES (9501, 'PX')`.execute(
      bd.db,
    );
    await sql`INSERT INTO expedientes_legacy.tbexpedientesresponsables
        (idexpediente, idusuario, esjefeproyecto, correosiempre)
      VALUES (${EXP}, 9502, 'No', 'No'), (${EXP}, 9501, 'Sí', 'No')`.execute(bd.db);
    await sql`INSERT INTO expedientes_legacy.tbexpedienteshitos (idexpediente, descripcion, fechahito)
      VALUES (${EXP}, 'Entrega', '2026-03-05 00:00:00')`.execute(bd.db);
    await sql`INSERT INTO expedientes_legacy.tbexpedientespecal (idexpediente, idpecal)
      VALUES (${EXP}, 9501)`.execute(bd.db);
    await sql`INSERT INTO expedientes_legacy.tbexpedientesconentidades (idexpediente, estado,
        cadenasuministradores, cadenajuridicas)
      VALUES (${EXP}, 'Vigente', 'S', 'J')`.execute(bd.db);
    const obsoletas = () =>
      sql`UPDATE expedientes_legacy.tbexpedientesconentidades
        SET ejercito = 'X', cadenajps = 'X', cadenahitos = 'X', cadenapecal = 'X', pecal = 'Sí',
            enlazadoe2e = 'Sí', tipoparalista = 'X'
        WHERE idexpediente = ${EXP}`.execute(bd.db);
    const cache = async () =>
      (
        await sql`SELECT * FROM expedientes_legacy.tbexpedientesconentidades
          WHERE idexpediente = ${EXP}`.execute(bd.db)
      ).rows[0];
    const recalculada = {
      ejercito: null,
      cadenajps: "Juan JP",
      cadenahitos: "Entrega;05/03/2026",
      cadenapecal: "PX",
      pecal: "Sí",
      enlazadoe2e: "No",
      tipoparalista: null,
      estado: "Vigente",
      cadenasuministradores: "S",
      cadenajuridicas: "J",
    };
    try {
      await obsoletas();
      const a = await poner(EXP, { idsuministrador: ALFA, idpadre: null });
      expect(a.statusCode, a.body).toBe(201);
      expect(await cache()).toMatchObject({
        ...recalculada,
        cadenacontratistas: "ALFA",
        cadenasubcontratistas: null,
      });
      const alfa = (await estado()).filas[0]?.id as number;

      await obsoletas();
      const b = await poner(EXP, { idsuministrador: BETA, idpadre: null });
      expect(b.statusCode, b.body).toBe(201);
      const beta = (await estado()).filas.find((f) => f.idsuministrador === BETA)?.id as number;

      await obsoletas();
      expect((await mover(EXP, beta, { idpadre: alfa })).statusCode).toBe(200);
      expect(await cache()).toMatchObject({
        ...recalculada,
        cadenacontratistas: "ALFA",
        cadenasubcontratistas: "BETA",
      });

      await obsoletas();
      expect((await quitar(EXP, beta)).statusCode).toBe(200);
      expect(await cache()).toMatchObject({
        ...recalculada,
        cadenacontratistas: "ALFA",
        cadenasubcontratistas: null,
      });
    } finally {
      for (const t of ["tbexpedientesresponsables", "tbexpedienteshitos", "tbexpedientespecal"]) {
        await sql`DELETE FROM ${sql.table(`expedientes_legacy.${t}`)} WHERE idexpediente = ${EXP}`.execute(
          bd.db,
        );
      }
      await sql`DELETE FROM expedientes_legacy.tbpecal WHERE idpecal = 9501`.execute(bd.db);
      await sql`DELETE FROM expedientes.usuarios WHERE id IN (9501, 9502)`.execute(bd.db);
    }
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
    expect(e.cadenas).toEqual({ contratistas: "ALFA", subcontratistas: "BETA" });
    const hijo = arbolSuministradoresSchema.parse(res.json()).nodos[0]?.hijos[0];
    expect(hijo?.suministradorId).toBe(BETA);
  });

  it("bajo un subcontratista: otro nivel, con las cadenas ordenadas por nemotécnico y '|'", async () => {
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
    expect((await estado()).cadenas).toEqual({
      contratistas: "ALFA",
      subcontratistas: "BETA|GAMA",
    });
  });

  it("UTE: dos raíces son contratistas principales y ambas salen en la cadena; una propia marca la cabecera", async () => {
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
    expect(e.cadenas).toEqual({ contratistas: "ALFA|GAMA", subcontratistas: null });
    expect(e.principal).toBe("Sí");
    const nodos = arbolSuministradoresSchema.parse(g.json()).nodos;
    expect(nodos.map((n) => n.socios.length)).toEqual([1, 1]);
  });

  it("la cadena usa el nombre si no hay nemotécnico y ordena sin nemotécnico primero, como Access", async () => {
    await poner(EXP, { idsuministrador: ALFA, idpadre: null });
    await poner(EXP, { idsuministrador: DELTA, idpadre: null });
    expect((await estado()).cadenas?.contratistas).toBe("Delta|ALFA");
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

  it("dos altas simultáneas en el mismo expediente se serializan y las cadenas quedan completas", async () => {
    const [a, b] = await Promise.all([
      poner(EXP, { idsuministrador: ALFA, idpadre: null }),
      poner(EXP, { idsuministrador: BETA, idpadre: null }),
    ]);
    expect([a.statusCode, b.statusCode]).toEqual([201, 201]);
    expect((await estado()).cadenas?.contratistas).toBe("ALFA|BETA");
  });
});

describe("PATCH /api/expedientes/:id/suministradores/:rel: mover", () => {
  it("de la raíz a debajo de un nodo y de vuelta: cambian los roles y se conserva la descripción", async () => {
    const alfa = await rel(ALFA, null);
    const gama = await rel(GAMA, null);
    expect((await estado()).principal).toBe("No");

    const baja = await mover(EXP, gama, { idpadre: alfa });
    expect(baja.statusCode, baja.body).toBe(200);
    expect(await fila(gama)).toMatchObject({
      idpadre: alfa,
      contratistaprincipal: "No",
      subcontratista: "Sí",
      descripcon: "Adjudicatario",
    });
    let e = await estado();
    expect(e.cadenas).toEqual({ contratistas: "ALFA", subcontratistas: "GAMA" });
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
    expect(e.cadenas).toEqual({ contratistas: "ALFA|GAMA", subcontratistas: null });
    expect(e.principal).toBe("Sí");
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
  it("una hoja que no es raíz se borra y las cadenas se recalculan (vacías = NULL)", async () => {
    const alfa = await rel(ALFA, null);
    const gama = await rel(GAMA, alfa);
    const res = await quitar(EXP, gama);
    expect(res.statusCode, res.body).toBe(200);
    expect(arbolSuministradoresSchema.parse(res.json()).nodos[0]?.hijos).toEqual([]);
    expect(await estado()).toMatchObject({
      filas: [{ id: alfa, idsuministrador: ALFA, idpadre: null }],
      principal: "No",
      cadenas: { contratistas: "ALFA", subcontratistas: null },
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
      cadenas: { contratistas: "ALFA", subcontratistas: null },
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
  it("una raíz de participación no se toca al editar el resto y solo cuenta como subcontratista en las cadenas", async () => {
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
    expect(e.cadenas).toEqual({ contratistas: "ALFA", subcontratistas: "GAMA" });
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
      const res = await app.inject({ method, url: u, payload: payload as object });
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
    const headers = await sesionDe(app, MARTA);
    const res = await poner(EXP, { idsuministrador: ALFA, idpadre: null }, headers);
    expect(res.statusCode, res.body).toBe(201);
  });

  async function suplantar(modo: "ver" | "actuar") {
    const headers = await sesionDe(app, MARTA);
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

  it("lo ve cualquier perfil, también Consulta", async () => {
    const { empresas } = await catalogo("?q=alfa", await sesionDe(app, CONSULTA));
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
