import { createLogger } from "@dys/registro";
import type { FastifyInstance } from "fastify";
import { type Kysely, sql, type Transaction } from "kysely";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "../../src/server/app.js";
import { loadConfig } from "../../src/server/config.js";
import { createDb, type Database } from "../../src/server/db.js";
import { hoyEnMadrid } from "../../src/server/fechas.js";
import { sembrar } from "../../src/server/seed-datos.js";
import type { FichaNc } from "../../src/shared/ficha-proyecto.js";
import { CABECERA_PASE, type Claves, crearClaves, firmarPase } from "../ayudas.js";
import { type BdTemporal, crearBd } from "./pg.js";

type Fila = Record<string, unknown>;
type Quien = { sub?: string; permiso?: string; suplantacion?: object };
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
type Id = number | string;
const crear = (nc: Id, accion: Id, cuerpo: object, quien?: Quien) =>
  llamar("POST", `/api/nc-proyecto/${nc}/acciones/${accion}/tareas`, cuerpo, quien);
const editar = (nc: Id, tarea: Id, cuerpo: object, quien?: Quien) =>
  llamar("PUT", `/api/nc-proyecto/${nc}/tareas/${tarea}`, cuerpo, quien);
const abrir = (nc: Id, tarea: Id) =>
  llamar("GET", `/api/nc-proyecto/${nc}/tareas/${tarea}/edicion`);

const insertar = async (tabla: string, clave: string, fila: Fila): Promise<number> => {
  const nueva = await db
    .withTables<Record<string, Fila>>()
    .insertInto(`noconformidades_legacy.${tabla}`)
    .values(fila)
    .returning(clave)
    .executeTakeFirstOrThrow();
  return Number(nueva[clave]);
};
let siguiente = 100;
/** Con todos los datos generales que pide el Access. */
const nuevaNc = (cambios: Fila = {}) =>
  insertar("tbnoconformidades", "idnoconformidad", {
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
  insertar("tbncaccioncorrectivas", "idaccioncorrectiva", {
    idnoconformidad: nc,
    naccion: 1,
    accioncorrectiva: "Acción",
    fechaaccioncorrectiva: "2026-02-01",
    estado: "SINACCIONES",
    responsable: "prueba01",
    ...cambios,
  });
/** Empezada y sin terminar, con lo que dice `BASE`. */
const nuevaTarea = (accion: number, cambios: Fila = {}) =>
  insertar("tbncaccionesrealizadas", "idaccionrealizada", {
    idaccioncorrectiva: accion,
    naccion: 1,
    accionrealizada: "Tarea",
    fechaaccionrealizada: "2026-02-01T10:20:30",
    fechainicio: "2026-02-03",
    fechafinprevista: "2099-02-10",
    estado: "ACTIVA",
    notas: "Nota",
    responsable: "prueba01",
    ...cambios,
  });
const nuevoDocumento = (tarea: number) =>
  insertar("tbncdocumentos", "iddocumento", {
    idaccionrealizada: tarea,
    documento: `Documento ${tarea}`,
  });
const BASE = {
  tarea: "Tarea",
  inicio: "2026-02-03",
  finPrevisto: "2099-02-10",
  finReal: "",
  responsable: "prueba01",
  notas: "Nota",
};
const cambio = (valores: object, motivo?: unknown) => ({
  base: BASE,
  valores: { ...BASE, ...valores },
  motivo,
});
const NUEVA = {
  tarea: "Tarea nueva",
  inicio: "2026-02-04",
  finPrevisto: "2099-03-01",
  finReal: "",
  responsable: "prueba02",
  notas: "Nota nueva",
};
/** Una NC con una acción y una tarea sin terminar. */
const conTarea = async (enNc: Fila = {}, enTarea: Fila = {}) => {
  const id = await nuevaNc(enNc);
  const accion = await nuevaAccion(id);
  return { id, accion, tarea: await nuevaTarea(accion, enTarea) };
};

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
  replanificaciones: await filas("tbreplanificacionesproyecto"),
  documentos: await filas("tbncdocumentos"),
  log: await filas("tblog"),
});
type Todo = Awaited<ReturnType<typeof todo>>;
const una = (lista: Fila[], clave: string, id: number) =>
  lista.find((f) => f[clave] === id) as Fila;
const nc = async (id: number) => una(await filas("tbnoconformidades"), "idnoconformidad", id);
const laTarea = async (id: number) =>
  una(await filas("tbncaccionesrealizadas"), "idaccionrealizada", id);
const tareasDe = async (accion: number) =>
  (await filas("tbncaccionesrealizadas")).filter((f) => f.idaccioncorrectiva === accion);
const historial = async (tarea: number) =>
  (await filas("tblog"))
    .filter((l) => l.idar === tarea)
    .toSorted((a, b) => Number(a.idlog) - Number(b.idlog));
const replanificacionesDe = async (tarea: number) =>
  (await filas("tbreplanificacionesproyecto")).filter((r) => r.idaccionrealizada === tarea);

