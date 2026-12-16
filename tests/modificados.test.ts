import type { FastifyInstance } from "fastify";
import { sql } from "kysely";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { buildApp } from "../src/server/app.js";
import { sembrarUsuarios } from "../src/server/identidad/provisional/seed-usuarios.js";
import type { PuertoAvisoCambioE2E } from "../src/server/notificar-e2e.js";
import type { Ficha } from "../src/shared/ficha.js";
import {
  CONSULTA,
  limpiarEstado,
  MARTA,
  SESSION_SECRET,
  sesionDe,
  TRAMITADORA,
} from "./helpers.js";
import { type BdTemporal, crearBd } from "./pg.js";

/*
 * Alta, edición y baja de modificados desde la ficha (Form_FormExpedienteModificados.cls y
 * Form_FormModificado.cls; ExpedienteOperaciones.RegistrarModificado :1877-1960 y EliminarModificado
 * :1962-1990; ExpedienteModificadoOperaciones.Registrar :16-98): mensajes literales, alta con búsqueda
 * por número, edición por id con sus comprobaciones, baja por id, último cambio y aviso a E2E tras
 * confirmar. Ninguna de las operaciones toca la caché TbExpedientesConEntidades. Cada valor esperado
 * está escrito a mano.
 */

let bd: BdTemporal;
let app: FastifyInstance;
let cookie: { cookie: string };
/** Lo que el puerto de aviso a E2E ha recibido y cuántos modificados del expediente se veían entonces. */
let avisos: { expediente: number; modificadosVisibles: number }[];
let fallaElAviso = false;

const CARLA = { id: 0, lanzadera: 0 };
const MARTA_ID = { id: 0, lanzadera: 0 };

const EXP = 9511;
const OTRO = 9512;
const IDS = [EXP, OTRO] as const;

const urlMod = (id: number | string) => `/api/expedientes/${id}/modificados`;
const alta = (id: number | string, cuerpo: unknown, headers: Record<string, string> = cookie) =>
  app.inject({ method: "POST", url: urlMod(id), headers, payload: cuerpo as object });
const edita = (
  id: number | string,
  idm: number | string,
  cuerpo: unknown,
  headers: Record<string, string> = cookie,
) => app.inject({ method: "PUT", url: `${urlMod(id)}/${idm}`, headers, payload: cuerpo as object });
const baja = (
  id: number | string,
  idm: number | string,
  headers: Record<string, string> = cookie,
) => app.inject({ method: "DELETE", url: `${urlMod(id)}/${idm}`, headers });

const NUEVO = {
  numero: "3",
  descripcion: "Ampliación de plazo",
  firma: "2026-05-04",
  fin: "2027-05-04",
};

beforeAll(async () => {
  bd = await crearBd();
  await sembrarUsuarios(bd.db);
  const usuarios = await sql<{ id: number; email: string; lanzadera: number }>`
    SELECT id, email, id_lanzadera AS lanzadera FROM expedientes.usuarios
    WHERE email IN (${TRAMITADORA}, ${MARTA})`.execute(bd.db);
  for (const u of usuarios.rows) {
    const destino = u.email === TRAMITADORA ? CARLA : MARTA_ID;
    destino.id = u.id;
    destino.lanzadera = u.lanzadera;
  }
});
afterAll(async () => {
  await bd.cerrar();
});

/** Los ids de los modificados sembrados, por descripción. */
const ids: Record<string, number> = {};

async function sembrarExpedientes() {
  for (const t of ["tbexpedientesmodificados", "tbexpedientesconentidades"]) {
    await sql`DELETE FROM ${sql.table(`expedientes_legacy.${t}`)} WHERE idexpediente = ANY(${[...IDS]}::int[])`.execute(
      bd.db,
    );
  }
  await sql`DELETE FROM expedientes_legacy.tbultimocambio`.execute(bd.db);
  await sql`DELETE FROM expedientes_legacy.tbexpedientes WHERE idexpediente = ANY(${[...IDS]}::int[])`.execute(
    bd.db,
  );
  for (const [id, titulo] of [
    [EXP, "Con modificados"],
    [OTRO, "Otro"],
  ] as const) {
    await sql`INSERT INTO expedientes_legacy.tbexpedientes
      (idexpediente, titulo, codexp, fechacreacion, idusuariocreacion)
      VALUES (${id}, ${titulo}, ${`MOD/${id}`}, '2025-01-01 08:00:00', '1')`.execute(bd.db);
  }
  const { rows } = await sql<{ id: number; descripcion: string }>`
    INSERT INTO expedientes_legacy.tbexpedientesmodificados
      (idexpediente, nmodificado, fechafirmamodificado, fechafinmodificado, descripcion)
    VALUES (${EXP}, '1', '2026-01-10 08:30:00', '2026-12-31', 'Primero'),
           (${EXP}, '2', '2026-02-20', NULL, 'Segundo'),
           (${EXP}, '4', NULL, NULL, 'Cuarto'),
           (${OTRO}, '1', '2026-01-10', NULL, 'Del otro'),
           (${OTRO}, '3', NULL, NULL, 'Ampliación de plazo')
    RETURNING idexpedientemodificado AS id, descripcion`.execute(bd.db);
  for (const r of rows) ids[r.descripcion] = r.id;
  // La caché de EXP está desfasada a propósito: este módulo no debe recalcularla.
  await sql`INSERT INTO expedientes_legacy.tbexpedientesconentidades
      (idexpediente, cadenahitos, cadenacomerciales)
    VALUES (${EXP}, 'desfasada', 'desfasada')`.execute(bd.db);
}

