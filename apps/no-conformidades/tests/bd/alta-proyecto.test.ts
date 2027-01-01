import { createLogger } from "@dys/registro";
import type { FastifyInstance } from "fastify";
import { type Kysely, sql } from "kysely";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { buildApp } from "../../src/server/app.js";
import { loadConfig } from "../../src/server/config.js";
import { createDb, type Database } from "../../src/server/db.js";
import { sembrar } from "../../src/server/seed-datos.js";
import { MENSAJES_ALTA } from "../../src/shared/alta-proyecto.js";
import { CABECERA_PASE, type Claves, crearClaves, firmarPase } from "../ayudas.js";
import { type BdTemporal, crearBd } from "./pg.js";

type Fila = Record<string, string | number | null>;
const persona = (id: number, usuariored: string): Fila => ({
  id,
  correousuario: `prueba0${id}@empresa.test`,
  usuariored,
  nombre: `Persona Prueba0${id}`,
});

/** Además de la semilla, lo que ella no tiene. */
const EXTRAS: [string, Fila[]][] = [
  // La 6 no tiene usuario de red; la 7 solo es jefe de proyecto porque ya lo es en una NC.
  ["lanzadera_legacy.tbusuariosaplicaciones", [persona(6, ""), persona(7, "prueba07")]],
  [
    "expedientes_legacy.tbexpedientes",
    [
      { idexpediente: 3, codexp: null, titulo: "Sin código" },
      {
        idexpediente: 30,
        codexp: "EXP-PRUEBA-30",
        nemotecnico: "NORTE",
        titulo: "Válvula 100%",
        idresponsablecalidad: 3,
      },
    ],
  ],
  [
    "expedientes_legacy.tbexpedientesresponsables",
    [{ idexpedienteresponsable: 301, idexpediente: 30, idusuario: 6, esjefeproyecto: "Sí" }],
  ],
  [
    "noconformidades_legacy.tbnoconformidades",
    // El último número es el 41: los otros dos códigos no son «NC» y cuatro cifras.
    ["NC0041", "NC99999", "NC-Extra"].map((codigonoconformidad) => ({
      codigonoconformidad,
      expediente: "",
      responsabletelefonica: "PRUEBA07",
    })),
  ],
];

const elegible = (id: number, valor?: string) => {
  const nombre = `Persona Prueba0${id}`;
  return { id, valor: valor ?? nombre, nombre };
};

const ALTA = {
  idExpediente: 2,
  descripcion: " Descripción de 'prueba'; sigue ",
  causa: "Causa; de 'prueba'",
  idTipo: 2,
  fechaApertura: "2099-03-10",
  detectadoPor: "Provedor",
  entidadResponsable: "Subcontratista",
  responsableCalidad: "Persona Prueba04",
  requiereControlEficacia: "No",
  motivoNoRequiereControlEficacia: "Motivo de prueba",
};
const CON_CONTROL = {
  ...ALTA,
  idExpediente: 1,
  responsableCalidad: "Persona Prueba03",
  jefeProyecto: "prueba01",
  requiereControlEficacia: "Sí",
  fechaPrevistaControlEficacia: "2099-06-01",
  controlEficacia: "Control de prueba",
  vehiculo: "Vehículo de prueba",
  concesion: "Concesión de prueba",
};

