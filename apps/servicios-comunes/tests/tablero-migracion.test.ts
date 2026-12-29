import { type BdTemporal, crearBd } from "@dys/pruebas-pg";
import { type Kysely, sql } from "kysely";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createDb, type Database } from "../src/server/db.js";
import { crearMigrator } from "../src/server/migrator.js";

let bd: BdTemporal<Kysely<Database>>;
beforeAll(async () => {
  bd = await crearBd<Kysely<Database>>({
    conectar: createDb,
    migrar: async (db) => {
      const { error } = await crearMigrator(db).migrateToLatest();
      if (error) throw error;
    },
  });
});
afterAll(async () => {
  await bd.cerrar();
});

const TABLAS = [
  "desarrollo.catalogo_participantes",
  "desarrollo.catalogo_respuestas",
  "desarrollo.catalogo_respuestas_quitadas",
  "desarrollo.catalogo_suplantaciones",
  "desarrollo.clientes",
  "desarrollo.clientes_movimientos",
  "desarrollo.confirmaciones_pendientes",
  "desarrollo.movimientos",
  "desarrollo.pantallazos",
  "desarrollo.rondas",
  "desarrollo.tareas",
  "desarrollo.vinculos",
];

const insertarTarea = (extra: Record<string, string> = {}, solicitantes = ["Autora"]) => {
  const v = {
    aplicacion: "alfa",
    titulo: "Un título",
    descripcion: "Una descripción",
    autor: "Autora",
    columna: "backlog",
    ...extra,
  };
  return sql<{
    id: number;
  }>`INSERT INTO desarrollo.tareas (aplicacion, titulo, descripcion, autor, solicitantes, columna, creada_en, actualizada_en)
    VALUES (${v.aplicacion}, ${v.titulo}, ${v.descripcion}, ${v.autor}, ${solicitantes}::text[], ${v.columna}, now(), now()) RETURNING id`.execute(
    bd.db,
  );
};

