import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, relative } from "node:path";
import { createLogger } from "@dys/registro";
import type { FastifyInstance } from "fastify";
import { type Kysely, sql, type Transaction } from "kysely";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "../../src/server/app.js";
import { loadConfig } from "../../src/server/config.js";
import { createDb, type Database } from "../../src/server/db.js";
import { hoyEnMadrid } from "../../src/server/fechas.js";
import { sembrar } from "../../src/server/seed-datos.js";
import type { AccionAuditoriaCreada } from "../../src/shared/escritura-nc-auditoria.js";
import type { FichaNcAuditoria } from "../../src/shared/ficha-auditoria.js";
import { CABECERA_PASE, type Claves, crearClaves, firmarPase, formulario } from "../ayudas.js";
import { enOrden } from "./orden.js";
import { type BdTemporal, crearBd } from "./pg.js";

/*
 * Las acciones, las tareas y los documentos de una NC de auditoría. Lo que hace el código igual en las de proyecto se
 * prueba entero en acciones-proyecto, tareas-proyecto y documentos-proyecto.
 */

type Fila = Record<string, unknown>;
type Metodo = "GET" | "POST" | "PUT" | "DELETE";
type Quien = { sub?: string; permiso?: string; suplantacion?: object; confirma?: string };
type Id = number | string;
type Campos = Record<string, string | File>;
const TECNICO = { sub: "1", permiso: "EsUsuarioTecnico" };
const FECHA_Y_HORA = expect.stringMatching(/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d$/);

const logger = createLogger({ serviceName: "prueba", environment: "test", enabled: false });
let bd: BdTemporal;
let db: Kysely<Database>;
let claves: Claves;
let raiz: string;
let app: FastifyInstance;
beforeAll(async () => {
  bd = await crearBd(true);
  await sembrar(bd.db, "2026-03-15");
  db = bd.db.withTables<Database>();
  claves = await crearClaves();
  raiz = await mkdtemp(join(tmpdir(), "nc-acciones-auditoria-"));
  app = await buildApp(
    loadConfig({ LANZADERA_JWKS: JSON.stringify(claves.jwks), ANEXOS_AUDITORIAS_FS_RAIZ: raiz }),
    { logger, db: createDb<Database>(bd.url, logger) },
  );
});
afterAll(async () => {
  await app?.close();
  await bd?.cerrar();
  if (raiz) await rm(raiz, { recursive: true });
});

const RAIZ = "/api/nc-auditoria";
const cabeceras = async ({
  sub = "3",
  permiso = "EsUsuarioCalidad",
  suplantacion,
  confirma,
}: Quien = {}) => ({
  [CABECERA_PASE]: await firmarPase(claves, { [permiso]: true }, { sub, suplantacion }),
  "sec-fetch-site": "same-origin",
  "x-confirmar-actuar": "1",
  ...(confirma && { "x-confirmar-cambio": confirma }),
});
const llamar = async (method: Metodo, url: string, payload?: object, quien?: Quien) => {
  const headers = await cabeceras(quien);
  const res = await app.inject({ method, url, headers, ...(payload && { payload }) });
  return { estado: res.statusCode, cuerpo: res.json() };
};
const mandar = async (method: "POST" | "PUT", url: string, campos: Campos, quien?: Quien) => {
  const { headers, payload } = await formulario(campos);
  const todas = { ...(await cabeceras(quien)), ...headers };
  const res = await app.inject({ method, url, headers: todas, payload });
  return { estado: res.statusCode, cuerpo: res.json() };
};
const crearAccion = (nc: Id, cuerpo: object, quien?: Quien) =>
  llamar("POST", `${RAIZ}/${nc}/acciones`, cuerpo, quien);
const editarAccion = (nc: Id, accion: Id, cuerpo: object, quien?: Quien) =>
  llamar("PUT", `${RAIZ}/${nc}/acciones/${accion}`, cuerpo, quien);
const crearTarea = (nc: Id, accion: Id, cuerpo: object, quien?: Quien) =>
  llamar("POST", `${RAIZ}/${nc}/acciones/${accion}/tareas`, cuerpo, quien);
const editarTarea = (nc: Id, tarea: Id, cuerpo: object, quien?: Quien) =>
  llamar("PUT", `${RAIZ}/${nc}/tareas/${tarea}`, cuerpo, quien);
const pdf = (nombre = "Informe Prueba.pdf", contenido = "contenido") =>
  new File([contenido], nombre);
const anadir = (nc: Id, titulo: string, fichero: File | string = pdf(), quien?: Quien) =>
  mandar("POST", `${RAIZ}/${nc}/documentos`, { titulo, fichero }, quien);
const anadirATarea = (nc: Id, tarea: Id, titulo: string, fichero = pdf(), quien?: Quien) =>
  mandar("POST", `${RAIZ}/${nc}/tareas/${tarea}/documentos`, { titulo, fichero }, quien);
const renombrar = (nc: Id, documento: Id, base: string, titulo: string, quien?: Quien) =>
  llamar("PUT", `${RAIZ}/${nc}/documentos/${documento}`, { base, titulo }, quien);
const eliminar = (nc: Id, documento: Id, base = "Antiguo", quien?: Quien) =>
  llamar("DELETE", `${RAIZ}/${nc}/documentos/${documento}`, { base }, quien);
const ficha = async (nc: Id): Promise<FichaNcAuditoria> =>
  (await llamar("GET", `${RAIZ}/${nc}`)).cuerpo;
const cambiarTipo = async (nc: Id, tipo: string) => {
  const { valores: base } = (await llamar("GET", `${RAIZ}/${nc}/edicion`)).cuerpo;
  return llamar("PUT", `${RAIZ}/${nc}`, { base, valores: { ...base, tipo } });
};

const insertar = async (tabla: string, clave: string, fila: Fila): Promise<number> => {
  const nueva = await db
    .withTables<Record<string, Fila>>()
    .insertInto(`noconformidades_legacy.${tabla}`)
    .values(fila)
    .returning(clave)
    .executeTakeFirstOrThrow();
  return Number(nueva[clave]);
};
/** Cada auditoría, en un año suyo: así tiene también su carpeta. */
let anio = 2030;
const nuevaAuditoria = async () => {
  const suyo = anio++;
  const fila = { tipo: "Interna", fechainicio: `${suyo}-02-01` };
  return {
    auditoria: await insertar("tbauditorias", "idauditoria", fila),
    carpeta: `${suyo}_Interna`,
  };
};
/** Con todos los datos generales que pide el Access, en una auditoría para ella sola si no se dice otra. */
const nuevaNc = async (cambios: Fila = {}, donde?: { auditoria: number; carpeta: string }) => {
  const { auditoria, carpeta } = donde ?? (await nuevaAuditoria());
  const id = await insertar("tbnoconformidadesauditoria", "id", {
    idauditoria: auditoria,
    tipo: "NC",
    numero: "1",
    fechaapertura: "2026-02-01",
    descripcion: "Descripción",
    causaraiz: "Causa",
    puntonorma: "Punto de prueba 1",
    responsableimplantacion: "Persona Prueba03",
    requiereaccioncorrectiva: "Sí",
    requierecontroleficacia: "No",
    motivonorequierecontroleficacia: "Motivo",
    estado: "REGISTRADA",
    cerrada: "Sí",
    ...cambios,
  });
  return { id, auditoria, carpeta };
};
const nuevaAccion = (nc: number, cambios: Fila = {}) =>
  insertar("tbncauditoriaaccioncorrectivas", "idaccioncorrectiva", {
    id: nc,
    naccion: 1,
    accioncorrectiva: "Acción",
    estado: "SINACCIONES",
    notas: "Nota",
    responsable: "Persona Prueba03",
    ...cambios,
  });
const nuevaTarea = (accion: number, cambios: Fila = {}) =>
  insertar("tbncauditoriaaccionesrealizadas", "idaccionrealizada", {
    idaccioncorrectiva: accion,
    naccion: 1,
    accionrealizada: "Tarea",
    fechaaccionrealizada: "2026-02-01T10:20:30",
    fechainicio: "2026-02-03",
    fechafinprevista: "2099-02-10",
    estado: "ACTIVA",
    notas: "Nota",
    responsable: "Persona Prueba03",
    ...cambios,
  });
/** Una NC con una acción y una tarea sin terminar. */
const conTarea = async (enNc: Fila = {}, enTarea: Fila = {}) => {
  const nc = await nuevaNc(enNc);
  const accion = await nuevaAccion(nc.id);
  return { ...nc, accion, tarea: await nuevaTarea(accion, enTarea) };
};
const TERMINADA = { fechafinreal: "2026-02-12", estado: "FINALIZADA" };
/** Un documento como los que deja el Access; con `ruta`, también su fichero. */
const delAccess = async (fila: Fila, ruta?: string) => {
  if (ruta !== undefined) {
    await mkdir(join(raiz, ruta, ".."), { recursive: true });
    await writeFile(join(raiz, ruta), "del Access");
  }
  return insertar("tbdocumentosauditorias", "iddocumento", { documento: "Antiguo", ...fila });
};