/** De lo que había, la NC, la acción y la tarea quedan como se dice y lo demás no cambia; el histórico, aparte. */
const soloCambian = (
  antes: Todo,
  despues: Todo,
  ids: { id: number; accion: number; tarea?: number },
  cambios: { nc: Fila; accion: Fila; tarea?: Fila },
) => {
  const con = (lista: Fila[], clave: string, id: number | undefined, cambiadas?: Fila) =>
    lista.map((f) => (f[clave] === id ? { ...f, ...cambiadas } : f));
  const igual = (a: Fila[], b: Fila[]) => {
    expect(a).toHaveLength(b.length);
    expect(a).toEqual(expect.arrayContaining(b));
  };
  igual(despues.ncs, con(antes.ncs, "idnoconformidad", ids.id, cambios.nc));
  igual(despues.acciones, con(antes.acciones, "idaccioncorrectiva", ids.accion, cambios.accion));
  const queHabia = new Set(antes.tareas.map((t) => t.idaccionrealizada));
  igual(
    despues.tareas.filter((t) => queHabia.has(t.idaccionrealizada)),
    con(antes.tareas, "idaccionrealizada", ids.tarea, cambios.tarea),
  );
  expect(despues.documentos).toEqual(antes.documentos);
};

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
const EVIDENCIA = "Adjunte la evidencia";
const FUTURA = "No puede ser posterior a hoy";
const NO_VALIDA = "Ponga una fecha válida";

/** Lanza las escrituras con algo bloqueado, cada una cuando la anterior ya espera: se atienden en ese orden. */
const enOrden = async (
  bloquear: (trx: Transaction<Database>) => Promise<unknown>,
  escrituras: (() => ReturnType<typeof llamar>)[],
) => {
  const { lanzadas } = await db.transaction().execute(async (trx) => {
    await bloquear(trx);
    const peticiones: ReturnType<typeof llamar>[] = [];
    for (const escritura of escrituras) {
      peticiones.push(escritura());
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
    }
    return { lanzadas: Promise.all(peticiones) };
  });
  return lanzadas;
};
const bloquearNc = (id: number) => (trx: Transaction<Database>) =>
  sql`SELECT 1 FROM noconformidades_legacy.tbnoconformidades
    WHERE idnoconformidad = ${id} FOR UPDATE`.execute(trx);