describe("migración 0002: tablero", () => {
  it("crea sus tablas en el esquema desarrollo", async () => {
    const { rows } = await sql<{ nombre: string }>`
      SELECT table_schema || '.' || table_name AS nombre FROM information_schema.tables
      WHERE table_schema = 'desarrollo' AND table_name NOT LIKE 'kysely%' ORDER BY 1`.execute(
      bd.db,
    );
    expect(rows.map((r) => r.nombre)).toEqual(TABLAS);
  });

  it("ninguna restricción nombra una aplicación concreta: la clave solo tiene formato", async () => {
    const { rows } = await sql<{ def: string }>`
      SELECT pg_get_constraintdef(oid) AS def FROM pg_constraint
      WHERE connamespace = 'desarrollo'::regnamespace`.execute(bd.db);
    const texto = rows.map((r) => r.def).join("\n");
    expect(texto).toContain("aplicacion ~ '^[a-z][a-z0-9-]{1,39}$'");
    expect(texto).not.toMatch(/alfa|beta|gamma/);
    // Dos aplicaciones cualesquiera con el formato valen sin tocar la base.
    await expect(insertarTarea({ aplicacion: "otra-cualquiera" })).resolves.toBeDefined();
  });

  it.each([
    ["aplicación con formato inválido", { aplicacion: "Alfa X" }],
    ["título vacío", { titulo: "   " }],
    ["título de más de 200 caracteres", { titulo: "x".repeat(201) }],
    ["descripción vacía", { descripcion: " " }],
    ["columna inexistente", { columna: "iniciada" }],
  ])("rechaza %s", async (_caso, extra) => {
    await expect(insertarTarea(extra)).rejects.toThrow(/violates check constraint/);
  });

  it("una ronda se identifica por (tarea, número)", async () => {
    const { rows } = await insertarTarea();
    const id = rows[0]?.id as number;
    const ronda = (numero: number) =>
      sql`INSERT INTO desarrollo.rondas (tarea_id, numero) VALUES (${id}, ${numero})`.execute(
        bd.db,
      );
    await ronda(1);
    await expect(ronda(1)).rejects.toThrow(/duplicate key/);
    await expect(ronda(0)).rejects.toThrow(/violates check constraint/);
    await expect(ronda(2)).resolves.toBeDefined();
  });

  it("un vínculo es de una ronda que existe, con repositorio, y no se repite dentro de la ronda", async () => {
    const { rows } = await insertarTarea();
    const otra = await insertarTarea();
    const id = rows[0]?.id as number;
    const idOtra = otra.rows[0]?.id as number;
    for (const t of [id, idOtra]) {
      await sql`INSERT INTO desarrollo.rondas (tarea_id, numero) VALUES (${t}, 1)`.execute(bd.db);
    }
    const vinculo = (tarea: number, ronda: number, tipo: string, repo: string, numero: number) =>
      sql`INSERT INTO desarrollo.vinculos (tarea_id, ronda, tipo, repositorio, numero, autor, creado_en)
        VALUES (${tarea}, ${ronda}, ${tipo}, ${repo}, ${numero}, 'Autora', now())`.execute(bd.db);
    await expect(vinculo(id, 1, "issue", "org/repo-a", 10)).resolves.toBeDefined();
    await expect(vinculo(id, 1, "issue", "org/repo-a", 10)).rejects.toThrow(/duplicate key/);
    // Mismo número en otro repositorio, otro tipo o en otra tarea: son vínculos distintos.
    await expect(vinculo(id, 1, "issue", "org/repo-b", 10)).resolves.toBeDefined();
    await expect(vinculo(id, 1, "pr", "org/repo-a", 10)).resolves.toBeDefined();
    await expect(vinculo(idOtra, 1, "issue", "org/repo-a", 10)).resolves.toBeDefined();
    await expect(vinculo(id, 2, "issue", "org/repo-a", 11)).rejects.toThrow(/foreign key/);
    await expect(vinculo(id, 1, "commit", "org/repo-a", 12)).rejects.toThrow(
      /violates check constraint/,
    );
    await expect(vinculo(id, 1, "issue", "sin-propietario", 12)).rejects.toThrow(
      /violates check constraint/,
    );
    await expect(vinculo(id, 1, "issue", "org/repo-a", 0)).rejects.toThrow(
      /violates check constraint/,
    );
  });

  it("la ficha va completa o no va, y rechazar exige «qué está mal»", async () => {
    const { rows } = await insertarTarea();
    const id = rows[0]?.id as number;
    await sql`INSERT INTO desarrollo.rondas (tarea_id, numero) VALUES (${id}, 1)`.execute(bd.db);
    const ficha = (resultado: string, mal: string | null, probado = "Probado") =>
      sql`UPDATE desarrollo.rondas SET ficha_resultado = ${resultado}, ficha_probado = ${probado},
        ficha_mal = ${mal}, ficha_autor = 'Autora', ficha_en = now() WHERE tarea_id = ${id}`.execute(
        bd.db,
      );
    await expect(ficha("rechazada", "")).rejects.toThrow(/rondas_ficha_coherente/);
    await expect(ficha("aprobada", "", "  ")).rejects.toThrow(/rondas_ficha_coherente/);
    await expect(ficha("dudosa", "")).rejects.toThrow(/violates check constraint/);
    await expect(
      sql`UPDATE desarrollo.rondas SET ficha_probado = 'solo esto' WHERE tarea_id = ${id}`.execute(
        bd.db,
      ),
    ).rejects.toThrow(/rondas_ficha_coherente/);
    await expect(ficha("rechazada", "No guarda")).resolves.toBeDefined();
  });

  it("un pantallazo es de la propuesta (sin ronda) o de una ronda que existe", async () => {
    const { rows } = await insertarTarea();
    const id = rows[0]?.id as number;
    await sql`INSERT INTO desarrollo.rondas (tarea_id, numero) VALUES (${id}, 1)`.execute(bd.db);
    const pantallazo = (ronda: number | null, clave: string, bytes = 10) =>
      sql`INSERT INTO desarrollo.pantallazos (tarea_id, ronda, tipo, bytes, clave, autor, subido_en)
        VALUES (${id}, ${ronda}, 'image/png', ${bytes}, ${clave}, 'Autora', now())`.execute(bd.db);
    await expect(pantallazo(null, "a")).resolves.toBeDefined();
    await expect(pantallazo(1, "b")).resolves.toBeDefined();
    await expect(pantallazo(2, "c")).rejects.toThrow(/foreign key/);
    await expect(pantallazo(1, "a")).rejects.toThrow(/duplicate key/);
    await expect(pantallazo(1, "d", 5_242_881)).rejects.toThrow(/pantallazos_bytes_rango/);
  });

  it("un pantallazo de la propuesta también es de una tarea que existe, y se va con ella", async () => {
    const { rows } = await insertarTarea();
    const id = rows[0]?.id as number;
    const sinRonda = (tarea: number, clave: string) =>
      sql`INSERT INTO desarrollo.pantallazos (tarea_id, ronda, tipo, bytes, clave, autor, subido_en)
        VALUES (${tarea}, NULL, 'image/png', 10, ${clave}, 'Autora', now())`.execute(bd.db);
    await expect(sinRonda(id + 100_000, "huerfano")).rejects.toThrow(/foreign key/);
    await sinRonda(id, "con-tarea");
    await sql`DELETE FROM desarrollo.tareas WHERE id = ${id}`.execute(bd.db);
    const { rows: quedan } =
      await sql`SELECT 1 FROM desarrollo.pantallazos WHERE clave = 'con-tarea'`.execute(bd.db);
    expect(quedan).toEqual([]);
  });

  it("un vínculo añadido con la ronda cerrada guarda su motivo, que no puede quedar en blanco ni pasar de 1000 caracteres", async () => {
    const { rows } = await insertarTarea();
    const id = rows[0]?.id as number;
    await sql`INSERT INTO desarrollo.rondas (tarea_id, numero) VALUES (${id}, 1)`.execute(bd.db);
    const vinculo = (numero: number, motivo: string | null) =>
      sql`INSERT INTO desarrollo.vinculos (tarea_id, ronda, tipo, repositorio, numero, autor, creado_en, motivo_tarde)
        VALUES (${id}, 1, 'pr', 'org-ejemplo/repo-alfa', ${numero}, 'Autora', now(), ${motivo})`.execute(
        bd.db,
      );
    await expect(vinculo(1, null)).resolves.toBeDefined();
    await expect(vinculo(2, "Se olvidó al abrir la PR.")).resolves.toBeDefined();
    await expect(vinculo(3, "   ")).rejects.toThrow(/vinculos_motivo_tarde_valido/);
    await expect(vinculo(4, "x".repeat(1001))).rejects.toThrow(/vinculos_motivo_tarde_valido/);
  });

  it("el historial admite el tipo «vincular_tarde»", async () => {
    const { rows } = await insertarTarea();
    await expect(
      sql`INSERT INTO desarrollo.movimientos (tarea_id, momento, autor, tipo, texto)
          VALUES (${rows[0]?.id as number}, now(), 'A', 'vincular_tarde', 'x')`.execute(bd.db),
    ).resolves.toBeDefined();
  });

  it("down (solo en test) deshace la migración y up la rehace", async () => {
    const migrator = crearMigrator(bd.db);
    // Las posteriores y después la del tablero.
    expect((await migrator.migrateTo("0001_esquema")).error).toBeUndefined();
    const { rows } = await sql<{ n: number }>`
      SELECT count(*)::int AS n FROM information_schema.tables
      WHERE table_schema = 'desarrollo' AND table_name IN ('catalogo_participantes','catalogo_respuestas','catalogo_respuestas_quitadas','catalogo_suplantaciones','clientes','clientes_movimientos','tareas','rondas','vinculos','movimientos','pantallazos')`.execute(
      bd.db,
    );
    expect(rows[0]?.n).toBe(0);
    const arriba = await migrator.migrateToLatest();
    expect(arriba.error).toBeUndefined();
  });

  it("down se niega fuera de development y test", async () => {
    const previo = process.env.NODE_ENV;
    process.env.NODE_ENV = "production";
    try {
      const { down } = await import("../src/server/migrations/0002_tablero.js");
      await expect(down(bd.db as Kysely<unknown>)).rejects.toThrow(/development y test/);
    } finally {
      process.env.NODE_ENV = previo;
    }
  });
});

