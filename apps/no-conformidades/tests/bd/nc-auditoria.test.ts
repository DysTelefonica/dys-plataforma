import { createLogger } from "@dys/registro";
import type { FastifyInstance } from "fastify";
import { type Kysely, sql, type Transaction } from "kysely";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "../../src/server/app.js";
import { loadConfig } from "../../src/server/config.js";
import { createDb, type Database } from "../../src/server/db.js";
import { sembrar } from "../../src/server/seed-datos.js";
import type { ValoresControl } from "../../src/shared/control-eficacia.js";
import type {
  EdicionNcAuditoria,
  ValoresNcAuditoria,
} from "../../src/shared/escritura-nc-auditoria.js";
import { CABECERA_PASE, type Claves, crearClaves, firmarPase } from "../ayudas.js";
import { enOrden } from "./orden.js";
import { type BdTemporal, crearBd } from "./pg.js";

type Fila = Record<string, unknown>;
type Metodo = "GET" | "POST" | "PUT" | "DELETE";
type Quien = { sub?: string; permiso?: string; suplantacion?: object; confirma?: string };
const TABLA = "noconformidades_legacy.tbnoconformidadesauditoria";
const TECNICO = { sub: "1", permiso: "EsUsuarioTecnico" };
const ACTUANDO = {
  suplantacion: {
    actor_id_lanzadera: "4",
    actor_nombre: "Persona Prueba04",
    modo: "actuar",
  },
};
const PLAN = "Registrar Control de Eficacia";
const EDICION = "Edición de NC de Auditoría";
const APERTURA_TARDIA = "La fecha de apertura no puede ser posterior a la fecha prevista de cierre";
const BORRADA = { error: "Está borrada. Para cambiarla, primero hay que habilitarla." };
const SIN_CONFIRMAR = {
  error: "Esta no conformidad está borrada. El cambio se guarda y seguirá borrada.",
  codigo: "sin-confirmar",
  confirmar: "borrada",
};

