import type { FastifyInstance } from "fastify";
import { sql } from "kysely";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { sembrar } from "../src/server/seed-datos.js";
import { MENSAJES, type TipoCambio } from "../src/shared/cambiar-tipo.js";
import { CONSULTA, crearApp, limpiarEstado, MARTA, sesionDe, TRAMITADORA } from "./helpers.js";
import { type BdTemporal, crearBd } from "./pg.js";

/*
 * Cambiar Tipo (Form_FormExpedienteCambioTipo.cls:84-155 y :222-251; ExpedienteOperaciones.cls
 * :1994-2083; Form_FormExpedientesGestion.cls:2584-2686): las conversiones de cada tipo, los padres
 * que exigen, los mensajes del legacy y lo que se escribe en TbExpedientes, TbExpedientesConEntidades
 * y el último cambio.
 */

let bd: BdTemporal;
let app: FastifyInstance;
let cookie: { cookie: string };

const AM_DESTINO = 9201;
const AM_PADRE = 9202; // tiene derivados: LOTE_LIBRE, LOTE_CON y BAS_AM
const LOTE_LIBRE = 9203; // lote de AM_PADRE sin derivados
const LOTE_CON = 9204; // lote de AM_PADRE con un basado
const BAS_LOTE = 9205; // basado de LOTE_CON
const BAS_AM = 9206; // basado de AM_PADRE
const IND = 9207; // expediente individual
const AM_LIBRE = 9208; // AM sin derivados
const IDS = [AM_DESTINO, AM_PADRE, LOTE_LIBRE, LOTE_CON, BAS_LOTE, BAS_AM, IND, AM_LIBRE] as const;

type Flags = { esam: string; eslote: string; esbasado: string; esexpediente: string };
const F_AM: Flags = { esam: "Sí", eslote: "No", esbasado: "No", esexpediente: "No" };
const F_LOTE: Flags = { esam: "No", eslote: "Sí", esbasado: "No", esexpediente: "No" };
const F_BASADO: Flags = { esam: "No", eslote: "No", esbasado: "Sí", esexpediente: "No" };
const F_IND: Flags = { esam: "No", eslote: "No", esbasado: "No", esexpediente: "Sí" };

async function crear(
  id: number,
  flags: Flags,
  tipo: string,
  padre: number | null,
  ordinal: string | null = null,
) {
  await sql`INSERT INTO expedientes_legacy.tbexpedientes
    (idexpediente, idexpedientepadre, titulo, codexp, nemotecnico, ordinal,
     esam, eslote, esbasado, esexpediente, tipo)
    VALUES (${id}, ${padre}, ${`Título ${id}`}, ${`CT/${id}`}, ${`NEM${id}`}, ${ordinal},
            ${flags.esam}, ${flags.eslote}, ${flags.esbasado}, ${flags.esexpediente}, ${tipo})`.execute(
    bd.db,
  );
}

beforeAll(async () => {
  bd = await crearBd();
  await sembrar(bd.db);
});
afterAll(async () => {
  await bd.cerrar();
});
beforeEach(async () => {
  await limpiarEstado(bd.db);
  await sql`DROP TRIGGER IF EXISTS ct_fallo ON expedientes_legacy.tbultimocambio`.execute(bd.db);
  await sql`DROP TRIGGER IF EXISTS ct_fallo ON expedientes_legacy.tbexpedientesconentidades`.execute(
    bd.db,
  );
  await sql`DELETE FROM expedientes_legacy.tbultimocambio`.execute(bd.db);
  await sql`DELETE FROM expedientes_legacy.tbexpedientesconentidades
    WHERE idexpediente = ANY(${[...IDS]}::int[])`.execute(bd.db);
  await sql`DELETE FROM expedientes_legacy.tbexpedientes
    WHERE idexpediente = ANY(${[...IDS]}::int[])`.execute(bd.db);
  await crear(AM_DESTINO, F_AM, "Acuerdo Marco", null);
  await crear(AM_PADRE, F_AM, "Acuerdo Marco", null);
  await crear(LOTE_LIBRE, F_LOTE, "Lote", AM_PADRE, "1");
  await crear(LOTE_CON, F_LOTE, "Lote", AM_PADRE, "2");
  await crear(BAS_LOTE, F_BASADO, "Contrato Basado de Lote", LOTE_CON, "7");
  await crear(BAS_AM, F_BASADO, "Contrato Basado de AM", AM_PADRE, "8");
  await crear(IND, F_IND, "Expediente individual", null);
  await crear(AM_LIBRE, F_AM, "Acuerdo Marco", null);
  app = await crearApp(bd, { ahora: () => new Date("2026-12-14T10:00:00Z") });
  cookie = await sesionDe(app, TRAMITADORA);
});
afterEach(async () => {
  await app.close();
});

