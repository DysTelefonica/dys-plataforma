import { createLogger } from "@dys/registro";
import type { FastifyInstance } from "fastify";
import { type RawBuilder, sql } from "kysely";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "../../src/server/app.js";
import { loadConfig } from "../../src/server/config.js";
import { createDb, type Database } from "../../src/server/db.js";
import { hoyEnMadrid } from "../../src/server/fechas.js";
import { sembrar } from "../../src/server/seed-datos.js";
import { type FichaNc, fichaNcSchema, historialSchema } from "../../src/shared/ficha-proyecto.js";
import { CABECERA_PASE, type Claves, crearClaves, firmarPase } from "../ayudas.js";
import { type BdTemporal, crearBd } from "./pg.js";

// Las citas `fichero:línea` son del código del Access.
const HOY = hoyEnMadrid();
const dia = (n: number) =>
  new Date(Date.parse(`${HOY}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

type Fila = Record<string, string | number | null>;

const accion = (idaccioncorrectiva: number, naccion: number | null, otros: Fila = {}): Fila => ({
  idaccioncorrectiva,
  idnoconformidad: 202,
  naccion,
  accioncorrectiva: `Acción ${idaccioncorrectiva}`,
  ...otros,
});
const tarea = (ac: number, n: number, inicio?: number, prevista?: number, fin?: number): Fila => ({
  idaccionrealizada: ac * 10 + n,
  idaccioncorrectiva: ac,
  naccion: n,
  accionrealizada: `Tarea ${ac * 10 + n}`,
  fechainicio: inicio === undefined ? null : dia(inicio),
  fechafinprevista: prevista === undefined ? null : dia(prevista),
  fechafinreal: fin === undefined ? null : dia(fin),
});

const entrada = (otros: Fila): Fila => ({ titulo: null, linea: null, ...otros });

/** Además de la semilla (NC 1 a 16), lo que ella no tiene. */
const EXTRAS: [string, Fila[]][] = [
  [
    "noconformidades_legacy.tbnoconformidades",
    [
      // Todo lo que puede faltar, falta.
      { idnoconformidad: 201, codigonoconformidad: "NC0201", expediente: "" },
      // Vinculada a una que ya no existe: es como si no lo estuviera (NCProyecto.cls:278).
      {
        idnoconformidad: 202,
        codigonoconformidad: "NC0202",
        expediente: "",
        idncasociada: 999,
        idexpediente: 2,
        causayanalisraiz: "Causa propia",
        detectadopor: "Provedor",
        responsabletelefonica: "PRUEBA02",
      },
    ],
  ],
  [
    "noconformidades_legacy.tbncaccioncorrectivas",
    [
      // Lo guardado no está al día: el estado y las fechas se calculan al leer.
      accion(2024, 4, { estado: "ACTIVA", fechafinalultima: dia(-1), notas: "Nota de la acción" }),
      accion(2023, 3),
      accion(2022, 2),
      accion(2021, 1, { responsable: "nadie" }),
      accion(2025, 5),
      accion(2020, null),
    ],
  ],
  [
    "noconformidades_legacy.tbncaccionesrealizadas",
    [
      tarea(2021, 2, -9, 5),
      tarea(2021, 1, -9),
      tarea(2022, 1, -9, -1),
      tarea(2022, 2, -20, -10, -8),
      tarea(2023, 1, undefined, 3),
      tarea(2024, 1, -9, 0),
      tarea(2024, 2, -12, -3, -2),
      tarea(2025, 1, undefined, undefined, -1),
    ],
  ],
  [
    "noconformidades_legacy.tbreplanificacionesproyecto",
    [
      {
        idreplanificacion: 11,
        idnoconformidad: 7,
        idaccionrealizada: 711,
        fechareprogramacion: dia(-6),
        fechaprevistaalinicio: dia(-7),
        fechaprevistareplanificada: dia(-1),
      },
    ],
  ],
  [
    "noconformidades_legacy.tbncdocumentos",
    [
      { iddocumento: 11, idnoconformidad: 7, documento: "Doc 11", nombreanexo: null },
      {
        iddocumento: 12,
        idaccionrealizada: 711,
        documento: "Doc 12",
        nombreanexo: "\\\\equipo\\carpeta\\NC0007_AR0711_01.pdf",
      },
      { iddocumento: 13, idaccionrealizada: 1611, documento: "Doc 13", nombreanexo: "a.pdf" },
    ],
  ],
  [
    "noconformidades_legacy.tblog",
    [
      entrada({
        idlog: 3,
        idnc: 4,
        usuario: "PRUEBA03",
        fecha: `${dia(-1)}T10:20:30`,
        linea: null,
      }),
      entrada({
        idlog: 2,
        idnc: 4,
        usuario: "nadie",
        fecha: `${dia(-2)}T08:00:00`,
        titulo: "Cambio de prueba",
        linea: "Uno\r\n\r\n  \r\nDos",
      }),
      entrada({ idlog: 4, idac: 41, usuario: null, fecha: null, titulo: "De la acción" }),
      entrada({ idlog: 5, idar: 411, usuario: "prueba01", fecha: null, titulo: "De la tarea" }),
    ],
  ],
];

let bd: BdTemporal;
let claves: Claves;
let app: FastifyInstance;
let lineas: string[] = [];
const sink = { write: (linea: string) => void lineas.push(linea) };
const logger = createLogger({
  serviceName: "prueba",
  environment: "test",
  level: "DEBUG",
  stdout: sink,
  stderr: sink,
});

beforeAll(async () => {
  bd = await crearBd(true);
  await sembrar(bd.db, HOY);
  for (const [tabla, filas] of EXTRAS) {
    await bd.db.withTables<Record<string, Fila>>().insertInto(tabla).values(filas).execute();
  }
  // La 16 es una copia de la 7: se separan para ver de cuál sale cada dato.
  await sql`UPDATE noconformidades_legacy.tbnoconformidades SET
    causayanalisraiz = 'Causa ' || idnoconformidad, vehiculo = 'Vehículo ' || idnoconformidad,
    entidadresponsable = 'Entidad ' || idnoconformidad, notas = 'Notas ' || idnoconformidad,
    codconcesionasociada = 'Concesión ' || idnoconformidad,
    idtipo = CASE idnoconformidad WHEN 7 THEN 2 ELSE 1 END,
    requierecontroleficacia = CASE idnoconformidad WHEN 7 THEN 'Sí' ELSE 'No' END,
    controleficacia = 'Control ' || idnoconformidad
    WHERE idnoconformidad IN (7, 16)`.execute(bd.db);
  await sql`UPDATE noconformidades_legacy.tbncaccionesrealizadas SET fechafinprevista = ${dia(9)}
    WHERE idaccionrealizada = 1611`.execute(bd.db);
  claves = await crearClaves();
  app = await buildApp(loadConfig({ LANZADERA_JWKS: JSON.stringify(claves.jwks) }), {
    logger,
    // Su propia conexión: la cierra la aplicación.
    db: createDb<Database>(bd.url, logger),
  });
});
afterAll(async () => {
  await app.close();
  await bd.cerrar();
});

const CALIDAD = { EsUsuarioCalidad: true };
type Pase = [permisos?: object, cambios?: Record<string, unknown>];
const pedir = async (ruta: string, ...pase: Pase) =>
  app.inject({
    url: `/api/nc-proyecto/${ruta}`,
    headers: { [CABECERA_PASE]: await firmarPase(claves, ...pase) },
  });
const ficha = async (id: number, permisos: object = CALIDAD): Promise<FichaNc> => {
  const res = await pedir(`${id}`, permisos);
  expect([res.statusCode, res.json()]).toEqual([200, expect.anything()]);
  return fichaNcSchema.strict().parse(res.json());
};

describe("la ficha", () => {
  it("trae cada dato de cada pestaña", async () => {
    const nc = await ficha(4);
    expect(nc).toEqual({
      id: 4,
      codigo: "NC0004",
      estado: "ENEJECUCION",
      original: null,
      general: {
        expediente: "PRUEBA UNO (EXP-PRUEBA-01)",
        juridica: "Jurídica Prueba A",
        descripcion: "Descripción de prueba de la NC 4.",
        causa: "Causa de prueba.",
        tipo: "Tipo de prueba 2",
        entidadResponsable: "Telefónica",
        detectadoPor: "RAC",
        responsableCalidad: "Persona Prueba03",
        jefeProyecto: "Persona Prueba01",
        vehiculo: "",
        concesion: "",
        riesgos: [
          { codigo: "R001", descripcion: "Riesgo de prueba R001" },
          { codigo: "R002", descripcion: "Riesgo de prueba R002" },
        ],
        apertura: dia(-120),
        cierrePrevisto: dia(60),
        cierre: null,
        requiereControl: "Sí",
        motivoNoRequiere: "",
      },
      porCompletar: [],
      acciones: [
        expect.objectContaining({
          id: 41,
          numero: 1,
          texto: "Acción correctiva de prueba 1",
          responsable: "Persona Prueba01",
          estado: "ACTIVA",
          inicio: dia(-110),
          finPrevisto: dia(30),
          // Con una tarea sin terminar no hay fin real (ACProyecto.cls:483).
          finReal: null,
          cambios: 1,
        }),
        expect.objectContaining({ id: 42, numero: 2, cambios: 0 }),
      ],
      eficacia: { prevista: null, control: "", fecha: null, resultado: "", conforme: "" },
      replanificaciones: [
        {
          id: 1,
          numeroAccion: 2,
          numeroTarea: 1,
          accion: "Acción correctiva de prueba 2",
          tarea: "Tarea de prueba 1",
          fecha: dia(-45),
          antes: dia(-40),
          despues: dia(-5),
          observaciones: "Replanificación de prueba.",
        },
        expect.objectContaining({ id: 2, fecha: dia(-10), antes: dia(-5), despues: dia(60) }),
      ],
      notas: "Nota de prueba de la NC 4.",
      // Los de la NC y los de sus tareas (constructor.bas:738-772).
      documentos: [
        { id: 1, titulo: "Documento de prueba 1", archivo: "NC0004_01.pdf" },
        { id: 2, titulo: "Documento de prueba 2", archivo: "NC0004_AR0411_01.pdf" },
      ],
      motivoBorrado: null,
    });
    expect(nc.acciones[0]?.tareas).toEqual([
      {
        id: 411,
        numero: 1,
        texto: "Tarea de prueba 1",
        responsable: "Persona Prueba01",
        estado: "FINALIZADA",
        inicio: dia(-110),
        finPrevisto: dia(-60),
        finReal: dia(-65),
        notas: "",
        cambios: 1,
        documentos: [{ id: 2, titulo: "Documento de prueba 2", archivo: "NC0004_AR0411_01.pdf" }],
      },
      expect.objectContaining({ id: 412, estado: "ACTIVA", finReal: null, documentos: [] }),
    ]);
  });

  it("trae el control de eficacia, y el motivo solo si no lo requiere", async () => {
    const con = await ficha(9);
    expect(con.eficacia).toEqual({
      prevista: dia(-60),
      control: "Control de eficacia de prueba.",
      fecha: dia(-58),
      resultado: "Resultado de prueba.",
      conforme: "Sí",
    });
    expect(con.general).toMatchObject({ cierre: dia(-120), motivoNoRequiere: "" });
    // FuncionesGenerales.bas:2091 y Form_FormNCProyectoGeneral.cls:670.
    const sin = await ficha(8);
    expect([sin.eficacia, sin.general.requiereControl, sin.general.motivoNoRequiere]).toEqual([
      null,
      "No",
      "Motivo de prueba.",
    ]);
  });

  it("deja vacío lo que no hay", async () => {
    expect(await ficha(201)).toEqual({
      id: 201,
      codigo: "NC0201",
      estado: "REGISTRADA",
      original: null,
      general: {
        ...Object.fromEntries(
          Object.keys(fichaNcSchema.shape.general.shape).map((campo) => [campo, ""]),
        ),
        riesgos: [],
        apertura: null,
        cierrePrevisto: null,
        cierre: null,
      },
      porCompletar: ["general", "acciones", "eficacia"],
      acciones: [],
      eficacia: { prevista: null, control: "", fecha: null, resultado: "", conforme: "" },
      replanificaciones: [],
      notas: "",
      documentos: [],
      motivoBorrado: null,
    });
  });

  it("ordena acciones y tareas por su número y calcula sus estados al leer", async () => {
    const { acciones, general, original } = await ficha(202);
    // Entorno.cls:131-133; ACProyecto.cls:152-193 y ARProyecto.cls:95-156.
    expect(
      acciones.map((a) => [a.id, a.estado, a.finReal, a.tareas.map((t) => [t.id, t.estado])]),
    ).toEqual([
      [2020, "SINACCIONES", null, []],
      [
        2021,
        "PTEREREGULARIZAR",
        null,
        [
          [20211, "IRREGULAR"],
          [20212, "ACTIVA"],
        ],
      ],
      [
        2022,
        "PTEREPLANIFICAR",
        null,
        [
          [20221, "PTEREPLANIFICAR"],
          [20222, "FINALIZADA"],
        ],
      ],
      // Con fin previsto y sin inicio, la tarea es irregular y la acción, no (FuncionesGenerales.bas:3314).
      [2023, "ACTIVA", null, [[20231, "IRREGULAR"]]],
      [
        2024,
        "ACTIVA",
        null,
        [
          [20241, "ACTIVA"],
          [20242, "FINALIZADA"],
        ],
      ],
      [2025, "FINALIZADA", dia(-1), [[20251, "IRREGULAR"]]],
    ]);
    expect(acciones.find((a) => a.id === 2024)?.notas).toBe("Nota de la acción");
    // Un usuario de red que no existe no tiene nombre (Form_FormNCProyectoAcciones.cls:652).
    expect(acciones.find((a) => a.id === 2021)?.responsable).toBe("");
    // Sin responsable de Calidad, el del expediente (Form_FormNCProyectoGeneral.cls:551).
    expect(general).toMatchObject({
      causa: "Causa propia",
      juridica: "Jurídica Prueba A|Jurídica Prueba B",
      detectadoPor: "Provedor",
      responsableCalidad: "Persona Prueba04",
      jefeProyecto: "Persona Prueba02",
    });
    expect(original).toBeNull();
  });

  it("sin jefe de proyecto en la NC, el del expediente (Form_FormNCProyectoGeneral.cls:980)", async () => {
    const cambiar = (jefe: string | null) =>
      sql`UPDATE noconformidades_legacy.tbnoconformidades SET responsabletelefonica = ${jefe}
        WHERE idnoconformidad = 202`.execute(bd.db);
    await cambiar(null);
    expect((await ficha(202)).general.jefeProyecto).toBe("Persona Prueba02");
    await cambiar("PRUEBA02");
  });
});

it("en una vinculada, cada dato sale de la NC de la que lo saca el Access", async () => {
  const nc = await ficha(16);
  expect(nc).toMatchObject({
    codigo: "NC0016",
    // El suyo, porque su tarea aún está en plazo; el de la original, que es el que se ve, va aparte.
    estado: "ENEJECUCION",
    original: { id: 7, codigo: "NC0007", estado: "ENEJECUCIONFUERADEPLAZO" },
    general: {
      expediente: "PRUEBA DOS (EXP-PRUEBA-02)",
      descripcion: "Descripción de prueba de la NC 16.",
      concesion: "Concesión 16",
      // De la original (Form_FormNCProyectoGeneral.cls:580-590 y 687).
      cierrePrevisto: dia(-1),
      causa: "Causa 7",
      tipo: "Tipo de prueba 2",
      entidadResponsable: "Entidad 7",
      vehiculo: "Vehículo 7",
      requiereControl: "Sí",
    },
    eficacia: { control: "Control 7" },
    notas: "Notas 7",
  });
  // Las acciones, con sus documentos, son las de la original (Form_FormNCProyectoAcciones.cls:640).
  expect(nc.acciones.map((a) => a.id)).toEqual([71]);
  expect(nc.acciones[0]?.tareas[0]?.documentos.map((d) => d.id)).toEqual([12]);
  expect(nc.replanificaciones.map((r) => r.id)).toEqual([11]);
  // Del fichero, solo el nombre.
  expect(nc.documentos).toEqual([
    { id: 11, titulo: "Doc 11", archivo: "" },
    { id: 12, titulo: "Doc 12", archivo: "NC0007_AR0711_01.pdf" },
  ]);
});

it("el motivo de borrado no llega a un técnico, que sí ve lo demás", async () => {
  const deCalidad = await ficha(15);
  expect(deCalidad).toMatchObject({
    estado: "BORRADA",
    motivoBorrado: "Alta de prueba duplicada.",
  });
  expect((await ficha(15, { EsUsuarioAdministrador: true })).motivoBorrado).not.toBeNull();
  expect(await ficha(15, { EsUsuarioTecnico: true })).toEqual({
    ...deCalidad,
    // No lo requiere, y a él no se le cierra esa pestaña.
    eficacia: expect.anything(),
    motivoBorrado: null,
  });
});

it("si no requiere control de eficacia, su pestaña solo la abre un técnico", async () => {
  await sql`UPDATE noconformidades_legacy.tbnoconformidades SET requierecontroleficacia = 'No'
    WHERE idnoconformidad = 6`.execute(bd.db);
  expect((await ficha(6)).eficacia).toBeNull();
  expect((await ficha(6, { EsUsuarioTecnico: true })).eficacia).not.toBeNull();
});

describe("lo que falta por completar", () => {
  const poner = (id: number, cambio: RawBuilder<unknown>) =>
    sql`UPDATE noconformidades_legacy.tbnoconformidades SET ${cambio}
      WHERE idnoconformidad = ${id}`.execute(bd.db);
  const falta = async (id: number, permisos?: object) => (await ficha(id, permisos)).porCompletar;

  it("las acciones, si no tiene, alguna no tiene tareas o va fuera de plazo (NCProyecto.cls:1194)", async () => {
    for (const id of [1, 2]) expect(await falta(id)).toContain("acciones");
    for (const id of [3, 5, 10]) expect(await falta(id)).not.toContain("acciones");
  });

  it("los datos generales (NCProyecto.cls:1053) y el control a medias (NCProyecto.cls:1121)", async () => {
    expect(await falta(11)).toEqual([]);
    await poner(11, sql`causayanalisraiz = NULL`);
    expect(await falta(11)).toEqual(["general"]);
    await poner(11, sql`causayanalisraiz = 'Causa', conformecontroleficacia = 'Sí'`);
    expect(await falta(11)).toEqual(["eficacia"]);
    // A un técnico no se le marca.
    expect(await falta(11, { EsUsuarioTecnico: true })).toEqual([]);
    await poner(11, sql`conformecontroleficacia = NULL`);
  });

  it("ni las cerradas ni las borradas (FuncionesGenerales.bas:2099-2104)", async () => {
    await poner(8, sql`causayanalisraiz = NULL`);
    expect([await falta(8), await falta(15)]).toEqual([[], []]);
    await poner(8, sql`causayanalisraiz = 'Causa de prueba.'`);
  });
});

describe("el histórico", () => {
  const historial = async (ruta: string, permisos: object = CALIDAD) => {
    const res = await pedir(ruta, permisos);
    expect(res.statusCode).toBe(200);
    return historialSchema.parse(res.json());
  };

  it("el de la NC va por fecha, con el nombre de quien lo hizo y sin líneas vacías", async () => {
    expect(await historial("4/historial")).toEqual([
      {
        id: 2,
        titulo: "Cambio de prueba",
        fecha: `${dia(-2)}T08:00:00`,
        usuario: "",
        lineas: ["Uno", "Dos"],
      },
      {
        id: 3,
        titulo: "",
        fecha: `${dia(-1)}T10:20:30`,
        usuario: "Persona Prueba03",
        lineas: [],
      },
    ]);
    expect(await historial("1/historial")).toEqual([]);
  });

  it("los de una acción y una tarea los ve también un técnico; el de la NC, no", async () => {
    const tecnico = { EsUsuarioTecnico: true };
    expect((await historial("acciones/41/historial", tecnico)).map((e) => e.id)).toEqual([4]);
    expect(await historial("tareas/411/historial", tecnico)).toEqual([
      { id: 5, titulo: "De la tarea", fecha: null, usuario: "Persona Prueba01", lineas: [] },
    ]);
    const res = await pedir("4/historial", tecnico);
    expect([res.statusCode, res.json()]).toEqual([
      403,
      { error: "El histórico de una no conformidad solo lo ven Calidad y los administradores." },
    ]);
  });
});

/** En la semilla, el expediente 1 tiene un proyecto con las ediciones 1 y 2, y el 2, ninguno. */
describe("los riesgos", () => {
  const ejecutar = (orden: string) => sql.raw(orden).execute(bd.db);
  const RIESGO = `INSERT INTO gestion_riesgos_legacy.tbriesgos
    (idriesgo, idedicion, codigoriesgo, codigounico, descripcion, fecharetirado) VALUES`;
  const proyecto = (id: number, expediente: string) =>
    ejecutar(`INSERT INTO gestion_riesgos_legacy.tbproyectos (idproyecto, idexpediente)
      VALUES (${id}, ${expediente}); INSERT INTO gestion_riesgos_legacy.tbproyectosediciones
      (idedicion, idproyecto, edicion) VALUES (${id}, ${id}, 1)`);
  beforeAll(async () => {
    await ejecutar(`${RIESGO} (4, 2, 'R003', 'P4', 'Cuatro', now()), (5, 2, '', 'P5', NULL, NULL),
      (6, 1, 'R004', 'P6', 'Seis', now()), (7, 2, 'R005', 'P7', 'Siete', NULL)`);
    // La 4 tiene además el 2 repetido y uno que no existe; la 7 es la original de la 16.
    await ejecutar(`INSERT INTO gestion_riesgos_legacy.tbriesgosnc (id, idnc, idriesgo) VALUES
      (11, 4, 1), (12, 4, 2), (13, 4, 4), (14, 4, 5), (15, 4, 6), (16, 4, 99), (17, 7, 2), (18, 14, 1)`);
    // Un proyecto sin expediente tiene un 0 por defecto: no es el de una NC que tampoco lo tiene.
    await proyecto(8, "DEFAULT");
    await ejecutar(`${RIESGO} (8, 8, 'R008', 'P8', 'Ocho', NULL)`);
  });
  /** Lo que falta y, de cada riesgo, su identificador y lo que se dice de él. */
  const delExpediente = async (id: number) => {
    const { falta, items } = (await pedir(`${id}/riesgos`, CALIDAD)).json();
    const marcas = ["candidato", "asociado", "retirado", "otraEdicion"] as const;
    return [falta, ...items.map((r: Fila) => [r.id, ...marcas.filter((m) => r[m])].join(" "))];
  };

  it("la ficha lista los de siempre; los avisos, a un técnico no le llegan", async () => {
    const lista = [
      { codigo: "R001", descripcion: "Riesgo de prueba R001", otraEdicion: true },
      { codigo: "R001", descripcion: "Riesgo de prueba R001" },
      { codigo: "R002", descripcion: "Riesgo de prueba R002" },
      { codigo: "R003", descripcion: "Cuatro", retirado: true },
      { codigo: "R004", descripcion: "Seis", retirado: true, otraEdicion: true },
    ];
    expect((await ficha(4)).general.riesgos).toEqual(lista);
    expect((await ficha(4, { EsUsuarioTecnico: true })).general.riesgos).toEqual(
      lista.map(({ codigo, descripcion }) => ({ codigo, descripcion })),
    );
  });

  it("los del expediente: los que se ofrecen, también sin código, y los demás asociados", async () => {
    expect(await delExpediente(4)).toEqual([
      null,
      "5 candidato asociado",
      "1 asociado otraEdicion",
      "2 candidato asociado",
      "3 candidato asociado",
      "4 asociado retirado",
      "6 asociado retirado otraEdicion",
      "7 candidato",
    ]);
    const res = await pedir("4/riesgos", { EsUsuarioTecnico: true });
    expect([res.statusCode, res.json()]).toEqual([
      403,
      { error: "Los riesgos del expediente solo los ven Calidad y los administradores." },
    ]);
  });

  it("una vinculada tiene los suyos; sin expediente (nulo o 0) o sin ediciones, lo dice", async () => {
    expect((await ficha(16)).general.riesgos).toEqual([]);
    expect(await delExpediente(16)).toEqual(["ediciones"]);
    for (const sin of ["NULL", "0"]) {
      await ejecutar(`UPDATE noconformidades_legacy.tbnoconformidades SET idexpediente = ${sin}
        WHERE idnoconformidad = 14`);
      expect(await delExpediente(14)).toEqual(["expediente", "1 asociado"]);
    }
  });

  it("con varios proyectos, la última edición es la mayor de todos (RiesgoRepositorio.bas:57-61)", async () => {
    await proyecto(9, "1");
    expect(await delExpediente(8)).toEqual([null, "2 asociado otraEdicion"]);
  });
});

const RUTAS = ["4", "4/historial", "4/riesgos", "acciones/41/historial", "tareas/411/historial"];

it.each(RUTAS)("%s: 401 sin pase, 403 sin acceso, 400 y 404 según el identificador", async (r) => {
  expect((await app.inject({ url: `/api/nc-proyecto/${r}` })).statusCode).toBe(401);
  expect((await pedir(r, {})).statusCode).toBe(403);
  const con = (id: string) => pedir(r.replace(/\d+/, id), CALIDAD);
  for (const id of ["0", "-1", "1.5", "algo", "2147483648"]) {
    const res = await con(id);
    expect([res.statusCode, res.json()]).toEqual([400, { error: "Identificador no válido." }]);
  }
  const res = await con("987654");
  expect([res.statusCode, res.json()]).toEqual([404, { error: "No existe o ya no está." }]);
});

it("viendo como un técnico rigen los permisos del técnico, y queda anotado", async () => {
  const res = await pedir(
    "4/historial",
    { EsUsuarioTecnico: true },
    {
      suplantacion: { actor_id_lanzadera: "7", actor_nombre: "Persona Prueba09", modo: "ver" },
    },
  );
  expect(res.statusCode).toBe(403);
  const { rows } = await sql`SELECT actor_id, sujeto_id FROM noconformidades.auditoria`.execute(
    bd.db,
  );
  expect(rows).toEqual([{ actor_id: 7, sujeto_id: 42 }]);
});

it("no escribe en las tablas del Access ni deja nombres o textos en el registro", async () => {
  // Lo que el Access reescribe al abrir la ficha: el estado y las fechas de la NC, las acciones y las tareas.
  const huella = async () =>
    (
      await sql`SELECT md5(concat(
        (SELECT string_agg(t::text, '' ORDER BY idnoconformidad)
          FROM noconformidades_legacy.tbnoconformidades t),
        (SELECT string_agg(t::text, '' ORDER BY idaccioncorrectiva)
          FROM noconformidades_legacy.tbncaccioncorrectivas t),
        (SELECT string_agg(t::text, '' ORDER BY idaccionrealizada)
          FROM noconformidades_legacy.tbncaccionesrealizadas t))) AS h`.execute(bd.db)
    ).rows;
  const antes = await huella();
  lineas = [];
  for (const ruta of RUTAS) expect((await pedir(ruta, CALIDAD)).statusCode).toBe(200);
  expect(await huella()).toEqual(antes);
  const registro = lineas.join("");
  expect(registro).toContain("request.end");
  expect(registro).not.toMatch(/Persona|Tarea de prueba|Descripción|Cambio de prueba/);
});
