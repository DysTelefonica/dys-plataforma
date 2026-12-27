import { createLogger } from "@dys/registro";
import type { FastifyInstance } from "fastify";
import { type Kysely, sql, type Transaction } from "kysely";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "../../src/server/app.js";
import { loadConfig } from "../../src/server/config.js";
import { createDb, type Database } from "../../src/server/db.js";
import { sembrar } from "../../src/server/seed-datos.js";
import { type FichaNc, fichaNcSchema } from "../../src/shared/ficha-proyecto.js";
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
  method: "GET" | "POST" | "PUT" | "DELETE",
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
type Base = Record<string, unknown>;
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
const BASE = {
  tarea: "Tarea",
  inicio: "2026-02-03",
  finPrevisto: "2099-02-10",
  finReal: "",
  responsable: "prueba01",
  notas: "Nota",
};
const BASE_ACCION = { accion: "Acción", responsable: "prueba01", notas: "" };
const borrarTarea = (nc: Id, tarea: Id, base: Base = BASE, quien?: Quien) =>
  llamar("DELETE", `/api/nc-proyecto/${nc}/tareas/${tarea}`, { base }, quien);
const borrarAccion = (nc: Id, accion: Id, tareas: number[], base: Base = {}, quien?: Quien) =>
  llamar(
    "DELETE",
    `/api/nc-proyecto/${nc}/acciones/${accion}`,
    { base: { ...BASE_ACCION, tareas, ...base } },
    quien,
  );
const editarTarea = (nc: Id, tarea: Id, valores: object, quien?: Quien) =>
  llamar(
    "PUT",
    `/api/nc-proyecto/${nc}/tareas/${tarea}`,
    { base: BASE, valores: { ...BASE, ...valores } },
    quien,
  );

const nuevoDocumento = (de: { nc?: number; tarea?: number }, documento: string) =>
  insertar("tbncdocumentos", "iddocumento", {
    idnoconformidad: de.nc,
    idaccionrealizada: de.tarea,
    documento,
    nombreanexo: "prueba.pdf",
  });
const nuevaReplanificacion = (nc: number, tarea: number, motivo: string) =>
  insertar("tbreplanificacionesproyecto", "idreplanificacion", {
    idnoconformidad: nc,
    idaccionrealizada: tarea,
    fechareprogramacion: "2026-02-20",
    fechaprevistaalinicio: "2026-03-01",
    fechaprevistareplanificada: "2099-02-10",
    observaciones: motivo,
  });
/** Una NC con una acción y una tarea sin terminar. */
const conTarea = async (enNc: Fila = {}, enTarea: Fila = {}) => {
  const id = await nuevaNc(enNc);
  const accion = await nuevaAccion(id);
  return { id, accion, tarea: await nuevaTarea(accion, enTarea) };
};
const TERMINADA = {
  accionrealizada: "Terminada",
  fechainicio: "2026-02-01",
  fechafinprevista: "2026-02-10",
  fechafinreal: "2026-02-12",
  estado: "FINALIZADA",
};

const filas = async (tabla: string) =>
  (
    await sql<{ fila: Fila }>`SELECT to_jsonb(t) AS fila
      FROM ${sql.table(`noconformidades_legacy.${tabla}`)} t`.execute(db)
  ).rows.map((r) => r.fila);
