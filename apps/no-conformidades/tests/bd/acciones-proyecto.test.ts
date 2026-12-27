import { createLogger } from "@dys/registro";
import type { FastifyInstance } from "fastify";
import { type Kysely, sql, type Transaction } from "kysely";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "../../src/server/app.js";
import { loadConfig } from "../../src/server/config.js";
import { createDb, type Database } from "../../src/server/db.js";
import { sembrar } from "../../src/server/seed-datos.js";
import { CABECERA_PASE, type Claves, crearClaves, firmarPase } from "../ayudas.js";
import { type BdTemporal, crearBd } from "./pg.js";

type Fila = Record<string, unknown>;
type Quien = { sub?: string; permiso?: string; suplantacion?: object };
const NCS = "noconformidades_legacy.tbnoconformidades";
const ACCIONES = "noconformidades_legacy.tbncaccioncorrectivas";
const TAREAS = "noconformidades_legacy.tbncaccionesrealizadas";
const TECNICO = { sub: "1", permiso: "EsUsuarioTecnico" };
const FECHA_Y_HORA = expect.stringMatching(/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d$/);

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
  method: "GET" | "POST" | "PUT",
  url: string,
  payload?: object,
  { sub = "3", permiso = "EsUsuarioCalidad", suplantacion }: Quien = {},
) => {
  const headers = {
    [CABECERA_PASE]: await firmarPase(claves, { [permiso]: true }, { sub, suplantacion }),
    "sec-fetch-site": "same-origin",
    "x-confirmar-actuar": "1",
  };
  const res = await app.inject({ method, url, headers, ...(payload && { payload }) });
  return { estado: res.statusCode, cuerpo: res.json() };
};
const crear = (nc: number | string, cuerpo: object, quien?: Quien) =>
  llamar("POST", `/api/nc-proyecto/${nc}/acciones`, cuerpo, quien);
const editar = (nc: number | string, accion: number | string, cuerpo: object, quien?: Quien) =>
  llamar("PUT", `/api/nc-proyecto/${nc}/acciones/${accion}`, cuerpo, quien);

const insertar = async (tabla: string, clave: string, fila: Fila): Promise<number> => {
  const nueva = await db
    .withTables<Record<string, Fila>>()
    .insertInto(tabla)
    .values(fila)
    .returning(clave)
    .executeTakeFirstOrThrow();
  return Number(nueva[clave]);
};
let siguiente = 100;
/** Con todos los datos generales que pide el Access. */
const nuevaNc = (cambios: Fila = {}) =>
  insertar(NCS, "idnoconformidad", {
    codigonoconformidad: `NC0${siguiente++}`,
    idexpediente: 1,
    expediente: "EXP-PRUEBA-01",
    descripcion: "Descripción",
    causayanalisraiz: "Causa",
    idtipo: 1,
    entidadresponsable: "Telefónica",
    detectadopor: "Cliente",
    responsabletelefonica: "prueba01",
    requierecontroleficacia: "No",
    estado: "REGISTRADA",
    cerrada: "Sí",
    ...cambios,
  });
const nuevaAccion = (nc: number, cambios: Fila = {}) =>
  insertar(ACCIONES, "idaccioncorrectiva", {
    idnoconformidad: nc,
    naccion: 1,
    accioncorrectiva: "Acción",
    fechaaccioncorrectiva: "2026-02-01",
    estado: "SINACCIONES",
    notas: "Nota",
    responsable: "prueba01",
    ...cambios,
  });
const nuevaTarea = (accion: number, numero: number, cambios: Fila) =>
  insertar(TAREAS, "idaccionrealizada", {
    idaccioncorrectiva: accion,
    naccion: numero,
    ...cambios,
  });
const TERMINADA = {
  fechainicio: "2026-02-01",
  fechafinprevista: "2026-02-10",
  fechafinreal: "2026-02-12",
};
const PENDIENTE = { fechainicio: "2026-02-03", fechafinprevista: "2099-02-10" };