const url = (id: number | string) => `/api/expedientes/${id}/cambiar-tipo`;
const cambiar = (id: number | string, payload: unknown, headers: Record<string, string> = cookie) =>
  app.inject({ method: "POST", url: url(id), headers, payload: payload as object });

async function fila(id: number) {
  const { rows } = await sql<{
    padre: number | null;
    esam: string;
    eslote: string;
    esbasado: string;
    esexpediente: string;
    tipo: string;
    ordinal: string | null;
    nemotecnico: string;
    titulo: string;
    tipoparalista: string | null;
  }>`SELECT e.idexpedientepadre AS padre, e.esam, e.eslote, e.esbasado, e.esexpediente, e.tipo,
            e.ordinal, e.nemotecnico, e.titulo, c.tipoparalista
     FROM expedientes_legacy.tbexpedientes e
     LEFT JOIN expedientes_legacy.tbexpedientesconentidades c ON c.idexpediente = e.idexpediente
     WHERE e.idexpediente = ${id}`.execute(bd.db);
  return rows[0];
}

/** Todo lo que la operación puede tocar, para comprobar que un rechazo no cambia nada. */
async function instantanea() {
  const e = await sql`SELECT * FROM expedientes_legacy.tbexpedientes
    WHERE idexpediente = ANY(${[...IDS]}::int[]) ORDER BY idexpediente`.execute(bd.db);
  const c = await sql`SELECT * FROM expedientes_legacy.tbexpedientesconentidades
    WHERE idexpediente = ANY(${[...IDS]}::int[]) ORDER BY idexpediente`.execute(bd.db);
  const u = await sql`SELECT * FROM expedientes_legacy.tbultimocambio ORDER BY id`.execute(bd.db);
  return JSON.stringify([e.rows, c.rows, u.rows]);
}

async function rechaza(
  id: number | string,
  payload: unknown,
  estado: number,
  mensaje: string | RegExp,
  headers?: Record<string, string>,
) {
  const antes = await instantanea();
  const res = await cambiar(id, payload, headers);
  expect(res.statusCode, res.body).toBe(estado);
  if (typeof mensaje === "string") expect(res.json().error).toBe(mensaje);
  else expect(res.json().error).toMatch(mensaje);
  expect(await instantanea()).toBe(antes);
}

