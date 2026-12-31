import { mkdir, mkdtemp, readdir, readFile, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, relative } from "node:path";
import { createLogger } from "@dys/registro";
import type { FastifyInstance } from "fastify";
import { type Kysely, sql, type Transaction } from "kysely";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { buildApp } from "../../src/server/app.js";
import { loadConfig } from "../../src/server/config.js";
import { createDb, type Database } from "../../src/server/db.js";
import { sembrar } from "../../src/server/seed-datos.js";
import type { Auditorias, OpcionesNcAuditoria } from "../../src/shared/auditorias.js";
import { CABECERA_PASE, type Claves, crearClaves, firmarPase, formulario } from "../ayudas.js";
import { type BdTemporal, crearBd } from "./pg.js";

type Fila = Record<string, unknown>;
type Id = number | string;
type Valores = { tipo: string; fechaInicio: string; fechaFin: string };

/** Todo lo que se registra: nunca puede llevar títulos, nombres de fichero ni rutas. */
const lineas: string[] = [];
const sink = { write: (linea: string) => void lineas.push(linea) };
const logger = createLogger({
  serviceName: "prueba",
  environment: "test",
  stdout: sink,
  stderr: sink,
});
const callado = createLogger({ serviceName: "prueba", environment: "test", enabled: false });

let bd: BdTemporal;
let db: Kysely<Database>;
let claves: Claves;
let raiz: string;
let app: FastifyInstance;
let sinCarpeta: FastifyInstance;
beforeAll(async () => {
  bd = await crearBd(true);
  await sembrar(bd.db, "2026-03-15");
  db = bd.db.withTables<Database>();
  claves = await crearClaves();
  raiz = await mkdtemp(join(tmpdir(), "nc-auditorias-"));
  const LANZADERA_JWKS = JSON.stringify(claves.jwks);
  app = await buildApp(loadConfig({ LANZADERA_JWKS, ANEXOS_AUDITORIAS_FS_RAIZ: raiz }), {
    logger,
    db: createDb<Database>(bd.url, callado),
  });
  sinCarpeta = await buildApp(loadConfig({ LANZADERA_JWKS }), {
    logger: callado,
    db: createDb<Database>(bd.url, callado),
  });
});
afterAll(async () => {
  await app?.close();
  await sinCarpeta?.close();
  await bd?.cerrar();
  if (raiz) await rm(raiz, { recursive: true });
});
beforeEach(() => {
  lineas.length = 0;
});

const cabeceras = async (permiso = "EsUsuarioCalidad") => ({
  [CABECERA_PASE]: await firmarPase(claves, { [permiso]: true }, { sub: "3" }),
  "sec-fetch-site": "same-origin",
});
const llamar = async (
  method: "GET" | "POST" | "PUT" | "DELETE",
  url: string,
  payload?: object,
  { permiso, en = app }: { permiso?: string; en?: FastifyInstance } = {},
) => {
  const headers = await cabeceras(permiso);
  const res = await en.inject({ method, url, headers, ...(payload && { payload }) });
  return { estado: res.statusCode, cuerpo: res.json() };
};
const crear = (valores: Valores, permiso?: string) =>
  llamar("POST", "/api/auditorias", valores, { permiso });
const cambiar = (id: Id, base: object, cambios: object) =>
  llamar("PUT", `/api/auditorias/${id}`, { base, valores: { ...base, ...cambios } });
/** Con los documentos que tiene, como si se acabara de abrir; o con los que se vieron. */
const eliminar = async (id: Id, base: object, en = app, vistos?: number[]) =>
  llamar(
    "DELETE",
    `/api/auditorias/${id}`,
    { base, documentos: vistos ?? (await documentosDe(id)) },
    { en },
  );

/** Todos los bytes posibles, y los finales de línea que un formulario podría estropear. */
const BYTES = Buffer.concat([
  Buffer.from(Array.from({ length: 256 }, (_, i) => i)),
  Buffer.from("\r\n--fin\n\r"),
]);
const pdf = (nombre = "Informe Prueba.pdf", bytes = BYTES) => new File([bytes], nombre);
const anadir = async (auditoria: Id, titulo: string, fichero: File | string = pdf()) => {
  const { headers, payload } = await formulario({ titulo, fichero });
  const res = await app.inject({
    method: "POST",
    url: `/api/auditorias/${auditoria}/documentos`,
    headers: { ...(await cabeceras()), ...headers },
    payload,
  });
  return { estado: res.statusCode, cuerpo: res.json() };
};
const renombrar = (auditoria: Id, documento: Id, base: string, titulo: string) =>
  llamar("PUT", `/api/auditorias/${auditoria}/documentos/${documento}`, { base, titulo });
const quitar = (auditoria: Id, documento: Id, base = "Antiguo") =>
  llamar("DELETE", `/api/auditorias/${auditoria}/documentos/${documento}`, { base });

