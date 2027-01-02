import { readdirSync } from "node:fs";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { BdTemporal } from "@dys/pruebas-pg";
import { createLogger } from "@dys/registro";
import ExcelJS from "exceljs";
import { type Kysely, sql } from "kysely";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { cargarCatalogos } from "../src/server/catalogos.js";
import { ErrorConfiguracion } from "../src/server/config.js";
import type { Database } from "../src/server/db.js";
import { inventado } from "./catalogo-inventado.js";
import { abrirBanco } from "./maquinas-ayudas.js";
import { type Banco, crearBanco, crearBaseDeDatos, type Quien } from "./tablero-ayudas.js";

const AHORA = new Date("2027-01-10T09:00:00.000Z");
const NO_EXISTE = { error: "El catálogo no existe." };
const ACTOR = { actor_id_lanzadera: "900", actor_nombre: "Persona Prueba09" };

let bd: BdTemporal<Kysely<Database>>;
/** El reloj del servidor; cada prueba empieza en `AHORA`. */
let reloj = AHORA;
let carpeta: string;
let b: Banco;
let cerrar: () => Promise<void>;

const escribirCatalogo = (clave: string, datos: unknown) =>
  writeFile(
    join(carpeta, `${clave}.json`),
    typeof datos === "string" ? datos : JSON.stringify(datos),
  );

beforeAll(async () => {
  carpeta = await mkdtemp(join(tmpdir(), "catalogo-"));
  for (const clave of ["alfa", "beta"]) await escribirCatalogo(clave, inventado(clave));
  bd = await crearBaseDeDatos();
  ({ banco: b, cerrar } = await crearBanco(bd, {
    carpetaCatalogos: carpeta,
    ahora: () => reloj,
  }));
});
afterAll(async () => {
  await cerrar?.();
  await bd?.cerrar();
  await rm(carpeta, { recursive: true, force: true });
});
beforeEach(async () => {
  reloj = AHORA;
  await sql`TRUNCATE desarrollo.catalogo_participantes, desarrollo.catalogo_respuestas_quitadas, desarrollo.catalogo_suplantaciones CASCADE`.execute(
    bd.db,
  );
});

const foto = async () => ({
  participantes: await bd.db
    .selectFrom("desarrollo.catalogo_participantes")
    .selectAll()
    .orderBy("aplicacion")
    .orderBy("usuario_id")
    .execute(),
  respuestas: await bd.db
    .selectFrom("desarrollo.catalogo_respuestas")
    .selectAll()
    .orderBy("aplicacion")
    .orderBy("usuario_id")
    .orderBy("funcion_id")
    .execute(),
  suplantaciones: await bd.db
    .selectFrom("desarrollo.catalogo_suplantaciones")
    .selectAll()
    .orderBy("id")
    .execute(),
});
const VACIA = { participantes: [], respuestas: [], suplantaciones: [] };

const responder = (quien: Quien, app: string, funcion: string, cuerpo: object, extra = {}) =>
  b.pedir(quien, "PUT", `/api/catalogos/${app}/respuestas/${funcion}`, cuerpo, extra);

