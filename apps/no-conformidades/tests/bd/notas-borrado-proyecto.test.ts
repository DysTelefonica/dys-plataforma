import { createLogger } from "@dys/registro";
import type { FastifyInstance } from "fastify";
import { type Kysely, sql } from "kysely";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "../../src/server/app.js";
import { loadConfig } from "../../src/server/config.js";
import { createDb, type Database } from "../../src/server/db.js";
import { BORRADA as ESTA_BORRADA } from "../../src/server/edicion-proyecto.js";
import { sembrar } from "../../src/server/seed-datos.js";
import { CABECERA_PASE, type Claves, crearClaves, firmarPase } from "../ayudas.js";
import { type BdTemporal, crearBd } from "./pg.js";

type Fila = Record<string, unknown>;
type Metodo = "GET" | "POST" | "PUT" | "DELETE";
type Quien = { sub?: string; permiso?: string; suplantacion?: object; confirma?: string };
type Escritura = [metodo: Metodo, que: "nota" | "borrado", cuerpo?: object];
const TABLA = "noconformidades_legacy.tbnoconformidades";
const TECNICO = { sub: "1", permiso: "EsUsuarioTecnico" };

const logger = createLogger({ serviceName: "prueba", environment: "test", enabled: false });
let bd: BdTemporal;
let db: Kysely<Database>;
let claves: Claves;
let app: FastifyInstance;
beforeAll(async () => {
  bd = await crearBd(true);
  await sembrar(bd.db, "2026-03-15");
  db = bd.db.withTables<Database>();
  claves = await crearClaves();
  app = await buildApp(loadConfig({ LANZADERA_JWKS: JSON.stringify(claves.jwks) }), {
    logger,
    db: createDb<Database>(bd.url, logger),
  });
});
afterAll(async () => {
  await app?.close();
  await bd?.cerrar();
});

const llamar = async (
  method: Metodo,
  url: string,
  payload?: object,
  { sub = "3", permiso = "EsUsuarioCalidad", suplantacion, confirma = "" }: Quien = {},
) => {
  const headers = {
    [CABECERA_PASE]: await firmarPase(claves, { [permiso]: true }, { sub, suplantacion }),
    "sec-fetch-site": "same-origin",
    "x-confirmar-actuar": "1",
    "x-confirmar-cambio": confirma,
  };
  const res = await app.inject({ method, url, headers, ...(payload && { payload }) });
  return { estado: res.statusCode, cuerpo: res.json() };
};
const escribir = (id: number | string, [metodo, que, cuerpo]: Escritura, quien?: Quien) =>
  llamar(metodo, `/api/nc-proyecto/${id}/${que}`, cuerpo, quien);

const ponerNota = (base: string, nota: string): Escritura => ["PUT", "nota", { base, nota }];
const quitarNota = (base: string): Escritura => ["DELETE", "nota", { base }];
const borrar = (motivo: string): Escritura => ["POST", "borrado", { motivo }];
const HABILITAR: Escritura = ["DELETE", "borrado"];

let siguiente = 100;
const nueva = async (cambios: Fila = {}): Promise<number> => {
  const { idnoconformidad } = await db
    .withTables<{ [TABLA]: Fila }>()
    .insertInto(TABLA)
    .values({
      codigonoconformidad: `NC0${siguiente++}`,
      expediente: "EXP-PRUEBA-01",
      esnoconformidad: -1,
      descripcion: "Descripción",
      requierecontroleficacia: "No",
      notas: "Nota",
      estado: "REGISTRADA",
      cerrada: "Sí",
      ...cambios,
    })
    .returning("idnoconformidad")
    .executeTakeFirstOrThrow();
  return Number(idnoconformidad);
};
/** Con una acción y una tarea por cada fecha de fin real. */
const conTareas = async (cambios: Fila, ...fines: (string | null)[]) => {
  const id = await nueva(cambios);
  await sql`WITH a AS (
      INSERT INTO noconformidades_legacy.tbncaccioncorrectivas
        (idnoconformidad, naccion, accioncorrectiva, fechaaccioncorrectiva)
      VALUES (${id}, 1, 'Acción', '2026-02-01') RETURNING idaccioncorrectiva)
    INSERT INTO noconformidades_legacy.tbncaccionesrealizadas
      (idaccioncorrectiva, naccion, fechainicio, fechafinprevista, fechafinreal)
    SELECT idaccioncorrectiva, n, '2026-02-01', '2099-02-10', fin
    FROM a, unnest(${fines}::date[]) WITH ORDINALITY AS f (fin, n)`.execute(db);
  return id;
};

