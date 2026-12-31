import type { FastifyInstance } from "fastify";
import { sql } from "kysely";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { buildApp } from "../src/server/app.js";
import { generarJsonE2E } from "../src/server/e2e-json/index.js";
import { sembrarUsuarios } from "../src/server/identidad/provisional/seed-usuarios.js";
import { sembrar } from "../src/server/seed-datos.js";
import {
  FILAS_COLA_AHORA,
  MENSAJES_GESTOR_E2E,
  MOTIVO_BAJA_GESTOR,
  mensajeDesvincularGestor,
} from "../src/shared/e2e-gestor.js";
import { PASSWORD_PRUEBAS } from "./contrasena-pruebas.js";
import {
  ADMIN1,
  CONSULTA,
  limpiarEstado,
  SESSION_SECRET,
  sesionDe,
  TRAMITADORA,
} from "./helpers.js";
import { type BdTemporal, crearBd } from "./pg.js";

/*
 * Gestor E2E (Form_FormE2EGestionEnlaces; FormE2EGestionEnlacesLogic.bas:372-493; ManualE2EExport.bas:71-209;
 * E2EColaHtmlSnapshot.bas:217-477): lista de enlaces, «Exportar a E2E ahora», «Generar JSON»,
 * «Desvincular» y panel de cola, solo para personas tramitadoras.
 */

let bd: BdTemporal;
let app: FastifyInstance;
let cookie: { cookie: string };

const AM = 9501; // raíz de la familia
const LOTE_A = 9502; // hijo de AM
const LOTE_B = 9503; // hijo de AM
const BAS = 9504; // hijo de LOTE_A
const IND = 9511; // individual
const IND2 = 9521; // individual, con enlace histórico
const SIN_ENLACE = 9531;
const FAMILIA = [AM, LOTE_A, LOTE_B, BAS];
const IDS = [AM, LOTE_A, LOTE_B, BAS, IND, IND2, SIN_ENLACE];
const INSTANTE = new Date("2026-12-14T10:00:00Z"); // 11:00:00 en Madrid
const FECHA_FIJA = "2026-12-14 11:00:00";
const SECUENCIA = "expedientes_legacy.tbreservaordinale2ecola_id_seq";

type Datos = { titulo?: string; codexp?: string; nemotecnico?: string };

async function crear(
  id: number,
  flags: [string, string, string, string],
  padre: number | null,
  datos: Datos = {},
) {
  const [esam, eslote, esbasado, esexpediente] = flags;
  await sql`INSERT INTO expedientes_legacy.tbexpedientes
    (idexpediente, idexpedientepadre, titulo, codexp, nemotecnico, esam, eslote, esbasado, esexpediente)
    VALUES (${id}, ${padre}, ${datos.titulo ?? `Título ${id}`}, ${datos.codexp ?? `GE/${id}`},
            ${datos.nemotecnico ?? `GE${id}`}, ${esam}, ${eslote}, ${esbasado}, ${esexpediente})`.execute(
    bd.db,
  );
}

type Enlace = {
  idexpediente: number;
  alta: string;
  baja?: string;
  motivo?: string;
  ordinal?: number;
};
async function enlazarDirecto(e: Enlace) {
  await sql`INSERT INTO expedientes_legacy.tbe2eenlaces
    (idexpediente, ordinale2e, fechaalta, fechabaja, idusuarioalta, idusuariobaja, motivobaja)
    VALUES (${e.idexpediente}, ${e.ordinal ?? null}, ${e.alta}::timestamp,
            ${e.baja ?? null}::timestamp, 1, ${e.baja ? 1 : null}, ${e.motivo ?? null})`.execute(
    bd.db,
  );
}

async function montar(): Promise<FastifyInstance> {
  await sembrarUsuarios(bd.db, PASSWORD_PRUEBAS, PASSWORD_PRUEBAS);
  return buildApp({
    commit: "test",
    db: bd.db,
    sessionSecret: SESSION_SECRET,
    ahora: () => INSTANTE,
  });
}

async function datosDe(email: string) {
  return bd.db
    .selectFrom("expedientes.usuarios")
    .select(["id", "id_lanzadera", "usuario_red", "nombre"])
    .where("email", "=", email)
    .executeTakeFirstOrThrow();
}

async function suplantar(modo: "ver" | "actuar") {
  const headers = await sesionDe(app, ADMIN1);
  const { id } = await datosDe(TRAMITADORA);
  const inicio = await app.inject({
    method: "POST",
    url: "/api/suplantacion",
    headers,
    payload: { sujetoId: id, motivo: "Revisar el Gestor E2E", minutos: 30 },
  });
  expect(inicio.statusCode, inicio.body).toBe(201);
  if (modo === "actuar") {
    const a = await app.inject({
      method: "POST",
      url: "/api/suplantacion/actuar",
      headers,
      payload: { motivo: "Exportar a E2E" },
    });
    expect(a.statusCode, a.body).toBe(200);
  }
  return headers;
}

beforeAll(async () => {
  bd = await crearBd();
  await sembrar(bd.db);
  // `lanzadera_legacy.tbusuariosaplicaciones` (réplica 0017) está vacía: el JSON saca los responsables a null.
});
afterAll(async () => {
  await bd.cerrar();
});
beforeEach(async () => {
  await limpiarEstado(bd.db);
  // Los ids de enlace de cada prueba empiezan en 1.
  await sql`TRUNCATE expedientes_legacy.tbe2eenlaces RESTART IDENTITY`.execute(bd.db);
  for (const t of ["tbe2ecola", "tbultimocambio"]) {
    await sql`DELETE FROM ${sql.table(`expedientes_legacy.${t}`)}`.execute(bd.db);
  }
  await sql`DELETE FROM expedientes_legacy.tbexpedientesresponsables
    WHERE idexpediente = ANY(${IDS}::int[])`.execute(bd.db);
  await sql`DELETE FROM expedientes_legacy.tbexpedientes
    WHERE idexpediente = ANY(${IDS}::int[])`.execute(bd.db);
  await sql`SELECT setval(${SECUENCIA}, 800, true)`.execute(bd.db);
  await sql`SELECT setval('expedientes_legacy.tbexpedientes_ordinale2e_seq', 900, true)`.execute(
    bd.db,
  );
  await crear(AM, ["Sí", "No", "No", "No"], null, {
    titulo: "Suministro de ÁRBOLES al 50%",
    nemotecnico: "ARB-AM",
    codexp: "GE/9501",
  });
  await crear(LOTE_A, ["No", "Sí", "No", "No"], AM);
  await crear(LOTE_B, ["No", "Sí", "No", "No"], AM);
  await crear(BAS, ["No", "No", "Sí", "No"], LOTE_A);
  await crear(IND, ["No", "No", "No", "Sí"], null, {
    titulo: "Mantenimiento general",
    nemotecnico: "MANT",
    codexp: "GE/9511",
  });
  await crear(IND2, ["No", "No", "No", "Sí"], null, {
    titulo: "Radar de vigilancia",
    nemotecnico: "RADAR",
    codexp: "GE/9521",
  });
  await crear(SIN_ENLACE, ["No", "No", "No", "Sí"], null);
  await sql`UPDATE expedientes_legacy.tbexpedientes SET ordinale2e = NULL`.execute(bd.db);
  app = await montar();
  cookie = await sesionDe(app, TRAMITADORA);
});
afterEach(async () => {
  await app.close();
});

