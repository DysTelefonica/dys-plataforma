import type { FastifyInstance } from "fastify";
import { sql } from "kysely";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { buildApp } from "../src/server/app.js";
import { sembrarUsuarios } from "../src/server/identidad/provisional/seed-usuarios.js";
import type { PuertoAvisoCambioE2E } from "../src/server/notificar-e2e.js";
import type { Ficha } from "../src/shared/ficha.js";
import { PASSWORD_PRUEBAS } from "./contrasena-pruebas.js";
import {
  ADMIN1,
  CONSULTA,
  limpiarEstado,
  SESSION_SECRET,
  sesionDe,
  TRAMITADORA,
} from "./helpers.js";
import { type BdTemporal, crearBd } from "./pg.js";

/*
 * Alta y baja de hitos desde la ficha (Form_FormExpedienteHitos.cls:9-88 y :92-164;
 * ExpedienteOperaciones.cls RegistrarHito :1743-1836 y EliminarHito :1838-1872): validaciones con su
 * mensaje literal, alta con «upsert» por fecha, baja por fecha, último cambio y aviso a E2E.
 * Todo), último cambio y aviso a E2E tras confirmar. Cada valor esperado está escrito a mano.
 */

let bd: BdTemporal;
let app: FastifyInstance;
let cookie: { cookie: string };
/** Lo que el puerto de aviso a E2E ha recibido y cuántos hitos del expediente se veían en ese momento. */
let avisos: { expediente: number; hitosVisibles: number }[];
let fallaElAviso = false;

const TRAMITADORA1_ID = { id: 0, lanzadera: 0 };
const ADMIN1_ID = { id: 0, lanzadera: 0 };

const EXP = 9411;
const OTRO = 9412;
const IDS = [EXP, OTRO] as const;
const SIN_CACHE = 9413;

const urlHitos = (id: number | string) => `/api/expedientes/${id}/hitos`;
const alta = (id: number | string, cuerpo: unknown, headers: Record<string, string> = cookie) =>
  app.inject({ method: "POST", url: urlHitos(id), headers, payload: cuerpo as object });
const baja = (id: number | string, fecha: string, headers: Record<string, string> = cookie) =>
  app.inject({ method: "DELETE", url: `${urlHitos(id)}/${fecha}`, headers });

/** Los hitos de un día tal como los lista la ficha: lo que la persona ve y confirma antes de sustituirlos. */
async function enPantalla(id: number, dia: string) {
  const res = await app.inject({ method: "GET", url: `/api/expedientes/${id}`, headers: cookie });
  return (res.json() as Ficha).hitos
    .filter((h) => h.instante === `${dia}T00:00:00`)
    .map(({ id, descripcion, importe, finGarantia }) => ({
      id,
      descripcion,
      importe,
      finGarantia,
    }));
}

const HITO = {
  descripcion: "Entrega parcial",
  fecha: "2026-05-04",
  finGarantia: "2028-05-04",
  importe: 1234.5,
};

beforeAll(async () => {
  bd = await crearBd();
  await sembrarUsuarios(bd.db, PASSWORD_PRUEBAS, PASSWORD_PRUEBAS);
  const usuarios = await sql<{ id: number; email: string; lanzadera: number }>`
    SELECT id, email, id_lanzadera AS lanzadera FROM expedientes.usuarios
    WHERE email IN (${TRAMITADORA}, ${ADMIN1})`.execute(bd.db);
  for (const u of usuarios.rows) {
    const destino = u.email === TRAMITADORA ? TRAMITADORA1_ID : ADMIN1_ID;
    destino.id = u.id;
    destino.lanzadera = u.lanzadera;
  }
});
afterAll(async () => {
  await bd.cerrar();
});

async function sembrarExpedientes() {
  const ids = [...IDS, SIN_CACHE];
  await sql`DELETE FROM expedientes_legacy.tbexpedienteshitos WHERE idexpediente = ANY(${ids}::int[])`.execute(
    bd.db,
  );
  await sql`DELETE FROM expedientes_legacy.tbultimocambio`.execute(bd.db);
  await sql`DELETE FROM expedientes_legacy.tbexpedientes WHERE idexpediente = ANY(${ids}::int[])`.execute(
    bd.db,
  );
  for (const [id, titulo] of [
    [EXP, "Con hitos"],
    [OTRO, "Otro"],
    [SIN_CACHE, "Sin hitos"],
  ] as const) {
    await sql`INSERT INTO expedientes_legacy.tbexpedientes
      (idexpediente, titulo, codexp, fechacreacion, idusuariocreacion)
      VALUES (${id}, ${titulo}, ${`HIT/${id}`}, '2025-01-01 08:00:00', '1')`.execute(bd.db);
  }
  // Dos hitos de EXP y uno de OTRO con la misma fecha que uno de EXP.
  await sql`INSERT INTO expedientes_legacy.tbexpedienteshitos
      (idexpediente, descripcion, fechahito, fechagarantiahito, importe)
    VALUES (${EXP}, 'Inicio', '2026-03-05', '2027-03-05', 100),
           (${EXP}, 'Recepción', '2026-06-06', NULL, NULL),
           (${OTRO}, 'Del otro', '2026-05-04', NULL, 7)`.execute(bd.db);
}