describe("conversiones permitidas", () => {
  type Caso = [
    string,
    number,
    TipoCambio,
    number | null,
    Flags,
    string,
    number | null,
    string | null,
  ];
  const casos: Caso[] = [
    // AM → Lote, Basado, Expediente Independiente
    ["AM → Lote", AM_LIBRE, "lote", AM_DESTINO, F_LOTE, "Lote", AM_DESTINO, null],
    [
      "AM → Basado de AM",
      AM_LIBRE,
      "basado",
      AM_DESTINO,
      F_BASADO,
      "Contrato Basado de AM",
      AM_DESTINO,
      null,
    ],
    [
      "AM → Basado de Lote",
      AM_LIBRE,
      "basado",
      LOTE_CON,
      F_BASADO,
      "Contrato Basado de Lote",
      LOTE_CON,
      null,
    ],
    [
      "AM → Independiente",
      AM_LIBRE,
      "independiente",
      null,
      F_IND,
      "Expediente individual",
      null,
      "C",
    ],
    // Lote → Lote de AM, AM, Basado, Independiente
    [
      "Lote → Lote de AM",
      LOTE_LIBRE,
      "lote-de-acuerdo-marco",
      AM_DESTINO,
      F_LOTE,
      "Lote",
      AM_DESTINO,
      null,
    ],
    ["Lote → AM", LOTE_LIBRE, "acuerdo-marco", null, F_AM, "Acuerdo Marco", null, "AM"],
    [
      "Lote → Basado de AM",
      LOTE_LIBRE,
      "basado",
      AM_DESTINO,
      F_BASADO,
      "Contrato Basado de AM",
      AM_DESTINO,
      null,
    ],
    [
      "Lote → Independiente",
      LOTE_LIBRE,
      "independiente",
      null,
      F_IND,
      "Expediente individual",
      null,
      "C",
    ],
    // Basado → AM, Lote, Independiente, Basado
    ["Basado → AM", BAS_AM, "acuerdo-marco", null, F_AM, "Acuerdo Marco", null, "AM"],
    ["Basado → Lote", BAS_AM, "lote", AM_DESTINO, F_LOTE, "Lote", AM_DESTINO, null],
    [
      "Basado → Independiente",
      BAS_LOTE,
      "independiente",
      null,
      F_IND,
      "Expediente individual",
      null,
      "C",
    ],
    // El TIpo sigue al nuevo padre (el legacy conserva el del padre anterior: defecto)
    [
      "Basado de AM → Basado de Lote",
      BAS_AM,
      "basado",
      LOTE_CON,
      F_BASADO,
      "Contrato Basado de Lote",
      LOTE_CON,
      null,
    ],
    [
      "Basado de Lote → Basado de AM",
      BAS_LOTE,
      "basado",
      AM_PADRE,
      F_BASADO,
      "Contrato Basado de AM",
      AM_PADRE,
      null,
    ],
    // Individual → AM, Lote, Basado
    ["Individual → AM", IND, "acuerdo-marco", null, F_AM, "Acuerdo Marco", null, "AM"],
    ["Individual → Lote", IND, "lote", AM_DESTINO, F_LOTE, "Lote", AM_DESTINO, null],
    [
      "Individual → Basado de AM",
      IND,
      "basado",
      AM_DESTINO,
      F_BASADO,
      "Contrato Basado de AM",
      AM_DESTINO,
      null,
    ],
  ];

  it.each(casos)(
    "%s escribe banderas, TIpo, padre y TipoParaLista; no toca ordinal, nemotécnico ni título",
    async (_n, id, tipo, idpadre, flags, texto, padre, paraLista) => {
      const antes = await fila(id);
      const res = await cambiar(id, { tipo, idpadre });
      expect(res.statusCode, res.body).toBe(200);
      expect(await fila(id)).toEqual({
        ...flags,
        tipo: texto,
        padre,
        tipoparalista: paraLista,
        ordinal: antes?.ordinal,
        nemotecnico: antes?.nemotecnico,
        titulo: antes?.titulo,
      });
    },
  );

  it("responde con el expediente y cómo ha quedado, para refrescar la lista", async () => {
    const res = await cambiar(IND, { tipo: "lote", idpadre: AM_DESTINO });
    expect(res.json()).toEqual({ id: IND, tipo: "L", idpadre: AM_DESTINO });
    const res2 = await cambiar(IND, { tipo: "independiente" });
    expect(res2.json()).toEqual({ id: IND, tipo: "C", idpadre: null });
  });

  it("convertir a AM ignora el padre indicado (el campo está bloqueado en el legacy)", async () => {
    const res = await cambiar(LOTE_LIBRE, { tipo: "acuerdo-marco", idpadre: AM_DESTINO });
    expect(res.statusCode, res.body).toBe(200);
    expect((await fila(LOTE_LIBRE))?.padre).toBeNull();
  });

  it("ida y vuelta: individual → lote de AM → individual deja la fila como estaba", async () => {
    const antes = await fila(IND);
    expect((await cambiar(IND, { tipo: "lote", idpadre: AM_DESTINO })).statusCode).toBe(200);
    expect((await cambiar(IND, { tipo: "independiente" })).statusCode).toBe(200);
    expect(await fila(IND)).toEqual({ ...antes, tipoparalista: "C" });
  });
});

