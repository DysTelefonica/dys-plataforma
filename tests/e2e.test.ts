import type { FastifyInstance } from "fastify";
import { sql } from "kysely";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { buildApp } from "../src/server/app.js";
import { registrarEnlaceE2E } from "../src/server/conentidades.js";
import {
  adaptadorColaMvp,
  type PuertoColaExportacionE2E,
  type SolicitudColaE2E,
} from "../src/server/e2e.js";
import { sembrarUsuarios } from "../src/server/identidad/provisional/seed-usuarios.js";
import { sembrar } from "../src/server/seed-datos.js";
import { MENSAJES_E2E, mensajeResultado } from "../src/shared/e2e.js";
import {
  CONSULTA,
  limpiarEstado,
  MARTA,
  SESSION_SECRET,
  sesionDe,
  TRAMITADORA,
} from "./helpers.js";
import { type BdTemporal, crearBd } from "./pg.js";

/*
 * Enlazar a E2E / Desvincular de E2E (Form_FormExpedientesGestion.cls:3773-3830;
 * E2EEnlacesService.bas:75-231; E2EFamilyExportHelper.bas:164-265; ExpedienteEntidadOperaciones.cls
 * :133-141): la familia es todo el árbol desde la raíz, en el orden del BFS del legacy, y se escribe
 * TbE2EEnlaces, TbExpedientes.OrdinalE2E y la caché de TbExpedientesConEntidades; la cola va detrás
 * de un puerto.
 */

let bd: BdTemporal;
let app: FastifyInstance;
let cookie: { cookie: string };
let llamadas: SolicitudColaE2E[];
let cola: PuertoColaExportacionE2E;

const AM = 9301; // raíz de la familia
const LOTE_A = 9302; // hijo de AM
const LOTE_B = 9303; // hijo de AM
const BAS_LOTE = 9304; // basado de LOTE_A
const BAS_AM = 9305; // basado de AM
const IND = 9306; // individual, otra familia
const OTRO_AM = 9307; // otra familia, con un ordinal alto
const FAMILIA = [AM, LOTE_A, LOTE_B, BAS_AM, BAS_LOTE]; // orden del BFS: hijos por ordinal (nulo al final) e id
const IDS = [AM, LOTE_A, LOTE_B, BAS_LOTE, BAS_AM, IND, OTRO_AM];
const MAX_PREVIO = 500;

const FECHA_FIJA = "2026-12-14 11:00:00"; // 10:00 UTC en Madrid

async function crear(id: number, flags: [string, string, string, string], padre: number | null) {
  const [esam, eslote, esbasado, esexpediente] = flags;
  await sql`INSERT INTO expedientes_legacy.tbexpedientes
    (idexpediente, idexpedientepadre, titulo, codexp, nemotecnico, esam, eslote, esbasado, esexpediente)
    VALUES (${id}, ${padre}, ${`Título ${id}`}, ${`E2E/${id}`}, ${`E2E${id}`},
            ${esam}, ${eslote}, ${esbasado}, ${esexpediente})`.execute(bd.db);
}

async function lanzaderaDe(email: string): Promise<number> {
  const u = await bd.db
    .selectFrom("expedientes.usuarios")
    .select("id_lanzadera")
    .where("email", "=", email)
    .executeTakeFirstOrThrow();
  if (u.id_lanzadera === null) throw new Error("la persona de la prueba no tiene id de Lanzadera");
  return u.id_lanzadera;
}

async function montarApp(puerto?: PuertoColaExportacionE2E): Promise<FastifyInstance> {
  await sembrarUsuarios(bd.db);
  return buildApp({
    commit: "test",
    db: bd.db,
    sessionSecret: SESSION_SECRET,
    ahora: () => new Date("2026-12-14T10:00:00Z"),
    ...(puerto && { colaExportacionE2E: puerto }),
  });
}