describe("quién puede responder", () => {
  it.each<[Quien, string[]]>([
    ["admin", ["alfa", "beta"]],
    ["alfa", ["alfa"]],
    // Entra en alfa sin ser tramitador: no tiene papel en el tablero, pero responde.
    ["otroPermiso", ["alfa"]],
    ["beta", ["beta"]],
    ["sinAcceso", []],
    ["sinPapel", []],
  ])("%s ve los catálogos de %j", async (quien, claves) => {
    const res = await b.pedir(quien, "GET", "/api/catalogos");
    expect(res.statusCode).toBe(200);
    expect(res.json().map((c: { clave: string }) => c.clave)).toEqual(claves);
  });

  it("responder el catálogo no abre el tablero a quien no es tramitador", async () => {
    expect((await b.pedir("otroPermiso", "GET", "/api/catalogos/alfa")).statusCode).toBe(200);
    expect((await b.pedir("otroPermiso", "GET", "/api/tareas")).statusCode).toBe(403);
  });

  it("tener solo los avisos de calidad no da entrada", async () => {
    const pase = { permisos: [{ clave: "alfa", permisos: ["EsUsuarioCalidadAvisos"] }] };
    const res = await b.pedir("sinPapel", "GET", "/api/catalogos", undefined, { pase });
    expect(res.json()).toEqual([]);
  });

  it("una aplicación a la que no se entra responde igual que una que no existe o no tiene catálogo", async () => {
    for (const [quien, app] of [
      ["beta", "alfa"],
      ["sinAcceso", "alfa"],
      ["admin", "gamma"],
      ["admin", "inventada"],
    ] as const) {
      for (const res of [
        await b.pedir(quien, "GET", `/api/catalogos/${app}`),
        await responder(quien, app, "INV-001", { decision: "queda" }),
        await b.pedir(quien, "PUT", `/api/catalogos/${app}/terminado`, { terminado: true }),
      ]) {
        expect(res.statusCode, `${quien} ${app}`).toBe(404);
        expect(res.json(), `${quien} ${app}`).toEqual(NO_EXISTE);
      }
    }
    expect(await foto()).toEqual(VACIA);
  });

  it("una máquina, con todos los alcances, ni lee ni responde", async () => {
    const m = await abrirBanco(bd, { carpetaCatalogos: carpeta });
    try {
      const { token } = await m.darDeAlta("ia-catalogo", ["leer", "actualizar", "administrar"]);
      for (const [method, url, payload] of [
        ["GET", "/api/catalogos", undefined],
        ["GET", "/api/catalogos/alfa", undefined],
        ["PUT", "/api/catalogos/alfa/respuestas/INV-001", { decision: "queda" }],
        ["PUT", "/api/catalogos/alfa/terminado", { terminado: true }],
        ["GET", "/api/catalogos/alfa/resultados", undefined],
        ["GET", "/api/catalogos/alfa/resultados.xlsx", undefined],
      ] as const) {
        const res = await m.banco.app.inject({
          method,
          url,
          headers: { authorization: `Bearer ${token}` },
          ...(payload && { payload }),
        });
        expect(res.statusCode, `${method} ${url}`).toBe(403);
      }
      expect(await foto()).toEqual(VACIA);
    } finally {
      await m.cerrar();
    }
  });
});

