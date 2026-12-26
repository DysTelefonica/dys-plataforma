import {
  compararInstantaneas,
  crearBd,
  type ExcepcionCheck,
  ensancha,
  type Instantanea,
  verificarMigracionesSoloAnaden,
} from "@dys/pruebas-pg";
import { type Kysely, sql } from "kysely";
import { Migrator } from "kysely/migration";
import { describe, expect, it } from "vitest";
import { createDb } from "../src/server/db.js";

/*
 * Pruebas de `verificarMigracionesSoloAnaden` (el paquete `@dys/pruebas-pg` no tiene ejecutor de pruebas
 * propio). Cada caso usa una base nueva y migraciones inventadas en SQL. Cada regla tiene un caso que debe
 * fallar y, en `PERMITIDAS`, el cambio vecino que debe pasar: si la comprobación dejara de mirar una regla,
 * fallaría el caso rechazado; si mirara de más, fallaría el permitido.
 */

const BASE = `
  CREATE SCHEMA prueba;
  CREATE TABLE prueba.personas (
    id integer PRIMARY KEY,
    nombre varchar(10) NOT NULL,
    edad smallint,
    puntos bigint,
    estado text,
    CONSTRAINT estado_ok CHECK (estado IN ('a', 'b'))
  );
  CREATE TABLE prueba.sin_clave (id integer, persona integer);
  INSERT INTO prueba.personas (id, nombre, edad, puntos, estado) VALUES (1, 'uno', 1, 1, 'a');
`;
const BASE_NOMBRE = "0001_base";
const CAMBIO = "0002_cambio";

type Opciones = { excepciones?: ExcepcionCheck[]; ultimaBase?: string };

/** Aplica `0001_base` y las migraciones dadas (en SQL) en una base nueva y devuelve el resultado de la comprobación. */
async function ejecutar(posteriores: Record<string, string>, opciones: Opciones = {}) {
  const todas: Record<string, string> = { [BASE_NOMBRE]: BASE, ...posteriores };
  const bd = await crearBd({ conectar: createDb, migrar: async () => {} }, false);
  try {
    const migrator = new Migrator({
      // Sin el esquema `lanzadera` que el cliente pone por defecto: aquí no existe.
      db: bd.db.withoutPlugins(),
      provider: {
        getMigrations: async () =>
          Object.fromEntries(
            Object.entries(todas).map(([nombre, texto]) => [
              nombre,
              {
                up: async (db: Kysely<unknown>) => {
                  await sql.raw(texto).execute(db);
                },
              },
            ]),
          ),
      },
    });
    return await verificarMigracionesSoloAnaden({
      url: bd.url,
      esquemas: ["prueba"],
      migraciones: Object.keys(todas).sort(),
      ultimaBase: opciones.ultimaBase ?? BASE_NOMBRE,
      excepciones: opciones.excepciones,
      aplicarSiguiente: async () => {
        const { error, results } = await migrator.migrateUp();
        if (error) throw error;
        return results?.[0]?.migrationName;
      },
    });
  } finally {
    await bd.cerrar();
  }
}

async function fallo(
  posteriores: Record<string, string>,
  opciones: Opciones = {},
): Promise<string> {
  const error = await ejecutar(posteriores, opciones).then(
    () => undefined,
    (e: unknown) => e,
  );
  expect(error, "debía fallar").toBeInstanceOf(Error);
  return (error as Error).message;
}

const ALTER_PERSONAS = "ALTER TABLE prueba.personas";
const ALTER_SIN_CLAVE = "ALTER TABLE prueba.sin_clave";