beforeAll(async () => {
  bd = await crearBd();
  await sembrar(bd.db);
});
afterAll(async () => {
  await bd.cerrar();
});
beforeEach(async () => {
  await limpiarEstado(bd.db);
  for (const t of ["tbe2eenlaces", "tbe2ecola", "tbultimocambio"]) {
    await sql`DELETE FROM ${sql.table(`expedientes_legacy.${t}`)}`.execute(bd.db);
  }
  await sql`DROP TRIGGER IF EXISTS e2e_fallo ON expedientes_legacy.tbe2eenlaces`.execute(bd.db);
  await sql`DELETE FROM expedientes_legacy.tbexpedientesconentidades
    WHERE idexpediente = ANY(${IDS}::int[])`.execute(bd.db);
  await sql`DELETE FROM expedientes_legacy.tbexpedientes
    WHERE idexpediente = ANY(${IDS}::int[])`.execute(bd.db);
  await sql`UPDATE expedientes_legacy.tbexpedientes SET ordinale2e = NULL`.execute(bd.db);
  await crear(AM, ["Sí", "No", "No", "No"], null);
  await crear(LOTE_A, ["No", "Sí", "No", "No"], AM);
  await crear(LOTE_B, ["No", "Sí", "No", "No"], AM);
  await crear(BAS_LOTE, ["No", "No", "Sí", "No"], LOTE_A);
  await crear(BAS_AM, ["No", "No", "Sí", "No"], AM);
  await crear(IND, ["No", "No", "No", "Sí"], null);
  await crear(OTRO_AM, ["Sí", "No", "No", "No"], null);
  await sql`UPDATE expedientes_legacy.tbexpedientes SET ordinale2e = ${MAX_PREVIO}
    WHERE idexpediente = ${OTRO_AM}`.execute(bd.db);
  llamadas = [];
  cola = {
    encolar: async (_trx, solicitud) => {
      llamadas.push({ ...solicitud, miembros: solicitud.miembros.map((m) => ({ ...m })) });
    },
  };
  app = await montarApp(cola);
  cookie = await sesionDe(app, TRAMITADORA);
});
afterEach(async () => {
  await app.close();
});

const url = (id: number | string) => `/api/expedientes/${id}/e2e`;
const alternar = (id: number | string, headers: Record<string, string> = cookie) =>
  app.inject({ method: "POST", url: url(id), headers });
const estado = (id: number | string, headers: Record<string, string> = cookie) =>
  app.inject({ method: "GET", url: url(id), headers });

async function enlaces() {
  const { rows } = await sql<{
    idexpediente: number;
    ordinale2e: number | null;
    alta: string;
    baja: string | null;
    idusuarioalta: number;
    idusuariobaja: number | null;
    motivobaja: string | null;
  }>`SELECT idexpediente, ordinale2e, to_char(fechaalta, 'YYYY-MM-DD HH24:MI:SS') AS alta,
            to_char(fechabaja, 'YYYY-MM-DD HH24:MI:SS') AS baja, idusuarioalta, idusuariobaja, motivobaja
     FROM expedientes_legacy.tbe2eenlaces ORDER BY idenlace`.execute(bd.db);
  return rows;
}
async function ordinales(ids: number[] = IDS) {
  const { rows } = await sql<{ id: number; o: number | null }>`
    SELECT idexpediente AS id, ordinale2e AS o FROM expedientes_legacy.tbexpedientes
    WHERE idexpediente = ANY(${ids}::int[]) ORDER BY idexpediente`.execute(bd.db);
  return Object.fromEntries(rows.map((r) => [r.id, r.o]));
}
async function cache(id: number) {
  return (
    await sql<{ enlazadoe2e: string | null; ordinale2e: string | null }>`
      SELECT enlazadoe2e, ordinale2e FROM expedientes_legacy.tbexpedientesconentidades
      WHERE idexpediente = ${id}`.execute(bd.db)
  ).rows[0];
}

