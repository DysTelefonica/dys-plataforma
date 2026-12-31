import ExcelJS from "exceljs";
import type { FastifyInstance } from "fastify";
import { sql } from "kysely";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { ADMIN1, CONSULTA, crearApp, limpiarEstado, sesionDe, TRAMITADORA } from "./helpers.js";
import { type BdTemporal, crearBd } from "./pg.js";

const VERSION = "2026-013";
/** La versión con la que se dieron las respuestas guardadas: poner al día el catálogo no la cambia. */
const RESPONDIDA = "2026-011";
const SOLO_LECTURA = { error: "Solo lectura: estás viendo como otra persona" };
const SOLO_ADMIN = { error: "Solo las personas administradoras pueden hacer esto." };
const XLSX = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
const MOTIVO = "Incidencia: no ve el expediente de su responsable";
const MOTIVO_ACTUAR = "Reproducir el error con su perfil exacto";

/** Las funciones que se sacan del cuestionario (S8). */
const EXCLUIDAS = [
  ...[1, 2, 3, 4, 5, 6, 7, 9, 10, 11, 12, 13, 15, 30, 31, 32, 38, 39, 40, 41, 43, 46, 48, 62],
  ...[63, 64, 73, 75, 76, 90, 95, 97, 109, 110, 114, 122, 129, 131, 163, 180, 184, 185],
].map((n) => `EXP-${String(n).padStart(3, "0")}`);

/** Se preguntaron y ya no existen en la 2026-013: siguen en el catálogo, marcadas, con sus respuestas. */
const RETIRADAS = ["EXP-069", "EXP-070", "EXP-071", "EXP-072", "EXP-083", "EXP-096"];
/** Añadidas después del cierre: de EXP-186 a EXP-200. */
const POSTERIORES = Array.from({ length: 15 }, (_, i) => `EXP-${186 + i}`);

/** Las que cambiaron de sentido o de alcance: conservan el texto que se preguntó. */
const CAMBIADAS = [14, 17, 37, 44, 74, 100, 117, 130, 143, 168, 172, 174, 175].map(
  (n) => `EXP-${String(n).padStart(3, "0")}`,
);

/** Las funciones que se preguntaron, con cualquier versión del catálogo. */
const TOTAL = 143;

const INICIO = new Date("2026-12-15T10:00:00Z");

let bd: BdTemporal;
let app: FastifyInstance;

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
  app = await crearApp(bd, { ahora: () => INICIO });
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
const anteriores = () =>
  bd.db
    .selectFrom("expedientes.catalogo_respuestas_anteriores")
    .selectAll()
    .orderBy("id")
    .execute();
/** Todo el contenido de las tres tablas del cuestionario, para compararlo antes y después. */
const nada = async () => ({
  respuestas: await bd.db
    .selectFrom("expedientes.catalogo_respuestas")
    .selectAll()
    .orderBy("usuario_id")
    .orderBy("funcion_id")
    .execute(),
  cierres: await bd.db
    .selectFrom("expedientes.catalogo_cierres")
    .selectAll()
    .orderBy("usuario_id")
    .execute(),
  anteriores: await anteriores(),
});

/** Una respuesta vigente, insertada directamente: la aplicación ya no escribe estas tablas. */
const responder = async (
  email: string,
  funcion: string,
  decision: "queda" | "depreca" | "nose" | null,
  comentario = "",
) =>
  bd.db
    .insertInto("expedientes.catalogo_respuestas")
    .values({
      usuario_id: await idDe(email),
      funcion_id: funcion,
      decision,
      comentario,
      version: RESPONDIDA,
      actualizada_en: INICIO,
    })
    .execute();
const terminar = async (email: string) =>
  bd.db
    .insertInto("expedientes.catalogo_cierres")
    .values({ usuario_id: await idDe(email), version: RESPONDIDA, terminado_en: INICIO })
    .execute();
