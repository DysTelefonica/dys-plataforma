import { createLogger } from "@dys/registro";
import type { FastifyInstance } from "fastify";
import { type Kysely, sql } from "kysely";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "../../src/server/app.js";
import { loadConfig } from "../../src/server/config.js";
import { createDb, type Database } from "../../src/server/db.js";
import { sembrar } from "../../src/server/seed-datos.js";
import type { EdicionNc, ValoresNc } from "../../src/shared/edicion-proyecto.js";
import { CABECERA_PASE, type Claves, crearClaves, firmarPase } from "../ayudas.js";
import { type BdTemporal, crearBd } from "./pg.js";

type Fila = Record<string, unknown>;
const TABLA = "noconformidades_legacy.tbnoconformidades";

const logger = createLogger({ serviceName: "prueba", environment: "test", enabled: false });
let bd: BdTemporal;
let db: Kysely<Database>;
let claves: Claves;
let app: FastifyInstance;
beforeAll(async () => {
  bd = await crearBd(true);
  await sembrar(bd.db, "2026-03-15");
  db = bd.db.withTables<Database>();
  await sql`INSERT INTO expedientes_legacy.tbexpedientes (idexpediente, codexp, titulo)
    VALUES (31, 'EXP-PRUEBA-31', 'Sin jurídicas ni personas')`.execute(db);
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

type Quien = { sub?: string; permiso?: string; suplantacion?: object };
const llamar = async (
  method: "GET" | "PUT",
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
const abrir = async (id: number): Promise<EdicionNc> => {
  const { estado, cuerpo } = await llamar("GET", `/api/nc-proyecto/${id}/edicion`);
  expect(estado).toBe(200);
  return cuerpo;
};
const guardar = (id: number, base: ValoresNc, cambios: object, quien?: Quien) =>
  llamar("PUT", `/api/nc-proyecto/${id}`, { base, valores: { ...base, ...cambios } }, quien);
/** Se abre y se guarda sin que nadie la toque en medio. */
const editar = async (id: number, cambios: object, quien?: Quien) =>
  guardar(id, (await abrir(id)).valores, cambios, quien);

/** Lo que el Access guardó hace tiempo: los datos de su expediente ya no son los de hoy. */
const GUARDADA = {
  idexpediente: 1,
  codexp: "EXP-ANTIGUO",
  expediente: "EXP-ANTIGUO",
  nemotecnico: "ANTIGUO",
  juridica: "Jurídica antigua",
  juridicaexp: "Jurídica de Expedientes",
  responsablecalidad: "Persona Prueba03",
  responsabletelefonica: "prueba01",
  descripcion: "Descripción",
  causa: "Causa antigua",
  causayanalisraiz: "Causa",
  idtipo: 1,
  entidadresponsable: "Telefónica",
  detectadopor: "Cliente",
  fechaapertura: "2026-02-01",
  requiereacr: 0,
  requierecontroleficacia: "Sí",
  fechaprevistacontroleficacia: "2099-06-01",
  controleficacia: "Control",
  codconcesionasociada: "Concesión",
  notas: "Notas",
  estado: "REGISTRADA",
  cerrada: "Sí",
};
const CON_NO = {
  requierecontroleficacia: "No",
  fechaprevistacontroleficacia: null,
  controleficacia: null,
  motivonorequierecontroleficacia: "Motivo",
};
let siguiente = 100;
const nueva = async (cambios: Fila = {}): Promise<number> => {
  const { idnoconformidad } = await db
    .withTables<{ [TABLA]: Fila }>()
    .insertInto(TABLA)
    .values({ ...GUARDADA, codigonoconformidad: `NC0${siguiente++}`, ...cambios })
    .returning("idnoconformidad")
    .executeTakeFirstOrThrow();
  return Number(idnoconformidad);
};
/** Con una acción y una tarea; `fin`, su fecha de fin real. */
const conTarea = async (cambios: Fila, prevista: string, fin: string | null) => {
  const id = await nueva(cambios);
  await sql`WITH a AS (
      INSERT INTO noconformidades_legacy.tbncaccioncorrectivas
        (idnoconformidad, naccion, accioncorrectiva, fechaaccioncorrectiva)
      VALUES (${id}, 1, 'Acción', '2026-02-01') RETURNING idaccioncorrectiva)
    INSERT INTO noconformidades_legacy.tbncaccionesrealizadas
      (idaccioncorrectiva, naccion, fechainicio, fechafinprevista, fechafinreal)
    SELECT idaccioncorrectiva, 1, '2026-02-01', ${prevista}::date, ${fin}::date FROM a`.execute(db);
  return id;
};
const cambiar = (id: number, cambios: Fila) =>
  db
    .withTables<{ [TABLA]: Fila }>()
    .updateTable(TABLA)
    .set(cambios)
    .where("idnoconformidad", "=", id)
    .execute();

const filas = async (tabla: string, columna: string, id: number) =>
  (
    await sql<{ fila: Fila }>`
      SELECT to_jsonb(t) AS fila FROM ${sql.table(`noconformidades_legacy.${tabla}`)} t
      WHERE ${sql.ref(columna)} = ${id} ORDER BY 1`.execute(db)
  ).rows.map((r) => r.fila);
const fila = async (id: number) =>
  (await filas("tbnoconformidades", "idnoconformidad", id))[0] as Fila;
const historial = (id: number) => filas("tblog", "idnc", id);
const titulos = async (id: number) => (await historial(id)).map((l) => l.titulo);

/** Lo que se guarda del expediente 1 en cualquier edición, y lo que se guarda siempre. */
const DE_HOY = {
  codexp: "EXP-PRUEBA-01",
  expediente: "EXP-PRUEBA-01",
  nemotecnico: "PRUEBA UNO",
  juridica: "Jurídica Prueba A",
  juridicaexp: "Jurídica Prueba A",
  requiereacr: -1,
  causa: "Causa",
};
const DEL_2 = {
  idexpediente: 2,
  codexp: "EXP-PRUEBA-02",
  expediente: "EXP-PRUEBA-02",
  nemotecnico: "PRUEBA DOS",
  juridica: "Jurídica Prueba A|Jurídica Prueba B",
  juridicaexp: "Jurídica Prueba A|Jurídica Prueba B",
};

/** Lo rechaza con esa respuesta y no queda nada escrito. */
const seRechaza = async (id: number, cambios: object, estado: number, cuerpo: object) => {
  const antes = [await fila(id), await historial(id)];
  expect(await editar(id, cambios)).toEqual({ estado, cuerpo });
  expect([await fila(id), await historial(id)]).toEqual(antes);
};
const mal = (campos: object) => ({
  error: "Faltan datos o hay alguno que no es válido.",
  campos,
});

describe("lo que se abre para editar", () => {
  it("los campos del alta como están guardados, y su expediente", async () => {
    const id = await nueva({ requierecontroleficacia: "sí" });
    expect(await abrir(id)).toEqual({
      codigo: expect.stringMatching(/^NC0\d{3}$/),
      vinculadaA: null,
      valores: {
        idExpediente: 1,
        descripcion: "Descripción",
        causa: "Causa",
        idTipo: 1,
        fechaApertura: "2026-02-01",
        detectadoPor: "Cliente",
        entidadResponsable: "Telefónica",
        responsableCalidad: "Persona Prueba03",
        jefeProyecto: "prueba01",
        requiereControlEficacia: "Sí",
        fechaPrevistaControlEficacia: "2099-06-01",
        controlEficacia: "Control",
        motivoNoRequiereControlEficacia: "",
        vehiculo: "",
        concesion: "Concesión",
      },
      expediente: expect.objectContaining({ id: 1, codexp: "EXP-PRUEBA-01" }),
    });
  });

  it("404 si no existe, también al guardar; 403 a un técnico", async () => {
    const id = await nueva();
    const { valores } = await abrir(id);
    const noExiste = { estado: 404, cuerpo: { error: "No existe o ya no está." } };
    expect(await llamar("GET", "/api/nc-proyecto/99999/edicion")).toEqual(noExiste);
    expect(await guardar(99_999, valores, { causa: "Otra" })).toEqual(noExiste);

    const tecnico = { sub: "1", permiso: "EsUsuarioTecnico" };
    const antes = await fila(id);
    const lectura = await llamar("GET", `/api/nc-proyecto/${id}/edicion`, undefined, tecnico);
    expect([lectura.estado, lectura.cuerpo]).toEqual([
      403,
      { error: "Solo Calidad y los administradores cambian no conformidades." },
    ]);
    expect((await guardar(id, valores, { causa: "Otra" }, tecnico)).estado).toBe(403);
    expect(await fila(id)).toEqual(antes);
  });
});

describe("lo que se guarda", () => {
  it("el texto que no se cambia se queda como estaba, con sus saltos y espacios; el que se cambia, como en el Access", async () => {
    const viejo = " Una\nDos ";
    const id = await nueva({
      ...CON_NO,
      descripcion: viejo,
      causayanalisraiz: viejo,
      motivonorequierecontroleficacia: viejo,
    });
    expect((await editar(id, { descripcion: "Tres\nCuatro" })).estado).toBe(200);
    expect(await fila(id)).toMatchObject({
      descripcion: "Tres\r\nCuatro",
      causayanalisraiz: viejo,
      motivonorequierecontroleficacia: viejo,
    });
    expect((await editar(id, { causa: "Cinco" })).estado).toBe(200);
    expect(await fila(id)).toMatchObject({
      descripcion: "Tres\r\nCuatro",
      causayanalisraiz: "Cinco",
      motivonorequierecontroleficacia: viejo,
    });
  });

  it("una edición corriente: la fila entera y una entrada con lo que cambia", async () => {
    // Un motivo que quedó de antes: el Access no lo toca si sigue en «Sí».
    const id = await nueva({ motivonorequierecontroleficacia: "Motivo antiguo" });
    const antes = await fila(id);
    const { estado, cuerpo } = await editar(id, {
      descripcion: " La 'nueva'; sigue ",
      vehiculo: "Vehículo",
      concesion: "",
    });
    expect([estado, cuerpo]).toEqual([
      200,
      { codigo: antes.codigonoconformidad, estadoAntes: "REGISTRADA", estado: "REGISTRADA" },
    ]);
    expect(await fila(id)).toEqual({
      ...antes,
      ...DE_HOY,
      descripcion: "La nueva: sigue",
      vehiculo: "Vehículo",
      codconcesionasociada: null,
    });
    expect(await historial(id)).toEqual([
      expect.objectContaining({
        titulo: "Edición de NC/Obs",
        usuario: "prueba03",
        linea: [
          "",
          "Edición de No Conformidad",
          "Juridica_Inicial:Jurídica antigua|Juridica_Final:Jurídica Prueba A",
          "EXPEDIENTE_Inicial:EXP-ANTIGUO|EXPEDIENTE_Final:EXP-PRUEBA-01",
          "VEHICULO_Inicial:NULL|VEHICULO_Final:Vehículo",
          "DESCRIPCION_Inicial:Descripción|DESCRIPCION_Final:La nueva: sigue",
          "CAUSA_Inicial:Causa antigua|CAUSA_Final:Causa",
          "RequiereACR_Inicial:Falso|RequiereACR_Final:Verdadero",
          "CodExp_Inicial:EXP-ANTIGUO|CodExp_Final:EXP-PRUEBA-01",
          "Nemotecnico_Inicial:ANTIGUO|Nemotecnico_Final:PRUEBA UNO",
          "JuridicaExp_Inicial:Jurídica de Expedientes|JuridicaExp_Final:Jurídica Prueba A",
          "CodConcesionAsociada_Inicial:Concesión|CodConcesionAsociada_Final:NULL",
        ].join("\r\n"),
      }),
    ]);
  });

  it("con otro expediente, sus datos", async () => {
    const id = await nueva();
    const antes = await fila(id);
    expect((await editar(id, { idExpediente: 2 })).estado).toBe(200);
    expect(await fila(id)).toEqual({ ...antes, ...DE_HOY, ...DEL_2 });
  });

  it("las dos jurídicas se quedan sin valor si el expediente ya no tiene ninguna", async () => {
    const id = await nueva({ idexpediente: 31 });
    expect((await editar(id, { causa: "Otra" })).estado).toBe(200);
    expect(await fila(id)).toMatchObject({ juridica: null, juridicaexp: null });
  });

  it("sin jefe de proyecto, se guarda el que llega, y vacío se queda vacío", async () => {
    const id = await nueva({ responsabletelefonica: null });
    expect((await abrir(id)).valores.jefeProyecto).toBe("");
    expect((await editar(id, { causa: "Otra" })).estado).toBe(200);
    expect(await fila(id)).toMatchObject({ responsabletelefonica: null });
    expect((await editar(id, { jefeProyecto: "prueba01" })).estado).toBe(200);
    expect(await fila(id)).toMatchObject({ responsabletelefonica: "prueba01" });
  });

  it("de «Sí» a «No»: se vacía todo el control y se guarda el motivo", async () => {
    const id = await nueva({
      fechacontroleficacia: "2026-03-01",
      resultadocontroleficacia: "Resultado",
      conformecontroleficacia: "Sí",
    });
    const antes = await fila(id);
    const { estado } = await editar(id, {
      requiereControlEficacia: "No",
      motivoNoRequiereControlEficacia: "Motivo nuevo",
    });
    expect(estado).toBe(200);
    expect(await fila(id)).toEqual({
      ...antes,
      ...DE_HOY,
      requierecontroleficacia: "No",
      fechaprevistacontroleficacia: null,
      controleficacia: null,
      fechacontroleficacia: null,
      resultadocontroleficacia: null,
      conformecontroleficacia: null,
      motivonorequierecontroleficacia: "Motivo nuevo",
    });
    expect(await titulos(id)).toEqual(["Edición de NC/Obs"]);
  });

  it("de «No» a «Sí»: se vacía el motivo, se guarda el plan y se anota el control", async () => {
    const id = await nueva(CON_NO);
    const antes = await fila(id);
    const { estado } = await editar(id, {
      requiereControlEficacia: "Sí",
      fechaPrevistaControlEficacia: "2099-07-01",
      controlEficacia: "Plan",
    });
    expect(estado).toBe(200);
    expect(await fila(id)).toEqual({
      ...antes,
      ...DE_HOY,
      requierecontroleficacia: "Sí",
      fechaprevistacontroleficacia: "2099-07-01T00:00:00",
      controleficacia: "Plan",
      motivonorequierecontroleficacia: null,
    });
    const [edicion, control, ...mas] = await historial(id);
    expect([edicion?.titulo, control?.titulo, mas]).toEqual([
      "Edición de NC/Obs",
      "Registrar Control de Eficacia",
      [],
    ]);
    // El Access anota el control con el texto de un alta: todos los campos.
    expect(control?.linea).toMatch(/^\r\nAlta de No Conformidad\r\nIDNoConformidad:/);
    expect(control?.linea).toContain("\r\nFechaPrevistaControlEficacia:01/07/2099\r\n");
  });

  it.each<[string, Fila, object]>([
    ["al pasar a «Sí» sin plan", CON_NO, { requiereControlEficacia: "Sí" }],
    ["al cambiar solo la fecha prevista", {}, { fechaPrevistaControlEficacia: "2099-08-01" }],
    ["al cambiar solo el texto", {}, { controlEficacia: "Otro" }],
  ])("el control se anota aparte %s", async (_caso, guardada, cambios) => {
    const id = await nueva(guardada);
    expect((await editar(id, cambios)).estado).toBe(200);
    expect(await titulos(id)).toEqual(["Edición de NC/Obs", "Registrar Control de Eficacia"]);
  });

  it("dice el estado de antes y el de después: aquí, deja de estar cerrada", async () => {
    const id = await conTarea({ ...CON_NO, estado: "Cerrada" }, "2026-02-10", "2026-02-10");
    const { cuerpo } = await editar(id, { requiereControlEficacia: "Sí" });
    expect(cuerpo).toMatchObject({ estadoAntes: "Cerrada", estado: "CERRADAPTECE" });
    expect(await fila(id)).toMatchObject({
      estado: "CERRADAPTECE",
      fprevcierre: "2026-02-10T00:00:00",
      fechacierre: "2026-02-10T00:00:00",
    });
  });

  it("con el control conforme y una tarea sin terminar, guarda todo y no queda cerrada", async () => {
    // Diferencia aceptada con el Access, la número 38: él rechaza el plan (OP:1061-1066).
    const control = {
      fechacontroleficacia: "2026-03-01",
      resultadocontroleficacia: "Resultado",
      conformecontroleficacia: "Sí",
    };
    const id = await conTarea({ ...control, estado: "Cerrada" }, "2099-01-01", null);
    const antes = await fila(id);
    const { estado, cuerpo } = await editar(id, {
      causa: "Otra",
      fechaPrevistaControlEficacia: "2099-07-01",
      controlEficacia: "Plan",
    });
    expect([estado, cuerpo]).toEqual([
      200,
      { codigo: antes.codigonoconformidad, estadoAntes: "Cerrada", estado: "ENEJECUCION" },
    ]);
    expect(await fila(id)).toEqual({
      ...antes,
      ...DE_HOY,
      causa: "Otra",
      causayanalisraiz: "Otra",
      fechaprevistacontroleficacia: "2099-07-01T00:00:00",
      controleficacia: "Plan",
      estado: "ENEJECUCION",
      fprevcierre: "2099-01-01T00:00:00",
      cerrada: "No",
    });
    expect(await titulos(id)).toEqual(["Edición de NC/Obs", "Registrar Control de Eficacia"]);
  });

  it("vale lo que ya no se ofrece, si no se cambia", async () => {
    const antiguos = {
      responsablecalidad: "Persona Prueba08",
      responsabletelefonica: "prueba99",
      detectadopor: "Texto libre",
      entidadresponsable: "Otra",
      idtipo: 77,
    };
    const id = await nueva(antiguos);
    expect((await editar(id, { vehiculo: "Vehículo" })).estado).toBe(200);
    expect(await fila(id)).toMatchObject({ ...antiguos, vehiculo: "Vehículo" });
  });

  it("firma quien actúa de verdad", async () => {
    const id = await nueva();
    const actor = { actor_id_lanzadera: "4", actor_nombre: "Persona Prueba04", modo: "actuar" };
    expect((await editar(id, { causa: "Otra" }, { suplantacion: actor })).estado).toBe(200);
    expect(await historial(id)).toMatchObject([{ usuario: "prueba04" }]);
  });
});

describe("lo que se rechaza, sin guardar nada", () => {
  it("lo mismo que en el alta, todo a la vez", async () => {
    await seRechaza(
      await nueva(),
      {
        idExpediente: 999,
        descripcion: "'",
        causa: " ",
        idTipo: 999,
        fechaApertura: "2026-02-30",
        detectadoPor: "Otro",
        entidadResponsable: "Otra",
        responsableCalidad: "Persona Prueba01",
        jefeProyecto: "prueba99",
        requiereControlEficacia: "No",
      },
      400,
      mal({
        idExpediente: "Elija un expediente",
        descripcion: "Escriba la descripción",
        causa: "Escriba la causa raíz",
        idTipo: "Elija la tipología",
        fechaApertura: "Ponga la fecha de apertura",
        detectadoPor: "Diga quién la ha detectado",
        entidadResponsable: "Elija la entidad responsable",
        responsableCalidad: "Elija el responsable de Calidad",
        jefeProyecto: "Elija un jefe de proyecto de la lista",
        motivoNoRequiereControlEficacia: "Escriba el motivo de que no requiera control de eficacia",
      }),
    );
  });

  it("un campo obligatorio que ya estaba vacío", async () => {
    const id = await nueva({ responsablecalidad: null });
    const campos = { responsableCalidad: "Elija el responsable de Calidad" };
    await seRechaza(id, { vehiculo: "Vehículo" }, 400, mal(campos));
  });

  it("una apertura posterior a la fecha prevista de cierre, aunque ya estuviera así", async () => {
    const campos = {
      fechaApertura: "La fecha de apertura no puede ser posterior a la fecha prevista de cierre",
    };
    const id = await conTarea({}, "2026-02-10", null);
    await seRechaza(id, { fechaApertura: "2026-02-11" }, 400, mal(campos));
    expect((await editar(id, { fechaApertura: "2026-02-10" })).estado).toBe(200);
    const antigua = await conTarea({ fechaapertura: "2026-02-20" }, "2026-02-10", null);
    await seRechaza(antigua, { vehiculo: "Vehículo" }, 400, mal(campos));
  });

  it("vaciar el plan de un control que ya tiene resultado", async () => {
    const vacio = { fechaPrevistaControlEficacia: "", controlEficacia: " " };
    const id = await nueva({ resultadocontroleficacia: "Resultado" });
    const campos = {
      fechaPrevistaControlEficacia: "Ponga la fecha prevista",
      controlEficacia: "Escriba en qué consiste el control",
    };
    await seRechaza(id, vacio, 400, mal(campos));
    expect((await editar(await nueva(), vacio)).estado).toBe(200);
  });

  it("un expediente que ya no existe: no se inventan sus datos", async () => {
    const id = await nueva({ idexpediente: 999 });
    const campos = { idExpediente: "Elija un expediente" };
    await seRechaza(id, { causa: "Otra" }, 400, mal(campos));
    const vinculada = await nueva({ idexpediente: 999, idncasociada: await nueva() });
    await seRechaza(vinculada, { descripcion: "Otra" }, 400, mal(campos));
  });

  it("una borrada", async () => {
    const id = await nueva({ borrado: -1 });
    const error = "Está borrada. Para cambiarla, primero hay que habilitarla.";
    await seRechaza(id, { causa: "Otra" }, 409, { error });
  });

  it("nada que guardar", async () => {
    await seRechaza(await nueva(), { vehiculo: " " }, 409, {
      error: "No hay cambios que guardar.",
    });
  });

  it("una base que no trae todos los campos", async () => {
    const id = await nueva();
    const payload = { base: { causa: "Causa" }, valores: {} };
    expect(await llamar("PUT", `/api/nc-proyecto/${id}`, payload)).toEqual({
      estado: 400,
      cuerpo: { error: "La petición no es válida.", campos: {} },
    });
  });

  it("si falla la última fila del histórico, no queda ni el cambio ni la primera", async () => {
    const id = await nueva();
    const antes = await fila(id);
    await sql`ALTER TABLE noconformidades_legacy.tblog ADD CONSTRAINT falla
      CHECK (titulo <> 'Registrar Control de Eficacia') NOT VALID`.execute(db);
    try {
      expect((await editar(id, { controlEficacia: "Otro" })).estado).toBe(500);
    } finally {
      await sql`ALTER TABLE noconformidades_legacy.tblog DROP CONSTRAINT falla`.execute(db);
    }
    expect([await fila(id), await historial(id)]).toEqual([antes, []]);
  });
});

describe("dos personas a la vez", () => {
  it("el mismo campo: una guarda y la otra recibe lo que hay ahora", async () => {
    const id = await nueva();
    const { valores } = await abrir(id);
    // Con la NC bloqueada, las dos esperan a la vez.
    const { lanzadas } = await db.transaction().execute(async (trx) => {
      await sql`SELECT 1 FROM noconformidades_legacy.tbnoconformidades
        WHERE idnoconformidad = ${id} FOR UPDATE`.execute(trx);
      const lanzadas = Promise.all([
        guardar(id, valores, { causa: "Una" }, { sub: "3" }),
        guardar(id, valores, { causa: "Otra" }, { sub: "4" }),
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
    const [causa, quien] =
      respuestas[0].estado === 200 ? ["Una", "Persona Prueba03"] : ["Otra", "Persona Prueba04"];
    expect(respuestas.find((r) => r.estado === 409)?.cuerpo).toEqual({
      error: `No se ha grabado: ${quien} ha cambiado esta no conformidad.`,
      codigo: "cambiada",
      quien,
      cuando: expect.stringMatching(/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d$/),
      valores: { ...valores, causa },
    });
    expect((await fila(id)).causayanalisraiz).toBe(causa);
    expect(await titulos(id)).toEqual(["Edición de NC/Obs"]);
  });

  it("campos distintos: la segunda tampoco guarda", async () => {
    const id = await nueva();
    const { valores } = await abrir(id);
    expect((await guardar(id, valores, { causa: "Otra" })).estado).toBe(200);
    const antes = [await fila(id), await historial(id)];
    const segunda = await guardar(id, valores, { vehiculo: "Vehículo" }, { sub: "4" });
    expect([segunda.estado, segunda.cuerpo.quien]).toEqual([409, "Persona Prueba03"]);
    expect([await fila(id), await historial(id)]).toEqual(antes);
  });

  it("sin nada en el histórico no se sabe quién ha sido", async () => {
    const id = await nueva();
    const { valores } = await abrir(id);
    await cambiar(id, { vehiculo: "Vehículo" });
    expect(await guardar(id, valores, { causa: "Otra" })).toEqual({
      estado: 409,
      cuerpo: {
        error: "No se ha grabado: otra persona ha cambiado esta no conformidad.",
        codigo: "cambiada",
        quien: null,
        cuando: null,
        valores: { ...valores, vehiculo: "Vehículo" },
      },
    });
  });

  it("un cambio de estado, de fechas o de notas no impide guardar", async () => {
    const id = await nueva();
    const { valores } = await abrir(id);
    await cambiar(id, { estado: "ENEJECUCION", notas: "Otras", fprevcierre: "2026-05-01" });
    expect((await guardar(id, valores, { causa: "Otra" })).estado).toBe(200);
    expect(await fila(id)).toMatchObject({ causayanalisraiz: "Otra", notas: "Otras" });
  });
});

describe("una vinculada", () => {
  const DE_LA_ORIGINAL = {
    causayanalisraiz: "Causa de la original",
    idtipo: 2,
    entidadresponsable: "Cliente",
    vehiculo: "Vehículo de la original",
    fechaprevistacontroleficacia: "2099-09-01",
    controleficacia: "Control de la original",
    motivonorequierecontroleficacia: "Motivo de la original",
  };
  const vincular = async (cambios: Fila = {}) => {
    const original = await nueva(DE_LA_ORIGINAL);
    return { original, id: await nueva({ idncasociada: original, ...cambios }) };
  };

  it("enseña lo que tiene ahora la original", async () => {
    const { original, id } = await vincular();
    const deLaOriginal = {
      causa: "Causa de la original",
      idTipo: 2,
      entidadResponsable: "Cliente",
      requiereControlEficacia: "Sí",
      fechaPrevistaControlEficacia: "2099-09-01",
      controlEficacia: "Control de la original",
      motivoNoRequiereControlEficacia: "Motivo de la original",
      vehiculo: "Vehículo de la original",
    };
    const codigo = (await fila(original)).codigonoconformidad;
    expect(await abrir(id)).toMatchObject({
      vinculadaA: { id: original, codigo },
      valores: { descripcion: "Descripción", ...deLaOriginal },
    });
    await cambiar(original, { causayanalisraiz: "Causa nueva" });
    expect((await abrir(id)).valores.causa).toBe("Causa nueva");
  });

  it("guarda solo sus campos; los de la original ni se escriben, ni se validan, ni chocan", async () => {
    const { original, id } = await vincular();
    const antes = await fila(id);
    const { valores } = await abrir(id);
    await cambiar(original, { causayanalisraiz: "Cambiada en medio" });
    const deLaOriginal = await fila(original);
    const { estado } = await guardar(id, valores, {
      descripcion: "Suya",
      detectadoPor: "RAC",
      concesion: "Otra concesión",
      fechaApertura: "2026-02-05",
      responsableCalidad: "Persona Prueba04",
      jefeProyecto: "prueba04",
      causa: "",
      idTipo: 999,
      entidadResponsable: "",
      vehiculo: "Otro",
      requiereControlEficacia: "No",
    });
    expect(estado).toBe(200);
    expect(await fila(id)).toEqual({
      ...antes,
      ...DE_HOY,
      causa: antes.causa,
      descripcion: "Suya",
      detectadopor: "RAC",
      codconcesionasociada: "Otra concesión",
      fechaapertura: "2026-02-05T00:00:00",
      responsablecalidad: "Persona Prueba04",
    });
    expect(await fila(original)).toEqual(deLaOriginal);
    expect(await titulos(id)).toEqual(["Edición de NC/Obs"]);
  });

  it("el jefe de proyecto solo lo cambia otro expediente", async () => {
    const { id } = await vincular();
    const antes = await fila(id);
    await seRechaza(id, { jefeProyecto: "prueba04", causa: "Otra" }, 409, {
      error: "No hay cambios que guardar.",
    });
    expect((await editar(id, { idExpediente: 2, jefeProyecto: "prueba04" })).estado).toBe(200);
    expect(await fila(id)).toEqual({
      ...antes,
      ...DE_HOY,
      ...DEL_2,
      causa: antes.causa,
      responsabletelefonica: "prueba02",
    });
  });

  it("sin jefe de proyecto, toma el del expediente al guardar, aunque sea lo único; vacía no se puede dejar", async () => {
    const { id } = await vincular({ responsabletelefonica: null });
    const { id: sola } = await vincular({ responsabletelefonica: null });
    await seRechaza(id, { causa: "Otra" }, 409, { error: "No hay cambios que guardar." });
    expect((await editar(id, { descripcion: "Otra", jefeProyecto: "" })).estado).toBe(200);
    expect(await fila(id)).toMatchObject({ responsabletelefonica: "prueba01" });
    expect((await historial(id))[0]?.linea).toContain(
      "RESPONSABLETELEFONICA_Inicial:NULL|RESPONSABLETELEFONICA_Final:prueba01",
    );
    // Lo que se propone al abrirla. Se guarda el del expediente, llegue lo que llegue.
    expect((await editar(sola, { jefeProyecto: "prueba04" })).estado).toBe(200);
    expect(await fila(sola)).toMatchObject({ responsabletelefonica: "prueba01" });
  });

  it("si el expediente tampoco tiene jefe de proyecto, no hay nada que guardar", async () => {
    const { id } = await vincular({ responsabletelefonica: null, idexpediente: 31 });
    await seRechaza(id, { jefeProyecto: "prueba04" }, 409, {
      error: "No hay cambios que guardar.",
    });
    expect((await editar(id, { descripcion: "Otra" })).estado).toBe(200);
    expect(await fila(id)).toMatchObject({ responsabletelefonica: null });
  });

  it("al cambiar la descripción se guarda como la de cualquier otra", async () => {
    const { id } = await vincular({ descripcion: " Tal; 'cual' " });
    expect((await editar(id, { concesion: "Otra" })).estado).toBe(200);
    expect(await fila(id)).toMatchObject({ descripcion: " Tal; 'cual' " });
    expect((await editar(id, { descripcion: " La 'nueva'; sigue " })).estado).toBe(200);
    expect(await fila(id)).toMatchObject({ descripcion: "La nueva: sigue" });
  });

  it("no puede abrirse antes que la original, salvo que ya estuviera así", async () => {
    const { id } = await vincular();
    await seRechaza(
      id,
      { fechaApertura: "2026-01-31" },
      400,
      mal({ fechaApertura: "No puede ser anterior a la de la original, 01/02/2026" }),
    );
    const { id: antigua } = await vincular({ fechaapertura: "2026-01-15" });
    expect((await editar(antigua, { descripcion: "Otra" })).estado).toBe(200);
  });
});