/** Todo lo que la operación puede tocar, para comprobar que un rechazo no cambia nada. */
async function instantanea() {
  const e = await sql`SELECT * FROM expedientes_legacy.tbexpedientes
    WHERE idexpediente = ANY(${IDS}::int[]) ORDER BY idexpediente`.execute(bd.db);
  const c = await sql`SELECT * FROM expedientes_legacy.tbexpedientesconentidades
    WHERE idexpediente = ANY(${IDS}::int[]) ORDER BY idexpediente`.execute(bd.db);
  const l = await sql`SELECT * FROM expedientes_legacy.tbe2eenlaces ORDER BY idenlace`.execute(
    bd.db,
  );
  const q = await sql`SELECT * FROM expedientes_legacy.tbe2ecola ORDER BY idcola`.execute(bd.db);
  const u = await sql`SELECT * FROM expedientes_legacy.tbultimocambio ORDER BY id`.execute(bd.db);
  return JSON.stringify([e.rows, c.rows, l.rows, q.rows, u.rows]);
}

async function rechaza(
  id: number | string,
  estadoHttp: number,
  mensaje: string | RegExp,
  headers?: Record<string, string>,
) {
  const antes = await instantanea();
  const res = await alternar(id, headers);
  expect(res.statusCode, res.body).toBe(estadoHttp);
  if (typeof mensaje === "string") expect(res.json().error).toBe(mensaje);
  else expect(res.json().error).toMatch(mensaje);
  expect(await instantanea()).toBe(antes);
  expect(llamadas).toEqual([]);
}