beforeEach(async () => {
  await limpiarEstado(bd.db);
  await sembrarExpedientes();
  avisos = [];
  fallaElAviso = false;
  await sembrarUsuarios(bd.db, PASSWORD_PRUEBAS, PASSWORD_PRUEBAS);
  const aviso: PuertoAvisoCambioE2E = {
    async avisar(solicitud) {
      const { rows } = await sql<{ n: string }>`SELECT count(*) AS n
        FROM expedientes_legacy.tbexpedienteshitos
        WHERE idexpediente = ${solicitud.expediente}`.execute(bd.db);
      avisos.push({ expediente: solicitud.expediente, hitosVisibles: Number(rows[0]?.n) });
      if (fallaElAviso) throw new Error("E2E no responde");
    },
  };
  app = await buildApp({
    commit: "test",
    db: bd.db,
    sessionSecret: SESSION_SECRET,
    ahora: () => new Date("2026-12-14T10:00:00Z"),
    avisoCambioE2E: aviso,
  });
  cookie = await sesionDe(app, TRAMITADORA);
});
afterEach(async () => {
  await app.close();
});

type Fila = Record<string, string | number | null>;
const hitos = async (id: number): Promise<Fila[]> =>
  (
    await sql<{ f: Fila }>`SELECT to_jsonb(h) AS f FROM expedientes_legacy.tbexpedienteshitos h
      WHERE idexpediente = ${id} ORDER BY idhitoexpediente`.execute(bd.db)
  ).rows.map((r) => r.f);
/** Lo que importa de cada hito, sin el id. */
const resumen = (filas: Fila[]) =>
  filas.map((h) => [h.descripcion, h.fechahito, h.fechagarantiahito, h.importe]);
const ultimoCambio = async () =>
  (
    await sql<Fila>`SELECT idexpediente, to_char(fechacambio, 'YYYY-MM-DD"T"HH24:MI:SS') AS fechacambio,
        idusuariocambio FROM expedientes_legacy.tbultimocambio ORDER BY id`.execute(bd.db)
  ).rows;

/** Todo lo que la operación puede tocar, para comprobar que un rechazo no cambia nada. */
async function instantanea() {
  const ids = [...IDS, SIN_CACHE];
  const e = await sql`SELECT * FROM expedientes_legacy.tbexpedientes
    WHERE idexpediente = ANY(${ids}::int[]) ORDER BY idexpediente`.execute(bd.db);
  const h = await sql`SELECT * FROM expedientes_legacy.tbexpedienteshitos
    ORDER BY idhitoexpediente`.execute(bd.db);
  const u = await sql`SELECT * FROM expedientes_legacy.tbultimocambio ORDER BY id`.execute(bd.db);
  return JSON.stringify([e.rows, h.rows, u.rows]);
}

async function rechaza(
  peticion: () => ReturnType<typeof alta>,
  estado: number,
  mensaje: string | RegExp,
) {
  const antes = await instantanea();
  const res = await peticion();
  expect(res.statusCode, res.body).toBe(estado);
  if (typeof mensaje === "string") expect(res.json().error).toBe(mensaje);
  else expect(res.json().error).toMatch(mensaje);
  expect(await instantanea()).toBe(antes);
  expect(avisos).toEqual([]);
}