const filas = async (tabla: string) =>
  (
    await sql<{ fila: Fila }>`
      SELECT to_jsonb(t) AS fila FROM ${sql.table(`noconformidades_legacy.${tabla}`)} t
      ORDER BY to_jsonb(t)::text`.execute(db)
  ).rows.map((r) => r.fila);
/** Todo lo que estas escrituras podrían tocar. */
const todo = async () => ({
  ncs: await filas("tbnoconformidades"),
  acciones: await filas("tbncaccioncorrectivas"),
  tareas: await filas("tbncaccionesrealizadas"),
  log: await filas("tblog"),
});
const fila = async (id: number) =>
  (await filas("tbnoconformidades")).find((f) => f.idnoconformidad === id) as Fila;
const historial = async (id: number) => (await filas("tblog")).filter((l) => l.idnc === id);

/** La guarda: en su fila cambia solo eso, se añade solo esa entrada y nada más se toca. */
const seGuarda = async (
  id: number,
  escritura: Escritura,
  estados: { estadoAntes: string; estado: string },
  cambios: Fila,
  entrada: { titulo: string; linea: string },
  quien?: Quien,
) => {
  const antes = await todo();
  const { codigonoconformidad: codigo } = await fila(id);
  expect(await escribir(id, escritura, quien)).toEqual({
    estado: 200,
    cuerpo: { codigo, ...estados },
  });
  const despues = await todo();
  const otras = (ncs: Fila[]) => ncs.filter((f) => f.idnoconformidad !== id);
  const suya = (ncs: Fila[]) => ncs.find((f) => f.idnoconformidad === id);
  expect(suya(despues.ncs)).toEqual({ ...suya(antes.ncs), ...cambios });
  expect(otras(despues.ncs)).toEqual(otras(antes.ncs));
  expect([despues.acciones, despues.tareas]).toEqual([antes.acciones, antes.tareas]);
  const conocidas = new Set(antes.log.map((l) => l.idlog));
  expect(despues.log).toHaveLength(antes.log.length + 1);
  expect(despues.log.filter((l) => !conocidas.has(l.idlog))).toEqual([
    {
      idlog: expect.any(Number),
      idnc: id,
      idac: null,
      idar: null,
      usuario: "prueba03",
      fecha: expect.any(String),
      ...entrada,
    },
  ]);
};
/** La rechaza con esa respuesta y no queda nada escrito. */
const seRechaza = async (
  id: number | string,
  escritura: Escritura,
  estado: number,
  cuerpo: object,
  quien?: Quien,
) => {
  const antes = await todo();
  expect(await escribir(id, escritura, quien)).toEqual({ estado, cuerpo });
  expect(await todo()).toEqual(antes);
};
const mal = (campos: object) => ({
  error: "Faltan datos o hay alguno que no es válido.",
  campos,
});
const SIN_CAMBIO_DE_ESTADO = { estadoAntes: "REGISTRADA", estado: "REGISTRADA" };

const TODAS: [caso: string, guardada: Fila, escritura: Escritura][] = [
  ["poner la nota", {}, ponerNota("Nota", "Otra")],
  ["quitar la nota", {}, quitarNota("Nota")],
  ["borrarla", {}, borrar("Motivo")],
  ["habilitarla", { borrado: -1, motivoborrado: "Motivo" }, HABILITAR],
];

describe.each(TODAS)("%s", (_caso, guardada, escritura) => {
  it("403 a un técnico, 404 si no existe y 400 si el identificador no vale", async () => {
    const id = await nueva(guardada);
    const antes = await todo();
    expect((await escribir(id, escritura, TECNICO)).estado).toBe(403);
    expect(await todo()).toEqual(antes);
    await seRechaza(99_999, escritura, 404, { error: "No existe o ya no está." });
    await seRechaza("x", escritura, 400, { error: "Identificador no válido." });
  });

  it("firma quien actúa de verdad", async () => {
    const id = await nueva(guardada);
    const actor = { actor_id_lanzadera: "4", actor_nombre: "Persona Prueba04", modo: "actuar" };
    expect((await escribir(id, escritura, { suplantacion: actor })).estado).toBe(200);
    expect(await historial(id)).toMatchObject([{ usuario: "prueba04" }]);
  });

  it("si falla el histórico, tampoco queda el cambio", async () => {
    const id = await nueva(guardada);
    const antes = await todo();
    await sql`ALTER TABLE noconformidades_legacy.tblog
      ADD CONSTRAINT falla CHECK (false) NOT VALID`.execute(db);
    try {
      expect((await escribir(id, escritura)).estado).toBe(500);
    } finally {
      await sql`ALTER TABLE noconformidades_legacy.tblog DROP CONSTRAINT falla`.execute(db);
    }
    expect(await todo()).toEqual(antes);
  });
});