const conservar = async (email: string, funcion: string, decision: "queda" | "depreca") =>
  bd.db
    .insertInto("expedientes.catalogo_respuestas_anteriores")
    .values({
      usuario_id: await idDe(email),
      funcion_id: funcion,
      decision,
      comentario: "",
      version: RESPONDIDA,
      respondida_en: INICIO,
      quitada_en: INICIO,
    })
    .execute();

const guardar = (headers: Cabeceras | undefined, funcion: string, payload: unknown) =>
  app.inject({
    method: "PUT",
    url: `/api/catalogo/respuestas/${funcion}`,
    ...(headers && { headers }),
    payload: payload as object,
  });
const cerrar = (headers: Cabeceras | undefined, payload: unknown) =>
  app.inject({
    method: "PUT",
    url: "/api/catalogo/terminado",
    ...(headers && { headers }),
    payload: payload as object,
  });
const leer = (headers: Cabeceras | undefined, url = "/api/catalogo") =>
  app.inject({ method: "GET", url, ...(headers && { headers }) });

describe("GET /api/catalogo", () => {
  it("devuelve el cuestionario de la versión 2026-013 con sus 17 áreas y 143 funciones preguntadas, sin respuestas", async () => {
    const res = await leer(await sesionDe(app, TRAMITADORA));
    expect(res.statusCode).toBe(200);
    const cuerpo = res.json();
    expect(cuerpo).toMatchObject({ version: VERSION, respuestas: {}, terminado: false });
    expect(cuerpo.areas).toHaveLength(17);
    expect(cuerpo.funciones).toHaveLength(TOTAL + POSTERIORES.length);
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

  it("no sirve las excluidas, marca las retiradas y las posteriores, y no repite identificadores", async () => {
    const cuerpo = (await leer(await sesionDe(app, TRAMITADORA))).json();
    const funciones: { id: string; marca?: string }[] = cuerpo.funciones;
    const marcadas = (marca: string) =>
      funciones
        .filter((f) => f.marca === marca)
        .map((f) => f.id)
        .sort();
    expect(marcadas("retirada")).toEqual(RETIRADAS);
    expect(marcadas("posterior")).toEqual(POSTERIORES);
    expect(funciones.filter((f) => "marca" in f)).toHaveLength(21);
    // Ningún identificador se repite ni se reutiliza: entre las servidas y las excluidas están todos, del 001 al 200.
    expect(EXCLUIDAS).toHaveLength(42);
    expect([...funciones.map((f) => f.id), ...EXCLUIDAS].sort()).toEqual(
      Array.from({ length: 200 }, (_, n) => `EXP-${String(n + 1).padStart(3, "0")}`),
    );
  });

  it("trece funciones, y solo ellas, llevan el texto que se preguntó, distinto del actual", async () => {
    const cuerpo = (await leer(await sesionDe(app, TRAMITADORA))).json();
    type Texto = { nombre?: string; descripcion: string };
    const funciones: (Required<Texto> & { id: string; preguntada?: Texto })[] = cuerpo.funciones;
    const con = funciones.filter((f) => "preguntada" in f);
    expect(con.map((f) => f.id).sort()).toEqual(CAMBIADAS);
    for (const { id, nombre, descripcion, preguntada } of con) {
      expect({ nombre, ...preguntada }, id).not.toEqual({ nombre, descripcion });
    }
    // Solo dos cambiaron de nombre; en EXP-100 la descripción es la misma.
    expect(con.filter((f) => f.preguntada?.nombre).map((f) => f.id)).toEqual([
      "EXP-100",
      "EXP-175",
    ]);
  });

  it("responde 401 sin sesión", async () => {
    const res = await leer(undefined);
    expect(res.statusCode).toBe(401);
  });
});

const CERRADO = {
  error:
    "El cuestionario de funciones ya está cerrado en esta aplicación: ahora se contesta en «Desarrollo». Sus cambios no se han guardado.",
};
const FORMA = { decision: "queda", comentario: "Respuesta nueva" };

/** Respuestas, cierres e historial de tres personas, para comprobar que nada cambia. */
async function sembrarTodo() {
  await responder(TRAMITADORA, "EXP-008", "queda", "La uso a diario");
  await responder(TRAMITADORA, "EXP-014", null, "Dudo");
  await responder(CONSULTA, "EXP-008", "depreca");
  await responder(ADMIN1, "EXP-016", "nose", "No sé");
  await terminar(TRAMITADORA);
  await terminar(ADMIN1);
  await conservar(CONSULTA, "EXP-008", "queda");
  expect((await nada()).anteriores).toHaveLength(1);
}

describe("el cuestionario está cerrado", () => {
  const RUTAS = [
    ["PUT /api/catalogo/respuestas/:funcionId", (h?: Cabeceras) => guardar(h, "EXP-008", FORMA)],
    ["PUT /api/catalogo/terminado", (h?: Cabeceras) => cerrar(h, { terminado: true })],
  ] as const;

  it.each(
    RUTAS.flatMap(([ruta, pedir]) => [
      [ruta, "una persona normal", TRAMITADORA, pedir],
      [ruta, "una persona de solo consulta", CONSULTA, pedir],
      [ruta, "una administradora", ADMIN1, pedir],
    ]),
  )("%s responde 410 a %s y no cambia ninguna fila", async (_ruta, _quien, email, pedir) => {
    await sembrarTodo();
    const antes = await nada();
    const res = await pedir(await sesionDe(app, email));
    expect(res.statusCode).toBe(410);
    expect(res.json()).toEqual(CERRADO);
    expect(await nada()).toEqual(antes);
  });

  it.each([
    ["una función que no existe", "EXP-999", FORMA],
    ["una función excluida del cuestionario", "EXP-001", FORMA],
    ["un id con otra forma", "cualquiera", FORMA],
    ["un id con un intento de inyección", "EXP-008'%20OR%20'1'='1", FORMA],
    ["una decisión inválida", "EXP-008", { decision: "quizá", comentario: "" }],
    ["sin decisión", "EXP-008", { comentario: "x" }],
    [
      "un comentario demasiado largo",
      "EXP-008",
      { decision: "queda", comentario: "x".repeat(2001) },
    ],
    ["un comentario con un carácter NUL", "EXP-008", { decision: "queda", comentario: "a\u0000b" }],
    ["dejarla en blanco", "EXP-008", { decision: null, comentario: "" }],
    ["un cuerpo que es una lista", "EXP-008", []],
    ["un cuerpo que es null", "EXP-008", null],
    ["un cuerpo vacío", "EXP-008", {}],
  ])(
    "PUT de respuesta con %s responde 410 y no cambia ninguna fila",
    async (_caso, funcion, cuerpo) => {
      await sembrarTodo();
      const antes = await nada();
      const res = await guardar(await sesionDe(app, TRAMITADORA), funcion, cuerpo);
      expect(res.statusCode).toBe(410);
      expect(res.json()).toEqual(CERRADO);
      expect(await nada()).toEqual(antes);
    },
  );

  it.each([
    ["terminar", { terminado: true }],
    ["reabrir", { terminado: false }],
    ["sin el campo", {}],
    ["un valor que no es booleano", { terminado: "si" }],
    ["un cuerpo que es null", null],
  ])("PUT de terminado con %s responde 410 y no cambia ninguna fila", async (_caso, cuerpo) => {
    await sembrarTodo();
    const antes = await nada();
    const res = await cerrar(await sesionDe(app, TRAMITADORA), cuerpo);
    expect(res.statusCode).toBe(410);
    expect(res.json()).toEqual(CERRADO);
    expect(await nada()).toEqual(antes);
  });

  it.each([
    ["respuestas", "/api/catalogo/respuestas/EXP-008"],
    ["terminado", "/api/catalogo/terminado"],
  ])(
    "un cuerpo mal formado o de otro tipo en %s también responde 410 y no cambia nada",
    async (_caso, url) => {
      await sembrarTodo();
      const antes = await nada();
      const headers = await sesionDe(app, TRAMITADORA);
      for (const [tipo, payload] of [
        ["application/json", '{"decision": "queda",'],
        ["application/x-www-form-urlencoded", "decision=queda&comentario=&terminado=true"],
      ] as const) {
        const res = await app.inject({
          method: "PUT",
          url,
          headers: { ...headers, "content-type": tipo },
          payload,
        });
        expect([tipo, res.statusCode, res.json()]).toEqual([tipo, 410, CERRADO]);
      }
      expect(await nada()).toEqual(antes);
    },
  );

  it.each([
    ["sin sesión", { "sec-fetch-site": "same-origin" }],
    ["una cookie que no es de sesión", { cookie: "sid=basura", "sec-fetch-site": "same-origin" }],
    ["una cookie vacía", { cookie: "", "sec-fetch-site": "same-origin" }],
  ])("quien no tiene sesión (%s) sigue recibiendo 401 en las dos rutas", async (_caso, headers) => {
    await sembrarTodo();
    const antes = await nada();
    expect((await guardar(headers as Cabeceras, "EXP-008", FORMA)).statusCode).toBe(401);
    expect((await cerrar(headers as Cabeceras, { terminado: true })).statusCode).toBe(401);
    expect(await nada()).toEqual(antes);
  });

  it("no cambia ninguna fila ni siquiera en cadena: todas las peticiones juntas", async () => {
    await sembrarTodo();
    const antes = await nada();
    const headers = await sesionDe(app, TRAMITADORA);
    const hechas = await Promise.all([
      guardar(headers, "EXP-008", { decision: "depreca", comentario: "Otro" }),
      guardar(headers, "EXP-008", { decision: null, comentario: "" }),
      guardar(headers, "EXP-014", { decision: "queda", comentario: "" }),
      cerrar(headers, { terminado: false }),
    ]);
    expect(hechas.map((r) => r.statusCode)).toEqual([410, 410, 410, 410]);
    expect(await nada()).toEqual(antes);
  });
});

describe("el cuestionario cerrado y la suplantación", () => {
  async function adminComo(email: string, actuar: boolean) {
    const headers = await sesionDe(app, ADMIN1);
    const ver = await app.inject({
      method: "POST",
      url: "/api/suplantacion",
      headers,
      payload: { sujetoId: await idDe(email), motivo: MOTIVO, minutos: 30 },
    });
    expect(ver.statusCode).toBe(201);
    if (actuar) {
      const escalar = await app.inject({
        method: "POST",
        url: "/api/suplantacion/actuar",
        headers,
        payload: { motivo: MOTIVO_ACTUAR },
      });
      expect(escalar.statusCode).toBe(200);
    }
    return headers;
  }

  it("«Ver como» sigue rechazando escribir (403) y no cambia ninguna fila", async () => {
    await sembrarTodo();
    const antes = await nada();
    const headers = await adminComo(TRAMITADORA, false);
    for (const res of [
      await guardar(headers, "EXP-008", FORMA),
      await cerrar(headers, { terminado: true }),
    ]) {
      expect(res.statusCode).toBe(403);
      expect(res.json()).toEqual(SOLO_LECTURA);
    }
    expect(await nada()).toEqual(antes);
    expect((await leer(headers)).statusCode).toBe(200);
  });

  it("«Actuar como» sin confirmar sigue pidiéndola (428) y, confirmado, responde 410 sin cambiar ninguna fila", async () => {
    await sembrarTodo();
    const antes = await nada();
    const headers = await adminComo(TRAMITADORA, true);
    expect((await guardar(headers, "EXP-008", FORMA)).statusCode).toBe(428);
    expect((await cerrar(headers, { terminado: true })).statusCode).toBe(428);
    const confirmado = { ...headers, "x-confirmar-actuar": "1" };
    for (const res of [
      await guardar(confirmado, "EXP-008", FORMA),
      await guardar(confirmado, "EXP-999", {}),
      await cerrar(confirmado, { terminado: true }),
      await cerrar(confirmado, { terminado: false }),
    ]) {
      expect(res.statusCode).toBe(410);
      expect(res.json()).toEqual(CERRADO);
    }
    expect(await nada()).toEqual(antes);
  });

  it("«Ver como» lee las respuestas y el «He terminado» de la persona vista", async () => {
    await responder(TRAMITADORA, "EXP-008", "queda", "La uso a diario");
    await responder(TRAMITADORA, "EXP-014", null, "Dudo");
    await terminar(TRAMITADORA);
    // Una respuesta de la propia Administradora 01 no debe verse mientras mira como Tramitadora.
    await responder(ADMIN1, "EXP-016", "depreca");

    const res = await leer(await adminComo(TRAMITADORA, false));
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
    const res = await leer(await adminComo(TRAMITADORA, false), url);
    expect(res.statusCode).toBe(403);
    expect(res.json()).toEqual(SOLO_ADMIN);
  });
});

describe("GET /api/catalogo con respuestas", () => {
  it("devuelve a cada persona solo lo suyo, con su «He terminado»", async () => {
    await sembrarTodo();
    const tramitadora = (await leer(await sesionDe(app, TRAMITADORA))).json();
    expect(tramitadora).toMatchObject({
      terminado: true,
      respuestas: {
        "EXP-008": { decision: "queda", comentario: "La uso a diario" },
        "EXP-014": { decision: null, comentario: "Dudo" },
      },
    });
    const consulta = (await leer(await sesionDe(app, CONSULTA))).json();
    expect(consulta).toMatchObject({
      terminado: false,
      respuestas: { "EXP-008": { decision: "depreca", comentario: "" } },
    });
    expect((await leer(await sesionDe(app, ADMIN1))).json().terminado).toBe(true);
  });

  it("no devuelve las respuestas de funciones que ya no están en el cuestionario", async () => {
    await responder(TRAMITADORA, "EXP-001", "queda");
    await responder(TRAMITADORA, "EXP-008", "queda");
    const { respuestas } = (await leer(await sesionDe(app, TRAMITADORA))).json();
    expect(Object.keys(respuestas)).toEqual(["EXP-008"]);
  });
});

/** Respuestas de prueba: dos personas discrepan en EXP-008; una comenta EXP-014. */
async function sembrarRespuestas() {
  await responder(TRAMITADORA, "EXP-008", "queda", "La uso a diario");
  await responder(CONSULTA, "EXP-008", "depreca");
  await responder(TRAMITADORA, "EXP-014", "nose", "No sé");
  await responder(CONSULTA, "EXP-016", null, "Solo comento");
  await terminar(TRAMITADORA);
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
    expect(r.totalFunciones).toBe(TOTAL);
    expect(r.funciones).toHaveLength(TOTAL);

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

/** Las filas del Excel, con sus diez columnas: una celda vacía es `null`. */
async function filasDe(contenido: Buffer) {
  const libro = new ExcelJS.Workbook();
  await libro.xlsx.load(contenido as unknown as ExcelJS.Buffer);
  const filas = (libro.worksheets[0]?.getSheetValues().slice(1) ?? []) as unknown[][];
  return filas.map((fila) => Array.from({ length: 10 }, (_, i) => fila[i + 1] ?? null));
}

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
    const res = await leer(await sesionDe(app, ADMIN1), "/api/catalogo/resultados.xlsx");
    expect(res.statusCode).toBe(200);
    expect(res.headers["content-type"]).toBe(XLSX);
    expect(res.headers["content-disposition"]).toBe(
      'attachment; filename="catalogo-funciones-20261215.xlsx"',
    );
    const filas = await filasDe(res.rawPayload);
    const tramitadora1 = await nombreDe(TRAMITADORA);
    const consulta3 = await nombreDe(CONSULTA);
    expect(filas[0]).toEqual([
      "Persona",
      "Función",
      "Área",
      "Nombre de la función",
      "Decisión",
      "Comentario",
      "Ha terminado",
      "Versión",
      "Situación",
      "Descripción que se preguntó",
    ]);
    expect(filas.slice(1).map((f) => f.slice(0, 8))).toEqual([
      // Orden por nombre de la persona: «Consulta 03» va antes que «Tramitadora 01».
      [
        consulta3,
        "EXP-008",
        "Avisos del menú principal",
        "Menú principal: aviso de tareas pendientes",
        "Se depreca",
        null,
        "No",
        RESPONDIDA,
      ],
      [
        consulta3,
        "EXP-016",
        "Búsqueda de expedientes (completa)",
        "Filtro por Estado",
        null,
        "Solo comento",
        "No",
        RESPONDIDA,
      ],
      [
        tramitadora1,
        "EXP-008",
        "Avisos del menú principal",
        "Menú principal: aviso de tareas pendientes",
        "Se queda",
        "La uso a diario",
        "Sí",
        RESPONDIDA,
      ],
      [
        tramitadora1,
        "EXP-014",
        "Búsqueda de expedientes (completa)",
        "Búsqueda por palabra clave",
        "No lo sé",
        "No sé",
        "Sí",
        RESPONDIDA,
      ],
    ]);
  });
});