describe("conversiones no permitidas y mensajes del legacy", () => {
  it("individual con un hijo: bloqueo de derivados de la lista de AM", async () => {
    await sql`UPDATE expedientes_legacy.tbexpedientes SET idexpedientepadre = ${IND} WHERE idexpediente = ${BAS_AM}`.execute(
      bd.db,
    );
    await rechaza(IND, { tipo: "acuerdo-marco" }, 409, MENSAJES.derivadosAM);
  });

  it("padre individual o basado para un basado: 409", async () => {
    await rechaza(BAS_AM, { tipo: "basado", idpadre: IND }, 409, MENSAJES.basadoSinPadre);
    await rechaza(IND, { tipo: "basado", idpadre: BAS_LOTE }, 409, MENSAJES.basadoSinPadre);
  });

  it.each([
    ["AM → AM", AM_LIBRE, "acuerdo-marco"],
    ["AM → Lote de AM", AM_LIBRE, "lote-de-acuerdo-marco"],
    ["Lote → Lote", LOTE_LIBRE, "lote"],
    ["Individual → Independiente", IND, "independiente"],
    ["Individual → Lote de AM", IND, "lote-de-acuerdo-marco"],
    ["Basado → Lote de AM", BAS_AM, "lote-de-acuerdo-marco"],
  ])("%s: 409 y no cambia nada", async (_n, id, tipo) => {
    await rechaza(id, { tipo, idpadre: AM_DESTINO }, 409, MENSAJES.noDisponible);
  });

  it("sin tipo: «Seleccione el cambio de tipo»", async () => {
    await rechaza(IND, {}, 400, "Seleccione el cambio de tipo");
    await rechaza(IND, { tipo: "" }, 400, "Seleccione el cambio de tipo");
  });

  it("un tipo desconocido o un cuerpo mal formado: 400", async () => {
    await rechaza(IND, { tipo: "otro" }, 400, /tipo/);
    await rechaza(IND, { tipo: "lote", idpadre: "7" }, 400, /idpadre/);
    await rechaza(IND, { tipo: "lote", extra: 1 }, 400, /^Parámetros no válidos/);
  });

  it("Lote: el padre debe existir y ser un AM", async () => {
    await rechaza(
      IND,
      { tipo: "lote", idpadre: 999999 },
      404,
      "El IDExpediente indicado no se encuentra registrado",
    );
    await rechaza(
      IND,
      { tipo: "lote", idpadre: LOTE_CON },
      409,
      "Un Lote puede tener un padre sólo de tipo Acuerdo Marco",
    );
    await rechaza(
      AM_LIBRE,
      { tipo: "lote", idpadre: BAS_AM },
      409,
      "Un Lote puede tener un padre sólo de tipo Acuerdo Marco",
    );
  });

  it("Lote sin padre (decisión del responsable de producto): se convierte en lote sin padre", async () => {
    for (const idpadre of [undefined, null]) {
      await sql`UPDATE expedientes_legacy.tbexpedientes SET idexpedientepadre = NULL, esam = 'No',
        eslote = 'No', esbasado = 'No', esexpediente = 'Sí', tipo = 'Expediente individual'
        WHERE idexpediente = ${IND}`.execute(bd.db);
      const antes = await fila(IND);
      const res = await cambiar(IND, { tipo: "lote", idpadre });
      expect(res.statusCode, res.body).toBe(200);
      expect(res.json()).toEqual({ id: IND, tipo: "L", idpadre: null });
      expect(await fila(IND)).toEqual({
        ...antes,
        ...F_LOTE,
        padre: null,
        tipo: "Lote",
        tipoparalista: null,
      });
    }
    const { rows } = await sql`SELECT 1 FROM expedientes_legacy.tbultimocambio
      WHERE idexpediente = ${IND}`.execute(bd.db);
    expect(rows).toHaveLength(1);
  });

  it("un basado con padre pasa a Lote sin padre y lo deja huérfano de ese padre", async () => {
    expect((await cambiar(BAS_AM, { tipo: "lote" })).statusCode).toBe(200);
    expect(await fila(BAS_AM)).toMatchObject({ ...F_LOTE, padre: null, tipo: "Lote" });
  });

  it("Basado: exige padre de tipo AM o Lote", async () => {
    const msg =
      "Para Convertir en Basado, hemos de indicar un IDExpediente padre de tipo Acuerdo Marco o Lote";
    await rechaza(IND, { tipo: "basado" }, 400, msg);
    await rechaza(IND, { tipo: "basado", idpadre: null }, 400, msg);
    await rechaza(AM_LIBRE, { tipo: "basado", idpadre: BAS_AM }, 409, msg);
    await rechaza(AM_LIBRE, { tipo: "basado", idpadre: IND }, 409, msg);
    await rechaza(
      IND,
      { tipo: "basado", idpadre: 999999 },
      404,
      "El IDExpediente indicado no se encuentra registrado",
    );
  });

  it("Independiente: no admite padre", async () => {
    await rechaza(
      AM_LIBRE,
      { tipo: "independiente", idpadre: AM_DESTINO },
      400,
      "Para Convertir en Expediente Independiente,no hemos de indicar un IDExpediente padre",
    );
  });

  it("Lote de AM: exige el ID del AM (y, a diferencia del legacy, que exista y sea un AM)", async () => {
    await rechaza(
      LOTE_LIBRE,
      { tipo: "lote-de-acuerdo-marco" },
      400,
      "Para Convertir a Lote de Acuerdo Marco. Hemos de rellenar el ID del Acuerdo Marco",
    );
    await rechaza(
      LOTE_LIBRE,
      { tipo: "lote-de-acuerdo-marco", idpadre: 999999 },
      404,
      "El IDExpediente indicado no se encuentra registrado",
    );
    await rechaza(
      LOTE_LIBRE,
      { tipo: "lote-de-acuerdo-marco", idpadre: LOTE_CON },
      409,
      "Un Lote puede tener un padre sólo de tipo Acuerdo Marco",
    );
  });

  it("un expediente no puede ser su propio padre", async () => {
    await rechaza(
      LOTE_LIBRE,
      { tipo: "basado", idpadre: LOTE_LIBRE },
      409,
      "Un expediente no puede ser su propio padre",
    );
    await rechaza(
      AM_LIBRE,
      { tipo: "basado", idpadre: AM_LIBRE },
      409,
      "Un expediente no puede ser su propio padre",
    );
  });

  it("un AM con derivados no se puede cambiar hasta que no tenga descendencia", async () => {
    await rechaza(
      AM_PADRE,
      { tipo: "lote", idpadre: AM_DESTINO },
      409,
      "El AM tiene derivados, por lo que no se puede cambiar de tipo hasta que no tenga descendencia",
    );
  });

  it("un Lote con derivados no se puede cambiar hasta que no tenga descendencia", async () => {
    await rechaza(
      LOTE_CON,
      { tipo: "acuerdo-marco" },
      409,
      "El Lote tiene derivados, por lo que no se puede cambiar de tipo hasta que no tenga descendencia",
    );
  });

  it("un basado se puede cambiar aunque el legacy no mire sus derivados", async () => {
    expect((await cambiar(BAS_LOTE, { tipo: "acuerdo-marco" })).statusCode).toBe(200);
  });

  it("expediente inexistente: 404; id no válido: 400", async () => {
    await rechaza(
      999999,
      { tipo: "independiente" },
      404,
      "Ha de seleccionar un expediente del tipo adecuado de la lista",
    );
    const res = await cambiar("abc", { tipo: "independiente" });
    expect(res.statusCode).toBe(400);
  });

  it("un expediente sin ninguna bandera de tipo no tiene conversiones: 409", async () => {
    await sql`UPDATE expedientes_legacy.tbexpedientes
      SET esam = 'No', eslote = 'No', esbasado = 'No', esexpediente = 'No'
      WHERE idexpediente = ${IND}`.execute(bd.db);
    await rechaza(
      IND,
      { tipo: "acuerdo-marco" },
      409,
      "El expediente no tiene un tipo que se pueda cambiar",
    );
  });
});

