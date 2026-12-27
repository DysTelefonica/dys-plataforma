import { createLogger } from "@dys/registro";
import { type Kysely, sql, type Transaction } from "kysely";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "../../src/server/app.js";
import { loadConfig } from "../../src/server/config.js";
import { createDb, type Database } from "../../src/server/db.js";
import { enTransaccion, guardarEstado } from "../../src/server/escritura.js";
import { ahoraEnMadrid } from "../../src/server/fechas.js";
import { anotarHistorial, leerNcBloqueada, textoHistorialNc } from "../../src/server/historial.js";
import { sembrar } from "../../src/server/seed-datos.js";
import { historialSchema } from "../../src/shared/ficha-proyecto.js";
import { CABECERA_PASE, crearClaves, firmarPase } from "../ayudas.js";
import { type BdTemporal, crearBd } from "./pg.js";

const SEMBRADA = "2026-03-15";
/** Un mes después de sembrar, el estado guardado de varias NC de la semilla ya no es el que toca. */
const HOY = "2026-04-20";
const NUMERACION = ["tbncaccioncorrectivas_numeracion"];

type Trx = Transaction<Database>;
let bd: BdTemporal;
let db: Kysely<Database>;
beforeAll(async () => {
  bd = await crearBd(true);
  await sembrar(bd.db, SEMBRADA);
  db = bd.db.withTables<Database>();
  // Una persona que existe, pero sin usuario de red.
  await sql`UPDATE lanzadera_legacy.tbusuariosaplicaciones SET usuariored = '' WHERE id = 5`.execute(
    db,
  );
});
afterAll(() => bd.cerrar());

const nuevaAccion = (trx: Trx, nc: number, numero: number, texto: string) =>
  sql`INSERT INTO noconformidades_legacy.tbncaccioncorrectivas
    (idnoconformidad, naccion, accioncorrectiva, fechaaccioncorrectiva)
    VALUES (${nc}, ${numero}, ${texto}, ${HOY})`.execute(trx);

const acciones = async (en: Kysely<Database>, nc: number) =>
  (
    await sql<{ numero: number; texto: string }>`
      SELECT naccion AS numero, accioncorrectiva AS texto
      FROM noconformidades_legacy.tbncaccioncorrectivas
      WHERE idnoconformidad = ${nc} ORDER BY naccion`.execute(en)
  ).rows;

const nuevaNc = async (en: Kysely<Database>, codigo: string, borrado = 0) => {
  const { rows } = await sql<{ id: number }>`
    INSERT INTO noconformidades_legacy.tbnoconformidades
      (codigonoconformidad, expediente, borrado, estado, fprevcierre, fechacierre)
    VALUES (${codigo}, 'EXP-PRUEBA-01', ${borrado}, 'Antiguo', '2020-01-01', '2020-01-01')
    RETURNING idnoconformidad AS id`.execute(en);
  return rows[0]?.id as number;
};

/** Las filas de una tabla, enteras; de las NC, todas menos `salvo`. */
const filas = async (tabla: string, salvo = 0) =>
  (
    await sql<{ fila: Record<string, unknown> }>`
      SELECT to_jsonb(t) AS fila FROM ${sql.table(`noconformidades_legacy.${tabla}`)} t
      WHERE (to_jsonb(t) ->> 'idnoconformidad')::int IS DISTINCT FROM ${salvo}
      ORDER BY to_jsonb(t)::text`.execute(db)
  ).rows.map((r) => r.fila);

