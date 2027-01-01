import { createLogger } from "@dys/registro";
import type { FastifyInstance } from "fastify";
import { type Kysely, sql } from "kysely";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "../../src/server/app.js";
import { loadConfig } from "../../src/server/config.js";
import { createDb, type Database } from "../../src/server/db.js";
import { hoyEnMadrid } from "../../src/server/fechas.js";
import { sembrar } from "../../src/server/seed-datos.js";
import type { ValoresControl } from "../../src/shared/control-eficacia.js";
import type { FichaNc } from "../../src/shared/ficha-proyecto.js";
import { CABECERA_PASE, type Claves, crearClaves, firmarPase } from "../ayudas.js";
import { type BdTemporal, crearBd } from "./pg.js";

type Fila = Record<string, unknown>;
const TABLA = "noconformidades_legacy.tbnoconformidades";
const PLAN = "Registrar Control de Eficacia";
const RESULTADO = "Registrar Resultado de Control de Eficacia";
const ELIMINACION = "Registrar Eliminación de Resultado de Control de Eficacia";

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
const guardar = (id: number, base: ValoresControl, cambios: object, quien?: Quien) =>
  llamar(
    "PUT",
    `/api/nc-proyecto/${id}/control-eficacia`,
    { base, valores: { ...base, ...cambios } },
    quien,
  );

/** Lo que se está viendo en las NC de estas pruebas: el plan y, si lo tiene, el resultado. */
const CON_PLAN: ValoresControl = {
  fechaPrevista: "2099-06-01",
  control: "Control",
  fecha: "",
  resultado: "",
  conforme: "",
};
const CONFORME = { fecha: "2026-03-01", resultado: "Resultado", conforme: "Sí" };
const SIN_RESULTADO = { fecha: "", resultado: "", conforme: "" };
const FILA_CONFORME = {
  fechacontroleficacia: "2026-03-01",
  resultadocontroleficacia: "Resultado",
  conformecontroleficacia: "Sí",
  estado: "Cerrada",
};
const FILA_SIN_RESULTADO = {
  fechacontroleficacia: null,
  resultadocontroleficacia: null,
  conformecontroleficacia: null,
};

let siguiente = 100;
/** Con el estado al día. `acciones`: de cada una, el fin real de sus tareas; de serie, una con su tarea terminada. */
const nueva = async (cambios: Fila = {}, acciones: (string | null)[][] = [["2026-02-10"]]) => {
  const { idnoconformidad } = await db
    .withTables<{ [TABLA]: Fila }>()
    .insertInto(TABLA)
    .values({
      codigonoconformidad: `NC0${siguiente++}`,
      expediente: "EXP-PRUEBA-01",
      requierecontroleficacia: "Sí",
      fechaprevistacontroleficacia: "2099-06-01",
      controleficacia: "Control",
      notas: "Notas",
      estado: "CERRADAPTECE",
      fprevcierre: "2026-02-10",
      fechacierre: "2026-02-10",
      cerrada: "Sí",
      ...cambios,
    })
    .returning("idnoconformidad")
    .executeTakeFirstOrThrow();
  const id = Number(idnoconformidad);
  for (const [i, tareas] of acciones.entries()) {
    const { rows } = await sql<{ accion: number }>`
      INSERT INTO noconformidades_legacy.tbncaccioncorrectivas
        (idnoconformidad, naccion, accioncorrectiva, fechaaccioncorrectiva)
      VALUES (${id}, ${i + 1}, ${`Acción ${i + 1}`}, '2026-02-01')
      RETURNING idaccioncorrectiva AS accion`.execute(db);
    for (const [j, fin] of tareas.entries()) {
      await sql`INSERT INTO noconformidades_legacy.tbncaccionesrealizadas
          (idaccioncorrectiva, naccion, fechainicio, fechafinprevista, fechafinreal)
        VALUES (${rows[0]?.accion}, ${j + 1}, '2026-02-01', ${fin ?? "2099-01-01"}::date,
          ${fin}::date)`.execute(db);
    }
  }
  return id;
};
const cambiar = (id: number, cambios: Fila) =>
  db
    .withTables<{ [TABLA]: Fila }>()
    .updateTable(TABLA)
    .set(cambios)
    .where("idnoconformidad", "=", id)
    .execute();