/** Los cuatro enlaces del escenario de la lista: ids 1 a 4 (`idenlace`). */
async function sembrarEnlaces() {
  await enlazarDirecto({ idexpediente: AM, alta: "2026-12-10 09:00:00", ordinal: 801 }); // 1
  await enlazarDirecto({ idexpediente: IND, alta: "2026-12-12 08:00:00", ordinal: 802 }); // 2
  await enlazarDirecto({
    idexpediente: IND2,
    alta: "2026-12-12 08:00:00", // misma fecha que el 2: desempata el id
    baja: "2026-12-13 10:00:00",
    motivo: MOTIVO_BAJA_GESTOR,
    ordinal: 803,
  }); // 3
  await enlazarDirecto({ idexpediente: LOTE_A, alta: "2026-12-11 09:00:00", ordinal: 804 }); // 4: hijo, no es raíz
  await enlazarDirecto({
    idexpediente: AM,
    alta: "2026-11-01 09:00:00",
    baja: "2026-11-20 09:00:00",
    motivo: "Manual desde Gestión",
    ordinal: 700,
  }); // 5: episodio anterior de la misma raíz
}

const get = (url: string, headers: Record<string, string> = cookie) =>
  app.inject({ method: "GET", url, headers });
const post = (url: string, headers: Record<string, string> = cookie) =>
  app.inject({ method: "POST", url, headers });

describe("GET /api/e2e/enlaces", () => {
  it("solo para personas tramitadoras: un técnico recibe 403; sin sesión, 401", async () => {
    const tecnico = await sesionDe(app, CONSULTA);
    const res = await get("/api/e2e/enlaces", tecnico);
    expect(res.statusCode).toBe(403);
    expect(res.json()).toEqual({ error: MENSAJES_GESTOR_E2E.soloPerfil });
    expect((await get("/api/e2e/enlaces", {})).statusCode).toBe(401);
  });

  it("por defecto, los Activos: solo raíces con enlace vivo, F. alta descendente", async () => {
    await sembrarEnlaces();
    const res = await get("/api/e2e/enlaces");
    expect(res.statusCode, res.body).toBe(200);
    const cuerpo = res.json();
    expect(cuerpo.modo).toBe("activos");
    // El enlace 4 es de un lote (IDExpedientePadre no nulo): no se lista.
    expect(cuerpo.filas.map((f: { idEnlace: number }) => f.idEnlace)).toEqual([2, 1]);
    expect(cuerpo.filas[1]).toEqual({
      idEnlace: 1,
      idExpediente: AM,
      codExp: "GE/9501",
      nemotecnico: "ARB-AM",
      titulo: "Suministro de ÁRBOLES al 50%",
      ordinal: 801,
      fechaAlta: "2026-12-10 09:00:00",
      fechaBaja: null,
      motivoBaja: null,
      hijos: 2, // LOTE_A y LOTE_B; el basado es nieto y no cuenta (ContarDescendientes)
    });
    expect(cuerpo.filas[0].hijos).toBe(0);
  });

  it("Histórico: solo los dados de baja, con su motivo real; Todos: todo, con desempate por id", async () => {
    await sembrarEnlaces();
    const historico = (await get("/api/e2e/enlaces?modo=historico")).json();
    expect(historico.filas.map((f: { idEnlace: number }) => f.idEnlace)).toEqual([3, 5]);
    expect(historico.filas[0]).toMatchObject({
      fechaBaja: "2026-12-13 10:00:00",
      motivoBaja: MOTIVO_BAJA_GESTOR,
    });
    expect(historico.filas[1].motivoBaja).toBe("Manual desde Gestión");

    const todos = (await get("/api/e2e/enlaces?modo=todos")).json();
    // Los enlaces 2 y 3 comparten F. alta: primero el de id mayor. Siempre el mismo orden.
    expect(todos.filas.map((f: { idEnlace: number }) => f.idEnlace)).toEqual([3, 2, 1, 5]);
  });

  it("q: título o nemotécnico contienen el texto sin distinguir mayúsculas ni tildes; CodExp exacto; id", async () => {
    await sembrarEnlaces();
    const ids = async (q: string) =>
      (await get(`/api/e2e/enlaces?modo=todos&q=${encodeURIComponent(q)}`))
        .json()
        .filas.map((f: { idExpediente: number }) => f.idExpediente);
    expect(await ids("arboles")).toEqual([AM, AM]); // título, sin tildes ni mayúsculas
    expect(await ids("mant")).toEqual([IND]); // nemotécnico
    expect(await ids("  RADAR ")).toEqual([IND2]); // se recorta
    expect(await ids("GE/9511")).toEqual([IND]); // CodExp exacto
    expect(await ids("ge/9511")).toEqual([IND]);
    expect(await ids("GE/95")).toEqual([]); // CodExp no es subcadena
    expect(await ids("9521")).toEqual([IND2]); // id
    expect(await ids("952")).toEqual([]); // el id es exacto
    expect(await ids("no existe")).toEqual([]);
  });

  it("q: «*», «?», «%» y «_» son texto literal, no comodines", async () => {
    await sembrarEnlaces();
    const ids = async (q: string) =>
      (await get(`/api/e2e/enlaces?modo=todos&q=${encodeURIComponent(q)}`))
        .json()
        .filas.map((f: { idExpediente: number }) => f.idExpediente);
    expect(await ids("50%")).toEqual([AM, AM]);
    expect(await ids("%")).toEqual([AM, AM]);
    expect(await ids("*")).toEqual([]);
    expect(await ids("?")).toEqual([]);
    expect(await ids("_")).toEqual([]);
    expect(await ids("a' OR '1'='1")).toEqual([]);
  });

  it("modo o parámetros no válidos: 400", async () => {
    const res = await get("/api/e2e/enlaces?modo=ayer");
    expect(res.statusCode).toBe(400);
    expect(res.json().error).toMatch(/^Parámetros no válidos: modo/);
    expect((await get("/api/e2e/enlaces?otro=1")).statusCode).toBe(400);
  });

  it("«Ver como» puede consultar la lista", async () => {
    await sembrarEnlaces();
    const res = await get("/api/e2e/enlaces", await suplantar("ver"));
    expect(res.statusCode, res.body).toBe(200);
    expect(res.json().filas).toHaveLength(2);
  });
});