/** Lo que estas escrituras podrían tocar y lo de proyecto, que no se toca, con su clave. */
const TABLAS = {
  tbauditorias: "idauditoria",
  tbnoconformidadesauditoria: "id",
  tbncauditoriaaccioncorrectivas: "idaccioncorrectiva",
  tbncauditoriaaccionesrealizadas: "idaccionrealizada",
  tbreplanificacionesauditoria: "idreplanificacion",
  tbdocumentosauditorias: "iddocumento",
  tblogauditoria: "idlog",
  tbnoconformidades: "idnoconformidad",
  tbncaccioncorrectivas: "idaccioncorrectiva",
  tbncaccionesrealizadas: "idaccionrealizada",
  tbreplanificacionesproyecto: "idreplanificacion",
  tbncdocumentos: "iddocumento",
  tblog: "idlog",
};
type Tabla = keyof typeof TABLAS;
const NOMBRES = Object.keys(TABLAS) as Tabla[];
const filas = async (tabla: Tabla) =>
  (
    await sql<{ fila: Fila }>`SELECT to_jsonb(t) AS fila
      FROM ${sql.table(`noconformidades_legacy.${tabla}`)} t
      ORDER BY ${sql.ref(TABLAS[tabla])}`.execute(db)
  ).rows.map((r) => r.fila);
const una = async (tabla: Tabla, id: number) =>
  (await filas(tabla)).find((f) => f[TABLAS[tabla]] === id);
/** Los ficheros, con lo que llevan; sin temporales ni restos. */
const enCarpeta = async (): Promise<Record<string, string>> => {
  const entradas = await readdir(raiz, { recursive: true, withFileTypes: true });
  const rutas = entradas.filter((e) => e.isFile()).map((e) => join(e.parentPath, e.name));
  return Object.fromEntries(
    await Promise.all(
      rutas.map(async (ruta) => [
        relative(raiz, ruta).replaceAll("\\", "/"),
        (await readFile(ruta)).toString("latin1"),
      ]),
    ),
  );
};
const todo = async () => ({
  tablas: Object.fromEntries(
    await Promise.all(NOMBRES.map(async (t) => [t, await filas(t)] as const)),
  ) as Record<Tabla, Fila[]>,
  carpeta: await enCarpeta(),
});
type Todo = Awaited<ReturnType<typeof todo>>;
/** De lo que había en la base solo cambian esas filas, por su clave, y solo hay esas nuevas. */
const soloCambia = async (
  antes: Todo,
  cambios: { [T in Tabla]?: Record<number, Fila> },
  nuevas: { [T in Tabla]?: number },
) => {
  const { tablas } = await todo();
  for (const tabla of NOMBRES) {
    const clave = TABLAS[tabla];
    const habia = new Set(antes.tablas[tabla].map((f) => f[clave]));
    const esperadas = antes.tablas[tabla].map((f) => ({
      ...f,
      ...cambios[tabla]?.[Number(f[clave])],
    }));
    expect(
      tablas[tabla].filter((f) => habia.has(f[clave])),
      tabla,
    ).toEqual(esperadas);
    expect(tablas[tabla], tabla).toHaveLength(habia.size + (nuevas[tabla] ?? 0));
  }
};
const historial = async (columna: "idnc" | "idac" | "idar", id: number) =>
  (await filas("tblogauditoria")).filter((l) => l[columna] === id);
const titulos = async (columna: "idnc" | "idac" | "idar", id: number) =>
  (await historial(columna, id)).map((l) => l.titulo);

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
const NO_EXISTE = { error: "No existe o ya no está." };
const BORRADA = { error: "Está borrada. Para cambiarla, primero hay que habilitarla." };
const SIN_CONFIRMAR = {
  error: "Esta no conformidad está borrada. El cambio se guarda y seguirá borrada.",
  codigo: "sin-confirmar",
  confirmar: "borrada",
};
const repetido = (donde: string) =>
  mal({ titulo: `Ya hay otro documento con ese título ${donde}` });
const cambiada = (que: string, ahora: object) => ({
  error: `No se ha grabado: Persona Prueba04 ha cambiado ${que}.`,
  codigo: "cambiada",
  quien: "Persona Prueba04",
  cuando: FECHA_Y_HORA,
  ...ahora,
});

const bloquearNc = (id: number) => (trx: Transaction<Database>) =>
  sql`SELECT 1 FROM noconformidades_legacy.tbnoconformidadesauditoria
    WHERE id = ${id} FOR UPDATE`.execute(trx);
const bloquearAuditoria = (id: number) => (trx: Transaction<Database>) =>
  sql`SELECT 1 FROM noconformidades_legacy.tbauditorias
    WHERE idauditoria = ${id} FOR UPDATE`.execute(trx);
/** Con el histórico fallando en ese título. */
const conHistorialRoto = async (titulo: string, hacer: () => Promise<unknown>) => {
  await sql`ALTER TABLE noconformidades_legacy.tblogauditoria ADD CONSTRAINT falla
    CHECK (titulo <> ${sql.lit(titulo)}) NOT VALID`.execute(db);
  try {
    await hacer();
  } finally {
    await sql`ALTER TABLE noconformidades_legacy.tblogauditoria DROP CONSTRAINT falla`.execute(db);
  }
};

const ACCION = { accion: "Acción", responsable: "Persona Prueba03", notas: "Nota" };
const NUEVA_ACCION = { accion: "Nueva", responsable: "Persona Prueba04", notas: "Nota nueva" };
const TAREA = {
  tarea: "Tarea",
  inicio: "2026-02-03",
  finPrevisto: "2099-02-10",
  finReal: "",
  responsable: "Persona Prueba03",
  notas: "Nota",
};
const NUEVA_TAREA = { ...TAREA, tarea: "Nueva", responsable: "Persona Prueba04" };
const RARO = "No puede llevar saltos de línea ni caracteres invisibles";
const cambioDe = <B extends object>(base: B, valores: object, motivo?: string) => ({
  base,
  valores: { ...base, ...valores },
  motivo,
});

describe("dar de alta una acción", () => {
  it("la guarda sin fecha y con su estado, pone al día la NC y no toca nada más", async () => {
    const { id } = await nuevaNc();
    await nuevaAccion(id, { naccion: 4 });
    const antes = await todo();
    const { estado, cuerpo } = await crearAccion(id, {
      accion: "  Acción 'nueva'; sigue ",
      responsable: " Persona Prueba04 ",
      notas: " Nota 'nueva'; ",
    });
    const creada: AccionAuditoriaCreada = cuerpo;
    expect({ estado, creada }).toEqual({
      estado: 201,
      creada: {
        id: expect.any(Number),
        numero: 5,
        tipo: "NC",
        estadoAntes: "REGISTRADA",
        estado: "ACSSINTAREAS",
      },
    });
    expect(await una("tbncauditoriaaccioncorrectivas", creada.id)).toEqual({
      idaccioncorrectiva: creada.id,
      id,
      naccion: 5,
      accioncorrectiva: "Acción nueva: sigue",
      fechaaccioncorrectiva: null,
      estado: "SINACCIONES",
      fechainicialminima: null,
      fechafinalultima: null,
      fechafinprevistaultima: null,
      notas: "Nota 'nueva';",
      responsable: "Persona Prueba04",
    });
    await soloCambia(
      antes,
      { tbnoconformidadesauditoria: { [id]: { estado: "ACSSINTAREAS" } } },
      { tbncauditoriaaccioncorrectivas: 1, tblogauditoria: 1 },
    );
    // El Access la anota con el estado ya calculado.
    expect(await historial("idac", creada.id)).toEqual([
      {
        idlog: expect.any(Number),
        idnc: null,
        idac: creada.id,
        idar: null,
        usuario: "prueba03",
        fecha: FECHA_Y_HORA,
        titulo: "Alta de Acción Correctiva",
        linea: [
          "",
          "Alta de Acción Correctiva",
          `IDAccionCorrectiva:${creada.id}`,
          `ID:${id}`,
          "NAccion:5",
          "AccionCorrectiva:Acción nueva: sigue",
          "FechaAccionCorrectiva:NULL",
          "ESTADO:SINACCIONES",
          "FechaInicialMinima:NULL",
          "FechaFinalUltima:NULL",
          "Notas:Nota 'nueva';",
          "Responsable:Persona Prueba04",
          "FechaFinPrevistaUltima:NULL",
        ].join("\r\n"),
      },
    ]);
  });

  it("si no llega responsable, el de la implantación, también si no se ofrece; vacío, no", async () => {
    const { id } = await nuevaNc({ responsableimplantacion: "Empresa de prueba" });
    const { cuerpo } = await crearAccion(id, { accion: "Sin decirlo" });
    expect(await una("tbncauditoriaaccioncorrectivas", cuerpo.id)).toMatchObject({
      responsable: "Empresa de prueba",
    });
    for (const responsable of ["", " "]) {
      const campos = { responsable: "Elija el responsable" };
      await seRechaza(() => crearAccion(id, { accion: "Otra", responsable }), 400, mal(campos));
    }
  });

  it("el responsable se puede escribir a mano, en la acción y en la tarea, al darlas de alta y al editarlas", async () => {
    const { id } = await nuevaNc();
    const [uno, otro] = ["Empresa <b>'Prueba'</b>", "x".repeat(255)];
    const accion = (await crearAccion(id, { ...NUEVA_ACCION, responsable: ` ${uno} ` })).cuerpo.id;
    const tarea = (await crearTarea(id, accion, { ...NUEVA_TAREA, responsable: uno })).cuerpo.id;
    const guardados = async () => [
      (await una("tbncauditoriaaccioncorrectivas", accion))?.responsable,
      (await una("tbncauditoriaaccionesrealizadas", tarea))?.responsable,
    ];
    expect(await guardados()).toEqual([uno, uno]);
    const suya = { ...NUEVA_ACCION, responsable: uno };
    await editarAccion(id, accion, cambioDe(suya, { responsable: otro }));
    const deTarea = { ...NUEVA_TAREA, responsable: uno };
    await editarTarea(id, tarea, cambioDe(deTarea, { responsable: otro }));
    expect(await guardados()).toEqual([otro, otro]);
    const [vista] = (await ficha(id)).acciones;
    expect([vista?.responsable, vista?.tareas[0]?.responsable]).toEqual([otro, otro]);
    expect((await historial("idar", tarea)).at(-1)?.linea).toContain(
      `Responsable_Inicial:${uno}|Responsable_Final:${otro}`,
    );
  });

  it.each([
    ["x".repeat(256), "No puede pasar de 255 caracteres"],
    ["Empresa\nde prueba", RARO],
    ["Empresa\u0000", RARO],
    ["\u200b", RARO],
    [7, "Elija o escriba el responsable"],
  ])("un responsable escrito que no vale, no: %j", async (responsable, mensaje) => {
    const { id, accion, tarea } = await conTarea();
    const campos = mal({ responsable: mensaje });
    const enAccion = cambioDe(ACCION, { responsable });
    await seRechaza(() => crearAccion(id, { ...NUEVA_ACCION, responsable }), 400, campos);
    await seRechaza(() => editarAccion(id, accion, enAccion), 400, campos);
    await seRechaza(() => crearTarea(id, accion, { ...NUEVA_TAREA, responsable }), 400, campos);
    await seRechaza(() => editarTarea(id, tarea, cambioDe(TAREA, { responsable })), 400, campos);
  });

  it.each([
    "tipo",
    "requiereaccioncorrectiva",
    "descripcion",
    "causaraiz",
    "puntonorma",
    "responsableimplantacion",
    "requierecontroleficacia",
  ])("sin %s en los datos generales, ni acciones ni tareas", async (columna) => {
    const { id, accion } = await conTarea({ [columna]: "" });
    const error = (que: string) =>
      `Faltan datos en «General». Complételos para poder añadir ${que}.`;
    await seRechaza(() => crearAccion(id, NUEVA_ACCION), 409, { error: error("acciones") });
    await seRechaza(() => crearTarea(id, accion, NUEVA_TAREA), 409, { error: error("tareas") });
  });

  it("dos a la vez: con distinto texto, números distintos; con el mismo, solo una", async () => {
    const { id } = await nuevaNc();
    const distintas = await enOrden(db, bloquearNc(id), [
      () => crearAccion(id, { ...NUEVA_ACCION, accion: "Una" }),
      () => crearAccion(id, { ...NUEVA_ACCION, accion: "Otra" }, { sub: "4" }),
    ]);
    expect(distintas.map((r) => [r.estado, r.cuerpo.numero])).toEqual([
      [201, 1],
      [201, 2],
    ]);
    const iguales = await enOrden(db, bloquearNc(id), [
      () => crearAccion(id, NUEVA_ACCION),
      () => crearAccion(id, { ...NUEVA_ACCION, accion: "NUEVA" }, { sub: "4" }),
    ]);
    expect(iguales.map((r) => r.estado)).toEqual([201, 400]);
    expect(iguales[1]?.cuerpo).toEqual(
      mal({ accion: "Ya hay otra acción igual en esta no conformidad" }),
    );
  });
});