const logger = createLogger({ serviceName: "prueba", environment: "test", enabled: false });
let bd: BdTemporal;
let db: Kysely<Database>;
let claves: Claves;
let app: FastifyInstance;
beforeAll(async () => {
  bd = await crearBd(true);
  await sembrar(bd.db, "2026-03-15");
  for (const [tabla, filas] of EXTRAS) {
    await bd.db.withTables<Record<string, Fila>>().insertInto(tabla).values(filas).execute();
  }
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
const cabeceras = async ({
  sub = "3",
  permiso = "EsUsuarioCalidad",
  suplantacion,
}: Quien = {}) => ({
  [CABECERA_PASE]: await firmarPase(claves, { [permiso]: true }, { sub, suplantacion }),
  "sec-fetch-site": "same-origin",
  "x-confirmar-actuar": "1",
});
const pedir = async (url: string, quien?: Quien) =>
  app.inject({ url, headers: await cabeceras(quien) });
const crear = async (payload: object, quien?: Quien) => {
  const headers = await cabeceras(quien);
  const res = await app.inject({ method: "POST", url: "/api/nc-proyecto", payload, headers });
  return { estado: res.statusCode, cuerpo: res.json() };
};

const filas = async (tabla: "tbnoconformidades" | "tblog", columna: string, id: number) =>
  (
    await sql<{ fila: Record<string, unknown> }>`
      SELECT to_jsonb(t) AS fila FROM ${sql.table(`noconformidades_legacy.${tabla}`)} t
      WHERE ${sql.ref(columna)} = ${id} ORDER BY 1`.execute(db)
  ).rows.map((r) => r.fila);
/** Todo lo que un alta puede escribir. */
const guardado = async () =>
  (
    await sql`SELECT
      (SELECT jsonb_agg(n ORDER BY n.idnoconformidad) FROM noconformidades_legacy.tbnoconformidades n) AS ncs,
      (SELECT jsonb_agg(l ORDER BY l.idlog) FROM noconformidades_legacy.tblog l) AS registro`.execute(
      db,
    )
  ).rows;

describe("lo que se ofrece", () => {
  it("los tipos y las personas, cada una con lo que se guarda de ella", async () => {
    const res = await pedir("/api/nc-proyecto/alta/opciones");
    expect([res.statusCode, res.json()]).toEqual([
      200,
      {
        tipos: [
          { id: 1, nombre: "Tipo de prueba 1" },
          { id: 2, nombre: "Tipo de prueba 2" },
        ],
        calidad: [elegible(3), elegible(4)],
        jefes: [1, 2, 3, 4, 7].map((id) => elegible(id, `prueba0${id}`)),
      },
    ]);
  });

  it.each<[string, string, number[]]>([
    ["sin nada, todos", "", [3, 30, 2, 1]],
    ["por el identificador, que tiene que ser igual", "?q=3", [3]],
    ["por el identificador de otro", "?q=30", [30]],
    ["por el nemotécnico, sin distinguir mayúsculas", "?q=prueba%20u", [1]],
    ["por el título", "?q=V%C3%81LVULA%20100%25", [30]],
    ["por el responsable de Calidad", "?calidad=3", [30, 1]],
    ["por las dos cosas", "?q=norte&calidad=3", [30]],
    ["sin que ninguno cumpla las dos", "?q=norte&calidad=4", []],
  ])("expedientes: %s", async (_caso, consulta, ids) => {
    const res = await pedir(`/api/expedientes${consulta}`);
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ total: ids.length, page: 1, size: 50 });
    expect(res.json().items.map((e: { id: number }) => e.id)).toEqual(ids);
  });

  it("de cada expediente, sus jurídicas y sus personas, o nada si no las tiene", async () => {
    const items = (await pedir("/api/expedientes")).json().items;
    expect(items.map(({ id, ...e }: { id: number }) => [id, e])).toEqual([
      [
        3,
        {
          codexp: "",
          nemotecnico: "",
          titulo: "Sin código",
          juridicas: "",
          responsableCalidad: null,
          jefeProyecto: null,
        },
      ],
      [
        30,
        {
          codexp: "EXP-PRUEBA-30",
          nemotecnico: "NORTE",
          titulo: "Válvula 100%",
          juridicas: "",
          responsableCalidad: elegible(3),
          // Lo tiene, pero sin usuario de red no se puede guardar.
          jefeProyecto: null,
        },
      ],
      [
        2,
        {
          codexp: "EXP-PRUEBA-02",
          nemotecnico: "PRUEBA DOS",
          titulo: "Expediente de prueba 2",
          juridicas: "Jurídica Prueba A|Jurídica Prueba B",
          responsableCalidad: elegible(4),
          jefeProyecto: elegible(2, "prueba02"),
        },
      ],
      [
        1,
        {
          codexp: "EXP-PRUEBA-01",
          nemotecnico: "PRUEBA UNO",
          titulo: "Expediente de prueba 1",
          juridicas: "Jurídica Prueba A",
          responsableCalidad: elegible(3),
          jefeProyecto: elegible(1, "prueba01"),
        },
      ],
    ]);
  });

  it("un técnico los busca para filtrar, sin sus personas ni sus jurídicas", async () => {
    const res = await pedir("/api/expedientes?q=uno&calidad=3", { permiso: "EsUsuarioTecnico" });
    expect([res.statusCode, res.json().items]).toEqual([
      200,
      [
        {
          id: 1,
          codexp: "EXP-PRUEBA-01",
          nemotecnico: "PRUEBA UNO",
          titulo: "Expediente de prueba 1",
          juridicas: "",
          responsableCalidad: null,
          jefeProyecto: null,
        },
      ],
    ]);
  });

  it("van por páginas, con el tope de las demás búsquedas", async () => {
    const pagina = (await pedir("/api/expedientes?size=1&page=2")).json();
    expect(pagina).toMatchObject({ total: 4, page: 2, size: 1, paginas: 4, items: [{ id: 30 }] });
    const res = await pedir("/api/expedientes?size=201&calidad=x");
    expect([res.statusCode, res.json()]).toEqual([
      400,
      { error: "Parámetros no válidos: calidad, size." },
    ]);
  });
});