describe("GET /api/e2e/enlaces/:id/familia", () => {
  it("la familia en el orden del legacy, con el nivel, el tipo y qué miembros están enlazados", async () => {
    await enlazarDirecto({ idexpediente: AM, alta: "2026-12-10 09:00:00", ordinal: 5 });
    await enlazarDirecto({ idexpediente: LOTE_A, alta: "2026-12-10 09:00:00", ordinal: 6 });
    await sql`UPDATE expedientes_legacy.tbexpedientes SET ordinale2e = 5 WHERE idexpediente = ${AM}`.execute(
      bd.db,
    );
    await sql`UPDATE expedientes_legacy.tbexpedientes SET ordinale2e = 6 WHERE idexpediente = ${LOTE_A}`.execute(
      bd.db,
    );
    // Se puede pedir por cualquier miembro: devuelve la familia de su raíz.
    const res = await get(`/api/e2e/enlaces/${BAS}/familia`);
    expect(res.statusCode, res.body).toBe(200);
    expect(res.json()).toEqual({
      raiz: AM,
      enlazados: 2,
      miembros: [
        {
          idExpediente: AM,
          idPadre: null,
          nivel: 0,
          tipo: "acuerdo_marco",
          nemotecnico: "ARB-AM",
          titulo: "Suministro de ÁRBOLES al 50%",
          ordinal: 5,
          enlazado: true,
        },
        {
          idExpediente: LOTE_A,
          idPadre: AM,
          nivel: 1,
          tipo: "lote",
          nemotecnico: `GE${LOTE_A}`,
          titulo: `Título ${LOTE_A}`,
          ordinal: 6,
          enlazado: true,
        },
        {
          idExpediente: LOTE_B,
          idPadre: AM,
          nivel: 1,
          tipo: "lote",
          nemotecnico: `GE${LOTE_B}`,
          titulo: `Título ${LOTE_B}`,
          ordinal: null,
          enlazado: false,
        },
        {
          idExpediente: BAS,
          idPadre: LOTE_A,
          nivel: 2,
          tipo: "basado",
          nemotecnico: `GE${BAS}`,
          titulo: `Título ${BAS}`,
          ordinal: null,
          enlazado: false,
        },
      ],
    });
  });

  it("técnico 403; id no válido 400; expediente inexistente 404", async () => {
    expect(
      (await get(`/api/e2e/enlaces/${AM}/familia`, await sesionDe(app, CONSULTA))).statusCode,
    ).toBe(403);
    const mal = await get("/api/e2e/enlaces/abc/familia");
    expect(mal.statusCode).toBe(400);
    const no = await get("/api/e2e/enlaces/987654/familia");
    expect(no.statusCode).toBe(404);
    expect(no.json()).toEqual({ error: "Expediente no encontrado." });
  });
});

async function colaCompleta() {
  return (
    await sql<{
      idcola: number;
      idexpediente: number;
      ordinale2e: number;
      hashdetectado: string | null;
      fechadeteccion: string;
      tipoorigen: string;
      estado: string;
      fechaprocesado: string | null;
      idusuarioorigen: number | null;
      jsongenerado: string | null;
      errormessage: string | null;
      estadoimportacion: string;
      fechaverificacion: string | null;
      motivofallo: string | null;
    }>`SELECT idcola, idexpediente, ordinale2e, hashdetectado,
              to_char(fechadeteccion, 'YYYY-MM-DD HH24:MI:SS') AS fechadeteccion, tipoorigen, estado,
              to_char(fechaprocesado, 'YYYY-MM-DD HH24:MI:SS') AS fechaprocesado, idusuarioorigen,
              jsongenerado, errormessage, estadoimportacion,
              to_char(fechaverificacion, 'YYYY-MM-DD HH24:MI:SS') AS fechaverificacion, motivofallo
       FROM expedientes_legacy.tbe2ecola ORDER BY idcola`.execute(bd.db)
  ).rows;
}

async function hashesYOrdinales() {
  return JSON.stringify(
    (
      await sql`SELECT idexpediente, hashactual, hashultimaexportacion
        FROM expedientes_legacy.tbexpedientes
        WHERE idexpediente = ANY(${IDS}::int[]) ORDER BY idexpediente`.execute(bd.db)
    ).rows,
  );
}

/** Todo lo que Exportar o Desvincular pueden tocar, para comprobar que un rechazo no cambia nada. */
async function instantanea() {
  const e = await sql`SELECT * FROM expedientes_legacy.tbexpedientes
    WHERE idexpediente = ANY(${IDS}::int[]) ORDER BY idexpediente`.execute(bd.db);
  const l = await sql`SELECT * FROM expedientes_legacy.tbe2eenlaces ORDER BY idenlace`.execute(
    bd.db,
  );
  const q = await sql`SELECT * FROM expedientes_legacy.tbe2ecola ORDER BY idcola`.execute(bd.db);
  return JSON.stringify([e.rows, l.rows, q.rows]);
}