describe("dar de alta una tarea", () => {
  it("la guarda con el número siguiente y su estado, pone al día la acción y la NC, y no toca nada más", async () => {
    const id = await nuevaNc();
    const accion = await nuevaAccion(id);
    await nuevaTarea(accion, { naccion: 4, accionrealizada: "Otra" });
    // El número es por acción.
    await nuevaTarea(await nuevaAccion(id, { naccion: 2, accioncorrectiva: "Otra" }), {
      naccion: 9,
    });
    const antes = await todo();
    const { estado, cuerpo } = await crear(id, accion, {
      ...NUEVA,
      tarea: "  Tarea 'nueva'; sigue ",
      inicio: "2026-02-01",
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
        estado: "ENEJECUCION",
      },
    });
    const despues = await todo();
    expect(una(despues.tareas, "idaccionrealizada", cuerpo.id)).toEqual({
      idaccionrealizada: cuerpo.id,
      idaccioncorrectiva: accion,
      naccion: 5,
      accionrealizada: "Tarea nueva: sigue",
      fechaaccionrealizada: FECHA_Y_HORA,
      fechainicio: "2026-02-01T00:00:00",
      fechafinprevista: "2099-03-01T00:00:00",
      fechafinreal: null,
      estado: "ACTIVA",
      notas: "Nota 'nueva';",
      responsable: "prueba02",
    });
    expect(despues.tareas).toHaveLength(antes.tareas.length + 1);
    soloCambian(
      antes,
      despues,
      { id, accion },
      {
        nc: {
          estado: "ENEJECUCION",
          fprevcierre: "2099-03-01T00:00:00",
          fechacierre: null,
          cerrada: "No",
        },
        accion: {
          estado: "ACTIVA",
          fechainicialminima: "2026-02-01T00:00:00",
          fechafinprevistaultima: "2099-03-01T00:00:00",
          fechafinalultima: null,
        },
      },
    );
    expect(despues.replanificaciones).toEqual(antes.replanificaciones);
    expect(despues.log).toHaveLength(antes.log.length + 1);
  });

  it("basta con el texto: es la 1 y toma el responsable de la acción, si lo tiene", async () => {
    const id = await nuevaNc();
    const accion = await nuevaAccion(id, { responsable: "antiguo01" });
    expect((await crear(id, accion, { tarea: "Sola" })).cuerpo).toMatchObject({
      numero: 1,
      estado: "PLANIFICADA",
    });
    expect(await tareasDe(accion)).toMatchObject([
      {
        naccion: 1,
        fechainicio: null,
        fechafinprevista: null,
        estado: "REGISTRADA",
        notas: null,
        responsable: "antiguo01",
      },
    ]);
    const sin = await nuevaAccion(id, { naccion: 2, accioncorrectiva: "Otra", responsable: null });
    await crear(id, sin, { tarea: "Sola" });
    expect(await tareasDe(sin)).toMatchObject([{ responsable: null }]);
  });

  it.each([
    ["REGISTRADA", {}],
    ["ACTIVA", { inicio: "2026-02-03", finPrevisto: "2099-01-01" }],
    ["PTEREPLANIFICAR", { inicio: "2026-02-03", finPrevisto: "2026-02-04" }],
    // Un fin previsto anterior al inicio vale: lo avisa la pantalla.
    ["PTEREPLANIFICAR", { inicio: "2026-02-03", finPrevisto: "2026-01-01" }],
  ])("guarda el mismo estado que enseña la ficha: %s", async (estado, fechas) => {
    const id = await nuevaNc();
    const accion = await nuevaAccion(id);
    expect((await crear(id, accion, { tarea: "Sola", ...fechas })).estado).toBe(201);
    expect(await tareasDe(accion)).toMatchObject([{ estado }]);
    const ficha: FichaNc = (await llamar("GET", `/api/nc-proyecto/${id}`)).cuerpo;
    expect(ficha.acciones[0]?.tareas).toMatchObject([{ estado }]);
  });

  it.each([
    ["ayer", -1, "PTEREPLANIFICAR", "PTEREPLANIFICAR", "ENEJECUCIONFUERADEPLAZO"],
    // En el seguimiento ya está pendiente (constructor.bas:6479); en la ficha sigue activa (ARProyecto.cls:143).
    ["hoy", 0, "PTEREPLANIFICAR", "ACTIVA", "ENEJECUCION"],
    ["mañana", 1, "ACTIVA", "ACTIVA", "ENEJECUCION"],
  ])(
    "si vence %s: su ficha, lo que se guarda, su NC y el seguimiento",
    async (_dia, n, enSeguimiento, enFicha, enNc) => {
      const id = await nuevaNc();
      const accion = await nuevaAccion(id);
      const finPrevisto = new Date(Date.parse(hoyEnMadrid()) + n * 86_400_000)
        .toISOString()
        .slice(0, 10);
      const { cuerpo } = await crear(id, accion, { ...NUEVA, finPrevisto });
      expect(cuerpo.estado).toBe(enNc);
      expect(await tareasDe(accion)).toMatchObject([{ estado: enFicha }]);
      expect((await llamar("GET", `/api/nc-proyecto/${id}`)).cuerpo).toMatchObject({
        estado: enNc,
        acciones: [{ estado: enFicha, tareas: [{ estado: enFicha }] }],
      });
      const enLista = async (filtro: string) =>
        (
          await llamar("GET", `/api/seguimiento/proyecto/tareas?size=200${filtro}`)
        ).cuerpo.items.filter((t: Fila) => t.id === cuerpo.id);
      expect(await enLista("")).toMatchObject([{ estado: enSeguimiento, estadoNc: enNc }]);
      expect(await enLista("&estado=PENDIENTES")).toHaveLength(enSeguimiento === "ACTIVA" ? 0 : 1);
    },
  );

  it("el histórico de la tarea se lee en su ruta, con todos los campos, también el estado", async () => {
    const id = await nuevaNc();
    const accion = await nuevaAccion(id);
    const { cuerpo } = await crear(id, accion, NUEVA);
    expect((await llamar("GET", `/api/nc-proyecto/tareas/${cuerpo.id}/historial`)).cuerpo).toEqual([
      {
        id: expect.any(Number),
        titulo: "Alta de Acción Realizada",
        fecha: FECHA_Y_HORA,
        usuario: "Persona Prueba03",
        lineas: [
          "Alta de Acción Realizada",
          `IDAccionRealizada:${cuerpo.id}`,
          `IDAccionCorrectiva:${accion}`,
          "NAccion:1",
          "AccionRealizada:Tarea nueva",
          expect.stringMatching(
            /^FechaAccionRealizada:\d\d\/\d\d\/\d{4}( (\d|1\d|2[0-3]):\d\d:\d\d)?$/,
          ),
          "FechaInicio:04/02/2026",
          "FechaFinPrevista:01/03/2099",
          "FechaFinReal:NULL",
          "Estado:ACTIVA",
          "Notas:Nota nueva",
          "Responsable:prueba02",
        ],
      },
    ]);
    expect(await historial(cuerpo.id)).toMatchObject([{ idnc: null, idac: null }]);
  });

  it.each<[string, object, object]>([
    ["sin nada", { tarea: undefined }, { tarea: "Escriba la tarea" }],
    ["con un inicio futuro", { inicio: "2099-01-01" }, { inicio: FUTURA }],
    [
      "con fin previsto y sin inicio",
      { inicio: "" },
      { inicio: "Ponga el inicio: ya hay fin previsto" },
    ],
    [
      "con inicio y sin fin previsto",
      { finPrevisto: "" },
      { finPrevisto: "Ponga el fin previsto" },
    ],
    [
      "con fin real y sin lo demás",
      { inicio: "", finPrevisto: "", finReal: "2026-02-05" },
      { finPrevisto: "Ponga el fin previsto", evidencia: EVIDENCIA },
    ],
    [
      "con un fin real futuro",
      { finReal: "2099-01-01" },
      { finReal: FUTURA, evidencia: EVIDENCIA },
    ],
    [
      "con un fin real anterior al inicio",
      { finReal: "2026-02-03" },
      { finReal: "No puede ser anterior al inicio", evidencia: EVIDENCIA },
    ],
    ["ya terminada", { finReal: "2026-02-04" }, { evidencia: EVIDENCIA }],
    [
      "con todo mal, a la vez",
      {
        tarea: " ' ",
        inicio: "2099-01-01",
        finPrevisto: "",
        finReal: "2026-02-30",
        responsable: "nadie",
        notas: 1,
      },
      {
        tarea: "Escriba la tarea",
        inicio: FUTURA,
        finPrevisto: "Ponga el fin previsto",
        finReal: NO_VALIDA,
        responsable: "Elija un responsable de la lista",
        notas: "Escriba un texto",
      },
    ],
  ])("%s, no", async (_caso, cambios, campos) => {
    const id = await nuevaNc();
    const accion = await nuevaAccion(id);
    await seRechaza(() => crear(id, accion, { ...NUEVA, ...cambios }), 400, mal(campos));
  });

  it("empezada hoy, sí", async () => {
    const id = await nuevaNc();
    const hoy = hoyEnMadrid();
    const { estado } = await crear(id, await nuevaAccion(id), { ...NUEVA, inicio: hoy });
    expect(estado).toBe(201);
  });

  it("otra igual en la misma acción, sin distinguir mayúsculas, no; en otra acción, sí", async () => {
    const { id, accion } = await conTarea({}, { accionrealizada: "Revisar: todo" });
    const repetida = { ...NUEVA, tarea: "REVISAR; 'todo'" };
    const campos = { tarea: "Ya hay otra tarea igual en esta acción" };
    await seRechaza(() => crear(id, accion, repetida), 400, mal(campos));
    const otra = await nuevaAccion(id, { naccion: 2, accioncorrectiva: "Otra" });
    expect((await crear(id, otra, repetida)).estado).toBe(201);
  });

  it("si a la NC le faltan datos generales, no; editar una que ya existe, sí", async () => {
    const { id, accion, tarea } = await conTarea({ causayanalisraiz: null });
    const error = "Faltan datos en «General». Complételos para poder añadir tareas.";
    await seRechaza(() => crear(id, accion, NUEVA), 409, { error });
    expect((await editar(id, tarea, cambio({ notas: "Otra" }))).estado).toBe(200);
  });

  it("404 si la acción no existe o es de otra NC, y 400 si el identificador no vale", async () => {
    const id = await nuevaNc();
    const ajena = await nuevaAccion(await nuevaNc());
    const noExiste = { error: "No existe o ya no está." };
    await seRechaza(() => crear(id, 999_999, NUEVA), 404, noExiste);
    await seRechaza(() => crear(id, ajena, NUEVA), 404, noExiste);
    await seRechaza(() => crear(id, "x", NUEVA), 400, { error: "Identificador no válido." });
  });

  it("en una cerrada, deja de estarlo", async () => {
    const { id, accion } = await conTarea({ estado: "Cerrada" }, { fechafinreal: "2026-02-12" });
    expect((await crear(id, accion, NUEVA)).cuerpo).toMatchObject({
      estadoAntes: "Cerrada",
      estado: "ENEJECUCION",
    });
  });

  it("dos a la vez acaban con números distintos", async () => {
    const id = await nuevaNc();
    const accion = await nuevaAccion(id);
    const respuestas = await enOrden(bloquearNc(id), [
      () => crear(id, accion, { ...NUEVA, tarea: "Una" }),
      () => crear(id, accion, { ...NUEVA, tarea: "Otra" }, { sub: "4" }),
    ]);
    expect(respuestas.map((r) => [r.estado, r.cuerpo.numero])).toEqual([
      [201, 1],
      [201, 2],
    ]);
    expect((await tareasDe(accion)).map((t) => t.naccion).toSorted()).toEqual([1, 2]);
  });

  it("si el Access, que no bloquea la NC, usa a la vez el mismo número, toma el siguiente", async () => {
    const id = await nuevaNc();
    const accion = await nuevaAccion(id);
    const [respuesta] = await enOrden(
      (trx) =>
        sql`INSERT INTO noconformidades_legacy.tbncaccionesrealizadas
          (idaccioncorrectiva, naccion, accionrealizada) VALUES (${accion}, 1, 'Otra')`.execute(
          trx,
        ),
      [() => crear(id, accion, NUEVA)],
    );
    expect(respuesta).toMatchObject({ estado: 201, cuerpo: { numero: 2 } });
    expect(await historial(respuesta?.cuerpo.id)).toHaveLength(1);
  });
});