describe("lo que se rechaza, sin guardar nada", () => {
  let antes: unknown;
  beforeEach(async () => {
    antes = await guardado();
  });

  it.each<[string, object, object]>([
    [
      "todo lo que falta, a la vez",
      {},
      {
        idExpediente: "Elija un expediente",
        descripcion: "Escriba la descripción",
        causa: "Escriba la causa raíz",
        idTipo: "Elija la tipología",
        fechaApertura: "Ponga la fecha de apertura",
        detectadoPor: "Diga quién la ha detectado",
        entidadResponsable: "Elija la entidad responsable",
        responsableCalidad: "Elija el responsable de Calidad",
        requiereControlEficacia: "Diga si requiere control de eficacia",
      },
    ],
    [
      "lo que no está entre lo que se ofrece, junto con lo que falta",
      {
        ...ALTA,
        idExpediente: 999,
        idTipo: 999,
        // Existen, pero una no es de Calidad y la otra no tiene usuario de red.
        responsableCalidad: "Persona Prueba01",
        jefeProyecto: "Persona Prueba06",
        motivoNoRequiereControlEficacia: " ",
      },
      {
        idExpediente: "Elija un expediente",
        idTipo: "Elija la tipología",
        responsableCalidad: "Elija el responsable de Calidad",
        jefeProyecto: MENSAJES_ALTA.jefeProyecto,
        motivoNoRequiereControlEficacia: "Escriba el motivo de que no requiera control de eficacia",
      },
    ],
    [
      "un expediente sin código",
      { ...ALTA, idExpediente: 3 },
      { idExpediente: "Este expediente no tiene código. Elija otro" },
    ],
  ])("400 con %s", async (_caso, payload, campos) => {
    expect(await crear(payload)).toEqual({
      estado: 400,
      cuerpo: { error: "Faltan datos o hay alguno que no es válido.", campos },
    });
    expect(await guardado()).toEqual(antes);
  });

  it("403 a un técnico", async () => {
    expect(await crear(ALTA, { sub: "1", permiso: "EsUsuarioTecnico" })).toEqual({
      estado: 403,
      cuerpo: {
        error: "Solo Calidad y los administradores pueden hacer cambios en No Conformidades.",
      },
    });
    expect(await guardado()).toEqual(antes);
  });

  it("409 a quien no tiene usuario de red, también si actúa como alguien que sí", async () => {
    const actor = { actor_id_lanzadera: "6", actor_nombre: "Persona Prueba06", modo: "actuar" };
    for (const quien of [{ sub: "6" }, { suplantacion: actor }]) {
      const { estado, cuerpo } = await crear(ALTA, quien);
      expect([estado, cuerpo.error]).toEqual([
        409,
        "Su cuenta no tiene usuario de red en la Lanzadera. Pida a quien la administra que lo añada.",
      ]);
    }
    expect(await guardado()).toEqual(antes);
  });

  it("si falla la última fila del histórico, no queda la NC ni la primera", async () => {
    await sql`ALTER TABLE noconformidades_legacy.tblog ADD CONSTRAINT falla
      CHECK (titulo <> 'Registrar Control de Eficacia') NOT VALID`.execute(db);
    try {
      expect((await crear(CON_CONTROL)).estado).toBe(500);
    } finally {
      await sql`ALTER TABLE noconformidades_legacy.tblog DROP CONSTRAINT falla`.execute(db);
    }
    expect(await guardado()).toEqual(antes);
  });
});