describe("POST /api/expedientes/:id/e2e/exportar («Exportar a E2E ahora»)", () => {
  const exportar = (id: number | string, headers: Record<string, string> = cookie) =>
    post(`/api/expedientes/${id}/e2e/exportar`, headers);

  async function vincularFamilia() {
    await enlazarDirecto({ idexpediente: AM, alta: "2026-12-10 09:00:00", ordinal: 1 });
    await sql`UPDATE expedientes_legacy.tbexpedientes SET ordinale2e = 1 WHERE idexpediente = ${AM}`.execute(
      bd.db,
    );
    await sql`UPDATE expedientes_legacy.tbexpedientes SET ordinale2e = 2 WHERE idexpediente = ${LOTE_A}`.execute(
      bd.db,
    );
    await sql`UPDATE expedientes_legacy.tbexpedientes SET ordinale2e = 3 WHERE idexpediente = ${LOTE_B}`.execute(
      bd.db,
    );
    await sql`UPDATE expedientes_legacy.tbexpedientes SET ordinale2e = 4 WHERE idexpediente = ${BAS}`.execute(
      bd.db,
    );
  }

  async function rechaza(
    id: number | string,
    estado: number,
    mensaje: string | RegExp,
    headers?: Record<string, string>,
  ) {
    const antes = await instantanea();
    const res = await exportar(id, headers);
    expect(res.statusCode, res.body).toBe(estado);
    if (typeof mensaje === "string") expect(res.json().error).toBe(mensaje);
    else expect(res.json().error).toMatch(mensaje);
    expect(await instantanea()).toBe(antes);
  }

  it("escribe la fila de la cola exactamente como el Access: Manual, Pendiente, sin fichero y sin hashes", async () => {
    await vincularFamilia();
    const tramitadora1 = await datosDe(TRAMITADORA);
    const hashesAntes = await hashesYOrdinales();

    const res = await exportar(AM);
    expect(res.statusCode, res.body).toBe(200);
    const filas = await colaCompleta();
    expect(filas).toHaveLength(1);
    const fila = filas[0];

    const { json, hash } = await generarJsonE2E(bd.db, FAMILIA, {
      generadoEn: INSTANTE,
      usuario: tramitadora1.usuario_red ?? tramitadora1.nombre,
      ordinal: 801,
    });
    expect(fila).toEqual({
      idcola: fila?.idcola,
      idexpediente: AM,
      ordinale2e: 801, // nextval de la secuencia (800 + 1), no MAX + 1
      hashdetectado: hash,
      fechadeteccion: FECHA_FIJA,
      tipoorigen: "Manual",
      estado: "Pendiente",
      fechaprocesado: null,
      idusuarioorigen: tramitadora1.id_lanzadera,
      jsongenerado: json,
      errormessage: null,
      estadoimportacion: "Pendiente",
      fechaverificacion: null,
      motivofallo: null,
    });
    // No toca HashActual ni HashUltimaExportacion (ni los enlaces).
    expect(await hashesYOrdinales()).toBe(hashesAntes);
    expect(res.json()).toEqual({
      idCola: fila?.idcola,
      idExpediente: AM,
      ordinal: 801,
      miembros: 4,
      mensaje: MENSAJES_GESTOR_E2E.exportado,
    });
    expect(res.json().mensaje).toMatch(/encolado/);
    expect(res.json().mensaje).not.toMatch(/enviado/i);
  });

  it("desde un miembro de la familia con enlace vivo, la fila es de la raíz; dos pulsaciones, dos filas", async () => {
    await vincularFamilia();
    await enlazarDirecto({ idexpediente: BAS, alta: "2026-12-10 09:00:00", ordinal: 4 });
    expect((await exportar(BAS)).statusCode).toBe(200);
    expect((await exportar(AM)).statusCode).toBe(200);
    const filas = await colaCompleta();
    expect(filas.map((f) => [f.idexpediente, f.ordinale2e, f.estado, f.tipoorigen])).toEqual([
      [AM, 801, "Pendiente", "Manual"],
      [AM, 802, "Pendiente", "Manual"],
    ]);
    // Sin deduplicar: el mismo contenido (mismo hash) dos veces.
    expect(filas[0]?.hashdetectado).toBe(filas[1]?.hashdetectado);
    // El JSON de cada fila lleva su propio ordinal en el meta (IDExportacion e IDBatch).
    expect(JSON.parse(filas[0]?.jsongenerado ?? "{}").meta.IDExportacion).toBe(801);
    expect(JSON.parse(filas[1]?.jsongenerado ?? "{}").meta.IDExportacion).toBe(802);
  });

  it("los miembros sin OrdinalE2E lo reciben al construir el JSON, como el legacy", async () => {
    await vincularFamilia();
    await sql`UPDATE expedientes_legacy.tbexpedientes SET ordinale2e = NULL
      WHERE idexpediente = ${LOTE_B}`.execute(bd.db);
    expect((await exportar(AM)).statusCode).toBe(200);
    const { rows } = await sql<{ o: number }>`SELECT ordinale2e AS o
      FROM expedientes_legacy.tbexpedientes WHERE idexpediente = ${LOTE_B}`.execute(bd.db);
    expect(rows[0]?.o).toBe(901); // nextval de tbexpedientes_ordinale2e_seq
    const fila = (await colaCompleta())[0];
    expect(JSON.parse(fila?.jsongenerado ?? "{}").data).toHaveLength(4);
  });

  it("sin enlace vivo: 409 «Expediente no vinculado a E2E» y no escribe nada", async () => {
    await rechaza(SIN_ENLACE, 409, MENSAJES_GESTOR_E2E.noVinculado);
    await enlazarDirecto({
      idexpediente: IND2,
      alta: "2026-12-01 09:00:00",
      baja: "2026-12-02 09:00:00",
      motivo: "x",
    });
    await rechaza(IND2, 409, "Expediente no vinculado a E2E");
  });

  it("un id no válido: 400; un expediente que no existe: 404", async () => {
    await rechaza("abc", 400, "El identificador del expediente no es válido.");
    await rechaza(987654, 404, "Expediente no encontrado.");
  });

  it("un técnico recibe 403 y no se escribe nada", async () => {
    await vincularFamilia();
    await rechaza(AM, 403, MENSAJES_GESTOR_E2E.soloPerfil, await sesionDe(app, CONSULTA));
  });

  it("sin id de Lanzadera: 409 y no escribe nada", async () => {
    await vincularFamilia();
    await sql`UPDATE expedientes.usuarios SET id_lanzadera = NULL WHERE email = ${TRAMITADORA}`.execute(
      bd.db,
    );
    await rechaza(AM, 409, MENSAJES_GESTOR_E2E.sinLanzadera);
  });

  it("«Ver como» no escribe (403 de solo lectura); «Actuar como» exige confirmar y registra al sujeto", async () => {
    await vincularFamilia();
    await rechaza(AM, 403, /^Solo lectura/, await suplantar("ver"));
    const headers = await suplantar("actuar");
    await rechaza(AM, 428, /./, headers);
    const res = await exportar(AM, { ...headers, "x-confirmar-actuar": "1" });
    expect(res.statusCode, res.body).toBe(200);
    const tramitadora1 = await datosDe(TRAMITADORA);
    expect((await colaCompleta())[0]?.idusuarioorigen).toBe(tramitadora1.id_lanzadera);
  });
});