describe("rechaza lo que quita, estrecha o borra", () => {
  // [descripción, SQL de la migración, objeto, motivo]
  const RECHAZADAS: [string, string, string, string][] = [
    ["quitar una tabla", "DROP TABLE prueba.sin_clave", "prueba.sin_clave", "la tabla desaparece"],
    [
      "renombrar una tabla",
      `${ALTER_SIN_CLAVE} RENAME TO otra`,
      "prueba.sin_clave",
      "la tabla desaparece",
    ],
    [
      "quitar una columna",
      `${ALTER_PERSONAS} DROP COLUMN edad`,
      "prueba.personas.edad",
      "la columna desaparece",
    ],
    [
      "renombrar una columna",
      `${ALTER_PERSONAS} RENAME COLUMN edad TO anios`,
      "prueba.personas.edad",
      "la columna desaparece",
    ],
    [
      "acortar un varchar",
      `${ALTER_PERSONAS} ALTER COLUMN nombre TYPE varchar(5)`,
      "prueba.personas.nombre",
      "el tipo pasa de character varying(10) a character varying(5)",
    ],
    [
      "estrechar un entero",
      `${ALTER_PERSONAS} ALTER COLUMN puntos TYPE integer`,
      "prueba.personas.puntos",
      "el tipo pasa de bigint a integer",
    ],
    [
      "cambiar a otro tipo",
      `${ALTER_PERSONAS} ALTER COLUMN edad TYPE varchar(5)`,
      "prueba.personas.edad",
      "el tipo pasa de smallint a character varying(5)",
    ],
    [
      "pasar una columna a NOT NULL",
      `${ALTER_PERSONAS} ALTER COLUMN edad SET NOT NULL`,
      "prueba.personas.edad",
      "la columna admitía nulos y pasa a ser NOT NULL",
    ],
    [
      "columna nueva NOT NULL sin valor por defecto",
      `${ALTER_SIN_CLAVE} ADD COLUMN extra integer NOT NULL`,
      "prueba.sin_clave.extra",
      "columna nueva NOT NULL sin valor por defecto",
    ],
    [
      "UNIQUE nuevo",
      `${ALTER_PERSONAS} ADD CONSTRAINT nombre_unico UNIQUE (nombre)`,
      "prueba.personas.nombre_unico",
      "restricción nueva",
    ],
    [
      "PRIMARY KEY nueva",
      `${ALTER_SIN_CLAVE} ADD CONSTRAINT sin_clave_pk PRIMARY KEY (id)`,
      "prueba.sin_clave.sin_clave_pk",
      "restricción nueva",
    ],
    [
      "FOREIGN KEY nueva",
      `${ALTER_SIN_CLAVE} ADD CONSTRAINT persona_fk FOREIGN KEY (persona) REFERENCES prueba.personas (id)`,
      "prueba.sin_clave.persona_fk",
      "restricción nueva",
    ],
    [
      "CHECK nuevo",
      `${ALTER_PERSONAS} ADD CONSTRAINT edad_ok CHECK (edad > 0)`,
      "prueba.personas.edad_ok",
      "restricción nueva",
    ],
    [
      "índice único nuevo",
      "CREATE UNIQUE INDEX sin_clave_id_idx ON prueba.sin_clave (id)",
      "prueba.sin_clave_id_idx",
      "índice único nuevo",
    ],
    [
      "CHECK que cambia de definición sin excepción",
      `${ALTER_PERSONAS} DROP CONSTRAINT estado_ok, ADD CONSTRAINT estado_ok CHECK (estado IN ('a', 'b', 'c'))`,
      "prueba.personas.estado_ok",
      "la restricción cambia de definición",
    ],
    [
      "DELETE con filas",
      "DELETE FROM prueba.personas WHERE id = 1",
      "prueba.personas",
      "DELETE sobre una tabla que ya existía",
    ],
    [
      "DELETE en una tabla vacía",
      "DELETE FROM prueba.sin_clave",
      "prueba.sin_clave",
      "DELETE sobre una tabla que ya existía",
    ],
    [
      "TRUNCATE",
      "TRUNCATE prueba.personas",
      "prueba.personas",
      "TRUNCATE sobre una tabla que ya existía",
    ],
  ];

  it.each(RECHAZADAS)("%s", async (_descripcion, texto, objeto, motivo) => {
    const mensaje = await fallo({ [CAMBIO]: texto });
    expect(mensaje).toContain(`Migración ${CAMBIO}, objeto ${objeto}: ${motivo}`);
  });

  it("un UNIQUE no se acepta con una excepción: solo valen para CHECK", async () => {
    const mensaje = await fallo(
      { [CAMBIO]: `${ALTER_PERSONAS} ADD CONSTRAINT nombre_unico UNIQUE (nombre)` },
      {
        excepciones: [
          { migracion: CAMBIO, objeto: "prueba.personas.nombre_unico", motivo: "No debe valer" },
        ],
      },
    );
    expect(mensaje).toContain("restricción nueva");
  });

  it("señala la migración que incumple y no las anteriores", async () => {
    const mensaje = await fallo({
      [CAMBIO]: `${ALTER_PERSONAS} ADD COLUMN nota text`,
      "0003_malo": "DROP TABLE prueba.sin_clave",
    });
    expect(mensaje).toContain("Migración 0003_malo, objeto prueba.sin_clave");
    expect(mensaje).not.toContain("Migración 0002_cambio");
  });
});