const filas = async (tabla: string, donde: ReturnType<typeof sql>) =>
  (
    await sql<{ fila: Fila }>`
      SELECT to_jsonb(t) AS fila FROM ${sql.table(`noconformidades_legacy.${tabla}`)} t
      WHERE ${donde} ORDER BY 1`.execute(db)
  ).rows.map((r) => r.fila);
const fila = async (id: number) =>
  (await filas("tbnoconformidades", sql`t.idnoconformidad = ${id}`))[0] as Fila;
const otras = (id: number) => filas("tbnoconformidades", sql`t.idnoconformidad <> ${id}`);
const historial = (id: number) => filas("tblog", sql`t.idnc = ${id}`);
const titulos = async (id: number) => (await historial(id)).map((l) => l.titulo);

/** Lo rechaza con esa respuesta y no queda nada escrito. */
const seRechaza = async (
  id: number,
  base: ValoresControl,
  cambios: object,
  estado: number,
  cuerpo: object,
) => {
  const antes = [await fila(id), await historial(id)];
  expect(await guardar(id, base, cambios)).toEqual({ estado, cuerpo });
  expect([await fila(id), await historial(id)]).toEqual(antes);
};
const mal = (campos: object) => ({
  error: "Faltan datos o hay alguno que no es válido.",
  campos,
});