/** Todas las tablas del esquema: borrar no puede tocar más que lo suyo. */
const todo = async (): Promise<Record<string, Fila[]>> => {
  const { rows } = await sql<{ tabla: string }>`SELECT table_name AS tabla
    FROM information_schema.tables WHERE table_schema = 'noconformidades_legacy'
    ORDER BY table_name`.execute(db);
  const todas: Record<string, Fila[]> = {};
  for (const { tabla } of rows) {
    todas[tabla] = (await filas(tabla)).toSorted((a, b) =>
      JSON.stringify(a).localeCompare(JSON.stringify(b)),
    );
  }
  return todas;
};
/** Todo queda como estaba salvo lo que se borra y lo que se cambia; el histórico, aparte. */
const soloCambia = (
  antes: Record<string, Fila[]>,
  despues: Record<string, Fila[]>,
  cambios: { tabla: string; clave: string; id: number; con: Fila | null }[],
) => {
  const esperado = structuredClone(antes);
  for (const { tabla, clave, id, con } of cambios) {
    esperado[tabla] = (esperado[tabla] ?? []).flatMap((f) => {
      if (f[clave] !== id) return [f];
      return con ? [{ ...f, ...con }] : [];
    });
  }
  for (const [tabla, lista] of Object.entries(esperado)) {
    if (tabla === "tblog") continue;
    expect(despues[tabla], tabla).toHaveLength(lista.length);
    expect(despues[tabla], tabla).toEqual(expect.arrayContaining(lista));
  }
};
const enNc = (id: number, con: Fila) => ({
  tabla: "tbnoconformidades",
  clave: "idnoconformidad",
  id,
  con,
});
const enAccion = (id: number, con: Fila | null) => ({
  tabla: "tbncaccioncorrectivas",
  clave: "idaccioncorrectiva",
  id,
  con,
});
const sinTarea = (id: number) => ({
  tabla: "tbncaccionesrealizadas",
  clave: "idaccionrealizada",
  id,
  con: null,
});
const sinReplanificacion = (id: number) => ({
  tabla: "tbreplanificacionesproyecto",
  clave: "idreplanificacion",
  id,
  con: null,
});
const enDocumento = (id: number, con: Fila) => ({
  tabla: "tbncdocumentos",
  clave: "iddocumento",
  id,
  con,
});
const nc = async (id: number) =>
  (await filas("tbnoconformidades")).find((f) => f.idnoconformidad === id) as Fila;
const documento = async (id: number) =>
  (await filas("tbncdocumentos")).find((f) => f.iddocumento === id) as Fila;
/** Lo anotado después de `antes`, en orden. */
const anotado = async (antes: Record<string, Fila[]>) => {
  const habia = new Set(antes.tblog?.map((l) => l.idlog));
  return (await filas("tblog"))
    .filter((l) => !habia.has(l.idlog))
    .toSorted((a, b) => Number(a.idlog) - Number(b.idlog));
};

/** Lo rechaza con esa respuesta y no queda nada escrito. */
const seRechaza = async (peticion: () => ReturnType<typeof llamar>, estado: number, c: object) => {
  const antes = await todo();
  expect(await peticion()).toEqual({ estado, cuerpo: c });
  expect(await todo()).toEqual(antes);
};
const NO_EXISTE = { error: "No existe o ya no está." };
const cambiada = (que: string, quien: string | null, ahora: object) => ({
  error: `No se ha grabado: ${quien ?? "otra persona"} ha cambiado ${que}.`,
  codigo: "cambiada",
  quien,
  cuando: quien && FECHA_Y_HORA,
  ...ahora,
});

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