const logger = createLogger({ serviceName: "prueba", environment: "test", enabled: false });
let bd: BdTemporal;
let db: Kysely<Database>;
let claves: Claves;
let app: FastifyInstance;
beforeAll(async () => {
  bd = await crearBd(true);
  await sembrar(bd.db, "2026-03-15");
  db = bd.db.withTables<Database>();
  // Una persona que existe, pero sin usuario de red.
  await sql`UPDATE lanzadera_legacy.tbusuariosaplicaciones SET usuariored = '' WHERE id = 5`.execute(
    db,
  );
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
  method: Metodo,
  url: string,
  payload?: object,
  { sub = "3", permiso = "EsUsuarioCalidad", suplantacion, confirma }: Quien = {},
) => {
  const headers = {
    [CABECERA_PASE]: await firmarPase(claves, { [permiso]: true }, { sub, suplantacion }),
    "sec-fetch-site": "same-origin",
    "x-confirmar-actuar": "1",
    ...(confirma && { "x-confirmar-cambio": confirma }),
  };
  const res = await app.inject({ method, url, headers, ...(payload && { payload }) });
  return { estado: res.statusCode, cuerpo: res.json() };
};
const crear = (auditoria: number, valores: object, quien?: Quien) =>
  llamar("POST", `/api/auditorias/${auditoria}/nc`, valores, quien);
const abrir = async (id: number): Promise<EdicionNcAuditoria> => {
  const { estado, cuerpo } = await llamar("GET", `/api/nc-auditoria/${id}/edicion`);
  expect(estado).toBe(200);
  return cuerpo;
};
const guardar = (id: number, base: ValoresNcAuditoria, cambios: object, quien?: Quien) =>
  llamar("PUT", `/api/nc-auditoria/${id}`, { base, valores: { ...base, ...cambios } }, quien);
/** Se abre y se guarda sin que nadie la toque en medio. */
const editar = async (id: number, cambios: object, quien?: Quien) =>
  guardar(id, (await abrir(id)).valores, cambios, quien);

const ALTA = {
  tipo: "NC",
  requiereAccion: "Sí",
  descripcion: " Descripción de 'prueba'; sigue ",
  causa: "Causa; de 'prueba'",
  puntoNorma: "Punto de prueba 1",
  responsable: "Persona Prueba04",
  requiereControlEficacia: "No",
  motivoNoRequiereControlEficacia: "Motivo sin control",
  fechaApertura: "2026-03-10",
};
const SIN_ACCION = { requiereAccion: "No", motivoNoAccion: "Motivo sin acciones" };
const CON_CONTROL = {
  requiereControlEficacia: "Sí",
  motivoNoRequiereControlEficacia: "",
  fechaPrevistaControlEficacia: "2099-06-01",
  controlEficacia: "Control",
};

const nuevaAuditoria = async (): Promise<number> => {
  const { rows } = await sql<{ id: number }>`INSERT INTO noconformidades_legacy.tbauditorias
    (tipo, fechainicio) VALUES ('Interna', '2026-02-01') RETURNING idauditoria AS id`.execute(db);
  return Number(rows[0]?.id);
};
/** Lo que el Access guardó, en una auditoría para ella sola. */
const nueva = async (cambios: Fila = {}): Promise<number> => {
  const { id } = await db
    .withTables<{ [TABLA]: Fila }>()
    .insertInto(TABLA)
    .values({
      idauditoria: await nuevaAuditoria(),
      tipo: "NC",
      numero: "1",
      fechaapertura: "2026-02-01",
      descripcion: "Descripción",
      causaraiz: "Causa",
      puntonorma: "Punto de prueba 1",
      responsableimplantacion: "Persona Prueba03",
      requiereaccioncorrectiva: "Sí",
      requierecontroleficacia: "Sí",
      fechaprevistacontroleficacia: "2099-06-01",
      controleficacia: "Control",
      notas: "Nota",
      estado: "REGISTRADA",
      cerrada: "Sí",
      ...cambios,
    })
    .returning("id")
    .executeTakeFirstOrThrow();
  return Number(id);
};
/** `acciones`: de cada una, el fin real de sus tareas, con el 20/02/2026 previsto. */
const conAcciones = async (cambios: Fila, ...acciones: (string | null)[][]) => {
  const id = await nueva(cambios);
  for (const [i, tareas] of acciones.entries()) {
    const { rows } = await sql<{ accion: number }>`
      INSERT INTO noconformidades_legacy.tbncauditoriaaccioncorrectivas
        (id, naccion, accioncorrectiva, fechaaccioncorrectiva)
      VALUES (${id}, ${i + 1}, ${`Acción ${i + 1}`}, '2026-02-01')
      RETURNING idaccioncorrectiva AS accion`.execute(db);
    for (const [j, fin] of tareas.entries()) {
      await sql`INSERT INTO noconformidades_legacy.tbncauditoriaaccionesrealizadas
          (idaccioncorrectiva, naccion, fechainicio, fechafinprevista, fechafinreal)
        VALUES (${rows[0]?.accion}, ${j + 1}, '2026-02-01', '2026-02-20', ${fin}::date)`.execute(
        db,
      );
    }
  }
  return id;
};

const filas = async (tabla: string) =>
  (
    await sql<{ fila: Fila }>`
      SELECT to_jsonb(t) AS fila FROM ${sql.table(`noconformidades_legacy.${tabla}`)} t
      ORDER BY to_jsonb(t)::text`.execute(db)
  ).rows.map((r) => r.fila);
/** Todo lo que estas escrituras podrían tocar, y lo de proyecto, que no se toca. */
const todo = async () => ({
  ncs: await filas("tbnoconformidadesauditoria"),
  log: await filas("tblogauditoria"),
  puntos: await filas("tbauxpuntonorma"),
  acciones: await filas("tbncauditoriaaccioncorrectivas"),
  tareas: await filas("tbncauditoriaaccionesrealizadas"),
  auditorias: await filas("tbauditorias"),
  proyecto: [await filas("tbnoconformidades"), await filas("tblog")],
});
type Todo = Awaited<ReturnType<typeof todo>>;
const fila = async (id: number) =>
  (await filas("tbnoconformidadesauditoria")).find((f) => f.id === id) as Fila;
const historial = async (id: number) =>
  (await filas("tblogauditoria"))
    .filter((l) => l.idnc === id)
    .toSorted((a, b) => Number(a.idlog) - Number(b.idlog));
const titulos = async (id: number) => (await historial(id)).map((l) => l.titulo);

/** Todo está como en `antes`, salvo la fila y el histórico de esa NC. */
const loDemasIgual = async (id: number, antes: Todo, cambios: Partial<Todo> = {}) => {
  const sinElla = (t: Todo) => ({
    ...t,
    ncs: t.ncs.filter((f) => f.id !== id),
    log: t.log.filter((l) => l.idnc !== id),
  });
  expect(sinElla(await todo())).toEqual({ ...sinElla(antes), ...cambios });
};
/** La edición se guarda: en su fila cambia solo eso y nada más se toca. */
const seGuarda = async (id: number, cambios: object, cambiadas: Fila, respuesta: object = {}) => {
  const [antes, suya] = [await todo(), await fila(id)];
  expect(await editar(id, cambios)).toEqual({
    estado: 200,
    cuerpo: {
      id,
      numero: "1",
      tipo: "NC",
      estadoAntes: suya.estado,
      estado: cambiadas.estado ?? suya.estado,
      aviso: null,
      ...respuesta,
    },
  });
  expect(await fila(id)).toEqual({ ...suya, ...cambiadas });
  await loDemasIgual(id, antes);
};
/** Lo que haga `llamada` se rechaza con esa respuesta y no queda nada escrito. */
const seRechaza = async (
  llamada: () => Promise<{ estado: number; cuerpo: object }>,
  estado: number,
  cuerpo: object,
) => {
  const antes = await todo();
  expect(await llamada()).toEqual({ estado, cuerpo });
  expect(await todo()).toEqual(antes);
};
const mal = (campos: object) => ({
  error: "Faltan datos o hay alguno que no es válido.",
  campos,
});
const NO_EXISTE = { error: "No existe o ya no está." };

/** Con `bloqueo` puesto, espera a que las dos llamadas estén paradas y lo suelta. */
async function aLaVez<T>(
  bloqueo: (trx: Transaction<Database>) => Promise<unknown>,
  llamadas: () => Promise<T>[],
): Promise<T[]> {
  const { lanzadas } = await db.transaction().execute(async (trx) => {
    await bloqueo(trx);
    const lanzadas = Promise.all(llamadas());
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
  return lanzadas;
}

describe("lo que se ofrece", () => {
  it("los tres tipos, los puntos de la norma sin repetir y las personas de Calidad", async () => {
    await sql`INSERT INTO noconformidades_legacy.tbauxpuntonorma
      VALUES ('punto DE prueba 1'), (' Punto  de prueba 1'), (' ')`.execute(db);
    const { estado, cuerpo } = await llamar("GET", "/api/nc-auditoria/alta/opciones");
    await sql`DELETE FROM noconformidades_legacy.tbauxpuntonorma
      WHERE puntonorma IN ('punto DE prueba 1', ' Punto  de prueba 1', ' ')`.execute(db);
    expect(estado).toBe(200);
    expect(cuerpo).toEqual({
      tipos: [
        { valor: "NC", nombre: "No conformidad" },
        { valor: "OB", nombre: "Observación" },
        { valor: "OP", nombre: "Oportunidad de mejora" },
      ],
      puntosNorma: [expect.stringMatching(/^punto de prueba 1$/i)],
      responsables: [3, 4].map((id) => ({
        id,
        valor: `Persona Prueba0${id}`,
        nombre: `Persona Prueba0${id}`,
      })),
    });
  });
});

describe("el alta", () => {
  /** La fila de `ALTA`, entera. */
  const FILA = {
    fechaapertura: "2026-03-10T00:00:00",
    numero: "1",
    descripcion: "Descripción de prueba: sigue",
    causaraiz: "Causa; de 'prueba'",
    accioncorrectiva: null,
    correccion: null,
    fechacierre: null,
    fprevcierre: null,
    responsableimplantacion: "Persona Prueba04",
    requierecontroleficacia: "No",
    controleficacia: null,
    fechacontroleficacia: null,
    fechaprevistacontroleficacia: null,
    resultadocontroleficacia: null,
    conformecontroleficacia: null,
    requiereaccioncorrectiva: "Sí",
    motivonoaccioncorrectiva: null,
    tipo: "NC",
    puntonorma: "Punto de prueba 1",
    estado: "REGISTRADA",
    borrado: 0,
    motivoborrado: null,
    notas: null,
    cerrada: "Sí",
    motivonorequierecontroleficacia: "Motivo sin control",
  };

  it.each<[string, object, Fila, string[]]>([
    [
      "corriente; los motivos que no tocan no se guardan",
      { motivoNoAccion: "Sobra", controlEficacia: "Sobra" },
      {},
      ["Alta de NC"],
    ],
    [
      "con control de eficacia, que se anota aparte",
      { ...CON_CONTROL, motivoNoRequiereControlEficacia: "Sobra" },
      {
        requierecontroleficacia: "Sí",
        motivonorequierecontroleficacia: null,
        fechaprevistacontroleficacia: "2099-06-01T00:00:00",
        controleficacia: "Control",
      },
      ["Alta de NC", PLAN],
    ],
    [
      "sin acciones: se cierra el día en que se abre",
      SIN_ACCION,
      {
        requiereaccioncorrectiva: "No",
        motivonoaccioncorrectiva: "Motivo sin acciones",
        fprevcierre: "2026-03-10T00:00:00",
        fechacierre: "2026-03-10T00:00:00",
        cerrada: "Sí",
        estado: "Cerrada",
      },
      ["Alta de NC"],
    ],
    [
      "con un responsable escrito a mano, como en el Access",
      { responsable: "Empresa de prueba" },
      { responsableimplantacion: "Empresa de prueba" },
      ["Alta de NC"],
    ],
  ])("%s", async (_caso, cambios, distintas, anotado) => {
    const auditoria = await nuevaAuditoria();
    const antes = await todo();
    const { estado, cuerpo } = await crear(auditoria, { ...ALTA, ...cambios });
    expect([estado, cuerpo]).toEqual([201, { id: expect.any(Number), numero: "1", tipo: "NC" }]);
    const { id } = cuerpo;
    expect(await fila(id)).toEqual({ id, idauditoria: auditoria, ...FILA, ...distintas });
    await loDemasIgual(id, antes);

    const entradas = await historial(id);
    expect(entradas).toEqual(
      anotado.map((titulo) => ({
        idlog: expect.any(Number),
        idnc: id,
        idac: null,
        idar: null,
        usuario: "prueba03",
        fecha: expect.any(String),
        titulo,
        linea: expect.stringMatching(/^\r\nAlta de No Conformidad\r\nID:\d+\r\nIDAuditoria:/),
      })),
    );
    expect(String(entradas[0]?.linea).split("\r\n")).toEqual(
      expect.arrayContaining(["FechaApertura:10/03/2026", "Numero:1", "Borrado:Falso"]),
    );
  });

  it.each([
    ["con acciones por definir", {}, "REGISTRADA", null],
    ["sin acciones", SIN_ACCION, "Cerrada", "2026-03-10"],
  ])("la creada %s se ve en la ficha y en la lista con el estado guardado", async (...caso) => {
    const [, cambios, esperado, cierre] = caso;
    const auditoria = await nuevaAuditoria();
    const { id } = (await crear(auditoria, { ...ALTA, ...cambios })).cuerpo;
    const { estado } = await fila(id);
    expect(estado).toBe(esperado);
    expect((await llamar("GET", `/api/nc-auditoria/${id}`)).cuerpo).toMatchObject({
      id,
      numero: "1",
      estado,
      general: { tipo: "NC", cierre, responsable: "Persona Prueba04" },
    });
    const lista = await llamar("GET", `/api/nc-auditoria?auditoria=${auditoria}`);
    expect(lista.cuerpo).toMatchObject({ total: 1, items: [{ id, numero: "1", estado, cierre }] });
  });

  it("numera por auditoría y tipo, contando las borradas y lo que sea un número", async () => {
    const auditoria = await nuevaAuditoria();
    const numero = async (tipo: string) =>
      (await crear(auditoria, { ...ALTA, tipo })).cuerpo.numero;
    expect([await numero("NC"), await numero("NC"), await numero("OB")]).toEqual(["1", "2", "1"]);
    // «10» va detrás de «9», aunque se guarde como texto.
    await nueva({ idauditoria: auditoria, numero: "9" });
    await nueva({ idauditoria: auditoria, numero: "12-bis" });
    expect(await numero("NC")).toBe("10");
    const { cuerpo } = await crear(auditoria, ALTA);
    expect(cuerpo.numero).toBe("11");
    const motivo = { motivo: "Motivo" };
    await llamar("POST", `/api/nc-auditoria/${cuerpo.id}/borrado`, motivo);
    expect(await numero("NC")).toBe("12");
  });

  it("dos a la vez en la misma auditoría y del mismo tipo: números distintos", async () => {
    const auditoria = await nuevaAuditoria();
    const altas = await aLaVez(
      (trx) =>
        sql`SELECT 1 FROM noconformidades_legacy.tbauditorias
          WHERE idauditoria = ${auditoria} FOR UPDATE`.execute(trx),
      () => [crear(auditoria, ALTA), crear(auditoria, ALTA)],
    );
    expect(altas.map((a) => a.estado)).toEqual([201, 201]);
    expect(altas.map((a) => a.cuerpo.numero).toSorted()).toEqual(["1", "2"]);
  });

  it("a la vez que otra cambia a ese tipo: el alta toma el siguiente, y el cambio no mueve su número", async () => {
    const lanzar = async (primeroElAlta: boolean) => {
      const auditoria = await nuevaAuditoria();
      const id = await nueva({ idauditoria: auditoria, tipo: "OB" });
      const { valores } = await abrir(id);
      const alta = () => crear(auditoria, ALTA);
      const cambio = () => guardar(id, valores, { tipo: "NC" });
      const respuestas = await enOrden(
        db,
        (trx) =>
          sql`SELECT 1 FROM noconformidades_legacy.tbauditorias
            WHERE idauditoria = ${auditoria} FOR UPDATE`.execute(trx),
        primeroElAlta ? [alta, cambio] : [cambio, alta],
      );
      return respuestas.map((r) => [r.estado, r.cuerpo.numero]);
    };
    expect(await lanzar(false)).toEqual([
      [200, "1"],
      [201, "2"],
    ]);
    expect(await lanzar(true)).toEqual([
      [201, "1"],
      [409, "2"],
    ]);
  });

  it("un punto de la norma nuevo se añade a la lista, sin repetirlo por mayúsculas", async () => {
    const auditoria = await nuevaAuditoria();
    const antes = await todo();
    const uno = await crear(auditoria, { ...ALTA, puntoNorma: " Punto d'Alta " });
    expect(uno.estado).toBe(201);
    expect(await fila(uno.cuerpo.id)).toMatchObject({ puntonorma: "Punto d'Alta" });
    const puntos = [...antes.puntos, { puntonorma: "Punto d'Alta" }];
    await loDemasIgual(uno.cuerpo.id, antes, { puntos: expect.arrayContaining(puntos) });
    expect((await todo()).puntos).toHaveLength(puntos.length);

    const otro = await crear(auditoria, { ...ALTA, puntoNorma: "PUNTO  D'ALTA" });
    // La NC guarda lo escrito.
    expect(await fila(otro.cuerpo.id)).toMatchObject({ puntonorma: "PUNTO  D'ALTA" });
    expect((await todo()).puntos).toHaveLength(puntos.length);
  });

  it("el mismo punto nuevo, dos a la vez: queda una vez", async () => {
    const [una, otra] = [await nuevaAuditoria(), await nuevaAuditoria()];
    const altas = await aLaVez(
      (trx) => sql`LOCK TABLE noconformidades_legacy.tbauxpuntonorma IN SHARE MODE`.execute(trx),
      () => [
        crear(una, { ...ALTA, puntoNorma: "Punto simultáneo" }),
        crear(otra, { ...ALTA, puntoNorma: "PUNTO simultáneo" }),
      ],
    );
    expect(altas.map((a) => a.estado)).toEqual([201, 201]);
    const puntos = (await todo()).puntos.map((p) => String(p.puntonorma).toLowerCase());
    expect(puntos.filter((p) => p === "punto simultáneo")).toHaveLength(1);
  });

  it("todo lo que falta o no vale, a la vez", async () => {
    const auditoria = await nuevaAuditoria();
    const vacia = {
      tipo: "Elija el tipo",
      requiereAccion: "Diga si requiere acciones correctivas",
      descripcion: "Escriba la descripción",
      causa: "Escriba la causa raíz",
      puntoNorma: "Elija o escriba el punto de la norma",
      responsable: "Elija el responsable de la implantación",
      requiereControlEficacia: "Diga si requiere control de eficacia",
      fechaApertura: "Ponga la fecha de apertura",
    };
    await seRechaza(() => crear(auditoria, {}), 400, mal(vacia));
    const motivoNoAccion = "Escriba el motivo de que no requiera acciones correctivas";
    await seRechaza(
      () =>
        crear(auditoria, {
          ...ALTA,
          ...CON_CONTROL,
          tipo: "XX",
          requiereAccion: "No",
          motivoNoAccion: " ",
          descripcion: "'",
          puntoNorma: "p".repeat(256),
          fechaPrevistaControlEficacia: "2026-02-30",
        }),
      400,
      mal({
        tipo: "Elija el tipo",
        motivoNoAccion,
        descripcion: "Escriba la descripción",
        puntoNorma: "No puede pasar de 255 caracteres",
        requiereControlEficacia:
          "Si no requiere acciones correctivas no puede requerir control de eficacia",
        fechaPrevistaControlEficacia: "Ponga una fecha válida",
      }),
    );
    // Sin acciones también se pide el motivo de que no haya control.
    await seRechaza(
      () =>
        crear(auditoria, {
          ...ALTA,
          requiereAccion: "No",
          motivoNoRequiereControlEficacia: "",
        }),
      400,
      mal({
        motivoNoAccion,
        motivoNoRequiereControlEficacia: "Escriba el motivo de que no requiera control de eficacia",
      }),
    );
  });

  it("404 si la auditoría no existe, 403 a un técnico y 409 a quien no tiene usuario de red", async () => {
    const auditoria = await nuevaAuditoria();
    await seRechaza(() => crear(99_999, ALTA), 404, NO_EXISTE);
    const antes = await todo();
    expect((await crear(auditoria, ALTA, TECNICO)).estado).toBe(403);
    expect(
      (await llamar("GET", "/api/nc-auditoria/alta/opciones", undefined, TECNICO)).estado,
    ).toBe(403);
    const { estado, cuerpo } = await crear(auditoria, ALTA, { sub: "5" });
    expect([estado, cuerpo.error]).toEqual([409, expect.stringContaining("usuario de red")]);
    expect(await todo()).toEqual(antes);
  });
});

describe("la edición", () => {
  it("se abre como está guardada; el motivo que quedó de antes no sale", async () => {
    const id = await nueva({
      requiereaccioncorrectiva: "sí",
      motivonoaccioncorrectiva: "Antiguo",
      requierecontroleficacia: "sí",
    });
    expect(await abrir(id)).toEqual({
      auditoria: "2026_Interna",
      numero: "1",
      valores: {
        tipo: "NC",
        requiereAccion: "Sí",
        motivoNoAccion: "",
        descripcion: "Descripción",
        causa: "Causa",
        puntoNorma: "Punto de prueba 1",
        responsable: "Persona Prueba03",
        requiereControlEficacia: "Sí",
        motivoNoRequiereControlEficacia: "",
        fechaPrevistaControlEficacia: "2099-06-01",
        controlEficacia: "Control",
        fechaApertura: "2026-02-01",
      },
    });
  });

  it("una corriente: su fila, y una entrada con lo que cambia", async () => {
    const id = await nueva();
    await seGuarda(
      id,
      { descripcion: " La 'nueva'; sigue ", fechaApertura: "2026-02-03" },
      { descripcion: "La nueva: sigue", fechaapertura: "2026-02-03T00:00:00" },
    );
    expect(await historial(id)).toMatchObject([
      {
        titulo: EDICION,
        usuario: "prueba03",
        linea: [
          "",
          "Edición de No Conformidad",
          "FechaApertura_Inicial:01/02/2026|FechaApertura_Final:03/02/2026",
          "DESCRIPCION_Inicial:Descripción|DESCRIPCION_Final:La nueva: sigue",
        ].join("\r\n"),
      },
    ]);
  });

  it("el texto que no se cambia se queda como estaba, con sus saltos y espacios", async () => {
    const viejo = " Una\nDos ";
    const id = await nueva({ descripcion: viejo, causaraiz: viejo, controleficacia: viejo });
    const { valores: base } = await abrir(id);
    const valores = { ...base, causa: "Tres\nCuatro" };
    expect((await llamar("PUT", `/api/nc-auditoria/${id}`, { base, valores })).estado).toBe(200);
    expect(await fila(id)).toMatchObject({
      descripcion: viejo,
      causaraiz: "Tres\r\nCuatro",
      controleficacia: viejo,
    });
  });

  it("al cambiar el tipo, el número no cambia", async () => {
    const id = await nueva({ numero: "4" });
    const { idauditoria } = await fila(id);
    await nueva({ idauditoria, tipo: "OB", numero: "2" });
    await seGuarda(id, { tipo: "OB" }, { tipo: "OB" }, { tipo: "OB", numero: "4" });
    expect(await historial(id)).toMatchObject([
      {
        titulo: EDICION,
        linea: ["", "Edición de No Conformidad", "Tipo_Inicial:NC|Tipo_Final:OB"].join("\r\n"),
      },
    ]);
    // El siguiente de cada tipo se calcula con lo que hay.
    expect((await crear(Number(idauditoria), ALTA)).cuerpo.numero).toBe("1");
    expect((await crear(Number(idauditoria), { ...ALTA, tipo: "OB" })).cuerpo.numero).toBe("5");
  });

  describe("al cambiar a un tipo en el que otra, aunque esté borrada, tiene ya ese número", () => {
    const CAMBIO = { tipo: "OB", causa: "Otra" };
    const OTRA = { tipo: "OB", numero: "4", borrado: -1 };
    /** La edición abierta, para confirmar después el número que se ha enseñado. */
    const abierta = async (id: number) => {
      const { valores: base } = await abrir(id);
      const cuerpo = { base, valores: { ...base, ...CAMBIO } };
      return (numero: string) => llamar("PUT", `/api/nc-auditoria/${id}`, { ...cuerpo, numero });
    };
    const conOtra = async (suya = OTRA) => {
      const id = await nueva({ numero: "4" });
      const auditoria = Number((await fila(id)).idauditoria);
      const otra = await nueva({ idauditoria: auditoria, ...suya });
      return { id, auditoria, otra, confirmar: await abierta(id) };
    };
    const ofrece = (numero: string, ya = "") => ({
      error: `Ya existe la observación 4 en esta auditoría${ya}. No se ha guardado nada.`,
      codigo: "numero-repetido",
      numero,
    });

    it("no se guarda nada, se dice cuál es y se ofrece el siguiente libre", async () => {
      const { id } = await conOtra();
      await seRechaza(() => editar(id, CAMBIO), 409, ofrece("5"));
      expect((await editar(id, { tipo: "OP" })).cuerpo).toMatchObject({ tipo: "OP", numero: "4" });
    });

    it("al confirmarlo toma ese número con lo demás que se cambia, y el histórico dice los dos", async () => {
      const { id, confirmar } = await conOtra();
      const [antes, suya] = [await todo(), await fila(id)];
      expect(await confirmar("5")).toMatchObject({ estado: 200, cuerpo: { id, numero: "5" } });
      expect(await fila(id)).toEqual({ ...suya, tipo: "OB", numero: "5", causaraiz: "Otra" });
      await loDemasIgual(id, antes);
      const linea = [
        "",
        "Edición de No Conformidad",
        "Numero_Inicial:4|Numero_Final:5",
        "CAUSARAIZ_Inicial:Causa|CAUSARAIZ_Final:Otra",
        "Tipo_Inicial:NC|Tipo_Final:OB",
      ].join("\r\n");
      expect(await historial(id)).toMatchObject([{ titulo: EDICION, usuario: "prueba03", linea }]);
    });

    it("si el que se enseñó ya no es el siguiente, no se guarda nada y se ofrece el nuevo", async () => {
      const { auditoria, confirmar } = await conOtra();
      expect((await crear(auditoria, { ...ALTA, tipo: "OB" })).cuerpo.numero).toBe("5");
      const ya = " y el siguiente número libre ya no es el 5";
      await seRechaza(() => confirmar("5"), 409, ofrece("6", ya));
      expect((await confirmar("6")).cuerpo).toMatchObject({ tipo: "OB", numero: "6" });
    });

    it("dos personas lo confirman a la vez: una lo toma y a la otra se le ofrece el siguiente", async () => {
      const { auditoria, confirmar } = await conOtra();
      const id = await nueva({ idauditoria: auditoria, tipo: "OP", numero: "4" });
      const tambien = await abierta(id);
      const [una, otra] = await enOrden(
        db,
        (trx) =>
          sql`SELECT 1 FROM noconformidades_legacy.tbauditorias
            WHERE idauditoria = ${auditoria} FOR UPDATE`.execute(trx),
        [() => confirmar("5"), () => tambien("5")],
      );
      expect(una).toMatchObject({ estado: 200, cuerpo: { numero: "5" } });
      expect(otra).toMatchObject({ estado: 409, cuerpo: { numero: "6" } });
      expect(await fila(id)).toMatchObject({ tipo: "OP", numero: "4" });
    });

    it("si entretanto el suyo ha quedado libre, lo conserva", async () => {
      const { id, confirmar, otra } = await conOtra();
      await sql`UPDATE ${sql.table(TABLA)} SET tipo = 'OP' WHERE id = ${otra}`.execute(db);
      expect((await confirmar("5")).estado).toBe(200);
      expect(await fila(id)).toMatchObject({ tipo: "OB", numero: "4", causaraiz: "Otra" });
    });

    it("si entretanto la ha cambiado otra persona, se dice eso y no se guarda", async () => {
      const { id, confirmar } = await conOtra();
      await editar(id, { descripcion: "De otra" }, { sub: "4" });
      const antes = await todo();
      expect(await confirmar("5")).toMatchObject({ estado: 409, cuerpo: { codigo: "cambiada" } });
      expect(await todo()).toEqual(antes);
    });

    it("si la otra llega sin bloquear la auditoría, como desde el Access, también se ofrece", async () => {
      const { id, otra } = await conOtra({ ...OTRA, tipo: "OP" });
      const [respuesta] = await enOrden(
        db,
        (trx) => sql`UPDATE ${sql.table(TABLA)} SET tipo = 'OB' WHERE id = ${otra}`.execute(trx),
        [() => editar(id, CAMBIO)],
      );
      expect(respuesta).toEqual({ estado: 409, cuerpo: ofrece("5") });
    });

    it("donde la base no lo impide, tampoco se repite", async () => {
      const INDICE = "tbnoconformidadesauditoria_numeracion";
      const { rows } = await sql<{ crear: string }>`SELECT pg_get_indexdef(
        ${`noconformidades_legacy.${INDICE}`}::regclass) AS crear`.execute(db);
      const { id } = await conOtra();
      await sql`DROP INDEX ${sql.table(`noconformidades_legacy.${INDICE}`)}`.execute(db);
      try {
        await seRechaza(() => editar(id, CAMBIO), 409, ofrece("5"));
      } finally {
        await sql.raw(rows[0]?.crear ?? "").execute(db);
      }
    });
  });

  it("un tipo que ya no se ofrece vale si no se cambia, y su número tampoco", async () => {
    const id = await nueva({ tipo: "ZZ", numero: "7" });
    await seGuarda(id, { causa: "Otra" }, { causaraiz: "Otra" }, { tipo: "ZZ", numero: "7" });
    await seRechaza(() => editar(id, { tipo: "YY" }), 400, mal({ tipo: "Elija el tipo" }));
  });

  const SIN_CONTROL = {
    requiereControlEficacia: "No",
    motivoNoRequiereControlEficacia: "Motivo sin control",
  };
  const FILA_SIN_CONTROL = {
    requierecontroleficacia: "No",
    motivonorequierecontroleficacia: "Motivo sin control",
    fechaprevistacontroleficacia: null,
    controleficacia: null,
    fechacontroleficacia: null,
    resultadocontroleficacia: null,
    conformecontroleficacia: null,
  };
  const CON_RESULTADO = {
    fechacontroleficacia: "2026-03-01",
    resultadocontroleficacia: "Resultado",
    conformecontroleficacia: "Sí",
  };

  it.each<[string, (string | null)[][], Fila, string]>([
    ["sin ninguna acción", [], { estado: "REGISTRADA" }, "Sí"],
    ["con sus tareas terminadas", [["2026-02-10"]], { estado: "CERRADAPTECE" }, "Sí"],
    // Como el Access: sus acciones no se tocan y `cerrada` sigue contando sus tareas.
    ["con una tarea sin terminar", [["2026-02-10", null]], { estado: "ENEJECUCION" }, "No"],
  ])("deja de requerir acciones, %s: se cierra en la apertura", async (...caso) => {
    const [, acciones, guardada, cerrada] = caso;
    const id = await conAcciones(guardada, ...acciones);
    await seGuarda(
      id,
      { ...SIN_ACCION, ...SIN_CONTROL },
      {
        ...FILA_SIN_CONTROL,
        requiereaccioncorrectiva: "No",
        motivonoaccioncorrectiva: "Motivo sin acciones",
        fprevcierre: "2026-02-01T00:00:00",
        fechacierre: "2026-02-01T00:00:00",
        cerrada,
        estado: "Cerrada",
      },
    );
    expect(await titulos(id)).toEqual([EDICION]);
  });

  it("vuelve a requerir acciones: se abre, y el motivo se queda como en el Access", async () => {
    const id = await nueva({
      requiereaccioncorrectiva: "No",
      motivonoaccioncorrectiva: "Motivo sin acciones",
      ...FILA_SIN_CONTROL,
      fprevcierre: "2026-02-01",
      fechacierre: "2026-02-01",
      estado: "Cerrada",
    });
    await seGuarda(
      id,
      { requiereAccion: "Sí" },
      {
        requiereaccioncorrectiva: "Sí",
        fprevcierre: null,
        fechacierre: null,
        estado: "REGISTRADA",
      },
    );
  });

  it("el control pasa a «No»: se vacía entero, con su resultado, y se guarda el motivo", async () => {
    const id = await nueva(CON_RESULTADO);
    await seGuarda(id, SIN_CONTROL, FILA_SIN_CONTROL);
    // Y el motivo también se cambia después.
    const motivo = "Otro motivo";
    await seGuarda(
      id,
      { motivoNoRequiereControlEficacia: motivo },
      { motivonorequierecontroleficacia: motivo },
    );
    expect(await titulos(id)).toEqual([EDICION, EDICION]);
  });

  it("el control vuelve a «Sí»: se vacía el motivo, se guarda el plan y se anota aparte", async () => {
    const id = await nueva(FILA_SIN_CONTROL);
    await seGuarda(id, CON_CONTROL, {
      requierecontroleficacia: "Sí",
      motivonorequierecontroleficacia: null,
      fechaprevistacontroleficacia: "2099-06-01T00:00:00",
      controleficacia: "Control",
    });
    expect(await titulos(id)).toEqual([EDICION, PLAN]);
  });

  it("con resultado, el plan se cambia pero no se vacía", async () => {
    const id = await nueva(CON_RESULTADO);
    await seRechaza(
      () => editar(id, { fechaPrevistaControlEficacia: "", controlEficacia: " " }),
      400,
      mal({
        fechaPrevistaControlEficacia: "Ponga la fecha prevista",
        controlEficacia: "Escriba en qué consiste el control",
      }),
    );
    await seGuarda(id, { controlEficacia: "Otro" }, { controleficacia: "Otro" });
  });

  it("la apertura no puede pasar de la fecha prevista de cierre", async () => {
    const error = mal({ fechaApertura: APERTURA_TARDIA });
    const conTarea = await conAcciones({ estado: "ENEJECUCION" }, [null]);
    await seRechaza(() => editar(conTarea, { fechaApertura: "2026-02-21" }), 400, error);
    expect((await editar(conTarea, { fechaApertura: "2026-02-20" })).estado).toBe(200);
    // Sin acciones, la prevista es la apertura que tenía: como en el Access, solo se adelanta.
    const sinAcciones = await nueva({
      requiereaccioncorrectiva: "No",
      motivonoaccioncorrectiva: "Motivo",
      ...FILA_SIN_CONTROL,
    });
    await seRechaza(() => editar(sinAcciones, { fechaApertura: "2026-02-02" }), 400, error);
    expect((await editar(sinAcciones, { fechaApertura: "2026-01-31" })).estado).toBe(200);
    expect(await fila(sinAcciones)).toMatchObject({ fechacierre: "2026-01-31T00:00:00" });
  });

  it("si otra persona la ha cambiado, no se guarda y se dice quién, cuándo y lo que hay", async () => {
    const id = await nueva();
    // En el histórico de proyecto, el mismo número es otra cosa.
    await sql`INSERT INTO noconformidades_legacy.tblog (idnc, usuario, fecha, titulo)
      VALUES (${id}, 'prueba01', '2099-01-01', 'De una NC de proyecto')`.execute(db);
    const { valores } = await abrir(id);
    expect((await guardar(id, valores, { causa: "De otra" }, { sub: "4" })).estado).toBe(200);
    await seRechaza(() => guardar(id, valores, { descripcion: "Mía" }), 409, {
      error: "No se ha grabado: Persona Prueba04 ha cambiado esta no conformidad.",
      codigo: "cambiada",
      quien: "Persona Prueba04",
      cuando: expect.stringMatching(/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d$/),
      valores: { ...valores, causa: "De otra" },
    });
  });

  it("sin cambios, borrada, inexistente, sin la base o un técnico: no se guarda", async () => {
    const id = await nueva();
    const { valores } = await abrir(id);
    const cambio = { causa: "Otra" };
    await seRechaza(() => guardar(id, valores, { causa: " Causa " }), 409, {
      error: "No hay cambios que guardar.",
    });
    const borrada = await nueva({ borrado: -1, estado: "BORRADA" });
    await seRechaza(() => editar(borrada, cambio), 409, BORRADA);
    await seRechaza(() => guardar(99_999, valores, cambio), 404, NO_EXISTE);
    await seRechaza(() => llamar("GET", "/api/nc-auditoria/99999/edicion"), 404, NO_EXISTE);
    await seRechaza(() => llamar("PUT", `/api/nc-auditoria/${id}`, { valores: cambio }), 400, {
      error: "La petición no es válida.",
      campos: {},
    });
    await seRechaza(() => guardar(id, valores, cambio, TECNICO), 403, {
      error: "Solo Calidad y los administradores pueden hacer cambios en No Conformidades.",
    });
  });
});

describe("la nota, el borrado y la habilitación", () => {
  type Escritura = [metodo: Metodo, que: string, cuerpo?: object];
  const escribir = (id: number, [metodo, que, cuerpo]: Escritura, quien?: Quien) =>
    llamar(metodo, `/api/nc-auditoria/${id}/${que}`, cuerpo, quien);
  const BORRAR: Escritura = ["POST", "borrado", { motivo: " Motivo " }];
  const HABILITAR: Escritura = ["DELETE", "borrado"];
  const YA_BORRADA = { borrado: -1, motivoborrado: "Motivo", estado: "BORRADA" };

  it.each<[string, Fila, Escritura, Fila, string, (id: number) => unknown]>([
    [
      "la nota se guarda",
      {},
      ["PUT", "nota", { base: "Nota", nota: "Una\nDos" }],
      { notas: "Una\r\nDos" },
      "Registrar Notas",
      () => expect.stringMatching(/^\r\nAlta de No Conformidad\r\n[\s\S]*\r\nNotas:Una\r\nDos\r\n/),
    ],
    [
      "la nota se quita, y queda en el histórico",
      {},
      ["DELETE", "nota", { base: "Nota" }],
      { notas: null },
      "Registrar Eliminar Notas",
      () => "\r\nEdición de No Conformidad\r\nNotas_Inicial:Nota|Notas_Final:NULL",
    ],
    [
      "se borra",
      {},
      BORRAR,
      YA_BORRADA,
      "Borrado de No Conformidad de Auditoría",
      (id) => `Borrado de NoConformidad; Nº 1\r\nID: ${id}\r\nMotivo: Motivo`,
    ],
    [
      "se habilita",
      YA_BORRADA,
      HABILITAR,
      { borrado: 0, motivoborrado: null, estado: "REGISTRADA" },
      "Habilitación de No Conformidad de Auditoría",
      (id) => `Habilitación de NoConformidad; Nº 1\r\nID: ${id}`,
    ],
  ])("%s", async (_caso, guardada, escritura, cambiadas, titulo, linea) => {
    const id = await nueva(guardada);
    const [antes, suya] = [await todo(), await fila(id)];
    const estado = cambiadas.estado ?? suya.estado;
    expect(await escribir(id, escritura)).toEqual({
      estado: 200,
      cuerpo: { id, numero: "1", tipo: "NC", estadoAntes: suya.estado, estado },
    });
    expect(await fila(id)).toEqual({ ...suya, ...cambiadas });
    await loDemasIgual(id, antes);
    expect(await historial(id)).toMatchObject([{ titulo, usuario: "prueba03", linea: linea(id) }]);
  });

  it("lo que se rechaza: sin motivo, ya borrada, sin borrar y la nota que ya no es la misma", async () => {
    const [id, borrada] = [await nueva(), await nueva(YA_BORRADA)];
    const sinMotivo = mal({ motivo: "Escriba el motivo" });
    await seRechaza(() => escribir(id, ["POST", "borrado", { motivo: " " }]), 400, sinMotivo);
    await seRechaza(() => escribir(id, HABILITAR), 409, { error: "No está borrada." });
    await seRechaza(() => escribir(borrada, BORRAR), 409, { error: "Ya está borrada." });
    const nota: Escritura = ["PUT", "nota", { base: "Nota", nota: "Mía" }];
    for (const una of [nota, ["DELETE", "nota", { base: "Mía" }] satisfies Escritura]) {
      await seRechaza(() => escribir(borrada, una), 409, SIN_CONFIRMAR);
      expect((await escribir(borrada, una, { confirma: "borrada" })).estado).toBe(200);
    }
    expect(await titulos(borrada)).toEqual(["Registrar Notas", "Registrar Eliminar Notas"]);
    expect(
      (await escribir(id, ["PUT", "nota", { base: "Nota", nota: "De otra" }], { sub: "4" })).estado,
    ).toBe(200);
    await seRechaza(() => escribir(id, nota), 409, {
      error: "No se ha grabado: Persona Prueba04 ha cambiado esta no conformidad.",
      codigo: "cambiada",
      quien: "Persona Prueba04",
      cuando: expect.any(String),
      nota: "De otra",
    });
  });
});

describe("el control de eficacia", () => {
  const BASE: ValoresControl = {
    fechaPrevista: "2099-06-01",
    control: "Control",
    fecha: "",
    resultado: "",
    conforme: "",
  };
  const CONFORME = { fecha: "2026-03-01", resultado: "Resultado", conforme: "Sí" };
  const controlar = (id: number, cambios: object, base = BASE, quien?: Quien) =>
    llamar(
      "PUT",
      `/api/nc-auditoria/${id}/control-eficacia`,
      { base, valores: { ...base, ...cambios } },
      quien,
    );
  const TERMINADA = {
    estado: "CERRADAPTECE",
    fprevcierre: "2026-02-20",
    fechacierre: "2026-02-10",
  };
  const FILA_CONFORME = {
    fechacontroleficacia: "2026-03-01T00:00:00",
    resultadocontroleficacia: "Resultado",
    conformecontroleficacia: "Sí",
    estado: "Cerrada",
  };

  it.each<[string, Fila, object, object, Fila, string]>([
    ["el plan solo", {}, {}, { control: "Otro" }, { controleficacia: "Otro" }, PLAN],
    [
      "un resultado conforme, con todo terminado",
      {},
      {},
      CONFORME,
      FILA_CONFORME,
      "Registrar Resultado de Control de Eficacia",
    ],
    [
      "sin resultado",
      FILA_CONFORME,
      CONFORME,
      { fecha: "", resultado: "", conforme: "" },
      {
        fechacontroleficacia: null,
        resultadocontroleficacia: null,
        conformecontroleficacia: null,
        estado: "CERRADAPTECE",
      },
      "Registrar Eliminación de Resultado de Control de Eficacia",
    ],
    [
      "sin resultado si se vacía el plan, que se conserva",
      FILA_CONFORME,
      CONFORME,
      { fechaPrevista: "", control: "" },
      {
        fechacontroleficacia: null,
        resultadocontroleficacia: null,
        conformecontroleficacia: null,
        estado: "CERRADAPTECE",
      },
      "Registrar Eliminación de Resultado de Control de Eficacia",
    ],
  ])("se guarda %s", async (_caso, guardada, base, cambios, cambiadas, titulo) => {
    const id = await conAcciones({ ...TERMINADA, ...guardada }, ["2026-02-10"]);
    const [antes, suya] = [await todo(), await fila(id)];
    const estado = cambiadas.estado ?? suya.estado;
    expect(await controlar(id, cambios, { ...BASE, ...base })).toEqual({
      estado: 200,
      cuerpo: { id, numero: "1", tipo: "NC", estadoAntes: suya.estado, estado },
    });
    expect(await fila(id)).toEqual({ ...suya, ...cambiadas });
    await loDemasIgual(id, antes);
    expect(await titulos(id)).toEqual([titulo]);
  });

  it.each<[string, (string | null)[][]]>([
    ["sin acciones", []],
    ["con una acción sin tareas", [["2026-02-10"], []]],
    ["con una tarea sin terminar", [["2026-02-10", null]]],
  ])("no puede ser conforme %s", async (_caso, acciones) => {
    const id = await conAcciones({}, ...acciones);
    await seRechaza(
      () => controlar(id, CONFORME),
      400,
      mal({ conforme: "No puede ser conforme mientras queden tareas sin terminar" }),
    );
  });

  it("vaciar el plan sin resultado: se conserva y se dice", async () => {
    const id = await nueva();
    await seRechaza(() => controlar(id, { fechaPrevista: "", control: "" }), 409, {
      error: "No hay cambios que guardar. La previsión se conserva.",
    });
  });

  it("borrada, solo confirmándolo; si no requiere control o acciones, no se cambia", async () => {
    const casos: [Fila, object][] = [
      [{ borrado: -1 }, SIN_CONFIRMAR],
      [
        { requierecontroleficacia: "No" },
        { error: "Tiene marcado que no requiere control de eficacia. Se cambia en «General»." },
      ],
      [
        { requiereaccioncorrectiva: "No" },
        {
          error:
            "No requiere acciones correctivas, así que no tiene control de eficacia. Se cambia en «General».",
        },
      ],
    ];
    for (const [guardada, cuerpo] of casos) {
      const id = await nueva(guardada);
      await seRechaza(() => controlar(id, { control: "Otro" }), 409, cuerpo);
    }
    const { estado } = await controlar(await nueva({ borrado: -1 }), { control: "Otro" }, BASE, {
      confirma: "borrada",
    });
    expect(estado).toBe(200);
  });

  it("si otra persona lo ha cambiado, 409 con lo que hay; a un técnico, 403", async () => {
    const id = await nueva();
    expect((await controlar(id, { control: "De otra" }, BASE, { sub: "4" })).estado).toBe(200);
    await seRechaza(() => controlar(id, { control: "Mío" }), 409, {
      error: "No se ha grabado: Persona Prueba04 ha cambiado esta no conformidad.",
      codigo: "cambiada",
      quien: "Persona Prueba04",
      cuando: expect.any(String),
      valores: { ...BASE, control: "De otra" },
    });
    expect((await controlar(id, { control: "Mío" }, BASE, TECNICO)).estado).toBe(403);
  });
});

describe("cada escritura", () => {
  const ESCRITURAS: [string, Fila, (id: number, quien?: Quien) => ReturnType<typeof llamar>][] = [
    ["el alta", {}, async (id, quien) => crear(Number((await fila(id)).idauditoria), ALTA, quien)],
    [
      "la edición",
      {},
      (id, quien) => editar(id, { causa: "Otra", puntoNorma: "Punto sin guardar" }, quien),
    ],
    [
      "la nota",
      {},
      (id, quien) =>
        llamar("PUT", `/api/nc-auditoria/${id}/nota`, { base: "Nota", nota: "Otra" }, quien),
    ],
    [
      "el borrado",
      {},
      (id, quien) => llamar("POST", `/api/nc-auditoria/${id}/borrado`, { motivo: "M" }, quien),
    ],
    [
      "la habilitación",
      { borrado: -1 },
      (id, quien) => llamar("DELETE", `/api/nc-auditoria/${id}/borrado`, undefined, quien),
    ],
    [
      "el control de eficacia",
      {},
      (id, quien) => {
        const base = { fechaPrevista: "2099-06-01", control: "Control" };
        const vacio = { fecha: "", resultado: "", conforme: "" };
        const payload = {
          base: { ...base, ...vacio },
          valores: { ...base, control: "Otro", ...vacio },
        };
        return llamar("PUT", `/api/nc-auditoria/${id}/control-eficacia`, payload, quien);
      },
    ],
  ];

  it.each(ESCRITURAS)("%s: si falla el histórico, no queda nada", async (...caso) => {
    const [, guardada, escribir] = caso;
    const id = await nueva(guardada);
    const antes = await todo();
    await sql`ALTER TABLE noconformidades_legacy.tblogauditoria
      ADD CONSTRAINT falla CHECK (false) NOT VALID`.execute(db);
    try {
      expect((await escribir(id)).estado).toBe(500);
    } finally {
      await sql`ALTER TABLE noconformidades_legacy.tblogauditoria DROP CONSTRAINT falla`.execute(
        db,
      );
    }
    expect(await todo()).toEqual(antes);
  });

  it.each(ESCRITURAS)("%s: firma quien actúa de verdad", async (...caso) => {
    const [, guardada, escribir] = caso;
    const id = await nueva(guardada);
    const { cuerpo } = await escribir(id, ACTUANDO);
    expect(await historial(cuerpo.id)).toMatchObject([{ usuario: "prueba04" }]);
  });
});