describe("responder", () => {
  it("sin respuestas devuelve el cuestionario entero, sin la huella", async () => {
    const res = await b.pedir("alfa", "GET", "/api/catalogos/alfa");
    const { app: _app, huella: _huella, ...visible } = inventado("alfa");
    expect(res.json()).toEqual({ ...visible, respuestas: {}, terminado: false });
  });

  it("guarda la decisión y el comentario, y repetir el guardado deja una sola fila", async () => {
    await responder("alfa", "alfa", "INV-001", { decision: "nose" });
    for (let i = 0; i < 2; i++) {
      const res = await responder("alfa", "alfa", "INV-001", {
        decision: "queda",
        comentario: "  Se usa\na diario.  ",
      });
      expect(res.statusCode).toBe(200);
      expect(res.json()).toEqual({ decision: "queda", comentario: "Se usa\na diario." });
    }
    expect(await foto()).toEqual({
      participantes: [
        {
          aplicacion: "alfa",
          usuario_id: "2",
          nombre: "Persona Prueba03",
          terminado_en: null,
          terminado_version: null,
        },
      ],
      respuestas: [
        {
          aplicacion: "alfa",
          usuario_id: "2",
          funcion_id: "INV-001",
          decision: "queda",
          comentario: "Se usa\na diario.",
          version: "2027-001",
          actualizada_en: AHORA,
        },
      ],
      suplantaciones: [],
    });
    const leido = (await b.pedir("alfa", "GET", "/api/catalogos/alfa")).json();
    expect(leido.respuestas).toEqual({
      "INV-001": { decision: "queda", comentario: "Se usa\na diario." },
    });
  });

  const quitadas = () =>
    bd.db.selectFrom("desarrollo.catalogo_respuestas_quitadas").selectAll().orderBy("id").execute();

  it("sin decisión ni comentario quita la respuesta y guarda lo que había", async () => {
    await responder("alfa", "alfa", "INV-001", { decision: "queda", comentario: "La uso." });
    await responder("alfa", "alfa", "INV-002", { decision: null, comentario: "Dudas." });
    const res = await responder("alfa", "alfa", "INV-001", { decision: null });
    expect(res.json()).toEqual({ decision: null, comentario: "" });
    expect((await foto()).respuestas.map((r) => r.funcion_id)).toEqual(["INV-002"]);
    const version = inventado("alfa").version;
    const comun = { aplicacion: "alfa", usuario_id: "2", version };
    const momentos = { respondida_en: AHORA, quitada_en: AHORA };
    const sinId = async () => (await quitadas()).map(({ id: _id, ...q }) => q);
    const primera = {
      ...comun,
      funcion_id: "INV-001",
      decision: "queda",
      comentario: "La uso.",
      ...momentos,
    };
    expect(await sinId()).toEqual([primera]);

    // En los resultados cuenta como sin responder.
    const { resultados, personas } = (
      await b.pedir("admin", "GET", "/api/catalogos/alfa/resultados")
    ).json();
    expect(resultados.find((r: { id: string }) => r.id === "INV-001")).toMatchObject({
      queda: 0,
      sinRespuesta: 1,
      comentarios: [],
    });
    expect(personas[0].respondidas).toBe(0);

    // Repetirlo no añade nada; responder y volver a quitar añade otra, y la primera sigue igual.
    await responder("alfa", "alfa", "INV-001", { decision: null });
    expect(await sinId()).toEqual([primera]);
    await responder("alfa", "alfa", "INV-001", { decision: "nose" });
    await responder("alfa", "alfa", "INV-001", { decision: null });
    expect(await sinId()).toEqual([primera, { ...primera, decision: "nose", comentario: "" }]);
  });

  it("quitarla varias veces a la vez guarda una sola fila", async () => {
    await responder("alfa", "alfa", "INV-001", { decision: "queda", comentario: "La uso." });
    const res = await Promise.all(
      [1, 2, 3, 4].map(() => responder("alfa", "alfa", "INV-001", { decision: null })),
    );
    expect(res.map((r) => r.statusCode)).toEqual([200, 200, 200, 200]);
    expect((await quitadas()).map((q) => [q.decision, q.comentario])).toEqual([
      ["queda", "La uso."],
    ]);
  });

  it("quitarla y responder a la vez: gana la última, y lo anterior queda guardado", async () => {
    for (let vez = 0; vez < 10; vez++) {
      // Cada vuelta empieza sin la respuesta que dejó la anterior.
      await sql`TRUNCATE desarrollo.catalogo_respuestas_quitadas, desarrollo.catalogo_respuestas`.execute(
        bd.db,
      );
      await responder("alfa", "alfa", "INV-001", { decision: "queda" });
      await Promise.all([
        responder("alfa", "alfa", "INV-001", { decision: null }),
        responder("alfa", "alfa", "INV-001", { decision: "nose" }),
      ]);
      const guardado = (await quitadas()).map((q) => q.decision);
      const vigente = (await foto()).respuestas.map((r) => r.decision);
      // Primero se quitó, o primero se respondió: no hay otro final posible.
      expect([
        { guardado: ["queda"], vigente: ["nose"] },
        { guardado: ["queda", "nose"], vigente: [] },
      ]).toContainEqual({ guardado, vigente });
    }
  });

  it("el guardado que espera a otro lleva la hora posterior", async () => {
    await responder("alfa", "alfa", "INV-001", { decision: "queda" });
    // Otra sesión tiene bloqueada la fila de la persona; mientras tanto pasa una hora.
    let soltar = () => {};
    const suelta = new Promise<void>((r) => {
      soltar = r;
    });
    let bloqueada = () => {};
    const lista = new Promise<void>((r) => {
      bloqueada = r;
    });
    const otra = bd.db.transaction().execute(async (trx) => {
      await sql`SELECT 1 FROM desarrollo.catalogo_participantes FOR UPDATE`.execute(trx);
      bloqueada();
      await suelta;
    });
    await lista;
    const guardado = responder("alfa", "alfa", "INV-001", { decision: "nose" });
    const esperando = () =>
      sql<{ n: number }>`SELECT count(*)::int AS n FROM pg_stat_activity
        WHERE datname = current_database() AND wait_event_type = 'Lock'`.execute(bd.db);
    await expect.poll(async () => (await esperando()).rows[0]?.n).toBe(1);
    reloj = new Date(AHORA.getTime() + 3_600_000);
    soltar();
    await otra;
    expect((await guardado).statusCode).toBe(200);
    expect((await foto()).respuestas).toMatchObject([{ decision: "nose", actualizada_en: reloj }]);
  });

  it("quitar una respuesta que no existe no guarda nada", async () => {
    await responder("alfa", "alfa", "INV-001", { decision: null });
    expect(await quitadas()).toEqual([]);
  });

  it("si no se puede guardar lo que había, la respuesta no se quita", async () => {
    await responder("alfa", "alfa", "INV-001", { decision: "queda" });
    const antes = await foto();
    await sql`ALTER TABLE desarrollo.catalogo_respuestas_quitadas
      ADD CONSTRAINT prueba_falla CHECK (funcion_id <> 'INV-001')`.execute(bd.db);
    try {
      const res = await responder("alfa", "alfa", "INV-001", { decision: null });
      expect(res.statusCode).toBe(500);
    } finally {
      await sql`ALTER TABLE desarrollo.catalogo_respuestas_quitadas DROP CONSTRAINT prueba_falla`.execute(
        bd.db,
      );
    }
    expect(await foto()).toEqual(antes);
  });

  describe("al cambiar una respuesta", () => {
    const enSegundos = (s: number) => new Date(AHORA.getTime() + s * 1000);
    /** Responde en el segundo `s`. */
    const en = async (s: number, cuerpo: object) => {
      reloj = enSegundos(s);
      const res = await responder("alfa", "alfa", "INV-001", cuerpo);
      expect(res.statusCode).toBe(200);
    };
    const anteriores = async () =>
      (await quitadas()).map((q) => [q.decision, q.comentario, q.respondida_en, q.quitada_en]);

    it("por otra decisión, guarda la anterior aunque sea de hace un instante", async () => {
      await en(0, { decision: "queda", comentario: "La uso." });
      await en(1, { decision: "depreca", comentario: "La uso." });
      expect(await anteriores()).toEqual([["queda", "La uso.", enSegundos(0), enSegundos(1)]]);
      expect((await foto()).respuestas).toMatchObject([
        { decision: "depreca", comentario: "La uso.", actualizada_en: enSegundos(1) },
      ]);
    });

    it("mientras se escribe un comentario no guarda cada pausa, pero sí el que había antes", async () => {
      await en(0, { decision: "queda", comentario: "La uso cada mes." });
      const textos = ["La", "La uso", "La uso a", "La uso a diario."];
      for (const [i, comentario] of textos.entries()) {
        await en(3600 + i * 5, { decision: "queda", comentario });
      }
      expect(await anteriores()).toEqual([
        ["queda", "La uso cada mes.", enSegundos(0), enSegundos(3600)],
      ]);
    });

    it("al borrar solo el comentario, guarda lo que decía", async () => {
      await en(0, { decision: "queda", comentario: "La uso." });
      await en(3600, { decision: "queda", comentario: "" });
      expect(await anteriores()).toEqual([["queda", "La uso.", enSegundos(0), enSegundos(3600)]]);
    });

    it("el límite es un minuto justo", async () => {
      await en(0, { decision: "queda", comentario: "Uno." });
      await en(59, { decision: "queda", comentario: "Dos." });
      expect(await anteriores()).toEqual([]);
      await en(119, { decision: "queda", comentario: "Tres." });
      expect((await anteriores()).map((a) => a[1])).toEqual(["Dos."]);
    });

    it("repetir lo mismo no guarda nada ni la hace pasar por reciente", async () => {
      await en(0, { decision: "queda", comentario: "La uso." });
      await en(3600, { decision: "queda", comentario: "La uso." });
      expect(await anteriores()).toEqual([]);
      expect((await foto()).respuestas).toMatchObject([{ actualizada_en: enSegundos(0) }]);
      // Un segundo después del reenvío se cambia: es la respuesta de hace una hora, no un borrador.
      await en(3601, { decision: "queda", comentario: "Otra cosa." });
      expect((await anteriores()).map((a) => a[1])).toEqual(["La uso."]);
    });

    it("al quitar la decisión y dejar el comentario, guarda la anterior aunque sea de hace un instante", async () => {
      await en(0, { decision: "queda", comentario: "La uso." });
      await en(1, { decision: null, comentario: "La uso." });
      expect(await anteriores()).toEqual([["queda", "La uso.", enSegundos(0), enSegundos(1)]]);
    });

    it("ir y volver de una decisión en segundos guarda las dos anteriores", async () => {
      await en(0, { decision: "queda" });
      await en(1, { decision: "depreca" });
      await en(2, { decision: "queda" });
      expect((await anteriores()).map((a) => a[0])).toEqual(["queda", "depreca"]);
    });

    it("si el reloj del servidor retrocede, guarda la anterior", async () => {
      await en(1000, { decision: "queda", comentario: "La uso." });
      await en(990, { decision: "queda", comentario: "Otra cosa." });
      expect((await anteriores()).map((a) => a[1])).toEqual(["La uso."]);
    });

    it("elegir la decisión de un comentario que no la tenía no es cambiarla", async () => {
      await en(0, { decision: null, comentario: "Dudas." });
      await en(1, { decision: "nose", comentario: "Dudas." });
      expect(await anteriores()).toEqual([]);
    });

    it("si no se puede guardar la anterior, la respuesta no cambia", async () => {
      await en(0, { decision: "queda" });
      const antes = await foto();
      await sql`ALTER TABLE desarrollo.catalogo_respuestas_quitadas
        ADD CONSTRAINT prueba_falla CHECK (funcion_id <> 'INV-001')`.execute(bd.db);
      try {
        const res = await responder("alfa", "alfa", "INV-001", { decision: "depreca" });
        expect(res.statusCode).toBe(500);
      } finally {
        await sql`ALTER TABLE desarrollo.catalogo_respuestas_quitadas DROP CONSTRAINT prueba_falla`.execute(
          bd.db,
        );
      }
      expect(await foto()).toEqual(antes);
    });
  });

  it("cada persona y cada aplicación tienen sus respuestas aparte", async () => {
    await responder("admin", "alfa", "INV-001", { decision: "queda" });
    await responder("admin", "beta", "INV-001", { decision: "depreca" });
    await responder("alfa", "alfa", "INV-001", { decision: "nose" });
    const de = async (quien: Quien, app: string) =>
      (await b.pedir(quien, "GET", `/api/catalogos/${app}`)).json().respuestas["INV-001"].decision;
    expect(await de("admin", "alfa")).toBe("queda");
    expect(await de("admin", "beta")).toBe("depreca");
    expect(await de("alfa", "alfa")).toBe("nose");

    await b.pedir("admin", "PUT", "/api/catalogos/alfa/terminado", { terminado: true });
    const terminado = async (app: string) =>
      (await b.pedir("admin", "GET", `/api/catalogos/${app}`)).json().terminado;
    expect(await terminado("alfa")).toBe(true);
    expect(await terminado("beta")).toBe(false);
  });

  it.each<[string, string, unknown]>([
    ["una función que no existe", "INV-999", { decision: "queda" }],
    ["una decisión que no existe", "INV-001", { decision: "otra" }],
    ["sin decisión", "INV-001", { comentario: "x" }],
    ["un comentario demasiado largo", "INV-001", { decision: null, comentario: "x".repeat(2001) }],
    ["un carácter de control", "INV-001", { decision: null, comentario: "a\u0000b" }],
    ["un campo de más", "INV-001", { decision: "queda", usuarioId: "1" }],
  ])("rechaza %s con 400 y no guarda nada", async (_caso, funcion, cuerpo) => {
    const res = await responder("alfa", "alfa", funcion, cuerpo as object);
    expect(res.statusCode).toBe(400);
    expect(await foto()).toEqual(VACIA);
  });

  it("admite un comentario de 2000 caracteres", async () => {
    const comentario = "x".repeat(2000);
    const res = await responder("alfa", "alfa", "INV-001", { decision: null, comentario });
    expect(res.statusCode).toBe(200);
  });
});