describe("POST /api/expedientes/:id/e2e/json («Generar JSON»)", () => {
  const descargar = (id: number | string, headers: Record<string, string> = cookie) =>
    post(`/api/expedientes/${id}/e2e/json`, headers);

  const ordinalesDe = async (ids: number[]) =>
    Object.fromEntries(
      (
        await sql<{ id: number; o: number | null }>`SELECT idexpediente AS id, ordinale2e AS o
          FROM expedientes_legacy.tbexpedientes WHERE idexpediente = ANY(${ids}::int[])`.execute(
          bd.db,
        )
      ).rows.map((r) => [r.id, r.o]),
    );

  async function ordinalesPrevios() {
    await enlazarDirecto({ idexpediente: AM, alta: "2026-12-10 09:00:00", ordinal: 1 });
    for (const [i, id] of FAMILIA.entries()) {
      await sql`UPDATE expedientes_legacy.tbexpedientes SET ordinale2e = ${i + 1}
        WHERE idexpediente = ${id}`.execute(bd.db);
    }
  }

  it("descarga el JSON de la familia con ordinal 0, en UTF-8 sin BOM y con el nombre del legacy", async () => {
    await ordinalesPrevios();
    const tramitadora1 = await datosDe(TRAMITADORA);
    const esperado = await generarJsonE2E(bd.db, FAMILIA, {
      generadoEn: INSTANTE,
      usuario: tramitadora1.usuario_red ?? tramitadora1.nombre,
      ordinal: 0,
    });

    // Desde un hijo: la familia es la de su raíz y el nombre lleva el id pedido.
    const res = await descargar(LOTE_A);
    expect(res.statusCode, res.body).toBe(200);
    expect(res.headers["content-type"]).toBe("application/json; charset=utf-8");
    expect(res.headers["content-disposition"]).toBe(
      `attachment; filename="E2E_Expediente_${LOTE_A}_20261214110000.json"`,
    );
    const bytes = res.rawPayload;
    expect([...bytes.subarray(0, 3)]).not.toEqual([0xef, 0xbb, 0xbf]);
    expect(bytes.toString("utf8")).toBe(esperado.json);
    expect(Buffer.compare(bytes, Buffer.from(esperado.json, "utf8"))).toBe(0);
    expect(JSON.parse(esperado.json).meta).toMatchObject({ IDExportacion: 0, IDBatch: 0 });
    expect(bytes.toString("utf8")).toContain("ÁRBOLES"); // UTF-8 literal, no Á
  });

  it("asigna y guarda el OrdinalE2E de los miembros que no lo tienen; los que lo tenían lo conservan", async () => {
    await ordinalesPrevios();
    await sql`UPDATE expedientes_legacy.tbexpedientes SET ordinale2e = NULL
      WHERE idexpediente = ANY(${[LOTE_B, BAS]}::int[])`.execute(bd.db);
    const antes = await instantanea();
    const res = await descargar(AM);
    expect(res.statusCode, res.body).toBe(200);

    // nextval de tbexpedientes_ordinale2e_seq (900 + n), en orden de id: LOTE_B (9503), BAS (9504).
    expect(await ordinalesDe(FAMILIA)).toEqual({ [AM]: 1, [LOTE_A]: 2, [LOTE_B]: 901, [BAS]: 902 });
    const miembros = JSON.parse(res.rawPayload.toString("utf8")).data;
    expect(miembros).toHaveLength(4);
    expect(miembros.map((m: { OrdinalE2E: number | null }) => m.OrdinalE2E)).toEqual([
      1, 2, 901, 902,
    ]);
    // Lo único que escribe son esos ordinales: ni cola, ni enlaces, ni último cambio, ni hashes.
    const despues = JSON.parse(await instantanea());
    const previo = JSON.parse(antes);
    expect(despues[1]).toEqual(previo[1]);
    expect(despues[2]).toEqual([]);
    expect(despues[0].map((e: Record<string, unknown>) => ({ ...e, ordinale2e: null }))).toEqual(
      previo[0].map((e: Record<string, unknown>) => ({ ...e, ordinale2e: null })),
    );
    const ultimo = await sql`SELECT 1 FROM expedientes_legacy.tbultimocambio`.execute(bd.db);
    expect(ultimo.rows).toEqual([]);

    // Se guarda aunque lo único que se pidiera fuera la descarga: la segunda vez ya no asigna.
    const otra = await descargar(AM);
    expect(otra.statusCode).toBe(200);
    expect(await ordinalesDe(FAMILIA)).toEqual({ [AM]: 1, [LOTE_A]: 2, [LOTE_B]: 901, [BAS]: 902 });
    expect(otra.rawPayload.toString("utf8")).toBe(res.rawPayload.toString("utf8"));
  });

  it("una familia sin ningún ordinal los recibe todos, sin nulos en data[]", async () => {
    const res = await descargar(BAS);
    expect(res.statusCode, res.body).toBe(200);
    const miembros = JSON.parse(res.rawPayload.toString("utf8")).data;
    expect(miembros.map((m: { OrdinalE2E: number | null }) => m.OrdinalE2E)).toEqual([
      901, 902, 903, 904,
    ]);
  });

  it("vale para un enlace histórico o sin enlace, y no exige id de Lanzadera", async () => {
    await enlazarDirecto({
      idexpediente: AM,
      alta: "2026-12-01 09:00:00",
      baja: "2026-12-02 09:00:00",
      motivo: MOTIVO_BAJA_GESTOR,
    });
    await sql`UPDATE expedientes.usuarios SET id_lanzadera = NULL WHERE email = ${TRAMITADORA}`.execute(
      bd.db,
    );
    const res = await descargar(AM);
    expect(res.statusCode, res.body).toBe(200);
    const miembros = JSON.parse(res.rawPayload.toString("utf8")).data;
    expect(miembros).toHaveLength(4);
    expect(miembros.every((m: { OrdinalE2E: number | null }) => m.OrdinalE2E !== null)).toBe(true);
    expect((await descargar(SIN_ENLACE)).statusCode).toBe(200);
  });

  it("«Ver como» 403 sin escribir; «Actuar como» 428 sin confirmar y con ella, escribe", async () => {
    const antes = await instantanea();
    const ver = await descargar(AM, await suplantar("ver"));
    expect(ver.statusCode).toBe(403);
    expect(ver.json().error).toMatch(/^Solo lectura/);
    const headers = await suplantar("actuar");
    expect((await descargar(AM, headers)).statusCode).toBe(428);
    expect(await instantanea()).toBe(antes);
    const res = await descargar(AM, { ...headers, "x-confirmar-actuar": "1" });
    expect(res.statusCode, res.body).toBe(200);
    expect((await ordinalesDe(FAMILIA))[AM]).toBe(901);
  });

  it("técnico 403; id no válido 400; expediente inexistente 404; sin escribir", async () => {
    const antes = await instantanea();
    const tecnico = await descargar(AM, await sesionDe(app, CONSULTA));
    expect(tecnico.statusCode).toBe(403);
    expect(tecnico.json()).toEqual({ error: MENSAJES_GESTOR_E2E.soloPerfil });
    const mal = await descargar("abc");
    expect(mal.statusCode).toBe(400);
    expect(mal.json()).toEqual({ error: "El identificador del expediente no es válido." });
    const no = await descargar(987654);
    expect(no.statusCode).toBe(404);
    expect(no.json()).toEqual({ error: "Expediente no encontrado." });
    expect(await instantanea()).toBe(antes);
    // La lectura anterior (GET) ya no existe.
    expect((await get(`/api/expedientes/${AM}/e2e/json`)).statusCode).toBe(404);
  });
});