async function documentosDe(auditoria: Id): Promise<number[]> {
  const { rows } = await sql<{ id: number }>`SELECT iddocumento AS id
    FROM noconformidades_legacy.tbdocumentosauditorias
    WHERE idauditoria = ${Number(auditoria) || 0} ORDER BY 1`.execute(db);
  return rows.map((r) => r.id);
}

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
const nueva = async (tipo = "Interna", suAnio = anio++) => {
  const base: Valores = { tipo, fechaInicio: `${suAnio}-02-03`, fechaFin: `${suAnio}-02-05` };
  const { estado, cuerpo } = await crear(base);
  expect(estado).toBe(201);
  return { id: Number(cuerpo.id), nombre: String(cuerpo.nombre), base, anio: suAnio };
};
const conNc = (idauditoria: number, cambios: Fila = {}) =>
  insertar("tbnoconformidadesauditoria", "id", {
    idauditoria,
    tipo: "NC",
    numero: "1",
    causaraiz: "Causa",
    requierecontroleficacia: "No",
    ...cambios,
  });
const conTarea = async (idauditoria: number) => {
  const accion = await insertar("tbncauditoriaaccioncorrectivas", "idaccioncorrectiva", {
    id: await conNc(idauditoria),
    naccion: 1,
    accioncorrectiva: "Acción",
  });
  return insertar("tbncauditoriaaccionesrealizadas", "idaccionrealizada", {
    idaccioncorrectiva: accion,
    naccion: 1,
    accionrealizada: "Tarea",
  });
};
const fichero = async (carpeta: string, nombre: string, contenido: string) => {
  await mkdir(join(raiz, carpeta), { recursive: true });
  await writeFile(join(raiz, carpeta, nombre), contenido);
};
/** Un documento como los que deja el Access. */
const delAccess = (fila: Fila) =>
  insertar("tbdocumentosauditorias", "iddocumento", { documento: "Antiguo", ...fila });

const TABLAS = [
  "tbauditorias",
  "tbdocumentosauditorias",
  "tbnoconformidadesauditoria",
  "tbncauditoriaaccioncorrectivas",
  "tbncauditoriaaccionesrealizadas",
  "tblogauditoria",
  "tblog",
  "tbncdocumentos",
];
const filas = async (tabla: string) =>
  (
    await sql<{ fila: Fila }>`SELECT to_jsonb(t) AS fila
      FROM ${sql.table(`noconformidades_legacy.${tabla}`)} t
      ORDER BY to_jsonb(t)::text`.execute(db)
  ).rows.map((r) => r.fila);
/** Los ficheros, con lo que llevan; sin temporales ni restos. Las carpetas vacías no salen. */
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
    await Promise.all(TABLAS.map(async (t) => [t, await filas(t)] as const)),
  ) as Record<string, Fila[]>,
  carpeta: await enCarpeta(),
});
type Todo = Awaited<ReturnType<typeof todo>>;
/** Lo que había, sin esas filas ni esos ficheros. */
const sin = (
  antes: Todo,
  quitadas: Record<string, (fila: Fila) => boolean>,
  ficheros: string[],
) => ({
  tablas: Object.fromEntries(
    Object.entries(antes.tablas).map(([t, f]) => [t, f.filter((x) => !quitadas[t]?.(x))]),
  ),
  carpeta: Object.fromEntries(
    Object.entries(antes.carpeta).filter(([nombre]) => !ficheros.includes(nombre)),
  ),
});
const auditoria = async (id: number) =>
  (await filas("tbauditorias")).find((a) => a.idauditoria === id);
const documento = async (id: number) =>
  (await filas("tbdocumentosauditorias")).find((d) => d.iddocumento === id);

const seRechaza = async (peticion: () => ReturnType<typeof llamar>, estado: number, c: object) => {
  const antes = await todo();
  expect(await peticion()).toEqual({ estado, cuerpo: c });
  expect(await todo()).toEqual(antes);
};
const mal = (campos: object) => ({ error: "Faltan datos o hay alguno que no es válido.", campos });
const NO_EXISTE = { error: "No existe o ya no está." };
const ID_NO_VALIDO = { error: "Identificador no válido." };
const SIN_BASE = { error: "La petición no es válida.", campos: {} };
const NO_GUARDADO = { error: "No se ha podido guardar el fichero. No se ha cambiado nada." };
const CAMBIADA = {
  error: "No se ha grabado: otra persona ha cambiado esta auditoría.",
  codigo: "cambiada",
  quien: null,
  cuando: null,
};