describe("migración 0002: solicitantes y resolutores", () => {
  const poner = (columna: "solicitantes" | "resolutores", valor: string[]) =>
    columna === "solicitantes"
      ? insertarTarea({}, valor)
      : sql`INSERT INTO desarrollo.tareas (aplicacion, titulo, descripcion, autor, solicitantes, resolutores, columna, creada_en, actualizada_en)
          VALUES ('alfa', 'T', 'D', 'A', ARRAY['Ana'], ${valor}::text[], 'backlog', now(), now())`.execute(
          bd.db,
        );

  it("admite de 1 a 10 solicitantes y de 0 a 10 resolutores, y los resolutores empiezan vacíos", async () => {
    const diez = Array.from({ length: 10 }, (_, i) => `Persona ${i}`);
    await expect(poner("solicitantes", diez)).resolves.toBeDefined();
    await expect(poner("resolutores", diez)).resolves.toBeDefined();
    await expect(poner("resolutores", [])).resolves.toBeDefined();
    const { rows } = await sql<{ resolutores: string[] }>`
      SELECT resolutores FROM desarrollo.tareas WHERE autor = 'Autora' LIMIT 1`.execute(bd.db);
    expect(rows[0]?.resolutores).toEqual([]);
  });

  it.each([
    ["solicitantes", "ninguno", []],
    ["solicitantes", "más de 10", Array.from({ length: 11 }, (_, i) => `P${i}`)],
    ["solicitantes", "un nombre vacío", ["Ana", "  "]],
    ["solicitantes", "un nombre de más de 100 caracteres", ["x".repeat(101)]],
    ["solicitantes", "repetidos con otras mayúsculas", ["Ana", "ANA"]],
    ["resolutores", "más de 10", Array.from({ length: 11 }, (_, i) => `P${i}`)],
    ["resolutores", "un nombre vacío", [""]],
    ["resolutores", "un nombre de más de 100 caracteres", ["x".repeat(101)]],
    ["resolutores", "repetidos con otras mayúsculas", ["Luis", "luis"]],
  ] as const)("rechaza %s con %s", async (columna, _caso, valor) => {
    await expect(poner(columna, [...valor])).rejects.toThrow(/violates check constraint/);
  });

  it("el historial admite el tipo «personas»", async () => {
    const { rows } = await insertarTarea();
    await expect(
      sql`INSERT INTO desarrollo.movimientos (tarea_id, momento, autor, tipo, texto)
          VALUES (${rows[0]?.id as number}, now(), 'A', 'personas', 'x')`.execute(bd.db),
    ).resolves.toBeDefined();
  });
});