describe("lo que se guarda", () => {
  it.each<[string, Fila, ValoresControl, object, Fila, string, string[]]>([
    [
      "el plan",
      {},
      CON_PLAN,
      { fechaPrevista: "2099-07-01", control: " Otro " },
      { fechaprevistacontroleficacia: "2099-07-01T00:00:00", controleficacia: "Otro" },
      "CERRADAPTECE",
      [PLAN],
    ],
    [
      "el plan a medias",
      {},
      CON_PLAN,
      { fechaPrevista: "" },
      { fechaprevistacontroleficacia: null },
      "CERRADAPTECE",
      [PLAN],
    ],
    [
      "el plan vacío con resultado: el plan se conserva y solo se quita el resultado",
      { ...FILA_CONFORME, controleficacia: " Una\nDos " },
      { ...CON_PLAN, control: "Una\r\nDos", ...CONFORME },
      { fechaPrevista: "", control: " " },
      FILA_SIN_RESULTADO,
      "CERRADAPTECE",
      [ELIMINACION],
    ],
    [
      "un resultado conforme: queda cerrada",
      {},
      CON_PLAN,
      CONFORME,
      { ...FILA_CONFORME, fechacontroleficacia: "2026-03-01T00:00:00" },
      "Cerrada",
      [RESULTADO],
    ],
    [
      "un resultado no conforme",
      {},
      CON_PLAN,
      { ...CONFORME, conforme: "No" },
      {
        ...FILA_CONFORME,
        fechacontroleficacia: "2026-03-01T00:00:00",
        conformecontroleficacia: "No",
      },
      "CERRADACENOCONFORME",
      [RESULTADO],
    ],
    [
      "otro resultado",
      FILA_CONFORME,
      { ...CON_PLAN, ...CONFORME },
      { resultado: "Otro", conforme: "No" },
      { resultadocontroleficacia: "Otro", conformecontroleficacia: "No" },
      "CERRADACENOCONFORME",
      [RESULTADO],
    ],
    [
      "solo otra fecha del control, que el Access no detecta",
      FILA_CONFORME,
      { ...CON_PLAN, ...CONFORME },
      { fecha: "2026-03-02" },
      { fechacontroleficacia: "2026-03-02T00:00:00" },
      "Cerrada",
      [RESULTADO],
    ],
    [
      "sin resultado: se quita, el plan se conserva y deja de estar cerrada",
      FILA_CONFORME,
      { ...CON_PLAN, ...CONFORME },
      SIN_RESULTADO,
      FILA_SIN_RESULTADO,
      "CERRADAPTECE",
      [ELIMINACION],
    ],
    [
      "el plan y el resultado a la vez, en ese orden",
      {},
      CON_PLAN,
      { control: "Otro", ...CONFORME },
      { ...FILA_CONFORME, fechacontroleficacia: "2026-03-01T00:00:00", controleficacia: "Otro" },
      "Cerrada",
      [PLAN, RESULTADO],
    ],
    [
      "otro plan, y el resultado se quita",
      FILA_CONFORME,
      { ...CON_PLAN, ...CONFORME },
      { control: "Otro", ...SIN_RESULTADO },
      { ...FILA_SIN_RESULTADO, controleficacia: "Otro" },
      "CERRADAPTECE",
      [PLAN, ELIMINACION],
    ],
  ])("%s", async (_caso, guardada, base, cambios, cambiadas, estado, anotado) => {
    const id = await nueva(guardada);
    const [antes, lasOtras] = [await fila(id), await otras(id)];
    expect(await guardar(id, base, cambios)).toEqual({
      estado: 200,
      cuerpo: { codigo: antes.codigonoconformidad, estadoAntes: antes.estado, estado },
    });
    expect(await fila(id)).toEqual({ ...antes, ...cambiadas, estado });
    expect(await otras(id)).toEqual(lasOtras);
    expect(await titulos(id)).toEqual(anotado);
  });

  it("cada entrada del histórico lleva todos los campos, ya con lo nuevo", async () => {
    const id = await nueva();
    expect((await guardar(id, CON_PLAN, { control: "Otro", ...CONFORME })).estado).toBe(200);
    const [plan, resultado] = await historial(id);
    expect([plan?.usuario, resultado?.usuario]).toEqual(["prueba03", "prueba03"]);
    expect(plan?.linea).toMatch(/^\r\nAlta de No Conformidad\r\nIDNoConformidad:/);
    expect(String(plan?.linea).split("\r\n")).toEqual(
      expect.arrayContaining([
        "ControlEficacia:Otro",
        "FechaControlEficacia:01/03/2026",
        "FechaPrevistaControlEficacia:01/06/2099",
        "ResultadoControlEficacia:Resultado",
        "ConformeControlEficacia:Sí",
        "ESTADO:Cerrada",
      ]),
    );
    expect(resultado?.linea).toBe(plan?.linea);
  });

  it("al vaciar el plan, el histórico del resultado quitado lleva el plan que se conserva", async () => {
    const id = await nueva(FILA_CONFORME);
    const vacio = { fechaPrevista: "", control: "" };
    expect((await guardar(id, { ...CON_PLAN, ...CONFORME }, vacio)).estado).toBe(200);
    const [eliminacion] = await historial(id);
    expect(String(eliminacion?.linea).split("\r\n")).toEqual(
      expect.arrayContaining([
        "ControlEficacia:Control",
        "FechaPrevistaControlEficacia:01/06/2099",
      ]),
    );
    expect(eliminacion?.linea).not.toMatch(/\bResultadoControlEficacia:Resultado/);
  });

  it("lo que da la ficha sirve de base, y hoy vale como fecha del control", async () => {
    const id = await nueva();
    const { cuerpo } = await llamar("GET", `/api/nc-proyecto/${id}`);
    const { prevista, control, fecha, resultado, conforme } = (cuerpo as FichaNc)
      .eficacia as NonNullable<FichaNc["eficacia"]>;
    const base = {
      fechaPrevista: prevista ?? "",
      control,
      fecha: fecha ?? "",
      resultado,
      conforme,
    };
    const hoy = hoyEnMadrid();
    expect((await guardar(id, base, { ...CONFORME, fecha: hoy })).estado).toBe(200);
    expect((await fila(id)).fechacontroleficacia).toBe(`${hoy}T00:00:00`);
  });

  it("un texto guardado con el salto del navegador no es un cambio de otra persona", async () => {
    const id = await nueva({ controleficacia: "Una\nDos" });
    const base = { ...CON_PLAN, control: "Una\nDos" };
    expect((await guardar(id, base, { control: "Una\nDos\nTres" })).estado).toBe(200);
    expect(await fila(id)).toMatchObject({ controleficacia: "Una\r\nDos\r\nTres" });
  });

  it("el control se queda como estaba si solo se pone el resultado", async () => {
    const id = await nueva({ controleficacia: " Una\nDos " });
    const base = { ...CON_PLAN, control: "Una\r\nDos" };
    expect((await guardar(id, base, CONFORME)).estado).toBe(200);
    expect(await fila(id)).toMatchObject({
      resultadocontroleficacia: "Resultado",
      controleficacia: " Una\nDos ",
    });
  });

  it("un administrador también guarda, y firma quien actúa de verdad", async () => {
    const id = await nueva();
    const actor = { actor_id_lanzadera: "4", actor_nombre: "Persona Prueba04", modo: "actuar" };
    const admin = { sub: "3", permiso: "EsUsuarioAdministrador" };
    expect((await guardar(id, CON_PLAN, { control: "Una" }, admin)).estado).toBe(200);
    const base = { ...CON_PLAN, control: "Una" };
    const actuando = { suplantacion: actor };
    expect((await guardar(id, base, { control: "Dos" }, actuando)).estado).toBe(200);
    expect((await historial(id)).map((l) => l.usuario)).toEqual(["prueba03", "prueba04"]);
  });
});