describe("Enlazar: la familia entera, desde cualquier miembro", () => {
  it("desde un basado de un lote enlaza todo el árbol de su raíz, en el orden del legacy", async () => {
    const carla = await lanzaderaDe(TRAMITADORA);
    const res = await alternar(BAS_LOTE);
    expect(res.statusCode, res.body).toBe(200);
    expect(res.json()).toEqual({ accion: "enlazar", cantidad: 5, enlazado: true });
    expect(mensajeResultado(res.json())).toBe("5 expedientes vinculados a E2E");

    // MAX(TbExpedientes.OrdinalE2E) = 500, una sola vez; el ordinal es MAX + posición en la familia.
    const esperado = FAMILIA.map((id, i) => ({
      idexpediente: id,
      ordinale2e: MAX_PREVIO + i + 1,
      alta: FECHA_FIJA,
      baja: null,
      idusuarioalta: carla,
      idusuariobaja: null,
      motivobaja: null,
    }));
    expect(await enlaces()).toEqual(esperado);
    expect(await ordinales()).toEqual({
      [AM]: 501,
      [LOTE_A]: 502,
      [LOTE_B]: 503,
      [BAS_AM]: 504,
      [BAS_LOTE]: 505,
      [IND]: null,
      [OTRO_AM]: MAX_PREVIO,
    });
  });

  it("escribe la caché de cada miembro (Sí y el ordinal como texto) y no toca a los demás", async () => {
    await alternar(AM);
    for (const [i, id] of FAMILIA.entries()) {
      expect(await cache(id)).toEqual({ enlazadoe2e: "Sí", ordinale2e: String(501 + i) });
    }
    expect(await cache(IND)).toBeUndefined();
    expect(await cache(OTRO_AM)).toBeUndefined();
  });

  it("si el expediente ya tenía fila en la caché, solo cambia enlazadoe2e y ordinale2e", async () => {
    await sql`INSERT INTO expedientes_legacy.tbexpedientesconentidades
      (idexpediente, ejercito, cadenacontratistas, tipoparalista)
      VALUES (${LOTE_A}, 'Tierra', 'ALFA', NULL)`.execute(bd.db);
    await alternar(AM);
    const { rows } = await sql`SELECT ejercito, cadenacontratistas, tipoparalista,
      enlazadoe2e, ordinale2e FROM expedientes_legacy.tbexpedientesconentidades
      WHERE idexpediente = ${LOTE_A}`.execute(bd.db);
    expect(rows).toEqual([
      {
        ejercito: "Tierra",
        cadenacontratistas: "ALFA",
        tipoparalista: null,
        enlazadoe2e: "Sí",
        ordinale2e: "502",
      },
    ]);
  });

  it("si no tenía fila, se crea solo con las columnas E2E", async () => {
    await alternar(IND);
    const { rows } = await sql<Record<string, unknown>>`
      SELECT * FROM expedientes_legacy.tbexpedientesconentidades WHERE idexpediente = ${IND}`.execute(
      bd.db,
    );
    const llenas = Object.entries(rows[0] ?? {}).filter(([, v]) => v !== null);
    expect(Object.fromEntries(llenas)).toEqual({
      idexpediente: IND,
      enlazadoe2e: "Sí",
      ordinale2e: "501",
    });
  });

  it("crear una fila parcial deja una traza con sus ids; actualizar una existente, no", async () => {
    await sql`INSERT INTO expedientes_legacy.tbexpedientesconentidades (idexpediente, ejercito)
      VALUES (${AM}, 'Tierra')`.execute(bd.db);
    const warn = vi.fn();
    await bd.db.transaction().execute(async (trx) => {
      await registrarEnlaceE2E(trx, [AM, IND], { warn });
    });
    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn.mock.calls[0]?.[0]).toEqual({ expedientes: [IND] });
    expect(String(warn.mock.calls[0]?.[1])).toMatch(/parcial/i);

    warn.mockClear();
    await bd.db.transaction().execute(async (trx) => {
      await registrarEnlaceE2E(trx, [AM, IND], { warn });
    });
    expect(warn).not.toHaveBeenCalled();
  });

  it("ante un ciclo en los padres, la raíz es el primer repetido y nadie se repite", async () => {
    await sql`UPDATE expedientes_legacy.tbexpedientes SET idexpedientepadre = ${LOTE_A}
      WHERE idexpediente = ${AM}`.execute(bd.db);
    const res = await alternar(LOTE_A);
    expect(res.json()).toEqual({ accion: "enlazar", cantidad: 5, enlazado: true });
    expect((await enlaces()).map((l) => l.idexpediente)).toEqual([
      LOTE_A,
      AM,
      BAS_LOTE,
      LOTE_B,
      BAS_AM,
    ]);
  });

  it("con un padre que no existe: 409 y no escribe nada", async () => {
    await sql`UPDATE expedientes_legacy.tbexpedientes SET idexpedientepadre = 99999999
      WHERE idexpediente = ${AM}`.execute(bd.db);
    await rechaza(BAS_LOTE, 409, MENSAJES_E2E.sinFamilia);
  });

  it("un individual sin hijos es una familia de uno", async () => {
    const res = await alternar(IND);
    expect(res.json()).toEqual({ accion: "enlazar", cantidad: 1, enlazado: true });
    expect((await enlaces()).map((l) => [l.idexpediente, l.ordinale2e])).toEqual([[IND, 501]]);
  });

  it("los hijos se ordenan por OrdinalE2E (los nulos al final) y después por id", async () => {
    await sql`UPDATE expedientes_legacy.tbexpedientes SET ordinale2e = 5
      WHERE idexpediente = ${BAS_AM}`.execute(bd.db);
    await sql`UPDATE expedientes_legacy.tbexpedientes SET ordinale2e = 3
      WHERE idexpediente = ${LOTE_B}`.execute(bd.db);
    await alternar(AM);
    // Hijos de AM: LOTE_B (3), BAS_AM (5), LOTE_A (nulo); luego los de LOTE_A.
    expect((await enlaces()).map((l) => l.idexpediente)).toEqual([
      AM,
      LOTE_B,
      BAS_AM,
      LOTE_A,
      BAS_LOTE,
    ]);
  });
});