describe("permisos y suplantación", () => {
  it("sin sesión: 401", async () => {
    const res = await app.inject({
      method: "POST",
      url: url(IND),
      payload: { tipo: "acuerdo-marco" },
    });
    expect(res.statusCode).toBe(401);
  });

  it("un perfil Consulta (permiso Técnico) recibe 403 y no cambia nada", async () => {
    const consulta = await sesionDe(app, CONSULTA);
    await rechaza(IND, { tipo: "acuerdo-marco" }, 403, /Solo las personas tramitadoras/, consulta);
  });

  it("una cuenta con perfil Responsable (permiso Tramitador) también puede", async () => {
    const res = await cambiar(IND, { tipo: "acuerdo-marco" }, await sesionDe(app, MARTA));
    expect(res.statusCode, res.body).toBe(200);
  });

  async function suplantar(modo: "ver" | "actuar") {
    const headers = await sesionDe(app, MARTA);
    const { id } = await bd.db
      .selectFrom("expedientes.usuarios")
      .select("id")
      .where("email", "=", TRAMITADORA)
      .executeTakeFirstOrThrow();
    const inicio = await app.inject({
      method: "POST",
      url: "/api/suplantacion",
      headers,
      payload: { sujetoId: id, motivo: "Revisar un cambio de tipo", minutos: 30 },
    });
    expect(inicio.statusCode, inicio.body).toBe(201);
    if (modo === "actuar") {
      const a = await app.inject({
        method: "POST",
        url: "/api/suplantacion/actuar",
        headers,
        payload: { motivo: "Corregir el tipo de un expediente" },
      });
      expect(a.statusCode, a.body).toBe(200);
    }
    return headers;
  }

  it("«Ver como» no escribe: 403 de solo lectura y no cambia nada", async () => {
    const headers = await suplantar("ver");
    await rechaza(IND, { tipo: "acuerdo-marco" }, 403, /^Solo lectura/, headers);
  });

  it("«Actuar como» sin confirmar da 428; confirmando, escribe y registra al sujeto", async () => {
    const headers = await suplantar("actuar");
    await rechaza(IND, { tipo: "acuerdo-marco" }, 428, /./, headers);
    const res = await cambiar(
      IND,
      { tipo: "acuerdo-marco" },
      { ...headers, "x-confirmar-actuar": "1" },
    );
    expect(res.statusCode, res.body).toBe(200);
    const carla = (
      await bd.db
        .selectFrom("expedientes.usuarios")
        .select("id_lanzadera")
        .where("email", "=", TRAMITADORA)
        .executeTakeFirstOrThrow()
    ).id_lanzadera;
    const { rows } = await sql<{ usuario: number }>`
      SELECT idusuariocambio AS usuario FROM expedientes_legacy.tbultimocambio`.execute(bd.db);
    expect(rows).toEqual([{ usuario: carla }]);
  });
});

