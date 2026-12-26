import ExcelJS from "exceljs";
import type { FastifyInstance } from "fastify";
import { sql } from "kysely";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { ADMIN1, CONSULTA, crearApp, limpiarEstado, sesionDe, TRAMITADORA } from "./helpers.js";
import { type BdTemporal, crearBd } from "./pg.js";

const VERSION = "2026-011";
const SOLO_LECTURA = { error: "Solo lectura: estás viendo como otra persona" };
const SOLO_ADMIN = { error: "Solo las personas administradoras pueden hacer esto." };
const XLSX = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
const MOTIVO = "Incidencia: no ve el expediente de su responsable";
const MOTIVO_ACTUAR = "Reproducir el error con su perfil exacto";

/** Las funciones del catálogo 2026-011 que se sacan del cuestionario (S8). */
const EXCLUIDAS = [
  ...[1, 2, 3, 4, 5, 6, 7, 9, 10, 11, 12, 13, 15, 30, 31, 32, 38, 39, 40, 41, 43, 46, 48, 62],
  ...[63, 64, 73, 75, 76, 90, 95, 97, 109, 110, 114, 122, 129, 131, 163, 180, 184, 185],
].map((n) => `EXP-${String(n).padStart(3, "0")}`);

const INICIO = new Date("2026-12-15T10:00:00Z");

let bd: BdTemporal;
let app: FastifyInstance;
/** La hora de la aplicación: las pruebas del historial la hacen avanzar. */
let reloj = INICIO;
const pasan = (ms: number) => {
  reloj = new Date(reloj.getTime() + ms);
};

beforeAll(async () => {
  bd = await crearBd();
});
afterAll(async () => {
  await bd.cerrar();
});
beforeEach(async () => {
  await limpiarEstado(bd.db);
  await bd.db.deleteFrom("expedientes.catalogo_respuestas").execute();
  await bd.db.deleteFrom("expedientes.catalogo_cierres").execute();
  await vaciarHistorial();
  reloj = INICIO;
  app = await crearApp(bd, { ahora: () => reloj });
});
afterEach(async () => {
  await app.close();
});

/** Solo para las pruebas, con el dueño de la base: la tabla no deja borrar ni vaciar. */
const vaciarHistorial = () =>
  bd.db.transaction().execute(async (trx) => {
    await sql`ALTER TABLE expedientes.catalogo_respuestas_anteriores DISABLE TRIGGER USER`.execute(
      trx,
    );
    await sql`DELETE FROM expedientes.catalogo_respuestas_anteriores`.execute(trx);
    await sql`ALTER TABLE expedientes.catalogo_respuestas_anteriores ENABLE TRIGGER USER`.execute(
      trx,
    );
  });

type Cabeceras = { cookie: string } & Record<string, string>;

const idDe = async (email: string) =>
  (
    await bd.db
      .selectFrom("expedientes.usuarios")
      .select("id")
      .where("email", "=", email)
      .executeTakeFirstOrThrow()
  ).id;
const nombreDe = async (email: string) =>
  (
    await bd.db
      .selectFrom("expedientes.usuarios")
      .select("nombre")
      .where("email", "=", email)
      .executeTakeFirstOrThrow()
  ).nombre;
const respuestas = () =>
  bd.db
    .selectFrom("expedientes.catalogo_respuestas")
    .select(["usuario_id", "funcion_id", "decision", "comentario", "version"])
    .orderBy("usuario_id")
    .orderBy("funcion_id")
    .execute();
const cierres = () =>
  bd.db
    .selectFrom("expedientes.catalogo_cierres")
    .select(["usuario_id", "version", "terminado_en"])
    .orderBy("usuario_id")
    .execute();
const nada = async () => ({ respuestas: await respuestas(), cierres: await cierres() });

const guardar = (headers: Cabeceras | undefined, funcion: string, payload: unknown) =>
  app.inject({
    method: "PUT",
    url: `/api/catalogo/respuestas/${funcion}`,
    ...(headers && { headers }),
    payload: payload as object,
  });
const terminar = (headers: Cabeceras | undefined, payload: unknown) =>
  app.inject({
    method: "PUT",
    url: "/api/catalogo/terminado",
    ...(headers && { headers }),
    payload: payload as object,
  });
const leer = (headers: Cabeceras | undefined, url = "/api/catalogo") =>
  app.inject({ method: "GET", url, ...(headers && { headers }) });