describe("editar una tarea", () => {
  it("el texto que no se cambia se queda como estaba, con sus saltos y espacios; el que se cambia, como en el Access", async () => {
    const viejo = " Una\nDos ";
    const { id, tarea } = await conTarea({}, { accionrealizada: viejo, notas: viejo });
    const suya = async () =>
      (await filas("tbncaccionesrealizadas")).find((t) => t.idaccionrealizada === tarea);
    const base = { ...BASE, tarea: viejo, notas: viejo };
    const valores = { ...base, tarea: "Una\r\nDos", notas: "Tres\nCuatro" };
    expect((await editar(id, tarea, { base, valores })).estado).toBe(200);
    expect(await suya()).toMatchObject({ accionrealizada: viejo, notas: "Tres\r\nCuatro" });
  });

  it("terminar la última, con su documento, cierra la NC y no toca nada más", async () => {
    const { id, accion, tarea } = await conTarea();
    await nuevoDocumento(tarea);
    const antes = await todo();
    expect(await editar(id, tarea, cambio({ finReal: "2026-02-12" }))).toEqual({
      estado: 200,
      cuerpo: {
        codigo: (await nc(id)).codigonoconformidad,
        estadoAntes: "REGISTRADA",
        estado: "Cerrada",
      },
    });
    const despues = await todo();
    const fin = "2026-02-12T00:00:00";
    soloCambian(
      antes,
      despues,
      { id, accion, tarea },
      {
        nc: { estado: "Cerrada", fprevcierre: "2099-02-10T00:00:00", fechacierre: fin },
        accion: {
          estado: "FINALIZADA",
          fechainicialminima: "2026-02-03T00:00:00",
          fechafinprevistaultima: "2099-02-10T00:00:00",
          fechafinalultima: fin,
        },
        // El Access pone en la fecha de la tarea la de su fin real.
        tarea: { fechafinreal: fin, fechaaccionrealizada: fin, estado: "FINALIZADA" },
      },
    );
    expect(despues.replanificaciones).toEqual(antes.replanificaciones);
    expect(despues.log).toHaveLength(antes.log.length + 1);
    expect(await historial(tarea)).toEqual([
      {
        idlog: expect.any(Number),
        idnc: null,
        idac: null,
        idar: tarea,
        usuario: "prueba03",
        fecha: FECHA_Y_HORA,
        titulo: "Edición de Acción Realizada",
        linea: [
          "",
          "Edición de Acción Realizada",
          "FechaFinReal_Inicial:NULL|FechaFinReal_Final:12/02/2026",
          "Estado_Inicial:ACTIVA|Estado_Final:FINALIZADA",
        ].join("\r\n"),
      },
    ]);
  });

  it("si la NC requiere control de eficacia, la deja pendiente de él", async () => {
    const { id, tarea } = await conTarea({
      requierecontroleficacia: "Sí",
      controleficacia: "Control",
      fechaprevistacontroleficacia: "2099-06-01",
    });
    await nuevoDocumento(tarea);
    const { cuerpo } = await editar(id, tarea, cambio({ finReal: "2026-02-12" }));
    expect(cuerpo).toMatchObject({ estado: "CERRADAPTECE" });
  });

  it("guarda los demás campos y, si no está terminada, su fecha queda sin valor", async () => {
    const { id, tarea } = await conTarea();
    const antes = await laTarea(tarea);
    const cambios = {
      tarea: " Cambiada; 'sí' ",
      inicio: "2026-02-05",
      responsable: "prueba02",
      notas: " ",
    };
    expect((await editar(id, tarea, cambio(cambios))).estado).toBe(200);
    expect(await laTarea(tarea)).toEqual({
      ...antes,
      accionrealizada: "Cambiada: sí",
      fechainicio: "2026-02-05T00:00:00",
      fechaaccionrealizada: null,
      responsable: "prueba02",
      notas: null,
    });
  });

  it("terminarla sin documentos, no; una terminada antes sin ellos se puede cambiar", async () => {
    const { id, tarea } = await conTarea();
    // El de otra tarea no cuenta.
    await nuevoDocumento((await conTarea()).tarea);
    const terminada = cambio({ finReal: "2026-02-12" });
    await seRechaza(() => editar(id, tarea, terminada), 400, mal({ evidencia: EVIDENCIA }));

    const antigua = await conTarea({}, { fechafinreal: "2026-02-12" });
    const base = { ...BASE, finReal: "2026-02-12" };
    const valores = { ...base, finReal: "2026-02-13", notas: "Otra" };
    expect((await editar(antigua.id, antigua.tarea, { base, valores })).estado).toBe(200);
  });

  it("quitar el inicio y el fin previsto la deja registrada, sin motivo ni replanificación", async () => {
    const fin = "2099-02-10T00:00:00";
    const { id, accion, tarea } = await conTarea({ estado: "ENEJECUCION", fprevcierre: fin });
    const antes = await todo();
    const sinPlan = cambio({ inicio: "", finPrevisto: "" });
    expect((await editar(id, tarea, sinPlan)).cuerpo).toMatchObject({
      estadoAntes: "ENEJECUCION",
      estado: "PLANIFICADA",
    });
    const despues = await todo();
    const sinFechas = { fechainicio: null, fechafinprevista: null, fechaaccionrealizada: null };
    soloCambian(
      antes,
      despues,
      { id, accion, tarea },
      {
        nc: { estado: "PLANIFICADA", fprevcierre: null, cerrada: "No" },
        accion: { estado: "REGISTRADA" },
        tarea: { ...sinFechas, estado: "REGISTRADA" },
      },
    );
    expect(despues.replanificaciones).toEqual(antes.replanificaciones);
    expect(despues.log).toHaveLength(antes.log.length + 1);
    expect((await historial(tarea))[0]?.linea).toBe(
      [
        "",
        "Edición de Acción Realizada",
        "FechaInicio_Inicial:03/02/2026|FechaInicio_Final:NULL",
        "FechaFinPrevista_Inicial:10/02/2099|FechaFinPrevista_Final:NULL",
        "Estado_Inicial:ACTIVA|Estado_Final:REGISTRADA",
      ].join("\r\n"),
    );
  });

  it.each([
    ["solo el fin previsto", {}, "Ponga otra fecha o quite también el inicio"],
    ["las dos con fin real", { inicio: "", finReal: "2026-02-12" }, "Ponga el fin previsto"],
  ])("no se puede quitar %s", async (_caso, cambios, finPrevisto) => {
    const { id, tarea } = await conTarea();
    await nuevoDocumento(tarea);
    const sinFin = cambio({ finPrevisto: "", ...cambios }, "Motivo");
    await seRechaza(() => editar(id, tarea, sinFin), 400, mal({ finPrevisto }));
  });

  it("las fechas se comprueban aunque no cambien, y todo se dice a la vez", async () => {
    const { id, accion, tarea } = await conTarea({}, { fechafinprevista: null });
    await nuevaTarea(accion, { naccion: 2, accionrealizada: "Otra" });
    const base = { ...BASE, finPrevisto: "" };
    const campos = { finPrevisto: "Ponga el fin previsto" };
    const nota = { base, valores: { ...base, notas: "Otra" } };
    await seRechaza(() => editar(id, tarea, nota), 400, mal(campos));
    const valores = { ...base, tarea: "OTRA", finReal: "2026-01-01" };
    await seRechaza(
      () => editar(id, tarea, { base, valores }),
      400,
      mal({
        ...campos,
        tarea: "Ya hay otra tarea igual en esta acción",
        finReal: "No puede ser anterior al inicio",
        evidencia: EVIDENCIA,
      }),
    );
  });

  it("sin responsable, toma el de la acción; si ya era ese, no hay nada que guardar", async () => {
    const { id, accion, tarea } = await conTarea();
    const sinCambios = { error: "No hay cambios que guardar." };
    await seRechaza(() => editar(id, tarea, cambio({ responsable: "" })), 409, sinCambios);
    const otra = await nuevaTarea(accion, {
      naccion: 2,
      accionrealizada: "Otra",
      responsable: "antiguo01",
    });
    const base = { ...BASE, tarea: "Otra", responsable: "antiguo01" };
    const editarOtra = (valores: object) =>
      editar(id, otra, { base, valores: { ...base, ...valores } });
    const campos = { responsable: "Elija un responsable de la lista" };
    await seRechaza(() => editarOtra({ responsable: "antiguo02" }), 400, mal(campos));
    expect((await editarOtra({ responsable: "" })).estado).toBe(200);
    expect(await laTarea(otra)).toMatchObject({ responsable: "prueba01" });
  });

  it("un responsable que ya no se ofrece vale si no se cambia", async () => {
    const { id, tarea } = await conTarea({}, { responsable: "antiguo01" });
    const base = { ...BASE, responsable: "antiguo01" };
    const { estado } = await editar(id, tarea, { base, valores: { ...base, notas: "Otra" } });
    expect(estado).toBe(200);
    expect(await laTarea(tarea)).toMatchObject({ responsable: "antiguo01", notas: "Otra" });
  });

  it("sin cambios o sin la base, no se guarda", async () => {
    const { id, tarea } = await conTarea();
    const igual = { error: "No hay cambios que guardar." };
    await seRechaza(() => editar(id, tarea, cambio({ notas: " Nota " }, "Motivo")), 409, igual);
    const sinBase = { error: "La petición no es válida.", campos: {} };
    await seRechaza(() => editar(id, tarea, { valores: NUEVA }), 400, sinBase);
  });

  it("dos personas a la vez: una guarda y la otra recibe lo de la primera", async () => {
    const { id, tarea } = await conTarea();
    const [una, otra] = await enOrden(bloquearNc(id), [
      () => editar(id, tarea, cambio({ notas: "Una" }), { sub: "4" }),
      () => editar(id, tarea, cambio({ finPrevisto: "2099-05-01" }, "Motivo")),
    ]);
    expect(una?.estado).toBe(200);
    expect(otra).toEqual({
      estado: 409,
      cuerpo: {
        error: "No se ha grabado: Persona Prueba04 ha cambiado esta tarea.",
        codigo: "cambiada",
        quien: "Persona Prueba04",
        cuando: FECHA_Y_HORA,
        valores: { ...BASE, notas: "Una" },
      },
    });
    expect(await laTarea(tarea)).toMatchObject({
      notas: "Una",
      fechafinprevista: "2099-02-10T00:00:00",
    });
    expect(await historial(tarea)).toHaveLength(1);
    expect(await replanificacionesDe(tarea)).toEqual([]);
  });

  it("se abre con lo que está guardado, sus documentos y sus replanificaciones, y solo desde su NC", async () => {
    const { id, accion, tarea } = await conTarea();
    await nuevoDocumento(tarea);
    await editar(id, tarea, cambio({ finPrevisto: "2099-05-01" }, "Motivo"));
    expect(await abrir(id, tarea)).toEqual({
      estado: 200,
      cuerpo: {
        numero: 1,
        accion: { id: accion, numero: 1 },
        valores: { ...BASE, finPrevisto: "2099-05-01" },
        documentos: 1,
        replanificaciones: 1,
        huella: expect.stringMatching(/^\d+-[0-9a-f]{64}$/),
      },
    });
    expect((await abrir(await nuevaNc(), tarea)).estado).toBe(404);
    expect((await abrir(id, "x")).estado).toBe(400);
  });

  it("404 si la tarea no existe o es de otra NC, y 400 si el identificador no vale", async () => {
    const id = await nuevaNc();
    const { tarea: ajena } = await conTarea();
    const noExiste = { error: "No existe o ya no está." };
    await seRechaza(() => editar(id, 999_999, cambio(NUEVA)), 404, noExiste);
    await seRechaza(() => editar(id, ajena, cambio(NUEVA)), 404, noExiste);
    await seRechaza(() => editar(id, "x", cambio(NUEVA)), 400, {
      error: "Identificador no válido.",
    });
  });
});