describe("familias a medias", () => {
  async function enlazarYa(id: number, ordinal: number) {
    await sql`INSERT INTO expedientes_legacy.tbe2eenlaces
      (idexpediente, ordinale2e, fechaalta, idusuarioalta)
      VALUES (${id}, ${ordinal}, '2026-01-01 00:00:00', 1)`.execute(bd.db);
    await sql`UPDATE expedientes_legacy.tbexpedientes SET ordinale2e = ${ordinal}
      WHERE idexpediente = ${id}`.execute(bd.db);
  }

  it("desde un miembro sin enlace, enlaza los que faltan: el ordinal usa la posición, con huecos", async () => {
    await enlazarYa(LOTE_A, 7);
    const res = await alternar(AM);
    expect(res.json()).toEqual({ accion: "enlazar", cantidad: 4, enlazado: true });
    const nuevos = (await enlaces()).slice(1);
    // Posiciones 1, 3, 4 y 5 (la 2, LOTE_A, ya estaba enlazado): MAX(500)+i.
    expect(nuevos.map((l) => [l.idexpediente, l.ordinale2e])).toEqual([
      [AM, 501],
      [LOTE_B, 503],
      [BAS_AM, 504],
      [BAS_LOTE, 505],
    ]);
    expect((await ordinales())[LOTE_A]).toBe(7);
    expect((await enlaces())[0]).toMatchObject({ idexpediente: LOTE_A, ordinale2e: 7, baja: null });
  });

  it("la cola recibe la familia completa, con los ordinales y cuáles son nuevos", async () => {
    await enlazarYa(LOTE_A, 7);
    await alternar(AM);
    expect(llamadas).toHaveLength(1);
    expect(llamadas[0]).toMatchObject({
      raiz: AM,
      tipoOrigen: "Auto",
      idUsuario: await lanzaderaDe(TRAMITADORA),
      miembros: [
        { id: AM, ordinal: 501, nuevo: true },
        { id: LOTE_A, ordinal: 7, nuevo: false },
        { id: LOTE_B, ordinal: 503, nuevo: true },
        { id: BAS_AM, ordinal: 504, nuevo: true },
        { id: BAS_LOTE, ordinal: 505, nuevo: true },
      ],
    });
  });

  it("pulsar un miembro que ya está enlazado desvincula solo los miembros con enlace vivo", async () => {
    await enlazarYa(LOTE_A, 7);
    const res = await alternar(LOTE_A);
    expect(res.json()).toEqual({ accion: "desvincular", cantidad: 1, enlazado: false });
    expect(mensajeResultado(res.json())).toBe("1 expedientes desvinculados de E2E");
    expect(llamadas).toEqual([]);
  });

  it("una baja anterior no cuenta como enlace vivo: se vuelve a enlazar con otra fila", async () => {
    await alternar(IND);
    await alternar(IND);
    const res = await alternar(IND);
    expect(res.json()).toEqual({ accion: "enlazar", cantidad: 1, enlazado: true });
    const filas = await enlaces();
    expect(filas.map((l) => [l.ordinale2e, l.baja])).toEqual([
      [501, FECHA_FIJA],
      [501, null],
    ]);
  });
});

describe("Desvincular", () => {
  it("da de baja cada enlace vivo de la familia y deja el ordinal a NULL", async () => {
    const carla = await lanzaderaDe(TRAMITADORA);
    await alternar(AM);
    const res = await alternar(LOTE_B);
    expect(res.json()).toEqual({ accion: "desvincular", cantidad: 5, enlazado: false });
    expect(mensajeResultado(res.json())).toBe("5 expedientes desvinculados de E2E");
    expect(await enlaces()).toEqual(
      FAMILIA.map((id, i) => ({
        idexpediente: id,
        ordinale2e: 501 + i,
        alta: FECHA_FIJA,
        baja: FECHA_FIJA,
        idusuarioalta: carla,
        idusuariobaja: carla,
        motivobaja: "Manual desde Gestión",
      })),
    );
    expect(await ordinales(FAMILIA)).toEqual(Object.fromEntries(FAMILIA.map((id) => [id, null])));
    for (const id of FAMILIA) {
      expect(await cache(id)).toEqual({ enlazadoe2e: "No", ordinale2e: null });
    }
  });

  it("no encola nada", async () => {
    await alternar(AM);
    expect(llamadas).toHaveLength(1);
    await alternar(AM);
    expect(llamadas).toHaveLength(1);
    const { rows } = await sql`SELECT 1 FROM expedientes_legacy.tbe2ecola`.execute(bd.db);
    expect(rows).toEqual([]);
  });

  it("la caché de un miembro sin enlace conserva su ordinal residual, como el legacy", async () => {
    await alternar(AM);
    await sql`UPDATE expedientes_legacy.tbe2eenlaces SET fechabaja = '2026-12-01 00:00:00'
      WHERE idexpediente = ${LOTE_B}`.execute(bd.db);
    await alternar(AM);
    // LOTE_B no tenía enlace vivo: no se da de baja, pero su ordinal residual (503) sigue en TbExpedientes y en la caché.
    expect((await ordinales([LOTE_B]))[LOTE_B]).toBe(503);
    expect(await cache(LOTE_B)).toEqual({ enlazadoe2e: "No", ordinale2e: "503" });
    expect((await enlaces()).find((l) => l.idexpediente === LOTE_B)?.baja).toBe(
      "2026-12-01 00:00:00",
    );
  });
});