describe("GET /api/catalogo", () => {
  it("devuelve el cuestionario de la versión 2026-011 con sus 17 áreas y 143 funciones, sin respuestas", async () => {
    const res = await leer(await sesionDe(app, TRAMITADORA));
    expect(res.statusCode).toBe(200);
    const cuerpo = res.json();
    expect(cuerpo).toMatchObject({ version: VERSION, respuestas: {}, terminado: false });
    expect(cuerpo.areas).toHaveLength(17);
    expect(cuerpo.funciones).toHaveLength(143);
    expect(cuerpo.areas[0]).toEqual({ id: "a1", nombre: "Avisos del menú principal" });
    expect(cuerpo.funciones[0]).toMatchObject({
      id: "EXP-008",
      area: "a1",
      nombre: "Menú principal: aviso de tareas pendientes",
    });
    // Todas las áreas servidas tienen funciones y no se envía nada de lo excluido.
    const conFunciones = new Set(cuerpo.funciones.map((f: { area: string }) => f.area));
    expect(cuerpo.areas.every((a: { id: string }) => conFunciones.has(a.id))).toBe(true);
    expect(cuerpo).not.toHaveProperty("excluidas");
  });

  it("no sirve ninguna de las funciones excluidas por no ser funcionalidad real", async () => {
    const cuerpo = (await leer(await sesionDe(app, TRAMITADORA))).json();
    const servidas = new Set(cuerpo.funciones.map((f: { id: string }) => f.id));
    expect(EXCLUIDAS).toHaveLength(42);
    for (const id of EXCLUIDAS) expect(servidas.has(id)).toBe(false);
    expect(servidas.size + EXCLUIDAS.length).toBe(185);
  });

  it("responde 401 sin sesión", async () => {
    const res = await leer(undefined);
    expect(res.statusCode).toBe(401);
  });
});

