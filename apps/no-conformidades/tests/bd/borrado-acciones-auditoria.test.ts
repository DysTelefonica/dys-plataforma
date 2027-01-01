import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, relative } from "node:path";
import { Readable } from "node:stream";
import { ErrorAlmacenAnexos, type PuertoAlmacenAnexos } from "@dys/almacen-ficheros";
import { createLogger } from "@dys/registro";
import Fastify, { type FastifyInstance, type InjectOptions } from "fastify";
import { type Kysely, sql, type Transaction } from "kysely";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "../../src/server/app.js";
import { loadConfig } from "../../src/server/config.js";
import { createDb, type Database } from "../../src/server/db.js";
import { registrarEscrituraNcAuditoria } from "../../src/server/escritura-nc-auditoria.js";
import { abrirCarpeta } from "../../src/server/fichero-proyecto.js";
import type { Identidad } from "../../src/server/identidad.js";
import { sembrar } from "../../src/server/seed-datos.js";
import type { AccionAuditoriaBorrada } from "../../src/shared/escritura-nc-auditoria.js";
import type { FichaNcAuditoria } from "../../src/shared/ficha-auditoria.js";
import { CABECERA_PASE, type Claves, crearClaves, firmarPase, formulario } from "../ayudas.js";
import { enOrden } from "./orden.js";
import { type BdTemporal, crearBd } from "./pg.js";

/*
 * Borrar una acción o una tarea de una NC de auditoría, y lo que pasa con los ficheros de los documentos que se conservan.
 * Lo que hace el código igual en las de proyecto se prueba entero en borrado-acciones-proyecto. Al final, los ficheros de
 * la que cambia de número al cambiar de tipo, que también cambian de carpeta.
 */

type Fila = Record<string, unknown>;
type Quien = { sub?: string; permiso?: string; confirma?: string };
type Que = "tareas" | "acciones";
type Id = number | string;
type Ids = { id: Id; accion: Id; tarea: Id };
const TECNICO = { sub: "1", permiso: "EsUsuarioTecnico" };
const FECHA_Y_HORA = expect.stringMatching(/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d$/);

const logger = createLogger({ serviceName: "prueba", environment: "test", enabled: false });
let bd: BdTemporal;
let db: Kysely<Database>;
let claves: Claves;
let raiz: string;
let app: FastifyInstance;
const crearApp = (carpeta?: string) =>
  buildApp(
    loadConfig({ LANZADERA_JWKS: JSON.stringify(claves.jwks), ANEXOS_AUDITORIAS_FS_RAIZ: carpeta }),
    { logger, db: createDb<Database>(bd.url, logger) },
  );
beforeAll(async () => {
  bd = await crearBd(true);
  await sembrar(bd.db, "2026-03-15");
  db = bd.db.withTables<Database>();
  claves = await crearClaves();
  raiz = await mkdtemp(join(tmpdir(), "nc-borrado-auditoria-"));
  app = await crearApp(raiz);
});
afterAll(async () => {
  await app?.close();
  await bd?.cerrar();
  if (raiz) await rm(raiz, { recursive: true });
});

const RAIZ = "/api/nc-auditoria";
const cabeceras = async ({ sub = "3", permiso = "EsUsuarioCalidad", confirma }: Quien = {}) => ({
  [CABECERA_PASE]: await firmarPase(claves, { [permiso]: true }, { sub }),
  "sec-fetch-site": "same-origin",
  ...(confirma && { "x-confirmar-cambio": confirma }),
});
const llamar = async (
  method: "GET" | "PUT" | "DELETE",
  url: string,
  payload?: object,
  quien?: Quien,
  en = app,
) => {
  const headers = await cabeceras(quien);
  const res = await en.inject({ method, url, headers, ...(payload && { payload }) });
  return { estado: res.statusCode, cuerpo: res.json() };
};
const anadirATarea = async (nc: Id, tarea: Id, titulo: string, quien?: Quien) => {
  const campos = { titulo, fichero: new File(["nuevo"], "Informe.pdf") };
  const { headers, payload } = await formulario(campos);
  const res = await app.inject({
    method: "POST",
    url: `${RAIZ}/${nc}/tareas/${tarea}/documentos`,
    headers: { ...(await cabeceras(quien)), ...headers },
    payload,
  });
  return { estado: res.statusCode, cuerpo: res.json() };
};
const ficha = async (nc: Id): Promise<FichaNcAuditoria> =>
  (await llamar("GET", `${RAIZ}/${nc}`)).cuerpo;

const ACCION = { accion: "Acción", responsable: "Persona Prueba03", notas: "Nota" };
const TAREA = {
  tarea: "Tarea",
  inicio: "2026-02-03",
  finPrevisto: "2099-02-10",
  finReal: "",
  responsable: "Persona Prueba03",
  notas: "Nota",
};
const HUELLA = `0-${"0".repeat(64)}`;
const rutaDe = (que: Que, { id, accion, tarea }: Ids) =>
  `${RAIZ}/${id}/${que}/${que === "tareas" ? tarea : accion}`;
const edicion = async (que: Que, ids: Ids) =>
  (await llamar("GET", `${rutaDe(que, ids)}/edicion`)).cuerpo;
/** Lo que da `/edicion`, como hay que mandarlo; si no se puede leer, uno cualquiera que vale. */
const baseDe = async (que: Que, ids: Ids) => {
  const { valores = que === "tareas" ? TAREA : ACCION, huella = HUELLA } = await edicion(que, ids);
  return { ...valores, huella };
};
/** Sin `base`, la de ahora. */
const borrar = async (que: Que, ids: Ids, base?: object, quien?: Quien, en = app) =>
  llamar("DELETE", rutaDe(que, ids), { base: base ?? (await baseDe(que, ids)) }, quien, en);

const insertar = async (tabla: string, clave: string, fila: Fila): Promise<number> => {
  const nueva = await db
    .withTables<Record<string, Fila>>()
    .insertInto(`noconformidades_legacy.${tabla}`)
    .values(fila)
    .returning(clave)
    .executeTakeFirstOrThrow();
  return Number(nueva[clave]);
};
const cambiar = (tabla: string, clave: string, id: number, con: Fila) =>
  db
    .withTables<Record<string, Fila>>()
    .updateTable(`noconformidades_legacy.${tabla}`)
    .set(con)
    .where(clave, "=", id)
    .execute();