const filas = async (tabla: string) =>
  (
    await sql<{ fila: Fila }>`SELECT to_jsonb(t) AS fila
      FROM ${sql.table(`noconformidades_legacy.${tabla}`)} t
      ORDER BY to_jsonb(t)::text`.execute(db)
  ).rows.map((r) => r.fila);
/** Todo lo que estas escrituras podrían tocar. */
const todo = async () => ({
  ncs: await filas("tbnoconformidades"),
  acciones: await filas("tbncaccioncorrectivas"),
  tareas: await filas("tbncaccionesrealizadas"),
  log: await filas("tblog"),
});
const nc = async (id: number) =>
  (await filas("tbnoconformidades")).find((f) => f.idnoconformidad === id) as Fila;
const accionesDe = async (id: number) =>
  (await filas("tbncaccioncorrectivas")).filter((f) => f.idnoconformidad === id);
const historial = async (accion: number) => (await filas("tblog")).filter((l) => l.idac === accion);

/** Lo rechaza con esa respuesta y no queda nada escrito. */
const seRechaza = async (peticion: () => ReturnType<typeof llamar>, estado: number, c: object) => {
  const antes = await todo();
  expect(await peticion()).toEqual({ estado, cuerpo: c });
  expect(await todo()).toEqual(antes);
};
const mal = (campos: object) => ({
  error: "Faltan datos o hay alguno que no es válido.",
  campos,
});

const NUEVA = { accion: "Acción nueva", responsable: "prueba02", notas: "Nota nueva" };
const BASE = { accion: "Acción", responsable: "prueba01", notas: "Nota" };
const cambio = (valores: object) => ({ base: BASE, valores: { ...BASE, ...valores } });
const SIN_CIERRE = { fprevcierre: null, fechacierre: null };

/** Lanza las escrituras con la fila bloqueada, para que las dos esperen a la vez. */
const aLaVez = async (
  bloquear: (trx: Transaction<Database>) => Promise<unknown>,
  lanzar: () => ReturnType<typeof llamar>[],
) => {
  const { lanzadas } = await db.transaction().execute(async (trx) => {
    await bloquear(trx);
    const peticiones = lanzar();
    const lanzadas = Promise.all(peticiones);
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
      .toBe(peticiones.length);
    return { lanzadas };
  });
  return lanzadas;
};
const bloquearNc = (id: number) => (trx: Transaction<Database>) =>
  sql`SELECT 1 FROM ${sql.table(NCS)} WHERE idnoconformidad = ${id} FOR UPDATE`.execute(trx);