describe("PUT /api/catalogo/respuestas/:funcionId", () => {
  it("guarda la respuesta de quien la hace con la versión del catálogo", async () => {
    const headers = await sesionDe(app, TRAMITADORA);
    const res = await guardar(headers, "EXP-008", {
      decision: "queda",
      comentario: "La uso a diario",
    });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ decision: "queda", comentario: "La uso a diario" });
    expect(await respuestas()).toEqual([
      {
        usuario_id: await idDe(TRAMITADORA),
        funcion_id: "EXP-008",
        decision: "queda",
        comentario: "La uso a diario",
        version: VERSION,
      },
    ]);
    const catalogo = (await leer(headers)).json();
    expect(catalogo.respuestas).toEqual({
      "EXP-008": { decision: "queda", comentario: "La uso a diario" },
    });
  });

  it("cambia la respuesta sin duplicarla", async () => {
    const headers = await sesionDe(app, TRAMITADORA);
    await guardar(headers, "EXP-008", { decision: "queda", comentario: "" });
    const res = await guardar(headers, "EXP-008", { decision: "depreca", comentario: "Ya no" });
    expect(res.statusCode).toBe(200);
    const filas = await respuestas();
    expect(filas).toHaveLength(1);
    expect(filas[0]).toMatchObject({ decision: "depreca", comentario: "Ya no" });
  });

  it("sin decisión ni comentario borra la respuesta", async () => {
    const headers = await sesionDe(app, TRAMITADORA);
    await guardar(headers, "EXP-008", { decision: "nose", comentario: "" });
    const res = await guardar(headers, "EXP-008", { decision: null, comentario: "" });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ decision: null, comentario: "" });
    expect(await respuestas()).toEqual([]);
    expect((await leer(headers)).json().respuestas).toEqual({});
  });

  it("conserva un comentario sin decisión y recorta los espacios", async () => {
    const headers = await sesionDe(app, TRAMITADORA);
    const res = await guardar(headers, "EXP-014", { decision: null, comentario: "  Dudo  " });
    expect(res.json()).toEqual({ decision: null, comentario: "Dudo" });
    expect(await respuestas()).toMatchObject([{ decision: null, comentario: "Dudo" }]);
  });

  it("guarda cada respuesta con quien la hace, sin mezclar personas", async () => {
    await guardar(await sesionDe(app, TRAMITADORA), "EXP-008", {
      decision: "queda",
      comentario: "",
    });
    await guardar(await sesionDe(app, CONSULTA), "EXP-008", {
      decision: "depreca",
      comentario: "",
    });
    const filas = await respuestas();
    expect(filas.map((f) => f.decision).sort()).toEqual(["depreca", "queda"]);
    expect(new Set(filas.map((f) => f.usuario_id)).size).toBe(2);
  });

  it.each([
    ["una función que no existe", "EXP-999", { decision: "queda", comentario: "" }],
    ["una función excluida del cuestionario", "EXP-001", { decision: "queda", comentario: "" }],
    ["un id con otra forma", "cualquiera", { decision: "queda", comentario: "" }],
    ["una decisión inválida", "EXP-008", { decision: "quizá", comentario: "" }],
    ["sin decisión", "EXP-008", { comentario: "x" }],
    [
      "un comentario demasiado largo",
      "EXP-008",
      { decision: "queda", comentario: "x".repeat(2001) },
    ],
    ["un comentario que no es texto", "EXP-008", { decision: "queda", comentario: 3 }],
    ["un comentario con un carácter NUL", "EXP-008", { decision: "queda", comentario: "a\u0000b" }],
    [
      "un comentario con otro carácter de control",
      "EXP-008",
      { decision: null, comentario: "a\u001bb" },
    ],
    ["un id en minúsculas", "exp-008", { decision: "queda", comentario: "" }],
    ["un id sin ceros", "EXP-8", { decision: "queda", comentario: "" }],
    ["un id con espacios", "EXP-008%20", { decision: "queda", comentario: "" }],
    [
      "un id con un intento de inyección",
      "EXP-008'%20OR%20'1'='1",
      { decision: "queda", comentario: "" },
    ],
    ["un cuerpo que es una lista", "EXP-008", []],
    ["un cuerpo que es null", "EXP-008", null],
    ["un cuerpo vacío", "EXP-008", {}],
    ["una decisión que no es texto", "EXP-008", { decision: 1, comentario: "" }],
  ])("responde 400 con %s y no guarda nada", async (_caso, funcion, payload) => {
    const res = await guardar(await sesionDe(app, TRAMITADORA), funcion, payload);
    expect(res.statusCode).toBe(400);
    expect(res.json()).toEqual({ error: expect.any(String) });
    expect(await nada()).toEqual({ respuestas: [], cierres: [] });
  });

  it("conserva los saltos de línea de un comentario", async () => {
    const res = await guardar(await sesionDe(app, TRAMITADORA), "EXP-008", {
      decision: null,
      comentario: "uno\r\ndos\n\ttres",
    });
    expect(res.statusCode).toBe(200);
    expect(await respuestas()).toMatchObject([{ comentario: "uno\r\ndos\n\ttres" }]);
  });

  it("responde 401 sin sesión y no guarda nada", async () => {
    const res = await guardar(undefined, "EXP-008", { decision: "queda", comentario: "" });
    expect(res.statusCode).toBe(401);
    expect(await nada()).toEqual({ respuestas: [], cierres: [] });
  });

  it.each([
    ["una cookie que no es de sesión", { cookie: "sid=basura" }],
    ["una cookie vacía", { cookie: "" }],
  ])("responde 401 con %s en las tres rutas y no guarda nada", async (_caso, headers) => {
    const cuerpo = { decision: "queda", comentario: "" };
    expect((await leer(headers as Cabeceras)).statusCode).toBe(401);
    expect((await guardar(headers as Cabeceras, "EXP-008", cuerpo)).statusCode).toBe(401);
    expect((await terminar(headers as Cabeceras, { terminado: true })).statusCode).toBe(401);
    expect(await nada()).toEqual({ respuestas: [], cierres: [] });
  });

  it("responde 415 a un cuerpo form-urlencoded y no guarda nada", async () => {
    const headers = await sesionDe(app, TRAMITADORA);
    const res = await app.inject({
      method: "PUT",
      url: "/api/catalogo/respuestas/EXP-008",
      headers: { ...headers, "content-type": "application/x-www-form-urlencoded" },
      payload: "decision=queda&comentario=",
    });
    expect(res.statusCode).toBe(415);
    const cierre = await app.inject({
      method: "PUT",
      url: "/api/catalogo/terminado",
      headers: { ...headers, "content-type": "application/x-www-form-urlencoded" },
      payload: "terminado=true",
    });
    expect(cierre.statusCode).toBe(415);
    expect(await nada()).toEqual({ respuestas: [], cierres: [] });
  });

  it("responde 400 a un JSON mal formado y no guarda nada", async () => {
    const res = await app.inject({
      method: "PUT",
      url: "/api/catalogo/respuestas/EXP-008",
      headers: { ...(await sesionDe(app, TRAMITADORA)), "content-type": "application/json" },
      payload: '{"decision": "queda",',
    });
    expect(res.statusCode).toBe(400);
    expect(await nada()).toEqual({ respuestas: [], cierres: [] });
  });
});

