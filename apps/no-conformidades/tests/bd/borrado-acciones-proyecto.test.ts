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
/** Lo que da su `/edicion`. */
const edicion = async (nc: Id, que: "acciones" | "tareas", id: Id) =>
  (await llamar("GET", `/api/nc-proyecto/${nc}/${que}/${id}/edicion`)).cuerpo;
/** El de una acción, como va en el 409: con cada tarea entera. */
const edicionConTareas = async (nc: Id, accion: Id) => {
  const suya = await edicion(nc, "acciones", accion);
  const tareas = suya.tareas.map(async (id: number) => ({
    id,
    ...(await edicion(nc, "tareas", id)),
  }));
  return { ...suya, tareas: await Promise.all(tareas) };
};
const HUELLA = `0-${"0".repeat(64)}`;
/** Sin `huella` en `base`, la de ahora; una cualquiera si no se puede leer. */
const conHuella = async (nc: Id, que: "acciones" | "tareas", id: Id, base: Base) =>
  "huella" in base ? base : { huella: (await edicion(nc, que, id)).huella ?? HUELLA, ...base };
const borrarTarea = async (nc: Id, tarea: Id, base: Base = {}, quien?: Quien) =>
  llamar(
    "DELETE",
    `/api/nc-proyecto/${nc}/tareas/${tarea}`,
    { base: { ...BASE, ...(await conHuella(nc, "tareas", tarea, base)) } },
    quien,
  );
const borrarAccion = async (nc: Id, accion: Id, base: Base = {}, quien?: Quien) =>
  llamar(
    "DELETE",
    `/api/nc-proyecto/${nc}/acciones/${accion}`,
    { base: { ...BASE_ACCION, ...(await conHuella(nc, "acciones", accion, base)) } },
    quien,
  );
const editarTarea = (nc: Id, tarea: Id, valores: object, quien?: Quien) =>
  llamar(
    "PUT",
    `/api/nc-proyecto/${nc}/tareas/${tarea}`,
    { base: BASE, valores: { ...BASE, ...valores }, motivo: "Motivo" },
    quien,
  );

const cambiar = (tabla: string, clave: string, id: number, con: Fila) =>
  db
    .withTables<Record<string, Fila>>()
    .updateTable(`noconformidades_legacy.${tabla}`)
    .set(con)
    .where(clave, "=", id)
    .execute();