describe("«He terminado» y el progreso", () => {
  it("se marca y se desmarca sin perder las respuestas", async () => {
    await responder("alfa", "alfa", "INV-001", { decision: "queda" });
    // Un comentario sin decisión no cuenta como respondida.
    await responder("alfa", "alfa", "INV-002", { decision: null, comentario: "Dudas." });
    const resumen = async () => (await b.pedir("alfa", "GET", "/api/catalogos")).json()[0];
    const marcar = (terminado: boolean) =>
      b.pedir("alfa", "PUT", "/api/catalogos/alfa/terminado", { terminado });

    expect((await marcar(true)).json()).toEqual({ terminado: true });
    expect(await resumen()).toEqual({
      clave: "alfa",
      nombre: "Aplicación alfa",
      totalFunciones: 3,
      respondidas: 1,
      terminado: true,
    });
    expect((await b.pedir("alfa", "GET", "/api/catalogos/alfa")).json().terminado).toBe(true);
    expect((await foto()).participantes[0]).toMatchObject({
      terminado_en: AHORA,
      terminado_version: "2027-001",
    });

    expect((await marcar(false)).json()).toEqual({ terminado: false });
    expect(await resumen()).toMatchObject({ respondidas: 1, terminado: false });
    expect((await foto()).respuestas).toHaveLength(2);
  });

  it("rechaza un cuerpo sin «terminado»", async () => {
    const res = await b.pedir("alfa", "PUT", "/api/catalogos/alfa/terminado", {});
    expect(res.statusCode).toBe(400);
    expect(await foto()).toEqual(VACIA);
  });

  it("la respuesta a una función retirada se conserva, pero ni se enseña ni cuenta", async () => {
    await responder("alfa", "alfa", "INV-003", { decision: "queda" });
    const otra = await mkdtemp(join(tmpdir(), "catalogo-"));
    const { funciones } = inventado("alfa");
    await writeFile(
      join(otra, "alfa.json"),
      JSON.stringify(inventado("alfa", { version: "2027-002", funciones: funciones.slice(0, 2) })),
    );
    const n = await crearBanco(bd, { carpetaCatalogos: otra });
    try {
      const leido = (await n.banco.pedir("alfa", "GET", "/api/catalogos/alfa")).json();
      expect(leido.version).toBe("2027-002");
      expect(leido.respuestas).toEqual({});
      const [resumen] = (await n.banco.pedir("alfa", "GET", "/api/catalogos")).json();
      expect(resumen).toMatchObject({ totalFunciones: 2, respondidas: 0 });
      expect((await foto()).respuestas).toHaveLength(1);
    } finally {
      await n.cerrar();
      await rm(otra, { recursive: true, force: true });
    }
  });
});