/** Con la confirmación fallando después de ese cambio en esa tabla: todo lo anterior va bien. */
const conConfirmacionRota = async (
  evento: "INSERT" | "DELETE",
  tabla: string,
  hacer: () => Promise<unknown>,
) => {
  const donde = sql.table(`noconformidades_legacy.${tabla}`);
  await sql`CREATE FUNCTION public.falla() RETURNS trigger LANGUAGE plpgsql
    AS $$ BEGIN RAISE EXCEPTION 'falla'; END $$`.execute(db);
  await sql`CREATE CONSTRAINT TRIGGER falla AFTER ${sql.raw(evento)} ON ${donde}
    DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.falla()`.execute(db);
  try {
    await hacer();
  } finally {
    await sql`DROP TRIGGER falla ON ${donde}`.execute(db);
    await sql`DROP FUNCTION public.falla()`.execute(db);
  }
};
/** Lanza la petición con algo sin confirmar y lo confirma cuando ella ya espera. */
const mientras = async (
  sinConfirmar: (trx: Transaction<Database>) => Promise<unknown>,
  peticion: () => ReturnType<typeof llamar>,
) => {
  const { lanzada } = await db.transaction().execute(async (trx) => {
    await sinConfirmar(trx);
    const lanzada = peticion();
    await expect
      .poll(
        async () =>
          (
            await sql<{ n: number }>`SELECT count(*)::int AS n FROM pg_stat_activity
              WHERE datname = current_database() AND wait_event_type = 'Lock'`.execute(db)
          ).rows[0]?.n,
        { timeout: 20_000 },
      )
      .toBe(1);
    return { lanzada };
  });
  return lanzada;
};

describe("crear una auditoría", () => {
  it("guarda el tipo y las dos fechas, sin hora, y nada más; sale en la lista y en los filtros", async () => {
    const antes = await todo();
    const { estado, cuerpo } = await crear({
      tipo: "Externa",
      fechaInicio: "2028-12-30",
      fechaFin: "2029-01-04",
    });
    expect({ estado, cuerpo }).toEqual({
      estado: 201,
      cuerpo: { id: expect.any(Number), nombre: "2028_Externa" },
    });
    expect(await auditoria(cuerpo.id)).toEqual({
      idauditoria: cuerpo.id,
      tipo: "Externa",
      fechainicio: "2028-12-30T00:00:00",
      fechafin: "2029-01-04T00:00:00",
    });
    const despues = await todo();
    expect(sin(despues, { tbauditorias: (a) => a.idauditoria === cuerpo.id }, [])).toEqual(antes);

    const lista: Auditorias = (await llamar("GET", "/api/auditorias?anio=2028&tipo=Externa"))
      .cuerpo;
    expect(lista.items).toEqual([
      {
        id: cuerpo.id,
        nombre: "2028_Externa",
        tipo: "Externa",
        inicio: "2028-12-30",
        fin: "2029-01-04",
        noConformidades: 0,
        documentos: [],
      },
    ]);
    const opciones: OpcionesNcAuditoria = (await llamar("GET", "/api/nc-auditoria/opciones"))
      .cuerpo;
    expect(opciones.auditorias).toContainEqual({ id: cuerpo.id, nombre: "2028_Externa" });
  });

  it("dos a la vez, iguales y de un solo día: las dos, cada una con su identificador", async () => {
    const valores = { tipo: "Interna", fechaInicio: "2027-05-06", fechaFin: "2027-05-06" };
    const dos = await Promise.all([crear(valores), crear(valores, "EsUsuarioAdministrador")]);
    expect(dos.map((r) => [r.estado, r.cuerpo.nombre])).toEqual([
      [201, "2027_Interna"],
      [201, "2027_Interna"],
    ]);
    expect(new Set(dos.map((r) => r.cuerpo.id)).size).toBe(2);
  });

  it("lo que no vale no guarda nada", async () => {
    await seRechaza(
      () => crear({ tipo: "", fechaInicio: "2027-05-07", fechaFin: "2027-05-06" }),
      400,
      mal({ tipo: "Elija el tipo", fechaInicio: "No puede ser posterior a la fecha final" }),
    );
  });
});