describe("estado del enlace (GET)", () => {
  it("responde si hay un enlace vivo; la baja y el ordinal residual no cuentan", async () => {
    expect((await estado(AM)).json()).toEqual({ enlazado: false });
    await alternar(AM);
    expect((await estado(AM)).json()).toEqual({ enlazado: true });
    await alternar(AM);
    expect((await estado(AM)).json()).toEqual({ enlazado: false });
  });

  it("404 si no existe y 400 si el id no vale", async () => {
    expect((await estado(987654)).statusCode).toBe(404);
    expect((await estado("abc")).statusCode).toBe(400);
  });
});

describe("rechazos: no cambian nada", () => {
  it("sin sesión: 401", async () => {
    expect((await app.inject({ method: "POST", url: url(AM) })).statusCode).toBe(401);
  });

  it("un perfil Consulta (permiso Técnico) recibe 403", async () => {
    await rechaza(AM, 403, MENSAJES_E2E.soloPerfil, await sesionDe(app, CONSULTA));
  });

  it("una cuenta con perfil Responsable (permiso Tramitador) también puede", async () => {
    const res = await alternar(AM, await sesionDe(app, MARTA));
    expect(res.statusCode, res.body).toBe(200);
  });

  it("un id no válido: 400; un expediente que no existe: 404", async () => {
    await rechaza("abc", 400, /identificador/);
    await rechaza(987654, 404, MENSAJES_E2E.noEncontrado);
  });

  it("sin id de Lanzadera: 409 al enlazar y al desvincular, sin escribir nada", async () => {
    await sql`UPDATE expedientes.usuarios SET id_lanzadera = NULL WHERE email = ${TRAMITADORA}`.execute(
      bd.db,
    );
    await rechaza(AM, 409, MENSAJES_E2E.sinLanzadera);
    // Con un enlace ya vivo (de otra persona) tampoco se puede desvincular.
    await sql`INSERT INTO expedientes_legacy.tbe2eenlaces (idexpediente, ordinale2e, fechaalta, idusuarioalta)
      VALUES (${AM}, 1, '2026-01-01 00:00:00', 1)`.execute(bd.db);
    await rechaza(AM, 409, MENSAJES_E2E.sinLanzadera);
  });

  it("choque de ordinal único: 409 pidiendo reintentar y todo deshecho, sin reintento automático", async () => {
    await sql`CREATE OR REPLACE FUNCTION expedientes_legacy.e2e_fallo() RETURNS trigger
      LANGUAGE plpgsql AS $$ BEGIN
        UPDATE expedientes_legacy.tbexpedientes SET ordinale2e = NEW.ordinale2e + 1
        WHERE idexpediente = ${sql.raw(String(IND))} AND ordinale2e IS NULL;
        RETURN NEW; END $$`.execute(bd.db);
    await sql`CREATE TRIGGER e2e_fallo BEFORE INSERT ON expedientes_legacy.tbe2eenlaces
      FOR EACH ROW EXECUTE FUNCTION expedientes_legacy.e2e_fallo()`.execute(bd.db);
    try {
      const antes = await instantanea();
      const res = await alternar(AM);
      expect(res.statusCode, res.body).toBe(409);
      expect(res.json().error).toBe(MENSAJES_E2E.choqueOrdinal);
      expect(res.json().error).toMatch(/vuelva a intentarlo/);
      expect(await instantanea()).toBe(antes);
      expect(llamadas).toEqual([]);
    } finally {
      await sql`DROP TRIGGER IF EXISTS e2e_fallo ON expedientes_legacy.tbe2eenlaces`.execute(bd.db);
      await sql`DROP FUNCTION IF EXISTS expedientes_legacy.e2e_fallo()`.execute(bd.db);
    }
  });

  it("si la cola falla, la transacción entera se deshace", async () => {
    await app.close();
    app = await montarApp({
      encolar: async () => {
        throw new Error("cola caída");
      },
    });
    cookie = await sesionDe(app, TRAMITADORA);
    const antes = await instantanea();
    expect((await alternar(AM)).statusCode).toBe(500);
    expect(await instantanea()).toBe(antes);
  });

  it("no registra el último cambio (Enlazar y Desvincular no llaman a RegistrarUltimoCambio)", async () => {
    await alternar(AM);
    await alternar(AM);
    expect(
      (await sql`SELECT 1 FROM expedientes_legacy.tbultimocambio`.execute(bd.db)).rows,
    ).toEqual([]);
    const { rows } = await sql`SELECT 1 FROM expedientes_legacy.tbexpedientes
      WHERE idexpediente = ${AM} AND (fechacreacion IS NOT NULL OR fechaultimocambio IS NOT NULL)`.execute(
      bd.db,
    );
    expect(rows).toEqual([]);
  });
});