describe("POST /api/expedientes/:id/e2e/desvincular (Desvincular del Gestor)", () => {
  const desvincular = (id: number | string, headers: Record<string, string> = cookie) =>
    post(`/api/expedientes/${id}/e2e/desvincular`, headers);

  async function vincular() {
    for (const [i, id] of [AM, LOTE_A, BAS].entries()) {
      await enlazarDirecto({ idexpediente: id, alta: "2026-12-10 09:00:00", ordinal: i + 1 });
      await sql`UPDATE expedientes_legacy.tbexpedientes SET ordinale2e = ${i + 1}
        WHERE idexpediente = ${id}`.execute(bd.db);
    }
  }

  it("da de baja toda la familia con el motivo del Gestor y devuelve cuántos y el mensaje del legacy", async () => {
    await vincular();
    const tramitadora1 = await datosDe(TRAMITADORA);
    const res = await desvincular(LOTE_A); // desde un miembro: toda la familia
    expect(res.statusCode, res.body).toBe(200);
    expect(res.json()).toEqual({
      accion: "desvincular",
      cantidad: 3,
      enlazado: false,
      mensaje: mensajeDesvincularGestor(LOTE_A),
    });
    expect(res.json().mensaje).toBe(`Expediente ${LOTE_A} y toda su familia desvinculados de E2E`);
    const { rows } = await sql<{
      baja: string;
      motivobaja: string;
      idusuariobaja: number;
    }>`SELECT to_char(fechabaja, 'YYYY-MM-DD HH24:MI:SS') AS baja, motivobaja, idusuariobaja
       FROM expedientes_legacy.tbe2eenlaces ORDER BY idenlace`.execute(bd.db);
    expect(rows).toEqual(
      [1, 2, 3].map(() => ({
        baja: FECHA_FIJA,
        motivobaja: "Baja desde form de Gestión",
        idusuariobaja: tramitadora1.id_lanzadera,
      })),
    );
    const ordinales = await sql<{ o: number | null }>`SELECT ordinale2e AS o
      FROM expedientes_legacy.tbexpedientes WHERE idexpediente = ANY(${FAMILIA}::int[])`.execute(
      bd.db,
    );
    expect(ordinales.rows.every((r) => r.o === null)).toBe(true);
    expect(await colaCompleta()).toEqual([]); // Desvincular no encola
  });

  it("sin enlace vivo: 409 y no escribe nada; el alternar de la búsqueda sigue con su motivo", async () => {
    const antes = await instantanea();
    const res = await desvincular(SIN_ENLACE);
    expect(res.statusCode).toBe(409);
    expect(res.json()).toEqual({ error: MENSAJES_GESTOR_E2E.noVinculado });
    expect(await instantanea()).toBe(antes);

    await vincular();
    const alternar = await post(`/api/expedientes/${AM}/e2e`);
    expect(alternar.json()).toMatchObject({ accion: "desvincular", cantidad: 3 });
    const { rows } = await sql<{ motivobaja: string }>`SELECT DISTINCT motivobaja
      FROM expedientes_legacy.tbe2eenlaces`.execute(bd.db);
    expect(rows).toEqual([{ motivobaja: "Manual desde Gestión" }]);
  });

  it("id no válido 400; inexistente 404; técnico 403; sin Lanzadera 409; «Ver como» 403; «Actuar como» 428", async () => {
    await vincular();
    const antes = await instantanea();
    expect((await desvincular("abc")).statusCode).toBe(400);
    expect((await desvincular(987654)).statusCode).toBe(404);
    expect((await desvincular(AM, await sesionDe(app, CONSULTA))).statusCode).toBe(403);
    expect((await desvincular(AM, await suplantar("ver"))).statusCode).toBe(403);
    expect((await desvincular(AM, await suplantar("actuar"))).statusCode).toBe(428);
    await sql`UPDATE expedientes.usuarios SET id_lanzadera = NULL WHERE email = ${TRAMITADORA}`.execute(
      bd.db,
    );
    const sin = await desvincular(AM);
    expect(sin.statusCode).toBe(409);
    expect(sin.json()).toEqual({ error: MENSAJES_GESTOR_E2E.sinLanzadera });
    expect(await instantanea()).toBe(antes);
  });
});