describe("TbExpedientesConEntidades", () => {
  const entidades = async (id: number) =>
    (
      await sql`SELECT * FROM expedientes_legacy.tbexpedientesconentidades
        WHERE idexpediente = ${id}`.execute(bd.db)
    ).rows[0] as Record<string, unknown> | undefined;

  it("recalcula la fila entera con el ámbito Todo (RegistrarExpEntidades, ExpedienteOperaciones.cls:2060): TipoParaLista AM, C o vacío; las columnas que el legacy no escribe no se tocan", async () => {
    await sql`INSERT INTO expedientes_legacy.tbexpedientesconentidades
      (idexpediente, ejercito, cadenacontratistas, cadenasubcontratistas, cadenajps, cadenahitos,
       cadenapecal, pecal, tipoparalista, estado, cadenasuministradores, cadenajuridicas)
      VALUES (${IND}, 'Tierra', 'ALFA', 'BETA', 'Juan', 'h;2026', 'P1', 'Sí', 'C', 'Vigente',
              'S1', 'J1')`.execute(bd.db);
    const previa = await entidades(IND);
    // IND no tiene datos hijos: Todo vacía los bloques y deja pecal y enlazadoe2e en «No».
    const recalculada = {
      ...previa,
      ejercito: null,
      cadenacontratistas: null,
      cadenasubcontratistas: null,
      cadenajps: null,
      cadenahitos: null,
      cadenapecal: null,
      pecal: "No",
      enlazadoe2e: "No",
    };

    expect((await cambiar(IND, { tipo: "acuerdo-marco" })).statusCode).toBe(200);
    expect(await entidades(IND)).toEqual({ ...recalculada, tipoparalista: "AM" });

    expect((await cambiar(IND, { tipo: "lote", idpadre: AM_DESTINO })).statusCode).toBe(200);
    expect(await entidades(IND)).toEqual({ ...recalculada, tipoparalista: null });

    expect((await cambiar(IND, { tipo: "independiente" })).statusCode).toBe(200);
    expect(await entidades(IND)).toEqual({ ...recalculada, tipoparalista: "C" });
  });

  it("con datos hijos (JP, hitos, empresa, PECAL), el recálculo Todo escribe los valores calculados sobre una fila obsoleta", async () => {
    await sql`INSERT INTO expedientes.usuarios (id, email, nombre, cargo, perfil, password_hash)
      OVERRIDING SYSTEM VALUE
      VALUES (9501, 'jp9501@ejemplo.invalid', 'Juan JP', 'Cargo', 'Consulta', 'x'),
             (9502, 'no9502@ejemplo.invalid', 'Eva Técnica', 'Cargo', 'Consulta', 'x')`.execute(bd.db);
    await sql`INSERT INTO expedientes_legacy.tbsuministradores
        (idsuministrador, nombre, cif, nemotecnico, consorciopropio)
      VALUES (9501, 'Delta', 'B9501', 'DLT', 'No')`.execute(bd.db);
    await sql`INSERT INTO expedientes_legacy.tbpecal (idpecal, pecal) VALUES (9501, 'PX')`.execute(
      bd.db,
    );
    await sql`INSERT INTO expedientes_legacy.tbexpedientesresponsables
        (idexpediente, idusuario, esjefeproyecto, correosiempre)
      VALUES (${IND}, 9502, 'No', 'No'), (${IND}, 9501, 'Sí', 'No')`.execute(bd.db);
    await sql`INSERT INTO expedientes_legacy.tbexpedienteshitos (idexpediente, descripcion, fechahito)
      VALUES (${IND}, 'Entrega', '2026-03-05 00:00:00')`.execute(bd.db);
    await sql`INSERT INTO expedientes_legacy.tbexpedientessuministradores
        (idexpediente, idsuministrador, idpadre, contratistaprincipal, subcontratista)
      VALUES (${IND}, 9501, NULL, 'Sí', 'No')`.execute(bd.db);
    await sql`INSERT INTO expedientes_legacy.tbexpedientespecal (idexpediente, idpecal)
      VALUES (${IND}, 9501)`.execute(bd.db);
    await sql`INSERT INTO expedientes_legacy.tbexpedientesconentidades
      (idexpediente, ejercito, cadenacontratistas, cadenajps, cadenahitos, cadenapecal, pecal,
       tipoparalista, estado)
      VALUES (${IND}, 'Tierra', 'OBSOLETA', 'X', 'X', 'X', 'No', 'X', 'Vigente')`.execute(bd.db);
    try {
      expect((await cambiar(IND, { tipo: "acuerdo-marco" })).statusCode).toBe(200);
      expect(await entidades(IND)).toMatchObject({
        ejercito: null,
        cadenacontratistas: "DLT",
        cadenajps: "Juan JP",
        cadenahitos: "Entrega;05/03/2026",
        cadenapecal: "PX",
        pecal: "Sí",
        tipoparalista: "AM",
        enlazadoe2e: "No",
        estado: "Vigente",
      });
    } finally {
      for (const t of [
        "tbexpedientesconentidades",
        "tbexpedientesresponsables",
        "tbexpedienteshitos",
        "tbexpedientessuministradores",
        "tbexpedientespecal",
      ]) {
        await sql`DELETE FROM ${sql.table(`expedientes_legacy.${t}`)} WHERE idexpediente = ${IND}`.execute(
          bd.db,
        );
      }
      await sql`DELETE FROM expedientes_legacy.tbpecal WHERE idpecal = 9501`.execute(bd.db);
      await sql`DELETE FROM expedientes_legacy.tbsuministradores WHERE idsuministrador = 9501`.execute(
        bd.db,
      );
      await sql`DELETE FROM expedientes.usuarios WHERE id IN (9501, 9502)`.execute(bd.db);
    }
  });

  it("si el expediente no tiene fila, se crea con su TipoParaLista, como el AddNew del legacy", async () => {
    expect(await entidades(AM_LIBRE)).toBeUndefined();
    expect((await cambiar(AM_LIBRE, { tipo: "independiente" })).statusCode).toBe(200);
    expect((await entidades(AM_LIBRE))?.tipoparalista).toBe("C");
  });

  it("es una sola transacción: si falla la caché, no queda ningún cambio en TbExpedientes", async () => {
    await sql`CREATE OR REPLACE FUNCTION expedientes_legacy.ct_fallo() RETURNS trigger
      LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'fallo de prueba'; END $$`.execute(bd.db);
    await sql`CREATE TRIGGER ct_fallo BEFORE INSERT ON expedientes_legacy.tbexpedientesconentidades
      FOR EACH ROW EXECUTE FUNCTION expedientes_legacy.ct_fallo()`.execute(bd.db);
    try {
      const antes = await instantanea();
      const res = await cambiar(IND, { tipo: "acuerdo-marco" });
      expect(res.statusCode).toBe(500);
      expect(await instantanea()).toBe(antes);
    } finally {
      await sql`DROP TRIGGER IF EXISTS ct_fallo ON expedientes_legacy.tbexpedientesconentidades`.execute(
        bd.db,
      );
      await sql`DROP FUNCTION IF EXISTS expedientes_legacy.ct_fallo()`.execute(bd.db);
    }
  });
});