describe("migración 0003: clientes", () => {
  const insertar = (v: { alcances: string; autorizado?: string | null; id?: string }) =>
    sql`INSERT INTO desarrollo.clientes (client_id, nombre, secreto_hash, alcances, autorizado_por, secreto_caduca_en, creado_en)
        VALUES (${v.id ?? "cli-test"}, 'X', 'h', ${sql.raw(v.alcances)}, ${v.autorizado ?? null}, now(), now())`.execute(
      bd.db,
    );

  it.each([
    ["alcances vacíos", "array[]::text[]"],
    ["un alcance desconocido", "array['borrar']::text[]"],
    ["un alcance repetido", "array['leer','leer']::text[]"],
    ["alcances fuera del orden canónico", "array['actualizar','leer']::text[]"],
  ])("rechaza %s", async (_caso, alcances) => {
    await expect(insertar({ alcances })).rejects.toThrow(/clientes_alcances_validos/);
  });

  it("rechaza «administrar» sin quién lo autoriza (ausente o en blanco) y lo admite con él", async () => {
    await expect(insertar({ alcances: "array['administrar']::text[]" })).rejects.toThrow(
      /clientes_administrar_autorizado/,
    );
    await expect(
      insertar({ alcances: "array['administrar']::text[]", autorizado: "  " }),
    ).rejects.toThrow(/clientes_administrar_autorizado/);
    await expect(
      insertar({ alcances: "array['administrar']::text[]", autorizado: "Propietario" }),
    ).resolves.toBeDefined();
  });

  it("admite los alcances sin «administrar» sin autorizador, y rechaza un client_id con formato inválido", async () => {
    await expect(
      insertar({ alcances: "array['leer','actualizar']::text[]", id: "ia-lectora" }),
    ).resolves.toBeDefined();
    await expect(insertar({ alcances: "array['leer']::text[]", id: "A B" })).rejects.toThrow(
      /clientes_id_formato/,
    );
  });
});

