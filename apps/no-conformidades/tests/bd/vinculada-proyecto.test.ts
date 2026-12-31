import { createLogger } from "@dys/registro";
import type { FastifyInstance } from "fastify";
import { type Kysely, sql } from "kysely";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "../../src/server/app.js";
import { loadConfig } from "../../src/server/config.js";
import { createDb, type Database } from "../../src/server/db.js";
import { hoyEnMadrid } from "../../src/server/fechas.js";
import { sembrar } from "../../src/server/seed-datos.js";
import { CABECERA_PASE, type Claves, crearClaves, firmarPase } from "../ayudas.js";
import { type BdTemporal, crearBd } from "./pg.js";

type Fila = Record<string, unknown>;
type Quien = { sub?: string; permiso?: string; suplantacion?: object };
const NC = "tbnoconformidades";
const ACCIONES = "tbncaccioncorrectivas";
const TAREAS = "tbncaccionesrealizadas";
const NO_VALIDO = "Faltan datos o hay alguno que no es válido.";
const AHORA = expect.stringMatching(/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d$/);

const logger = createLogger({ serviceName: "prueba", environment: "test", enabled: false });
let bd: BdTemporal;
let db: Kysely<Database>;
let claves: Claves;
let app: FastifyInstance;

const insertar = async (tabla: string, fila: Fila): Promise<Fila> => {
  const nombre = `noconformidades_legacy.${tabla}`;
  return db
    .withTables<Record<string, Fila>>()
    .insertInto(nombre)
    .values(fila)
    .returningAll()
    .executeTakeFirstOrThrow();
};