describe("borrar una tarea", () => {
  it("se va con sus replanificaciones, sus documentos se quedan en la NC, que se cierra, y no toca nada más", async () => {
    const id = await nuevaNc();
    const accion = await nuevaAccion(id);
    await nuevaTarea(accion, TERMINADA);
    const tarea = await nuevaTarea(accion, { naccion: 2 });
    const primera = await nuevaReplanificacion(id, tarea, "Uno");
    const segunda = await nuevaReplanificacion(id, tarea, "Dos");
    await nuevoDocumento({ nc: id }, "Acta");
    const acta = await nuevoDocumento({ tarea }, "Acta");
    const informe = await nuevoDocumento({ tarea }, "Informe");
    // Otra NC con lo mismo, y un aviso de Automatización de esa tarea: el Access tampoco lo quita.
    const ajena = await conTarea();
    await nuevaReplanificacion(ajena.id, ajena.tarea, "Otra");
    await nuevoDocumento({ tarea: ajena.tarea }, "Acta");
    await insertar("tbncaravisos", "id", { id: tarea, idar: tarea });

    const antes = await todo();
    const { codigonoconformidad: codigo } = await nc(id);
    expect(await borrarTarea(id, tarea)).toEqual({
      estado: 200,
      cuerpo: { codigo, estadoAntes: "REGISTRADA", estado: "Cerrada" },
    });
    const fin = { previsto: "2026-02-10T00:00:00", real: "2026-02-12T00:00:00" };
    soloCambia(antes, await todo(), [
      enNc(id, {
        estado: "Cerrada",
        cerrada: "Sí",
        fprevcierre: fin.previsto,
        fechacierre: fin.real,
      }),
      enAccion(accion, {
        estado: "FINALIZADA",
        fechainicialminima: "2026-02-01T00:00:00",
        fechafinprevistaultima: fin.previsto,
        fechafinalultima: fin.real,
      }),
      sinTarea(tarea),
      sinReplanificacion(primera),
      sinReplanificacion(segunda),
      enDocumento(acta, { idnoconformidad: id, documento: "Acta (tarea 1.2)" }),
      enDocumento(informe, { idnoconformidad: id }),
    ]);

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
      "Estado:ACTIVA",
      "Notas:Nota",
      "Responsable:prueba01",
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
    // El de la NC, el único que se puede abrir, la enseña línea a línea.
    expect((await llamar("GET", `/api/nc-proyecto/${id}/historial`)).cuerpo).toEqual([
      {
        id: expect.any(Number),
        titulo: "Eliminación de Acción Realizada",
        fecha: FECHA_Y_HORA,
        usuario: "Persona Prueba03",
        lineas,
      },
    ]);
  });

  it("los números de las demás no cambian, y sin tareas la acción se queda sin fechas", async () => {
    const { id, accion, tarea } = await conTarea();
    const segunda = await nuevaTarea(accion, { ...TERMINADA, naccion: 2 });
    await borrarTarea(id, tarea);
    const suyas = async () =>
      (await filas("tbncaccionesrealizadas")).filter((t) => t.idaccioncorrectiva === accion);
    expect(await suyas()).toMatchObject([{ idaccionrealizada: segunda, naccion: 2 }]);
    const base = {
      ...BASE,
      tarea: "Terminada",
      inicio: "2026-02-01",
      finPrevisto: "2026-02-10",
      finReal: "2026-02-12",
    };
    expect((await borrarTarea(id, segunda, base)).cuerpo).toMatchObject({
      estadoAntes: "Cerrada",
      estado: "ACSSINTAREAS",
    });
    expect(await suyas()).toEqual([]);
    const acciones = await filas("tbncaccioncorrectivas");
    expect(acciones.find((a) => a.idaccioncorrectiva === accion)).toMatchObject({
      estado: "SINACCIONES",
      fechainicialminima: null,
      fechafinprevistaultima: null,
      fechafinalultima: null,
    });
  });

  it.each([
    ["sin resultado, queda pendiente de él", {}, "CERRADAPTECE"],
    [
      "ya conforme, se cierra",
      {
        fechacontroleficacia: "2026-03-01",
        resultadocontroleficacia: "Resultado",
        conformecontroleficacia: "Sí",
      },
      "Cerrada",
    ],
  ])("con control de eficacia %s, y el control no cambia", async (_caso, resultado, estado) => {
    const { id, accion, tarea } = await conTarea({
      requierecontroleficacia: "Sí",
      controleficacia: "Control",
      fechaprevistacontroleficacia: "2099-06-01",
      ...resultado,
    });
    await nuevaTarea(accion, { ...TERMINADA, naccion: 2 });
    const antes = await nc(id);
    expect((await borrarTarea(id, tarea)).cuerpo).toMatchObject({ estado });
    // Como el Access, solo recalcula el estado y las fechas de cierre (NCProyectoOperaciones.cls:1503).
    expect(await nc(id)).toEqual({
      ...antes,
      estado,
      fprevcierre: "2026-02-10T00:00:00",
      fechacierre: "2026-02-12T00:00:00",
    });
  });

  it("si ha cambiado, o sin la base entera, no se borra", async () => {
    const { id, tarea } = await conTarea();
    const ahora = { valores: BASE };
    await seRechaza(
      () => borrarTarea(id, tarea, { ...BASE, notas: "Otra" }),
      409,
      cambiada("esta tarea", null, ahora),
    );
    const noVale = { error: "La petición no es válida.", campos: {} };
    await seRechaza(() => borrarTarea(id, tarea, { tarea: "Tarea" }), 400, noVale);
    const url = `/api/nc-proyecto/${id}/tareas/${tarea}`;
    await seRechaza(() => llamar("DELETE", url), 400, noVale);
  });

  it("si otra persona la edita antes, no se borra y se dice quién; si la edita después, ya no está", async () => {
    const editada = await conTarea();
    const [edicion, borrado] = await enOrden(bloquearNc(editada.id), [
      () => editarTarea(editada.id, editada.tarea, { notas: "Otra" }, { sub: "4" }),
      () => borrarTarea(editada.id, editada.tarea),
    ]);
    expect(edicion?.estado).toBe(200);
    expect(borrado).toEqual({
      estado: 409,
      cuerpo: cambiada("esta tarea", "Persona Prueba04", { valores: { ...BASE, notas: "Otra" } }),
    });
    const suya = (await filas("tbncaccionesrealizadas")).filter(
      (t) => t.idaccionrealizada === editada.tarea,
    );
    expect(suya).toMatchObject([{ notas: "Otra" }]);

    const borrada = await conTarea();
    const [primero, segundo] = await enOrden(bloquearNc(borrada.id), [
      () => borrarTarea(borrada.id, borrada.tarea),
      () => editarTarea(borrada.id, borrada.tarea, { notas: "Otra" }, { sub: "4" }),
    ]);
    expect(primero?.estado).toBe(200);
    expect(segundo).toEqual({ estado: 404, cuerpo: NO_EXISTE });
  });
});