describe("la nota", () => {
  it("los saltos de línea se guardan como en el Access, y no son un cambio", async () => {
    const id = await nueva({ notas: "Una\nDos" });
    expect((await escribir(id, ponerNota("Una\r\nDos", "Una\nDos"))).estado).toBe(409);
    expect((await escribir(id, ponerNota("Una\nDos", "Una\nDos\nTres"))).estado).toBe(200);
    expect(await fila(id)).toMatchObject({ notas: "Una\r\nDos\r\nTres" });
  });

  it("se guarda sin espacios alrededor; en el histórico, todos los campos, como el Access", async () => {
    // El estado guardado está atrasado: el Access no lo recalcula al guardar la nota.
    const id = await nueva({ notas: null, estado: "ENEJECUCION" });
    await seGuarda(
      id,
      ponerNota("", "  La 'nueva';\nsigue "),
      { estadoAntes: "ENEJECUCION", estado: "ENEJECUCION" },
      { notas: "La 'nueva';\r\nsigue" },
      {
        titulo: "Registrar Notas",
        linea: expect.stringMatching(
          /^\r\nAlta de No Conformidad\r\nIDNoConformidad:[\s\S]*\r\nNOTAS:La 'nueva';\r\nsigue\r\n/,
        ),
      },
    );
  });

  it("se quita, y el texto quitado se lee en el histórico", async () => {
    const id = await nueva({ notas: "Texto que se quita" });
    await seGuarda(
      id,
      quitarNota("Texto que se quita"),
      SIN_CAMBIO_DE_ESTADO,
      { notas: null },
      {
        titulo: "Registrar Eliminar Notas",
        linea: "\r\nEdición de No Conformidad\r\nNOTAS_Inicial:Texto que se quita|NOTAS_Final:NULL",
      },
    );
    expect((await llamar("GET", `/api/nc-proyecto/${id}/historial`)).cuerpo).toEqual([
      {
        id: expect.any(Number),
        titulo: "Registrar Eliminar Notas",
        fecha: expect.any(String),
        usuario: "Persona Prueba03",
        lineas: ["Edición de No Conformidad", "NOTAS_Inicial:Texto que se quita|NOTAS_Final:NULL"],
      },
    ]);
  });

  it("vacía, la misma o sin la base, no se guarda", async () => {
    const id = await nueva();
    const vacia = mal({ nota: "Escriba la nota" });
    await seRechaza(id, ponerNota("Nota", " \n "), 400, vacia);
    await seRechaza(id, ["PUT", "nota", { base: "Nota" }], 400, vacia);
    const igual = { error: "No hay cambios que guardar." };
    await seRechaza(id, ponerNota("Nota", " Nota "), 409, igual);
    const sinBase = { error: "La petición no es válida.", campos: {} };
    await seRechaza(id, ["PUT", "nota", { nota: "Otra" }], 400, sinBase);
    await seRechaza(id, ["DELETE", "nota"], 400, sinBase);
  });

  it("sin nota, no hay nada que quitar", async () => {
    const error = "No tiene ninguna nota.";
    await seRechaza(await nueva({ notas: null }), quitarNota(""), 409, { error });
    await seRechaza(await nueva({ notas: "" }), quitarNota(""), 409, { error });
  });

  it("si ya no es la que se miraba, ni se cambia ni se quita, y se dice la de ahora", async () => {
    const id = await nueva();
    expect((await escribir(id, ponerNota("Nota", "De otra persona"), { sub: "4" })).estado).toBe(
      200,
    );
    const cambiada = {
      error: "No se ha grabado: Persona Prueba04 ha cambiado esta no conformidad.",
      codigo: "cambiada",
      quien: "Persona Prueba04",
      cuando: expect.stringMatching(/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d$/),
      nota: "De otra persona",
    };
    await seRechaza(id, ponerNota("Nota", "Mía"), 409, cambiada);
    await seRechaza(id, quitarNota("Nota"), 409, cambiada);
    expect((await escribir(id, quitarNota("De otra persona"), { sub: "4" })).estado).toBe(200);
    await seRechaza(id, quitarNota("Nota"), 409, { ...cambiada, nota: "" });
  });

  it("dos personas a la vez: una guarda y la otra recibe la nota de la primera", async () => {
    const id = await nueva();
    // Con la NC bloqueada, las dos esperan a la vez.
    const { lanzadas } = await db.transaction().execute(async (trx) => {
      await sql`SELECT 1 FROM noconformidades_legacy.tbnoconformidades
        WHERE idnoconformidad = ${id} FOR UPDATE`.execute(trx);
      const lanzadas = Promise.all([
        escribir(id, ponerNota("Nota", "Una"), { sub: "3" }),
        escribir(id, ponerNota("Nota", "Otra"), { sub: "4" }),
      ]);
      await expect
        .poll(
          // Fuera de la transacción: dentro, esa vista no se actualiza.
          async () =>
            (
              await sql<{ n: number }>`SELECT count(*)::int AS n FROM pg_stat_activity
                WHERE datname = current_database() AND wait_event_type = 'Lock'`.execute(db)
            ).rows[0]?.n,
          { timeout: 20_000 },
        )
        .toBe(2);
      return { lanzadas };
    });
    const respuestas = await lanzadas;
    expect(respuestas.map((r) => r.estado).toSorted()).toEqual([200, 409]);
    const [nota, quien] =
      respuestas[0].estado === 200 ? ["Una", "Persona Prueba03"] : ["Otra", "Persona Prueba04"];
    expect(respuestas.find((r) => r.estado === 409)?.cuerpo).toMatchObject({
      codigo: "cambiada",
      quien,
      nota,
    });
    expect((await fila(id)).notas).toBe(nota);
    expect(await historial(id)).toHaveLength(1);
  });

  it("la de una borrada no se toca", async () => {
    const id = await nueva({ borrado: -1 });
    const error = "Está borrada. Para cambiarla, primero hay que habilitarla.";
    await seRechaza(id, ponerNota("Nota", "Otra"), 409, { error });
    await seRechaza(id, quitarNota("Nota"), 409, { error });
  });

  it("la de una vinculada es la de la original, salvo que esa ya no exista", async () => {
    const original = await nueva({ notas: "De la original" });
    const { codigonoconformidad } = await fila(original);
    const id = await nueva({ idncasociada: original });
    const error = `Está vinculada a ${codigonoconformidad}: la nota es la de la original y se cambia allí.`;
    await seRechaza(id, ponerNota("De la original", "Otra"), 409, { error });
    await seRechaza(id, quitarNota("De la original"), 409, { error });
    const suelta = await nueva({ idncasociada: 88_888 });
    expect((await escribir(suelta, ponerNota("Nota", "Otra"))).estado).toBe(200);
  });
});