describe("alta de un hito (RegistrarHito)", () => {
  it("inserta la fila con las columnas del legacy y deja las demás sin tocar", async () => {
    const res = await alta(EXP, HITO);
    expect(res.statusCode, res.body).toBe(204);
    const filas = await hitos(EXP);
    expect(resumen(filas)).toEqual([
      ["Inicio", "2026-03-05T00:00:00", "2027-03-05T00:00:00", 100],
      ["Recepción", "2026-06-06T00:00:00", null, null],
      ["Entrega parcial", "2026-05-04T00:00:00", "2028-05-04T00:00:00", 1234.5],
    ]);
    expect(filas[2]?.idexpediente).toBe(EXP);
    expect(typeof filas[2]?.idhitoexpediente).toBe("number");
    expect(resumen(await hitos(OTRO))).toEqual([["Del otro", "2026-05-04T00:00:00", null, 7]]);
  });

  it("sin fecha de garantía ni importe guarda NULL; un importe 0 es numérico y se guarda", async () => {
    expect(
      (await alta(EXP, { descripcion: "Solo lo obligatorio", fecha: "2026-07-01" })).statusCode,
    ).toBe(204);
    expect(
      (
        await alta(EXP, {
          descripcion: "Gratuito",
          fecha: "2026-08-01",
          finGarantia: "",
          importe: 0,
        })
      ).statusCode,
    ).toBe(204);
    expect(resumen((await hitos(EXP)).slice(2))).toEqual([
      ["Solo lo obligatorio", "2026-07-01T00:00:00", null, null],
      ["Gratuito", "2026-08-01T00:00:00", null, 0],
    ]);
  });

  it("guarda la descripción sin los espacios del principio y del final, como un cuadro de texto de Access", async () => {
    expect((await alta(EXP, { ...HITO, descripcion: "  con espacios  " })).statusCode).toBe(204);
    expect((await hitos(EXP))[2]?.descripcion).toBe("con espacios");
  });

  it("solo recorta espacios: conserva tabuladores, saltos de línea y otro espacio Unicode", async () => {
    expect(
      (await alta(EXP, { ...HITO, descripcion: " \tlínea 1\r\nlínea 2\u00a0\t " })).statusCode,
    ).toBe(204);
    expect((await hitos(EXP))[2]?.descripcion).toBe("\tlínea 1\r\nlínea 2\u00a0\t");
  });

  it("la longitud máxima se comprueba con la descripción ya recortada", async () => {
    expect((await alta(EXP, { ...HITO, descripcion: ` ${"x".repeat(255)} ` })).statusCode).toBe(
      204,
    );
    expect((await hitos(EXP))[2]?.descripcion).toBe("x".repeat(255));
  });

  it("registra el último cambio de quien guarda, tras confirmar", async () => {
    await alta(EXP, HITO);
    expect(await ultimoCambio()).toEqual([
      {
        idexpediente: EXP,
        fechacambio: "2026-12-14T11:00:00",
        idusuariocambio: TRAMITADORA1_ID.lanzadera,
      },
    ]);
    const { rows } =
      await sql<Fila>`SELECT to_char(fechaultimocambio, 'YYYY-MM-DD"T"HH24:MI:SS') AS fechaultimocambio,
      idusuarioultimocambio
      FROM expedientes_legacy.tbexpedientes WHERE idexpediente = ${EXP}`.execute(bd.db);
    expect(rows).toEqual([
      {
        fechaultimocambio: "2026-12-14T11:00:00",
        idusuarioultimocambio: String(TRAMITADORA1_ID.lanzadera),
      },
    ]);
  });

  it("avisa a E2E una vez, con el hito ya confirmado", async () => {
    await alta(EXP, HITO);
    expect(avisos).toEqual([{ expediente: EXP, hitosVisibles: 3 }]);
  });

  it("si el aviso a E2E falla, no es fatal: lo guardado se mantiene y queda el último cambio", async () => {
    fallaElAviso = true;
    const res = await alta(EXP, HITO);
    expect(res.statusCode, res.body).toBe(204);
    expect(await hitos(EXP)).toHaveLength(3);
    expect(avisos).toHaveLength(1);
    expect(await ultimoCambio()).toHaveLength(1);
  });
});

describe("«upsert» por fecha (RegistrarHito :1790-1823)", () => {
  it("con la misma fecha, borra el hito existente e inserta el nuevo con otro id", async () => {
    const antes = await hitos(EXP);
    const res = await alta(EXP, {
      descripcion: "Inicio corregido",
      fecha: "2026-03-05",
      importe: 250,
      sustituir: await enPantalla(EXP, "2026-03-05"),
    });
    expect(res.statusCode, res.body).toBe(204);
    const despues = await hitos(EXP);
    // Se sustituye entero: la garantía y el importe anteriores no se conservan.
    expect(resumen(despues)).toEqual([
      ["Recepción", "2026-06-06T00:00:00", null, null],
      ["Inicio corregido", "2026-03-05T00:00:00", null, 250],
    ]);
    expect(despues[1]?.idhitoexpediente).not.toBe(antes[0]?.idhitoexpediente);
    expect(avisos).toEqual([{ expediente: EXP, hitosVisibles: 2 }]);
    expect(await ultimoCambio()).toHaveLength(1);
  });

  it("solo sustituye los hitos de ese expediente: el de otro con la misma fecha no se toca", async () => {
    await alta(EXP, { descripcion: "Mismo día", fecha: "2026-05-04" });
    expect(resumen(await hitos(OTRO))).toEqual([["Del otro", "2026-05-04T00:00:00", null, 7]]);
  });

  it("con varios hitos en esa fecha (el legacy los permite) quedan sustituidos por uno solo", async () => {
    await sql`INSERT INTO expedientes_legacy.tbexpedienteshitos (idexpediente, descripcion, fechahito)
      VALUES (${EXP}, 'Repetido 1', '2026-09-09'), (${EXP}, 'Repetido 2', '2026-09-09')`.execute(
      bd.db,
    );
    const sustituir = await enPantalla(EXP, "2026-09-09");
    expect(sustituir).toHaveLength(2);
    const res = await alta(EXP, { descripcion: "Único", fecha: "2026-09-09", sustituir });
    expect(res.statusCode, res.body).toBe(204);
    expect(resumen((await hitos(EXP)).slice(2))).toEqual([
      ["Único", "2026-09-09T00:00:00", null, null],
    ]);
    expect(avisos).toHaveLength(1);
  });

  it("la fecha se compara exacta, como `FechaHito=#d#` de Jet: un hito con hora no se sustituye", async () => {
    await sql`INSERT INTO expedientes_legacy.tbexpedienteshitos (idexpediente, descripcion, fechahito)
      VALUES (${EXP}, 'Con hora', '2026-09-09 10:30:00')`.execute(bd.db);
    await alta(EXP, { descripcion: "A medianoche", fecha: "2026-09-09" });
    expect(resumen((await hitos(EXP)).slice(2))).toEqual([
      ["Con hora", "2026-09-09T10:30:00", null, null],
      ["A medianoche", "2026-09-09T00:00:00", null, null],
    ]);
  });
});