describe("la transacción con reintento", () => {
  it("dos altas a la vez que calculan el mismo número acaban con números distintos", async () => {
    let intentos = 0;
    let leidos = 0;
    let soltar = () => {};
    const ambasHanLeido = new Promise<void>((resolve) => {
      soltar = resolve;
    });
    const alta = (texto: string) =>
      enTransaccion(db, NUMERACION, async (trx) => {
        intentos++;
        const numero = ((await acciones(trx, 1)).at(-1)?.numero ?? 0) + 1;
        if (++leidos === 2) soltar();
        await ambasHanLeido;
        await nuevaAccion(trx, 1, numero, texto);
        return numero;
      });
    const numeros = await Promise.all([alta("Una"), alta("Otra")]);
    expect(numeros.toSorted()).toEqual([1, 2]);
    expect((await acciones(db, 1)).map((a) => a.numero)).toEqual([1, 2]);
    expect(intentos).toBe(3);
  });

  it.each<[string, number, (trx: Trx) => Promise<unknown>, object]>([
    [
      "una acción repetida no se reintenta",
      1,
      (trx) => nuevaAccion(trx, 3, 52, "Repetida"),
      { code: "23505", constraint: "tbncaccioncorrectivas_segunda" },
    ],
    [
      "un número que siempre choca se deja al tercer intento",
      3,
      (trx) => nuevaAccion(trx, 3, 50, "Otra más"),
      { code: "23505", constraint: "tbncaccioncorrectivas_numeracion" },
    ],
    [
      "cualquier otro error no se reintenta",
      1,
      () => Promise.reject(new Error("Fallo de prueba")),
      { message: "Fallo de prueba" },
    ],
  ])("%s, y no queda nada escrito", async (_caso, esperados, fallo, error) => {
    await enTransaccion(db, NUMERACION, async (trx) => {
      await sql`DELETE FROM noconformidades_legacy.tbncaccioncorrectivas
        WHERE idnoconformidad = 3 AND naccion = 50`.execute(trx);
      await nuevaAccion(trx, 3, 50, "Repetida");
    });
    const antes = await acciones(db, 3);
    let intentos = 0;
    const escritura = enTransaccion(db, NUMERACION, async (trx) => {
      intentos++;
      await nuevaAccion(trx, 3, 51, "Previa");
      await fallo(trx);
    });
    await expect(escritura).rejects.toMatchObject(error);
    expect(intentos).toBe(esperados);
    expect(await acciones(db, 3)).toEqual(antes);
  });
});

describe("el estado guardado", () => {
  const pendiente = { prevista: "2026-12-31", fin: null };
  const terminada = { prevista: "2026-02-01", fin: "2026-02-03" };

  it.each([
    ["sin acciones", 0, [], ["REGISTRADA", null, null, "Sí"]],
    [
      "con una tarea pendiente",
      0,
      [terminada, pendiente],
      ["ENEJECUCION", "2026-12-31", null, "No"],
    ],
    [
      "con todas las tareas terminadas",
      0,
      [terminada, terminada],
      ["Cerrada", "2026-02-01", "2026-02-03", "Sí"],
    ],
    ["borrada, con una tarea pendiente", -1, [pendiente], ["BORRADA", "2026-12-31", null, "No"]],
  ])("%s, y no toca las demás", async (caso, borrado, tareas, esperado) => {
    const id = await nuevaNc(db, `Estado ${caso}`, borrado);
    if (tareas.length > 0) await db.transaction().execute((trx) => nuevaAccion(trx, id, 1, caso));
    for (const [i, { prevista, fin }] of tareas.entries()) {
      await sql`INSERT INTO noconformidades_legacy.tbncaccionesrealizadas
        (idaccioncorrectiva, naccion, fechainicio, fechafinprevista, fechafinreal)
        SELECT idaccioncorrectiva, ${i + 1}::int, '2026-01-10', ${prevista}::date, ${fin}::date
        FROM noconformidades_legacy.tbncaccioncorrectivas WHERE idnoconformidad = ${id}`.execute(
        db,
      );
    }
    const otras = await filas("tbnoconformidades", id);

    await enTransaccion(db, [], (trx) => guardarEstado(trx, id, HOY));

    const { rows } = await sql<{ guardado: unknown }>`
      SELECT jsonb_build_array(estado, fprevcierre::date, fechacierre::date, cerrada) AS guardado
      FROM noconformidades_legacy.tbnoconformidades WHERE idnoconformidad = ${id}`.execute(db);
    expect(rows).toEqual([{ guardado: esperado }]);
    expect(await filas("tbnoconformidades", id)).toEqual(otras);
  });
});

describe("la fila del histórico", () => {
  it.each(["idnc", "idac", "idar"] as const)("de %s: solo ese identificador", async (de) => {
    const id = { idnc: 901, idac: 902, idar: 903 }[de];
    const antes = ahoraEnMadrid().replace(" ", "T");
    await enTransaccion(db, [], (trx) =>
      anotarHistorial(trx, { persona: 3, de, id, titulo: "Título de prueba", linea: "" }),
    );
    const { rows } = await sql<{ fila: Record<string, unknown> }>`
      SELECT to_jsonb(l) AS fila FROM noconformidades_legacy.tblog l
      WHERE ${sql.ref(de)} = ${id}`.execute(db);
    expect(rows).toHaveLength(1);
    expect(rows[0]?.fila).toEqual({
      idlog: expect.any(Number),
      idnc: null,
      idac: null,
      idar: null,
      [de]: id,
      usuario: "prueba03",
      fecha: expect.any(String),
      titulo: "Título de prueba",
      linea: null,
    });
    const fecha = rows[0]?.fila.fecha as string;
    expect(fecha >= antes && fecha <= ahoraEnMadrid().replace(" ", "T")).toBe(true);
  });

  it.each([
    ["sin usuario de red", 5],
    ["que no existe", 99_999],
  ])("una persona %s: 409, y no queda ni el cambio ni el estado", async (_caso, persona) => {
    const [ncs, registro] = [await filas("tbnoconformidades"), await filas("tblog")];
    const escritura = enTransaccion(db, NUMERACION, async (trx) => {
      await sql`UPDATE noconformidades_legacy.tbnoconformidades SET notas = 'Cambiada'
        WHERE idnoconformidad = 4`.execute(trx);
      await guardarEstado(trx, 4, "2030-01-01");
      await anotarHistorial(trx, { persona, de: "idnc", id: 4, titulo: "Prueba", linea: null });
    });
    await expect(escritura).rejects.toMatchObject({
      statusCode: 409,
      message:
        "Su cuenta no tiene usuario de red en la Lanzadera. Pida a quien la administra que lo añada.",
    });
    expect(await filas("tbnoconformidades")).toEqual(ncs);
    expect(await filas("tblog")).toEqual(registro);
  });
});