describe("PUT /api/catalogo/terminado", () => {
  it("marca y desmarca «He terminado» con la versión del catálogo", async () => {
    const headers = await sesionDe(app, TRAMITADORA);
    const res = await terminar(headers, { terminado: true });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ terminado: true });
    expect(await cierres()).toMatchObject([
      { usuario_id: await idDe(TRAMITADORA), version: VERSION },
    ]);
    expect((await leer(headers)).json().terminado).toBe(true);

    // Repetirlo no duplica la fila.
    await terminar(headers, { terminado: true });
    expect(await cierres()).toHaveLength(1);

    const quitar = await terminar(headers, { terminado: false });
    expect(quitar.json()).toEqual({ terminado: false });
    expect(await cierres()).toEqual([]);
    expect((await leer(headers)).json().terminado).toBe(false);
  });

  it("terminar no impide cambiar respuestas", async () => {
    const headers = await sesionDe(app, TRAMITADORA);
    await terminar(headers, { terminado: true });
    const res = await guardar(headers, "EXP-008", { decision: "queda", comentario: "" });
    expect(res.statusCode).toBe(200);
  });

  it.each([
    ["sin el campo", {}],
    ["con un valor que no es booleano", { terminado: "si" }],
  ])("responde 400 %s y no guarda nada", async (_caso, payload) => {
    const res = await terminar(await sesionDe(app, TRAMITADORA), payload);
    expect(res.statusCode).toBe(400);
    expect(await nada()).toEqual({ respuestas: [], cierres: [] });
  });

  it("responde 401 sin sesión", async () => {
    const res = await terminar(undefined, { terminado: true });
    expect(res.statusCode).toBe(401);
    expect(await cierres()).toEqual([]);
  });
});

describe("suplantación", () => {
  async function martaComoTramitadora() {
    const headers = await sesionDe(app, ADMIN1);
    const res = await app.inject({
      method: "POST",
      url: "/api/suplantacion",
      headers,
      payload: { sujetoId: await idDe(TRAMITADORA), motivo: MOTIVO, minutos: 30 },
    });
    expect(res.statusCode).toBe(201);
    return headers;
  }

  it("«Ver como» rechaza guardar respuestas y «He terminado», y no guarda nada", async () => {
    const headers = await martaComoTramitadora();
    const a = await guardar(headers, "EXP-008", { decision: "queda", comentario: "" });
    expect(a.statusCode).toBe(403);
    expect(a.json()).toEqual(SOLO_LECTURA);
    const b = await terminar(headers, { terminado: true });
    expect(b.statusCode).toBe(403);
    expect(b.json()).toEqual(SOLO_LECTURA);
    expect(await nada()).toEqual({ respuestas: [], cierres: [] });
    // Leer sí: ve lo de la persona vista.
    expect((await leer(headers)).statusCode).toBe(200);
  });

  it("«Ver como» lee las respuestas y el «He terminado» de la persona vista", async () => {
    const tramitadora1 = await sesionDe(app, TRAMITADORA);
    await guardar(tramitadora1, "EXP-008", { decision: "queda", comentario: "La uso a diario" });
    await guardar(tramitadora1, "EXP-014", { decision: null, comentario: "Dudo" });
    await terminar(tramitadora1, { terminado: true });
    // Una respuesta de la propia Administradora 01 no debe verse mientras mira como Tramitadora.
    await guardar(await sesionDe(app, ADMIN1), "EXP-016", { decision: "depreca", comentario: "" });

    const res = await leer(await martaComoTramitadora());
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({
      terminado: true,
      respuestas: {
        "EXP-008": { decision: "queda", comentario: "La uso a diario" },
        "EXP-014": { decision: null, comentario: "Dudo" },
      },
    });
    expect(Object.keys(res.json().respuestas)).toEqual(["EXP-008", "EXP-014"]);
  });

  it.each([
    ["resultados", "/api/catalogo/resultados"],
    ["la exportación", "/api/catalogo/resultados.xlsx"],
  ])("«Ver como» una tramitadora no da acceso a %s (403)", async (_caso, url) => {
    const res = await leer(await martaComoTramitadora(), url);
    expect(res.statusCode).toBe(403);
    expect(res.json()).toEqual(SOLO_ADMIN);
  });

  it("«Actuar como» guarda «He terminado» como el sujeto y exige la confirmación", async () => {
    const headers = await martaComoTramitadora();
    const escalar = await app.inject({
      method: "POST",
      url: "/api/suplantacion/actuar",
      headers,
      payload: { motivo: MOTIVO_ACTUAR },
    });
    expect(escalar.statusCode).toBe(200);

    const sin = await terminar(headers, { terminado: true });
    expect(sin.statusCode).toBe(428);
    expect(await nada()).toEqual({ respuestas: [], cierres: [] });

    const res = await terminar({ ...headers, "x-confirmar-actuar": "1" }, { terminado: true });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ terminado: true });
    expect(await cierres()).toMatchObject([
      { usuario_id: await idDe(TRAMITADORA), version: VERSION },
    ]);
    expect((await leer(headers)).json().terminado).toBe(true);
  });

  it("«Actuar como» guarda como el sujeto y audita ambas identidades", async () => {
    const headers = await martaComoTramitadora();
    const escalar = await app.inject({
      method: "POST",
      url: "/api/suplantacion/actuar",
      headers,
      payload: { motivo: MOTIVO_ACTUAR },
    });
    expect(escalar.statusCode).toBe(200);

    const sinConfirmar = await guardar(headers, "EXP-008", { decision: "queda", comentario: "" });
    expect(sinConfirmar.statusCode).toBe(428);
    expect(await nada()).toEqual({ respuestas: [], cierres: [] });

    const confirmado = { ...headers, "x-confirmar-actuar": "1" };
    const res = await guardar(confirmado, "EXP-008", { decision: "depreca", comentario: "" });
    expect(res.statusCode).toBe(200);
    const sujeto = await idDe(TRAMITADORA);
    expect(await respuestas()).toMatchObject([{ usuario_id: sujeto, decision: "depreca" }]);

    const auditoria = await bd.db
      .selectFrom("expedientes.auditoria")
      .select(["actor_id", "sujeto_id", "metodo", "ruta", "resultado"])
      .where("metodo", "=", "PUT")
      .orderBy("id")
      .execute();
    const admin1 = await idDe(ADMIN1);
    const ruta = "/api/catalogo/respuestas/EXP-008";
    // El intento sin confirmar y el guardado confirmado, ambos con actor y sujeto.
    expect(auditoria).toEqual([
      { actor_id: admin1, sujeto_id: sujeto, metodo: "PUT", ruta, resultado: 428 },
      { actor_id: admin1, sujeto_id: sujeto, metodo: "PUT", ruta, resultado: 200 },
    ]);
  });
});