describe("solo se sustituyen los hitos que la persona ha confirmado", () => {
  const DIA = "2026-09-09";
  const NUEVO = { descripcion: "El nuevo", fecha: DIA, importe: 9 };
  const MENSAJE =
    "Los hitos de esa fecha no son los que se han confirmado. Revíselos y vuelva a confirmar.";
  const PANTALLA_ANTIGUA =
    "Esta pantalla está desactualizada y no se ha guardado nada. Recargue la página y vuelva a introducir los cambios.";
  const insertar = (
    descripcion: string | null,
    importe: number | null,
    fecha = DIA,
    fin: string | null = null,
  ) =>
    sql`INSERT INTO expedientes_legacy.tbexpedienteshitos
        (idexpediente, descripcion, fechahito, importe, fechagarantiahito)
      VALUES (${EXP}, ${descripcion}, ${fecha}::timestamp, ${importe}, ${fin}::timestamp)`.execute(
      bd.db,
    );

  /** El 409 no cambia nada, trae los hitos de ahora y, al confirmar esos, el alta se guarda. */
  async function vuelveAPreguntar(sustituir: unknown, mensaje = MENSAJE) {
    const ahora = await enPantalla(EXP, DIA);
    const antes = await instantanea();
    const res = await alta(EXP, { ...NUEVO, sustituir });
    expect(res.statusCode, res.body).toBe(409);
    expect(res.json()).toEqual({ error: mensaje, hitos: ahora });
    expect(await instantanea()).toBe(antes);
    expect(avisos).toEqual([]);

    const otra = await alta(EXP, { ...NUEVO, sustituir: res.json().hitos });
    expect(otra.statusCode, otra.body).toBe(204);
    expect((await enPantalla(EXP, DIA)).map((h) => [h.descripcion, h.importe])).toEqual([
      ["El nuevo", 9],
    ]);
    expect(avisos).toHaveLength(1);
  }

  beforeEach(async () => {
    // Como los deja el Access: la misma descripción dos veces, un importe y un fin de garantía vacíos, otro fin de
    // garantía con hora y otro hito con hora ese día.
    await insertar("Repetido", null);
    await insertar("Repetido", 0.1, DIA, "2027-09-09 10:30:00");
    await insertar("Con hora", 5, `${DIA} 10:30:00`);
  });

  it("sin `sustituir`, como lo manda una pestaña antigua, no se borra nada y se pide recargar", async () => {
    await vuelveAPreguntar(undefined, PANTALLA_ANTIGUA);
    expect(resumen(await hitos(EXP))).toContainEqual(["Con hora", "2026-09-09T10:30:00", null, 5]);
  });

  it("con `sustituir` sin el fin de garantía (versión anterior) no se borra nada y se pide recargar", async () => {
    const vistos = await enPantalla(EXP, DIA);
    const sinFin = vistos.map(({ finGarantia: _, ...resto }) => resto);
    await vuelveAPreguntar(sinFin, PANTALLA_ANTIGUA);
  });

  it("un fin de garantía vacío y otro guardado con hora se confirman como día, sin volver a preguntar", async () => {
    const sustituir = await enPantalla(EXP, DIA);
    expect(sustituir.map((h) => h.finGarantia)).toEqual([null, "2027-09-09"]);
    const res = await alta(EXP, { ...NUEVO, sustituir });
    expect(res.statusCode, res.body).toBe(204);
    expect((await enPantalla(EXP, DIA)).map((h) => h.descripcion)).toEqual(["El nuevo"]);
  });

  it("si aparece un tercero, se vuelve a preguntar con los tres", async () => {
    const vistos = await enPantalla(EXP, DIA);
    await insertar(null, null);
    await vuelveAPreguntar(vistos);
  });

  it.each([
    ["la descripción", sql`descripcion = 'Otra'`],
    ["el importe, que queda vacío", sql`importe = NULL`],
    ["el fin de garantía", sql`fechagarantiahito = '2028-01-01'`],
    ["el fin de garantía, que queda vacío", sql`fechagarantiahito = NULL`],
    ["la fecha: ya no es de ese día", sql`fechahito = '2026-09-10'`],
  ])("si de uno cambia %s, se vuelve a preguntar", async (_que, cambio) => {
    const vistos = await enPantalla(EXP, DIA);
    await sql`UPDATE expedientes_legacy.tbexpedienteshitos SET ${cambio}
      WHERE idhitoexpediente = ${vistos[1]?.id}`.execute(bd.db);
    await vuelveAPreguntar(vistos);
  });

  it("un hito igual pero con otro id no es el confirmado", async () => {
    const [uno, ...resto] = await enPantalla(EXP, DIA);
    await vuelveAPreguntar([{ ...uno, id: 999_999 }, ...resto]);
  });

  it("si han desaparecido todos, se vuelve a preguntar con la lista vacía", async () => {
    const vistos = await enPantalla(EXP, DIA);
    await sql`DELETE FROM expedientes_legacy.tbexpedienteshitos
      WHERE idexpediente = ${EXP} AND fechahito = ${DIA}::timestamp`.execute(bd.db);
    await vuelveAPreguntar(vistos);
  });

  it("un cambio de otra aplicación a medio guardar se espera y después se vuelve a preguntar", async () => {
    const vistos = await enPantalla(EXP, DIA);
    const antes = await hitos(EXP);
    const { respuesta } = await bd.db.transaction().execute(async (trx) => {
      await sql`UPDATE expedientes_legacy.tbexpedienteshitos SET importe = 77
        WHERE idhitoexpediente = ${vistos[0]?.id}`.execute(trx);
      const enCurso = alta(EXP, { ...NUEVO, sustituir: vistos }).then((r) => r);
      // Fuera de `trx`: dentro de una transacción, `pg_stat_activity` no se refresca.
      const esperando = async () =>
        (
          await sql`SELECT 1 FROM pg_stat_activity
            WHERE datname = current_database() AND wait_event_type = 'Lock'
              AND query ILIKE '%DELETE FROM expedientes_legacy.tbexpedienteshitos%'`.execute(bd.db)
        ).rows.length;
      await expect.poll(esperando, { timeout: 5_000 }).toBe(1);
      return { respuesta: enCurso };
    });
    const res = await respuesta;
    expect(res.statusCode, res.body).toBe(409);
    expect(res.json().hitos[0].importe).toBe(77);
    expect(await hitos(EXP)).toHaveLength(antes.length);
    expect(avisos).toEqual([]);
  });
});