describe("GET /api/e2e/cola (panel de cola)", () => {
  async function fila(v: {
    idcola: number;
    idexpediente?: number;
    ordinal?: number;
    deteccion?: string;
    tipo?: string;
    estado?: string;
    procesado?: string | null;
    importacion?: string;
    verificacion?: string | null;
    motivo?: string | null;
  }) {
    await sql`INSERT INTO expedientes_legacy.tbe2ecola
      (idcola, idexpediente, ordinale2e, fechadeteccion, tipoorigen, estado, fechaprocesado,
       estadoimportacion, fechaverificacion, motivofallo)
      VALUES (${v.idcola}, ${v.idexpediente ?? IND}, ${v.ordinal ?? 1000 + v.idcola},
              ${v.deteccion ?? "2026-12-10 00:00:00"}::timestamp, ${v.tipo ?? "Auto"},
              ${v.estado ?? "Enviado"}, ${v.procesado ?? null}::timestamp,
              ${v.importacion ?? "Pendiente"}, ${v.verificacion ?? null}::timestamp,
              ${v.motivo ?? null})`.execute(bd.db);
  }

  it("solo para personas tramitadoras: técnico 403; «Ver como» puede verlo", async () => {
    const tecnico = await get("/api/e2e/cola", await sesionDe(app, CONSULTA));
    expect(tecnico.statusCode).toBe(403);
    expect(tecnico.json()).toEqual({ error: MENSAJES_GESTOR_E2E.soloPerfil });
    expect((await get("/api/e2e/cola", await suplantar("ver"))).statusCode).toBe(200);
  });

  it("vacía: contadores a cero y generadoEl en hora de Madrid", async () => {
    const res = await get("/api/e2e/cola");
    expect(res.statusCode, res.body).toBe(200);
    expect(res.json()).toEqual({
      generadoEl: FECHA_FIJA,
      ayer: {
        dia: "2026-12-13",
        totales: { total: 0, pendientes: 0, procesadas: 0, fallidas: 0 },
        filas: [],
      },
      ahora: {
        totales: { total: 0, pendiente: 0, enviado: 0, error: 0, auto: 0, manual: 0 },
        esperaMinutos: null,
        filas: [],
      },
    });
  });

  it("AYER: [ayer 00:00, hoy 00:00) por FechaProcesado o por verificación Procesado/Fallido, sin duplicados", async () => {
    await fila({ idcola: 1, procesado: "2026-12-13 00:00:00" }); // rama 1 (límite inferior incluido)
    await fila({
      idcola: 2,
      procesado: "2026-12-13 15:00:00",
      importacion: "Procesado",
      verificacion: "2026-12-13 16:00:00",
    }); // las dos ramas: una sola vez
    await fila({
      idcola: 3,
      estado: "Pendiente",
      importacion: "Fallido",
      verificacion: "2026-12-13 23:59:59",
      motivo: "JSON no válido",
    }); // solo la rama 2
    await fila({ idcola: 4, procesado: "2026-12-14 00:00:00" }); // hoy 00:00: fuera
    await fila({ idcola: 5, procesado: "2026-12-12 23:59:59" }); // anteayer: fuera
    await fila({ idcola: 6, importacion: "Pendiente", verificacion: "2026-12-13 10:00:00" }); // no Procesado/Fallido

    const { ayer } = (await get("/api/e2e/cola")).json();
    expect(ayer.filas.map((f: { idCola: number }) => f.idCola)).toEqual([3, 2, 1]);
    expect(ayer.totales).toEqual({ total: 3, pendientes: 1, procesadas: 1, fallidas: 1 });
    expect(ayer.filas[0]).toEqual({
      idCola: 3,
      idExpediente: IND,
      ordinal: 1003,
      estado: "Pendiente",
      estadoImportacion: "Fallido",
      fechaProcesado: null,
      fechaVerificacion: "2026-12-13 23:59:59",
      motivoFallo: "JSON no válido",
    });
    expect(ayer.filas[1]).toMatchObject({
      fechaProcesado: "2026-12-13 15:00:00",
      fechaVerificacion: "2026-12-13 16:00:00",
    });
  });

  it("AHORA: las 50 últimas por FechaDeteccion e IDCola descendentes, con el ordinal de la fila de la cola", async () => {
    await sql`UPDATE expedientes_legacy.tbexpedientes SET ordinale2e = 77 WHERE idexpediente = ${IND}`.execute(
      bd.db,
    );
    for (let i = 1; i <= FILAS_COLA_AHORA + 5; i++) {
      await fila({
        idcola: i,
        ordinal: 2000 + i,
        // Dos días distintos y muchas filas a la misma hora: desempata el IDCola.
        deteccion: `2026-12-1${i % 2} 00:00:00`,
        tipo: i % 3 === 0 ? "Manual" : "Auto",
        estado: i % 5 === 0 ? "Error" : i % 2 === 0 ? "Pendiente" : "Enviado",
      });
    }
    await fila({
      idcola: 99,
      idexpediente: 424242,
      ordinal: 4242,
      deteccion: "2026-12-14 08:00:00",
    }); // sin expediente
    const { ahora } = (await get("/api/e2e/cola")).json();
    expect(ahora.filas).toHaveLength(FILAS_COLA_AHORA);
    expect(ahora.totales.total).toBe(FILAS_COLA_AHORA);
    expect(ahora.filas[0]).toEqual({
      idCola: 99,
      idExpediente: 424242,
      ordinal: 4242,
      nemotecnico: null, // LEFT JOIN
      estado: "Enviado",
      tipoOrigen: "Auto",
      fechaDeteccion: "2026-12-14 08:00:00",
      fechaProcesado: null,
    });
    // Después, el día 11 (impares) con IDCola descendente, y el ordinal es el de la cola, no el de TbExpedientes.
    expect(ahora.filas[1]).toMatchObject({
      idCola: 55,
      ordinal: 2055,
      nemotecnico: "MANT",
      fechaDeteccion: "2026-12-11 00:00:00",
    });
    expect(ahora.filas[2]?.idCola).toBe(53);
    const conteo = (campo: "estado" | "tipoOrigen", valor: string) =>
      ahora.filas.filter((f: Record<string, unknown>) => f[campo] === valor).length;
    expect(ahora.totales).toEqual({
      total: 50,
      pendiente: conteo("estado", "Pendiente"),
      enviado: conteo("estado", "Enviado"),
      error: conteo("estado", "Error"),
      auto: conteo("tipoOrigen", "Auto"),
      manual: conteo("tipoOrigen", "Manual"),
    });
    expect(ahora.totales.pendiente + ahora.totales.enviado + ahora.totales.error).toBe(50);
    expect(ahora.totales.auto + ahora.totales.manual).toBe(50);
  });

  it("una fila Manual de «Exportar a E2E ahora» aparece en AHORA como Manual/Pendiente", async () => {
    await enlazarDirecto({ idexpediente: IND, alta: "2026-12-10 09:00:00", ordinal: 1 });
    expect((await post(`/api/expedientes/${IND}/e2e/exportar`)).statusCode).toBe(200);
    const { ahora } = (await get("/api/e2e/cola")).json();
    expect(ahora.filas[0]).toMatchObject({
      idExpediente: IND,
      ordinal: 801,
      nemotecnico: "MANT",
      estado: "Pendiente",
      tipoOrigen: "Manual",
      fechaDeteccion: FECHA_FIJA,
      fechaProcesado: null,
    });
    expect(ahora.totales).toMatchObject({ total: 1, pendiente: 1, manual: 1, auto: 0 });
  });
});

async function vincularRaiz(id: number, ordinal: number) {
  await enlazarDirecto({ idexpediente: id, alta: "2026-12-10 09:00:00", ordinal });
  await sql`UPDATE expedientes_legacy.tbexpedientes SET ordinale2e = ${ordinal} WHERE idexpediente = ${id}`.execute(
    bd.db,
  );
}
async function appEn(instante: Date) {
  await app.close();
  app = await buildApp({
    commit: "test",
    db: bd.db,
    sessionSecret: SESSION_SECRET,
    ahora: () => instante,
  });
  cookie = await sesionDe(app, TRAMITADORA);
}
const filaCola = (ord: number) =>
  sql`INSERT INTO expedientes_legacy.tbe2ecola
    (idexpediente, ordinale2e, fechadeteccion, tipoorigen, estado, estadoimportacion)
    VALUES (${IND2}, ${ord}, '2026-12-01'::timestamp, 'Auto', 'Enviado', 'Procesado')`.execute(
    bd.db,
  );