describe("borrar", () => {
  it("la marca con su motivo; en el histórico, el texto del Access en tres líneas", async () => {
    const id = await nueva();
    const { codigonoconformidad: codigo } = await fila(id);
    await seGuarda(
      id,
      borrar(" Estaba duplicada "),
      { estadoAntes: "REGISTRADA", estado: "BORRADA" },
      { borrado: -1, motivoborrado: "Estaba duplicada", estado: "BORRADA" },
      {
        titulo: "Borrado de No Conformidad",
        linea: `Borrado de NoConformidad; ${codigo}\r\nIDNoConformidad: ${id}\r\nMotivo: Estaba duplicada`,
      },
    );
    expect((await llamar("GET", `/api/nc-proyecto/${id}/historial`)).cuerpo).toMatchObject([
      {
        titulo: "Borrado de No Conformidad",
        lineas: [
          `Borrado de NoConformidad; ${codigo}`,
          `IDNoConformidad: ${id}`,
          "Motivo: Estaba duplicada",
        ],
      },
    ]);
  });

  it("también una cerrada, una vinculada y una original, sin tocar las vinculadas a ella", async () => {
    const cerrada = await conTareas({ estado: "Cerrada" }, "2026-02-10");
    const original = await nueva();
    const vinculada = await nueva({ idncasociada: original });
    for (const id of [cerrada, vinculada, original]) {
      const antes = (await filas("tbnoconformidades")).filter((f) => f.idnoconformidad !== id);
      expect((await escribir(id, borrar("Motivo"))).cuerpo.estado).toBe("BORRADA");
      expect((await filas("tbnoconformidades")).filter((f) => f.idnoconformidad !== id)).toEqual(
        antes,
      );
    }
  });

  it("sin motivo o ya borrada, no", async () => {
    const sinMotivo = mal({ motivo: "Escriba el motivo" });
    const id = await nueva();
    await seRechaza(id, borrar(" "), 400, sinMotivo);
    await seRechaza(id, ["POST", "borrado"], 400, sinMotivo);
    const borrada = await nueva({ borrado: -1, motivoborrado: "El primero" });
    await seRechaza(borrada, borrar("Otro"), 409, { error: "Ya está borrada." });
  });
});