describe("dar de alta una acción", () => {
  it("la guarda con el número siguiente, su estado y el de la NC, y no toca nada más", async () => {
    const id = await nuevaNc();
    await nuevaAccion(id, { naccion: 4 });
    const antes = await todo();
    const { estado, cuerpo } = await crear(id, {
      accion: "  Acción 'nueva'; sigue ",
      responsable: " prueba02 ",
      notas: " Nota 'nueva'; ",
    });
    expect({ estado, cuerpo }).toEqual({
      estado: 201,
      cuerpo: {
        id: expect.any(Number),
        numero: 5,
        codigo: (await nc(id)).codigonoconformidad,
        estadoAntes: "REGISTRADA",
        estado: "ACSSINTAREAS",
      },
    });
    const despues = await todo();
    const esNueva = (f: Fila) => f.idaccioncorrectiva === cuerpo.id;
    expect(despues.acciones.filter(esNueva)).toEqual([
      {
        idaccioncorrectiva: cuerpo.id,
        idnoconformidad: id,
        naccion: 5,
        accioncorrectiva: "Acción nueva: sigue",
        fechaaccioncorrectiva: FECHA_Y_HORA,
        estado: "SINACCIONES",
        fechainicialminima: null,
        fechafinalultima: null,
        fechafinprevistaultima: null,
        notas: "Nota 'nueva';",
        responsable: "prueba02",
      },
    ]);
    expect(despues.acciones.filter((f) => !esNueva(f))).toEqual(antes.acciones);
    expect(despues.tareas).toEqual(antes.tareas);
    const esLaNc = (f: Fila) => f.idnoconformidad === id;
    expect(despues.ncs.find(esLaNc)).toEqual({
      ...antes.ncs.find(esLaNc),
      ...SIN_CIERRE,
      estado: "ACSSINTAREAS",
      cerrada: "Sí",
    });
    expect(despues.ncs.filter((f) => !esLaNc(f))).toEqual(antes.ncs.filter((f) => !esLaNc(f)));
    expect(despues.log).toHaveLength(antes.log.length + 1);
  });

  it("la primera es la 1; sin responsable ni notas, quedan sin valor", async () => {
    const id = await nuevaNc();
    expect((await crear(id, { accion: "Sola" })).cuerpo.numero).toBe(1);
    expect(await accionesDe(id)).toMatchObject([{ naccion: 1, notas: null, responsable: null }]);
  });

  it("el histórico de la acción se lee en su ruta, como lo anota el Access: antes de calcular", async () => {
    const id = await nuevaNc();
    const { cuerpo } = await crear(id, NUEVA);
    expect(
      (await llamar("GET", `/api/nc-proyecto/acciones/${cuerpo.id}/historial`)).cuerpo,
    ).toEqual([
      {
        id: expect.any(Number),
        titulo: "Alta de Acción Correctiva",
        fecha: FECHA_Y_HORA,
        usuario: "Persona Prueba03",
        lineas: [
          "Alta de Acción Correctiva",
          `IDAccionCorrectiva:${cuerpo.id}`,
          `IDNoConformidad:${id}`,
          "NAccion:1",
          "AccionCorrectiva:Acción nueva",
          expect.stringMatching(
            /^FechaAccionCorrectiva:\d\d\/\d\d\/\d{4} (\d|1\d|2[0-3]):\d\d:\d\d$/,
          ),
          "ESTADO:NULL",
          "FechaInicialMinima:NULL",
          "FechaFinalUltima:NULL",
          "FechaFinPrevistaUltima:NULL",
          "Notas:Nota nueva",
          "Responsable:prueba02",
        ],
      },
    ]);
    expect(await historial(cuerpo.id)).toMatchObject([{ idnc: null, idar: null }]);
  });

  it("dice todo lo que falta o no vale a la vez", async () => {
    const id = await nuevaNc();
    const campos = {
      accion: "Escriba la acción correctiva",
      responsable: "Elija un responsable de la lista",
    };
    await seRechaza(() => crear(id, { accion: " ' ", responsable: "nadie" }), 400, mal(campos));
    await seRechaza(() => crear(id, []), 400, mal({ accion: campos.accion }));
    await seRechaza(
      () => crear(id, { ...NUEVA, responsable: 1, notas: 1 }),
      400,
      mal({ responsable: campos.responsable, notas: "Escriba un texto" }),
    );
  });

  it("otra igual en la misma NC, sin distinguir mayúsculas, no; en otra NC, sí", async () => {
    const id = await nuevaNc();
    await nuevaAccion(id, { accioncorrectiva: "Revisar: todo" });
    const repetida = { accion: "REVISAR; 'todo'" };
    const campos = { accion: "Ya hay otra acción igual en esta no conformidad" };
    await seRechaza(() => crear(id, repetida), 400, mal(campos));
    expect((await crear(await nuevaNc(), repetida)).estado).toBe(201);
  });

  it.each([
    "idexpediente",
    "descripcion",
    "causayanalisraiz",
    "idtipo",
    "entidadresponsable",
    "detectadopor",
    "responsabletelefonica",
    "requierecontroleficacia",
  ])("sin %s en los datos generales, no", async (columna) => {
    const id = await nuevaNc({ [columna]: null });
    const error = "Faltan datos en «General». Complételos para poder añadir acciones.";
    await seRechaza(() => crear(id, NUEVA), 409, { error });
  });

  it("dos a la vez acaban con números distintos y la NC con su estado", async () => {
    const id = await nuevaNc();
    const respuestas = await aLaVez(bloquearNc(id), () => [
      crear(id, { ...NUEVA, accion: "Una" }),
      crear(id, { ...NUEVA, accion: "Otra" }, { sub: "4" }),
    ]);
    expect(respuestas.map((r) => [r.estado, r.cuerpo.numero]).toSorted()).toEqual([
      [201, 1],
      [201, 2],
    ]);
    expect((await accionesDe(id)).map((a) => a.naccion).toSorted()).toEqual([1, 2]);
    expect((await nc(id)).estado).toBe("ACSSINTAREAS");
  });

  it("la misma dos veces a la vez: una se guarda y la otra es un 400", async () => {
    const id = await nuevaNc();
    const respuestas = await aLaVez(bloquearNc(id), () => [crear(id, NUEVA), crear(id, NUEVA)]);
    expect(respuestas.map((r) => r.estado).toSorted()).toEqual([201, 400]);
    expect(respuestas.find((r) => r.estado === 400)?.cuerpo).toEqual(
      mal({ accion: "Ya hay otra acción igual en esta no conformidad" }),
    );
    expect(await accionesDe(id)).toHaveLength(1);
  });

  it("en una guardada como cerrada sin ninguna tarea, deja de estarlo", async () => {
    const id = await nuevaNc({ estado: "Cerrada" });
    expect((await crear(id, NUEVA)).cuerpo).toMatchObject({
      estadoAntes: "Cerrada",
      estado: "ACSSINTAREAS",
    });
    expect((await nc(id)).estado).toBe("ACSSINTAREAS");
  });

  it("en una cerrada con sus tareas terminadas, sigue cerrada hasta que la acción tenga tareas", async () => {
    // NCProyecto.cls:508.
    const id = await nuevaNc({ estado: "Cerrada" });
    await nuevaTarea(await nuevaAccion(id), 1, TERMINADA);
    expect((await crear(id, NUEVA)).cuerpo).toMatchObject({
      estadoAntes: "Cerrada",
      estado: "Cerrada",
    });
    expect(await nc(id)).toMatchObject({ estado: "Cerrada", fechacierre: "2026-02-12T00:00:00" });
  });
});