describe("lo que se rechaza, sin guardar nada", () => {
  it("404 si no existe; 403 a un técnico; 400 si la petición no trae los cinco campos", async () => {
    expect(await guardar(99_999, CON_PLAN, { control: "Otro" })).toEqual({
      estado: 404,
      cuerpo: { error: "No existe o ya no está." },
    });
    const id = await nueva();
    const antes = [await fila(id), await historial(id)];
    const tecnico = { sub: "1", permiso: "EsUsuarioTecnico" };
    expect((await guardar(id, CON_PLAN, { control: "Otro" }, tecnico)).estado).toBe(403);
    const { conforme: _, ...incompletos } = CON_PLAN;
    const payload = { base: CON_PLAN, valores: { ...incompletos, control: "Otro" } };
    expect(await llamar("PUT", `/api/nc-proyecto/${id}/control-eficacia`, payload)).toEqual({
      estado: 400,
      cuerpo: { error: "La petición no es válida.", campos: {} },
    });
    expect([await fila(id), await historial(id)]).toEqual(antes);
  });

  it("una borrada, una vinculada y una que no requiere control o no lo dice", async () => {
    const original = await nueva();
    const { codigonoconformidad } = await fila(original);
    const casos: [Fila, string][] = [
      [{ borrado: -1 }, "Está borrada. Para cambiarla, primero hay que habilitarla."],
      [
        { idncasociada: original },
        `Está vinculada a ${codigonoconformidad}: el control de eficacia es el de la original y se cambia allí.`,
      ],
      [
        { requierecontroleficacia: "no" },
        "Tiene marcado que no requiere control de eficacia. Se cambia en «General».",
      ],
      [
        { requierecontroleficacia: null },
        "No tiene indicado si requiere control de eficacia. Se cambia en «General».",
      ],
    ];
    for (const [guardada, error] of casos) {
      await seRechaza(await nueva(guardada), CON_PLAN, { control: "Otro" }, 409, { error });
    }
  });

  it("nada que guardar", async () => {
    await seRechaza(await nueva(), CON_PLAN, { control: " Control " }, 409, {
      error: "No hay cambios que guardar.",
    });
  });

  it.each<[string, Fila, Partial<ValoresControl>]>([
    ["entero", {}, {}],
    ["que solo tenía la fecha", { controleficacia: null }, { control: "" }],
    ["que solo tenía el control", { fechaprevistacontroleficacia: null }, { fechaPrevista: "" }],
  ])("vaciar un plan %s, sin resultado: se conserva y se dice", async (_caso, guardada, suyo) => {
    const vacio = { fechaPrevista: "", control: " " };
    await seRechaza(await nueva(guardada), { ...CON_PLAN, ...suyo }, vacio, 409, {
      error: "No hay cambios que guardar. La previsión se conserva.",
    });
  });

  it("con resultado, vaciar solo uno de los dos del plan, o los dos escribiendo otro resultado", async () => {
    const id = await nueva(FILA_CONFORME);
    const base = { ...CON_PLAN, ...CONFORME };
    const fechaPrevista = "Ponga la fecha prevista";
    const control = "Escriba en qué consiste el control";
    await seRechaza(id, base, { fechaPrevista: "" }, 400, mal({ fechaPrevista }));
    await seRechaza(id, base, { control: "" }, 400, mal({ control }));
    const otro = { fechaPrevista: "", control: "", resultado: "Otro" };
    await seRechaza(id, base, otro, 400, mal({ fechaPrevista, control }));
  });

  it.each<[string, object, object]>([
    [
      "la fecha",
      { fecha: "2026-03-01" },
      { resultado: "Escriba el resultado", conforme: "Diga si ha sido conforme" },
    ],
    [
      "el resultado",
      { resultado: "Resultado" },
      { fecha: "Ponga la fecha del control", conforme: "Diga si ha sido conforme" },
    ],
    [
      "si es conforme",
      { conforme: "No" },
      { fecha: "Ponga la fecha del control", resultado: "Escriba el resultado" },
    ],
  ])("con solo %s, se pide lo demás, también el plan", async (_caso, cambios, faltan) => {
    const vacio = { fechaPrevista: "", control: "" };
    await seRechaza(
      await nueva(),
      CON_PLAN,
      { ...vacio, ...cambios },
      400,
      mal({
        fechaPrevista: "Ponga la fecha prevista",
        control: "Escriba en qué consiste el control",
        ...faltan,
      }),
    );
  });

  it("lo que no vale, todo a la vez", async () => {
    await seRechaza(
      await nueva(),
      CON_PLAN,
      { fechaPrevista: "2026-02-30", control: "", fecha: "ayer", resultado: " ", conforme: "Otro" },
      400,
      mal({
        fechaPrevista: "Ponga la fecha prevista",
        control: "Escriba en qué consiste el control",
        fecha: "Ponga la fecha del control",
        resultado: "Escriba el resultado",
        conforme: "Diga si ha sido conforme",
      }),
    );
  });

  it.each<[string, (string | null)[][]]>([
    ["sin acciones", []],
    ["con una acción sin tareas", [["2026-02-10"], []]],
    ["con una tarea sin terminar", [["2026-02-10", null]]],
  ])(
    "conforme %s, junto con una fecha posterior a hoy; no conforme sí vale",
    async (_c, tareas) => {
      const id = await nueva({}, tareas);
      const conforme = "No puede ser conforme mientras queden tareas sin terminar";
      await seRechaza(id, CON_PLAN, CONFORME, 400, mal({ conforme }));
      await seRechaza(
        id,
        CON_PLAN,
        { ...CONFORME, fecha: "2099-01-01" },
        400,
        mal({ conforme, fecha: "No puede ser posterior a hoy" }),
      );
      expect((await guardar(id, CON_PLAN, { ...CONFORME, conforme: "No" })).estado).toBe(200);
    },
  );

  it.each<[string, string, (string | null)[][]]>([
    // Así la da por cerrada el Access: una acción sin tareas no lo impide si las demás han terminado.
    ["una acción sin tareas", "Cerrada", [["2026-02-10"], []]],
    ["una tarea sin terminar", "ENEJECUCION", [["2026-02-10", null]]],
  ])(
    "ya conforme y con %s: el plan se cambia sin mover el estado (%s); el resultado, no",
    async (_c, estadoSuyo, tareas) => {
      const id = await nueva(
        {
          fechacontroleficacia: "2026-03-01",
          resultadocontroleficacia: "Resultado",
          conformecontroleficacia: "Sí",
          estado: estadoSuyo,
        },
        tareas,
      );
      const base = { ...CON_PLAN, ...CONFORME };
      const plan = { fechaPrevista: "2099-07-01", control: "Otro" };
      const campos = { conforme: "No puede ser conforme mientras queden tareas sin terminar" };
      await seRechaza(id, base, { ...plan, resultado: "Otro" }, 400, mal(campos));

      const antes = await fila(id);
      const { estado, cuerpo } = await guardar(id, base, plan);
      expect(estado).toBe(200);
      expect(cuerpo).toMatchObject({ estadoAntes: estadoSuyo, estado: estadoSuyo });
      const despues = await fila(id);
      expect(despues).toEqual({
        ...antes,
        fechaprevistacontroleficacia: "2099-07-01T00:00:00",
        controleficacia: "Otro",
        // Las fechas de cierre se guardan como tocan según sus tareas.
        fprevcierre: despues.fprevcierre,
        fechacierre: despues.fechacierre,
        cerrada: despues.cerrada,
      });
      expect(await titulos(id)).toEqual([PLAN]);

      // Lo que lo saca de «conforme» sigue permitido.
      const ahora = { ...base, ...plan };
      expect((await guardar(id, ahora, { conforme: "No" })).estado).toBe(200);
      const conNo = { ...ahora, conforme: "No" };
      expect((await guardar(id, conNo, SIN_RESULTADO)).estado).toBe(200);
    },
  );

  it("si falla la última fila del histórico, no queda ni el cambio ni la primera", async () => {
    const id = await nueva();
    const antes = await fila(id);
    await sql`ALTER TABLE noconformidades_legacy.tblog ADD CONSTRAINT falla
      CHECK (titulo <> 'Registrar Resultado de Control de Eficacia') NOT VALID`.execute(db);
    try {
      expect((await guardar(id, CON_PLAN, { control: "Otro", ...CONFORME })).estado).toBe(500);
    } finally {
      await sql`ALTER TABLE noconformidades_legacy.tblog DROP CONSTRAINT falla`.execute(db);
    }
    expect([await fila(id), await historial(id)]).toEqual([antes, []]);
  });
});