describe("acepta lo que solo añade o relaja", () => {
  const PERMITIDAS: [string, string][] = [
    ["columna nueva que admite nulos", `${ALTER_PERSONAS} ADD COLUMN nota text`],
    [
      "columna nueva NOT NULL con valor por defecto",
      `${ALTER_PERSONAS} ADD COLUMN activa boolean NOT NULL DEFAULT true`,
    ],
    [
      "columna nueva con clave ajena y única (no puede rechazar filas existentes)",
      `${ALTER_SIN_CLAVE} ADD COLUMN ref integer UNIQUE REFERENCES prueba.personas (id)`,
    ],
    [
      "tabla nueva con sus restricciones e índices",
      `CREATE TABLE prueba.nueva (
         id integer PRIMARY KEY, persona integer REFERENCES prueba.personas (id),
         codigo text UNIQUE, edad integer CHECK (edad > 0));
       CREATE UNIQUE INDEX nueva_persona_idx ON prueba.nueva (persona)`,
    ],
    ["varchar más largo", `${ALTER_PERSONAS} ALTER COLUMN nombre TYPE varchar(20)`],
    ["varchar sin límite", `${ALTER_PERSONAS} ALTER COLUMN nombre TYPE varchar`],
    ["varchar a text", `${ALTER_PERSONAS} ALTER COLUMN nombre TYPE text`],
    ["smallint a integer", `${ALTER_PERSONAS} ALTER COLUMN edad TYPE integer`],
    ["smallint a bigint", `${ALTER_PERSONAS} ALTER COLUMN edad TYPE bigint`],
    ["quitar NOT NULL", `${ALTER_PERSONAS} ALTER COLUMN nombre DROP NOT NULL`],
    ["quitar una restricción sin sustituirla", `${ALTER_PERSONAS} DROP CONSTRAINT estado_ok`],
    [
      "insertar y modificar filas",
      "INSERT INTO prueba.personas (id, nombre) VALUES (2, 'dos'); UPDATE prueba.personas SET puntos = 5",
    ],
  ];

  it.each(PERMITIDAS)("%s", async (_descripcion, texto) => {
    await expect(ejecutar({ [CAMBIO]: texto })).resolves.toEqual({ comprobadas: [CAMBIO] });
  });

  const AMPLIA_CHECK = `${ALTER_PERSONAS} DROP CONSTRAINT estado_ok, ADD CONSTRAINT estado_ok CHECK (estado IN ('a', 'b', 'c'))`;
  const AMPLIA_CHECK_OTRO_NOMBRE = `${ALTER_PERSONAS} DROP CONSTRAINT estado_ok, ADD CONSTRAINT estado_ok_v2 CHECK (estado IN ('a', 'b', 'c'))`;

  it("un CHECK ampliado con el mismo nombre, con su excepción", async () => {
    const excepciones = [
      { migracion: CAMBIO, objeto: "prueba.personas.estado_ok", motivo: "Admite el estado c." },
    ];
    await expect(ejecutar({ [CAMBIO]: AMPLIA_CHECK }, { excepciones })).resolves.toEqual({
      comprobadas: [CAMBIO],
    });
  });

  it("un CHECK sustituido por otro con otro nombre, con su excepción", async () => {
    const excepciones = [
      { migracion: CAMBIO, objeto: "prueba.personas.estado_ok_v2", motivo: "Admite el estado c." },
    ];
    await expect(
      ejecutar({ [CAMBIO]: AMPLIA_CHECK_OTRO_NOMBRE }, { excepciones }),
    ).resolves.toEqual({
      comprobadas: [CAMBIO],
    });
  });

  it("una excepción que no corresponde a ningún cambio falla", async () => {
    const mensaje = await fallo(
      { [CAMBIO]: `${ALTER_PERSONAS} ADD COLUMN nota text` },
      {
        excepciones: [
          { migracion: CAMBIO, objeto: "prueba.personas.estado_ok", motivo: "Ya no hace falta." },
        ],
      },
    );
    expect(mensaje).toContain(
      "Migración 0002_cambio, objeto prueba.personas.estado_ok: la excepción (Ya no hace falta.) no corresponde a ningún cambio",
    );
  });

  it("una excepción de otra migración no cubre el cambio y además queda sin uso", async () => {
    const mensaje = await fallo(
      { [CAMBIO]: AMPLIA_CHECK },
      {
        excepciones: [
          { migracion: "0009_otra", objeto: "prueba.personas.estado_ok", motivo: "Equivocada." },
        ],
      },
    );
    expect(mensaje).toContain("Migración 0002_cambio, objeto prueba.personas.estado_ok");
  });

  it("una excepción de un objeto distinto no cubre el cambio", async () => {
    const mensaje = await fallo(
      { [CAMBIO]: AMPLIA_CHECK },
      {
        excepciones: [{ migracion: CAMBIO, objeto: "prueba.personas.otro", motivo: "Equivocado." }],
      },
    );
    expect(mensaje).toContain("Migración 0002_cambio, objeto prueba.personas.estado_ok");
  });
});