describe("cambiar una auditoría", () => {
  it("cambia sus tres campos y ninguna otra fila", async () => {
    const { id, base, anio: suyo } = await nueva();
    const antes = await todo();
    const cambios = { tipo: "Externa", fechaInicio: `${suyo}-03-01`, fechaFin: `${suyo}-03-01` };
    expect(await cambiar(id, base, cambios)).toEqual({
      estado: 200,
      cuerpo: { id, nombre: `${suyo}_Externa` },
    });
    expect(await auditoria(id)).toEqual({
      idauditoria: id,
      tipo: "Externa",
      fechainicio: `${suyo}-03-01T00:00:00`,
      fechafin: `${suyo}-03-01T00:00:00`,
    });
    const esta = { tbauditorias: (a: Fila) => a.idauditoria === id };
    expect(sin(await todo(), esta, [])).toEqual(sin(antes, esta, []));
  });

  it("una antigua sin fechas ni tipo se abre con sus campos vacíos y se puede completar", async () => {
    const id = await insertar("tbauditorias", "idauditoria", { tipo: null });
    const vacia = { tipo: "", fechaInicio: "", fechaFin: "" };
    await seRechaza(() => cambiar(id, vacia, {}), 409, { error: "No hay cambios que guardar." });
    const completa = { tipo: "Interna", fechaInicio: "2027-01-01", fechaFin: "2027-01-02" };
    expect((await cambiar(id, vacia, completa)).estado).toBe(200);
  });

  it("lo que falta o no vale, sin cambios, sin la base o si no existe, no guarda nada", async () => {
    const { id, base, anio: suyo } = await nueva();
    await seRechaza(
      () => cambiar(id, base, { tipo: "Otra", fechaFin: `${suyo}-02-02` }),
      400,
      mal({ tipo: "Elija el tipo", fechaInicio: "No puede ser posterior a la fecha final" }),
    );
    await seRechaza(() => cambiar(id, base, {}), 409, { error: "No hay cambios que guardar." });
    const url = `/api/auditorias/${id}`;
    await seRechaza(() => llamar("PUT", url, { valores: base }), 400, SIN_BASE);
    await seRechaza(() => llamar("PUT", url, { base: {}, valores: base }), 400, SIN_BASE);
    await seRechaza(() => cambiar(999_999, base, { tipo: "Externa" }), 404, NO_EXISTE);
    await seRechaza(() => cambiar("x", base, { tipo: "Externa" }), 400, ID_NO_VALIDO);
  });

  it("si dos la cambian a la vez, la segunda recibe 409 con lo de ahora", async () => {
    const { id, base, anio: suyo } = await nueva();
    const respuestas = await Promise.all([
      cambiar(id, base, { fechaFin: `${suyo}-02-10` }),
      cambiar(id, base, { fechaFin: `${suyo}-02-11` }),
    ]);
    const [bien, rechazada] = respuestas.toSorted((a, b) => a.estado - b.estado);
    expect(bien?.estado).toBe(200);
    const fin = String((await auditoria(id))?.fechafin).slice(0, 10);
    const ahora = { ...CAMBIADA, valores: { ...base, fechaFin: fin } };
    expect(rechazada).toEqual({ estado: 409, cuerpo: ahora });
    await seRechaza(() => eliminar(id, base), 409, { ...ahora, documentos: [] });
  });

  it.each<[string, (id: number) => Promise<Fila>]>([
    ["propio", async (id) => ({ idauditoria: id })],
    ["de una de sus NC", async (id) => ({ idnoconformidad: await conNc(id) })],
    ["de una de sus tareas", async (id) => ({ idaccionrealizada: await conTarea(id) })],
  ])("con un documento %s no cambian el año ni el tipo, pero sí lo demás", async (_caso, de) => {
    const { id, nombre, base, anio: suyo } = await nueva();
    await delAccess(await de(id));
    const error =
      "Tiene documentos guardados con el nombre actual. No se puede cambiar el año ni el tipo.";
    await seRechaza(() => cambiar(id, base, { tipo: "Externa" }), 409, { error });
    await seRechaza(() => cambiar(id, base, { fechaInicio: `${suyo - 1}-12-31` }), 409, { error });
    // Cambia el año del final, que no está en el nombre.
    const cambios = { fechaInicio: `${suyo}-12-31`, fechaFin: `${suyo + 1}-01-02` };
    expect(await cambiar(id, base, cambios)).toEqual({ estado: 200, cuerpo: { id, nombre } });
  });

  it("con NC pero sin documentos, sí: los de otra auditoría no cuentan", async () => {
    const { id, base, anio: suyo } = await nueva();
    await conTarea(id);
    const otra = await nueva("Interna", suyo);
    await delAccess({ idauditoria: otra.id });
    expect((await cambiar(id, base, { tipo: "Externa" })).cuerpo.nombre).toBe(`${suyo}_Externa`);
  });
});