describe("la fila de la NC", () => {
  it("trae los días como texto y el código de la vinculada, que sale de la otra fila", async () => {
    const nc = await db.transaction().execute((trx) => leerNcBloqueada(trx, 16));
    expect(nc).toMatchObject({
      idnoconformidad: 16,
      fechaapertura: "2026-02-03",
      fechacierre: null,
      idncasociada: 7,
      codigonoconformidadasociada: "NC0007",
    });
    expect(await db.transaction().execute((trx) => leerNcBloqueada(trx, 99_999))).toBeUndefined();
  });

  it("queda bloqueada hasta el final de la transacción", async () => {
    await db.transaction().execute(async (trx) => {
      await leerNcBloqueada(trx, 4);
      await expect(
        sql`SELECT 1 FROM noconformidades_legacy.tbnoconformidades
          WHERE idnoconformidad = 4 FOR UPDATE NOWAIT`.execute(db),
      ).rejects.toMatchObject({ code: "55P03" });
    });
  });
});

it("un alta y una edición, con su estado y su histórico, se leen como en la ficha", async () => {
  const anotar = async (
    trx: Trx,
    id: number,
    antes: Awaited<ReturnType<typeof leerNcBloqueada>>,
  ) => {
    await guardarEstado(trx, id, HOY);
    const despues = await leerNcBloqueada(trx, id);
    if (!despues) throw new Error("Falta la NC de prueba");
    const linea = textoHistorialNc(antes ?? null, despues);
    await anotarHistorial(trx, { persona: 3, de: "idnc", id, titulo: "Prueba", linea });
  };
  const id = await enTransaccion(db, [], async (trx) => {
    const nueva = await nuevaNc(trx, "NC0500");
    await anotar(trx, nueva, undefined);
    return nueva;
  });
  await enTransaccion(db, NUMERACION, async (trx) => {
    const antes = await leerNcBloqueada(trx, id);
    await sql`UPDATE noconformidades_legacy.tbnoconformidades SET notas = 'Nota nueva'
      WHERE idnoconformidad = ${id}`.execute(trx);
    await nuevaAccion(trx, id, 1, "Acción de prueba");
    await anotar(trx, id, antes);
  });

  const logger = createLogger({ serviceName: "prueba", environment: "test", enabled: false });
  const claves = await crearClaves();
  const app = await buildApp(loadConfig({ LANZADERA_JWKS: JSON.stringify(claves.jwks) }), {
    logger,
    db: createDb<Database>(bd.url, logger),
  });
  const res = await app.inject({
    url: `/api/nc-proyecto/${id}/historial`,
    headers: { [CABECERA_PASE]: await firmarPase(claves, { EsUsuarioCalidad: true }) },
  });
  await app.close();
  const [alta, edicion, ...mas] = historialSchema.parse(res.json());
  expect(mas).toEqual([]);
  expect(alta).toMatchObject({ titulo: "Prueba", usuario: "Persona Prueba03" });
  expect(alta?.lineas).toHaveLength(39);
  expect(alta?.lineas.slice(0, 4)).toEqual([
    "Alta de No Conformidad",
    `IDNoConformidad:${id}`,
    "Juridica:NULL",
    "CodigoNoConformidad:NC0500",
  ]);
  expect(alta?.lineas).toContain("ESTADO:REGISTRADA");
  expect(edicion?.lineas).toEqual([
    "Edición de No Conformidad",
    "NOTAS_Inicial:NULL|NOTAS_Final:Nota nueva",
    "ESTADO_Inicial:REGISTRADA|ESTADO_Final:ACSSINTAREAS",
  ]);
});