/** Cada auditoría, en un año suyo: así tiene también su carpeta. */
let anio = 2030;
const nuevaNc = async (cambios: Fila = {}) => {
  const suyo = anio++;
  const auditoria = await insertar("tbauditorias", "idauditoria", {
    tipo: "Interna",
    fechainicio: `${suyo}-02-01`,
    fechafin: `${suyo}-02-02`,
  });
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
  return { id, auditoria, anio: suyo, carpeta: `${suyo}_Interna` };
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
/** Empezada y sin terminar, con lo que dice `TAREA`. */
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
const TERMINADA = {
  accionrealizada: "Terminada",
  fechainicio: "2026-02-01",
  fechafinprevista: "2026-02-10",
  fechafinreal: "2026-02-12",
  estado: "FINALIZADA",
};
const FIN = { previsto: "2026-02-10T00:00:00", real: "2026-02-12T00:00:00" };
const nuevaReplanificacion = (nc: number, tarea: number, motivo: string) =>
  insertar("tbreplanificacionesauditoria", "idreplanificacion", {
    idnoconformidad: nc,
    idaccionrealizada: tarea,
    fechareprogramacion: "2026-02-20",
    fechaprevistaalinicio: "2026-03-01",
    fechaprevistareplanificada: "2099-02-10",
    observaciones: motivo,
  });
/** Un documento como los que deja el Access; con `carpeta`, también su fichero, que lleva su propia ruta. */
const nuevoDocumento = async (fila: Fila & { nombreanexo?: string }, carpeta?: string) => {
  if (carpeta !== undefined) {
    const ruta = `${carpeta}/${fila.nombreanexo}`;
    await mkdir(join(raiz, carpeta), { recursive: true });
    await writeFile(join(raiz, ruta), ruta);
  }
  return insertar("tbdocumentosauditorias", "iddocumento", { documento: "Antiguo", ...fila });
};
/** Una NC con una acción y una tarea sin terminar. */
const conTarea = async (enNc: Fila = {}) => {
  const nc = await nuevaNc(enNc);
  const accion = await nuevaAccion(nc.id);
  const tarea = await nuevaTarea(accion);
  return { ...nc, accion, tarea, deNc: `${nc.carpeta}/NC01`, deTarea: `${nc.carpeta}/NC01/AR01` };
};
/** Y en la tarea, una replanificación y los documentos «Uno» y «Dos», con sus ficheros. */
const conDocumentos = async (enNc: Fila = {}) => {
  const nc = await conTarea(enNc);
  const { tarea: idaccionrealizada, deTarea } = nc;
  await nuevaReplanificacion(nc.id, idaccionrealizada, "Motivo");
  const [una, otra] = [
    { idaccionrealizada, documento: "Uno", nombreanexo: "AR01_01.pdf" },
    { idaccionrealizada, documento: "Dos", nombreanexo: "AR01_02.pdf" },
  ];
  return {
    ...nc,
    uno: await nuevoDocumento(una, deTarea),
    dos: await nuevoDocumento(otra, deTarea),
  };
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
const documento = (id: number) => una("tbdocumentosauditorias", id);
/** Los ficheros, con lo que llevan; sin temporales ni restos. */
const enCarpeta = async (): Promise<Record<string, string>> => {
  const entradas = await readdir(raiz, { recursive: true, withFileTypes: true });
  const rutas = entradas.filter((e) => e.isFile()).map((e) => join(e.parentPath, e.name));
  return Object.fromEntries(
    await Promise.all(
      rutas.map(async (ruta) => [
        relative(raiz, ruta).replaceAll("\\", "/"),
        await readFile(ruta, "utf8"),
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
/** De la base solo cambian esas filas, por su clave; las nulas ya no están. El histórico, aparte. */
const soloCambia = async (antes: Todo, cambios: { [T in Tabla]?: Record<number, Fila | null> }) => {
  const { tablas } = await todo();
  for (const tabla of NOMBRES) {
    if (tabla === "tblogauditoria") continue;
    const esperadas = antes.tablas[tabla].flatMap((f) => {
      const con = cambios[tabla]?.[Number(f[TABLAS[tabla]])];
      return con === null ? [] : [{ ...f, ...con }];
    });
    expect(tablas[tabla], tabla).toEqual(esperadas);
  }
};
/** Lo que había en la carpeta, con esos ficheros en otro sitio. */
const movidos = ({ carpeta }: Todo, cambios: Record<string, string>) =>
  Object.fromEntries(Object.entries(carpeta).map(([ruta, c]) => [cambios[ruta] ?? ruta, c]));
/** Lo anotado después de `antes`, en orden. */
const anotado = async (antes: Todo) =>
  (await filas("tblogauditoria")).slice(antes.tablas.tblogauditoria.length);

/** Lo rechaza con esa respuesta y no queda nada escrito, tampoco en la carpeta. */
const seRechaza = async (peticion: () => ReturnType<typeof llamar>, estado: number, c: object) => {
  const antes = await todo();
  expect(await peticion()).toEqual({ estado, cuerpo: c });
  expect(await todo()).toEqual(antes);
};
const NO_EXISTE = { error: "No existe o ya no está." };
const SIN_ALMACEN = { error: "Los documentos no están disponibles en esta instalación." };
const NO_COPIADO = {
  error:
    "No se ha podido copiar un fichero a la carpeta de la no conformidad. No se ha borrado nada.",
};
const sinFichero = (titulos: string) =>
  `Estos documentos se conservan, pero no se ha encontrado su fichero en la carpeta de anexos: ${titulos}.`;
const noQuitado = (titulos: string) =>
  `El fichero de estos documentos se ha copiado a la carpeta de la no conformidad, pero no se ha podido quitar de la de su tarea: ${titulos}.`;

/** Lo mismo que daría `/edicion`; en el 409 de una acción, con cada tarea entera. */
const ahoraDe = async (que: Que, ids: Ids) => {
  const suya = await edicion(que, ids);
  if (que === "tareas") return suya;
  const tareas: object[] = [];
  for (const id of suya.tareas) {
    tareas.push({ id, ...(await edicion("tareas", { ...ids, tarea: id })) });
  }
  return { ...suya, tareas };
};
const cambiada = async (que: Que, ids: Ids, quien: string | null) => ({
  error: `No se ha grabado: ${quien ?? "otra persona"} ha cambiado ${que === "tareas" ? "esta tarea" : "esta acción"}.`,
  codigo: "cambiada",
  quien,
  cuando: quien && FECHA_Y_HORA,
  ...(await ahoraDe(que, ids)),
});

const bloquearNc = (id: number) => (trx: Transaction<Database>) =>
  sql`SELECT 1 FROM noconformidades_legacy.tbnoconformidadesauditoria
    WHERE id = ${id} FOR UPDATE`.execute(trx);
const bloquearAuditoria = (id: number) => (trx: Transaction<Database>) =>
  sql`SELECT 1 FROM noconformidades_legacy.tbauditorias
    WHERE idauditoria = ${id} FOR NO KEY UPDATE`.execute(trx);

/** Hace eso al confirmar cada transacción que cambia un documento. */
const alConfirmar = async (cuerpo: string, hacer: () => Promise<unknown>) => {
  await sql
    .raw(`CREATE FUNCTION public.al_confirmar() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
      ${cuerpo} RETURN NULL; END $$`)
    .execute(db);
  await sql`CREATE CONSTRAINT TRIGGER al_confirmar AFTER UPDATE
    ON noconformidades_legacy.tbdocumentosauditorias DEFERRABLE INITIALLY DEFERRED
    FOR EACH ROW EXECUTE FUNCTION public.al_confirmar()`.execute(db);
  try {
    await hacer();
  } finally {
    await sql`DROP FUNCTION public.al_confirmar() CASCADE`.execute(db);
  }
};

type Trampas = (almacen: PuertoAlmacenAnexos) => Partial<PuertoAlmacenAnexos>;
/** Lo pide Calidad con una carpeta que falla en eso; da también lo que se registra. */
const pedirCon = async (peticion: InjectOptions, trampas: Trampas) => {
  const carpeta = abrirCarpeta(raiz, 1024);
  if (!carpeta) throw new Error("Falta la carpeta");
  const almacen = { ...carpeta.almacen, ...trampas(carpeta.almacen) };
  const registro: string[] = [];
  const stream = { write: (linea: string) => registro.push(JSON.parse(linea).msg) };
  const otra = Fastify({ logger: { level: "error", stream } });
  otra.addHook("onRequest", async (request) => {
    request.identidad = { usuarioId: "3", rol: "calidad" } as Identidad;
  });
  registrarEscrituraNcAuditoria(otra, db, { ...carpeta, almacen });
  const res = await otra.inject(peticion);
  await otra.close();
  return { estado: res.statusCode, cuerpo: res.json(), registro };
};
const borrarCon = async (que: Que, ids: Ids, trampas: Trampas) => {
  const payload = { base: await baseDe(que, ids) };
  return pedirCon({ method: "DELETE", url: rutaDe(que, ids), payload }, trampas);
};

describe("borrar una tarea", () => {
  it("se va con sus replanificaciones; sus documentos y sus ficheros pasan a la NC, que se cierra, y no toca nada más", async () => {
    const { id, carpeta } = await nuevaNc();
    const accion = await nuevaAccion(id);
    await nuevaTarea(accion, TERMINADA);
    const tarea = await nuevaTarea(accion, { naccion: 2 });
    const primera = await nuevaReplanificacion(id, tarea, "Uno");
    const segunda = await nuevaReplanificacion(id, tarea, "Dos");
    const [deNc, deTarea] = [`${carpeta}/NC01`, `${carpeta}/NC01/AR02`];
    const suyo = { idaccionrealizada: tarea };
    await nuevoDocumento(
      { idnoconformidad: id, documento: "Acta", nombreanexo: "NC01_01.pdf" },
      deNc,
    );
    const acta = await nuevoDocumento(
      { ...suyo, documento: "Acta", nombreanexo: "AR02_01.PDF" },
      deTarea,
    );
    const informe = await nuevoDocumento(
      { ...suyo, documento: "Informe", nombreanexo: "AR02_02.docx" },
      deTarea,
    );
    // Otra NC con lo mismo.
    const ajena = await conDocumentos();

    const antes = await todo();
    const borrada: AccionAuditoriaBorrada = {
      id,
      numero: "1",
      tipo: "NC",
      estadoAntes: "REGISTRADA",
      estado: "Cerrada",
      aviso: null,
    };
    expect(await borrar("tareas", { id, accion, tarea })).toEqual({ estado: 200, cuerpo: borrada });
    const deLaNc = { idnoconformidad: id, idaccionrealizada: null };
    await soloCambia(antes, {
      tbnoconformidadesauditoria: {
        [id]: { estado: "Cerrada", fprevcierre: FIN.previsto, fechacierre: FIN.real },
      },
      tbncauditoriaaccioncorrectivas: {
        [accion]: {
          estado: "FINALIZADA",
          fechainicialminima: "2026-02-01T00:00:00",
          fechafinprevistaultima: FIN.previsto,
          fechafinalultima: FIN.real,
        },
      },
      tbncauditoriaaccionesrealizadas: { [tarea]: null },
      tbreplanificacionesauditoria: { [primera]: null, [segunda]: null },
      tbdocumentosauditorias: {
        [acta]: {
          ...deLaNc,
          documento: "Acta (tarea 1.2)",
          nombreanexo: `NC01_w${acta}.PDF`,
        },
        [informe]: { ...deLaNc, nombreanexo: `NC01_w${informe}.docx` },
      },
    });
    expect(await enCarpeta()).toEqual(
      movidos(antes, {
        [`${deTarea}/AR02_01.PDF`]: `${deNc}/NC01_w${acta}.PDF`,
        [`${deTarea}/AR02_02.docx`]: `${deNc}/NC01_w${informe}.docx`,
      }),
    );
    expect(await documento(ajena.uno)).toMatchObject({ idaccionrealizada: ajena.tarea });

    const lineas = [
      "Eliminación de Acción Realizada",
      `IDAccionRealizada:${tarea}`,
      `IDAccionCorrectiva:${accion}`,
      "NAccion:2",
      "AccionRealizada:Tarea",
      "FechaAccionRealizada:01/02/2026 10:20:30",
      "FechaInicio:03/02/2026",
      "FechaFinPrevista:10/02/2099",
      "FechaFinReal:NULL",
      "ESTADO:ACTIVA",
      "Notas:Nota",
      "Responsable:Persona Prueba03",
      ...["Uno", "Dos"].flatMap((motivo) => [
        "Eliminación de Replanificación",
        "FechaPrevistaAlInicio:01/03/2026",
        "FechaPrevistaReplanificada:10/02/2099",
        `Observaciones:${motivo}`,
      ]),
      "Documento conservado:Acta|Título nuevo:Acta (tarea 1.2)",
      "Documento conservado:Informe",
    ];
    const fila = {
      idlog: expect.any(Number),
      usuario: "prueba03",
      fecha: FECHA_Y_HORA,
      titulo: "Eliminación de Acción Realizada",
      linea: ["", ...lineas].join("\r\n"),
    };
    expect(await anotado(antes)).toEqual([
      { ...fila, idnc: null, idac: null, idar: tarea },
      { ...fila, idnc: id, idac: null, idar: null },
    ]);

    // Quien abre la NC los ve en ella y los descarga. La tabla no puede recordar que eran de una tarea eliminada.
    const { documentos } = await ficha(id);
    expect(documentos.slice(1)).toStrictEqual([
      { id: acta, titulo: "Acta (tarea 1.2)", archivo: `NC01_w${acta}.PDF` },
      { id: informe, titulo: "Informe", archivo: `NC01_w${informe}.docx` },
    ]);
    const descarga = await app.inject({
      url: `${RAIZ}/documentos/${acta}`,
      headers: await cabeceras(),
    });
    expect([descarga.statusCode, descarga.body]).toEqual([200, `${deTarea}/AR02_01.PDF`]);
  });

  it("los números de las demás no cambian, y sin tareas la acción se queda sin fechas", async () => {
    const ids = await conTarea();
    const otra = await nuevaTarea(ids.accion, { ...TERMINADA, naccion: 2 });
    expect((await borrar("tareas", ids)).estado).toBe(200);
    expect(await una("tbncauditoriaaccionesrealizadas", otra)).toMatchObject({ naccion: 2 });
    expect((await borrar("tareas", { ...ids, tarea: otra })).cuerpo).toMatchObject({
      estadoAntes: "Cerrada",
      estado: "ACSSINTAREAS",
    });
    expect(await una("tbncauditoriaaccioncorrectivas", ids.accion)).toMatchObject({
      estado: "SINACCIONES",
      fechainicialminima: null,
      fechafinprevistaultima: null,
      fechafinalultima: null,
    });
  });
});

describe("borrar una acción", () => {
  it("se va con sus tareas y sus replanificaciones; los documentos y los ficheros pasan a la NC, y no toca nada más", async () => {
    const { id, carpeta } = await nuevaNc();
    const accion = await nuevaAccion(id, { naccion: 3 });
    await nuevaTarea(await nuevaAccion(id, { naccion: 5, accioncorrectiva: "Otra" }), TERMINADA);
    const suyas: { tarea: number; replanificacion: number; suyo: number; de: string }[] = [];
    for (const naccion of [1, 4]) {
      const tarea = await nuevaTarea(accion, { naccion });
      const de = `${carpeta}/NC01/AR0${naccion}`;
      const fila = { idaccionrealizada: tarea, documento: "Acta", nombreanexo: "Acta.pdf" };
      suyas.push({
        tarea,
        replanificacion: await nuevaReplanificacion(id, tarea, `Motivo ${naccion}`),
        suyo: await nuevoDocumento(fila, de),
        de,
      });
    }
    const [a, b] = suyas;
    if (!a || !b) throw new Error("Faltan las tareas");

    const antes = await todo();
    expect(await borrar("acciones", { id, accion, tarea: a.tarea })).toEqual({
      estado: 200,
      cuerpo: {
        id,
        numero: "1",
        tipo: "NC",
        estadoAntes: "REGISTRADA",
        estado: "Cerrada",
        aviso: null,
      },
    });
    const enNc = (suyo: number, titulo: string) => ({
      idnoconformidad: id,
      idaccionrealizada: null,
      documento: titulo,
      nombreanexo: `NC01_w${suyo}.pdf`,
    });
    await soloCambia(antes, {
      tbnoconformidadesauditoria: {
        [id]: { estado: "Cerrada", fprevcierre: FIN.previsto, fechacierre: FIN.real },
      },
      tbncauditoriaaccioncorrectivas: { [accion]: null },
      tbncauditoriaaccionesrealizadas: { [a.tarea]: null, [b.tarea]: null },
      tbreplanificacionesauditoria: { [a.replanificacion]: null, [b.replanificacion]: null },
      tbdocumentosauditorias: {
        [a.suyo]: enNc(a.suyo, "Acta (tarea 3.1)"),
        [b.suyo]: enNc(b.suyo, "Acta (tarea 3.4)"),
      },
    });
    expect(await enCarpeta()).toEqual(
      movidos(antes, {
        [`${a.de}/Acta.pdf`]: `${carpeta}/NC01/NC01_w${a.suyo}.pdf`,
        [`${b.de}/Acta.pdf`]: `${carpeta}/NC01/NC01_w${b.suyo}.pdf`,
      }),
    );

    const deTarea = (tarea: number, naccion: number) => [
      "Eliminación de Acción Realizada",
      `IDAccionRealizada:${tarea}`,
      `IDAccionCorrectiva:${accion}`,
      `NAccion:${naccion}`,
      "AccionRealizada:Tarea",
      "FechaAccionRealizada:01/02/2026 10:20:30",
      "FechaInicio:03/02/2026",
      "FechaFinPrevista:10/02/2099",
      "FechaFinReal:NULL",
      "ESTADO:ACTIVA",
      "Notas:Nota",
      "Responsable:Persona Prueba03",
      "Eliminación de Replanificación",
      "FechaPrevistaAlInicio:01/03/2026",
      "FechaPrevistaReplanificada:10/02/2099",
      `Observaciones:Motivo ${naccion}`,
      `Documento conservado:Acta|Título nuevo:Acta (tarea 3.${naccion})`,
    ];
    const linea = [
      "",
      "Eliminación de Acción Correctiva",
      `IDAccionCorrectiva:${accion}`,
      `ID:${id}`,
      "NAccion:3",
      "AccionCorrectiva:Acción",
      "FechaAccionCorrectiva:NULL",
      "ESTADO:SINACCIONES",
      "FechaInicialMinima:NULL",
      "FechaFinalUltima:NULL",
      "Notas:Nota",
      "Responsable:Persona Prueba03",
      "FechaFinPrevistaUltima:NULL",
      ...deTarea(a.tarea, 1),
      ...deTarea(b.tarea, 4),
    ].join("\r\n");
    const titulo = "Eliminación de Acción Correctiva";
    expect(await anotado(antes)).toMatchObject([
      { idnc: null, idac: accion, idar: null, usuario: "prueba03", titulo, linea },
      { idnc: id, idac: null, idar: null, usuario: "prueba03", titulo, linea },
    ]);
  });

  it("borrar la última deja la NC registrada", async () => {
    const ids = await conDocumentos();
    expect(await borrar("acciones", ids)).toMatchObject({
      estado: 200,
      cuerpo: { estado: "REGISTRADA", aviso: null },
    });
    expect(await una("tbnoconformidadesauditoria", ids.id)).toMatchObject({
      cerrada: "Sí",
      fprevcierre: null,
      fechacierre: null,
    });
  });
});

describe.each<[caso: string, que: Que, titulo: string]>([
  ["una tarea", "tareas", "Eliminación de Acción Realizada"],
  ["una acción", "acciones", "Eliminación de Acción Correctiva"],
])("al borrar %s", (_caso, que, titulo) => {
  it("403 a un técnico, 404 si no existe o es de otra NC, 400 sin su base y, si la NC está borrada, 409 sin confirmarlo", async () => {
    const ids = await conDocumentos();
    const error = "Solo Calidad y los administradores pueden hacer cambios en No Conformidades.";
    await seRechaza(() => borrar(que, ids, undefined, TECNICO), 403, { error });
    // Antes que nada: también sin cuerpo.
    await seRechaza(() => llamar("DELETE", rutaDe(que, ids), undefined, TECNICO), 403, { error });
    await seRechaza(() => borrar(que, { ...ids, id: 999_999 }), 404, NO_EXISTE);
    const ninguna = { ...ids, accion: 999_999, tarea: 999_999 };
    await seRechaza(() => borrar(que, ninguna), 404, NO_EXISTE);
    const { id } = await conTarea();
    await seRechaza(() => borrar(que, { ...ids, id }), 404, NO_EXISTE);
    await seRechaza(() => borrar(que, { ...ids, id: "x" }), 400, {
      error: "Identificador no válido.",
    });
    const noVale = { error: "La petición no es válida.", campos: {} };
    const base = await baseDe(que, ids);
    await seRechaza(() => borrar(que, ids, { ...base, huella: undefined }), 400, noVale);
    await seRechaza(() => borrar(que, ids, { huella: base.huella }), 400, noVale);
    await seRechaza(() => llamar("DELETE", rutaDe(que, ids)), 400, noVale);
    const borrada = await conDocumentos({ borrado: -1 });
    await seRechaza(() => borrar(que, borrada), 409, {
      error: "Esta no conformidad está borrada. El cambio se guarda y seguirá borrada.",
      codigo: "sin-confirmar",
      confirmar: "borrada",
    });
    const hecho = await borrar(que, borrada, undefined, { confirma: "borrada" });
    expect(hecho).toMatchObject({ estado: 200, cuerpo: { estado: "BORRADA" } });
    const cerrada = await conDocumentos({ requiereaccioncorrectiva: "No" });
    await seRechaza(() => borrar(que, cerrada), 409, {
      error:
        "No requiere acciones correctivas: no se pueden añadir ni cambiar. Se cambia en «General».",
    });
  });

  it("si desde que se leyó cambia algo de lo que se borra, 409 con lo de ahora y no se toca ningún fichero", async () => {
    const enTarea = (con: Fila) => (ids: { tarea: number }) =>
      cambiar("tbncauditoriaaccionesrealizadas", "idaccionrealizada", ids.tarea, con);
    const enUno = (con: Fila) => (ids: { uno: number }) =>
      cambiar("tbdocumentosauditorias", "iddocumento", ids.uno, con);
    const cambios: ((ids: Awaited<ReturnType<typeof conDocumentos>>) => Promise<unknown>)[] = [
      enTarea({ notas: "Otra" }),
      enTarea({ fechaaccionrealizada: "2026-02-01T10:20:31" }),
      enUno({ documento: "Otro" }),
      enUno({ nombreanexo: "AR01_02.pdf" }),
      ({ tarea }) => nuevoDocumento({ idaccionrealizada: tarea }),
      ({ id, tarea }) => nuevaReplanificacion(id, tarea, "Otra"),
      ...(que === "acciones"
        ? [
            ({ accion }: { accion: number }) => nuevaTarea(accion, { naccion: 2 }),
            ({ accion }: { accion: number }) =>
              cambiar("tbncauditoriaaccioncorrectivas", "idaccioncorrectiva", accion, {
                naccion: 9,
              }),
          ]
        : []),
    ];
    for (const hacer of cambios) {
      const ids = await conDocumentos();
      const { huella } = await baseDe(que, ids);
      await hacer(ids);
      // También con los valores de ahora: lo dice la huella.
      const base = { ...(await baseDe(que, ids)), huella };
      await seRechaza(() => borrar(que, ids, base), 409, await cambiada(que, ids, null));
    }
  });

  it("lo que se recalcula solo no cuenta, ni lo que se anota en el histórico de proyecto", async () => {
    const ids = await conDocumentos();
    const base = await baseDe(que, ids);
    await cambiar("tbncauditoriaaccionesrealizadas", "idaccionrealizada", ids.tarea, {
      estado: "PTEREPLANIFICAR",
    });
    await cambiar("tbncauditoriaaccioncorrectivas", "idaccioncorrectiva", ids.accion, {
      estado: "PTEREPLANIFICAR",
      fechafinalultima: "2026-02-12",
    });
    await insertar("tblog", "idlog", { idar: ids.tarea, usuario: "prueba01", fecha: "2099-01-01" });
    expect((await borrar(que, ids, base)).estado).toBe(200);
  });

  it("a) si ya hay un fichero con el nombre que le toca, no lo sustituye: elige otro", async () => {
    const ids = await conDocumentos();
    await writeFile(join(raiz, ids.deNc, `NC01_w${ids.uno}.pdf`), "de antes");
    const antes = await todo();
    expect(await borrar(que, ids)).toMatchObject({ estado: 200, cuerpo: { aviso: null } });
    expect(await documento(ids.uno)).toMatchObject({ nombreanexo: `NC01_w${ids.uno}_2.pdf` });
    expect(await enCarpeta()).toEqual(
      movidos(antes, {
        [`${ids.deTarea}/AR01_01.pdf`]: `${ids.deNc}/NC01_w${ids.uno}_2.pdf`,
        [`${ids.deTarea}/AR01_02.pdf`]: `${ids.deNc}/NC01_w${ids.dos}.pdf`,
      }),
    );
  });

  it.each<[string, (a: PuertoAlmacenAnexos, clave: string) => Promise<{ bytes: number }>]>([
    [
      "no se puede copiar",
      () => Promise.reject(new ErrorAlmacenAnexos("error-escritura", "Disco lleno")),
    ],
    ["no llega entero", (a, clave) => a.guardar(clave, Readable.from(["cortado"]))],
  ])(
    "b) si el segundo fichero %s, no se borra nada y se quita la copia del primero",
    async (_caso, falla) => {
      const ids = await conDocumentos();
      const antes = await todo();
      let copias = 0;
      const { registro, ...respuesta } = await borrarCon(que, ids, (almacen) => ({
        guardar: async (clave, contenido) => {
          copias++;
          return copias === 1 ? almacen.guardar(clave, contenido) : falla(almacen, clave);
        },
      }));
      expect(respuesta).toEqual({ estado: 502, cuerpo: NO_COPIADO });
      expect([copias, registro]).toEqual([2, ["Document file could not be written"]]);
      expect(await todo()).toEqual(antes);
    },
  );

  it("c) si falla la última fila del histórico, no queda nada hecho, tampoco las copias", async () => {
    const ids = await conDocumentos();
    const antes = await todo();
    await sql`ALTER TABLE noconformidades_legacy.tblogauditoria ADD CONSTRAINT falla
      CHECK (idnc IS NULL OR titulo <> ${sql.lit(titulo)}) NOT VALID`.execute(db);
    try {
      expect((await borrar(que, ids)).estado).toBe(500);
    } finally {
      await sql`ALTER TABLE noconformidades_legacy.tblogauditoria DROP CONSTRAINT falla`.execute(
        db,
      );
    }
    expect(await todo()).toEqual(antes);
  });

  it("c) si falla al confirmar, igual", async () => {
    const ids = await conDocumentos();
    const antes = await todo();
    await alConfirmar("RAISE EXCEPTION 'falla al confirmar';", async () => {
      expect((await borrar(que, ids)).estado).toBe(500);
    });
    expect(await todo()).toEqual(antes);
  });

  it("d) si un original no se puede quitar, se queda, se registra y se dice", async () => {
    const ids = await conDocumentos();
    const antes = await todo();
    const { estado, cuerpo, registro } = await borrarCon(que, ids, (almacen) => ({
      borrar: async (clave) => {
        if (clave.endsWith("/AR01_01.pdf")) throw new Error("abierto por otro");
        await almacen.borrar(clave);
      },
    }));
    expect([estado, cuerpo.aviso]).toEqual([200, noQuitado("Uno")]);
    expect(registro).toEqual(["Moved document file could not be removed"]);
    const original = `${ids.deTarea}/AR01_01.pdf`;
    expect(await enCarpeta()).toEqual({
      ...movidos(antes, {
        [`${ids.deTarea}/AR01_02.pdf`]: `${ids.deNc}/NC01_w${ids.dos}.pdf`,
      }),
      [`${ids.deNc}/NC01_w${ids.uno}.pdf`]: original,
    });
    expect(await una("tbncauditoriaaccionesrealizadas", ids.tarea)).toBeUndefined();
  });

  it("d) si no se puede saber si lo usa otro, los originales se quedan y se dice", async () => {
    const ids = await conDocumentos();
    const antes = await enCarpeta();
    try {
      // Ya confirmado, falta una de las tablas donde se mira.
      await alConfirmar(
        "ALTER TABLE IF EXISTS noconformidades_legacy.tbncdocumentos RENAME TO apartada;",
        async () => {
          expect(await borrar(que, ids)).toMatchObject({
            estado: 200,
            cuerpo: { aviso: noQuitado("Uno, Dos") },
          });
        },
      );
    } finally {
      await sql`ALTER TABLE IF EXISTS noconformidades_legacy.apartada
        RENAME TO tbncdocumentos`.execute(db);
    }
    expect(await enCarpeta()).toMatchObject(antes);
    expect(await documento(ids.uno)).toMatchObject({ nombreanexo: `NC01_w${ids.uno}.pdf` });
  });

  it("e) si no se encuentra un fichero, su documento se conserva, lo demás sigue y se dice", async () => {
    const ids = await conDocumentos();
    await rm(join(raiz, ids.deTarea, "AR01_01.pdf"));
    // Sin nombre nunca tuvo fichero: no hay nada que decir.
    const vacio = await nuevoDocumento({ idaccionrealizada: ids.tarea, documento: "Vacío" });
    const antes = await todo();
    expect(await borrar(que, ids)).toMatchObject({
      estado: 200,
      cuerpo: { aviso: sinFichero("Uno") },
    });
    const deLaNc = { idnoconformidad: ids.id, idaccionrealizada: null };
    expect(await documento(ids.uno)).toMatchObject({ ...deLaNc, nombreanexo: "AR01_01.pdf" });
    expect(await documento(vacio)).toMatchObject({ ...deLaNc, nombreanexo: null });
    expect(await enCarpeta()).toEqual(
      movidos(antes, { [`${ids.deTarea}/AR01_02.pdf`]: `${ids.deNc}/NC01_w${ids.dos}.pdf` }),
    );
  });

  it("un original que usa la tarea del mismo número de otra acción se queda, también si lo guarda al confirmar", async () => {
    const ids = await conDocumentos();
    const otra = await nuevaTarea(
      await nuevaAccion(ids.id, { naccion: 2, accioncorrectiva: "Otra" }),
    );
    // Con otras mayúsculas es el mismo fichero.
    const suyo = await nuevoDocumento({ idaccionrealizada: otra, nombreanexo: "ar01_01.PDF" });
    const antes = await todo();
    await alConfirmar(
      `INSERT INTO noconformidades_legacy.tbdocumentosauditorias
        (idaccionrealizada, documento, nombreanexo) VALUES (${otra}, 'Del Access', 'AR01_02.pdf');`,
      async () => {
        expect(await borrar(que, ids)).toMatchObject({ estado: 200, cuerpo: { aviso: null } });
      },
    );
    expect(await enCarpeta()).toEqual({
      ...antes.carpeta,
      [`${ids.deNc}/NC01_w${ids.uno}.pdf`]: `${ids.deTarea}/AR01_01.pdf`,
      [`${ids.deNc}/NC01_w${ids.dos}.pdf`]: `${ids.deTarea}/AR01_02.pdf`,
    });
    expect(await documento(suyo)).toEqual(
      antes.tablas.tbdocumentosauditorias.find((d) => d.iddocumento === suyo),
    );
  });

  it("si dos de sus documentos usan el mismo fichero, cada uno se lleva su copia y el original se quita", async () => {
    const ids = await conTarea();
    const fila = { idaccionrealizada: ids.tarea, nombreanexo: "AR01_01.pdf" };
    const uno = await nuevoDocumento({ ...fila, documento: "Uno" }, ids.deTarea);
    const dos = await nuevoDocumento({ ...fila, documento: "Dos" });
    const original = `${ids.deTarea}/AR01_01.pdf`;
    const { [original]: contenido, ...resto } = await enCarpeta();
    expect(await borrar(que, ids)).toMatchObject({ estado: 200, cuerpo: { aviso: null } });
    expect(await enCarpeta()).toEqual({
      ...resto,
      [`${ids.deNc}/NC01_w${uno}.pdf`]: contenido,
      [`${ids.deNc}/NC01_w${dos}.pdf`]: contenido,
    });
  });

  it("sin la carpeta, o sin montar, 503 si hay ficheros que pasar; si no los hay, se borra", async () => {
    for (const carpeta of [undefined, join(raiz, "no-montada")]) {
      const otra = await crearApp(carpeta);
      const conFicheros = await conDocumentos();
      const peticion = () => borrar(que, conFicheros, undefined, undefined, otra);
      await seRechaza(peticion, 503, SIN_ALMACEN);
      const sinFicheros = await conTarea();
      expect((await borrar(que, sinFicheros, undefined, undefined, otra)).estado).toBe(200);
      await otra.close();
    }
  });

  it("a la vez que se añade un documento a la tarea: o no se borra, o la tarea ya no está", async () => {
    const primera = await conDocumentos();
    const base = await baseDe(que, primera);
    const [anadido, rechazado] = await enOrden(db, bloquearAuditoria(primera.auditoria), [
      () => anadirATarea(primera.id, primera.tarea, "Nuevo", { sub: "4" }),
      () => borrar(que, primera, base),
    ]);
    expect(anadido?.estado).toBe(201);
    const cuerpo = await cambiada(que, primera, "Persona Prueba04");
    expect(rechazado).toEqual({ estado: 409, cuerpo });
    expect(Object.keys(await enCarpeta()).filter((r) => r.startsWith(primera.carpeta))).toEqual(
      expect.arrayContaining([
        `${primera.deTarea}/AR01_01.pdf`,
        `${primera.deTarea}/AR01_02.pdf`,
        `${primera.deTarea}/${anadido?.cuerpo.archivo}`,
      ]),
    );

    const segunda = await conDocumentos();
    const [borrada, tarde] = await enOrden(db, bloquearAuditoria(segunda.auditoria), [
      () => borrar(que, segunda),
      () => anadirATarea(segunda.id, segunda.tarea, "Nuevo", { sub: "4" }),
    ]);
    expect(borrada?.estado).toBe(200);
    expect(tarde).toEqual({ estado: 404, cuerpo: NO_EXISTE });
    const quedan = Object.keys(await enCarpeta()).filter((r) => r.startsWith(segunda.carpeta));
    expect(quedan.toSorted()).toEqual(
      [segunda.uno, segunda.dos].map((d) => `${segunda.deNc}/NC01_w${d}.pdf`).toSorted(),
    );
  });

  it("a la vez que se cambia el año de la auditoría: con documentos, sigue en su carpeta; sin ellos, las dos cosas", async () => {
    const cambiarAnio =
      ({ auditoria, anio: suyo }: { auditoria: number; anio: number }) =>
      () => {
        const base = { tipo: "Interna", fechaInicio: `${suyo}-02-01`, fechaFin: `${suyo}-02-02` };
        const nuevo = suyo - 100;
        const fechas = { fechaInicio: `${nuevo}-02-01`, fechaFin: `${nuevo}-02-02` };
        const cuerpo = { base, valores: { ...base, ...fechas } };
        return llamar("PUT", `/api/auditorias/${auditoria}`, cuerpo);
      };
    for (const [preparar, estadoDelCambio] of [
      [conDocumentos, 409],
      [conTarea, 200],
    ] as const) {
      const primera = await preparar();
      const antesDelCambio = await enOrden(db, bloquearAuditoria(primera.auditoria), [
        () => borrar(que, primera),
        cambiarAnio(primera),
      ]);
      expect(antesDelCambio.map((r) => r.estado)).toEqual([200, estadoDelCambio]);

      const segunda = await preparar();
      const despuesDelCambio = await enOrden(db, bloquearAuditoria(segunda.auditoria), [
        cambiarAnio(segunda),
        () => borrar(que, segunda),
      ]);
      expect(despuesDelCambio.map((r) => r.estado)).toEqual([estadoDelCambio, 200]);

      for (const { id, deNc } of [primera, segunda]) {
        const { documentos } = await ficha(id);
        const ficheros = await enCarpeta();
        for (const { archivo } of documentos)
          expect(ficheros).toHaveProperty([`${deNc}/${archivo}`]);
        expect(documentos).toHaveLength(estadoDelCambio === 409 ? 2 : 0);
      }
    }
  });
});

describe("borrar una tarea mientras otra persona da por conforme el control de eficacia", () => {
  /** Con una tarea terminada y otra, que es la que se borra. */
  const conControl = async (enTarea: Fila) => {
    const { id } = await nuevaNc({
      requierecontroleficacia: "Sí",
      controleficacia: "Control",
      fechaprevistacontroleficacia: "2099-06-01",
    });
    const accion = await nuevaAccion(id);
    await nuevaTarea(accion, TERMINADA);
    return { id, accion, tarea: await nuevaTarea(accion, { ...enTarea, naccion: 2 }) };
  };
  const darConforme = (id: number) => () => {
    const plan = { fechaPrevista: "2099-06-01", control: "Control" };
    const base = { ...plan, fecha: "", resultado: "", conforme: "" };
    const valores = { ...plan, fecha: "2026-03-01", resultado: "Resultado", conforme: "Sí" };
    return llamar("PUT", `${RAIZ}/${id}/control-eficacia`, { base, valores }, { sub: "4" });
  };
  const quedaCerrada = async ({ id, tarea }: { id: number; tarea: number }) => {
    expect(await una("tbncauditoriaaccionesrealizadas", tarea)).toBeUndefined();
    expect(await una("tbnoconformidadesauditoria", id)).toMatchObject({
      estado: "Cerrada",
      conformecontroleficacia: "Sí",
      fechacierre: FIN.real,
    });
  };

  it("si primero se borra la que quedaba sin terminar, después se puede dar por conforme", async () => {
    const ids = await conControl({});
    const [borrada, conforme] = await enOrden(db, bloquearNc(ids.id), [
      () => borrar("tareas", ids),
      darConforme(ids.id),
    ]);
    expect(borrada).toMatchObject({ estado: 200, cuerpo: { estado: "CERRADAPTECE" } });
    expect(conforme).toMatchObject({
      estado: 200,
      cuerpo: { estadoAntes: "CERRADAPTECE", estado: "Cerrada" },
    });
    await quedaCerrada(ids);
  });

  it("si primero se da por conforme, se borra y conserva el resultado", async () => {
    const ids = await conControl({ ...TERMINADA, accionrealizada: "Otra" });
    const [conforme, borrada] = await enOrden(db, bloquearNc(ids.id), [
      darConforme(ids.id),
      () => borrar("tareas", ids),
    ]);
    expect(conforme).toMatchObject({ estado: 200, cuerpo: { estado: "Cerrada" } });
    expect(borrada).toMatchObject({
      estado: 200,
      cuerpo: { estadoAntes: "Cerrada", estado: "Cerrada" },
    });
    await quedaCerrada(ids);
  });
});

describe("cambiar el tipo con otro número", () => {
  /** Con un documento suyo y dos de su tarea; el 1 de «OB» está ocupado. */
  const preparar = async () => {
    const ids = await conDocumentos();
    const deNc = { documento: "Acta", nombreanexo: "NC01_01.pdf" };
    const acta = await nuevoDocumento({ ...deNc, idnoconformidad: ids.id }, ids.deNc);
    const otra = await nuevaNc({ idauditoria: ids.auditoria, tipo: "OB" });
    // La otra usa el mismo fichero.
    await nuevoDocumento({ ...deNc, idnoconformidad: otra.id });
    const { valores: base } = (await llamar("GET", `${RAIZ}/${ids.id}/edicion`)).cuerpo;
    const cuerpo = { base, valores: { ...base, tipo: "OB" }, numero: "2" };
    const url = `${RAIZ}/${ids.id}`;
    const confirmar = (en = app) => llamar("PUT", url, cuerpo, {}, en);
    const confirmarCon = (trampas: Trampas) =>
      pedirCon({ method: "PUT", url, payload: cuerpo }, trampas);
    return { ...ids, acta, confirmar, confirmarCon };
  };

  it("sus ficheros y los de sus tareas pasan a la carpeta del número nuevo; el que usa otra, además, se queda", async () => {
    const { carpeta, deNc, deTarea, uno, dos, acta, accion, confirmar } = await preparar();
    // Una tarea antigua sin número: su fichero no se puede encontrar, ni antes ni después.
    const sinNumero = await nuevaTarea(accion, { naccion: null });
    await nuevoDocumento({ idaccionrealizada: sinNumero, nombreanexo: "Antiguo.pdf" });
    const antes = await todo();
    expect(await confirmar()).toMatchObject({
      estado: 200,
      cuerpo: { tipo: "OB", numero: "2", aviso: sinFichero("Antiguo") },
    });
    const nueva = `${carpeta}/NC02`;
    expect(await enCarpeta()).toEqual({
      ...movidos(antes, {
        [`${deTarea}/AR01_01.pdf`]: `${nueva}/AR01/AR01_w${uno}.pdf`,
        [`${deTarea}/AR01_02.pdf`]: `${nueva}/AR01/AR01_w${dos}.pdf`,
      }),
      [`${nueva}/NC02_w${acta}.pdf`]: `${deNc}/NC01_01.pdf`,
    });
    for (const [id, contenido] of [
      [acta, `${deNc}/NC01_01.pdf`],
      [uno, `${deTarea}/AR01_01.pdf`],
    ]) {
      const url = `${RAIZ}/documentos/${id}`;
      expect((await app.inject({ url, headers: await cabeceras() })).body).toBe(contenido);
    }
  });

  it("si falta un fichero y otro no se puede quitar de la carpeta de antes, se guarda y se dice", async () => {
    const { carpeta, deTarea, uno, dos, confirmarCon } = await preparar();
    await rm(join(raiz, deTarea, "AR01_01.pdf"));
    const { estado, cuerpo, registro } = await confirmarCon((almacen) => ({
      borrar: async (clave) => {
        if (clave.endsWith("/AR01_02.pdf")) throw new Error("abierto por otro");
        await almacen.borrar(clave);
      },
    }));
    const noQuitado =
      "El fichero de estos documentos se ha copiado a la carpeta del número nuevo, pero no se ha podido quitar de la del anterior: Dos.";
    expect([estado, cuerpo]).toMatchObject([
      200,
      { numero: "2", aviso: `${sinFichero("Uno")} ${noQuitado}` },
    ]);
    expect(registro).toEqual(["Moved document file could not be removed"]);
    expect(await documento(uno)).toMatchObject({ nombreanexo: "AR01_01.pdf" });
    const original = `${deTarea}/AR01_02.pdf`;
    expect(await enCarpeta()).toMatchObject({
      [original]: original,
      [`${carpeta}/NC02/AR01/AR01_w${dos}.pdf`]: original,
    });
  });

  it("si falla la segunda copia, 502, no se guarda nada y se quita la primera", async () => {
    const { confirmarCon } = await preparar();
    const antes = await todo();
    let copias = 0;
    const { registro, ...respuesta } = await confirmarCon((almacen) => ({
      guardar: async (clave, contenido) => {
        copias++;
        if (copias === 1) return almacen.guardar(clave, contenido);
        throw new ErrorAlmacenAnexos("error-escritura", "Disco lleno");
      },
    }));
    const error =
      "No se han podido pasar los documentos a la carpeta del número nuevo. No se ha guardado nada.";
    expect(respuesta).toEqual({ estado: 502, cuerpo: { error } });
    expect([copias, registro]).toEqual([2, ["Document file could not be written"]]);
    expect(await todo()).toEqual(antes);
  });

  it("si no se pueden mover, no se guarda nada", async () => {
    const { confirmar } = await preparar();
    const sinCarpeta = await crearApp(join(raiz, "no-montada"));
    await seRechaza(() => confirmar(sinCarpeta), 503, SIN_ALMACEN);
    await sinCarpeta.close();
    const antes = await todo();
    await alConfirmar("RAISE EXCEPTION 'falla al confirmar';", async () => {
      expect((await confirmar()).estado).toBe(500);
    });
    expect(await todo()).toEqual(antes);
  });
});