describe("replanificar", () => {
  it("cambiar el fin previsto guarda la replanificación, con su histórico, y no toca nada más", async () => {
    const { id, accion, tarea } = await conTarea();
    // La de otra NC no cuenta para el máximo.
    await conTarea({}, { fechafinprevista: "2099-12-01" });
    const antes = await todo();
    const nueva = cambio({ finPrevisto: "2099-03-10" }, " Falta material ");
    expect((await editar(id, tarea, nueva)).cuerpo).toMatchObject({ estado: "ENEJECUCION" });
    const despues = await todo();
    const fin = "2099-03-10T00:00:00";
    soloCambian(
      antes,
      despues,
      { id, accion, tarea },
      {
        nc: { estado: "ENEJECUCION", fprevcierre: fin, fechacierre: null, cerrada: "No" },
        accion: {
          estado: "ACTIVA",
          fechainicialminima: "2026-02-03T00:00:00",
          fechafinprevistaultima: fin,
          fechafinalultima: null,
        },
        tarea: { fechafinprevista: fin, fechaaccionrealizada: null },
      },
    );
    expect(await replanificacionesDe(tarea)).toEqual([
      {
        idreplanificacion: expect.any(Number),
        idnoconformidad: id,
        idaccionrealizada: tarea,
        fechareprogramacion: `${hoyEnMadrid()}T00:00:00`,
        fechaprevistaalinicio: "2099-02-10T00:00:00",
        fechaprevistareplanificada: fin,
        observaciones: "Falta material",
        maxglobalantesreplanificacion: "2099-02-10T00:00:00",
        maxglobaldespuesreplanificacion: fin,
        esaumentomaxglobal: -1,
      },
    ]);
    expect(despues.replanificaciones).toHaveLength(antes.replanificaciones.length + 1);
    expect(despues.replanificaciones).toEqual(expect.arrayContaining(antes.replanificaciones));
    expect(despues.log).toHaveLength(antes.log.length + 2);
    const quien = { id: expect.any(Number), fecha: FECHA_Y_HORA, usuario: "Persona Prueba03" };
    expect((await llamar("GET", `/api/nc-proyecto/tareas/${tarea}/historial`)).cuerpo).toEqual([
      {
        ...quien,
        titulo: "Edición de Acción Realizada",
        lineas: [
          "Edición de Acción Realizada",
          "FechaFinPrevista_Inicial:10/02/2099|FechaFinPrevista_Final:10/03/2099",
        ],
      },
      {
        ...quien,
        titulo: "Alta de Replanificación",
        lineas: [
          "Alta de Replanificación",
          "FechaPrevistaAlInicio:10/02/2099",
          "FechaPrevistaReplanificada:10/03/2099",
          "Observaciones:Falta material",
        ],
      },
    ]);
  });

  it.each([
    ["sin pasar del máximo", "2099-03-10", "2099-06-01", 0],
    ["pasando del máximo", "2099-07-01", "2099-07-01", -1],
    ["a una fecha anterior", "2099-01-10", "2099-06-01", 0],
  ])("con otra tarea en otra acción, %s", async (_caso, finPrevisto, maximo, aumento) => {
    const { id, tarea } = await conTarea();
    const otra = await nuevaAccion(id, { naccion: 2, accioncorrectiva: "Otra" });
    await nuevaTarea(otra, { fechafinprevista: "2099-06-01" });
    await nuevaTarea(otra, { naccion: 2, fechafinprevista: null, fechainicio: null });
    expect((await editar(id, tarea, cambio({ finPrevisto }, "Motivo"))).estado).toBe(200);
    expect(await replanificacionesDe(tarea)).toMatchObject([
      {
        fechaprevistareplanificada: `${finPrevisto}T00:00:00`,
        maxglobalantesreplanificacion: "2099-06-01T00:00:00",
        maxglobaldespuesreplanificacion: `${maximo}T00:00:00`,
        esaumentomaxglobal: aumento,
      },
    ]);
  });

  it("con una sola tarea, a una fecha anterior, el máximo baja; y se puede repetir desde la misma fecha", async () => {
    const { id, tarea } = await conTarea();
    const pasos = ["2099-02-10", "2099-01-10", "2099-02-10", "2099-01-10"];
    for (const [i, finPrevisto] of pasos.slice(1).entries()) {
      const base = { ...BASE, finPrevisto: pasos[i] };
      const cuerpo = { base, valores: { ...base, finPrevisto }, motivo: "Motivo" };
      expect((await editar(id, tarea, cuerpo)).estado).toBe(200);
    }
    const guardadas = (await replanificacionesDe(tarea)).toSorted(
      (a, b) => Number(a.idreplanificacion) - Number(b.idreplanificacion),
    );
    expect(guardadas.map((r) => r.esaumentomaxglobal)).toEqual([0, -1, 0]);
    expect(guardadas[0]).toMatchObject({
      maxglobalantesreplanificacion: "2099-02-10T00:00:00",
      maxglobaldespuesreplanificacion: "2099-01-10T00:00:00",
    });
  });

  it("hace falta el motivo, y se dice a la vez que lo demás", async () => {
    const { id, tarea } = await conTarea();
    const motivo = "Escriba el motivo";
    const otroFin = { finPrevisto: "2099-05-01" };
    await seRechaza(() => editar(id, tarea, cambio(otroFin)), 400, mal({ motivo }));
    await seRechaza(() => editar(id, tarea, cambio(otroFin, " ")), 400, mal({ motivo }));
    await seRechaza(
      () => editar(id, tarea, cambio({ ...otroFin, tarea: "" })),
      400,
      mal({ motivo, tarea: "Escriba la tarea" }),
    );
  });

  it("si no cambia, o no tenía, el motivo no cuenta y no hay replanificación", async () => {
    const { id, tarea } = await conTarea();
    expect((await editar(id, tarea, cambio({ notas: "Otra" }, "Motivo"))).estado).toBe(200);
    expect(await replanificacionesDe(tarea)).toEqual([]);
    const sin = await conTarea({}, { fechainicio: null, fechafinprevista: null });
    const base = { ...BASE, inicio: "", finPrevisto: "" };
    expect((await editar(sin.id, sin.tarea, { base, valores: BASE })).estado).toBe(200);
    expect(await replanificacionesDe(sin.tarea)).toEqual([]);
    const titulos = [...(await historial(tarea)), ...(await historial(sin.tarea))];
    expect(titulos.map((l) => l.titulo)).toEqual([
      "Edición de Acción Realizada",
      "Edición de Acción Realizada",
    ]);
  });

  it("si falla la última fila del histórico, no queda nada", async () => {
    const { id, tarea } = await conTarea();
    const antes = await todo();
    await sql`ALTER TABLE noconformidades_legacy.tblog ADD CONSTRAINT falla
      CHECK (titulo <> 'Alta de Replanificación') NOT VALID`.execute(db);
    try {
      const { estado } = await editar(id, tarea, cambio({ finPrevisto: "2099-05-01" }, "Motivo"));
      expect(estado).toBe(500);
    } finally {
      await sql`ALTER TABLE noconformidades_legacy.tblog DROP CONSTRAINT falla`.execute(db);
    }
    expect(await todo()).toEqual(antes);
  });
});