describe("migración 0005: retirar un pantallazo", () => {
  const columna = () =>
    sql<{ tipo: string; nulo: string }>`
      SELECT data_type AS tipo, is_nullable AS nulo FROM information_schema.columns
      WHERE table_schema = 'desarrollo' AND table_name = 'pantallazos' AND column_name = 'retirado_en'`.execute(
      bd.db,
    );
  const movimiento = (tarea: number, tipo: string) =>
    sql`INSERT INTO desarrollo.movimientos (tarea_id, momento, autor, tipo, texto)
        VALUES (${tarea}, now(), 'A', ${tipo}, 'x')`.execute(bd.db);

  it("añade «retirado_en» (fecha con huso, vacía mientras el pantallazo se sirve)", async () => {
    expect((await columna()).rows).toEqual([{ tipo: "timestamp with time zone", nulo: "YES" }]);
    const id = (await insertarTarea()).rows[0]?.id as number;
    await sql`INSERT INTO desarrollo.pantallazos (tarea_id, tipo, bytes, clave, autor, subido_en)
      VALUES (${id}, 'image/png', 10, 'desarrollo/1/a', 'A', now())`.execute(bd.db);
    const { rows } = await sql<{
      retirado_en: Date | null;
    }>`SELECT retirado_en FROM desarrollo.pantallazos`.execute(bd.db);
    expect(rows).toEqual([{ retirado_en: null }]);
    await sql`DELETE FROM desarrollo.pantallazos`.execute(bd.db);
  });

  it("el historial admite el tipo «retirar_pantallazo» y sigue rechazando los que no existen", async () => {
    const id = (await insertarTarea()).rows[0]?.id as number;
    await expect(movimiento(id, "retirar_pantallazo")).resolves.toBeDefined();
    await expect(movimiento(id, "vincular_tarde")).resolves.toBeDefined();
    await expect(movimiento(id, "borrar_pantallazo")).rejects.toThrow(/movimientos_tipo_valido/);
  });

  it("down (solo en test) quita la columna y el tipo, y up los rehace", async () => {
    const id = (await insertarTarea()).rows[0]?.id as number;
    const migrator = crearMigrator(bd.db);
    expect((await migrator.migrateTo("0004_catalogo")).error).toBeUndefined();
    expect((await columna()).rows).toEqual([]);
    await expect(movimiento(id, "retirar_pantallazo")).rejects.toThrow(/movimientos_tipo_valido/);
    await expect(movimiento(id, "vincular_tarde")).resolves.toBeDefined();
    expect((await migrator.migrateToLatest()).error).toBeUndefined();
    expect((await columna()).rows).toHaveLength(1);
    await expect(movimiento(id, "retirar_pantallazo")).resolves.toBeDefined();
  });

  it("down se niega fuera de development y test", async () => {
    const previo = process.env.NODE_ENV;
    process.env.NODE_ENV = "production";
    try {
      const { down } = await import("../src/server/migrations/0005_retirar_pantallazo.js");
      await expect(down(bd.db as Kysely<unknown>)).rejects.toThrow(/development y test/);
    } finally {
      process.env.NODE_ENV = previo;
    }
  });
});