const quitar = (tabla: string, clave: string, id: number) =>
  db
    .withTables<Record<string, Fila>>()
    .deleteFrom(`noconformidades_legacy.${tabla}`)
    .where(clave, "=", id)
    .execute();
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
    await seRechaza(
      () => borrarTarea(id, tarea, { notas: "Otra" }),
      409,
      cambiada("esta tarea", null, await edicion(id, "tareas", tarea)),
    );
    const noVale = { error: "La petición no es válida.", campos: {} };
    await seRechaza(() => borrarTarea(id, tarea, { inicio: undefined }), 400, noVale);
    await seRechaza(() => borrarTarea(id, tarea, { huella: undefined }), 400, noVale);
    const url = `/api/nc-proyecto/${id}/tareas/${tarea}`;
    await seRechaza(() => llamar("DELETE", url), 400, noVale);
  });

  it("si otra persona la edita antes, no se borra y se dice quién; si la edita después, ya no está", async () => {
    const editada = await conTarea();
    const { huella } = await edicion(editada.id, "tareas", editada.tarea);
    const [guardada, borrado] = await enOrden(bloquearNc(editada.id), [
      () => editarTarea(editada.id, editada.tarea, { notas: "Otra" }, { sub: "4" }),
      () => borrarTarea(editada.id, editada.tarea, { huella }),
    ]);
    expect(guardada?.estado).toBe(200);
    expect(borrado).toEqual({
      estado: 409,
      cuerpo: cambiada("esta tarea", "Persona Prueba04", {
        ...(await edicion(editada.id, "tareas", editada.tarea)),
        valores: { ...BASE, notas: "Otra" },
      }),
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

  it.each<[string, Fila, Fila]>([
    ["la tarea", {}, { naccion: null }],
    ["su acción", { naccion: null }, {}],
  ])(
    "si se repiten y %s no tiene número, se dice «sin número»",
    async (_caso, enAccion, enTarea) => {
      const id = await nuevaNc();
      const accion = await nuevaAccion(id, enAccion);
      const tarea = await nuevaTarea(accion, enTarea);
      await nuevoDocumento({ nc: id }, "Acta");
      const suyos = [
        await nuevoDocumento({ tarea }, "Acta"),
        await nuevoDocumento({ tarea }, "Acta"),
      ];
      expect((await borrarTarea(id, tarea)).estado).toBe(200);
      expect(await Promise.all(suyos.map(documento))).toMatchObject([
        { idnoconformidad: id, documento: "Acta (tarea sin número)" },
        { idnoconformidad: id, documento: "Acta (tarea sin número, 2)" },
      ]);
    },
  );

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
    expect(await borrarAccion(id, accion)).toEqual({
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
    const { id, accion } = await conDosTareas();
    expect((await borrarAccion(id, accion)).estado).toBe(200);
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
      cuerpo: {
        numero: 3,
        valores: BASE_ACCION,
        tareas,
        documentos: 2,
        replanificaciones: 2,
        huella: expect.stringMatching(/^\d+-[0-9a-f]{64}$/),
      },
    });
  });

  it("si ha cambiado ella, o sin la base entera, no se borra", async () => {
    const { id, accion } = await conDosTareas();
    await seRechaza(
      () => borrarAccion(id, accion, { notas: "Otra" }),
      409,
      cambiada("esta acción", null, await edicionConTareas(id, accion)),
    );
    const noVale = { error: "La petición no es válida.", campos: {} };
    await seRechaza(() => borrarAccion(id, accion, { notas: undefined }), 400, noVale);
    await seRechaza(() => borrarAccion(id, accion, { huella: undefined }), 400, noVale);
  });

  it("si le han añadido o quitado una tarea, no se borra y se dice quién", async () => {
    const { id, accion, tareas } = await conDosTareas();
    const [primera = 0, segunda = 0] = tareas;
    const { huella: conDos } = await edicion(id, "acciones", accion);
    const alta = await llamar(
      "POST",
      `/api/nc-proyecto/${id}/acciones/${accion}/tareas`,
      { tarea: "Nueva" },
      { sub: "4" },
    );
    /** Se rechaza la de antes, con lo que hay ahora, que tiene esas tareas; da la huella nueva. */
    const rechazada = async (huella: string, ids: number[]): Promise<string> => {
      const ahora = await edicionConTareas(id, accion);
      expect(ahora.tareas.map((t: { id: number }) => t.id)).toEqual(ids);
      const cuerpo = cambiada("esta acción", "Persona Prueba04", ahora);
      await seRechaza(() => borrarAccion(id, accion, { huella }), 409, cuerpo);
      return ahora.huella;
    };
    const conTres = await rechazada(conDos, [...tareas, alta.cuerpo.id]);

    expect((await borrarTarea(id, segunda, {}, { sub: "4" })).estado).toBe(200);
    const huella = await rechazada(conTres, [primera, alta.cuerpo.id]);
    expect((await borrarAccion(id, accion, { huella })).estado).toBe(200);
  });

  it.each<[string, Fila]>([
    ["el texto", { accioncorrectiva: "Otra" }],
    ["el responsable", { responsable: "prueba02" }],
    ["las notas", { notas: "Otra" }],
    ["las notas, de nada a un texto vacío", { notas: "" }],
    ["el número", { naccion: 9 }],
    ["la fecha", { fechaaccioncorrectiva: "2026-02-02" }],
  ])("si desde que se leyó cambia de ella %s, no se borra", async (_caso, con) => {
    const { id, accion } = await conDosTareas();
    const { huella } = await edicion(id, "acciones", accion);
    await cambiar("tbncaccioncorrectivas", "idaccioncorrectiva", accion, con);
    const ahora = await edicionConTareas(id, accion);
    const cuerpo = cambiada("esta acción", null, ahora);
    // También con los valores de ahora: lo dice la huella.
    const base = { ...ahora.valores, huella };
    await seRechaza(() => borrarAccion(id, accion, base), 409, cuerpo);
  });
});

type Leida = { id: number; accion: number; tarea: number; suyo: number; replanificacion: number };
describe.each<
  [
    caso: string,
    que: string,
    ahora: (ids: Leida) => Promise<Fila>,
    borrar: (ids: Leida, base: Base) => ReturnType<typeof llamar>,
  ]