describe("los documentos que se conservan", () => {
  /** Los títulos con los que quedan los de la tarea 1.1 al borrarla. */
  const alBorrar = async (deLaNc: string[], deLaTarea: string[]) => {
    const { id, tarea } = await conTarea();
    for (const titulo of deLaNc) await nuevoDocumento({ nc: id }, titulo);
    const suyos: number[] = [];
    for (const titulo of deLaTarea) suyos.push(await nuevoDocumento({ tarea }, titulo));
    expect((await borrarTarea(id, tarea)).estado).toBe(200);
    const quedan = await Promise.all(suyos.map(documento));
    for (const d of quedan) {
      expect(d).toMatchObject({ idnoconformidad: id, idaccionrealizada: tarea });
    }
    return quedan.map((d) => d.documento);
  };

  it.each<[string, string[], string[], string[]]>([
    ["con uno de la NC", ["Acta"], ["Acta"], ["Acta (tarea 1.1)"]],
    ["entre ellos", [], ["Acta", "Acta"], ["Acta (tarea 1.1)", "Acta (tarea 1.1, 2)"]],
    [
      "y el título con la tarea también",
      ["Acta", "Acta (tarea 1.1)"],
      ["Acta"],
      ["Acta (tarea 1.1, 2)"],
    ],
    ["solo en mayúsculas, que para la base es otro", ["ACTA"], ["Acta"], ["Acta"]],
    [
      "con 255 caracteres",
      ["é".repeat(255)],
      ["é".repeat(255)],
      [`${"é".repeat(243)} (tarea 1.1)`],
    ],
  ])("si se repiten %s", async (_caso, deLaNc, deLaTarea, quedan) => {
    expect(await alBorrar(deLaNc, deLaTarea)).toEqual(quedan);
  });

  it("la ficha los da en la NC, marcados; a los demás, no", async () => {
    const { id, accion, tarea } = await conTarea();
    const otra = await nuevaTarea(accion, { naccion: 2, accionrealizada: "Otra" });
    const deLaNc = await nuevoDocumento({ nc: id }, "De la NC");
    const deOtra = await nuevoDocumento({ tarea: otra }, "De otra");
    const conservado = await nuevoDocumento({ tarea }, "Conservado");
    await borrarTarea(id, tarea);
    const ficha: FichaNc = (await llamar("GET", `/api/nc-proyecto/${id}`)).cuerpo;
    const archivo = "prueba.pdf";
    // Estricto: los demás no llevan la marca ni en falso.
    expect(ficha.documentos).toStrictEqual([
      { id: deLaNc, titulo: "De la NC", archivo },
      { id: deOtra, titulo: "De otra", archivo },
      { id: conservado, titulo: "Conservado", archivo, deTareaEliminada: true },
    ]);
    expect(fichaNcSchema.parse(ficha)).toStrictEqual(ficha);
  });
});