describe("migración 0007: recolocar", () => {
  const columnas = () =>
    sql<{ columna: string; tipo: string; nulo: string }>`
      SELECT column_name AS columna, data_type AS tipo, is_nullable AS nulo FROM information_schema.columns
      WHERE table_schema = 'desarrollo' AND table_name = 'rondas' AND column_name LIKE 'cerrada%'
      ORDER BY 1`.execute(bd.db);
  const movimiento = (tarea: number, tipo: string) =>
    sql`INSERT INTO desarrollo.movimientos (tarea_id, momento, autor, tipo, texto)
        VALUES (${tarea}, now(), 'A', ${tipo}, 'x')`.execute(bd.db);

  it("añade a la ronda cuándo y por qué se cerró sin ficha, vacíos en las rondas que ya había", async () => {
    expect((await columnas()).rows).toEqual([
      { columna: "cerrada_en", tipo: "timestamp with time zone", nulo: "YES" },
      { columna: "cerrada_motivo", tipo: "text", nulo: "YES" },
    ]);
    const id = (await insertarTarea()).rows[0]?.id as number;
    await sql`INSERT INTO desarrollo.rondas (tarea_id, numero) VALUES (${id}, 1)`.execute(bd.db);
    const { rows } = await sql<{ cerrada_en: Date | null; cerrada_motivo: string | null }>`
      SELECT cerrada_en, cerrada_motivo FROM desarrollo.rondas WHERE tarea_id = ${id}`.execute(
      bd.db,
    );
    expect(rows).toEqual([{ cerrada_en: null, cerrada_motivo: null }]);
  });

  it("el historial admite el tipo «recolocar» y sigue rechazando los que no existen", async () => {
    const id = (await insertarTarea()).rows[0]?.id as number;
    await expect(movimiento(id, "recolocar")).resolves.toBeDefined();
    await expect(movimiento(id, "retirar_pantallazo")).resolves.toBeDefined();
    await expect(movimiento(id, "mover_a_cualquiera")).rejects.toThrow(/movimientos_tipo_valido/);
  });

  it("down (solo en test) quita las columnas y el tipo, y up los rehace", async () => {
    const id = (await insertarTarea()).rows[0]?.id as number;
    const migrator = crearMigrator(bd.db);
    expect((await migrator.migrateTo("0006_respuestas_quitadas")).error).toBeUndefined();
    expect((await columnas()).rows).toEqual([]);
    await expect(movimiento(id, "recolocar")).rejects.toThrow(/movimientos_tipo_valido/);
    await expect(movimiento(id, "retirar_pantallazo")).resolves.toBeDefined();
    expect((await migrator.migrateToLatest()).error).toBeUndefined();
    expect((await columnas()).rows).toHaveLength(2);
    await expect(movimiento(id, "recolocar")).resolves.toBeDefined();
  });

  it("down se niega fuera de development y test", async () => {
    const previo = process.env.NODE_ENV;
    process.env.NODE_ENV = "production";
    try {
      const { down } = await import("../src/server/migrations/0007_recolocar.js");
      await expect(down(bd.db as Kysely<unknown>)).rejects.toThrow(/development y test/);
    } finally {
      process.env.NODE_ENV = previo;
    }
  });
});