describe("eliminar una auditoría", () => {
  const LIMPIA = { estado: 200, cuerpo: { ficherosNoEliminados: 0, aviso: null } };
  const CON_NC = { error: "Tiene al menos una no conformidad asociada. No se puede eliminar." };
  const NO_BORRADOS =
    "La auditoría se ha eliminado, pero no se han podido borrar todos sus ficheros de la carpeta de anexos.";

  it("quita su fila, sus documentos y los ficheros de estos, y nada más; la carpeta se queda", async () => {
    const { id, nombre, base } = await nueva();
    const { cuerpo } = await anadir(id, "De la web");
    await fichero(nombre, "AU_01.pdf", "del Access");
    await fichero(nombre, "suelto.pdf", "de nadie");
    await delAccess({ idauditoria: id, nombreanexo: "AU_01.pdf" });
    await delAccess({ idauditoria: id, documento: "Sin fichero" });
    await delAccess({ idauditoria: id, documento: "Falta", nombreanexo: "AU_07.pdf" });
    // El mismo nombre en la carpeta de otra: no es el mismo fichero.
    const otra = await nueva();
    await fichero(otra.nombre, "AU_01.pdf", "de otra");
    await delAccess({ idauditoria: otra.id, nombreanexo: "AU_01.pdf" });
    const antes = await todo();
    expect(await eliminar(id, base)).toEqual(LIMPIA);
    const suya = (f: Fila) => f.idauditoria === id;
    expect(await todo()).toEqual(
      sin(antes, { tbauditorias: suya, tbdocumentosauditorias: suya }, [
        `${nombre}/AU_01.pdf`,
        `${nombre}/${cuerpo.archivo}`,
      ]),
    );
    expect(lineas.join("")).not.toMatch(/AU_|De la web|nc-auditorias-/);
  });

  it.each([
    ["una NC", {}],
    ["una NC borrada", { borrado: -1 }],
  ])("con %s, no, y siguen sus documentos", async (_caso, cambios) => {
    const { id, nombre, base } = await nueva();
    await conNc(id, cambios);
    await fichero(nombre, "AU_01.pdf", "sigue");
    await delAccess({ idauditoria: id, nombreanexo: "AU_01.pdf" });
    await seRechaza(() => eliminar(id, base), 409, CON_NC);
  });

  it("si le han añadido un documento que no se veía, 409 con los de ahora, y siguen los dos", async () => {
    const { id, base, nombre } = await nueva();
    const visto = Number((await anadir(id, "El que se veía")).cuerpo.id);
    const abierta = await documentosDe(id);
    const { cuerpo } = await anadir(id, "De otra persona");
    await seRechaza(() => eliminar(id, base, app, abierta), 409, {
      error: "No se ha grabado: otra persona ha cambiado esta auditoría.",
      codigo: "cambiada",
      quien: null,
      cuando: null,
      valores: base,
      documentos: [visto, cuerpo.id],
    });
    expect(await enCarpeta()).toHaveProperty([`${nombre}/${cuerpo.archivo}`]);
    // Uno de menos no se pierde por borrarla: no hace falta preguntar otra vez.
    expect((await quitar(id, visto, "El que se veía")).estado).toBe(200);
    expect((await eliminar(id, base, app, [visto, cuerpo.id])).estado).toBe(200);
  });

  it("si a la vez le añaden una NC, espera y se niega: la clave ajena no se la lleva", async () => {
    const { id, base } = await nueva();
    const respuesta = await mientras(
      (trx) =>
        sql`INSERT INTO noconformidades_legacy.tbnoconformidadesauditoria
        (idauditoria, causaraiz, requierecontroleficacia) VALUES (${id}, '', '')`.execute(trx),
      () => eliminar(id, base),
    );
    expect(respuesta).toEqual({ estado: 409, cuerpo: CON_NC });
    const suyas = (await filas("tbnoconformidadesauditoria")).filter((n) => n.idauditoria === id);
    expect(suyas).toHaveLength(1);
  });

  it("lo que no se puede borrar se cuenta, se dice y se registra sin nombres, y lo demás se borra", async () => {
    const { id, nombre, base } = await nueva();
    // Una carpeta con ese nombre no se puede borrar como un fichero, sea quien sea quien ejecuta la prueba.
    await mkdir(join(raiz, nombre, "carpeta.pdf"), { recursive: true });
    await fichero(nombre, "AU_01.pdf", "se borra");
    await delAccess({ idauditoria: id, nombreanexo: "carpeta.pdf" });
    await delAccess({ idauditoria: id, documento: "Otro", nombreanexo: "AU_01.pdf" });
    expect(await eliminar(id, base)).toEqual({
      estado: 200,
      cuerpo: { ficherosNoEliminados: 1, aviso: NO_BORRADOS },
    });
    expect(await auditoria(id)).toBeUndefined();
    expect(await readdir(join(raiz, nombre))).toEqual(["carpeta.pdf"]);
    expect(lineas.join("")).toContain("Deleted document file could not be removed");
    expect(lineas.join("")).not.toMatch(/carpeta\.pdf|AU_01|nc-auditorias-/);
  });

  it("un nombre que saldría de su carpeta, o que es un enlace, no se toca", async () => {
    const { id, nombre, base } = await nueva();
    const fuera = await mkdtemp(join(tmpdir(), "nc-fuera-"));
    await writeFile(join(fuera, "victima.pdf"), "intacto");
    await writeFile(join(raiz, "raiz.pdf"), "intacto");
    await fichero(join(nombre, "NC01"), "NC01_01.pdf", "intacto");
    await symlink(fuera, join(raiz, nombre, "enlace.pdf"), "junction");
    const nombres = [
      join(fuera, "victima.pdf"),
      "../raiz.pdf",
      "..\\raiz.pdf",
      "NC01/NC01_01.pdf",
      "..",
      "enlace.pdf",
    ];
    for (const [i, nombreanexo] of nombres.entries()) {
      await delAccess({ idauditoria: id, documento: `Peligroso ${i}`, nombreanexo });
    }
    const antes = await enCarpeta();
    expect(await eliminar(id, base)).toEqual({
      estado: 200,
      cuerpo: { ficherosNoEliminados: nombres.length, aviso: NO_BORRADOS },
    });
    expect(await enCarpeta()).toEqual(antes);
    expect(await readdir(fuera)).toEqual(["victima.pdf"]);
    await rm(fuera, { recursive: true });
  });

  it("sin tipo ni fechas no tiene carpeta: no se borra nada de la raíz", async () => {
    const id = await insertar("tbauditorias", "idauditoria", { tipo: null });
    await delAccess({ idauditoria: id, nombreanexo: "de-la-raiz.pdf" });
    await writeFile(join(raiz, "de-la-raiz.pdf"), "intacto");
    const antes = await enCarpeta();
    expect(await eliminar(id, { tipo: "", fechaInicio: "", fechaFin: "" })).toEqual({
      estado: 200,
      cuerpo: { ficherosNoEliminados: 1, aviso: NO_BORRADOS },
    });
    expect(await enCarpeta()).toEqual(antes);
  });

  it("si falla la confirmación, siguen las filas y los ficheros", async () => {
    const { id, base } = await nueva();
    await anadir(id, "Sigue");
    const antes = await todo();
    await conConfirmacionRota("DELETE", "tbauditorias", async () => {
      expect((await eliminar(id, base)).estado).toBe(500);
    });
    expect(await todo()).toEqual(antes);
  });

  it("sin la carpeta de anexos, solo la que no tiene ficheros; 404 si no existe y 400 sin la base", async () => {
    const { id, base } = await nueva();
    await anadir(id, "Uno");
    const error = "Los documentos no están disponibles en esta instalación.";
    await seRechaza(() => eliminar(id, base, sinCarpeta), 503, { error });
    const vacia = await nueva();
    expect(await eliminar(vacia.id, vacia.base, sinCarpeta)).toEqual(LIMPIA);
    await seRechaza(() => eliminar(vacia.id, vacia.base), 404, NO_EXISTE);
    await seRechaza(() => llamar("DELETE", `/api/auditorias/${id}`), 400, SIN_BASE);
  });
});