describe("último cambio", () => {
  it("tras confirmar, registra a la persona (Lanzadera del sujeto) y el expediente cambiado", async () => {
    const carla = (
      await bd.db
        .selectFrom("expedientes.usuarios")
        .select("id_lanzadera")
        .where("email", "=", TRAMITADORA)
        .executeTakeFirstOrThrow()
    ).id_lanzadera;
    expect((await cambiar(IND, { tipo: "acuerdo-marco" })).statusCode).toBe(200);
    const { rows } = await sql<{ idexpediente: number; usuario: number; fecha: string }>`
      SELECT idexpediente, idusuariocambio AS usuario,
             to_char(fechacambio, 'YYYY-MM-DD HH24:MI:SS') AS fecha
      FROM expedientes_legacy.tbultimocambio`.execute(bd.db);
    expect(rows).toEqual([{ idexpediente: IND, usuario: carla, fecha: "2026-12-14 11:00:00" }]);
    const cab = await sql<{ creacion: string | null }>`
      SELECT to_char(fechacreacion, 'YYYY-MM-DD HH24:MI:SS') AS creacion
      FROM expedientes_legacy.tbexpedientes WHERE idexpediente = ${IND}`.execute(bd.db);
    expect(cab.rows[0]?.creacion).toBe("2026-12-14 11:00:00");
  });

  it("si el registro falla, el cambio ya confirmado no se deshace", async () => {
    await sql`CREATE OR REPLACE FUNCTION expedientes_legacy.ct_fallo() RETURNS trigger
      LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'fallo de prueba'; END $$`.execute(bd.db);
    await sql`CREATE TRIGGER ct_fallo BEFORE INSERT ON expedientes_legacy.tbultimocambio
      FOR EACH ROW EXECUTE FUNCTION expedientes_legacy.ct_fallo()`.execute(bd.db);
    try {
      const res = await cambiar(IND, { tipo: "acuerdo-marco" });
      expect(res.statusCode, res.body).toBe(200);
      expect((await fila(IND))?.esam).toBe("Sí");
      const { rows } = await sql`SELECT 1 FROM expedientes_legacy.tbultimocambio`.execute(bd.db);
      expect(rows).toEqual([]);
    } finally {
      await sql`DROP TRIGGER IF EXISTS ct_fallo ON expedientes_legacy.tbultimocambio`.execute(
        bd.db,
      );
      await sql`DROP FUNCTION IF EXISTS expedientes_legacy.ct_fallo()`.execute(bd.db);
    }
  });
});

