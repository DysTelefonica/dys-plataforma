import { createLogger } from "@dys/registro";
import type { FastifyInstance } from "fastify";
import { sql } from "kysely";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "../../src/server/app.js";
import { loadConfig } from "../../src/server/config.js";
import { createDb, type Database } from "../../src/server/db.js";
import { hoyEnMadrid } from "../../src/server/fechas.js";
import { sembrar } from "../../src/server/seed-datos.js";
import { TITULOS_ESTADO } from "../../src/shared/estado.js";
import {
  COLUMNAS_NC,
  type ColumnaNc,
  opcionesNcSchema,
  type PaginaNc,
  paginaNcSchema,
} from "../../src/shared/nc-proyecto.js";
import { CABECERA_PASE, type Claves, crearClaves, firmarPase } from "../ayudas.js";
import { type BdTemporal, crearBd } from "./pg.js";

// Las citas `fichero:línea` son del código del Access; «G» es Form_FormNCProyectoGestion.cls.
const HOY = hoyEnMadrid();
const dia = (n: number) =>
  new Date(Date.parse(`${HOY}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

type Fila = Record<string, string | number | null>;

/** Además de la semilla (NC 1 a 16), lo que ella no tiene. */
const EXTRAS: [string, Fila[]][] = [
  [
    "lanzadera_legacy.tbusuariosaplicaciones",
    [
      { id: 6, correousuario: "prueba06@empresa.test", usuariored: "", nombre: "Persona Prueba06" },
      {
        id: 7,
        correousuario: "prueba07@empresa.test",
        usuariored: "prueba07",
        nombre: "Persona Prueba07",
      },
    ],
  ],
  [
    "expedientes_legacy.tbexpedientes",
    [
      { idexpediente: 3, codexp: "EXP-PRUEBA-03", nemotecnico: "", titulo: null },
      { idexpediente: 4, codexp: null, nemotecnico: "PRUEBA CUATRO", titulo: "Cuarto" },
    ],
  ],
  [
    "noconformidades_legacy.tbnoconformidades",
    [
      // Todo lo que puede faltar, falta; y la jurídica solo está en el campo que no se filtra.
      {
        idnoconformidad: 101,
        codigonoconformidad: "NC-Extra",
        expediente: "",
        descripcion: "Válvula 100% rota_A\\B",
        juridica: "Jurídica Prueba C",
      },
      {
        idnoconformidad: 102,
        codigonoconformidad: "NC0102",
        expediente: "",
        descripcion: "Válvula 1000 rotaXA/B",
        causayanalisraiz: "Origen desconocido",
        fechaapertura: dia(-500),
        requierecontroleficacia: "Sí",
        controleficacia: "",
        responsabletelefonica: "",
        idexpediente: 4,
      },
      // Lo guardado no está al día: el estado y el cierre se calculan al leer.
      {
        idnoconformidad: 103,
        codigonoconformidad: "NC0103",
        expediente: "",
        descripcion: "Bomba",
        fechaapertura: dia(-500),
        requierecontroleficacia: "No",
        estado: "REGISTRADA",
        fechacierre: dia(-1),
      },
      {
        idnoconformidad: 104,
        codigonoconformidad: "NC0104",
        expediente: "",
        descripcion: "Bomba antigua",
        fechaapertura: dia(-500),
        requierecontroleficacia: "No",
        responsabletelefonica: "PRUEBA07",
        idexpediente: 3,
      },
    ],
  ],
  [
    "noconformidades_legacy.tbncaccioncorrectivas",
    [{ idaccioncorrectiva: 1031, idnoconformidad: 103, accioncorrectiva: "Cambiar el émbolo" }],
  ],
  [
    "noconformidades_legacy.tbncaccionesrealizadas",
    [
      { idaccionrealizada: 10311, accionrealizada: "Pedir repuesto uno" },
      { idaccionrealizada: 10312, accionrealizada: "Pedir repuesto dos" },
    ].map((t) => ({ ...t, idaccioncorrectiva: 1031, fechainicio: dia(-9) })),
  ],
];
const TODAS = [...Array.from({ length: 16 }, (_, i) => i + 1), 101, 102, 103, 104];
const menos = (...ids: number[]) => TODAS.filter((id) => !ids.includes(id));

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
const arrancar = (url: string) =>
  buildApp(loadConfig({ LANZADERA_JWKS: JSON.stringify(claves.jwks) }), {
    logger,
    // Su propia conexión: la cierra la aplicación.
    db: createDb<Database>(url, logger),
  });

beforeAll(async () => {
  bd = await crearBd(true);
  await sembrar(bd.db, HOY);
  for (const [tabla, filas] of EXTRAS) {
    await bd.db.withTables<Record<string, Fila>>().insertInto(tabla).values(filas).execute();
  }
  claves = await crearClaves();
  app = await arrancar(bd.url);
});
afterAll(async () => {
  await app.close();
  await bd.cerrar();
});

type Pase = [permisos?: object, cambios?: Record<string, unknown>];
type Consulta = Record<string, string | number>;

const direccion = (consulta: Consulta) =>
  `/api/nc-proyecto?${new URLSearchParams(Object.entries(consulta).map(([k, v]) => [k, `${v}`]))}`;
const pedir = async (url: string, ...pase: Pase) =>
  app.inject({ url, headers: { [CABECERA_PASE]: await firmarPase(claves, ...pase) } });

/** La respuesta entera, comprobada con el esquema que usa la web. */
async function buscar(consulta: Consulta = {}, ...pase: Pase): Promise<PaginaNc> {
  const res = await pedir(direccion(consulta), ...pase);
  expect([res.statusCode, res.json()]).toEqual([200, expect.anything()]);
  return paginaNcSchema.strict().parse(res.json());
}
const enOrden = (a: number, b: number) => a - b;
const ids = async (consulta: Consulta) => {
  const { items, total } = await buscar({ size: 200, ...consulta });
  expect(total).toBe(items.length);
  return items.map((i) => i.id).sort(enOrden);
};

describe("cada filtro por separado", () => {
  it.each<[string, Consulta, number[]]>([
    ["sin filtros, todas, también las borradas (G:960, constructor.bas:2053)", {}, TODAS],
    ["código, entero y sin distinguir mayúsculas (G:999)", { codigo: "nc0004" }, [4]],
    ["código a medias", { codigo: "NC000" }, []],
    ["expediente (G:1006)", { expediente: 2 }, [9, 13, 16]],
    ["jurídica incluida en la del expediente (G:1012)", { juridica: "prueba b" }, [9, 13, 16]],
    ["jurídica que solo está en el otro campo (G:1012)", { juridica: "Jurídica Prueba C" }, []],
    ["tipo (G:1019)", { tipo: 1 }, [1, 3, 5, 7, 9, 11, 13, 15, 16]],
    ["descripción (G:1024)", { descripcion: "de la nc 1." }, [1]],
    ["descripción con la tilde", { descripcion: "VÁLVULA" }, [101, 102]],
    ["descripción sin la tilde: no es la misma", { descripcion: "valvula" }, []],
    ["descripción con una tilde de más: tampoco", { descripcion: "bómba" }, []],
    ["jurídica, en mayúsculas", { juridica: "JURÍDICA PRUEBA B" }, [9, 13, 16]],
    ["descripción: «%» es un «%»", { descripcion: "100%" }, [101]],
    ["descripción: «_» es un «_»", { descripcion: "rota_a" }, [101]],
    ["descripción: «\\» es un «\\»", { descripcion: "a\\b" }, [101]],
    ["notas (G:1029)", { notas: "NOTA de prueba de la NC 7" }, [7, 16]],
    ["requiere control: sí (G:1034)", { requiereControl: "si" }, [4, 9, 10, 11, 12, 13, 14, 102]],
    [
      "requiere control: no, y un nulo no es «No» (G:1034)",
      { requiereControl: "no" },
      [1, 2, 3, 5, 6, 7, 8, 15, 16, 103, 104],
    ],
    ["control descrito: sí (G:1040)", { controlDescrito: "si" }, [9, 10, 11, 13, 14]],
    [
      "control descrito: no, también nulo o vacío (G:1044)",
      { controlDescrito: "no" },
      menos(9, 10, 11, 13, 14),
    ],
    ["con fecha de cierre (G:1049)", { cerrada: "si" }, [8, 9, 10, 11, 12, 13, 14]],
    ["sin fecha de cierre (G:1053)", { cerrada: "no" }, menos(8, 9, 10, 11, 12, 13, 14)],
    ["responsable de Calidad (G:1068)", { calidad: 4 }, [9, 13, 16]],
    ["jefe de proyecto (G:1061)", { jefe: 2 }, [9, 13, 16]],
    ["jefe de proyecto, sin distinguir mayúsculas", { jefe: 7 }, [104]],
    ["jefe sin usuario de red: no es de las que no tienen jefe (G:1058)", { jefe: 6 }, []],
    ["persona que no existe", { calidad: 999 }, []],
    ["palabra clave en la descripción (constructor.bas:3398)", { q: "VÁLVULA" }, [101, 102]],
    ["palabra clave en la causa raíz (constructor.bas:3399)", { q: "desconocido" }, [102]],
    ["palabra clave en una acción (constructor.bas:3400)", { q: "émbolo" }, [103]],
    ["palabra clave en dos tareas de la misma NC (constructor.bas:3401)", { q: "repuesto" }, [103]],
    ["palabra clave sin la tilde: no es la misma", { q: "embolo" }, []],
    ["palabra clave en mayúsculas", { q: "ÉMBOLO" }, [103]],
    ["palabra clave con comodines", { q: "100%" }, [101]],
    ["un texto vacío no filtra", { q: " ", descripcion: "", codigo: "" }, TODAS],
  ])("%s", async (_regla, consulta, esperadas) => {
    expect(await ids(consulta)).toEqual(esperadas);
  });

  it.each<[string, number[]]>([
    ["Abiertas", [3, 4, 5, 6, 7, 16, 103]],
    ["REGISTRADA", [1, 101, 102, 104]],
    ["ACSSINTAREAS", [2]],
    ["PLANIFICADA", [3]],
    ["ENEJECUCION", [4, 5, 6, 103]],
    ["ENEJECUCIONFUERADEPLAZO", [7, 16]],
    ["Cerrada", [8, 9]],
    ["CERRADAPTECE", [10, 11, 12]],
    ["CERRADAPTECECADUCADA", [13]],
    ["CERRADACENOCONFORME", [14]],
    ["BORRADA", [15]],
  ])("estado %s, calculado al leer, y cuántas hay en los demás", async (estado, esperadas) => {
    expect(await ids({ estado })).toEqual(esperadas);
    expect((await buscar({ estado, size: 1 })).enOtrosEstados).toBe(20 - esperadas.length);
  });
});

describe("filtros combinados", () => {
  it("se cumplen todos a la vez", async () => {
    expect(await ids({ expediente: 2, cerrada: "si" })).toEqual([9, 13]);
    expect(
      await ids({ expediente: 2, cerrada: "si", estado: "Cerrada", calidad: 4, jefe: 2, tipo: 1 }),
    ).toEqual([9]);
    expect(await ids({ expediente: 2, jefe: 1 })).toEqual([]);
  });

  it("«Abiertas» se respeta con una palabra clave, y se dice cuántas hay en otros estados (D-14)", async () => {
    const abiertas = await buscar({ q: "bomba", estado: "Abiertas" });
    expect([abiertas.items.map((i) => i.id), abiertas.total, abiertas.enOtrosEstados]).toEqual([
      [103],
      1,
      1,
    ]);
    const todas = await buscar({ q: "bomba" });
    expect([todas.total, todas.enOtrosEstados]).toEqual([2, null]);
  });

  it("sin coincidencias: lista vacía y los totales a cero", async () => {
    expect(await buscar({ q: "no está", estado: "Abiertas" })).toEqual({
      total: 0,
      page: 1,
      size: 50,
      paginas: 0,
      enOtrosEstados: 0,
      items: [],
    });
  });
});

it("cada fila lleva lo que enseña la lista, con el código de la original si es vinculada", async () => {
  const [vinculada] = (await buscar({ codigo: "NC0016" })).items;
  expect(vinculada).toEqual({
    id: 16,
    codigo: "NC0016",
    descripcion: "Descripción de prueba de la NC 16.",
    expediente: "PRUEBA DOS (EXP-PRUEBA-02)",
    estado: "ENEJECUCIONFUERADEPLAZO",
    apertura: dia(-40),
    cierre: null,
    vinculadaCon: "NC0007",
  });
  const [cerrada] = (await buscar({ codigo: "NC0008" })).items;
  expect(cerrada).toMatchObject({ cierre: dia(-50), vinculadaCon: null });
  // Expediente.cls:123-132.
  const textos = (await buscar({ size: 200 })).items.filter((i) => i.id > 100);
  expect(Object.fromEntries(textos.map((i) => [i.id, i.expediente]))).toEqual({
    101: "",
    102: "PRUEBA CUATRO",
    103: "",
    104: "EXP-PRUEBA-03",
  });
});

describe("orden y páginas", () => {
  const { compare } = new Intl.Collator("es");
  /** El orden esperado, hecho aquí: lo vacío (nulo), al final; a igualdad, por identificador. */
  const ordenar = (items: PaginaNc["items"], columna: ColumnaNc, signo: number) => {
    const valor = (i: PaginaNc["items"][number]) =>
      columna === "estado" ? TITULOS_ESTADO[i.estado] : i[columna];
    return items
      .toSorted((a, b) => {
        const [x, y] = [valor(a), valor(b)];
        if (x === y) return a.id - b.id;
        if (x === null) return 1;
        if (y === null) return -1;
        return signo * compare(x, y) || a.id - b.id;
      })
      .map((i) => i.id);
  };

  it.each(COLUMNAS_NC.flatMap((c) => [[c, "asc"] as const, [c, "desc"] as const]))(
    "por %s, %s",
    async (sort, dir) => {
      const { items } = await buscar({ size: 200, sort, dir });
      expect(items).toHaveLength(20);
      expect(items.map((i) => i.id)).toEqual(ordenar(items, sort, dir === "asc" ? 1 : -1));
    },
  );

  it("si no se pide otro, por apertura, de la más reciente a la más antigua (constructor.bas:2055)", async () => {
    const { items } = await buscar();
    expect(items.map((i) => i.id)).toEqual([
      ...[1, 2, 3, 5, 6, 7, 16, 15, 10, 11, 12, 13, 8, 4, 14, 9, 102, 103, 104, 101],
    ]);
  });

  it("primera, última y una que no existe", async () => {
    const todas = (await buscar({ size: 200 })).items;
    const pagina = (page: number) => buscar({ size: 6, page });
    expect(await pagina(1)).toEqual({
      total: 20,
      page: 1,
      size: 6,
      paginas: 4,
      enOtrosEstados: null,
      items: todas.slice(0, 6),
    });
    expect((await pagina(4)).items).toEqual(todas.slice(18));
    expect(await pagina(5)).toMatchObject({ total: 20, paginas: 4, items: [] });
  });
});

it.each([
  ["estado=INVENTADO", "estado"],
  ["requiereControl=Seleccionar", "requiereControl"], // D-08
  ["expediente=1%20OR%201=1", "expediente"],
  ["expediente=2147483648", "expediente"],
  ["sort=notas", "sort"],
  ["dir=arriba", "dir"],
  ["page=0", "page"],
  ["size=201", "size"],
  [`q=${"a".repeat(201)}`, "q"],
  ["q=a&q=b", "q"],
  ["otro=1", "consulta"],
])("?%s responde 400 y dice qué parámetro no vale", async (consulta, parametro) => {
  const res = await pedir(`/api/nc-proyecto?${consulta}`);
  expect([res.statusCode, res.json()]).toEqual([
    400,
    { error: `Parámetros no válidos: ${parametro}.` },
  ]);
});

describe("los valores de los filtros", () => {
  const opciones = async (...pase: Pase) => {
    const res = await pedir("/api/nc-proyecto/opciones", ...pase);
    expect(res.statusCode).toBe(200);
    return opcionesNcSchema.strict().parse(res.json());
  };
  const persona = (id: number) => ({ id, nombre: `Persona Prueba0${id}` });

  it("salen de donde los saca el Access", async () => {
    const { codigos, inicial: _, ...resto } = await opciones();
    // Sin las borradas, de la más reciente a la más antigua (constructor.bas:1675-1678).
    expect(codigos).toHaveLength(19);
    expect(codigos).not.toContain("NC0015");
    expect([codigos[0], codigos.at(-1)]).toEqual(["NC0001", "NC-Extra"]);
    expect(resto).toEqual({
      expedientes: [
        { id: 3, nombre: "EXP-PRUEBA-03", titulo: "" },
        { id: 4, nombre: "PRUEBA CUATRO", titulo: "Cuarto" },
        { id: 2, nombre: "PRUEBA DOS (EXP-PRUEBA-02)", titulo: "Expediente de prueba 2" },
        { id: 1, nombre: "PRUEBA UNO (EXP-PRUEBA-01)", titulo: "Expediente de prueba 1" },
      ],
      // Tal como están guardadas, también las compuestas (constructor.bas:3336).
      juridicas: ["Jurídica Prueba A", "Jurídica Prueba A|Jurídica Prueba B", "Jurídica Prueba C"],
      tipos: [
        { id: 1, nombre: "Tipo de prueba 1" },
        { id: 2, nombre: "Tipo de prueba 2" },
      ],
      calidad: [persona(3), persona(4)],
      // Responsables de expedientes, los que ya lo son en alguna NC y los de Calidad (Entorno.cls:1485).
      jefes: [persona(1), persona(2), persona(3), persona(4), persona(7)],
    });
  });

  it.each([
    ["EsUsuarioAdministrador", {}],
    ["EsUsuarioCalidad", {}],
    ["EsUsuarioTecnico", { jefe: 1 }],
    ["EsUsuarioEconomia", { jefe: 1 }],
    ["EsUsuarioSecretaria", { jefe: 1 }],
  ])("con %s empieza en «Abiertas» y %j, y puede verlas todas", async (permiso, propias) => {
    const pase: Pase = [{ [permiso]: true }, { sub: "1" }];
    const { inicial } = await opciones(...pase);
    expect(inicial).toEqual({ estado: "Abiertas", ...propias });
    const { items } = await buscar(inicial, ...pase);
    expect(items.map((i) => i.id).sort(enOrden)).toEqual(
      "jefe" in propias ? [3, 4, 5, 6, 7] : [3, 4, 5, 6, 7, 16, 103],
    );
    expect((await buscar({}, ...pase)).total).toBe(20);
  });
});

it("sin acceso a la aplicación responde 403; sin pase, 401", async () => {
  for (const url of ["/api/nc-proyecto", "/api/nc-proyecto/opciones"]) {
    expect((await pedir(url, {})).statusCode).toBe(403);
    expect((await app.inject({ url })).statusCode).toBe(401);
  }
});

it("con «Ver como» empieza como la persona vista, y queda anotado sin lo que se busca", async () => {
  const viendo: Pase = [
    undefined,
    {
      sub: "1",
      suplantacion: { actor_id_lanzadera: "5", actor_nombre: "Persona Prueba05", modo: "ver" },
    },
  ];
  const opciones = await pedir("/api/nc-proyecto/opciones", ...viendo);
  expect(opciones.json().inicial).toEqual({ estado: "Abiertas", jefe: 1 });
  expect((await buscar({ q: "bomba" }, ...viendo)).total).toBe(2);
  const { rows } = await sql`
    SELECT actor_id, sujeto_id, modo, metodo, ruta FROM noconformidades.auditoria ORDER BY id`.execute(
    bd.db,
  );
  const comun = { actor_id: 5, sujeto_id: 1, modo: "ver", metodo: "GET" };
  expect(rows).toEqual([
    { ...comun, ruta: "/api/nc-proyecto/opciones" },
    { ...comun, ruta: "/api/nc-proyecto" },
  ]);
});

it("el registro no lleva lo que se busca ni nombres, tampoco si la consulta no vale o falla", async () => {
  lineas = [];
  const secreto = "textoescrito";
  const consulta = { q: secreto, descripcion: secreto, juridica: secreto };
  await buscar(consulta);
  await pedir("/api/nc-proyecto/opciones");
  expect((await pedir(direccion({ ...consulta, estado: secreto }))).statusCode).toBe(400);
  // Una base a la que no se llega.
  const rota = await arrancar("postgres://prueba@127.0.0.1:1/prueba");
  const headers = { [CABECERA_PASE]: await firmarPase(claves) };
  expect((await rota.inject({ url: direccion(consulta), headers })).statusCode).toBe(500);
  await rota.close();
  const registro = lineas.join("");
  expect(registro).toContain("GET /api/nc-proyecto -> 200");
  expect(registro).toContain("GET /api/nc-proyecto -> 400");
  expect(registro).toContain("Unhandled error in GET /api/nc-proyecto");
  expect(registro).not.toMatch(new RegExp(`${secreto}|Persona|PRUEBA (UNO|DOS)`, "i"));
});

it("leer no cambia nada en las tablas del Access", async () => {
  const huella = async () => {
    const { rows } = await sql<{ tabla: string }>`
      SELECT format('%I.%I', schemaname, tablename) AS tabla FROM pg_tables
      WHERE schemaname LIKE '%\\_legacy' ORDER BY 1`.execute(bd.db);
    expect(rows.length).toBeGreaterThan(40);
    const de = ({ tabla }: { tabla: string }) =>
      sql.raw<{ h: string }>(
        `SELECT '${tabla}' AS tabla, md5(string_agg(t::text || t.xmin::text, '|' ORDER BY t::text)) AS h FROM ${tabla} t`,
      );
    return Promise.all(rows.map(async (r) => (await de(r).execute(bd.db)).rows[0]));
  };
  const antes = await huella();
  await buscar({ q: "bomba", estado: "Abiertas" });
  await pedir("/api/nc-proyecto/opciones");
  expect(await huella()).toEqual(antes);
});