beforeEach(async () => {
  await limpiarEstado(bd.db);
  await sembrarExpedientes();
  avisos = [];
  fallaElAviso = false;
  await sembrarUsuarios(bd.db);
  const aviso: PuertoAvisoCambioE2E = {
    async avisar(solicitud) {
      const { rows } = await sql<{ n: string }>`SELECT count(*) AS n
        FROM expedientes_legacy.tbexpedientesmodificados
        WHERE idexpediente = ${solicitud.expediente}`.execute(bd.db);
      avisos.push({ expediente: solicitud.expediente, modificadosVisibles: Number(rows[0]?.n) });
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
const modificados = async (id: number): Promise<Fila[]> =>
  (
    await sql<{
      f: Fila;
    }>`SELECT to_jsonb(m) AS f FROM expedientes_legacy.tbexpedientesmodificados m
      WHERE idexpediente = ${id} ORDER BY idexpedientemodificado`.execute(bd.db)
  ).rows.map((r) => r.f);
/** Lo que importa de cada modificado, sin el id. */
const resumen = (filas: Fila[]) =>
  filas.map((m) => [m.nmodificado, m.descripcion, m.fechafirmamodificado, m.fechafinmodificado]);
const cache = async (id: number) =>
  (
    await sql<Fila>`SELECT * FROM expedientes_legacy.tbexpedientesconentidades
      WHERE idexpediente = ${id}`.execute(bd.db)
  ).rows[0];
const ultimoCambio = async () =>
  (
    await sql<Fila>`SELECT idexpediente, to_char(fechacambio, 'YYYY-MM-DD"T"HH24:MI:SS') AS fechacambio,
        idusuariocambio FROM expedientes_legacy.tbultimocambio ORDER BY id`.execute(bd.db)
  ).rows;
const efectoCarla = () => [
  { idexpediente: EXP, fechacambio: "2026-12-14T11:00:00", idusuariocambio: CARLA.lanzadera },
];

/** Todo lo que/ las operaciones pueden tocar, para comprobar que un rechazo no cambia nada. */
async function instantanea() {
  const e = await sql`SELECT * FROM expedientes_legacy.tbexpedientes
    WHERE idexpediente = ANY(${[...IDS]}::int[]) ORDER BY idexpediente`.execute(bd.db);
  const m = await sql`SELECT * FROM expedientes_legacy.tbexpedientesmodificados
    ORDER BY idexpedientemodificado`.execute(bd.db);
  const c = await sql`SELECT * FROM expedientes_legacy.tbexpedientesconentidades
    WHERE idexpediente = ANY(${[...IDS]}::int[]) ORDER BY idexpediente`.execute(bd.db);
  const u = await sql`SELECT * FROM expedientes_legacy.tbultimocambio ORDER BY id`.execute(bd.db);
  return JSON.stringify([e.rows, m.rows, c.rows, u.rows]);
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

describe("alta de un modificado (RegistrarModificado, número nuevo)", () => {
  it("inserta la fila con las columnas del legacy y deja las demás sin tocar", async () => {
    const res = await alta(EXP, NUEVO);
    expect(res.statusCode, res.body).toBe(204);
    const filas = await modificados(EXP);
    expect(resumen(filas)).toEqual([
      ["1", "Primero", "2026-01-10T08:30:00", "2026-12-31T00:00:00"],
      ["2", "Segundo", "2026-02-20T00:00:00", null],
      ["4", "Cuarto", null, null],
      ["3", "Ampliación de plazo", "2026-05-04T00:00:00", "2027-05-04T00:00:00"],
    ]);
    expect(filas[3]?.idexpediente).toBe(EXP);
    expect(typeof filas[3]?.idexpedientemodificado).toBe("number");
    expect(resumen(await modificados(OTRO))).toEqual([
      ["1", "Del otro", "2026-01-10T00:00:00", null],
      ["3", "Ampliación de plazo", null, null],
    ]);
  });

  it("sin fechas guarda NULL (`IsDate` falso) y la descripción recortada, como un cuadro de texto de Access", async () => {
    expect(
      (await alta(EXP, { numero: "5", descripcion: "  con espacios  ", firma: "", fin: null }))
        .statusCode,
    ).toBe(204);
    expect((await alta(EXP, { numero: "6", descripcion: "Solo lo obligatorio" })).statusCode).toBe(
      204,
    );
    expect(resumen((await modificados(EXP)).slice(3))).toEqual([
      ["5", "con espacios", null, null],
      ["6", "Solo lo obligatorio", null, null],
    ]);
  });

  it("el número con espacios alrededor se guarda recortado (R3-002)", async () => {
    expect(
      (await alta(EXP, { numero: " 5 ", descripcion: "Con número", firma: "" })).statusCode,
    ).toBe(204);
    expect(resumen((await modificados(EXP)).slice(3))).toEqual([["5", "Con número", null, null]]);
  });

  it("la búsqueda de número repetido usa el número recortado: actualiza la fila existente (R3-002)", async () => {
    const antes = await modificados(EXP);
    const res = await alta(EXP, { numero: " 2 ", descripcion: "Segundo corregido", firma: "" });
    expect(res.statusCode, res.body).toBe(204);
    const despues = await modificados(EXP);
    expect(despues).toHaveLength(antes.length);
    expect(resumen(despues.filter((m) => m.idexpedientemodificado === ids.Segundo))).toEqual([
      ["2", "Segundo corregido", null, null],
    ]);
  });

  it("solo recorta espacios: conserva tabuladores, saltos de línea y otro espacio Unicode (R3-001)", async () => {
    expect(
      (await alta(EXP, { numero: "9", descripcion: " \t\u00a0línea 1\r\nlínea 2\u00a0\t " }))
        .statusCode,
    ).toBe(204);
    expect((await modificados(EXP))[3]?.descripcion).toBe("\t\u00a0línea 1\r\nlínea 2\u00a0\t");
  });

  it("una descripción solo de espacios Unicode no se rechaza (solo se recorta U+0020)", async () => {
    expect((await alta(EXP, { numero: "9", descripcion: "\u00a0" })).statusCode).toBe(204);
    expect((await modificados(EXP))[3]?.descripcion).toBe("\u00a0");
  });

  it("el número se guarda tal cual, con la coma o el punto decimal que se escriba (`IsNumeric`)", async () => {
    await alta(EXP, { numero: "7,5", descripcion: "Coma" });
    await alta(EXP, { numero: "8.5", descripcion: "Punto" });
    expect((await modificados(EXP)).slice(3).map((m) => m.nmodificado)).toEqual(["7,5", "8.5"]);
  });

  it("registra el último cambio de quien guarda, tras confirmar, y no toca la caché de entidades", async () => {
    const antes = await cache(EXP);
    await alta(EXP, NUEVO);
    expect(await ultimoCambio()).toEqual(efectoCarla());
    const { rows } =
      await sql<Fila>`SELECT to_char(fechaultimocambio, 'YYYY-MM-DD"T"HH24:MI:SS') AS fechaultimocambio,
      idusuarioultimocambio
      FROM expedientes_legacy.tbexpedientes WHERE idexpediente = ${EXP}`.execute(bd.db);
    expect(rows).toEqual([
      {
        fechaultimocambio: "2026-12-14T11:00:00",
        idusuarioultimocambio: String(CARLA.lanzadera),
      },
    ]);
    expect(await cache(EXP)).toEqual(antes);
    expect((await cache(EXP))?.cadenahitos).toBe("desfasada");
    expect(await cache(OTRO)).toBeUndefined();
  });

  it("avisa a E2E una vez, con el modificado ya confirmado", async () => {
    await alta(EXP, NUEVO);
    expect(avisos).toEqual([{ expediente: EXP, modificadosVisibles: 4 }]);
  });

  it("si el aviso a E2E falla, no es fatal: lo guardado se mantiene y queda el último cambio", async () => {
    fallaElAviso = true;
    const res = await alta(EXP, NUEVO);
    expect(res.statusCode, res.body).toBe(204);
    expect(await modificados(EXP)).toHaveLength(4);
    expect(avisos).toHaveLength(1);
    expect(await ultimoCambio()).toHaveLength(1);
  });
});

describe("alta con un número que ya existe: edita esa fila (RegistrarModificado :1902-1943)", () => {
  it("sustituye descripción y fechas en la misma fila, sin crear otra", async () => {
    const antes = await modificados(EXP);
    const res = await alta(EXP, {
      numero: "2",
      descripcion: "Segundo corregido",
      firma: "2026-03-01",
    });
    expect(res.statusCode, res.body).toBe(204);
    const despues = await modificados(EXP);
    expect(despues).toHaveLength(3);
    expect(despues[1]?.idexpedientemodificado).toBe(antes[1]?.idexpedientemodificado);
    // Las fechas que no llegan se borran, como hace el legacy al asignar Null.
    expect(resumen(despues)).toEqual([
      ["1", "Primero", "2026-01-10T08:30:00", "2026-12-31T00:00:00"],
      ["2", "Segundo corregido", "2026-03-01T00:00:00", null],
      ["4", "Cuarto", null, null],
    ]);
    expect(avisos).toEqual([{ expediente: EXP, modificadosVisibles: 3 }]);
    expect(await ultimoCambio()).toEqual(efectoCarla());
  });

  it("no hace ninguna de las comprobaciones de la edición: admite repetir una descripción", async () => {
    const res = await alta(EXP, { numero: "2", descripcion: "Primero" });
    expect(res.statusCode, res.body).toBe(204);
    expect(resumen(await modificados(EXP)).slice(0, 2)).toEqual([
      ["1", "Primero", "2026-01-10T08:30:00", "2026-12-31T00:00:00"],
      ["2", "Primero", null, null],
    ]);
  });

  it("solo busca en ese expediente: el mismo número en otro no se toca", async () => {
    await alta(EXP, { numero: "3", descripcion: "Mismo número, otro expediente" });
    expect(resumen(await modificados(OTRO))[1]).toEqual(["3", "Ampliación de plazo", null, null]);
    expect(await modificados(EXP)).toHaveLength(4);
  });

  it("con varios del mismo número (el legacy lo permite) edita el primero", async () => {
    await sql`INSERT INTO expedientes_legacy.tbexpedientesmodificados
      (idexpediente, nmodificado, descripcion) VALUES (${EXP}, '2', 'Repetido')`.execute(bd.db);
    expect((await alta(EXP, { numero: "2", descripcion: "Nuevo" })).statusCode).toBe(204);
    expect((await modificados(EXP)).map((m) => m.descripcion)).toEqual([
      "Primero",
      "Nuevo",
      "Cuarto",
      "Repetido",
    ]);
  });

  it("tres altas simultáneas con el mismo número dejan exactamente una fila", async () => {
    const respuestas = await Promise.all(
      ["Uno", "Dos", "Tres"].map((descripcion) => alta(EXP, { numero: "9", descripcion })),
    );
    expect(respuestas.map((r) => r.statusCode)).toEqual([204, 204, 204]);
    const esa = (await modificados(EXP)).filter((m) => m.nmodificado === "9");
    expect(esa).toHaveLength(1);
    expect(["Uno", "Dos", "Tres"]).toContain(esa[0]?.descripcion);
  });
});

describe("edición de un modificado (ExpedienteModificadoOperaciones.Registrar)", () => {
  it("cambia los cuatro campos de esa fila y de ninguna otra", async () => {
    const res = await edita(EXP, ids.Segundo as number, {
      numero: "20",
      descripcion: "Segundo ampliado",
      firma: "2026-03-01",
      fin: "2027-03-01",
    });
    expect(res.statusCode, res.body).toBe(204);
    const filas = await modificados(EXP);
    expect(filas[1]?.idexpedientemodificado).toBe(ids.Segundo);
    expect(resumen(filas)).toEqual([
      ["1", "Primero", "2026-01-10T08:30:00", "2026-12-31T00:00:00"],
      ["20", "Segundo ampliado", "2026-03-01T00:00:00", "2027-03-01T00:00:00"],
      ["4", "Cuarto", null, null],
    ]);
    expect(resumen(await modificados(OTRO))).toHaveLength(2);
  });

  it("registra el último cambio y avisa a E2E (el legacy se olvida del aviso), sin tocar la caché", async () => {
    const antes = await cache(EXP);
    await edita(EXP, ids.Segundo as number, {
      numero: "2",
      descripcion: "Otra",
      firma: "2026-02-20",
    });
    expect(await ultimoCambio()).toEqual(efectoCarla());
    expect(avisos).toEqual([{ expediente: EXP, modificadosVisibles: 3 }]);
    expect(await cache(EXP)).toEqual(antes);
  });

  it("si el aviso a E2E falla, no es fatal", async () => {
    fallaElAviso = true;
    const res = await edita(EXP, ids.Segundo as number, { numero: "2", descripcion: "Otra" });
    expect(res.statusCode, res.body).toBe(204);
    expect((await modificados(EXP))[1]?.descripcion).toBe("Otra");
    expect(await ultimoCambio()).toHaveLength(1);
  });

  it("vaciar una fecha la deja en NULL", async () => {
    const res = await edita(EXP, ids.Primero as number, {
      numero: "1",
      descripcion: "Primero",
      firma: "",
      fin: null,
    });
    expect(res.statusCode, res.body).toBe(204);
    expect(resumen(await modificados(EXP))[0]).toEqual(["1", "Primero", null, null]);
  });

  it("una fecha que no cambia de día conserva la hora guardada", async () => {
    const res = await edita(EXP, ids.Primero as number, {
      numero: "1",
      descripcion: "Primero con otra descripción",
      firma: "2026-01-10",
      fin: "2026-12-31",
    });
    expect(res.statusCode, res.body).toBe(204);
    expect(resumen(await modificados(EXP))[0]).toEqual([
      "1",
      "Primero con otra descripción",
      "2026-01-10T08:30:00",
      "2026-12-31T00:00:00",
    ]);
  });

  it("una descripción con comilla simple se guarda y se compara sin romper (el legacy falla)", async () => {
    expect(
      (await edita(EXP, ids.Segundo as number, { numero: "2", descripcion: "Plazo d'entrega" }))
        .statusCode,
    ).toBe(204);
    expect(
      (await edita(EXP, ids.Cuarto as number, { numero: "4", descripcion: "Plazo d'entrega 2" }))
        .statusCode,
    ).toBe(204);
  });

  it("un modificado que no existe o es de otro expediente: 404 «No se ha podido encontrar el Modificado registrado»", async () => {
    const cuerpo = { numero: "9", descripcion: "No existe" };
    await rechaza(
      () => edita(EXP, 99999999, cuerpo),
      404,
      "No se ha podido encontrar el Modificado registrado",
    );
    await rechaza(
      () => edita(EXP, ids["Del otro"] as number, cuerpo),
      404,
      "No se ha podido encontrar el Modificado registrado",
    );
  });

  it("un expediente que no existe: 404 «Expediente no encontrado.»", async () => {
    await rechaza(
      () => edita(9999999, ids.Segundo as number, { numero: "2", descripcion: "x" }),
      404,
      "Expediente no encontrado.",
    );
  });

  describe("comprobaciones, en el orden del legacy, con su mensaje literal", () => {
    const SEGUNDO = { numero: "2", descripcion: "Segundo", firma: "2026-02-20", fin: "" };

    it("sin ningún cambio: 409 «No hay cambios que guardar» (Form_FormModificado.cls:59)", async () => {
      await rechaza(
        () => edita(EXP, ids.Segundo as number, SEGUNDO),
        409,
        "No hay cambios que guardar",
      );
    });

    it("«sin cambios» se decide antes que la obligatoriedad y compara sin distinguir mayúsculas (`Option Compare Database`)", async () => {
      await rechaza(
        () => edita(EXP, ids.Segundo as number, { ...SEGUNDO, descripcion: "SEGUNDO" }),
        409,
        "No hay cambios que guardar",
      );
    });

    for (const [nombre, descripcion] of [
      ["vacía", ""],
      ["solo espacios (Access la deja en Null)", "   "],
      ["ausente", undefined],
      ["null", null],
    ] as const) {
      it(`descripción ${nombre}: 409 «La Descripción es obligatoria»`, async () => {
        await rechaza(
          () => edita(EXP, ids.Segundo as number, { ...SEGUNDO, descripcion }),
          409,
          "La Descripción es obligatoria",
        );
      });
    }

    for (const [nombre, numero] of [
      ["vacío", ""],
      ["ausente", undefined],
      ["no numérico", "dos"],
    ] as const) {
      it(`número ${nombre}: 409 «Se ha de indicar el número de modificado»`, async () => {
        await rechaza(
          () => edita(EXP, ids.Segundo as number, { ...SEGUNDO, numero, descripcion: "Otra" }),
          409,
          "Se ha de indicar el número de modificado",
        );
      });
    }

    it("la descripción se comprueba antes que el número", async () => {
      await rechaza(
        () => edita(EXP, ids.Segundo as number, { ...SEGUNDO, numero: "x", descripcion: "" }),
        409,
        "La Descripción es obligatoria",
      );
    });

    it("una descripción que ya tiene otro modificado del expediente (sin distinguir mayúsculas): 409", async () => {
      await rechaza(
        () => edita(EXP, ids.Segundo as number, { ...SEGUNDO, descripcion: "primero" }),
        409,
        "Ya existe un modificado para este expediente con la misma descripción",
      );
    });

    it("la misma descripción en otro expediente no cuenta, y repetirla sin cambiarla tampoco", async () => {
      expect(
        (await edita(EXP, ids.Segundo as number, { ...SEGUNDO, descripcion: "Del otro" }))
          .statusCode,
      ).toBe(204);
      expect(
        (await edita(EXP, ids.Cuarto as number, { numero: "40", descripcion: "Cuarto" }))
          .statusCode,
      ).toBe(204);
    });

    it("una fecha de firma que ya tiene otro modificado, con fecha de fin y firma previa: 409", async () => {
      await rechaza(
        () =>
          edita(EXP, ids.Primero as number, {
            numero: "1",
            descripcion: "Primero",
            firma: "2026-02-20",
            fin: "2026-12-31",
          }),
        409,
        "Ya existe un Modificado para este expediente con la misma fecha de firma",
      );
    });

    it("esa comprobación solo se hace si hay fecha de fin y el modificado tenía firma (condición literal del legacy, :48)", async () => {
      // Sin fecha de fin: el legacy no mira la firma repetida.
      expect(
        (
          await edita(EXP, ids.Segundo as number, {
            ...SEGUNDO,
            firma: "2026-01-10",
            fin: "",
          })
        ).statusCode,
      ).toBe(204);
      // Sin firma previa: tampoco.
      expect(
        (
          await edita(EXP, ids.Cuarto as number, {
            numero: "4",
            descripcion: "Cuarto",
            firma: "2026-02-20",
            fin: "2027-01-01",
          })
        ).statusCode,
      ).toBe(204);
    });

    it("quitar la firma con fecha de fin no busca nada, aunque otro modificado tenga la descripción vacía (defecto corregido)", async () => {
      // El legacy buscaría `DESCRIPCION=''` (constructor.bas:5318-5320) y daría «misma fecha de firma».
      await sql`UPDATE expedientes_legacy.tbexpedientesmodificados SET descripcion = ''
        WHERE idexpedientemodificado = ${ids.Cuarto as number}`.execute(bd.db);
      expect(
        (
          await edita(EXP, ids.Primero as number, {
            numero: "1",
            descripcion: "Primero",
            firma: "",
            fin: "2027-01-01",
          })
        ).statusCode,
      ).toBe(204);
      const { rows } = await sql<{ firma: string | null }>`SELECT fechafirmamodificado AS firma
        FROM expedientes_legacy.tbexpedientesmodificados
        WHERE idexpedientemodificado = ${ids.Primero as number}`.execute(bd.db);
      expect(rows[0]?.firma).toBeNull();
    });

    it("una edición que solo añade espacios alrededor no cambia nada: 409 «No hay cambios que guardar»", async () => {
      await rechaza(
        () =>
          edita(EXP, ids.Segundo as number, { ...SEGUNDO, descripcion: " Segundo ", numero: " 2" }),
        409,
        "No hay cambios que guardar",
      );
    });

    it("la misma firma en otro expediente no cuenta", async () => {
      await sql`UPDATE expedientes_legacy.tbexpedientesmodificados SET fechafirmamodificado = '2026-03-03'
        WHERE idexpedientemodificado = ${ids["Del otro"] as number}`.execute(bd.db);
      expect(
        (
          await edita(EXP, ids.Segundo as number, {
            ...SEGUNDO,
            firma: "2026-03-03",
            fin: "2027-01-01",
          })
        ).statusCode,
      ).toBe(204);
    });

    it("la firma se compara exacta, como `FechaFirmaModificado=#d#`: una firma con hora no coincide con el día", async () => {
      // «Primero» tiene firma 2026-01-10 08:30:00.
      expect(
        (
          await edita(EXP, ids.Segundo as number, {
            ...SEGUNDO,
            firma: "2026-01-10",
            fin: "2027-01-01",
          })
        ).statusCode,
      ).toBe(204);
    });
  });
});

describe("baja de un modificado (EliminarModificado)", () => {
  it("borra esa fila, registra el último cambio y avisa a E2E con la fila ya borrada", async () => {
    const res = await baja(EXP, ids.Segundo as number);
    expect(res.statusCode, res.body).toBe(204);
    expect((await modificados(EXP)).map((m) => m.descripcion)).toEqual(["Primero", "Cuarto"]);
    expect(await modificados(OTRO)).toHaveLength(2);
    expect(await ultimoCambio()).toEqual(efectoCarla());
    expect(avisos).toEqual([{ expediente: EXP, modificadosVisibles: 2 }]);
    expect((await cache(EXP))?.cadenahitos).toBe("desfasada");
  });

  it("un id que no existe no falla y, como el legacy, registra el último cambio y avisa", async () => {
    const res = await baja(EXP, 99999999);
    expect(res.statusCode, res.body).toBe(204);
    expect(await modificados(EXP)).toHaveLength(3);
    expect(await ultimoCambio()).toEqual(efectoCarla());
    expect(avisos).toEqual([{ expediente: EXP, modificadosVisibles: 3 }]);
  });

  it("el modificado de otro expediente no se borra desde este", async () => {
    expect((await baja(EXP, ids["Del otro"] as number)).statusCode).toBe(204);
    expect(await modificados(OTRO)).toHaveLength(2);
  });

  it("si el aviso a E2E falla, no es fatal", async () => {
    fallaElAviso = true;
    expect((await baja(EXP, ids.Segundo as number)).statusCode).toBe(204);
    expect(await modificados(EXP)).toHaveLength(2);
    expect(await ultimoCambio()).toHaveLength(1);
  });

  it("un expediente que no existe: 404 y no cambia nada", async () => {
    await rechaza(() => baja(9999999, ids.Segundo as number), 404, "Expediente no encontrado.");
  });
});

describe("validaciones del alta: mensajes literales del legacy y nada cambia al rechazar", () => {
  const DESCRIPCION_OBLIGATORIA = "La Descripción es obligatoria";
  const NUMERO_OBLIGATORIO = "El número de modificado es obligatorio";

  for (const [nombre, descripcion] of [
    ["ausente", undefined],
    ["null", null],
    ["vacía", ""],
    ["solo espacios (Access la deja en Null)", "   "],
  ] as const) {
    it(`descripción ${nombre}: 409 «${DESCRIPCION_OBLIGATORIA}»`, async () => {
      await rechaza(() => alta(EXP, { ...NUEVO, descripcion }), 409, DESCRIPCION_OBLIGATORIA);
    });
  }

  for (const [nombre, numero] of [
    ["ausente", undefined],
    ["null", null],
    ["vacío", ""],
    ["no numérico", "tres"],
    ["con letras", "3a"],
    ["solo un signo", "-"],
  ] as const) {
    it(`número ${nombre}: 409 «${NUMERO_OBLIGATORIO}»`, async () => {
      await rechaza(() => alta(EXP, { ...NUEVO, numero }), 409, NUMERO_OBLIGATORIO);
    });
  }

  it("sin descripción ni número se avisa primero de la descripción (:1895-1896)", async () => {
    await rechaza(() => alta(EXP, {}), 409, DESCRIPCION_OBLIGATORIA);
  });

  it("un número de más de 255 caracteres (varchar(255)): 400 y no cambia nada", async () => {
    await rechaza(
      () => alta(EXP, { ...NUEVO, numero: "1".repeat(256) }),
      400,
      "El número de modificado no puede superar los 255 caracteres.",
    );
    expect((await alta(EXP, { ...NUEVO, numero: "1".repeat(200) })).statusCode).toBe(204);
  });

  it("una fecha de firma o de fin que no es fecha: 400 y no cambia nada", async () => {
    for (const mala of ["2026-13-01", "mañana", "2026-02-30", "0050-01-01"]) {
      await rechaza(
        () => alta(EXP, { ...NUEVO, firma: mala }),
        400,
        "La fecha de firma del modificado no es válida.",
      );
      await rechaza(
        () => alta(EXP, { ...NUEVO, fin: mala }),
        400,
        "La fecha de fin del modificado no es válida.",
      );
    }
  });

  it("lo mismo en la edición", async () => {
    await rechaza(
      () => edita(EXP, ids.Segundo as number, { ...NUEVO, firma: "ayer" }),
      400,
      "La fecha de firma del modificado no es válida.",
    );
  });

  it("un valor que no es texto o una clave desconocida: 400 y no cambia nada", async () => {
    await rechaza(() => alta(EXP, { ...NUEVO, numero: 3 }), 400, /numero/);
    await rechaza(() => alta(EXP, { ...NUEVO, otra: 1 }), 400, /^Parámetros no válidos/);
  });

  it("un identificador no numérico o fuera de rango: 400", async () => {
    for (const id of ["abc", "-1", "99999999999"]) {
      expect((await alta(id, NUEVO)).statusCode, id).toBe(400);
      expect((await edita(id, 1, NUEVO)).statusCode, id).toBe(400);
      expect((await baja(id, 1)).statusCode, id).toBe(400);
      expect((await edita(EXP, id, NUEVO)).statusCode, id).toBe(400);
      expect((await baja(EXP, id)).statusCode, id).toBe(400);
    }
  });

  it("un expediente que no existe: 404 y no cambia nada", async () => {
    await rechaza(() => alta(9999999, NUEVO), 404, "Expediente no encontrado.");
  });
});

describe("permisos y suplantación", () => {
  it("sin sesión: 401", async () => {
    expect(
      (await app.inject({ method: "POST", url: urlMod(EXP), payload: NUEVO })).statusCode,
    ).toBe(401);
    expect(
      (await app.inject({ method: "PUT", url: `${urlMod(EXP)}/${ids.Segundo}`, payload: NUEVO }))
        .statusCode,
    ).toBe(401);
    expect(
      (await app.inject({ method: "DELETE", url: `${urlMod(EXP)}/${ids.Segundo}` })).statusCode,
    ).toBe(401);
  });

  it("un perfil Consulta (permiso Técnico) recibe 403 en las tres operaciones y no cambia nada", async () => {
    const headers = await sesionDe(app, CONSULTA);
    const solo = /Solo las personas tramitadoras/;
    await rechaza(() => alta(EXP, NUEVO, headers), 403, solo);
    await rechaza(() => edita(EXP, ids.Segundo as number, NUEVO, headers), 403, solo);
    await rechaza(() => baja(EXP, ids.Segundo as number, headers), 403, solo);
  });

  it("un perfil Consulta que escribe en un expediente que no existe recibe 403, no 404", async () => {
    const headers = await sesionDe(app, CONSULTA);
    await rechaza(() => alta(9999999, NUEVO, headers), 403, /Solo las personas tramitadoras/);
  });

  it("una cuenta con perfil Responsable (permiso Tramitador) también puede", async () => {
    const headers = await sesionDe(app, MARTA);
    expect((await alta(EXP, NUEVO, headers)).statusCode).toBe(204);
    expect(
      (await edita(EXP, ids.Segundo as number, { numero: "2", descripcion: "Otra" }, headers))
        .statusCode,
    ).toBe(204);
    expect((await baja(EXP, ids.Cuarto as number, headers)).statusCode).toBe(204);
  });

  async function suplantar(modo: "ver" | "actuar") {
    const headers = await sesionDe(app, MARTA);
    const inicio = await app.inject({
      method: "POST",
      url: "/api/suplantacion",
      headers,
      payload: { sujetoId: CARLA.id, motivo: "Revisar una ficha", minutos: 30 },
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
    await rechaza(() => alta(EXP, NUEVO, headers), 403, /^Solo lectura/);
    await rechaza(() => edita(EXP, ids.Segundo as number, NUEVO, headers), 403, /^Solo lectura/);
    await rechaza(() => baja(EXP, ids.Segundo as number, headers), 403, /^Solo lectura/);
  });

  it("«Actuar como» sin confirmar da 428; confirmando, escribe y registra al sujeto", async () => {
    const headers = await suplantar("actuar");
    await rechaza(() => alta(EXP, NUEVO, headers), 428, /./);
    await rechaza(() => baja(EXP, ids.Segundo as number, headers), 428, /./);
    const confirmado = { ...headers, "x-confirmar-actuar": "1" };
    expect((await alta(EXP, NUEVO, confirmado)).statusCode).toBe(204);
    expect(await ultimoCambio()).toEqual(efectoCarla());
    expect((await baja(EXP, ids.Segundo as number, confirmado)).statusCode).toBe(204);
    const { rows } = await sql<Fila>`SELECT idusuarioultimocambio
      FROM expedientes_legacy.tbexpedientes WHERE idexpediente = ${EXP}`.execute(bd.db);
    expect(rows).toEqual([{ idusuarioultimocambio: String(CARLA.lanzadera) }]);
    expect(CARLA.lanzadera).not.toBe(MARTA_ID.lanzadera);
  });

  it("sin id de Lanzadera guarda igual y no registra el último cambio", async () => {
    await sql`UPDATE expedientes.usuarios SET id_lanzadera = NULL WHERE id = ${CARLA.id}`.execute(
      bd.db,
    );
    try {
      const res = await alta(EXP, NUEVO, await sesionDe(app, TRAMITADORA));
      expect(res.statusCode, res.body).toBe(204);
      expect(await ultimoCambio()).toEqual([]);
      expect(await modificados(EXP)).toHaveLength(4);
    } finally {
      await sql`UPDATE expedientes.usuarios SET id_lanzadera = ${CARLA.lanzadera} WHERE id = ${CARLA.id}`.execute(
        bd.db,
      );
    }
  });
});

describe("lo que ya existía sigue igual", () => {
  it("GET /api/expedientes/:id devuelve los modificados con el alta, la edición y la baja", async () => {
    await alta(EXP, NUEVO);
    await edita(EXP, ids.Segundo as number, { numero: "2", descripcion: "Segundo bis" });
    await baja(EXP, ids.Cuarto as number);
    const res = await app.inject({
      method: "GET",
      url: `/api/expedientes/${EXP}`,
      headers: cookie,
    });
    expect(res.statusCode, res.body).toBe(200);
    const ficha: Ficha = res.json();
    // Orden de la ficha: por firma (los NULL al final) y por id.
    expect(ficha.modificados.map((m) => [m.numero, m.descripcion, m.firma, m.fin])).toEqual([
      ["1", "Primero", "2026-01-10", "2026-12-31"],
      ["3", "Ampliación de plazo", "2026-05-04", "2027-05-04"],
      ["2", "Segundo bis", null, null],
    ]);
  });
});