describe("migración 0008: la cuenta de quien propuso la tarea", () => {
  const columna = () =>
    sql<{ tipo: string; nulo: string }>`
      SELECT data_type AS tipo, is_nullable AS nulo FROM information_schema.columns
      WHERE table_schema = 'desarrollo' AND table_name = 'tareas' AND column_name = 'autor_id'`.execute(
      bd.db,
    );

  it("añade una columna de texto que admite vacío; las tareas que ya había quedan sin cuenta", async () => {
    expect((await columna()).rows).toEqual([{ tipo: "text", nulo: "YES" }]);
    const id = (await insertarTarea()).rows[0]?.id as number;
    const { rows } = await sql<{ autor: string; autor_id: string | null }>`
      SELECT autor, autor_id FROM desarrollo.tareas WHERE id = ${id}`.execute(bd.db);
    expect(rows).toEqual([{ autor: "Autora", autor_id: null }]);
  });

  it("down (solo en test) quita la columna conservando las tareas, y up la rehace", async () => {
    const id = (await insertarTarea()).rows[0]?.id as number;
    const migrator = crearMigrator(bd.db);
    expect((await migrator.migrateTo("0007_recolocar")).error).toBeUndefined();
    expect((await columna()).rows).toEqual([]);
    const { rows } = await sql`SELECT id FROM desarrollo.tareas WHERE id = ${id}`.execute(bd.db);
    expect(rows).toHaveLength(1);
    expect((await migrator.migrateToLatest()).error).toBeUndefined();
    expect((await columna()).rows).toHaveLength(1);
  });

  it("down se niega fuera de development y test", async () => {
    const previo = process.env.NODE_ENV;
    process.env.NODE_ENV = "production";
    try {
      const { down } = await import("../src/server/migrations/0008_autor_cuenta.js");
      await expect(down(bd.db as Kysely<unknown>)).rejects.toThrow(/development y test/);
    } finally {
      process.env.NODE_ENV = previo;
    }
  });
});

describe("migración 0009: editar", () => {
  const movimiento = (tarea: number, tipo: string) =>
    sql`INSERT INTO desarrollo.movimientos (tarea_id, momento, autor, tipo, texto)
        VALUES (${tarea}, now(), 'A', ${tipo}, 'x')`.execute(bd.db);

  it("el historial admite el tipo «editar», conserva los de antes y sigue rechazando los que no existen", async () => {
    const id = (await insertarTarea()).rows[0]?.id as number;
    for (const tipo of ["editar", "recolocar", "retirar_pantallazo", "alta", "personas"]) {
      await expect(movimiento(id, tipo), tipo).resolves.toBeDefined();
    }
    await expect(movimiento(id, "editar_todo")).rejects.toThrow(/movimientos_tipo_valido/);
  });

  it("down (solo en test) quita el tipo y los movimientos de ese tipo, y up lo rehace", async () => {
    const id = (await insertarTarea()).rows[0]?.id as number;
    await movimiento(id, "editar");
    await movimiento(id, "recolocar");
    const migrator = crearMigrator(bd.db);
    expect((await migrator.migrateTo("0008_autor_cuenta")).error).toBeUndefined();
    await expect(movimiento(id, "editar")).rejects.toThrow(/movimientos_tipo_valido/);
    const { rows } = await sql<{ tipo: string }>`
      SELECT tipo FROM desarrollo.movimientos WHERE tarea_id = ${id}`.execute(bd.db);
    expect(rows).toEqual([{ tipo: "recolocar" }]);
    expect((await migrator.migrateToLatest()).error).toBeUndefined();
    await expect(movimiento(id, "editar")).resolves.toBeDefined();
  });

  it("down se niega fuera de development y test", async () => {
    const previo = process.env.NODE_ENV;
    process.env.NODE_ENV = "production";
    try {
      const { down } = await import("../src/server/migrations/0009_editar.js");
      await expect(down(bd.db as Kysely<unknown>)).rejects.toThrow(/development y test/);
    } finally {
      process.env.NODE_ENV = previo;
    }
  });
});