describe("baja de un hito por fecha (EliminarHito)", () => {
  it("borra los hitos de esa fecha del expediente, registra el último cambio y avisa", async () => {
    const res = await baja(EXP, "2026-03-05");
    expect(res.statusCode, res.body).toBe(204);
    expect(resumen(await hitos(EXP))).toEqual([["Recepción", "2026-06-06T00:00:00", null, null]]);
    expect(resumen(await hitos(OTRO))).toHaveLength(1);
    expect(await ultimoCambio()).toEqual([
      {
        idexpediente: EXP,
        fechacambio: "2026-12-14T11:00:00",
        idusuariocambio: TRAMITADORA1_ID.lanzadera,
      },
    ]);
    expect(avisos).toEqual([{ expediente: EXP, hitosVisibles: 1 }]);
  });

  it("borra todos los hitos de la fecha (`DELETE … WHERE FechaHito=#d#`)", async () => {
    await sql`INSERT INTO expedientes_legacy.tbexpedienteshitos (idexpediente, descripcion, fechahito)
      VALUES (${EXP}, 'Repetido 1', '2026-09-09'), (${EXP}, 'Repetido 2', '2026-09-09')`.execute(
      bd.db,
    );
    expect((await baja(EXP, "2026-09-09")).statusCode).toBe(204);
    expect(await hitos(EXP)).toHaveLength(2);
  });

  it("sin ningún hito en esa fecha no falla y, como el legacy, registra el último cambio y avisa", async () => {
    const res = await baja(EXP, "2030-01-01");
    expect(res.statusCode, res.body).toBe(204);
    expect(await hitos(EXP)).toHaveLength(2);
    expect(await ultimoCambio()).toHaveLength(1);
    expect(avisos).toEqual([{ expediente: EXP, hitosVisibles: 2 }]);
  });

  describe("un hito con hora en FechaHito", () => {
    beforeEach(async () => {
      await sql`INSERT INTO expedientes_legacy.tbexpedienteshitos (idexpediente, descripcion, fechahito)
        VALUES (${EXP}, 'Con hora', '2026-09-09 10:30:00'), (${EXP}, 'A medianoche', '2026-09-09')`.execute(
        bd.db,
      );
    });

    it("se borra por su valor exacto y solo ese", async () => {
      const res = await baja(EXP, "2026-09-09T10:30:00");
      expect(res.statusCode, res.body).toBe(204);
      expect(resumen((await hitos(EXP)).slice(2))).toEqual([
        ["A medianoche", "2026-09-09T00:00:00", null, null],
      ]);
      expect(avisos).toEqual([{ expediente: EXP, hitosVisibles: 3 }]);
      expect(await ultimoCambio()).toHaveLength(1);
    });

    it("el día sin hora es la medianoche (como el legacy) y deja el de las 10:30", async () => {
      expect((await baja(EXP, "2026-09-09")).statusCode).toBe(204);
      expect(resumen((await hitos(EXP)).slice(2))).toEqual([
        ["Con hora", "2026-09-09T10:30:00", null, null],
      ]);
    });

    it("la ficha lista el valor exacto de cada hito", async () => {
      const res = await app.inject({
        method: "GET",
        url: `/api/expedientes/${EXP}`,
        headers: cookie,
      });
      const { hitos: lista } = res.json() as Ficha;
      expect(lista.map((h) => [h.descripcion, h.fecha, h.instante])).toEqual(
        [
          ["Inicio", "2026-03-05", "2026-03-05T00:00:00"],
          ["Recepción", "2026-06-06", "2026-06-06T00:00:00"],
          ["Con hora", "2026-09-09", "2026-09-09T10:30:00"],
          ["A medianoche", "2026-09-09", "2026-09-09T00:00:00"],
        ].sort((a, b) => String(a[2]).localeCompare(String(b[2]))),
      );
    });
  });

  it("si el aviso a E2E falla, no es fatal", async () => {
    fallaElAviso = true;
    expect((await baja(EXP, "2026-03-05")).statusCode).toBe(204);
    expect(await hitos(EXP)).toHaveLength(1);
    expect(await ultimoCambio()).toHaveLength(1);
  });
});