describe("reabrir una tarea mientras otra persona da por conforme el control de eficacia", () => {
  const FIN = "2026-02-12";
  const terminada = () =>
    conTarea(
      {
        requierecontroleficacia: "Sí",
        controleficacia: "Control",
        fechaprevistacontroleficacia: "2099-06-01",
        estado: "CERRADAPTECE",
      },
      { fechafinreal: FIN, estado: "FINALIZADA" },
    );
  const reabrir = (id: number, tarea: number) => () =>
    editar(id, tarea, { base: { ...BASE, finReal: FIN }, valores: BASE });
  const darConforme = (id: number) => () => {
    const plan = { fechaPrevista: "2099-06-01", control: "Control" };
    const base = { ...plan, fecha: "", resultado: "", conforme: "" };
    const valores = { ...plan, fecha: "2026-03-01", resultado: "Resultado", conforme: "Sí" };
    const url = `/api/nc-proyecto/${id}/control-eficacia`;
    return llamar("PUT", url, { base, valores }, { sub: "4" });
  };

  it("si primero se reabre, ya no se puede dar por conforme", async () => {
    const { id, tarea } = await terminada();
    const [reabierta, conforme] = await enOrden(bloquearNc(id), [
      reabrir(id, tarea),
      darConforme(id),
    ]);
    expect(reabierta).toMatchObject({ estado: 200, cuerpo: { estado: "ENEJECUCION" } });
    expect(conforme).toEqual({
      estado: 400,
      cuerpo: mal({ conforme: "No puede ser conforme mientras queden tareas sin terminar" }),
    });
    expect(await nc(id)).toMatchObject({ estado: "ENEJECUCION", conformecontroleficacia: null });
  });

  it("si primero se da por conforme, se puede reabrir, como en el Access: deja de estar cerrada y conserva el resultado", async () => {
    const { id, tarea } = await terminada();
    const [conforme, reabierta] = await enOrden(bloquearNc(id), [
      darConforme(id),
      reabrir(id, tarea),
    ]);
    expect(conforme).toMatchObject({ estado: 200, cuerpo: { estado: "Cerrada" } });
    expect(reabierta).toMatchObject({
      estado: 200,
      cuerpo: { estadoAntes: "Cerrada", estado: "ENEJECUCION" },
    });
    expect(await nc(id)).toMatchObject({
      estado: "ENEJECUCION",
      conformecontroleficacia: "Sí",
      fechacierre: null,
    });
    expect(await laTarea(tarea)).toMatchObject({ fechafinreal: null, estado: "ACTIVA" });
  });
});