describe("habilitar", () => {
  const BORRADA = { borrado: -1, motivoborrado: "Motivo", estado: "BORRADA" };

  it.each([
    [
      "con una tarea pendiente, en ejecución",
      ["2026-02-10", null],
      { estado: "ENEJECUCION", fechacierre: null, cerrada: "No" },
    ],
    [
      "con todas las tareas terminadas, cerrada",
      ["2026-02-10", "2026-02-12"],
      { estado: "Cerrada", fechacierre: "2026-02-12T00:00:00", cerrada: "Sí" },
    ],
  ])("%s", async (_caso, fines, calculado) => {
    const id = await conTareas(BORRADA, ...fines);
    const { codigonoconformidad: codigo } = await fila(id);
    await seGuarda(
      id,
      HABILITAR,
      { estadoAntes: "BORRADA", estado: calculado.estado },
      { borrado: 0, motivoborrado: null, fprevcierre: "2099-02-10T00:00:00", ...calculado },
      {
        titulo: "Habilitación de No Conformidad",
        linea: `Habilitación de NoConformidad; ${codigo}\r\nIDNoConformidad: ${id}`,
      },
    );
  });

  it("mientras tanto no se cambia nada de una de proyecto, tampoco confirmándolo", async () => {
    // No requiere control de eficacia: aun así, lo que se dice es que está borrada.
    const id = await conTareas(BORRADA, null);
    const vacio = { fechaPrevista: "", control: "", fecha: "", resultado: "", conforme: "" };
    const antes = await todo();
    const cambios: [Metodo, string, object][] = [
      ["PUT", "nota", { base: "Nota", nota: "Otra" }],
      ["PUT", "control-eficacia", { base: vacio, valores: { ...vacio, control: "Algo" } }],
      ["POST", "acciones", { accion: "Otra", responsable: "", notas: "" }],
    ];
    for (const [metodo, que, cuerpo] of cambios) {
      const quien = { confirma: "borrada,evidencia" };
      const respuesta = await llamar(metodo, `/api/nc-proyecto/${id}/${que}`, cuerpo, quien);
      expect(respuesta, que).toEqual({ estado: 409, cuerpo: { error: ESTA_BORRADA } });
    }
    expect(await todo()).toEqual(antes);
  });

  it("una que no está borrada, no", async () => {
    await seRechaza(await nueva(), HABILITAR, 409, { error: "No está borrada." });
  });
});

describe("las vinculadas a una", () => {
  it("las que no están borradas, por código", async () => {
    const original = await nueva();
    const url = `/api/nc-proyecto/${original}/vinculadas`;
    expect(await llamar("GET", url)).toEqual({ estado: 200, cuerpo: { items: [] } });
    const vinculada = (codigonoconformidad: string, borrado = 0) =>
      nueva({ idncasociada: original, codigonoconformidad, borrado });
    const segunda = await vinculada("NC0902");
    const primera = await vinculada("NC0901");
    await vinculada("NC0900", -1);
    expect(await llamar("GET", url)).toEqual({
      estado: 200,
      cuerpo: {
        items: [
          { id: primera, codigo: "NC0901" },
          { id: segunda, codigo: "NC0902" },
        ],
      },
    });
  });

  it("403 a un técnico, 404 si no existe y 400 si el identificador no vale", async () => {
    const pedir = async (id: number | string, quien?: Quien) =>
      (await llamar("GET", `/api/nc-proyecto/${id}/vinculadas`, undefined, quien)).estado;
    expect(await pedir(await nueva(), TECNICO)).toBe(403);
    expect(await pedir(99_999)).toBe(404);
    expect(await pedir("x")).toBe(400);
  });
});