describe("esquemas de Access", () => {
  it.each([
    ["en una migración nueva", {}],
    ["en una de partida", { ultimaBase: CAMBIO }],
  ])("ninguna migración crea un *_legacy: %s", async (_caso, opciones) => {
    await expect(ejecutar({ [CAMBIO]: "CREATE SCHEMA otra_legacy" }, opciones)).rejects.toThrow(
      `Migración ${CAMBIO}, objeto otra_legacy: `,
    );
  });
});

describe("entradas inválidas y cadena sin migraciones posteriores", () => {
  it("sin migraciones posteriores aplica la cadena y no comprueba nada", async () => {
    await expect(ejecutar({})).resolves.toEqual({ comprobadas: [] });
  });

  it("falla si la migración de partida no está en la cadena", async () => {
    await expect(ejecutar({}, { ultimaBase: "0000_no_existe" })).rejects.toThrow(
      "La migración de partida 0000_no_existe no está en la cadena",
    );
  });

  it("falla si una excepción no lleva motivo", async () => {
    await expect(
      ejecutar({}, { excepciones: [{ migracion: CAMBIO, objeto: "prueba.x.y", motivo: " " }] }),
    ).rejects.toThrow("Cada excepción necesita migración, objeto y motivo");
  });

  it("las migraciones de partida no se comprueban aunque borren", async () => {
    await expect(
      ejecutar(
        {
          [CAMBIO]: "DROP TABLE prueba.sin_clave",
          "0003_nada": `${ALTER_PERSONAS} ADD COLUMN nota text`,
        },
        { ultimaBase: CAMBIO },
      ),
    ).resolves.toEqual({ comprobadas: ["0003_nada"] });
  });
});

describe("tipos que se ensanchan sin perder datos", () => {
  it.each([
    ["character varying(10)", "character varying(10)", true],
    ["character varying(10)", "character varying(20)", true],
    ["character varying(10)", "character varying", true],
    ["character varying(10)", "text", true],
    ["character varying", "text", true],
    ["smallint", "integer", true],
    ["smallint", "bigint", true],
    ["integer", "bigint", true],
    ["character varying(10)", "character varying(5)", false],
    ["character varying", "character varying(255)", false],
    ["text", "character varying(255)", false],
    ["bigint", "integer", false],
    ["integer", "smallint", false],
    ["integer", "text", false],
    ["integer", "numeric(10,2)", false],
    ["text", "integer", false],
  ])("%s -> %s: %s", (antes, despues, esperado) => {
    expect(ensancha(antes, despues)).toBe(esperado);
  });
});

describe("comparación de instantáneas, sin base de datos", () => {
  const vacia: Instantanea = { tablas: [], columnas: [], restricciones: [], indices: [] };
  const con = (extra: Partial<Instantanea>): Instantanea => ({
    ...vacia,
    tablas: ["e.t"],
    columnas: [{ tabla: "e.t", columna: "a", tipo: "integer", noNulo: false, conValor: false }],
    ...extra,
  });

  it("dos instantáneas iguales no dan incumplimientos", () => {
    expect(compararInstantaneas(con({}), con({}))).toEqual([]);
  });

  it("una tabla que desaparece se cuenta una vez, sin repetir sus columnas", () => {
    expect(compararInstantaneas(con({}), vacia)).toEqual([
      { objeto: "e.t", motivo: expect.stringContaining("desaparece"), check: false },
    ]);
  });

  it("solo los CHECK se marcan como admitibles con excepción", () => {
    const restriccion = (tipo: "c" | "u", definicion: string) => ({
      tabla: "e.t",
      nombre: "r",
      tipo,
      definicion,
      columnas: ["a"],
    });
    expect(
      compararInstantaneas(
        con({ restricciones: [restriccion("c", "CHECK (a > 0)")] }),
        con({ restricciones: [restriccion("c", "CHECK (a > -1)")] }),
      ).map((f) => f.check),
    ).toEqual([true]);
    expect(
      compararInstantaneas(
        con({ restricciones: [restriccion("u", "UNIQUE (a)")] }),
        con({ restricciones: [restriccion("u", "UNIQUE (a, b)")] }),
      ).map((f) => f.check),
    ).toEqual([false]);
  });
});