describe("editar una acción", () => {
  it("guarda los campos y lo calculado: su fin real es el último, aunque le queden tareas", async () => {
    const { id } = await nuevaNc();
    const accion = await nuevaAccion(id);
    await nuevaTarea(accion, { ...TERMINADA, fechafinprevista: "2026-02-10" });
    await nuevaTarea(accion, { naccion: 2, accionrealizada: "Otra", fechainicio: "2026-02-05" });
    const antes = await todo();
    const valores = { accion: "Cambiada; 'sí'", responsable: "Persona Prueba04", notas: " " };
    expect(await editarAccion(id, accion, cambioDe(ACCION, valores))).toEqual({
      estado: 200,
      cuerpo: {
        id,
        numero: "1",
        tipo: "NC",
        estadoAntes: "REGISTRADA",
        estado: "ENEJECUCION",
      },
    });
    await soloCambia(
      antes,
      {
        tbncauditoriaaccioncorrectivas: {
          [accion]: {
            accioncorrectiva: "Cambiada: sí",
            responsable: "Persona Prueba04",
            notas: null,
            estado: "ACTIVA",
            fechainicialminima: "2026-02-03T00:00:00",
            fechafinprevistaultima: "2099-02-10T00:00:00",
            fechafinalultima: "2026-02-12T00:00:00",
          },
        },
        tbnoconformidadesauditoria: {
          [id]: { estado: "ENEJECUCION", fprevcierre: "2099-02-10T00:00:00", cerrada: "No" },
        },
      },
      { tblogauditoria: 1 },
    );
    // El Access anota el estado calculado y las fechas que había.
    expect(await historial("idac", accion)).toMatchObject([
      {
        titulo: "Edición de Acción Correctiva",
        linea: [
          "",
          "Edición de Acción Correctiva",
          "AccionCorrectiva_Inicial:Acción|AccionCorrectiva_Final:Cambiada: sí",
          "ESTADO_Inicial:SINACCIONES|ESTADO_Final:ACTIVA",
          "Notas_Inicial:Nota|Notas_Final:NULL",
          "Responsable_Inicial:Persona Prueba03|Responsable_Final:Persona Prueba04",
        ].join("\r\n"),
      },
    ]);
  });

  it("lo guardado es lo que calcula la ficha, en la acción, sus tareas y la NC", async () => {
    const { id, accion, tarea } = await conTarea({}, { fechafinprevista: "2026-02-10" });
    await editarTarea(
      id,
      tarea,
      cambioDe({ ...TAREA, finPrevisto: "2026-02-10" }, { notas: "Otra" }),
    );
    const vista = await ficha(id);
    const nc = await una("tbnoconformidadesauditoria", id);
    expect([nc?.estado, vista.estado]).toEqual([
      "ENEJECUCIONFUERADEPLAZO",
      "ENEJECUCIONFUERADEPLAZO",
    ]);
    expect(vista.acciones).toMatchObject([
      {
        estado: (await una("tbncauditoriaaccioncorrectivas", accion))?.estado,
        tareas: [{ estado: (await una("tbncauditoriaaccionesrealizadas", tarea))?.estado }],
      },
    ]);
    expect(vista.acciones[0]?.estado).toBe("PTEREPLANIFICAR");
  });

  it("una antigua sin responsable se cambia en lo demás sin ponerlo", async () => {
    const { id } = await nuevaNc();
    const accion = await nuevaAccion(id, { responsable: null });
    const base = { ...ACCION, responsable: "" };
    const cambio = { base, valores: { ...base, notas: "Otra" } };
    expect((await editarAccion(id, accion, cambio)).estado).toBe(200);
    expect(await una("tbncauditoriaaccioncorrectivas", accion)).toMatchObject({
      responsable: null,
      notas: "Otra",
    });
  });

  it("se abre como está; sin responsable, sin cambios, de otra NC o sin la base, no se guarda", async () => {
    const { id, accion, tarea } = await conTarea();
    await delAccess({ idaccionrealizada: tarea });
    expect(await llamar("GET", `${RAIZ}/${id}/acciones/${accion}/edicion`)).toEqual({
      estado: 200,
      cuerpo: {
        numero: 1,
        valores: ACCION,
        tareas: [tarea],
        documentos: 1,
        replanificaciones: 0,
        huella: expect.stringMatching(/^\d+-[0-9a-f]{64}$/),
      },
    });
    const editar = (valores: object) => () => editarAccion(id, accion, cambioDe(ACCION, valores));
    const falta = mal({ responsable: "Elija el responsable" });
    await seRechaza(editar({ responsable: "" }), 400, falta);
    await seRechaza(editar({ notas: " Nota " }), 409, { error: "No hay cambios que guardar." });
    const ajena = (await conTarea()).accion;
    const cambio = cambioDe(ACCION, NUEVA_ACCION);
    await seRechaza(() => editarAccion(id, ajena, cambio), 404, NO_EXISTE);
    const url = `${RAIZ}/${id}/acciones/${ajena}/edicion`;
    await seRechaza(() => llamar("GET", url), 404, NO_EXISTE);
    const sinBase = { error: "La petición no es válida.", campos: {} };
    await seRechaza(() => editarAccion(id, accion, { valores: ACCION }), 400, sinBase);
  });

  it("dos personas a la vez: una guarda y la otra recibe lo de la primera", async () => {
    const { id } = await nuevaNc();
    const accion = await nuevaAccion(id);
    // En el histórico de proyecto, el mismo número es otra cosa.
    await insertar("tblog", "idlog", { idac: accion, usuario: "prueba01", fecha: "2099-01-01" });
    const [primera, segunda] = await enOrden(db, bloquearNc(id), [
      () => editarAccion(id, accion, cambioDe(ACCION, { notas: "Una" }), { sub: "4" }),
      () => editarAccion(id, accion, cambioDe(ACCION, { accion: "Otra" })),
    ]);
    expect(primera?.estado).toBe(200);
    const ahora = { valores: { ...ACCION, notas: "Una" } };
    expect(segunda).toEqual({ estado: 409, cuerpo: cambiada("esta acción", ahora) });
    expect(await titulos("idac", accion)).toHaveLength(1);
  });
});