describe("resultados", () => {
  const RUTAS = ["/api/catalogos/alfa/resultados", "/api/catalogos/alfa/resultados.xlsx"];

  /** Dos personas discrepan en INV-001; una comenta INV-002 sin decidir. Lo de beta no debe salir. */
  async function sembrar() {
    await responder("alfa", "alfa", "INV-001", { decision: "queda", comentario: "A diario" });
    await responder("alfa", "alfa", "INV-003", { decision: "nose" });
    await b.pedir("alfa", "PUT", "/api/catalogos/alfa/terminado", { terminado: true });
    await responder("otroPermiso", "alfa", "INV-001", { decision: "depreca" });
    await responder("otroPermiso", "alfa", "INV-002", { decision: null, comentario: "=1+1" });
    // La misma persona que responde alfa, en otra aplicación.
    const pase = { permisos: [{ clave: "beta", permisos: ["EsUsuarioCalidad"] }] };
    const enBeta = await responder("alfa", "beta", "INV-002", { decision: "queda" }, { pase });
    expect(enBeta.statusCode).toBe(200);
    // Participó y lo borró todo: ya no cuenta.
    await responder("alfa2", "alfa", "INV-001", { decision: "queda" });
    await responder("alfa2", "alfa", "INV-001", { decision: null });
  }

  it("solo los ve el administrador general, y no mientras ve como otra persona", async () => {
    await sembrar();
    for (const url of RUTAS) {
      expect((await b.pedir("admin", "GET", url)).statusCode, url).toBe(200);
      const res = await b.pedir("alfa", "GET", url);
      expect(res.statusCode, url).toBe(403);
      expect(res.body, url).not.toContain("A diario");
      expect((await b.pedir("beta", "GET", url)).statusCode, url).toBe(404);
      const pase = { suplantacion: { ...ACTOR, modo: "ver" as const } };
      expect((await b.pedir("alfa", "GET", url, undefined, { pase })).statusCode, url).toBe(403);
    }
  });

  it("cuenta por función, con los comentarios y el progreso de quien ha participado", async () => {
    await sembrar();
    const r = (await b.pedir("admin", "GET", RUTAS[0] as string)).json();
    expect(r.personas).toEqual([
      { id: "2", nombre: "Persona Prueba03", respondidas: 2, terminado: true },
      { id: "7", nombre: "Persona Prueba08", respondidas: 1, terminado: false },
    ]);
    expect(r.resultados).toEqual([
      {
        id: "INV-001",
        queda: 1,
        depreca: 1,
        nose: 0,
        sinRespuesta: 0,
        comentarios: [{ persona: "Persona Prueba03", decision: "queda", texto: "A diario" }],
      },
      {
        id: "INV-002",
        queda: 0,
        depreca: 0,
        nose: 0,
        sinRespuesta: 2,
        comentarios: [{ persona: "Persona Prueba08", decision: null, texto: "=1+1" }],
      },
      { id: "INV-003", queda: 0, depreca: 0, nose: 1, sinRespuesta: 1, comentarios: [] },
    ]);
  });

  it("el Excel lleva una fila por persona y función, y un comentario nunca es una fórmula", async () => {
    await sembrar();
    const res = await b.pedir("admin", "GET", RUTAS[1] as string);
    expect(res.headers["content-type"]).toBe(
      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    );
    expect(res.headers["content-disposition"]).toBe(
      'attachment; filename="catalogo-alfa-20270110.xlsx"',
    );
    const libro = new ExcelJS.Workbook();
    await libro.xlsx.load(res.rawPayload as unknown as ExcelJS.Buffer);
    const filas: unknown[][] = [];
    libro.worksheets[0]?.eachRow((fila) => {
      filas.push(Array.from({ length: 8 }, (_, i) => fila.getCell(i + 1).value));
    });
    const [una, dos, tres] = [1, 2, 3].map((n) => [`INV-00${n}`, "General", `Función 00${n}`]);
    expect(filas.shift()?.[0]).toMatch(/^Solo aparecen las personas que han participado/);
    expect(filas).toEqual([
      ["Persona", "Función", "Área", "Nombre de la función"].concat([
        "Decisión",
        "Comentario",
        "Ha terminado",
        "Versión",
      ]),
      ["Persona Prueba03", ...(una as string[]), "Se queda", "A diario", "Sí", "2027-001"],
      ["Persona Prueba03", ...(tres as string[]), "No lo sé", null, "Sí", "2027-001"],
      ["Persona Prueba08", ...(una as string[]), "Se depreca", null, "No", "2027-001"],
      ["Persona Prueba08", ...(dos as string[]), null, "=1+1", "No", "2027-001"],
    ]);
  });

  it("sin participantes, los resultados salen vacíos", async () => {
    const r = (await b.pedir("admin", "GET", RUTAS[0] as string)).json();
    expect(r.personas).toEqual([]);
    expect(r.resultados[0]).toMatchObject({ queda: 0, sinRespuesta: 0 });
    expect((await b.pedir("admin", "GET", RUTAS[1] as string)).statusCode).toBe(200);
  });
});