beforeAll(async () => {
  bd = await crearBd(true);
  await sembrar(bd.db, "2026-03-15");
  db = bd.db.withTables<Database>();
  // Sin responsable de Calidad ni jefe de proyecto; el otro, sin código.
  await sql`INSERT INTO expedientes_legacy.tbexpedientes (idexpediente, codexp, titulo)
    VALUES (31, 'EXP-PRUEBA-31', 'Sin personas'), (3, NULL, 'Sin código')`.execute(db);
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
  method: "GET" | "POST",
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
const abrir = (id: number | string, quien?: Quien) =>
  llamar("GET", `/api/nc-proyecto/${id}/vinculada`, undefined, quien);
const crear = (id: number | string, cuerpo: object, quien?: Quien) =>
  llamar("POST", `/api/nc-proyecto/${id}/vinculada`, cuerpo, quien);

const filas = async (tabla: string) =>
  (
    await sql<{ fila: Fila }>`
      SELECT to_jsonb(t) AS fila FROM ${sql.table(`noconformidades_legacy.${tabla}`)} t`.execute(db)
  ).rows.map((r) => r.fila);
const TABLAS = [
  NC,
  ACCIONES,
  TAREAS,
  "tblog",
  "tbncdocumentos",
  "tbreplanificacionesproyecto",
] as const;
type Todo = Record<(typeof TABLAS)[number], Fila[]>;
const todo = async () =>
  Object.fromEntries(
    await Promise.all(TABLAS.map(async (tabla) => [tabla, await filas(tabla)])),
  ) as Todo;
const clave = (fila: Fila) => JSON.stringify(fila);
/** Las filas nuevas, por su identificador; las que había tienen que seguir todas igual. */
const anadidas = (antes: Todo, despues: Todo) => {
  const nuevas = (tabla: (typeof TABLAS)[number], id: string) => {
    const habia = new Set(antes[tabla].map(clave));
    const son = despues[tabla].filter((f) => !habia.has(clave(f)));
    expect(son).toHaveLength(despues[tabla].length - antes[tabla].length);
    return son.toSorted((a, b) => Number(a[id]) - Number(b[id]));
  };
  expect(nuevas("tbncdocumentos", "iddocumento")).toEqual([]);
  expect(nuevas("tbreplanificacionesproyecto", "idreplanificacion")).toEqual([]);
  return {
    ncs: nuevas(NC, "idnoconformidad"),
    acciones: nuevas(ACCIONES, "idaccioncorrectiva"),
    tareas: nuevas(TAREAS, "idaccionrealizada"),
    log: nuevas("tblog", "idlog"),
  };
};

let siguiente = 100;
/** Una original con todo relleno, cerrada y con su control de eficacia. */
const original = async (cambios: Fila = {}): Promise<number> => {
  const { idnoconformidad } = await insertar(NC, {
    // No es «NC» y cuatro cifras: no cuenta para el código de las que se crean.
    codigonoconformidad: `NC-${siguiente++}`,
    esnoconformidad: 0,
    idexpediente: 1,
    expediente: "EXP-PRUEBA-01",
    codexp: "EXP-PRUEBA-01",
    juridica: "Jurídica Prueba A",
    proyecto: "Proyecto",
    vehiculo: "Vehículo",
    descripcion: "Descripción de la original",
    causa: "Causa",
    causayanalisraiz: "Causa raíz",
    entidadresponsable: "Subcontratista",
    responsabletelefonica: "prueba01",
    responsablecalidad: "Persona Prueba03",
    fechaapertura: "2026-01-10",
    fechacierre: "2026-02-20",
    fprevcierre: "2026-02-15",
    notas: "Nota de la original",
    borrado: 0,
    requiereacr: 0,
    acr: "Acr",
    requierecontroleficacia: "Sí",
    controleficacia: "Control",
    fechacontroleficacia: "2026-03-02",
    fechaprevistacontroleficacia: "2026-03-01",
    resultadocontroleficacia: "Resultado",
    conformecontroleficacia: "Sí",
    motivonorequierecontroleficacia: "Motivo que no se copia",
    detectadopor: "Origen antiguo",
    idtipo: 2,
    // No es el que se calcularía: así se ve que se copia.
    estado: "Cerrada",
    cerrada: "Sí",
    codconcesionasociada: "Concesión que no se copia",
    ...cambios,
  });
  return Number(idnoconformidad);
};
/** Dos acciones, la 5 dada de alta antes que la 2, y tres tareas: una completa, otra a medias y otra sin número. */
const conAcciones = async (cambios: Fila = {}) => {
  const id = await original(cambios);
  const accion = async (naccion: number, otros: Fila) =>
    (
      await insertar(ACCIONES, {
        idnoconformidad: id,
        naccion,
        accioncorrectiva: `Acción ${naccion}`,
        fechaaccioncorrectiva: "2026-01-11",
        ...otros,
      })
    ).idaccioncorrectiva;
  const quinta = await accion(5, { accioncorrectiva: "L'acción; cinco" });
  await accion(2, {
    estado: "FINALIZADA",
    fechainicialminima: "2026-01-12",
    fechafinalultima: "2026-02-20",
    fechafinprevistaultima: "2026-02-15",
    notas: "Nota de la acción",
    responsable: "prueba02",
  }).then(async (segunda) => {
    await insertar(TAREAS, {
      idaccioncorrectiva: segunda,
      naccion: 4,
      accionrealizada: "L'una; tarea",
      fechaaccionrealizada: "2026-02-20",
      fechainicio: "2026-01-12",
      fechafinprevista: "2026-02-15",
      fechafinreal: "2026-02-20",
      estado: "FINALIZADA",
      notas: "Nota de la tarea",
      responsable: "prueba01",
    });
    await insertar(TAREAS, { idaccioncorrectiva: segunda, accionrealizada: "Sin número" });
  });
  await insertar(TAREAS, {
    idaccioncorrectiva: quinta,
    naccion: 3,
    accionrealizada: "Otra",
    estado: "REGISTRADA",
  });
  return id;
};
const codigoDe = async (id: number) =>
  String((await filas(NC)).find((f) => f.idnoconformidad === id)?.codigonoconformidad);

const ALTA = {
  idExpediente: 2,
  descripcion: "Descripción de la vinculada",
  fechaApertura: "2026-04-01",
  detectadoPor: "Provedor",
};

describe("lo que necesita el formulario", () => {
  it("los valores con los que empieza, el expediente y lo que se copiará", async () => {
    const id = await conAcciones();
    const antes = await todo();
    const { estado, cuerpo } = await abrir(id);
    expect([estado, cuerpo]).toEqual([
      200,
      {
        original: { id, codigo: await codigoDe(id), fechaApertura: "2026-01-10" },
        valores: {
          idExpediente: 1,
          descripcion: "Descripción de la original",
          fechaApertura: hoyEnMadrid(),
          detectadoPor: "Origen antiguo",
        },
        expediente: {
          id: 1,
          codexp: "EXP-PRUEBA-01",
          nemotecnico: "PRUEBA UNO",
          titulo: "Expediente de prueba 1",
          juridicas: "Jurídica Prueba A",
          responsableCalidad: { id: 3, valor: "Persona Prueba03", nombre: "Persona Prueba03" },
          jefeProyecto: { id: 1, valor: "prueba01", nombre: "Persona Prueba01" },
        },
        copiado: {
          causa: "Causa raíz",
          tipo: "Tipo de prueba 2",
          entidadResponsable: "Subcontratista",
          requiereControlEficacia: "Sí",
          fechaPrevistaControlEficacia: "2026-03-01",
          vehiculo: "Vehículo",
          acciones: 2,
          tareas: 3,
          conNota: true,
        },
      },
    ]);
    expect(anadidas(antes, await todo())).toEqual({ ncs: [], acciones: [], tareas: [], log: [] });
  });
});

describe("lo que se rechaza, sin guardar nada", () => {
  const seRechaza = async (id: number | string, cuerpo: object, respuesta: object) => {
    const antes = await todo();
    expect(await crear(id, cuerpo)).toEqual(respuesta);
    expect(await todo()).toEqual(antes);
  };

  it("400 con todo lo que falta, a la vez, y nada de lo que no se elige", async () => {
    await seRechaza(await original(), [], {
      estado: 400,
      cuerpo: {
        error: NO_VALIDO,
        campos: {
          idExpediente: "Elija un expediente",
          descripcion: "Escriba la descripción",
          fechaApertura: "Ponga la fecha de apertura",
          detectadoPor: "Diga quién la ha detectado",
        },
      },
    });
  });

  it("400 con una descripción de solo espacios", async () => {
    await seRechaza(
      await original(),
      { ...ALTA, descripcion: " \n " },
      {
        estado: 400,
        cuerpo: { error: NO_VALIDO, campos: { descripcion: "Escriba la descripción" } },
      },
    );
  });

  it("400 con un expediente sin código, una apertura anterior y un origen que no es de la lista ni de la original", async () => {
    await seRechaza(
      await original(),
      { ...ALTA, idExpediente: 3, fechaApertura: "2026-01-09", detectadoPor: "Otro" },
      {
        estado: 400,
        cuerpo: {
          error: NO_VALIDO,
          campos: {
            idExpediente: "Este expediente no tiene código. Elija otro",
            fechaApertura: "No puede ser anterior a la de la original, 10/01/2026",
            detectadoPor: "Diga quién la ha detectado",
          },
        },
      },
    );
  });

  it("409 si la original está borrada, también al abrirla", async () => {
    const id = await conAcciones({ borrado: -1, motivoborrado: "Motivo" });
    const respuesta = {
      estado: 409,
      cuerpo: {
        error: `${await codigoDe(id)} está borrada. Para vincularle otra, primero hay que habilitarla.`,
      },
    };
    expect(await abrir(id)).toEqual(respuesta);
    await seRechaza(id, ALTA, respuesta);
  });

  it("404 si no existe y 400 si el identificador no vale", async () => {
    const noExiste = { estado: 404, cuerpo: { error: "No existe o ya no está." } };
    expect(await abrir(99999)).toEqual(noExiste);
    await seRechaza(99999, ALTA, noExiste);
    const noVale = { estado: 400, cuerpo: { error: "Identificador no válido." } };
    expect(await abrir("x")).toEqual(noVale);
    await seRechaza("x", ALTA, noVale);
  });

  it("403 a un técnico", async () => {
    const id = await original();
    const antes = await todo();
    const tecnico = { sub: "1", permiso: "EsUsuarioTecnico" };
    expect((await abrir(id, tecnico)).estado).toBe(403);
    expect((await crear(id, ALTA, tecnico)).estado).toBe(403);
    expect(await todo()).toEqual(antes);
  });

  it("si falla el histórico, no queda ni la NC ni lo copiado", async () => {
    const id = await conAcciones();
    const antes = await todo();
    // La de la NC es la última que se anota.
    await sql`ALTER TABLE noconformidades_legacy.tblog ADD CONSTRAINT falla
      CHECK (titulo NOT LIKE 'Alta de NC de Proyecto Vinculada%') NOT VALID`.execute(db);
    try {
      expect((await crear(id, ALTA)).estado).toBe(500);
    } finally {
      await sql`ALTER TABLE noconformidades_legacy.tblog DROP CONSTRAINT falla`.execute(db);
    }
    expect(await todo()).toEqual(antes);
  });
});

describe("lo que se guarda", () => {
  it("la fila, las acciones, las tareas y el histórico, sin tocar nada de la original, que está cerrada", async () => {
    const id = await conAcciones();
    const antes = await todo();
    const { estado, cuerpo } = await crear(id, ALTA);
    expect([estado, cuerpo]).toEqual([
      201,
      { id: expect.any(Number), codigo: expect.stringMatching(/^NC\d{4}$/) },
    ]);
    // Comprueba también que todo lo que había sigue igual.
    const { ncs, acciones, tareas, log } = anadidas(antes, await todo());
    const suOriginal = antes[NC].find((f) => f.idnoconformidad === id);
    expect(ncs).toEqual([
      {
        ...suOriginal,
        idnoconformidad: cuerpo.id,
        codigonoconformidad: cuerpo.codigo,
        idncasociada: id,
        idexpediente: 2,
        codexp: "EXP-PRUEBA-02",
        expediente: "EXP-PRUEBA-02",
        nemotecnico: "PRUEBA DOS",
        juridica: "Jurídica Prueba A|Jurídica Prueba B",
        juridicaexp: "Jurídica Prueba A|Jurídica Prueba B",
        responsablecalidad: "Persona Prueba04",
        responsabletelefonica: "prueba02",
        descripcion: "Descripción de la vinculada",
        fechaapertura: "2026-04-01T00:00:00",
        detectadopor: "Provedor",
        proyecto: null,
        motivonorequierecontroleficacia: null,
        codconcesionasociada: null,
      },
    ]);

    const [primera, segunda] = acciones;
    expect(acciones).toEqual([
      {
        idaccioncorrectiva: expect.any(Number),
        idnoconformidad: cuerpo.id,
        naccion: 1,
        accioncorrectiva: "Acción 2",
        fechaaccioncorrectiva: AHORA,
        estado: "FINALIZADA",
        fechainicialminima: "2026-01-12T00:00:00",
        fechafinalultima: "2026-02-20T00:00:00",
        fechafinprevistaultima: "2026-02-15T00:00:00",
        notas: "Nota de la acción",
        responsable: "prueba02",
      },
      {
        idaccioncorrectiva: expect.any(Number),
        idnoconformidad: cuerpo.id,
        naccion: 2,
        accioncorrectiva: "Lacción: cinco",
        fechaaccioncorrectiva: AHORA,
        estado: null,
        fechainicialminima: null,
        fechafinalultima: null,
        fechafinprevistaultima: null,
        notas: null,
        responsable: null,
      },
    ]);
    // No es la de la original.
    expect(String(primera?.fechaaccioncorrectiva).slice(0, 10)).toBe(hoyEnMadrid());
    const vacia = {
      idaccionrealizada: expect.any(Number),
      fechaaccionrealizada: AHORA,
      fechainicio: null,
      fechafinprevista: null,
      fechafinreal: null,
      estado: "REGISTRADA",
      notas: null,
    };
    expect(tareas).toEqual([
      {
        idaccionrealizada: expect.any(Number),
        idaccioncorrectiva: primera?.idaccioncorrectiva,
        naccion: 4,
        accionrealizada: "Luna: tarea",
        fechaaccionrealizada: primera?.fechaaccioncorrectiva,
        fechainicio: "2026-01-12T00:00:00",
        fechafinprevista: "2026-02-15T00:00:00",
        fechafinreal: "2026-02-20T00:00:00",
        estado: "FINALIZADA",
        notas: "Nota de la tarea",
        responsable: "prueba01",
      },
      {
        ...vacia,
        idaccioncorrectiva: primera?.idaccioncorrectiva,
        naccion: 5,
        accionrealizada: "Sin número",
        responsable: "prueba02",
      },
      {
        ...vacia,
        idaccioncorrectiva: segunda?.idaccioncorrectiva,
        naccion: 3,
        accionrealizada: "Otra",
        responsable: null,
      },
    ]);

    const deAccion = "Alta de Acción Correctiva de NC Vinculada";
    const deTarea = "Alta de Acción Realizada de una NC Vinculada";
    const entrada = { idnc: null, idac: null, idar: null };
    expect(log.map(({ idnc, idac, idar, titulo }) => ({ idnc, idac, idar, titulo }))).toEqual([
      { ...entrada, idac: primera?.idaccioncorrectiva, titulo: deAccion },
      { ...entrada, idar: tareas[0]?.idaccionrealizada, titulo: deTarea },
      { ...entrada, idar: tareas[1]?.idaccionrealizada, titulo: deTarea },
      { ...entrada, idac: segunda?.idaccioncorrectiva, titulo: deAccion },
      { ...entrada, idar: tareas[2]?.idaccionrealizada, titulo: deTarea },
      {
        ...entrada,
        idnc: cuerpo.id,
        titulo: `Alta de NC de Proyecto Vinculada a ${await codigoDe(id)}`,
      },
    ]);
    expect(new Set(log.map((l) => l.usuario))).toEqual(new Set(["prueba03"]));
    const [linea, lineaTarea, , , , lineaNc] = log.map((l) => String(l.linea).split("\r\n"));
    expect(linea).toHaveLength(13);
    expect(linea?.slice(0, 5)).toEqual([
      "",
      "Alta de Acción Correctiva",
      `IDAccionCorrectiva:${primera?.idaccioncorrectiva}`,
      `IDNoConformidad:${cuerpo.id}`,
      "NAccion:1",
    ]);
    expect(lineaTarea).toHaveLength(13);
    expect(lineaTarea).toContain("Alta de Acción Realizada");
    expect(lineaTarea).toContain("FechaFinReal:20/02/2026");
    expect(lineaNc?.[1]).toBe("Alta de Observación");
    expect(lineaNc).toContain("ESTADO:Cerrada");
    expect(lineaNc).toContain(`CodigoNoConformidadAsociada:${await codigoDe(id)}`);
  });

  it.each([
    ["con sus apóstrofos, sus «;» y sus espacios", " L'avería; sigue ", " L'avería; sigue "],
    ["aunque sea solo un apóstrofo", "'", "'"],
    ["con los saltos de línea de siempre", "Una\nDos;", "Una\r\nDos;"],
  ])("la descripción se guarda tal cual, %s", async (_caso, descripcion, guardada) => {
    const id = await original();
    const antes = await todo();
    expect((await crear(id, { ...ALTA, descripcion })).estado).toBe(201);
    const { ncs, log } = anadidas(antes, await todo());
    expect(ncs).toMatchObject([{ descripcion: guardada }]);
    expect(log.at(-1)?.linea).toContain(`\r\nDESCRIPCION:${guardada}\r\n`);
  });

  it("de una original vinculada se copia lo que guarda ella, no lo de la suya", async () => {
    const primera = await conAcciones({ causayanalisraiz: "Causa de la primera" });
    const id = await original({
      idncasociada: primera,
      causayanalisraiz: "Causa guardada",
      estado: "REGISTRADA",
    });
    expect((await abrir(id)).cuerpo.copiado).toMatchObject({
      causa: "Causa guardada",
      acciones: 0,
    });
    const antes = await todo();
    const { estado } = await crear(id, ALTA);
    expect(estado).toBe(201);
    const { ncs, acciones, tareas, log } = anadidas(antes, await todo());
    expect(ncs).toMatchObject([
      { idncasociada: id, causayanalisraiz: "Causa guardada", estado: "REGISTRADA" },
    ]);
    // Y sin acciones, solo queda la entrada de la NC.
    expect([acciones, tareas, log.length]).toEqual([[], [], 1]);
  });

  it("vale el origen de la original aunque no esté en la lista, el mismo día de apertura y un expediente sin personas", async () => {
    const id = await original();
    const antes = await todo();
    const alta = {
      ...ALTA,
      idExpediente: 31,
      fechaApertura: "2026-01-10",
      detectadoPor: "Origen antiguo",
    };
    expect((await crear(id, alta)).estado).toBe(201);
    expect(anadidas(antes, await todo()).ncs).toMatchObject([
      {
        detectadopor: "Origen antiguo",
        fechaapertura: "2026-01-10T00:00:00",
        responsablecalidad: null,
        responsabletelefonica: null,
      },
    ]);
  });

  it("al actuar como otra persona, todo el histórico lo firma quien actúa", async () => {
    const id = await conAcciones();
    const antes = await todo();
    const actor = { actor_id_lanzadera: "4", actor_nombre: "Persona Prueba04", modo: "actuar" };
    expect((await crear(id, ALTA, { sub: "3", suplantacion: actor })).estado).toBe(201);
    const { log } = anadidas(antes, await todo());
    expect(log.map((l) => l.usuario)).toEqual(Array(6).fill("prueba04"));
  });

  it("se abre en la ficha con los datos que tiene ahora la original", async () => {
    const id = await conAcciones();
    const { cuerpo } = await crear(id, ALTA);
    await sql`UPDATE noconformidades_legacy.tbnoconformidades
      SET causayanalisraiz = 'Causa de ahora', notas = 'Nota de ahora'
      WHERE idnoconformidad = ${id}`.execute(db);
    const ficha = await llamar("GET", `/api/nc-proyecto/${cuerpo.id}`);
    expect(ficha).toMatchObject({
      estado: 200,
      cuerpo: {
        codigo: cuerpo.codigo,
        original: { id, codigo: await codigoDe(id) },
        general: { causa: "Causa de ahora", descripcion: "Descripción de la vinculada" },
        notas: "Nota de ahora",
        acciones: [
          { numero: 1, tareas: [{ numero: 4 }, { numero: 5 }] },
          { numero: 2, tareas: [{ numero: 3 }] },
        ],
      },
    });
  });

  it("dos a la vez que calculan el mismo código acaban con códigos distintos", async () => {
    // De dos originales, para que ninguna espere a la otra antes de calcularlo.
    const [una, otra] = [await conAcciones(), await conAcciones()];
    // Con la tabla bloqueada para escribir, las dos leen el mismo último número antes de que ninguna entre.
    const altas = await db.transaction().execute(async (trx) => {
      await sql`LOCK TABLE noconformidades_legacy.tbnoconformidades IN SHARE MODE`.execute(trx);
      const lanzadas = Promise.all([crear(una, ALTA), crear(otra, ALTA)]);
      await expect
        .poll(
          async () =>
            (
              await sql<{ n: number }>`SELECT count(*)::int AS n FROM pg_locks
                WHERE NOT granted
                  AND database = (SELECT oid FROM pg_database WHERE datname = current_database())
                  AND relation = 'noconformidades_legacy.tbnoconformidades'::regclass`.execute(trx)
            ).rows[0]?.n,
          { timeout: 20_000 },
        )
        .toBe(2);
      return { lanzadas };
    });
    const creadas = await altas.lanzadas;
    expect(creadas.map((c) => c.estado)).toEqual([201, 201]);
    const [a = 0, b = 0] = creadas.map((c) => Number(c.cuerpo.codigo.slice(2))).toSorted();
    expect(b).toBe(a + 1);
    const copiadas = (await filas(ACCIONES)).filter((f) =>
      creadas.some((c) => c.cuerpo.id === f.idnoconformidad),
    );
    expect(copiadas).toHaveLength(4);
  });
});