>([
  [
    "una tarea",
    "esta tarea",
    ({ id, tarea }) => edicion(id, "tareas", tarea),
    ({ id, tarea }, base) => borrarTarea(id, tarea, base),
  ],
  [
    "una acción",
    "esta acción",
    ({ id, accion }) => edicionConTareas(id, accion),
    ({ id, accion }, base) => borrarAccion(id, accion, base),
  ],
])("lo que cambia entre leer %s y confirmar que se borra", (_caso, que, ahora, borrar) => {
  /** Su tarea, con un documento, `suyo`, y una replanificación. */
  const leida = async () => {
    const ids = await conTarea();
    const suyo = await nuevoDocumento({ tarea: ids.tarea }, "Acta");
    const replanificacion = await nuevaReplanificacion(ids.id, ids.tarea, "Uno");
    const todos: Leida = { ...ids, suyo, replanificacion };
    return { ids: todos, huella: (await ahora(todos)).huella };
  };
  const enTarea = (con: Fila) => (ids: Leida) =>
    cambiar("tbncaccionesrealizadas", "idaccionrealizada", ids.tarea, con);
  const enSuyo = (con: Fila) => (ids: Leida) =>
    cambiar("tbncdocumentos", "iddocumento", ids.suyo, con);
  const enReplanificacion = (con: Fila) => (ids: Leida) =>
    cambiar("tbreplanificacionesproyecto", "idreplanificacion", ids.replanificacion, con);

  it.each<[string, (ids: Leida) => Promise<unknown>]>([
    ["el texto de la tarea", enTarea({ accionrealizada: "Otra" })],
    ["su número", enTarea({ naccion: 9 })],
    ["su fecha", enTarea({ fechaaccionrealizada: "2026-02-01T10:20:31" })],
    ["su inicio", enTarea({ fechainicio: "2026-02-04" })],
    ["su fin previsto", enTarea({ fechafinprevista: "2099-02-11" })],
    ["su fin real", enTarea({ fechafinreal: "2026-02-12" })],
    ["sus notas", enTarea({ notas: "Otra" })],
    ["su responsable", enTarea({ responsable: "prueba02" })],
    ["un documento más", ({ tarea }) => nuevoDocumento({ tarea }, "Otro")],
    ["un documento menos", ({ suyo }) => quitar("tbncdocumentos", "iddocumento", suyo)],
    ["el título de un documento", enSuyo({ documento: "Otro" })],
    ["el fichero de un documento", enSuyo({ nombreanexo: "otro.pdf" })],
    ["una replanificación más", ({ id, tarea }) => nuevaReplanificacion(id, tarea, "Dos")],
    [
      "una replanificación menos",
      ({ replanificacion }) =>
        quitar("tbreplanificacionesproyecto", "idreplanificacion", replanificacion),
    ],
    ["el motivo de una replanificación", enReplanificacion({ observaciones: "Otro" })],
    [
      "la fecha de una replanificación",
      enReplanificacion({ fechaprevistareplanificada: "2099-02-11" }),
    ],
  ])("si es %s, no se borra nada y, si no consta, no se dice quién", async (_cambio, hacer) => {
    const { ids, huella } = await leida();
    await hacer(ids);
    await seRechaza(() => borrar(ids, { huella }), 409, cambiada(que, null, await ahora(ids)));
  });

  it("distingue lo que no tiene valor de un texto vacío", async () => {
    const { ids } = await leida();
    await enTarea({ notas: null })(ids);
    const { huella } = await ahora(ids);
    await enTarea({ notas: "" })(ids);
    const base = que === "esta tarea" ? { notas: "", huella } : { huella };
    await seRechaza(() => borrar(ids, base), 409, cambiada(que, null, await ahora(ids)));
  });

  it("lo que se recalcula solo no cuenta, ni lo que se anota de otras", async () => {
    const { ids, huella } = await leida();
    await enTarea({ estado: "PTEREPLANIFICAR" })(ids);
    await cambiar("tbncaccioncorrectivas", "idaccioncorrectiva", ids.accion, {
      estado: "PTEREPLANIFICAR",
      fechainicialminima: "2026-02-03",
      fechafinprevistaultima: "2099-02-10",
      fechafinalultima: "2026-02-12",
    });
    const otra = await conTarea();
    expect((await editarTarea(otra.id, otra.tarea, { notas: "Otra" })).estado).toBe(200);
    expect((await borrar(ids, { huella })).estado).toBe(200);
  });

  it.each([
    ["una fecha de la tarea", { inicio: "2026-02-05" }, "fechainicio", 1],
    [
      "el fin previsto, con su replanificación,",
      { finPrevisto: "2099-05-01" },
      "fechafinprevista",
      2,
    ],
  ])(
    "si otra persona cambia %s antes, no se borra nada y se dice quién; si es después, ya no está",
    async (_cambio, valores, columna, replanificaciones) => {
      const suyas = async ({ accion, tarea, suyo }: Leida) => ({
        acciones: (await filas("tbncaccioncorrectivas")).filter(
          (f) => f.idaccioncorrectiva === accion,
        ),
        tareas: (await filas("tbncaccionesrealizadas")).filter(
          (f) => f.idaccionrealizada === tarea,
        ),
        replanificaciones: (await filas("tbreplanificacionesproyecto")).filter(
          (f) => f.idaccionrealizada === tarea,
        ),
        documento: await documento(suyo),
      });
      const editada = await leida();
      const [guardada, rechazado] = await enOrden(bloquearNc(editada.ids.id), [
        () => editarTarea(editada.ids.id, editada.ids.tarea, valores, { sub: "4" }),
        () => borrar(editada.ids, { huella: editada.huella }),
      ]);
      expect(guardada?.estado).toBe(200);
      const cuerpo = cambiada(que, "Persona Prueba04", await ahora(editada.ids));
      expect(rechazado).toEqual({ estado: 409, cuerpo });
      // Lleva lo que ha cambiado, para enseñarlo.
      const enCuerpo = que === "esta tarea" ? rechazado?.cuerpo : rechazado?.cuerpo.tareas[0];
      expect(enCuerpo).toMatchObject({ valores: { ...BASE, ...valores }, replanificaciones });
      const quedan = await suyas(editada.ids);
      expect(quedan).toMatchObject({
        acciones: [{ accioncorrectiva: "Acción" }],
        tareas: [{ [columna]: `${Object.values(valores)[0]}T00:00:00` }],
        documento: { idnoconformidad: null, documento: "Acta" },
      });
      expect(quedan.replanificaciones).toHaveLength(replanificaciones);

      const borrada = await leida();
      const [hecho, tarde] = await enOrden(bloquearNc(borrada.ids.id), [
        () => borrar(borrada.ids, { huella: borrada.huella }),
        () => editarTarea(borrada.ids.id, borrada.ids.tarea, valores, { sub: "4" }),
      ]);
      expect(hecho?.estado).toBe(200);
      expect(tarde).toEqual({ estado: 404, cuerpo: NO_EXISTE });
      expect(await suyas(borrada.ids)).toMatchObject({
        acciones: que === "esta tarea" ? [{ idaccioncorrectiva: borrada.ids.accion }] : [],
        tareas: [],
        replanificaciones: [],
        documento: { idnoconformidad: borrada.ids.id, documento: "Acta" },
      });
    },
  );

  it("si le añaden un documento, que no se anota, no se culpa a quien la cambió antes de leerla, y se puede confirmar con lo que da el 409", async () => {
    const { ids } = await leida();
    const notas = "Otra";
    expect((await editarTarea(ids.id, ids.tarea, { notas }, { sub: "4" })).estado).toBe(200);
    const deTarea = que === "esta tarea" ? { notas } : {};
    const { huella } = await ahora(ids);
    const nuevo = await nuevoDocumento({ tarea: ids.tarea }, "Nuevo");
    const antes = await todo();
    const { estado, cuerpo } = await borrar(ids, { ...deTarea, huella });
    expect([estado, cuerpo]).toEqual([409, cambiada(que, null, await ahora(ids))]);
    expect(cuerpo.documentos).toBe(2);
    expect(await todo()).toEqual(antes);

    expect((await borrar(ids, { ...deTarea, huella: cuerpo.huella })).estado).toBe(200);
    expect(await documento(nuevo)).toMatchObject({ idnoconformidad: ids.id, documento: "Nuevo" });
  });
});