describe("registro", () => {
  const PRIVADO = "comentario-privado";
  const url = "/api/catalogos/alfa/respuestas/INV-001";
  const actuar = {
    pase: { suplantacion: { ...ACTOR, modo: "actuar" as const } },
    cabeceras: { "x-confirmar-actuar": "1" },
  };

  /** Lo que queda en el registro al hacer `pedir` sobre una aplicación con el registro encendido. */
  async function registroDe(pedir: (banco: Banco) => Promise<void>): Promise<string[]> {
    const lineas: string[] = [];
    const sink = { write: (l: string) => void lineas.push(l) };
    const logger = createLogger({
      serviceName: "prueba",
      environment: "test",
      version: "test",
      level: "DEBUG",
      stdout: sink,
      stderr: sink,
    });
    const n = await crearBanco(bd, {
      carpetaCatalogos: carpeta,
      logger,
    });
    try {
      await pedir(n.banco);
    } finally {
      await n.cerrar();
    }
    expect(lineas.join("")).toContain("/api/catalogos/");
    for (const dato of [PRIVADO, "Persona Prueba"]) expect(lineas.join("")).not.toContain(dato);
    return lineas;
  }

  it("al guardar lleva los identificadores de las dos personas, nunca el nombre ni el comentario", async () => {
    const lineas = await registroDe(async (banco) => {
      const cuerpo = { decision: "queda", comentario: PRIVADO };
      expect((await banco.pedir("alfa", "PUT", url, cuerpo, actuar)).statusCode).toBe(200);
    });
    const auditada = lineas.find((l) => l.includes("catalogo.responder")) ?? "";
    for (const dato of ['"sujeto_id":"2"', '"actor_id":"900"', '"funcion_id":"INV-001"']) {
      expect(auditada).toContain(dato);
    }
  });

  it("al ver los resultados y al exportarlos, que sí llevan nombres y comentarios, tampoco", async () => {
    await responder("alfa", "alfa", "INV-001", { decision: "queda", comentario: PRIVADO });
    const lineas = await registroDe(async (banco) => {
      const ver = await banco.pedir("admin", "GET", "/api/catalogos/alfa/resultados");
      expect(ver.body).toContain(PRIVADO);
      const excel = await banco.pedir("admin", "GET", "/api/catalogos/alfa/resultados.xlsx");
      expect(excel.statusCode).toBe(200);
    });
    const auditada = lineas.find((l) => l.includes("catalogo.exportar")) ?? "";
    expect(auditada).toContain('"sujeto_id":"1"');
    expect(auditada).toContain('"filas":1');
  });

  it("al rechazar la petición, tampoco", async () => {
    await registroDe(async (banco) => {
      for (const [ruta, cuerpo, estado] of [
        [url, { decision: PRIVADO, comentario: PRIVADO }, 400],
        [url, { decision: "queda", [PRIVADO]: "x" }, 400],
        ["/api/catalogos/otra/respuestas/INV-001", { decision: null, comentario: PRIVADO }, 404],
      ] as const) {
        expect((await banco.pedir("alfa", "PUT", ruta, cuerpo, actuar)).statusCode).toBe(estado);
      }
    });
  });

  it("si falla PostgreSQL, que cita la fila entera en su error, tampoco", async () => {
    const tabla = sql`desarrollo.catalogo_respuestas`;
    await sql`ALTER TABLE ${tabla} ADD CONSTRAINT falla CHECK (version = '')`.execute(bd.db);
    try {
      const lineas = await registroDe(async (banco) => {
        const cuerpo = { decision: "queda", comentario: PRIVADO };
        const res = await banco.pedir("alfa", "PUT", url, cuerpo, actuar);
        expect(res.statusCode).toBe(500);
        expect(res.body).not.toContain(PRIVADO);
      });
      expect(lineas.join("")).toContain("23514");
    } finally {
      await sql`ALTER TABLE ${tabla} DROP CONSTRAINT falla`.execute(bd.db);
    }
    // Ni la respuesta ni quien participa: el fallo lo deshace todo.
    expect(await foto()).toEqual(VACIA);
  });
});