describe("editar una acción", () => {
  it("guarda los campos, lo calculado de sus tareas y el estado de la NC, y nada más", async () => {
    // Lo calculado está atrasado en la acción y en la NC.
    const id = await nuevaNc();
    const accion = await nuevaAccion(id);
    await nuevaAccion(id, { naccion: 2, accioncorrectiva: "Otra" });
    await nuevaTarea(accion, 1, TERMINADA);
    await nuevaTarea(accion, 2, PENDIENTE);
    const antes = await todo();
    expect(
      await editar(id, accion, cambio({ accion: "Cambiada; 'sí'", responsable: "", notas: " " })),
    ).toEqual({
      estado: 200,
      cuerpo: {
        codigo: (await nc(id)).codigonoconformidad,
        estadoAntes: "REGISTRADA",
        estado: "ACSSINTAREAS",
      },
    });
    const despues = await todo();
    const esta = (f: Fila) => f.idaccioncorrectiva === accion;
    expect(despues.acciones.find(esta)).toEqual({
      ...antes.acciones.find(esta),
      accioncorrectiva: "Cambiada: sí",
      responsable: null,
      notas: null,
      estado: "ACTIVA",
      fechainicialminima: "2026-02-01T00:00:00",
      fechafinprevistaultima: "2099-02-10T00:00:00",
      // Vacía mientras quede una tarea sin terminar.
      fechafinalultima: null,
    });
    expect(despues.acciones.filter((f) => !esta(f))).toEqual(
      antes.acciones.filter((f) => !esta(f)),
    );
    expect(despues.tareas).toEqual(antes.tareas);
    const esLaNc = (f: Fila) => f.idnoconformidad === id;
    expect(despues.ncs.find(esLaNc)).toEqual({
      ...antes.ncs.find(esLaNc),
      estado: "ACSSINTAREAS",
      fprevcierre: "2099-02-10T00:00:00",
      fechacierre: null,
      cerrada: "No",
    });
    expect(despues.ncs.filter((f) => !esLaNc(f))).toEqual(antes.ncs.filter((f) => !esLaNc(f)));
    expect(despues.log).toHaveLength(antes.log.length + 1);
    expect(await historial(accion)).toEqual([
      {
        idlog: expect.any(Number),
        idnc: null,
        idac: accion,
        idar: null,
        usuario: "prueba03",
        fecha: FECHA_Y_HORA,
        titulo: "Edición de Acción Correctiva",
        linea: [
          "",
          "Edición de Acción Correctiva",
          "AccionCorrectiva_Inicial:Acción|AccionCorrectiva_Final:Cambiada: sí",
          "Notas_Inicial:Nota|Notas_Final:NULL",
          "Responsable_Inicial:prueba01|Responsable_Final:NULL",
        ].join("\r\n"),
      },
    ]);
  });

  it.each([
    ["sin tareas", [], "SINACCIONES", null],
    ["con todas terminadas", [TERMINADA, TERMINADA], "FINALIZADA", "2026-02-12T00:00:00"],
    [
      "con una vencida",
      [{ ...PENDIENTE, fechafinprevista: "2020-01-01" }],
      "PTEREPLANIFICAR",
      null,
    ],
    ["con una sin fin previsto", [{ fechainicio: "2026-02-01" }], "PTEREREGULARIZAR", null],
    ["con una sin fechas", [{}], "REGISTRADA", null],
  ])("%s, guarda el mismo estado que enseña la ficha", async (_caso, tareas, estado, fin) => {
    const id = await nuevaNc();
    const accion = await nuevaAccion(id, { estado: "Antiguo" });
    for (const [i, tarea] of tareas.entries()) await nuevaTarea(accion, i + 1, tarea);
    expect((await editar(id, accion, cambio({ notas: "Otra" }))).estado).toBe(200);
    expect(await accionesDe(id)).toMatchObject([{ estado, fechafinalultima: fin }]);
    expect((await llamar("GET", `/api/nc-proyecto/${id}`)).cuerpo.acciones).toMatchObject([
      { estado, finReal: fin?.slice(0, 10) ?? null },
    ]);
  });

  it("el texto que no se cambia se queda como estaba, con sus saltos y espacios; el que se cambia, como en el Access", async () => {
    const id = await nuevaNc();
    const viejo = " Una\nDos ";
    const accion = await nuevaAccion(id, { accioncorrectiva: viejo, notas: viejo });
    const suya = async () =>
      (await filas("tbncaccioncorrectivas")).find((a) => a.idaccioncorrectiva === accion);
    const base = { accion: viejo, notas: viejo, responsable: "prueba01" };
    // Un navegador manda los saltos a su manera: no es un cambio.
    const valores = { ...base, accion: "Una\r\nDos", notas: "Tres\nCuatro" };
    expect((await editar(id, accion, { base, valores })).estado).toBe(200);
    expect(await suya()).toMatchObject({ accioncorrectiva: viejo, notas: "Tres\r\nCuatro" });
  });

  it("también en una cerrada", async () => {
    const id = await nuevaNc({ estado: "Cerrada" });
    const accion = await nuevaAccion(id);
    await nuevaTarea(accion, 1, TERMINADA);
    expect((await editar(id, accion, cambio({ notas: "Otra" }))).cuerpo).toMatchObject({
      estadoAntes: "Cerrada",
      estado: "Cerrada",
    });
  });

  it("un responsable que ya no se ofrece vale si no se cambia", async () => {
    const id = await nuevaNc();
    const accion = await nuevaAccion(id, { responsable: "antiguo01" });
    const base = { ...BASE, responsable: "antiguo01" };
    const valores = { ...base, notas: "Otra" };
    expect((await editar(id, accion, { base, valores })).estado).toBe(200);
    expect(await accionesDe(id)).toMatchObject([{ responsable: "antiguo01", notas: "Otra" }]);
    const campos = { responsable: "Elija un responsable de la lista" };
    const otro = { base: valores, valores: { ...valores, responsable: "antiguo02" } };
    await seRechaza(() => editar(id, accion, otro), 400, mal(campos));
  });

  it("con el texto de otra acción de la NC, no", async () => {
    const id = await nuevaNc();
    const accion = await nuevaAccion(id);
    await nuevaAccion(id, { naccion: 2, accioncorrectiva: "Otra" });
    const campos = { accion: "Ya hay otra acción igual en esta no conformidad" };
    await seRechaza(() => editar(id, accion, cambio({ accion: "OTRA" })), 400, mal(campos));
  });

  it("si otra escritura guarda ese texto a la vez, el índice lo impide: 400", async () => {
    const id = await nuevaNc();
    const accion = await nuevaAccion(id);
    const otra = await nuevaAccion(id, { naccion: 2, accioncorrectiva: "Otra" });
    // Como el Access, que no bloquea la NC.
    const [respuesta] = await aLaVez(
      (trx) =>
        sql`UPDATE ${sql.table(ACCIONES)} SET accioncorrectiva = 'La misma'
          WHERE idaccioncorrectiva = ${otra}`.execute(trx),
      () => [editar(id, accion, cambio({ accion: "La misma" }))],
    );
    expect(respuesta).toEqual({
      estado: 400,
      cuerpo: mal({ accion: "Ya hay otra acción igual en esta no conformidad" }),
    });
    expect(await historial(accion)).toEqual([]);
  });

  it("sin cambios, sin la base o sin texto, no se guarda", async () => {
    const id = await nuevaNc();
    const accion = await nuevaAccion(id);
    const igual = { error: "No hay cambios que guardar." };
    await seRechaza(() => editar(id, accion, cambio({ notas: " Nota " })), 409, igual);
    const sinBase = { error: "La petición no es válida.", campos: {} };
    await seRechaza(() => editar(id, accion, { valores: NUEVA }), 400, sinBase);
    const sinTexto = mal({ accion: "Escriba la acción correctiva" });
    await seRechaza(() => editar(id, accion, cambio({ accion: " " })), 400, sinTexto);
  });

  it("dos personas a la vez: una guarda y la otra recibe lo de la primera", async () => {
    const id = await nuevaNc();
    const accion = await nuevaAccion(id);
    const respuestas = await aLaVez(bloquearNc(id), () => [
      editar(id, accion, cambio({ notas: "Una" }), { sub: "3" }),
      editar(id, accion, cambio({ notas: "Otra" }), { sub: "4" }),
    ]);
    expect(respuestas.map((r) => r.estado).toSorted()).toEqual([200, 409]);
    const [notas, quien] =
      respuestas[0]?.estado === 200 ? ["Una", "Persona Prueba03"] : ["Otra", "Persona Prueba04"];
    // Quién y cuándo salen del histórico de la acción: el de la NC está vacío.
    expect(respuestas.find((r) => r.estado === 409)?.cuerpo).toEqual({
      error: `No se ha grabado: ${quien} ha cambiado esta acción.`,
      codigo: "cambiada",
      quien,
      cuando: FECHA_Y_HORA,
      valores: { ...BASE, notas },
    });
    expect(await accionesDe(id)).toMatchObject([{ notas }]);
    expect(await historial(accion)).toHaveLength(1);
  });

  it("se abre con lo que está guardado, y solo desde su NC", async () => {
    const id = await nuevaNc();
    const accion = await nuevaAccion(id);
    const abrir = (nc: number) =>
      llamar("GET", `/api/nc-proyecto/${nc}/acciones/${accion}/edicion`);
    const huella = expect.stringMatching(/^\d+-[0-9a-f]{64}$/);
    const sinTareas = { tareas: [], documentos: 0, replanificaciones: 0, huella };
    expect(await abrir(id)).toEqual({
      estado: 200,
      cuerpo: { numero: 1, valores: BASE, ...sinTareas },
    });
    expect((await abrir(await nuevaNc())).estado).toBe(404);
  });

  it("404 si la acción no existe o es de otra NC, y 400 si el identificador no vale", async () => {
    const id = await nuevaNc();
    const ajena = await nuevaAccion(await nuevaNc());
    const noExiste = { error: "No existe o ya no está." };
    await seRechaza(() => editar(id, 999_999, cambio(NUEVA)), 404, noExiste);
    await seRechaza(() => editar(id, ajena, cambio(NUEVA)), 404, noExiste);
    await seRechaza(() => editar(id, "x", cambio(NUEVA)), 400, {
      error: "Identificador no válido.",
    });
  });
});