describe("dar de alta una tarea", () => {
  it("la guarda, pone al día la acción y la NC, y no toca nada más; su estado es el de la ficha", async () => {
    const { id } = await nuevaNc();
    const accion = await nuevaAccion(id, { responsable: "Empresa de prueba" });
    const antes = await todo();
    const { responsable: _, ...sinResponsable } = NUEVA_TAREA;
    const { estado, cuerpo } = await crearTarea(id, accion, sinResponsable);
    expect({ estado, cuerpo }).toEqual({
      estado: 201,
      cuerpo: {
        id: expect.any(Number),
        numero: 1,
        tipo: "NC",
        estadoAntes: "REGISTRADA",
        estado: "ENEJECUCION",
      },
    });
    expect(await una("tbncauditoriaaccionesrealizadas", cuerpo.id)).toEqual({
      idaccionrealizada: cuerpo.id,
      idaccioncorrectiva: accion,
      naccion: 1,
      accionrealizada: "Nueva",
      fechaaccionrealizada: FECHA_Y_HORA,
      fechainicio: "2026-02-03T00:00:00",
      fechafinprevista: "2099-02-10T00:00:00",
      fechafinreal: null,
      estado: "ACTIVA",
      notas: "Nota",
      // El de su acción.
      responsable: "Empresa de prueba",
    });
    await soloCambia(
      antes,
      {
        tbncauditoriaaccioncorrectivas: {
          [accion]: {
            estado: "ACTIVA",
            fechainicialminima: "2026-02-03T00:00:00",
            fechafinprevistaultima: "2099-02-10T00:00:00",
          },
        },
        tbnoconformidadesauditoria: {
          [id]: { estado: "ENEJECUCION", fprevcierre: "2099-02-10T00:00:00", cerrada: "No" },
        },
      },
      { tbncauditoriaaccionesrealizadas: 1, tblogauditoria: 1 },
    );
    expect(await historial("idar", cuerpo.id)).toMatchObject([
      {
        titulo: "Alta de Acción Realizada",
        linea: expect.stringMatching(/\r\nFechaFinReal:NULL\r\nESTADO:ACTIVA\r\nNotas:Nota\r\n/),
      },
    ]);
    expect((await ficha(id)).acciones[0]?.tareas).toMatchObject([{ estado: "ACTIVA" }]);
  });

  // El Access tiene estas comprobaciones, pero en auditorías no las ejecuta nunca (D-62).
  it.each<[string, object, object]>([
    ["sin nada", { tarea: " " }, { tarea: "Escriba la tarea" }],
    ["repetida", { tarea: "TAREA" }, { tarea: "Ya hay otra tarea igual en esta acción" }],
    ["con un inicio futuro", { inicio: "2099-01-01" }, { inicio: "No puede ser posterior a hoy" }],
    ["sin fin previsto", { finPrevisto: "" }, { finPrevisto: "Ponga el fin previsto" }],
    [
      "terminada antes de empezar y sin evidencia",
      { finReal: "2026-02-02" },
      { finReal: "No puede ser anterior al inicio", evidencia: "Adjunte la evidencia" },
    ],
  ])("%s, no", async (_caso, cambios, campos) => {
    const { id, accion } = await conTarea();
    await seRechaza(() => crearTarea(id, accion, { ...NUEVA_TAREA, ...cambios }), 400, mal(campos));
  });

  it("dos a la vez: números distintos; en una acción de otra NC, 404", async () => {
    const { id, accion } = await conTarea();
    const dos = await enOrden(db, bloquearNc(id), [
      () => crearTarea(id, accion, { ...NUEVA_TAREA, tarea: "Una" }),
      () => crearTarea(id, accion, { ...NUEVA_TAREA, tarea: "Otra" }, { sub: "4" }),
    ]);
    expect(dos.map((r) => [r.estado, r.cuerpo.numero])).toEqual([
      [201, 2],
      [201, 3],
    ]);
    const { accion: ajena } = await conTarea();
    await seRechaza(() => crearTarea(id, ajena, NUEVA_TAREA), 404, NO_EXISTE);
  });
});