describe("suplantación", () => {
  const con = (modo: "ver" | "actuar") => ({ pase: { suplantacion: { ...ACTOR, modo } } });

  it("«Ver como» lee, pero no responde", async () => {
    const leer = await b.pedir("alfa", "GET", "/api/catalogos/alfa", undefined, con("ver"));
    expect(leer.statusCode).toBe(200);
    const res = await responder("alfa", "alfa", "INV-001", { decision: "queda" }, con("ver"));
    expect(res.statusCode).toBe(403);
    expect(await foto()).toEqual(VACIA);
  });

  it("«Actuar como» confirmado guarda la respuesta del sujeto y deja constancia de las dos personas", async () => {
    const extra = { ...con("actuar"), cabeceras: { "x-confirmar-actuar": "1" } };
    const res = await responder("alfa", "alfa", "INV-001", { decision: "queda" }, extra);
    expect(res.statusCode).toBe(200);
    await b.pedir("alfa", "PUT", "/api/catalogos/alfa/terminado", { terminado: true }, extra);
    const { respuestas, suplantaciones } = await foto();
    expect(respuestas.map((r) => r.usuario_id)).toEqual(["2"]);
    const comun = {
      aplicacion: "alfa",
      usuario_id: "2",
      actor_id: "900",
      actor_nombre: "Persona Prueba09",
      hecho_en: AHORA,
    };
    expect(suplantaciones.map(({ id: _id, ...s }) => s)).toEqual([
      { ...comun, accion: "responder", funcion_id: "INV-001" },
      { ...comun, accion: "terminar", funcion_id: null },
    ]);
  });
});