describe("espera de la fila pendiente más antigua", () => {
  const encolada = (ordinal: number, deteccion: string, tipo: string, estado: string) =>
    sql`INSERT INTO expedientes_legacy.tbe2ecola
      (idexpediente, ordinale2e, fechadeteccion, tipoorigen, estado, estadoimportacion)
      VALUES (${IND2}, ${ordinal}, ${deteccion}::timestamp, ${tipo}, ${estado}, 'Pendiente')`.execute(
      bd.db,
    );
  const espera = async () => (await get("/api/e2e/cola")).json().ahora.esperaMinutos;

  it("cuenta desde la más antigua de toda la cola, también «Batch» y fuera de las 50 que se listan", async () => {
    await encolada(1, "2026-12-14 08:44:30", "Batch", "Pendiente");
    await encolada(2, "2026-12-14 06:00:00", "Auto", "Enviado");
    await encolada(3, "2026-12-14 06:00:00", "Auto", "Error");
    for (let i = 0; i < FILAS_COLA_AHORA; i++) {
      await encolada(100 + i, "2026-12-14 10:59:00", "Auto", "Pendiente");
    }
    const { ahora } = (await get("/api/e2e/cola")).json();
    expect(ahora.filas.every((f: { ordinal: number }) => f.ordinal >= 100)).toBe(true);
    expect(ahora.esperaMinutos).toBe(135);
  });

  it("sin pendientes es nula, y una fecha posterior a la del servidor cuenta como cero", async () => {
    await encolada(1, "2026-12-14 06:00:00", "Auto", "Enviado");
    expect(await espera()).toBeNull();
    await encolada(2, "2026-12-14 11:00:30", "Auto", "Pendiente");
    expect(await espera()).toBe(0);
  });

  it("cuenta el tiempo real aunque entre medias cambie la hora en Madrid", async () => {
    await encolada(1, "2026-10-24 12:00:00", "Auto", "Pendiente"); // 10:00Z; de madrugada se retrasa una hora
    await appEn(new Date("2026-10-25T11:00:00Z"));
    expect(await espera()).toBe(25 * 60);
  });
});

describe("Gestor E2E: pruebas del verificador (L9)", () => {
  it("S3 nextval, no MAX+1", async () => {
    await vincularRaiz(IND, 1);
    await filaCola(5000);
    expect((await post(`/api/expedientes/${IND}/e2e/exportar`)).json().ordinal).toBe(801);
  });

  it("S3 un choque del ordinal se reintenta; el meta del JSON lleva el ordinal guardado", async () => {
    await vincularRaiz(IND, 1);
    await filaCola(801);
    expect((await post(`/api/expedientes/${IND}/e2e/exportar`)).json().ordinal).toBe(802);
    const f = (await colaCompleta()).find((r) => r.idexpediente === IND);
    expect(JSON.parse(f?.jsongenerado ?? "{}").meta).toMatchObject({
      IDExportacion: 802,
      IDBatch: 802,
    });
  });

  it("S3 exportaciones concurrentes y Enlazar a la vez: ordinales distintos y sin interbloqueo", async () => {
    await vincularRaiz(IND, 1);
    const [a, b, c] = await Promise.all([
      post(`/api/expedientes/${IND}/e2e/exportar`),
      post(`/api/expedientes/${IND}/e2e/exportar`),
      post(`/api/expedientes/${SIN_ENLACE}/e2e`),
    ]);
    expect([a.statusCode, b.statusCode, c.statusCode]).toEqual([200, 200, 200]);
    expect(a.json().ordinal).not.toBe(b.json().ordinal);
  });

  it("S3 FechaDeteccion en Madrid a las 23:30Z y sin TbUltimoCambio", async () => {
    await appEn(new Date("2026-12-14T23:30:00Z"));
    await vincularRaiz(IND, 1);
    await post(`/api/expedientes/${IND}/e2e/exportar`);
    expect((await colaCompleta())[0]?.fechadeteccion).toBe("2026-12-15 00:30:00");
    const n = await sql<{
      n: number;
    }>`SELECT count(*)::int AS n FROM expedientes_legacy.tbultimocambio`.execute(bd.db);
    expect(n.rows[0]?.n).toBe(0);
  });

  it("S9 Desvincular: sin último cambio ni cola; «Actuar como» registra al sujeto; repetir da 409 sin cambios", async () => {
    await vincularRaiz(AM, 1);
    await enlazarDirecto({ idexpediente: BAS, alta: "2026-12-10 09:00:00", ordinal: 4 });
    const h = await suplantar("actuar");
    const res = await post(`/api/expedientes/${AM}/e2e/desvincular`, {
      ...h,
      "x-confirmar-actuar": "1",
    });
    expect(res.json().cantidad).toBe(2);
    const { rows } = await sql`SELECT DISTINCT idusuariobaja AS u
      FROM expedientes_legacy.tbe2eenlaces`.execute(bd.db);
    expect(rows).toEqual([{ u: (await datosDe(TRAMITADORA)).id_lanzadera }]);
    expect(await colaCompleta()).toEqual([]);
    const antes = await instantanea();
    expect((await post(`/api/expedientes/${AM}/e2e/desvincular`)).statusCode).toBe(409);
    expect(await instantanea()).toBe(antes);
  });

  it("S4/S5 el nombre del fichero y los límites de AYER usan la fecha de Madrid a las 23:30Z", async () => {
    await appEn(new Date("2026-12-14T23:30:00Z"));
    expect((await post(`/api/expedientes/${IND}/e2e/json`)).headers["content-disposition"]).toBe(
      `attachment; filename="E2E_Expediente_${IND}_20261215003000.json"`,
    );
    await sql`INSERT INTO expedientes_legacy.tbe2ecola (idcola, idexpediente, ordinale2e, fechadeteccion, tipoorigen, estado, fechaprocesado, estadoimportacion)
      VALUES (1, ${IND}, 1, '2026-12-14', 'Auto', 'Enviado', '2026-12-14 00:10:00', 'Pendiente'),
             (2, ${IND}, 2, '2026-12-13', 'Auto', 'Enviado', '2026-12-13 23:50:00', 'Pendiente')`.execute(
      bd.db,
    );
    const { ayer } = (await get("/api/e2e/cola")).json();
    expect([ayer.dia, ayer.filas.map((f: { idCola: number }) => f.idCola)]).toEqual([
      "2026-12-14",
      [1],
    ]);
  });

  it("S2 lista: un id con cero inicial coincide; 11 dígitos no rompe", async () => {
    await sembrarEnlaces();
    expect(
      (await get("/api/e2e/enlaces?q=09511"))
        .json()
        .filas.map((f: { idExpediente: number }) => f.idExpediente),
    ).toEqual([IND]);
    expect((await get("/api/e2e/enlaces?q=99999999999")).json().filas).toEqual([]);
  });
});