describe("dos personas a la vez", () => {
  it("una guarda el plan y otra el resultado: la segunda recibe lo que hay ahora", async () => {
    const id = await nueva();
    // Con la NC bloqueada, las dos esperan a la vez.
    const { lanzadas } = await db.transaction().execute(async (trx) => {
      await sql`SELECT 1 FROM noconformidades_legacy.tbnoconformidades
        WHERE idnoconformidad = ${id} FOR UPDATE`.execute(trx);
      const lanzadas = Promise.all([
        guardar(id, CON_PLAN, { control: "Otro" }, { sub: "3" }),
        guardar(id, CON_PLAN, CONFORME, { sub: "4" }),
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
    const [cambios, quien, titulo] =
      respuestas[0].estado === 200
        ? [{ control: "Otro" }, "Persona Prueba03", PLAN]
        : [CONFORME, "Persona Prueba04", RESULTADO];
    expect(respuestas.find((r) => r.estado === 409)?.cuerpo).toEqual({
      error: `No se ha grabado: ${quien} ha cambiado esta no conformidad.`,
      codigo: "cambiada",
      quien,
      cuando: expect.stringMatching(/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d$/),
      valores: { ...CON_PLAN, ...cambios },
    });
    expect(await titulos(id)).toEqual([titulo]);
  });

  it.each<[string, Fila, object]>([
    [
      "la fecha prevista",
      { fechaprevistacontroleficacia: "2099-08-01" },
      { fechaPrevista: "2099-08-01" },
    ],
    ["el control", { controleficacia: "Cambiado" }, { control: "Cambiado" }],
    ["la fecha", { fechacontroleficacia: "2026-03-01" }, { fecha: "2026-03-01" }],
    ["el resultado", { resultadocontroleficacia: "Cambiado" }, { resultado: "Cambiado" }],
    ["si es conforme", { conformecontroleficacia: "No" }, { conforme: "No" }],
  ])("no se guarda si ha cambiado %s", async (_caso, cambiada, ahora) => {
    await seRechaza(await nueva(cambiada), CON_PLAN, { control: "Otro" }, 409, {
      error: "No se ha grabado: otra persona ha cambiado esta no conformidad.",
      codigo: "cambiada",
      quien: null,
      cuando: null,
      valores: { ...CON_PLAN, ...ahora },
    });
  });

  it("un cambio de otros datos no impide guardar, y se conserva", async () => {
    const id = await nueva();
    await cambiar(id, { notas: "Otras", estado: "ENEJECUCION" });
    expect((await guardar(id, CON_PLAN, { control: "Otro" })).estado).toBe(200);
    expect(await fila(id)).toMatchObject({ controleficacia: "Otro", notas: "Otras" });
  });
});