describe("dos auditorías del mismo año y tipo comparten carpeta", () => {
  it("al eliminar una, los ficheros que usa la otra se quedan, y sus filas, intactas", async () => {
    const una = await nueva();
    const otra = await nueva("Interna", una.anio);
    expect(otra.nombre).toBe(una.nombre);
    await fichero(una.nombre, "AU_01.pdf", "de las dos");
    await fichero(una.nombre, "AU_02.pdf", "de la otra");
    await fichero(una.nombre, "AU_03.pdf", "de la una");
    await delAccess({ idauditoria: una.id, nombreanexo: "AU_01.pdf" });
    await delAccess({ idauditoria: una.id, documento: "Suyo", nombreanexo: "AU_03.pdf" });
    // Para Windows es el mismo fichero.
    await delAccess({ idauditoria: otra.id, nombreanexo: "au_01.PDF " });
    await delAccess({ idauditoria: otra.id, documento: "Suyo", nombreanexo: "AU_02.pdf" });
    const antes = await todo();
    expect(await eliminar(una.id, una.base)).toEqual({
      estado: 200,
      cuerpo: {
        ficherosNoEliminados: 1,
        aviso: "La auditoría se ha eliminado. Se conservan los ficheros que usa otro documento.",
      },
    });
    const suya = (f: Fila) => f.idauditoria === una.id;
    expect(await todo()).toEqual(
      sin(antes, { tbauditorias: suya, tbdocumentosauditorias: suya }, [`${una.nombre}/AU_03.pdf`]),
    );
  });

  it("al eliminar un documento, igual; y los nuevos de cada una no se pisan", async () => {
    const una = await nueva();
    const otra = await nueva("Interna", una.anio);
    await fichero(una.nombre, "AU_01.pdf", "de las dos");
    const suyo = await delAccess({ idauditoria: una.id, nombreanexo: "AU_01.pdf" });
    await delAccess({ idauditoria: otra.id, nombreanexo: "AU_01.pdf" });
    const [a, b] = await Promise.all([
      anadir(una.id, "Mismo título", pdf("a.pdf", Buffer.from("uno"))),
      anadir(otra.id, "Mismo título", pdf("a.pdf", Buffer.from("dos"))),
    ]);
    expect([a.estado, b.estado]).toEqual([201, 201]);
    const antes = await todo();
    expect(antes.carpeta[`${una.nombre}/${a.cuerpo.archivo}`]).toBe("uno");
    expect(antes.carpeta[`${una.nombre}/${b.cuerpo.archivo}`]).toBe("dos");
    expect(await quitar(una.id, suyo)).toEqual({
      estado: 200,
      cuerpo: {
        ficheroEliminado: false,
        aviso: "El documento se ha eliminado. Su fichero se conserva: lo usa otro documento.",
      },
    });
    expect(await todo()).toEqual(
      sin(antes, { tbdocumentosauditorias: (d) => d.iddocumento === suyo }, []),
    );
  });

  it("si otra lo guarda justo al confirmar, el fichero también se queda", async () => {
    const una = await nueva();
    const otra = await nueva("Interna", una.anio);
    await fichero(una.nombre, "AU_01.pdf", "en uso");
    const suyo = await delAccess({ idauditoria: una.id, nombreanexo: "AU_01.pdf" });
    await sql
      .raw(`CREATE FUNCTION public.entremedias() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
        INSERT INTO noconformidades_legacy.tbdocumentosauditorias (idauditoria, documento, nombreanexo)
          VALUES (${otra.id}, 'Del Access', 'au_01.PDF'); RETURN NULL; END $$`)
      .execute(db);
    await sql`CREATE CONSTRAINT TRIGGER entremedias AFTER DELETE
      ON noconformidades_legacy.tbdocumentosauditorias DEFERRABLE INITIALLY DEFERRED
      FOR EACH ROW EXECUTE FUNCTION public.entremedias()`.execute(db);
    try {
      expect((await quitar(una.id, suyo)).cuerpo.ficheroEliminado).toBe(false);
    } finally {
      await sql`DROP FUNCTION public.entremedias() CASCADE`.execute(db);
    }
    expect(await enCarpeta()).toMatchObject({ [`${una.nombre}/AU_01.pdf`]: "en uso" });
  });
});