describe.each<[caso: string, escribir: (id: number | string, quien?: Quien) => Promise<unknown>]>([
  ["el alta", (id, quien) => crear(id, NUEVA, quien)],
  [
    "la edición",
    async (id, quien) => {
      const accion = typeof id === "number" ? (await accionesDe(id))[0] : undefined;
      return editar(id, Number(accion?.idaccioncorrectiva ?? 1), cambio(NUEVA), quien);
    },
  ],
])("%s", (_caso, escribir) => {
  const conAccion = async (cambios?: Fila) => {
    const id = await nuevaNc(cambios);
    await nuevaAccion(id);
    return id;
  };
  const rechazada = async (id: number | string, estado: number, error: string, quien?: Quien) => {
    const antes = await todo();
    expect(await escribir(id, quien)).toEqual({ estado, cuerpo: { error } });
    expect(await todo()).toEqual(antes);
  };

  it("403 a un técnico, 404 si la NC no existe y 400 si el identificador no vale", async () => {
    const id = await conAccion();
    const soloCalidad =
      "Solo Calidad y los administradores pueden hacer cambios en No Conformidades.";
    await rechazada(id, 403, soloCalidad, TECNICO);
    await rechazada(99_999, 404, "No existe o ya no está.");
    await rechazada("x", 400, "Identificador no válido.");
  });

  it("en una borrada o en una vinculada, no, salvo que la original ya no exista", async () => {
    const borrada = await conAccion({ borrado: -1 });
    await rechazada(borrada, 409, "Está borrada. Para cambiarla, primero hay que habilitarla.");
    const original = await nuevaNc();
    const { codigonoconformidad } = await nc(original);
    await rechazada(
      await conAccion({ idncasociada: original }),
      409,
      `Está vinculada a ${codigonoconformidad}. Sus acciones y tareas se copiaron al darla de alta y no se pueden cambiar.`,
    );
    const suelta = await conAccion({ idncasociada: 88_888 });
    expect(await escribir(suelta)).toMatchObject({ cuerpo: { estado: "ACSSINTAREAS" } });
  });

  it("en una original, no cambia sus vinculadas", async () => {
    const original = await conAccion();
    const vinculada = await conAccion({ idncasociada: original });
    const antes = [await nc(vinculada), await accionesDe(vinculada)];
    expect(await escribir(original)).toMatchObject({ cuerpo: { estado: "ACSSINTAREAS" } });
    expect([await nc(vinculada), await accionesDe(vinculada)]).toEqual(antes);
  });

  it("firma quien actúa de verdad", async () => {
    const id = await conAccion();
    const actor = { actor_id_lanzadera: "4", actor_nombre: "Persona Prueba04", modo: "actuar" };
    await escribir(id, { suplantacion: actor });
    const suyas = (await accionesDe(id)).map((a) => a.idaccioncorrectiva);
    const anotadas = (await filas("tblog")).filter((l) => suyas.includes(l.idac));
    expect(anotadas).toMatchObject([{ usuario: "prueba04" }]);
  });

  it("si falla el histórico, no queda nada", async () => {
    const id = await conAccion();
    const antes = await todo();
    await sql`ALTER TABLE noconformidades_legacy.tblog
      ADD CONSTRAINT falla CHECK (false) NOT VALID`.execute(db);
    try {
      expect(await escribir(id)).toMatchObject({ estado: 500 });
    } finally {
      await sql`ALTER TABLE noconformidades_legacy.tblog DROP CONSTRAINT falla`.execute(db);
    }
    expect(await todo()).toEqual(antes);
  });
});