/** Respuestas de prueba: dos personas discrepan en EXP-008; una comenta EXP-014. */
async function sembrarRespuestas() {
  const tramitadora1 = await sesionDe(app, TRAMITADORA);
  const consulta3 = await sesionDe(app, CONSULTA);
  await guardar(tramitadora1, "EXP-008", { decision: "queda", comentario: "La uso a diario" });
  await guardar(consulta3, "EXP-008", { decision: "depreca", comentario: "" });
  await guardar(tramitadora1, "EXP-014", { decision: "nose", comentario: "No sé" });
  await guardar(consulta3, "EXP-016", { decision: null, comentario: "Solo comento" });
  await terminar(tramitadora1, { terminado: true });
  return { tramitadora1, consulta3 };
}

describe("GET /api/catalogo/resultados", () => {
  it.each([
    ["sin sesión", undefined, 401],
    ["una tramitadora", TRAMITADORA, 403],
  ])("responde %s con %s", async (_caso, email, estado) => {
    const headers = email ? await sesionDe(app, email) : undefined;
    const res = await leer(headers, "/api/catalogo/resultados");
    expect(res.statusCode).toBe(estado);
    if (estado === 403) expect(res.json()).toEqual(SOLO_ADMIN);
  });

  it("cuenta por función, lista los comentarios con su autor y el progreso de cada persona", async () => {
    await sembrarRespuestas();
    const res = await leer(await sesionDe(app, ADMIN1), "/api/catalogo/resultados");
    expect(res.statusCode).toBe(200);
    const r = res.json();
    expect(r.version).toBe(VERSION);
    expect(r.totalFunciones).toBe(143);
    expect(r.funciones).toHaveLength(143);

    const f = (id: string) => r.funciones.find((x: { id: string }) => x.id === id);
    expect(f("EXP-008")).toEqual({
      id: "EXP-008",
      queda: 1,
      depreca: 1,
      nose: 0,
      sinRespuesta: Number(r.personas.length) - 2,
      comentarios: [
        { persona: await nombreDe(TRAMITADORA), decision: "queda", texto: "La uso a diario" },
      ],
    });
    expect(f("EXP-014")).toMatchObject({ queda: 0, depreca: 0, nose: 1 });
    // Un comentario sin decisión cuenta como sin respuesta pero se muestra.
    expect(f("EXP-016")).toMatchObject({
      queda: 0,
      depreca: 0,
      nose: 0,
      sinRespuesta: r.personas.length,
      comentarios: [{ decision: null, texto: "Solo comento" }],
    });
    expect(f("EXP-017")).toMatchObject({ sinRespuesta: r.personas.length, comentarios: [] });

    const persona = (id: number) => r.personas.find((p: { id: number }) => p.id === id);
    expect(persona(await idDe(TRAMITADORA))).toEqual({
      id: await idDe(TRAMITADORA),
      nombre: await nombreDe(TRAMITADORA),
      respondidas: 2,
      terminado: true,
      terminadoEn: "2026-12-15T10:00:00.000Z",
    });
    // Un comentario sin decisión no cuenta como respondida.
    expect(persona(await idDe(CONSULTA))).toMatchObject({
      respondidas: 1,
      terminado: false,
      terminadoEn: null,
    });
    expect(persona(await idDe(ADMIN1))).toMatchObject({ respondidas: 0, terminado: false });
  });
});