describe("validaciones: mensajes literales del legacy y nada cambia al rechazar", () => {
  const FECHA_OBLIGATORIA = "La fecha del hito es obligatoria";
  const DESCRIPCION_OBLIGATORIA = "La Descripción del hito es obligatoria";

  for (const [nombre, fecha] of [
    ["ausente", undefined],
    ["null", null],
    ["vacía", ""],
    ["que no es una fecha", "mañana"],
    ["imposible", "2026-02-30"],
  ] as const) {
    it(`fecha ${nombre}: 409 «${FECHA_OBLIGATORIA}»`, async () => {
      await rechaza(() => alta(EXP, { ...HITO, fecha }), 409, FECHA_OBLIGATORIA);
    });
  }

  for (const [nombre, descripcion] of [
    ["ausente", undefined],
    ["null", null],
    ["vacía", ""],
    ["solo espacios", "   "],
  ] as const) {
    it(`descripción ${nombre}: 409 «${DESCRIPCION_OBLIGATORIA}»`, async () => {
      await rechaza(() => alta(EXP, { ...HITO, descripcion }), 409, DESCRIPCION_OBLIGATORIA);
    });
  }

  it("sin descripción ni fecha, el formulario avisa primero de la fecha (Form_FormExpedienteHitos.cls:21-24)", async () => {
    await rechaza(() => alta(EXP, {}), 409, FECHA_OBLIGATORIA);
  });

  it("una descripción de más de 255 caracteres (varchar(255)): 400 y no cambia nada", async () => {
    await rechaza(
      () => alta(EXP, { ...HITO, descripcion: "x".repeat(256) }),
      400,
      "La descripción del hito no puede superar los 255 caracteres.",
    );
    expect((await alta(EXP, { ...HITO, descripcion: "x".repeat(200) })).statusCode).toBe(204);
  });

  it("una fecha de fin de garantía que no es fecha: 400 y no cambia nada", async () => {
    await rechaza(
      () => alta(EXP, { ...HITO, finGarantia: "2026-13-01" }),
      400,
      "La fecha de fin de garantía del hito no es válida.",
    );
  });

  it("un importe que no es un número o una clave desconocida: 400 y no cambia nada", async () => {
    await rechaza(() => alta(EXP, { ...HITO, importe: "mucho" }), 400, /importe/);
    await rechaza(() => alta(EXP, { ...HITO, otra: 1 }), 400, /^Parámetros no válidos/);
  });

  it("un identificador no numérico o fuera de rango: 400", async () => {
    for (const id of ["abc", "-1", "99999999999"]) {
      expect((await alta(id, HITO)).statusCode, id).toBe(400);
      expect((await baja(id, "2026-03-05")).statusCode, id).toBe(400);
    }
  });

  it("un expediente que no existe: 404 y no cambia nada", async () => {
    await rechaza(() => alta(9999999, HITO), 404, "Expediente no encontrado.");
    await rechaza(() => baja(9999999, "2026-03-05"), 404, "Expediente no encontrado.");
  });

  it("la baja con un valor que no es una fecha ni una fecha con hora válida: 400 y no cambia nada", async () => {
    for (const valor of [
      "2026-09-09T25:00:00",
      "2026-09-09T10:30",
      "2026-09-09 10:30:00",
      "0050-01-01",
    ]) {
      await rechaza(() => baja(EXP, valor), 400, "La fecha del hito no es válida.");
    }
  });

  it("una fecha de fin de garantía anterior al año 100 (fuera del rango de Access): 400 y no cambia nada", async () => {
    await rechaza(
      () => alta(EXP, { ...HITO, finGarantia: "0050-01-01" }),
      400,
      "La fecha de fin de garantía del hito no es válida.",
    );
  });

  it("la baja con una fecha que no existe: 400 y no cambia nada", async () => {
    await rechaza(() => baja(EXP, "2026-02-30"), 400, "La fecha del hito no es válida.");
    await rechaza(() => baja(EXP, "ayer"), 400, "La fecha del hito no es válida.");
  });
});