type Ids = { id: Id; accion: number; tarea: number };
describe.each<[caso: string, escribir: (ids: Ids, quien?: Quien) => ReturnType<typeof llamar>]>([
  ["el alta", ({ id, accion }, quien) => crear(id, accion, NUEVA, quien)],
  ["la edición", ({ id, tarea }, quien) => editar(id, tarea, cambio({ notas: "Otra" }), quien)],
])("%s", (_caso, escribir) => {
  it("403 a un técnico, 404 si la NC no existe y 400 si el identificador no vale", async () => {
    const ids = await conTarea();
    const error = "Solo Calidad y los administradores pueden hacer cambios en No Conformidades.";
    await seRechaza(() => escribir(ids, TECNICO), 403, { error });
    const noExiste = { error: "No existe o ya no está." };
    await seRechaza(() => escribir({ ...ids, id: 99_999 }), 404, noExiste);
    const noVale = { error: "Identificador no válido." };
    await seRechaza(() => escribir({ ...ids, id: "x" }), 400, noVale);
  });

  it("en una borrada o en una vinculada, no; en una original, sin cambiar sus vinculadas", async () => {
    const borrada = await conTarea({ borrado: -1 });
    await seRechaza(() => escribir(borrada), 409, {
      error: "Está borrada. Para cambiarla, primero hay que habilitarla.",
    });
    const original = await conTarea();
    const vinculada = await conTarea({ idncasociada: original.id });
    const { codigonoconformidad } = await nc(original.id);
    await seRechaza(() => escribir(vinculada), 409, {
      error: `Está vinculada a ${codigonoconformidad}: las acciones y tareas son las de la original y se cambian allí.`,
    });
    const suyas = async () => [await nc(vinculada.id), await tareasDe(vinculada.accion)];
    const antes = await suyas();
    expect((await escribir(original)).cuerpo).toMatchObject({ estado: "ENEJECUCION" });
    expect(await suyas()).toEqual(antes);
  });

  it("firma quien actúa de verdad", async () => {
    const ids = await conTarea();
    const actor = { actor_id_lanzadera: "4", actor_nombre: "Persona Prueba04", modo: "actuar" };
    await escribir(ids, { suplantacion: actor });
    const suyas = (await tareasDe(ids.accion)).map((t) => t.idaccionrealizada);
    const anotadas = (await filas("tblog")).filter((l) => suyas.includes(l.idar));
    expect(anotadas).toMatchObject([{ usuario: "prueba04" }]);
  });
});