describe("editar una tarea", () => {
  it("quitar el inicio y el fin previsto la deja registrada, sin replanificación; el día en que vence sigue activa", async () => {
    const hoy = hoyEnMadrid();
    const { id, accion, tarea } = await conTarea({}, { fechafinprevista: hoy });
    const estados = async () => (await ficha(id)).acciones[0]?.tareas.map((t) => t.estado);
    expect(await estados()).toEqual(["ACTIVA"]);
    const antes = await todo();
    const sinPlan = cambioDe({ ...TAREA, finPrevisto: hoy }, { inicio: "", finPrevisto: "" });
    expect((await editarTarea(id, tarea, sinPlan)).cuerpo).toMatchObject({ estado: "PLANIFICADA" });
    const sinFechas = { fechainicio: null, fechafinprevista: null, fechaaccionrealizada: null };
    await soloCambia(
      antes,
      {
        tbncauditoriaaccionesrealizadas: { [tarea]: { ...sinFechas, estado: "REGISTRADA" } },
        tbncauditoriaaccioncorrectivas: { [accion]: { estado: "REGISTRADA" } },
        tbnoconformidadesauditoria: { [id]: { estado: "PLANIFICADA", cerrada: "No" } },
      },
      { tblogauditoria: 1 },
    );
    expect(await estados()).toEqual(["REGISTRADA"]);
  });

  it("replanificarla guarda la replanificación, con su texto en el histórico, y nada más", async () => {
    const { id, accion, tarea } = await conTarea();
    const nueva = cambioDe(TAREA, { finPrevisto: "2099-03-10" }, " Falta material ");
    const sinMotivo = cambioDe(TAREA, { finPrevisto: "2099-03-10" });
    const falta = mal({ motivo: "Escriba el motivo" });
    await seRechaza(() => editarTarea(id, tarea, sinMotivo), 400, falta);
    const antes = await todo();
    expect(await editarTarea(id, tarea, nueva)).toMatchObject({
      estado: 200,
      cuerpo: { id, numero: "1", estado: "ENEJECUCION" },
    });
    const fin = "2099-03-10T00:00:00";
    await soloCambia(
      antes,
      {
        tbncauditoriaaccionesrealizadas: {
          // Como el Access: la fecha de la tarea pasa a ser la de su fin real, que no tiene.
          [tarea]: { fechafinprevista: fin, fechaaccionrealizada: null },
        },
        tbncauditoriaaccioncorrectivas: {
          [accion]: {
            estado: "ACTIVA",
            fechainicialminima: "2026-02-03T00:00:00",
            fechafinprevistaultima: fin,
          },
        },
        tbnoconformidadesauditoria: {
          [id]: { estado: "ENEJECUCION", fprevcierre: fin, cerrada: "No" },
        },
      },
      { tbreplanificacionesauditoria: 1, tblogauditoria: 2 },
    );
    expect((await filas("tbreplanificacionesauditoria")).at(-1)).toEqual({
      idreplanificacion: expect.any(Number),
      idnoconformidad: id,
      idaccionrealizada: tarea,
      fechareprogramacion: `${hoyEnMadrid()}T00:00:00`,
      fechaprevistaalinicio: "2099-02-10T00:00:00",
      fechaprevistareplanificada: fin,
      observaciones: "Falta material",
    });
    expect(await historial("idar", tarea)).toMatchObject([
      { titulo: "Edición de Acción Realizada", idnc: null },
      {
        titulo: "Alta de Replanificación",
        idnc: null,
        linea: [
          "",
          "Alta de Replanificación",
          "FechaPrevistaAlInicio:10/02/2099",
          "FechaPrevistaReplanificada:10/03/2099",
          "Observaciones:Falta material",
        ].join("\r\n"),
      },
    ]);
    expect((await ficha(id)).replanificaciones).toMatchObject([
      { numeroAccion: 1, numeroTarea: 1, despues: "2099-03-10" },
    ]);
  });

  it("dos personas a la vez: una guarda y la otra recibe lo de la primera", async () => {
    const { id, tarea } = await conTarea();
    const [primera, segunda] = await enOrden(db, bloquearNc(id), [
      () => editarTarea(id, tarea, cambioDe(TAREA, { notas: "Una" }), { sub: "4" }),
      () => editarTarea(id, tarea, cambioDe(TAREA, { finPrevisto: "2099-05-01" }, "Motivo")),
    ]);
    expect(primera?.estado).toBe(200);
    const ahora = { valores: { ...TAREA, notas: "Una" } };
    expect(segunda).toEqual({ estado: 409, cuerpo: cambiada("esta tarea", ahora) });
  });

  it("se abre como está, y solo desde su NC; sin su evidencia no se termina", async () => {
    const { id, accion, tarea } = await conTarea();
    expect(await llamar("GET", `${RAIZ}/${id}/tareas/${tarea}/edicion`)).toEqual({
      estado: 200,
      cuerpo: {
        numero: 1,
        accion: { id: accion, numero: 1 },
        valores: TAREA,
        documentos: 0,
        replanificaciones: 0,
        huella: expect.stringMatching(/^\d+-[0-9a-f]{64}$/),
      },
    });
    const { id: otra } = await nuevaNc();
    await seRechaza(() => llamar("GET", `${RAIZ}/${otra}/tareas/${tarea}/edicion`), 404, NO_EXISTE);
    const terminar = cambioDe(TAREA, { finReal: "2026-02-12" });
    await seRechaza(() => editarTarea(otra, tarea, terminar), 404, NO_EXISTE);
    const falta = mal({ evidencia: "Adjunte la evidencia" });
    await seRechaza(() => editarTarea(id, tarea, terminar), 400, falta);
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
      TERMINADA,
    );
  const reabrir = (id: number, tarea: number) => () =>
    editarTarea(id, tarea, { base: { ...TAREA, finReal: FIN }, valores: TAREA });
  const darConforme = (id: number) => () => {
    const plan = { fechaPrevista: "2099-06-01", control: "Control" };
    const base = { ...plan, fecha: "", resultado: "", conforme: "" };
    const valores = { ...plan, fecha: "2026-03-01", resultado: "Resultado", conforme: "Sí" };
    return llamar("PUT", `${RAIZ}/${id}/control-eficacia`, { base, valores }, { sub: "4" });
  };

  it("si primero se reabre, ya no se puede dar por conforme", async () => {
    const { id, tarea } = await terminada();
    const [reabierta, conforme] = await enOrden(db, bloquearNc(id), [
      reabrir(id, tarea),
      darConforme(id),
    ]);
    expect(reabierta).toMatchObject({ estado: 200, cuerpo: { estado: "ENEJECUCION" } });
    expect(conforme).toEqual({
      estado: 400,
      cuerpo: mal({ conforme: "No puede ser conforme mientras queden tareas sin terminar" }),
    });
  });

  it("si primero se da por conforme, se reabre y conserva el resultado", async () => {
    const { id, tarea } = await terminada();
    const [conforme, reabierta] = await enOrden(db, bloquearNc(id), [
      darConforme(id),
      reabrir(id, tarea),
    ]);
    expect(conforme).toMatchObject({ estado: 200, cuerpo: { estado: "Cerrada" } });
    expect(reabierta).toMatchObject({
      estado: 200,
      cuerpo: { estadoAntes: "Cerrada", estado: "ENEJECUCION" },
    });
    expect(await una("tbnoconformidadesauditoria", id)).toMatchObject({
      estado: "ENEJECUCION",
      conformecontroleficacia: "Sí",
      fechacierre: null,
    });
  });
});

describe("añadir un documento mientras otra persona graba el control de eficacia", () => {
  it.each([
    ["primero el control", 0],
    ["primero el documento", 1],
  ])("%s: los dos se guardan", async (_caso, primero) => {
    const { id } = await conTarea(
      {
        requierecontroleficacia: "Sí",
        controleficacia: "Control",
        fechaprevistacontroleficacia: "2099-06-01",
      },
      TERMINADA,
    );
    const base = {
      fechaPrevista: "2099-06-01",
      control: "Control",
      fecha: "",
      resultado: "",
      conforme: "",
    };
    const valores = { ...base, fecha: "2026-03-01", resultado: "Resultado", conforme: "Sí" };
    const escrituras = [
      () => llamar("PUT", `${RAIZ}/${id}/control-eficacia`, { base, valores }, { sub: "4" }),
      () => anadir(id, "A la vez"),
    ];
    if (primero === 1) escrituras.reverse();
    const respuestas = await enOrden(db, bloquearNc(id), escrituras);
    expect(respuestas.map((r) => r.estado).toSorted()).toEqual([200, 201]);
  });
});

describe("una tarea con su evidencia, a la vez", () => {
  const FIN = "2026-02-12";
  const terminar = (nc: Id, tarea: Id, campos: Campos = { evidencia: pdf("Acta.docx") }) => {
    const datos = cambioDe(TAREA, { finReal: FIN, finPrevisto: "2099-03-01" }, "Motivo");
    const url = `${RAIZ}/${nc}/tareas/${tarea}`;
    return mandar("PUT", url, { datos: JSON.stringify(datos), ...campos });
  };

  it("terminarla guarda el documento, el fichero en su carpeta y la tarea, y cierra la NC", async () => {
    const { id, carpeta, accion, tarea } = await conTarea();
    const antes = await todo();
    expect(await terminar(id, tarea)).toMatchObject({ estado: 200, cuerpo: { estado: "Cerrada" } });
    const [suyo] = (await filas("tbdocumentosauditorias")).filter(
      (d) => d.idaccionrealizada === tarea,
    );
    const nombreanexo = `AR01_w${suyo?.iddocumento}.docx`;
    expect(suyo).toMatchObject({ documento: "Acta", nombreanexo });
    expect(await enCarpeta()).toEqual({
      ...antes.carpeta,
      [`${carpeta}/NC01/AR01/${nombreanexo}`]: "contenido",
    });
    const fin = `${FIN}T00:00:00`;
    expect(await una("tbncauditoriaaccionesrealizadas", tarea)).toMatchObject({
      fechafinreal: fin,
      fechaaccionrealizada: fin,
      estado: "FINALIZADA",
    });
    expect(await una("tbncauditoriaaccioncorrectivas", accion)).toMatchObject({
      fechafinalultima: fin,
      estado: "FINALIZADA",
    });
    expect(await una("tbnoconformidadesauditoria", id)).toMatchObject({
      estado: "Cerrada",
      cerrada: "Sí",
      fechacierre: fin,
    });
    expect(await titulos("idar", tarea)).toEqual([
      "Alta de Documento de AR de Auditoría",
      "Edición de Acción Realizada",
      "Alta de Replanificación",
    ]);
  });

  it("crearla ya terminada; su fichero va en la carpeta de su número", async () => {
    const { id, carpeta, accion } = await conTarea({}, TERMINADA);
    const datos = JSON.stringify({ ...NUEVA_TAREA, finReal: FIN });
    const url = `${RAIZ}/${id}/acciones/${accion}/tareas`;
    const { estado, cuerpo } = await mandar("POST", url, { datos, evidencia: pdf() });
    expect([estado, cuerpo.numero, cuerpo.estado]).toEqual([201, 2, "Cerrada"]);
    const [suyo] = (await ficha(id)).acciones[0]?.tareas[1]?.documentos ?? [];
    expect(suyo).toMatchObject({ titulo: "Informe Prueba", archivo: `AR02_w${suyo?.id}.pdf` });
    expect((await enCarpeta())[`${carpeta}/NC01/AR02/${suyo?.archivo}`]).toBe("contenido");
  });

  it("si falla la última fila del histórico, no queda nada, tampoco el fichero", async () => {
    const { id, tarea } = await conTarea();
    const antes = await todo();
    await conHistorialRoto("Alta de Replanificación", async () => {
      expect((await terminar(id, tarea)).estado).toBe(500);
    });
    expect(await todo()).toEqual(antes);
  });

  it("si no se puede escribir el fichero, tampoco se guarda la tarea", async () => {
    // Sin número no se sabe su carpeta.
    const { id, tarea } = await conTarea({ numero: null });
    await seRechaza(() => terminar(id, tarea), 502, {
      error: "No se ha podido guardar el fichero. No se ha cambiado nada.",
    });
  });
});

describe("añadir un documento", () => {
  it.each(["la NC", "una tarea"])(
    "a %s: la fila como la del Access, el fichero en su carpeta, su descarga y su histórico",
    async (de) => {
      const { id, carpeta, tarea } = await conTarea({ numero: "12" });
      const deNc = de === "la NC";
      const antes = await todo();
      const { estado, cuerpo } = deNc
        ? await anadir(id, " Título ", pdf("Año 1.v2.PDF"))
        : await anadirATarea(id, tarea, " Título ", pdf("Año 1.v2.PDF"));
      const archivo = `${deNc ? "NC12" : "AR01"}_w${cuerpo.id}.PDF`;
      expect({ estado, cuerpo }).toEqual({
        estado: 201,
        cuerpo: { id: expect.any(Number), titulo: "Título", archivo },
      });
      expect(await una("tbdocumentosauditorias", cuerpo.id)).toEqual({
        iddocumento: cuerpo.id,
        idnoconformidad: deNc ? id : null,
        idaccionrealizada: deNc ? null : tarea,
        idauditoria: null,
        idauditoriaresultante: null,
        documento: "Título",
        nombreanexo: archivo,
      });
      const suya = deNc ? `${carpeta}/NC12` : `${carpeta}/NC12/AR01`;
      expect(await enCarpeta()).toEqual({ ...antes.carpeta, [`${suya}/${archivo}`]: "contenido" });
      await soloCambia(antes, {}, { tbdocumentosauditorias: 1, tblogauditoria: 1 });
      const [columna, dueno] = deNc ? (["idnc", id] as const) : (["idar", tarea] as const);
      expect(await historial(columna, dueno)).toMatchObject([
        { titulo: `Alta de Documento de ${deNc ? "NC" : "AR"} de Auditoría`, linea: null },
      ]);

      const descarga = await app.inject({
        url: `${RAIZ}/documentos/${cuerpo.id}`,
        headers: await cabeceras(),
      });
      expect([descarga.statusCode, descarga.body]).toEqual([200, "contenido"]);
      const vista = await ficha(id);
      expect(vista.documentos).toEqual([cuerpo]);
      expect(vista.acciones[0]?.tareas[0]?.documentos).toEqual(deNc ? [] : [cuerpo]);
    },
  );

  it("un título no se repite entre los de la NC y los de sus tareas; lo que falta se dice", async () => {
    const { id, auditoria, tarea } = await conTarea();
    expect((await anadir(id, "Título ñ")).estado).toBe(201);
    await seRechaza(() => anadir(id, " TÍTULO Ñ "), 400, repetido("en la no conformidad"));
    await seRechaza(
      () => anadirATarea(id, tarea, "título ñ"),
      400,
      repetido("en la no conformidad"),
    );
    expect((await anadirATarea(id, tarea, "De la tarea")).estado).toBe(201);
    await seRechaza(() => anadir(id, "DE LA TAREA"), 400, repetido("en la tarea 1.1"));
    // Al añadir, los de la propia auditoría no cuentan.
    await delAccess({ idauditoria: auditoria, documento: "Informe" });
    expect((await anadir(id, "Informe")).estado).toBe(201);
    const nada = mal({ titulo: "Escriba el título", fichero: "Elija un fichero" });
    await seRechaza(() => anadir(id, " ", ""), 400, nada);
    const { tarea: ajena } = await conTarea();
    await seRechaza(() => anadirATarea(id, ajena, "Uno"), 404, NO_EXISTE);
    await seRechaza(() => anadir(999_999, "Uno"), 404, NO_EXISTE);
  });

  it("dos a la vez: con el mismo título, solo uno; con distinto, los dos con su fichero", async () => {
    const { id, auditoria, carpeta } = await nuevaNc();
    const iguales = await enOrden(db, bloquearAuditoria(auditoria), [
      () => anadir(id, "Mismo"),
      () => anadir(id, "MISMO", pdf(), { sub: "4" }),
    ]);
    expect(iguales.map((r) => r.estado)).toEqual([201, 400]);
    const [uno, dos] = await Promise.all([
      anadir(id, "Uno", pdf("a.pdf", "uno")),
      anadir(id, "Dos", pdf("a.pdf", "dos")),
    ]);
    const ficheros = await enCarpeta();
    expect(ficheros[`${carpeta}/NC01/${uno.cuerpo.archivo}`]).toBe("uno");
    expect(ficheros[`${carpeta}/NC01/${dos.cuerpo.archivo}`]).toBe("dos");
  });

  it("si falla el histórico, no queda ni fila ni fichero; si ya hay uno con su nombre, sigue igual", async () => {
    const { id, carpeta } = await nuevaNc();
    const antes = await todo();
    await conHistorialRoto("Alta de Documento de NC de Auditoría", async () => {
      expect((await anadir(id, "Uno")).estado).toBe(500);
    });
    expect(await todo()).toEqual(antes);
    const { rows } = await sql<{ n: string }>`SELECT nextval(pg_get_serial_sequence(
      'noconformidades_legacy.tbdocumentosauditorias', 'iddocumento')) AS n`.execute(db);
    await mkdir(join(raiz, carpeta, "NC01"), { recursive: true });
    await writeFile(join(raiz, carpeta, "NC01", `NC01_w${Number(rows[0]?.n) + 1}.pdf`), "de otro");
    await seRechaza(() => anadir(id, "Uno"), 502, {
      error: "No se ha podido guardar el fichero. No se ha cambiado nada.",
    });
  });
});

describe("cambiar el título de un documento", () => {
  it("cambia solo el título y se anota con los dos; si ya no es el que se miraba, 409", async () => {
    const { id, tarea } = await conTarea();
    const deNc = await delAccess({ idnoconformidad: id, nombreanexo: "NC01_01.pdf" });
    await delAccess({ idnoconformidad: id, documento: "Otro" });
    const deTarea = await delAccess({ idaccionrealizada: tarea });
    for (const suyo of [deNc, deTarea]) {
      const pedir = () => renombrar(id, suyo, "Antiguo", "OTRO");
      await seRechaza(pedir, 400, repetido("en la no conformidad"));
    }
    const antes = await todo();
    expect(await renombrar(id, deNc, "Antiguo", " Nuevo ", { sub: "4" })).toEqual({
      estado: 200,
      cuerpo: { id: deNc, titulo: "Nuevo", archivo: "NC01_01.pdf" },
    });
    expect((await renombrar(id, deTarea, "Antiguo", "Libre")).estado).toBe(200);
    const cambios = { [deNc]: { documento: "Nuevo" }, [deTarea]: { documento: "Libre" } };
    await soloCambia(antes, { tbdocumentosauditorias: cambios }, { tblogauditoria: 2 });
    expect(await historial("idnc", id)).toMatchObject([
      {
        titulo: "Edición de Documento de NC de Auditoría",
        linea: "\r\nEdición de Documento\r\nDocumento_Inicial:Antiguo|Documento_Final:Nuevo",
      },
    ]);
    expect(await titulos("idar", tarea)).toEqual(["Edición de Documento de AR de Auditoría"]);
    const ahora = cambiada("esta no conformidad", { titulo: "Nuevo" });
    await seRechaza(() => renombrar(id, deNc, "Antiguo", "Mío"), 409, ahora);
    await seRechaza(() => eliminar(id, deNc), 409, ahora);
  });

  it("tampoco se le puede poner el de uno de la propia auditoría, aunque se añada a la vez", async () => {
    const { id, auditoria, tarea } = await conTarea();
    const deNc = await delAccess({ idnoconformidad: id });
    const deTarea = await delAccess({ idaccionrealizada: tarea, documento: "Suyo" });
    const respuestas = await enOrden(db, bloquearAuditoria(auditoria), [
      () =>
        mandar("POST", `/api/auditorias/${auditoria}/documentos`, {
          titulo: "Informe",
          fichero: pdf(),
        }),
      () => renombrar(id, deNc, "Antiguo", "INFORME", { sub: "4" }),
    ]);
    expect(respuestas).toMatchObject([
      { estado: 201 },
      { estado: 400, cuerpo: repetido("en la auditoría") },
    ]);
    await seRechaza(
      () => renombrar(id, deTarea, "Suyo", "informe"),
      400,
      repetido("en la auditoría"),
    );
    expect(await una("tbdocumentosauditorias", deNc)).toMatchObject({ documento: "Antiguo" });
  });

  it("404 si es de otra NC o de la auditoría", async () => {
    const { id, auditoria } = await nuevaNc();
    const ajeno = await delAccess({ idnoconformidad: (await nuevaNc()).id });
    const deAuditoria = await delAccess({ idauditoria: auditoria });
    for (const otro of [ajeno, deAuditoria]) {
      await seRechaza(() => renombrar(id, otro, "Antiguo", "Otro"), 404, NO_EXISTE);
      await seRechaza(() => eliminar(id, otro), 404, NO_EXISTE);
    }
  });
});

describe("eliminar un documento", () => {
  const ELIMINADO = { estado: 200, cuerpo: { ficheroEliminado: true, aviso: null } };
  const COMPARTIDO = {
    estado: 200,
    cuerpo: {
      ficheroEliminado: false,
      aviso: "El documento se ha eliminado. Su fichero se conserva: lo usa otro documento.",
    },
  };
  /** Queda todo como en `antes`, sin esas filas ni esos ficheros; el histórico, aparte. */
  const soloFaltan = async (antes: Todo, documentos: number[], ficheros: string[]) => {
    const { tablas, carpeta } = await todo();
    expect({ ...tablas, tblogauditoria: [] }).toEqual({
      ...antes.tablas,
      tblogauditoria: [],
      tbdocumentosauditorias: antes.tablas.tbdocumentosauditorias.filter(
        (d) => !documentos.includes(Number(d.iddocumento)),
      ),
    });
    expect(carpeta).toEqual(
      Object.fromEntries(Object.entries(antes.carpeta).filter(([f]) => !ficheros.includes(f))),
    );
  };

  it("quita la fila y su fichero, y ninguno más, y lo anota con su título y su NC o su tarea", async () => {
    const { id, carpeta, tarea } = await conTarea();
    const rutas = [`${carpeta}/NC01/NC01_01.pdf`, `${carpeta}/NC01/AR01/AR01_01.pdf`];
    const deNc = await delAccess({ idnoconformidad: id, nombreanexo: "NC01_01.pdf" }, rutas[0]);
    const deTarea = await delAccess(
      { idaccionrealizada: tarea, nombreanexo: "AR01_01.pdf" },
      rutas[1],
    );
    const antes = await todo();
    expect(await eliminar(id, deNc)).toEqual(ELIMINADO);
    expect(await eliminar(id, deTarea)).toEqual(ELIMINADO);
    await soloFaltan(antes, [deNc, deTarea], rutas);
    expect(await titulos("idnc", id)).toEqual(["Eliminación de Documento; Antiguo de NC:1"]);
    expect(await titulos("idar", tarea)).toEqual(["Eliminación de Documento; Antiguo AR:Tarea"]);
  });

  it("dos NC de distinto tipo y el mismo número comparten carpeta: no se pisan ni se quitan el fichero", async () => {
    const donde = await nuevaAuditoria();
    const { id: una } = await nuevaNc({}, donde);
    const { id: otra } = await nuevaNc({ tipo: "OB" }, donde);
    const [a, b] = await Promise.all([
      anadir(una, "Mismo título", pdf("a.pdf", "uno")),
      anadir(otra, "Mismo título", pdf("a.pdf", "dos")),
    ]);
    expect([a.estado, b.estado]).toEqual([201, 201]);
    const suya = `${donde.carpeta}/NC01`;
    const ficheros = await enCarpeta();
    expect(ficheros[`${suya}/${a.cuerpo.archivo}`]).toBe("uno");
    expect(ficheros[`${suya}/${b.cuerpo.archivo}`]).toBe("dos");

    // El Access copió uno encima del otro: las dos filas llevan al mismo fichero.
    const ruta = `${suya}/NC01_01.pdf`;
    const deUna = await delAccess({ idnoconformidad: una, nombreanexo: "NC01_01.pdf" }, ruta);
    const deOtra = await delAccess({ idnoconformidad: otra, nombreanexo: "NC01_01.pdf" });
    // El mismo nombre en la carpeta de otra auditoría es otro fichero.
    const lejana = await nuevaNc();
    const lejos = { idnoconformidad: lejana.id, nombreanexo: "NC01_01.pdf" };
    await delAccess(lejos, `${lejana.carpeta}/NC01/NC01_01.pdf`);
    const antes = await todo();
    expect(await eliminar(una, deUna)).toEqual(COMPARTIDO);
    await soloFaltan(antes, [deUna], []);
    expect(await eliminar(otra, deOtra)).toEqual(ELIMINADO);
    await soloFaltan(antes, [deUna, deOtra], [ruta]);
  });

  it("la tarea 1 de dos acciones, igual; con otras mayúsculas o un espacio final es el mismo fichero", async () => {
    const { id, carpeta, tarea: una } = await conTarea();
    const otra = await nuevaTarea(await nuevaAccion(id, { naccion: 2, accioncorrectiva: "Otra" }));
    const suya = `${carpeta}/NC01/AR01`;
    const [a, b] = [await anadirATarea(id, una, "Uno"), await anadirATarea(id, otra, "Dos")];
    expect(Object.keys(await enCarpeta())).toEqual(
      expect.arrayContaining([`${suya}/${a.cuerpo.archivo}`, `${suya}/${b.cuerpo.archivo}`]),
    );
    const ruta = `${suya}/AR01_01.pdf`;
    const deUna = await delAccess({ idaccionrealizada: una, nombreanexo: "AR01_01.pdf" }, ruta);
    await delAccess({ idaccionrealizada: otra, nombreanexo: "ar01_01.PDF " });
    const antes = await todo();
    expect(await eliminar(id, deUna)).toEqual(COMPARTIDO);
    await soloFaltan(antes, [deUna], []);
  });

  it("si otra lo guarda justo al confirmar, el fichero también se queda", async () => {
    const donde = await nuevaAuditoria();
    const { id: una } = await nuevaNc({}, donde);
    const { id: otra } = await nuevaNc({ tipo: "OB" }, donde);
    const ruta = `${donde.carpeta}/NC01/NC01_01.pdf`;
    const suyo = await delAccess({ idnoconformidad: una, nombreanexo: "NC01_01.pdf" }, ruta);
    await sql
      .raw(`CREATE FUNCTION public.entremedias() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
        INSERT INTO noconformidades_legacy.tbdocumentosauditorias (idnoconformidad, documento, nombreanexo)
          VALUES (${otra}, 'Del Access', 'nc01_01.PDF'); RETURN NULL; END $$`)
      .execute(db);
    await sql`CREATE CONSTRAINT TRIGGER entremedias AFTER DELETE
      ON noconformidades_legacy.tbdocumentosauditorias DEFERRABLE INITIALLY DEFERRED
      FOR EACH ROW EXECUTE FUNCTION public.entremedias()`.execute(db);
    try {
      expect(await eliminar(una, suyo)).toEqual(COMPARTIDO);
    } finally {
      await sql`DROP FUNCTION public.entremedias() CASCADE`.execute(db);
    }
    expect((await filas("tbdocumentosauditorias")).some((d) => d.iddocumento === suyo)).toBe(false);
    expect((await enCarpeta())[ruta]).toBe("del Access");
  });

  it("la única evidencia de una tarea terminada, solo confirmándolo, y se anota; con otra, sin preguntar", async () => {
    const { id, tarea } = await conTarea({}, TERMINADA);
    const sola = await delAccess({ idaccionrealizada: tarea });
    const falta = {
      error:
        "Es la única evidencia de una tarea terminada. Si la elimina, la tarea se queda sin ninguna y sigue terminada.",
      codigo: "sin-confirmar",
      confirmar: "evidencia",
    };
    await seRechaza(() => eliminar(id, sola, "Antiguo", { confirma: "borrada" }), 409, falta);
    const otra = await delAccess({ idaccionrealizada: tarea });
    expect(await eliminar(id, sola)).toEqual(ELIMINADO);
    expect(await eliminar(id, otra, "Antiguo", { confirma: "evidencia" })).toEqual(ELIMINADO);
    expect(await una("tbncauditoriaaccionesrealizadas", tarea)).toMatchObject({
      estado: "FINALIZADA",
    });
    // En una borrada hay que aceptar las dos cosas.
    const borrada = await conTarea({ borrado: -1, estado: "BORRADA" }, TERMINADA);
    const suya = await delAccess({ idaccionrealizada: borrada.tarea });
    const quitar = (confirma: string) => eliminar(borrada.id, suya, "Antiguo", { confirma });
    await seRechaza(() => quitar("evidencia"), 409, SIN_CONFIRMAR);
    await seRechaza(() => quitar("borrada"), 409, falta);
    expect(await quitar("borrada,evidencia")).toEqual(ELIMINADO);
    const lineas = (await historial("idar", tarea)).map((l) => l.linea);
    expect(lineas).toEqual([null, "Era la única evidencia de la tarea, ya terminada."]);
  });

  it("con un nombre que saldría de su carpeta, solo se quita la fila, y se dice", async () => {
    const { id, carpeta, tarea } = await conTarea();
    await delAccess({ idauditoria: 1, documento: "Suelto" }, `${carpeta}/AU_01.pdf`);
    const antes = await enCarpeta();
    for (const nombreanexo of ["../AU_01.pdf", "..\\AU_01.pdf", "..", "AR01/AR01_01.pdf"]) {
      for (const dueno of [{ idnoconformidad: id }, { idaccionrealizada: tarea }]) {
        const suyo = await delAccess({ ...dueno, nombreanexo });
        expect(await eliminar(id, suyo), nombreanexo).toEqual({
          estado: 200,
          cuerpo: {
            ficheroEliminado: false,
            aviso:
              "El documento se ha eliminado, pero su fichero no se ha podido borrar de la carpeta de anexos.",
          },
        });
      }
    }
    expect(await enCarpeta()).toEqual(antes);
  });

  it("si falla el histórico, siguen el documento y su fichero", async () => {
    const { id, carpeta } = await nuevaNc();
    const ruta = `${carpeta}/NC01/NC01_01.pdf`;
    const suyo = await delAccess({ idnoconformidad: id, nombreanexo: "NC01_01.pdf" }, ruta);
    const antes = await todo();
    await conHistorialRoto("Eliminación de Documento; Antiguo de NC:1", async () => {
      expect((await eliminar(id, suyo)).estado).toBe(500);
    });
    expect(await todo()).toEqual(antes);
  });
});

describe("cambiar el tipo de la NC, que conserva su número y con él la carpeta", () => {
  it("con documentos suyos y de sus tareas también, y cada fichero sigue donde estaba", async () => {
    const { id, tarea, carpeta } = await conTarea();
    const suyo = (await anadir(id, "Suyo", pdf("a.pdf", "suyo"))).cuerpo;
    const deTarea = (await anadirATarea(id, tarea, "De la tarea", pdf("b.pdf", "de la tarea")))
      .cuerpo;
    const antes = await enCarpeta();
    expect(antes).toMatchObject({
      [`${carpeta}/NC01/${suyo.archivo}`]: "suyo",
      [`${carpeta}/NC01/AR01/${deTarea.archivo}`]: "de la tarea",
    });
    expect(await cambiarTipo(id, "OB")).toMatchObject({
      estado: 200,
      cuerpo: { tipo: "OB", numero: "1" },
    });
    expect(await enCarpeta()).toEqual(antes);
    for (const [documento, contenido] of [
      [suyo.id, "suyo"],
      [deTarea.id, "de la tarea"],
    ]) {
      const url = `${RAIZ}/documentos/${documento}`;
      const res = await app.inject({ url, headers: await cabeceras() });
      expect([res.statusCode, res.body]).toEqual([200, contenido]);
    }
  });

  it("los documentos de otra con el mismo número comparten carpeta, y ninguno pisa al otro", async () => {
    const donde = await nuevaAuditoria();
    const [{ id }, { id: otra }] = [await nuevaNc({}, donde), await nuevaNc({ tipo: "OB" }, donde)];
    const uno = (await anadir(id, "Uno", pdf("a.pdf", "de una"))).cuerpo.archivo;
    expect((await cambiarTipo(id, "OP")).estado).toBe(200);
    const dos = (await anadir(otra, "Uno", pdf("a.pdf", "de otra"))).cuerpo.archivo;
    const tres = (await anadir(id, "Dos", pdf("a.pdf", "de una, luego"))).cuerpo.archivo;
    expect(await enCarpeta()).toMatchObject({
      [`${donde.carpeta}/NC01/${uno}`]: "de una",
      [`${donde.carpeta}/NC01/${dos}`]: "de otra",
      [`${donde.carpeta}/NC01/${tres}`]: "de una, luego",
    });
  });

  it("a la vez que se le añade un documento: se hacen las dos cosas, y va a la misma carpeta", async () => {
    for (const primeroElTipo of [true, false]) {
      const { id, auditoria, carpeta } = await nuevaNc();
      const escrituras = [() => cambiarTipo(id, "OB"), () => anadir(id, "Uno")];
      const respuestas = await enOrden(
        db,
        bloquearAuditoria(auditoria),
        primeroElTipo ? escrituras : escrituras.toReversed(),
      );
      const [cambiado, anadido] = primeroElTipo ? respuestas : respuestas.toReversed();
      expect([cambiado?.estado, cambiado?.cuerpo.numero, anadido?.estado]).toEqual([200, "1", 201]);
      const { archivo } = anadido?.cuerpo ?? {};
      expect((await enCarpeta())[`${carpeta}/NC01/${archivo}`]).toBe("contenido");
    }
  });
});

const SIN_RESULTADO = { fecha: "", resultado: "", conforme: "" };
describe("cambiar el año de la auditoría a la vez que se le añade algo", () => {
  const cambiarAnio = async (auditoria: number, suyo: number) => {
    const base = { tipo: "Interna", fechaInicio: `${suyo}-02-01`, fechaFin: `${suyo}-02-02` };
    await sql`UPDATE noconformidades_legacy.tbauditorias SET fechafin = ${base.fechaFin}
      WHERE idauditoria = ${auditoria}`.execute(db);
    const valores = { ...base, fechaInicio: "1999-02-01", fechaFin: "1999-02-02" };
    return () => llamar("PUT", `/api/auditorias/${auditoria}`, { base, valores });
  };
  const preparar = async () => {
    const nc = await conTarea();
    return { ...nc, cambiar: await cambiarAnio(nc.auditoria, Number(nc.carpeta.slice(0, 4))) };
  };

  it.each<[string, (nc: { id: number; tarea: number }) => ReturnType<typeof llamar>, string]>([
    ["un documento de la NC", ({ id }) => anadir(id, "Uno"), "NC01"],
    ["un documento de una tarea", ({ id, tarea }) => anadirATarea(id, tarea, "Uno"), "NC01/AR01"],
  ])(
    "%s: o no se cambia el año, o el fichero va a la carpeta nueva",
    async (_que, anadirlo, en) => {
      const primera = await preparar();
      const [anadido, rechazado] = await enOrden(db, bloquearAuditoria(primera.auditoria), [
        () => anadirlo(primera),
        primera.cambiar,
      ]);
      expect([anadido?.estado, rechazado?.estado]).toEqual([201, 409]);
      expect(rechazado?.cuerpo.error).toContain("No se puede cambiar el año ni el tipo");
      expect(await enCarpeta()).toHaveProperty([
        `${primera.carpeta}/${en}/${anadido?.cuerpo.archivo}`,
      ]);

      const segunda = await preparar();
      const [cambiada, despues] = await enOrden(db, bloquearAuditoria(segunda.auditoria), [
        segunda.cambiar,
        () => anadirlo(segunda),
      ]);
      expect([cambiada?.estado, despues?.estado]).toEqual([200, 201]);
      expect(await enCarpeta()).toHaveProperty([`1999_Interna/${en}/${despues?.cuerpo.archivo}`]);
    },
  );

  it.each<[string, string, object]>([
    ["la nota", "nota", { base: "Nota", nota: "Otra" }],
    ["el borrado", "borrado", { motivo: "Repetida" }],
    [
      "el control de eficacia",
      "control-eficacia",
      {
        base: { fechaPrevista: "2099-06-01", control: "Control", ...SIN_RESULTADO },
        valores: { fechaPrevista: "2099-07-01", control: "Control", ...SIN_RESULTADO },
      },
    ],
  ])("%s de una NC se guarda, y el año también, en los dos órdenes", async (_que, ruta, cuerpo) => {
    for (const primeroLaNc of [true, false]) {
      const nc = await nuevaNc({
        notas: "Nota",
        requierecontroleficacia: "Sí",
        controleficacia: "Control",
        fechaprevistacontroleficacia: "2099-06-01",
      });
      const enLaNc = () =>
        llamar(ruta === "borrado" ? "POST" : "PUT", `${RAIZ}/${nc.id}/${ruta}`, cuerpo);
      const cambiar = await cambiarAnio(nc.auditoria, Number(nc.carpeta.slice(0, 4)));
      const escrituras = primeroLaNc ? [enLaNc, cambiar] : [cambiar, enLaNc];
      // La nota guarda la NC una sola vez: no vuelve a comprobar su auditoría y no espera a nadie.
      const respuestas =
        ruta === "nota"
          ? await Promise.all(escrituras.map((escribir) => escribir()))
          : await enOrden(db, bloquearAuditoria(nc.auditoria), escrituras);
      expect(respuestas.map((r) => r.estado)).toEqual([200, 200]);
    }
  });

  it("una tarea espera a que acabe el cambio, y al revés", async () => {
    const { id, accion, auditoria, cambiar } = await preparar();
    const respuestas = await enOrden(db, bloquearAuditoria(auditoria), [
      () => crearTarea(id, accion, NUEVA_TAREA),
      cambiar,
    ]);
    expect(respuestas.map((r) => r.estado)).toEqual([201, 200]);
  });
});

describe("cada escritura", () => {
  const SOLO_CALIDAD = {
    error: "Solo Calidad y los administradores pueden hacer cambios en No Conformidades.",
  };
  type Ids = Record<"accion" | "tarea" | "documento" | "deTarea", number> & { id: Id };
  const ESCRITURAS: [string, (ids: Ids, quien?: Quien) => ReturnType<typeof llamar>][] = [
    ["el alta de una acción", ({ id }, q) => crearAccion(id, NUEVA_ACCION, q)],
    [
      "la edición de una acción",
      ({ id, accion }, q) => editarAccion(id, accion, cambioDe(ACCION, { notas: "Otra" }), q),
    ],
    ["el alta de una tarea", ({ id, accion }, q) => crearTarea(id, accion, NUEVA_TAREA, q)],
    [
      "la edición de una tarea",
      ({ id, tarea }, q) => editarTarea(id, tarea, cambioDe(TAREA, { notas: "Otra" }), q),
    ],
    ["un documento de la NC", ({ id }, q) => anadir(id, "Uno", pdf(), q)],
    ["un documento de una tarea", ({ id, tarea }, q) => anadirATarea(id, tarea, "Uno", pdf(), q)],
    [
      "el título de un documento",
      ({ id, documento }, q) => renombrar(id, documento, "Antiguo", "Uno", q),
    ],
    ["eliminar un documento", ({ id, documento }, q) => eliminar(id, documento, "Antiguo", q)],
    [
      "el título del de una tarea",
      ({ id, deTarea }, q) => renombrar(id, deTarea, "Suyo", "Uno", q),
    ],
    ["eliminar el de una tarea", ({ id, deTarea }, q) => eliminar(id, deTarea, "Suyo", q)],
  ];
  /** Lo que el Access no deja hacer en una borrada. */
  const NO_EN_BORRADA = [1, 3, 6, 7].map((i) => ESCRITURAS[i]?.[0]);
  /** Lo único que deja en una que no requiere acciones: sus documentos y los que ya tuvieran sus tareas. */
  const SIN_ACCIONES = ESCRITURAS.filter((_, i) => i === 4 || i > 5).map(([que]) => que);
  const conTodo = async (enNc: Fila = {}): Promise<Ids & { id: number }> => {
    const nc = await conTarea(enNc);
    const documento = await delAccess({ idnoconformidad: nc.id });
    const deTarea = await delAccess({ idaccionrealizada: nc.tarea, documento: "Suyo" });
    return { ...nc, documento, deTarea };
  };

  it.each(ESCRITURAS)(
    "%s: 403 a un técnico, 404 si no existe la NC; borrada, 409 sin confirmarlo, y siempre si no se puede",
    async (...c) => {
      const [que, escribir] = c;
      const ids = await conTodo();
      await seRechaza(() => escribir(ids, TECNICO), 403, SOLO_CALIDAD);
      await seRechaza(() => escribir({ ...ids, id: 999_999 }), 404, NO_EXISTE);
      await seRechaza(() => escribir({ ...ids, id: "x" }), 400, {
        error: "Identificador no válido.",
      });
      const borrada = await conTodo({ borrado: -1, estado: "BORRADA" });
      const confirma = { confirma: "borrada" };
      await seRechaza(() => escribir(borrada, { ...TECNICO, ...confirma }), 403, SOLO_CALIDAD);
      if (NO_EN_BORRADA.includes(que)) {
        await seRechaza(() => escribir(borrada, confirma), 409, BORRADA);
        return;
      }
      await seRechaza(() => escribir(borrada), 409, SIN_CONFIRMAR);
      const antes = (await filas("tblogauditoria")).length;
      const nc = await una("tbnoconformidadesauditoria", borrada.id);
      expect((await escribir(borrada, confirma)).estado).toBeLessThan(300);
      expect(await filas("tblogauditoria")).toHaveLength(antes + 1);
      // Sigue borrada. Solo las acciones y las tareas ponen al día sus fechas, que no estaban calculadas.
      const fechas = { fprevcierre: "2099-02-10T00:00:00", cerrada: "No" };
      expect(await una("tbnoconformidadesauditoria", borrada.id)).toEqual({
        ...nc,
        ...(que.startsWith("el alta") && fechas),
      });
    },
  );

  it.each(ESCRITURAS)(
    "%s, si no requiere acciones: las que tiene se ven, sin cambiarlas",
    async (...c) => {
      const [que, escribir] = c;
      const ids = await conTodo({ requiereaccioncorrectiva: "No" });
      if (SIN_ACCIONES.includes(que)) expect((await escribir(ids)).estado).toBeLessThan(300);
      else {
        await seRechaza(() => escribir(ids, { confirma: "borrada" }), 409, {
          error:
            "No requiere acciones correctivas: no se pueden añadir ni cambiar. Se cambia en «General».",
        });
      }
      expect((await ficha(ids.id)).acciones).toMatchObject([{ tareas: [{ id: ids.tarea }] }]);
      // Además borrada, solo se le puede añadir un documento a ella.
      const ambas = await conTodo({ requiereaccioncorrectiva: "No", borrado: -1 });
      const antes = await todo();
      const { estado } = await escribir(ambas, { confirma: "borrada" });
      expect(estado).toBe(que === "un documento de la NC" ? 201 : 409);
      if (estado === 409) expect(await todo()).toEqual(antes);
    },
  );

  it.each(ESCRITURAS)(
    "%s: firma quien actúa de verdad, en el histórico de auditorías",
    async (...c) => {
      const [, escribir] = c;
      const ids = await conTodo();
      const [antes, deProyecto] = [await filas("tblogauditoria"), await filas("tblog")];
      const actor = { actor_id_lanzadera: "4", actor_nombre: "Persona Prueba04", modo: "actuar" };
      expect((await escribir(ids, { suplantacion: actor })).estado).toBeLessThan(300);
      const nuevas = (await filas("tblogauditoria")).slice(antes.length);
      expect(nuevas).toMatchObject([{ usuario: "prueba04" }]);
      expect(await filas("tblog")).toEqual(deProyecto);
    },
  );
});