type Ids = { id: Id; accion: Id; tarea: Id };
describe.each<
  [caso: string, titulo: string, borrar: (ids: Ids, quien?: Quien) => ReturnType<typeof llamar>]
>([
  [
    "borrar una tarea",
    "Eliminación de Acción Realizada",
    ({ id, tarea }, quien) => borrarTarea(id, tarea, {}, quien),
  ],
  [
    "borrar una acción",
    "Eliminación de Acción Correctiva",
    ({ id, accion }, quien) => borrarAccion(id, accion, {}, quien),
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

  it("en una NC cerrada se puede, como en el Access, y tbncaravisos se queda como está, como hace el Access", async () => {
    const id = await nuevaNc({ estado: "Cerrada" });
    const accion = await nuevaAccion(id);
    const tarea = await nuevaTarea(accion);
    await insertar("tbncaravisos", "id", { id: tarea, idar: tarea });
    const avisos = await filas("tbncaravisos");
    const { estado, cuerpo } = await borrar({ id, accion, tarea });
    expect([estado, cuerpo.estadoAntes]).toEqual([200, "Cerrada"]);
    const quedan = await filas("tbncaccionesrealizadas");
    expect(quedan.filter((t) => t.idaccionrealizada === tarea)).toEqual([]);
    expect(await filas("tbncaravisos")).toEqual(avisos);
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