/** Los valores esperados son los que daba el catálogo 2026-011, con las mismas filas guardadas. */
describe("poner al día el catálogo no cambia los resultados del cuestionario cerrado", () => {
  beforeEach(async () => {
    await responder(TRAMITADORA, "EXP-008", "queda");
    await responder(TRAMITADORA, "EXP-083", "depreca", "Ya no hace falta");
    await responder(TRAMITADORA, "EXP-096", null, "Dudo");
    await responder(CONSULTA, "EXP-083", "queda");
    // Una fila de una función que no se preguntó no se veía ni se contaba: tampoco ahora.
    await responder(CONSULTA, "EXP-186", "queda", "No se preguntó");
    await terminar(TRAMITADORA);
  });

  it("GET /api/catalogo devuelve las mismas respuestas", async () => {
    const tramitadora = (await leer(await sesionDe(app, TRAMITADORA))).json();
    expect(tramitadora.terminado).toBe(true);
    expect(tramitadora.respuestas).toEqual({
      "EXP-008": { decision: "queda", comentario: "" },
      "EXP-083": { decision: "depreca", comentario: "Ya no hace falta" },
      "EXP-096": { decision: null, comentario: "Dudo" },
    });
    const consulta = (await leer(await sesionDe(app, CONSULTA))).json();
    expect(consulta.respuestas).toEqual({ "EXP-083": { decision: "queda", comentario: "" } });
  });

  it("los resultados dan los mismos totales, respondidas, recuentos y comentarios", async () => {
    const r = (await leer(await sesionDe(app, ADMIN1), "/api/catalogo/resultados")).json();
    const persona = await nombreDe(TRAMITADORA);
    const personas: number = r.personas.length;
    expect(r.totalFunciones).toBe(TOTAL);
    expect(r.funciones).toHaveLength(TOTAL);
    const nadie = { queda: 0, depreca: 0, nose: 0, sinRespuesta: personas, comentarios: [] };
    const conDatos = r.funciones.filter(
      ({ id, ...f }: { id: string }) => JSON.stringify(f) !== JSON.stringify(nadie),
    );
    expect(conDatos).toEqual([
      { ...nadie, id: "EXP-008", queda: 1, sinRespuesta: personas - 1 },
      {
        id: "EXP-083",
        queda: 1,
        depreca: 1,
        nose: 0,
        sinRespuesta: personas - 2,
        comentarios: [{ persona, decision: "depreca", texto: "Ya no hace falta" }],
      },
      { ...nadie, id: "EXP-096", comentarios: [{ persona, decision: null, texto: "Dudo" }] },
    ]);
    const respondidas = r.personas.map((p: { nombre: string; respondidas: number }) => [
      p.nombre,
      p.respondidas,
    ]);
    expect(respondidas.slice(0, 2)).toEqual([
      [persona, 2],
      [await nombreDe(CONSULTA), 1],
    ]);
    expect(respondidas.slice(2).every(([, n]: [string, number]) => n === 0)).toBe(true);
  });

  const excel = async () => {
    const res = await leer(await sesionDe(app, ADMIN1), "/api/catalogo/resultados.xlsx");
    return (await filasDe(res.rawPayload)).slice(1);
  };

  it("el Excel da las mismas filas en sus ocho columnas", async () => {
    const [t, c] = [await nombreDe(TRAMITADORA), await nombreDe(CONSULTA)];
    const general = [
      "Ficha del expediente: guardar y datos generales",
      "General: responsables de calidad y seguridad",
    ];
    expect((await excel()).map((f) => f.slice(0, 8))).toEqual([
      [c, "EXP-083", ...general, "Se queda", null, "No", RESPONDIDA],
      [
        t,
        "EXP-008",
        "Avisos del menú principal",
        "Menú principal: aviso de tareas pendientes",
        "Se queda",
        null,
        "Sí",
        RESPONDIDA,
      ],
      [t, "EXP-083", ...general, "Se depreca", "Ya no hace falta", "Sí", RESPONDIDA],
      [
        t,
        "EXP-096",
        "Ficha del expediente: entidades y responsables",
        "Entidades: lugares de ejecución",
        null,
        "Dudo",
        "Sí",
        RESPONDIDA,
      ],
    ]);
  });

  it("el Excel dice en la última columna cuáles ya no existen", async () => {
    const retirada = "Ya no existe en el Access 2026-013";
    expect((await excel()).map((f) => f[8])).toEqual([retirada, null, retirada, retirada]);
  });

  it("el Excel lleva la descripción que se preguntó solo en las trece que cambiaron", async () => {
    await bd.db.deleteFrom("expedientes.catalogo_respuestas").execute();
    const { funciones } = (await leer(await sesionDe(app, CONSULTA))).json();
    for (const f of funciones) await responder(CONSULTA, f.id, "queda");
    const filas = await excel();
    expect(filas).toHaveLength(TOTAL);
    const textos = new Map(filas.filter((f) => f[9] !== null).map((f) => [f[1], f[9]]));
    expect([...textos.keys()]).toEqual(CAMBIADAS);
    expect(textos.get("EXP-117")).toBe(
      "Elimina el vínculo del documento con el expediente tras confirmar.",
    );
    // Con el nombre que tenía delante, en las dos que cambiaron de nombre.
    expect(textos.get("EXP-100")).toBe(
      "Entidades: alta rápida de comercial, CPV, lugar, PECAL o RAC. Botones «+» que crean un valor nuevo del catálogo sin salir de la ficha.",
    );
    expect(textos.get("EXP-175")).toMatch(
      /^Comprobaciones AGEDYS: responsables obligatorios y no quitar AGEDYS\. Para expedientes AGEDYS exige/,
    );
  });
});

describe("respuestas anteriores", () => {
  it("la tabla solo admite inserciones y borrar a la persona se rechaza sin llevarse nada", async () => {
    await responder(CONSULTA, "EXP-008", "depreca");
    await conservar(CONSULTA, "EXP-008", "queda");
    const antes = await nada();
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
    expect(await nada()).toEqual(antes);
  });
});