describe("suplantación", () => {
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
      payload: { sujetoId: id, motivo: "Revisar un enlace de E2E", minutos: 30 },
    });
    expect(inicio.statusCode, inicio.body).toBe(201);
    if (modo === "actuar") {
      const a = await app.inject({
        method: "POST",
        url: "/api/suplantacion/actuar",
        headers,
        payload: { motivo: "Enlazar una familia a E2E" },
      });
      expect(a.statusCode, a.body).toBe(200);
    }
    return headers;
  }

  it("«Ver como» no escribe: 403 de solo lectura", async () => {
    await rechaza(AM, 403, /^Solo lectura/, await suplantar("ver"));
  });

  it("«Actuar como» sin confirmar da 428; confirmando, escribe y registra al sujeto", async () => {
    const headers = await suplantar("actuar");
    await rechaza(AM, 428, /./, headers);
    const res = await alternar(AM, { ...headers, "x-confirmar-actuar": "1" });
    expect(res.statusCode, res.body).toBe(200);
    const carla = await lanzaderaDe(TRAMITADORA);
    expect((await enlaces()).every((l) => l.idusuarioalta === carla)).toBe(true);
    expect(llamadas[0]?.idUsuario).toBe(carla);
  });
});

describe("cola de exportación E2E (puerto)", () => {
  it("el adaptador del MVP no escribe en TbE2ECola y deja una traza", async () => {
    await app.close();
    app = await montarApp();
    cookie = await sesionDe(app, TRAMITADORA);
    expect((await alternar(AM)).statusCode).toBe(200);
    expect((await sql`SELECT 1 FROM expedientes_legacy.tbe2ecola`.execute(bd.db)).rows).toEqual([]);

    const info = vi.fn();
    await bd.db.transaction().execute(async (trx) => {
      await adaptadorColaMvp.encolar(trx, {
        raiz: AM,
        miembros: [{ id: AM, ordinal: 1, nuevo: true }],
        tipoOrigen: "Auto",
        idUsuario: 1,
        log: { info },
      });
    });
    expect(info).toHaveBeenCalledTimes(1);
    expect(String(info.mock.calls[0]?.[1])).toMatch(/cola/i);
  });
});