describe("GET /api/catalogo/resultados.xlsx", () => {
  it.each([
    ["sin sesión", undefined, 401],
    ["una tramitadora", TRAMITADORA, 403],
  ])("responde %s con %s", async (_caso, email, estado) => {
    const headers = email ? await sesionDe(app, email) : undefined;
    const res = await leer(headers, "/api/catalogo/resultados.xlsx");
    expect(res.statusCode).toBe(estado);
  });

  it("exporta una fila por persona y función respondida", async () => {
    await sembrarRespuestas();
    const res = await app.inject({
      method: "GET",
      url: "/api/catalogo/resultados.xlsx",
      headers: await sesionDe(app, ADMIN1),
    });
    expect(res.statusCode).toBe(200);
    expect(res.headers["content-type"]).toBe(XLSX);
    expect(res.headers["content-disposition"]).toBe(
      'attachment; filename="catalogo-funciones-20261215.xlsx"',
    );
    const libro = new ExcelJS.Workbook();
    await libro.xlsx.load(res.rawPayload as unknown as ExcelJS.Buffer);
    const hoja = libro.worksheets[0];
    if (!hoja) throw new Error("sin hoja");
    const filas = hoja.getSheetValues().slice(1) as unknown[][];
    const tramitadora1 = await nombreDe(TRAMITADORA);
    const consulta3 = await nombreDe(CONSULTA);
    const texto = (fila: unknown[]) => Array.from(fila.slice(1), (c) => c ?? null);
    expect(texto(filas[0] ?? [])).toEqual([
      "Persona",
      "Función",
      "Área",
      "Nombre de la función",
      "Decisión",
      "Comentario",
      "Ha terminado",
      "Versión",
    ]);
    expect(filas.slice(1).map(texto)).toEqual([
      // Orden por nombre de la persona: «Consulta 03» va antes que «Tramitadora 01».
      [
        consulta3,
        "EXP-008",
        "Avisos del menú principal",
        "Menú principal: aviso de tareas pendientes",
        "Se depreca",
        null,
        "No",
        VERSION,
      ],
      [
        consulta3,
        "EXP-016",
        "Búsqueda de expedientes (completa)",
        "Filtro por Estado",
        null,
        "Solo comento",
        "No",
        VERSION,
      ],
      [
        tramitadora1,
        "EXP-008",
        "Avisos del menú principal",
        "Menú principal: aviso de tareas pendientes",
        "Se queda",
        "La uso a diario",
        "Sí",
        VERSION,
      ],
      [
        tramitadora1,
        "EXP-014",
        "Búsqueda de expedientes (completa)",
        "Búsqueda por palabra clave",
        "No lo sé",
        "No sé",
        "Sí",
        VERSION,
      ],
    ]);
  });
});