describe("borrar una acción", () => {
  /** Con dos tareas, y en cada una un documento con el mismo título y una replanificación. */
  const conDosTareas = async () => {
    const id = await nuevaNc();
    const accion = await nuevaAccion(id, { naccion: 3 });
    const tareas = [
      await nuevaTarea(accion, { ...TERMINADA, naccion: 1 }),
      await nuevaTarea(accion, { naccion: 4 }),
    ];
    const documentos: number[] = [];
    const replanificaciones: number[] = [];
    for (const tarea of tareas) {
      documentos.push(await nuevoDocumento({ tarea }, "Acta"));
      replanificaciones.push(await nuevaReplanificacion(id, tarea, `Motivo ${tarea}`));
    }
    return { id, accion, tareas, documentos, replanificaciones };
  };

  it("se va con sus tareas y sus replanificaciones, los documentos se quedan, y no toca nada más", async () => {
    const { id, accion, tareas, documentos, replanificaciones } = await conDosTareas();
    const otra = await nuevaAccion(id, { naccion: 5, accioncorrectiva: "Otra" });
    await nuevaTarea(otra, TERMINADA);
    const antes = await todo();
    const { codigonoconformidad: codigo } = await nc(id);
    expect(await borrarAccion(id, accion, tareas)).toEqual({
      estado: 200,
      cuerpo: { codigo, estadoAntes: "REGISTRADA", estado: "Cerrada" },
    });
    const [d1 = 0, d2 = 0] = documentos;
    soloCambia(antes, await todo(), [
      enNc(id, {
        estado: "Cerrada",
        fprevcierre: "2026-02-10T00:00:00",
        fechacierre: "2026-02-12T00:00:00",
      }),
      enAccion(accion, null),
      ...tareas.map(sinTarea),
      ...replanificaciones.map(sinReplanificacion),
      enDocumento(d1, { idnoconformidad: id, documento: "Acta (tarea 3.1)" }),
      enDocumento(d2, { idnoconformidad: id, documento: "Acta (tarea 3.4)" }),
    ]);

    const deTarea = (i: number, propias: string[]) => [
      "Eliminación de Acción Realizada",
      `IDAccionRealizada:${tareas[i]}`,
      `IDAccionCorrectiva:${accion}`,
      ...propias,
      "Notas:Nota",
      "Responsable:prueba01",
      "Eliminación de Replanificación",
      "FechaPrevistaAlInicio:01/03/2026",
      "FechaPrevistaReplanificada:10/02/2099",
      `Observaciones:Motivo ${tareas[i]}`,
    ];
    const linea = [
      "",
      "Eliminación de Acción Correctiva",
      `IDAccionCorrectiva:${accion}`,
      `IDNoConformidad:${id}`,
      "NAccion:3",
      "AccionCorrectiva:Acción",
      "FechaAccionCorrectiva:01/02/2026",
      "ESTADO:SINACCIONES",
      "FechaInicialMinima:NULL",
      "FechaFinalUltima:NULL",
      "FechaFinPrevistaUltima:NULL",
      "Notas:NULL",
      "Responsable:prueba01",
      ...deTarea(0, [
        "NAccion:1",
        "AccionRealizada:Terminada",
        "FechaAccionRealizada:01/02/2026 10:20:30",
        "FechaInicio:01/02/2026",
        "FechaFinPrevista:10/02/2026",
        "FechaFinReal:12/02/2026",
        "Estado:FINALIZADA",
      ]),
      "Documento conservado:Acta|Título nuevo:Acta (tarea 3.1)",
      ...deTarea(1, [
        "NAccion:4",
        "AccionRealizada:Tarea",
        "FechaAccionRealizada:01/02/2026 10:20:30",
        "FechaInicio:03/02/2026",
        "FechaFinPrevista:10/02/2099",
        "FechaFinReal:NULL",
        "Estado:ACTIVA",
      ]),
      "Documento conservado:Acta|Título nuevo:Acta (tarea 3.4)",
    ].join("\r\n");
    const titulo = "Eliminación de Acción Correctiva";
    expect(await anotado(antes)).toMatchObject([
      { idnc: null, idac: accion, idar: null, usuario: "prueba03", titulo, linea },
      { idnc: id, idac: null, idar: null, usuario: "prueba03", titulo, linea },
    ]);
  });

  it("borrar la última deja la NC registrada", async () => {
    const { id, accion, tareas } = await conDosTareas();
    expect((await borrarAccion(id, accion, tareas)).estado).toBe(200);
    expect(await nc(id)).toMatchObject({
      estado: "REGISTRADA",
      cerrada: "Sí",
      fprevcierre: null,
      fechacierre: null,
    });
  });

  it("al abrirla dice sus tareas, por su número, y cuántos documentos y replanificaciones tienen", async () => {
    const { id, accion, tareas } = await conDosTareas();
    await nuevoDocumento({ nc: id }, "De la NC");
    expect(await llamar("GET", `/api/nc-proyecto/${id}/acciones/${accion}/edicion`)).toEqual({
      estado: 200,
      cuerpo: { numero: 3, valores: BASE_ACCION, tareas, documentos: 2, replanificaciones: 2 },
    });
  });

  it("si ha cambiado ella, o sin la base entera, no se borra", async () => {
    const { id, accion, tareas } = await conDosTareas();
    await seRechaza(
      () => borrarAccion(id, accion, tareas, { notas: "Otra" }),
      409,
      cambiada("esta acción", null, { valores: BASE_ACCION, tareas }),
    );
    const noVale = { error: "La petición no es válida.", campos: {} };
    await seRechaza(() => borrarAccion(id, accion, tareas, { tareas: undefined }), 400, noVale);
  });

  it("si le han añadido o quitado una tarea, no se borra y se dice quién", async () => {
    const { id, accion, tareas } = await conDosTareas();
    const [primera = 0, segunda = 0] = tareas;
    const alta = await llamar(
      "POST",
      `/api/nc-proyecto/${id}/acciones/${accion}/tareas`,
      { tarea: "Nueva" },
      { sub: "4" },
    );
    const conNueva = [...tareas, alta.cuerpo.id];
    const ahora = (ids: number[]) =>
      cambiada("esta acción", "Persona Prueba04", { valores: BASE_ACCION, tareas: ids });
    await seRechaza(() => borrarAccion(id, accion, tareas), 409, ahora(conNueva));

    expect((await borrarTarea(id, segunda, BASE, { sub: "4" })).estado).toBe(200);
    const quedan = [primera, alta.cuerpo.id];
    await seRechaza(() => borrarAccion(id, accion, conNueva), 409, ahora(quedan));
    // El orden en que se mandan no cuenta.
    expect((await borrarAccion(id, accion, quedan.toReversed())).estado).toBe(200);
  });
});