describe("los documentos propios de una auditoría", () => {
  it("añadir: la fila como la del Access, el fichero en la carpeta de la auditoría y su descarga", async () => {
    const { id, nombre } = await nueva();
    const antes = await todo();
    const { estado, cuerpo } = await anadir(id, "  Título de prueba ", pdf("Año 1.v2.PDF"));
    const archivo = `AU_w${cuerpo.id}.PDF`;
    expect({ estado, cuerpo }).toEqual({
      estado: 201,
      cuerpo: { id: expect.any(Number), titulo: "Título de prueba", archivo },
    });
    expect(await documento(cuerpo.id)).toEqual({
      iddocumento: cuerpo.id,
      idauditoria: id,
      documento: "Título de prueba",
      nombreanexo: archivo,
      idnoconformidad: null,
      idaccionrealizada: null,
      idauditoriaresultante: null,
    });
    const despues = await todo();
    expect(despues.carpeta[`${nombre}/${archivo}`]).toBe(BYTES.toString("latin1"));
    const nuevo = { tbdocumentosauditorias: (d: Fila) => d.iddocumento === cuerpo.id };
    expect(sin(despues, nuevo, [`${nombre}/${archivo}`])).toEqual(antes);

    const descarga = await app.inject({
      url: `/api/nc-auditoria/documentos/${cuerpo.id}`,
      headers: await cabeceras(),
    });
    expect([descarga.statusCode, descarga.rawPayload.equals(BYTES)]).toEqual([200, true]);
    const lista: Auditorias = (await llamar("GET", "/api/auditorias")).cuerpo;
    expect(lista.items.find((a) => a.id === id)?.documentos).toEqual([cuerpo]);
    expect(lineas.join("")).not.toMatch(/Título de prueba|Año 1|AU_w/);
  });

  it("lo que falta o no vale, un título repetido en ella o una auditoría que no existe: nada", async () => {
    const { id } = await nueva();
    const extension = expect.stringMatching(
      /^Ese tipo de fichero no se admite\. Se admiten: pdf, /,
    );
    await seRechaza(
      () => anadir(id, " ", ""),
      400,
      mal({ titulo: "Escriba el título", fichero: "Elija un fichero" }),
    );
    await seRechaza(() => anadir(id, "Uno", pdf("a.exe")), 400, mal({ fichero: extension }));
    await delAccess({ idauditoria: id, documento: "Título ñ" });
    // Los de sus NC no cuentan.
    await delAccess({ idnoconformidad: await conNc(id), documento: "De la NC" });
    const repetido = mal({ titulo: "Ya hay otro documento con ese título en la auditoría" });
    await seRechaza(() => anadir(id, "TÍTULO Ñ"), 400, repetido);
    expect((await anadir(id, "De la NC")).estado).toBe(201);
    await seRechaza(() => anadir(999_999, "Uno"), 404, NO_EXISTE);
    await seRechaza(() => anadir("x", "Uno"), 400, ID_NO_VALIDO);
  });

  it("dos a la vez con el mismo título: solo uno, y un solo fichero", async () => {
    const { id, nombre } = await nueva();
    const dos = await Promise.all([anadir(id, "Mismo"), anadir(id, "MISMO")]);
    expect(dos.map((r) => r.estado).toSorted()).toEqual([201, 400]);
    expect(await readdir(join(raiz, nombre))).toHaveLength(1);
  });

  it("si falla el fichero, no queda la fila; si ya hay uno con ese nombre, sigue como estaba", async () => {
    const { id, nombre } = await nueva();
    // Un fichero donde tendría que ir la carpeta.
    await writeFile(join(raiz, nombre), "estorba");
    await seRechaza(() => anadir(id, "Título secreto"), 502, NO_GUARDADO);
    expect(lineas.join("")).not.toMatch(/secreto|Informe|nc-auditorias-/);

    const otra = await nueva();
    const { rows } = await sql<{ n: string }>`SELECT nextval(pg_get_serial_sequence(
      'noconformidades_legacy.tbdocumentosauditorias', 'iddocumento')) AS n`.execute(db);
    await fichero(otra.nombre, `AU_w${Number(rows[0]?.n) + 1}.pdf`, "de otro");
    await seRechaza(() => anadir(otra.id, "Uno"), 502, NO_GUARDADO);
  });

  it("si falla la confirmación, no queda ni fila ni fichero", async () => {
    const { id } = await nueva();
    const antes = await todo();
    await conConfirmacionRota("INSERT", "tbdocumentosauditorias", async () => {
      expect((await anadir(id, "Uno")).estado).toBe(500);
    });
    expect(await todo()).toEqual(antes);
  });

  it("cambiar el título: solo el título, y no el de otro, ni el mismo, ni vacío", async () => {
    const { id, nombre } = await nueva();
    await fichero(nombre, "AU_01.pdf", "suyo");
    const suyo = await delAccess({ idauditoria: id, nombreanexo: "AU_01.pdf" });
    await delAccess({ idauditoria: id, documento: "Otro" });
    for (const [titulo, mensaje] of [
      [" ", "Escriba el título"],
      ["ANTIGUO", "Es el mismo título que ya tiene"],
      ["OTRO", "Ya hay otro documento con ese título en la auditoría"],
    ] as const) {
      await seRechaza(() => renombrar(id, suyo, "Antiguo", titulo), 400, mal({ titulo: mensaje }));
    }
    const antes = await todo();
    const fila = await documento(suyo);
    expect(await renombrar(id, suyo, "Antiguo", " Nuevo ")).toEqual({
      estado: 200,
      cuerpo: { id: suyo, titulo: "Nuevo", archivo: "AU_01.pdf" },
    });
    expect(await documento(suyo)).toEqual({ ...fila, documento: "Nuevo" });
    const este = { tbdocumentosauditorias: (d: Fila) => d.iddocumento === suyo };
    expect(sin(await todo(), este, [])).toEqual(sin(antes, este, []));
    const cambiada = { ...CAMBIADA, titulo: "Nuevo" };
    await seRechaza(() => renombrar(id, suyo, "Antiguo", "Otra vez"), 409, cambiada);
    await seRechaza(() => quitar(id, suyo), 409, cambiada);
  });

  it("eliminar: su fila y su fichero, y nada más; si el fichero no se puede borrar, se dice", async () => {
    const { id, nombre } = await nueva();
    await fichero(nombre, "AU_01.pdf", "suyo");
    await fichero(nombre, "AU_02.pdf", "otro");
    const suyo = await delAccess({ idauditoria: id, nombreanexo: "AU_01.pdf" });
    const terco = await delAccess({ idauditoria: id, nombreanexo: "carpeta.pdf" });
    const antes = await todo();
    expect(await quitar(id, suyo)).toEqual({
      estado: 200,
      cuerpo: { ficheroEliminado: true, aviso: null },
    });
    expect(await todo()).toEqual(
      sin(antes, { tbdocumentosauditorias: (d) => d.iddocumento === suyo }, [
        `${nombre}/AU_01.pdf`,
      ]),
    );
    await mkdir(join(raiz, nombre, "carpeta.pdf"));
    expect(await quitar(id, terco)).toEqual({
      estado: 200,
      cuerpo: {
        ficheroEliminado: false,
        aviso:
          "El documento se ha eliminado, pero su fichero no se ha podido borrar de la carpeta de anexos.",
      },
    });
    expect(await documento(terco)).toBeUndefined();
  });

  it("404 si es de otra auditoría o de una de sus NC, y 400 sin la base", async () => {
    const { id } = await nueva();
    const ajeno = await delAccess({ idauditoria: (await nueva()).id });
    const deNc = await delAccess({ idnoconformidad: await conNc(id) });
    for (const otro of [ajeno, deNc, 999_999]) {
      await seRechaza(() => renombrar(id, otro, "Antiguo", "Otro"), 404, NO_EXISTE);
      await seRechaza(() => quitar(id, otro), 404, NO_EXISTE);
    }
    const url = `/api/auditorias/${id}/documentos/${ajeno}`;
    await seRechaza(() => llamar("PUT", url, { titulo: "Otro" }), 400, SIN_BASE);
    await seRechaza(() => llamar("DELETE", url), 400, SIN_BASE);
  });
});