describe("respuestas anteriores", () => {
  const anteriores = () =>
    bd.db
      .selectFrom("expedientes.catalogo_respuestas_anteriores")
      .select([
        "usuario_id",
        "funcion_id",
        "decision",
        "comentario",
        "version",
        "respondida_en",
        "quitada_en",
      ])
      .orderBy("id")
      .execute();
  const vigentes = () =>
    bd.db.selectFrom("expedientes.catalogo_respuestas").selectAll().orderBy("funcion_id").execute();
  const MINUTO = 60_000;

  it("dejarla en blanco la quita de las vigentes y conserva lo que decía", async () => {
    const headers = await sesionDe(app, TRAMITADORA);
    await guardar(headers, "EXP-008", { decision: "queda", comentario: "La uso a diario" });
    pasan(10 * MINUTO);
    const res = await guardar(headers, "EXP-008", { decision: null, comentario: "" });
    expect(res.statusCode).toBe(200);
    expect(await vigentes()).toEqual([]);
    expect((await leer(headers)).json().respuestas).toEqual({});
    expect(await anteriores()).toEqual([
      {
        usuario_id: await idDe(TRAMITADORA),
        funcion_id: "EXP-008",
        decision: "queda",
        comentario: "La uso a diario",
        version: VERSION,
        respondida_en: INICIO,
        quitada_en: reloj,
      },
    ]);
  });

  it("cambiar la decisión conserva la anterior aunque pase un instante", async () => {
    const headers = await sesionDe(app, TRAMITADORA);
    await guardar(headers, "EXP-008", { decision: "queda", comentario: "Sí" });
    pasan(1000);
    await guardar(headers, "EXP-008", { decision: "depreca", comentario: "Sí" });
    expect(await anteriores()).toEqual([
      {
        usuario_id: await idDe(TRAMITADORA),
        funcion_id: "EXP-008",
        decision: "queda",
        comentario: "Sí",
        version: VERSION,
        respondida_en: INICIO,
        quitada_en: reloj,
      },
    ]);
    expect(await vigentes()).toEqual([
      {
        usuario_id: await idDe(TRAMITADORA),
        funcion_id: "EXP-008",
        decision: "depreca",
        comentario: "Sí",
        version: VERSION,
        actualizada_en: reloj,
      },
    ]);
  });

  it("cambiar solo el comentario conserva el anterior si llevaba un minuto o más, y no si menos", async () => {
    const headers = await sesionDe(app, TRAMITADORA);
    await guardar(headers, "EXP-008", { decision: "queda", comentario: "uno" });
    pasan(MINUTO - 1);
    await guardar(headers, "EXP-008", { decision: "queda", comentario: "dos" });
    expect(await anteriores()).toEqual([]);
    expect(await vigentes()).toMatchObject([{ comentario: "dos", actualizada_en: reloj }]);

    const guardada = reloj;
    pasan(MINUTO);
    await guardar(headers, "EXP-008", { decision: "queda", comentario: "tres" });
    expect(await anteriores()).toEqual([
      {
        usuario_id: await idDe(TRAMITADORA),
        funcion_id: "EXP-008",
        decision: "queda",
        comentario: "dos",
        version: VERSION,
        respondida_en: guardada,
        quitada_en: reloj,
      },
    ]);
  });

  it("guardar lo mismo otra vez no escribe nada, ni siquiera la fecha de la respuesta", async () => {
    const headers = await sesionDe(app, TRAMITADORA);
    await guardar(headers, "EXP-008", { decision: "queda", comentario: "Igual" });
    const antes = { vigentes: await vigentes(), anteriores: await anteriores() };
    pasan(10 * MINUTO);
    const res = await guardar(headers, "EXP-008", { decision: "queda", comentario: "Igual" });
    expect(res.statusCode).toBe(200);
    expect({ vigentes: await vigentes(), anteriores: await anteriores() }).toEqual(antes);
  });

  it("dejar en blanco una respuesta que no existe no añade nada", async () => {
    const res = await guardar(await sesionDe(app, TRAMITADORA), "EXP-008", {
      decision: null,
      comentario: "",
    });
    expect(res.statusCode).toBe(200);
    expect(await vigentes()).toEqual([]);
    expect(await anteriores()).toEqual([]);
    // Y tampoco cuando se repite tras haberla dejado en blanco.
    const headers = await sesionDe(app, TRAMITADORA);
    await guardar(headers, "EXP-008", { decision: "nose", comentario: "" });
    await guardar(headers, "EXP-008", { decision: null, comentario: "" });
    await guardar(headers, "EXP-008", { decision: null, comentario: "" });
    expect(await anteriores()).toHaveLength(1);
  });

  it("si no se puede conservar lo anterior, la respuesta no cambia", async () => {
    const headers = await sesionDe(app, TRAMITADORA);
    await guardar(headers, "EXP-008", { decision: "queda", comentario: "Antes" });
    const antes = { vigentes: await vigentes(), anteriores: await anteriores() };
    pasan(10 * MINUTO);
    await sql`ALTER TABLE expedientes.catalogo_respuestas_anteriores
      ADD CONSTRAINT prueba_falla CHECK (false) NOT VALID`.execute(bd.db);
    try {
      for (const cuerpo of [
        { decision: "depreca", comentario: "Antes" },
        { decision: null, comentario: "" },
      ]) {
        expect((await guardar(headers, "EXP-008", cuerpo)).statusCode).toBe(500);
        expect({ vigentes: await vigentes(), anteriores: await anteriores() }).toEqual(antes);
      }
    } finally {
      await sql`ALTER TABLE expedientes.catalogo_respuestas_anteriores
        DROP CONSTRAINT prueba_falla`.execute(bd.db);
    }
  });

  it("dos cambios a la vez no pierden ninguna respuesta", async () => {
    const headers = await sesionDe(app, TRAMITADORA);
    await guardar(headers, "EXP-008", { decision: "queda", comentario: "" });
    pasan(10 * MINUTO);
    const hechas = await Promise.all([
      guardar(headers, "EXP-008", { decision: "depreca", comentario: "" }),
      guardar(headers, "EXP-008", { decision: "nose", comentario: "" }),
    ]);
    expect(hechas.map((r) => r.statusCode)).toEqual([200, 200]);
    const decisiones = [
      ...(await anteriores()).map((f) => f.decision),
      ...(await vigentes()).map((f) => f.decision),
    ];
    expect(decisiones).toHaveLength(3);
    expect([...decisiones].sort()).toEqual(["depreca", "nose", "queda"]);
    expect((await anteriores())[0]?.decision).toBe("queda");
  });

  it("la tabla solo admite inserciones y borrar a la persona se rechaza sin llevarse nada", async () => {
    const headers = await sesionDe(app, CONSULTA);
    await guardar(headers, "EXP-008", { decision: "queda", comentario: "" });
    await guardar(headers, "EXP-008", { decision: "depreca", comentario: "" });
    const antes = { vigentes: await vigentes(), anteriores: await anteriores() };
    expect(antes.anteriores).toHaveLength(1);

    for (const orden of [
      sql`UPDATE expedientes.catalogo_respuestas_anteriores SET comentario = 'otro'`,
      sql`DELETE FROM expedientes.catalogo_respuestas_anteriores`,
      sql`TRUNCATE expedientes.catalogo_respuestas_anteriores`,
    ]) {
      await expect(orden.execute(bd.db)).rejects.toThrow(/solo admite inserciones/);
    }
    await expect(
      sql`DELETE FROM expedientes.usuarios WHERE id = ${await idDe(CONSULTA)}`.execute(bd.db),
    ).rejects.toThrow(/catalogo_respuestas_anteriores/);
    expect({ vigentes: await vigentes(), anteriores: await anteriores() }).toEqual(antes);
  });

  it("«Actuar como» conserva lo anterior de la persona vista y la auditoría dice quién fue", async () => {
    const headers = await sesionDe(app, ADMIN1);
    const sujeto = await idDe(TRAMITADORA);
    await app.inject({
      method: "POST",
      url: "/api/suplantacion",
      headers,
      payload: { sujetoId: sujeto, motivo: MOTIVO, minutos: 30 },
    });
    await app.inject({
      method: "POST",
      url: "/api/suplantacion/actuar",
      headers,
      payload: { motivo: MOTIVO_ACTUAR },
    });
    const confirmado = { ...headers, "x-confirmar-actuar": "1" };
    await guardar(confirmado, "EXP-008", { decision: "queda", comentario: "" });
    await guardar(confirmado, "EXP-008", { decision: "depreca", comentario: "" });
    expect(await anteriores()).toMatchObject([
      { usuario_id: sujeto, funcion_id: "EXP-008", decision: "queda" },
    ]);
    const actores = await bd.db
      .selectFrom("expedientes.auditoria")
      .select(["actor_id", "sujeto_id", "resultado"])
      .where("metodo", "=", "PUT")
      .where("ruta", "=", "/api/catalogo/respuestas/EXP-008")
      .execute();
    expect(actores).toEqual([
      { actor_id: await idDe(ADMIN1), sujeto_id: sujeto, resultado: 200 },
      { actor_id: await idDe(ADMIN1), sujeto_id: sujeto, resultado: 200 },
    ]);
  });
});