type Ids = { id: Id; accion: Id; tarea: Id };
describe.each<
  [caso: string, titulo: string, borrar: (ids: Ids, quien?: Quien) => ReturnType<typeof llamar>]
>([
  [
    "borrar una tarea",
    "Eliminación de Acción Realizada",
    ({ id, tarea }, quien) => borrarTarea(id, tarea, BASE, quien),
  ],
  [
    "borrar una acción",
    "Eliminación de Acción Correctiva",
    ({ id, accion, tarea }, quien) => borrarAccion(id, accion, [Number(tarea)], {}, quien),
  ],
])("%s", (_caso, titulo, borrar) => {
  it("403 a un técnico, 404 si no existe o es de otra NC, y 400 si el identificador no vale", async () => {
    const ids = await conTarea();
    const error = "Solo Calidad y los administradores pueden hacer cambios en No Conformidades.";
    await seRechaza(() => borrar(ids, TECNICO), 403, { error });
    await seRechaza(() => borrar({ ...ids, id: 99_999 }), 404, NO_EXISTE);
    await seRechaza(() => borrar({ ...ids, accion: 999_999, tarea: 999_999 }), 404, NO_EXISTE);
    const { id } = await conTarea();
    await seRechaza(() => borrar({ ...ids, id }), 404, NO_EXISTE);
    const noVale = { error: "Identificador no válido." };
    await seRechaza(() => borrar({ ...ids, id: "x" }), 400, noVale);
  });

  it("en una borrada o en una vinculada, no; en una original, sin cambiar sus vinculadas", async () => {
    const borrada = await conTarea({ borrado: -1 });
    await seRechaza(() => borrar(borrada), 409, {
      error: "Está borrada. Para cambiarla, primero hay que habilitarla.",
    });
    const original = await conTarea();
    const vinculada = await conTarea({ idncasociada: original.id });
    const { codigonoconformidad } = await nc(original.id);
    await seRechaza(() => borrar(vinculada), 409, {
      error: `Está vinculada a ${codigonoconformidad}. Sus acciones y tareas se copiaron al darla de alta y no se pueden cambiar.`,
    });
    const suyas = async () => [
      await nc(vinculada.id),
      (await filas("tbncaccioncorrectivas")).filter((a) => a.idnoconformidad === vinculada.id),
      (await filas("tbncaccionesrealizadas")).filter(
        (t) => t.idaccioncorrectiva === vinculada.accion,
      ),
    ];
    const antes = await suyas();
    expect((await borrar(original)).estado).toBe(200);
    expect(await suyas()).toEqual(antes);
  });

  it("en una cerrada, sí", async () => {
    const id = await nuevaNc({ estado: "Cerrada" });
    const accion = await nuevaAccion(id);
    const tarea = await nuevaTarea(accion);
    const { estado, cuerpo } = await borrar({ id, accion, tarea });
    expect([estado, cuerpo.estadoAntes]).toEqual([200, "Cerrada"]);
  });

  it("firma quien actúa de verdad", async () => {
    const ids = await conTarea();
    const antes = await todo();
    const actor = { actor_id_lanzadera: "4", actor_nombre: "Persona Prueba04", modo: "actuar" };
    expect((await borrar(ids, { suplantacion: actor })).estado).toBe(200);
    expect(await anotado(antes)).toMatchObject([{ usuario: "prueba04" }, { usuario: "prueba04" }]);
  });

  it("si falla la última fila del histórico, no queda nada hecho", async () => {
    const ids = await conTarea();
    await nuevoDocumento({ nc: ids.id }, "Acta");
    await nuevoDocumento({ tarea: ids.tarea }, "Acta");
    await nuevaReplanificacion(ids.id, ids.tarea, "Motivo");
    const antes = await todo();
    await sql`ALTER TABLE noconformidades_legacy.tblog ADD CONSTRAINT falla
      CHECK (idnc IS NULL OR titulo <> ${sql.lit(titulo)}) NOT VALID`.execute(db);
    try {
      expect((await borrar(ids)).estado).toBe(500);
    } finally {
      await sql`ALTER TABLE noconformidades_legacy.tblog DROP CONSTRAINT falla`.execute(db);
    }
    expect(await todo()).toEqual(antes);
  });
});