describe("lo que se guarda", () => {
  /** La fila entera de un alta con «No» y sin nada opcional. */
  const FILA = {
    idnoconformidad: expect.any(Number),
    juridica: "Jurídica Prueba A|Jurídica Prueba B",
    codigonoconformidad: "NC0042",
    esnoconformidad: -1,
    expediente: "EXP-PRUEBA-02",
    proyecto: null,
    vehiculo: null,
    descripcion: "Descripción de prueba: sigue",
    causa: "Causa; de 'prueba'",
    entidadresponsable: "Subcontratista",
    responsabletelefonica: null,
    fechaapertura: "2099-03-10T00:00:00",
    fechacierre: null,
    fprevcierre: null,
    tipo: null,
    notas: null,
    borrado: 0,
    requiereacr: -1,
    acr: null,
    motivoborrado: null,
    requierecontroleficacia: "No",
    controleficacia: null,
    fechacontroleficacia: null,
    fechaprevistacontroleficacia: null,
    resultadocontroleficacia: null,
    conformecontroleficacia: null,
    responsablecalidad: "Persona Prueba04",
    idexpediente: 2,
    codexp: "EXP-PRUEBA-02",
    nemotecnico: "PRUEBA DOS",
    juridicaexp: "Jurídica Prueba A|Jurídica Prueba B",
    responsablecalidadexp: null,
    causayanalisraiz: "Causa; de 'prueba'",
    tipologia: null,
    // El valor por defecto de la columna.
    idproyecto: 0,
    codigoriesgo: null,
    detectadopor: "Provedor",
    responsableejecucion: null,
    estado: "REGISTRADA",
    idtipo: 2,
    cerrada: "Sí",
    idncasociada: null,
    codigonoconformidadasociada: null,
    codconcesionasociada: null,
    motivonorequierecontroleficacia: "Motivo de prueba",
  };

  it("con «No», el motivo y no el control, y una fila en el histórico", async () => {
    const { estado, cuerpo } = await crear({ ...ALTA, controlEficacia: "No se guarda" });
    expect([estado, cuerpo]).toEqual([201, { id: expect.any(Number), codigo: "NC0042" }]);
    expect(await filas("tbnoconformidades", "idnoconformidad", cuerpo.id)).toEqual([FILA]);
    const registro = await filas("tblog", "idnc", cuerpo.id);
    expect(registro).toEqual([
      expect.objectContaining({ titulo: "Alta de NC", usuario: "prueba03", idac: null }),
    ]);
    const linea = String(registro[0]?.linea).split("\r\n");
    expect(linea).toHaveLength(40);
    expect(linea.slice(0, 3)).toEqual([
      "",
      "Alta de No Conformidad",
      `IDNoConformidad:${cuerpo.id}`,
    ]);
    expect(linea).toContain("ESTADO:REGISTRADA");
  });

  it("con «Sí», el control y no el motivo, y dos filas iguales en el histórico; se encuentra y se abre", async () => {
    const { estado, cuerpo } = await crear(CON_CONTROL);
    expect([estado, cuerpo.codigo]).toEqual([201, "NC0043"]);
    expect(await filas("tbnoconformidades", "idnoconformidad", cuerpo.id)).toEqual([
      {
        ...FILA,
        codigonoconformidad: "NC0043",
        idexpediente: 1,
        codexp: "EXP-PRUEBA-01",
        expediente: "EXP-PRUEBA-01",
        nemotecnico: "PRUEBA UNO",
        juridica: "Jurídica Prueba A",
        juridicaexp: "Jurídica Prueba A",
        responsablecalidad: "Persona Prueba03",
        responsabletelefonica: "prueba01",
        vehiculo: "Vehículo de prueba",
        codconcesionasociada: "Concesión de prueba",
        requierecontroleficacia: "Sí",
        fechaprevistacontroleficacia: "2099-06-01T00:00:00",
        controleficacia: "Control de prueba",
        motivonorequierecontroleficacia: null,
      },
    ]);
    const registro = await filas("tblog", "idnc", cuerpo.id);
    expect(registro.map((r) => r.titulo)).toEqual(["Alta de NC", "Registrar Control de Eficacia"]);
    expect(registro[0]?.linea).toContain("\r\nControlEficacia:Control de prueba\r\n");
    expect(registro[1]?.linea).toBe(registro[0]?.linea);

    const lista = (await pedir(`/api/nc-proyecto?codigo=${cuerpo.codigo}`)).json();
    expect(lista.items).toMatchObject([{ id: cuerpo.id, estado: "REGISTRADA" }]);
    const ficha = await pedir(`/api/nc-proyecto/${cuerpo.id}`);
    expect(ficha.json()).toMatchObject({
      codigo: "NC0043",
      general: { jefeProyecto: "Persona Prueba01", concesion: "Concesión de prueba" },
      eficacia: { prevista: "2099-06-01", control: "Control de prueba" },
    });
  });

  it("con «Sí» y sin datos del control también hay dos filas en el histórico", async () => {
    const { cuerpo } = await crear({ ...ALTA, requiereControlEficacia: "Sí" });
    expect(await filas("tblog", "idnc", cuerpo.id)).toHaveLength(2);
  });

  it("al actuar como otra persona, el histórico lo firma quien actúa", async () => {
    const actor = { actor_id_lanzadera: "4", actor_nombre: "Persona Prueba04", modo: "actuar" };
    const { cuerpo } = await crear(ALTA, { sub: "3", suplantacion: actor });
    const registro = await filas("tblog", "idnc", cuerpo.id);
    expect(registro.map((r) => r.usuario)).toEqual(["prueba04"]);
  });

  it("dos altas a la vez que calculan el mismo código acaban con códigos distintos", async () => {
    // Con la tabla bloqueada para escribir, las dos leen el mismo último número antes de que ninguna entre.
    const altas = await db.transaction().execute(async (trx) => {
      await sql`LOCK TABLE noconformidades_legacy.tbnoconformidades IN SHARE MODE`.execute(trx);
      const lanzadas = Promise.all([crear(ALTA), crear(CON_CONTROL)]);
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
    const [una, otra] = await altas.lanzadas;
    expect([una.estado, otra.estado]).toEqual([201, 201]);
    const numeros = [una, otra].map(({ cuerpo }) => Number(cuerpo.codigo.slice(2))).toSorted();
    expect(numeros[1]).toBe((numeros[0] ?? 0) + 1);
  });
});