describe("concurrencia", () => {
  it("de tres altas simultáneas en la misma fecha se guarda una y las otras preguntan antes de sustituirla", async () => {
    const respuestas = await Promise.all(
      ["Uno", "Dos", "Tres"].map((descripcion) => alta(EXP, { descripcion, fecha: "2026-10-10" })),
    );
    expect(respuestas.map((r) => r.statusCode).sort()).toEqual([204, 409, 409]);
    const ese = (await hitos(EXP)).filter((h) => h.fechahito === "2026-10-10T00:00:00");
    expect(ese).toHaveLength(1);
    expect(["Uno", "Dos", "Tres"]).toContain(ese[0]?.descripcion);
  });
});

describe("muchos hitos y longitud de descripción", () => {
  const descripcion = (i: number) => `Hito de control ${i}`.padEnd(21, ".");
  const fechaDe = (i: number) => `2026-0${i}-10`;

  it("nueve altas seguidas: todas dan 204 y existen las nueve filas", async () => {
    for (let i = 1; i <= 9; i++) {
      const res = await alta(SIN_CACHE, { descripcion: descripcion(i), fecha: fechaDe(i) });
      expect(res.statusCode, `alta ${i}: ${res.body}`).toBe(204);
    }
    expect((await hitos(SIN_CACHE)).map((h) => h.descripcion)).toEqual(
      [1, 2, 3, 4, 5, 6, 7, 8, 9].map(descripcion),
    );
    expect(avisos).toHaveLength(9);
  });

  it("con nueve hitos ya guardados, borrar uno da 204 y lo borra", async () => {
    for (let i = 1; i <= 9; i++) {
      await sql`INSERT INTO expedientes_legacy.tbexpedienteshitos (idexpediente, descripcion, fechahito)
        VALUES (${SIN_CACHE}, ${descripcion(i)}, ${fechaDe(i)})`.execute(bd.db);
    }
    const res = await baja(SIN_CACHE, fechaDe(5));
    expect(res.statusCode, res.body).toBe(204);
    expect((await hitos(SIN_CACHE)).map((h) => h.descripcion)).toEqual(
      [1, 2, 3, 4, 6, 7, 8, 9].map(descripcion),
    );
    expect(avisos).toEqual([{ expediente: SIN_CACHE, hitosVisibles: 8 }]);
  });

  it("una descripción de 255 caracteres se guarda; con 256, 400", async () => {
    const res = await alta(SIN_CACHE, { descripcion: "x".repeat(255), fecha: "2026-05-04" });
    expect(res.statusCode, res.body).toBe(204);
    expect((await hitos(SIN_CACHE)).map((h) => h.descripcion)).toEqual(["x".repeat(255)]);
    const antes = await instantanea();
    const rechazada = await alta(SIN_CACHE, { descripcion: "x".repeat(256), fecha: "2026-06-04" });
    expect(rechazada.statusCode).toBe(400);
    expect(rechazada.json().error).toBe(
      "La descripción del hito no puede superar los 255 caracteres.",
    );
    expect(await instantanea()).toBe(antes);
    expect(avisos).toHaveLength(1);
  });
});