describe("ficheros del catálogo", () => {
  const conFicheros = async (ficheros: Record<string, unknown>, probar: (c: string) => unknown) => {
    const propia = await mkdtemp(join(tmpdir(), "catalogo-"));
    try {
      for (const [nombre, datos] of Object.entries(ficheros)) {
        const texto = typeof datos === "string" ? datos : JSON.stringify(datos);
        await writeFile(join(propia, nombre), texto);
      }
      await probar(propia);
    } finally {
      await rm(propia, { recursive: true, force: true });
    }
  };

  it("carga todos los publicados, con sus funciones y su versión", () => {
    const publicados = readdirSync(new URL("../catalogo/", import.meta.url));
    const catalogos = cargarCatalogos();
    expect([...catalogos.keys()].map((clave) => `${clave}.json`)).toEqual(publicados.sort());
    expect(catalogos.get("nc")?.funciones).toHaveLength(200);
    // Las respuestas anteriores se dieron a la versión 2026-011, que tenía 143 funciones.
    expect(catalogos.get("expedientes")?.funciones).toHaveLength(196);
    expect(catalogos.get("expedientes")?.version).toBe("2026-013");
    // La clave es la del pase: con ella enlaza el menú de Gestión de Riesgos.
    expect(catalogos.get("riesgos")?.funciones).toHaveLength(158);
  });

  it("se sirve cada .json de la carpeta, y nada más", () =>
    conFicheros(
      { "nc.json": inventado("nc"), "alfa.json": inventado("alfa"), "README.md": "Un texto." },
      (c) => expect([...cargarCatalogos(c).keys()]).toEqual(["alfa", "nc"]),
    ));

  it("con la carpeta vacía arranca y no hay catálogos", () =>
    conFicheros({}, async (c) => {
      const vacio = await crearBanco(bd, { carpetaCatalogos: c });
      try {
        const res = await vacio.banco.pedir("admin", "GET", "/api/catalogos");
        expect(res.statusCode).toBe(200);
        expect(res.json()).toEqual([]);
      } finally {
        await vacio.cerrar();
      }
    }));

  it.each<[string, unknown, string]>([
    ["roto.json", "{ texto-del-fichero", "no es JSON válido"],
    ["mal.json", { ...inventado("mal"), version: "" }, "no cumple el esquema: version"],
    ["ajeno.json", inventado("alfa"), "es de otra aplicación"],
    ["Mal Nombre.json", inventado("alfa"), "no se llama como una clave de aplicación"],
  ])("con %s no arranca, y dice cuál sin citar su contenido", (nombre, datos, motivo) =>
    conFicheros({ [nombre]: datos }, async (c) => {
      const cargar = () => cargarCatalogos(c);
      expect(cargar).toThrow(ErrorConfiguracion);
      expect(cargar).toThrow(`catalogo/${nombre} ${motivo}`);
      expect(cargar).not.toThrow("texto-del-fichero");
      await expect(crearBanco(bd, { carpetaCatalogos: c })).rejects.toThrow(ErrorConfiguracion);
    }),
  );
});