describe("buscar el padre (getColBusquedaParaCambio)", () => {
  const buscar = (q: string, headers: Record<string, string> = cookie) =>
    app.inject({
      method: "GET",
      url: `/api/cambiar-tipo/padres?q=${encodeURIComponent(q)}`,
      headers,
    });

  it("busca por Nº Exp., título o nemotécnico, sin distinguir mayúsculas ni tildes, con el tipo de cada uno", async () => {
    await sql`UPDATE expedientes_legacy.tbexpedientes SET titulo = 'Acuerdo de Cañones y Tácticas'
      WHERE idexpediente = ${AM_DESTINO}`.execute(bd.db);
    const porTitulo = await buscar("CAÑONES y TÁCTICAS");
    expect(porTitulo.statusCode, porTitulo.body).toBe(200);
    expect(porTitulo.json()).toEqual({
      padres: [
        {
          id: AM_DESTINO,
          tipo: "AM",
          codigo: `CT/${AM_DESTINO}`,
          titulo: "Acuerdo de Cañones y Tácticas",
          nemotecnico: `NEM${AM_DESTINO}`,
        },
      ],
      truncada: false,
    });
    const porCodigo = (await buscar("ct/920")).json();
    expect(porCodigo.padres.map((p: { id: number; tipo: string }) => [p.id, p.tipo])).toEqual([
      [AM_DESTINO, "AM"],
      [AM_PADRE, "AM"],
      [LOTE_LIBRE, "L"],
      [LOTE_CON, "L"],
      [BAS_LOTE, "B"],
      [BAS_AM, "B"],
      [IND, "C"],
      [AM_LIBRE, "AM"],
    ]);
    expect((await buscar(`nem${IND}`)).json().padres.map((p: { id: number }) => p.id)).toEqual([
      IND,
    ]);
  });

  it("sin palabra clave: 400 (el legacy no lista nada)", async () => {
    expect((await buscar("")).statusCode).toBe(400);
    expect((await buscar("   ")).statusCode).toBe(400);
  });

  it("solo para quien tramita", async () => {
    expect((await buscar("CT", await sesionDe(app, CONSULTA))).statusCode).toBe(403);
    expect(
      (await app.inject({ method: "GET", url: "/api/cambiar-tipo/padres?q=CT" })).statusCode,
    ).toBe(401);
  });
});