describe("permisos y suplantación", () => {
  it("sin sesión: 401", async () => {
    const headers = { "sec-fetch-site": "same-origin" };
    expect(
      (await app.inject({ method: "POST", url: urlHitos(EXP), headers, payload: HITO })).statusCode,
    ).toBe(401);
    expect(
      (await app.inject({ method: "DELETE", url: `${urlHitos(EXP)}/2026-03-05`, headers }))
        .statusCode,
    ).toBe(401);
  });

  it("un perfil Consulta (permiso Técnico) recibe 403 y no cambia nada", async () => {
    const headers = await sesionDe(app, CONSULTA);
    await rechaza(() => alta(EXP, HITO, headers), 403, /Solo las personas tramitadoras/);
    await rechaza(() => baja(EXP, "2026-03-05", headers), 403, /Solo las personas tramitadoras/);
  });

  it("un perfil Consulta que añade a un expediente que no existe recibe 403, no 404", async () => {
    const headers = await sesionDe(app, CONSULTA);
    await rechaza(() => alta(9999999, HITO, headers), 403, /Solo las personas tramitadoras/);
  });

  it("una cuenta con perfil Responsable (permiso Tramitador) también puede", async () => {
    const headers = await sesionDe(app, ADMIN1);
    expect((await alta(EXP, HITO, headers)).statusCode).toBe(204);
    expect((await baja(EXP, "2026-03-05", headers)).statusCode).toBe(204);
  });

  async function suplantar(modo: "ver" | "actuar") {
    const headers = await sesionDe(app, ADMIN1);
    const inicio = await app.inject({
      method: "POST",
      url: "/api/suplantacion",
      headers,
      payload: { sujetoId: TRAMITADORA1_ID.id, motivo: "Revisar una ficha", minutos: 30 },
    });
    expect(inicio.statusCode, inicio.body).toBe(201);
    if (modo === "actuar") {
      const a = await app.inject({
        method: "POST",
        url: "/api/suplantacion/actuar",
        headers,
        payload: { motivo: "Corregir una ficha" },
      });
      expect(a.statusCode, a.body).toBe(200);
    }
    return headers;
  }

  it("«Ver como» no escribe: 403 de solo lectura y no cambia nada", async () => {
    const headers = await suplantar("ver");
    await rechaza(() => alta(EXP, HITO, headers), 403, /^Solo lectura/);
    await rechaza(() => baja(EXP, "2026-03-05", headers), 403, /^Solo lectura/);
  });

  it("«Actuar como» sin confirmar da 428; confirmando, escribe y registra al sujeto", async () => {
    const headers = await suplantar("actuar");
    await rechaza(() => alta(EXP, HITO, headers), 428, /./);
    await rechaza(() => baja(EXP, "2026-03-05", headers), 428, /./);
    const confirmado = { ...headers, "x-confirmar-actuar": "1" };
    expect((await alta(EXP, HITO, confirmado)).statusCode).toBe(204);
    expect(await ultimoCambio()).toEqual([
      {
        idexpediente: EXP,
        fechacambio: "2026-12-14T11:00:00",
        idusuariocambio: TRAMITADORA1_ID.lanzadera,
      },
    ]);
    expect((await baja(EXP, "2026-03-05", confirmado)).statusCode).toBe(204);
  });

  it("«Actuar como»: TbExpedientes registra el id de Lanzadera del sujeto, no el de quien actúa", async () => {
    const headers = { ...(await suplantar("actuar")), "x-confirmar-actuar": "1" };
    expect((await alta(EXP, HITO, headers)).statusCode).toBe(204);
    const { rows } = await sql<Fila>`SELECT idusuarioultimocambio
      FROM expedientes_legacy.tbexpedientes WHERE idexpediente = ${EXP}`.execute(bd.db);
    expect(rows).toEqual([{ idusuarioultimocambio: String(TRAMITADORA1_ID.lanzadera) }]);
    expect(TRAMITADORA1_ID.lanzadera).not.toBe(ADMIN1_ID.lanzadera);
  });

  it("sin id de Lanzadera guarda igual y no registra el último cambio", async () => {
    await sql`UPDATE expedientes.usuarios SET id_lanzadera = NULL WHERE id = ${TRAMITADORA1_ID.id}`.execute(
      bd.db,
    );
    try {
      const res = await alta(EXP, HITO, await sesionDe(app, TRAMITADORA));
      expect(res.statusCode, res.body).toBe(204);
      expect(await ultimoCambio()).toEqual([]);
      expect(await hitos(EXP)).toHaveLength(3);
    } finally {
      await sql`UPDATE expedientes.usuarios SET id_lanzadera = ${TRAMITADORA1_ID.lanzadera} WHERE id = ${TRAMITADORA1_ID.id}`.execute(
        bd.db,
      );
    }
  });
});

describe("lo que ya existía sigue igual", () => {
  it("GET /api/expedientes/:id devuelve los hitos con el alta y la baja, ordenados por fecha", async () => {
    await alta(EXP, HITO);
    await baja(EXP, "2026-03-05");
    const res = await app.inject({
      method: "GET",
      url: `/api/expedientes/${EXP}`,
      headers: cookie,
    });
    expect(res.statusCode, res.body).toBe(200);
    const ficha: Ficha = res.json();
    expect(ficha.hitos.map((h) => [h.descripcion, h.fecha, h.finGarantia, h.importe])).toEqual([
      ["Entrega parcial", "2026-05-04", "2028-05-04", 1234.5],
      ["Recepción", "2026-06-06", null, null],
    ]);
  });
});
