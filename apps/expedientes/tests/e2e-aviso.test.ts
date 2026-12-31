import type { FastifyInstance } from "fastify";
import { sql } from "kysely";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { buildApp } from "../src/server/app.js";
import { crearAdaptadorAvisoE2E } from "../src/server/e2e-exportacion/index.js";
import { generarJsonE2E } from "../src/server/e2e-json/index.js";
import { sembrarUsuarios } from "../src/server/identidad/provisional/seed-usuarios.js";
import { createLogger, type StructuredLogEvent } from "../src/server/logging/index.js";
import { PASSWORD_PRUEBAS } from "./contrasena-pruebas.js";
import { limpiarEstado, SESSION_SECRET, sesionDe, TRAMITADORA } from "./helpers.js";
import { type BdTemporal, crearBd } from "./pg.js";

/*
 * Aviso de cambio a E2E (NotifyChange, modNotifyChangeE2E.bas:50-135): una escritura en un expediente
 * enlazado encola la familia («Auto»/«Pendiente») si su hash difiere de HashUltimaExportacion de la raíz y,
 * después, escribe HashActual de la raíz. La entrega y HashUltimaExportacion son de Automatización. Se
 * prueba por la API (hitos) y con el adaptador directamente para la concurrencia.
 */

let bd: BdTemporal;
let app: FastifyInstance;
let cookie: { cookie: string };
let stderr: string[];

const RAIZ = 9601;
const HIJO = 9602;
const LIBRE = 9603; // individual, sin enlazar
const NUEVO = 9604; // basado nuevo de la familia, sin enlazar ni ordinal
const FAMILIA = [RAIZ, HIJO];
const IDS = [RAIZ, HIJO, LIBRE, NUEVO];
const INSTANTE = new Date("2026-12-14T10:00:00Z"); // 11:00 en Madrid
const SECUENCIA = "expedientes_legacy.tbreservaordinale2ecola_id_seq";
/** `UsuarioRed` de la tramitadora de las pruebas: el meta.user del JSON (el Environ("USERNAME") del legacy). */
const USUARIO = "tramitadora01";

const hito = (descripcion: string, fecha: string) => ({
  descripcion,
  fecha,
  finGarantia: "2028-05-04",
  importe: 1,
});
const HITO_A = hito("Entrega", "2026-05-04");
const HITO_B = hito("Recepción", "2026-06-06");

async function crear(id: number, padre: number | null) {
  await sql`INSERT INTO expedientes_legacy.tbexpedientes
    (idexpediente, idexpedientepadre, titulo, codexp, nemotecnico, esam, eslote, esbasado, esexpediente)
    VALUES (${id}, ${padre}, ${`Título ${id}`}, ${`EXP/${id}`}, ${`EXP${id}`},
            'No', 'No', 'No', 'Sí')`.execute(bd.db);
}

async function enlazar(id: number, ordinal: number) {
  await sql`INSERT INTO expedientes_legacy.tbe2eenlaces
    (idexpediente, idusuarioalta, fechaalta, fechabaja, ordinale2e)
    VALUES (${id}, 1, '2026-12-01 09:00:00', NULL, ${ordinal})`.execute(bd.db);
  await sql`UPDATE expedientes_legacy.tbexpedientes SET ordinale2e = ${ordinal}
    WHERE idexpediente = ${id}`.execute(bd.db);
}

const logSilencioso = { info: () => {}, error: () => {} };
const avisador = () => crearAdaptadorAvisoE2E({ db: bd.db, ahora: () => INSTANTE });

/** La entrega de Automatización: la última fila pendiente de la raíz queda «Enviado» y su hash, en la raíz. */
const entregar = () =>
  bd.db.transaction().execute(async (trx) => {
    await sql`UPDATE expedientes_legacy.tbexpedientes SET hashultimaexportacion = (
        SELECT hashdetectado FROM expedientes_legacy.tbe2ecola
        WHERE idexpediente = ${RAIZ} AND estado = 'Pendiente' ORDER BY idcola DESC LIMIT 1)
      WHERE idexpediente = ${RAIZ}`.execute(trx);
    await sql`UPDATE expedientes_legacy.tbe2ecola
      SET estado = 'Enviado', fechaprocesado = '2026-12-14 11:05:00'
      WHERE idexpediente = ${RAIZ} AND estado = 'Pendiente'`.execute(trx);
  });

const eventos = (lineas: string[]): StructuredLogEvent[] =>
  lineas.map((linea) => JSON.parse(linea) as StructuredLogEvent);

async function montar(): Promise<FastifyInstance> {
  return buildApp({
    commit: "test",
    db: bd.db,
    sessionSecret: SESSION_SECRET,
    ahora: () => INSTANTE,
    logger: createLogger({
      serviceName: "expedientes-web",
      environment: "test",
      stdout: { write: () => {} },
      stderr: { write: (l) => stderr.push(l) },
    }),
  });
}

const nuevoHito = (id: number, cuerpo: object) =>
  app.inject({
    method: "POST",
    url: `/api/expedientes/${id}/hitos`,
    headers: cookie,
    payload: cuerpo as object,
  });

async function cola() {
  return (
    await sql<{
      idexpediente: number;
      ordinale2e: number;
      hashdetectado: string;
      fechadeteccion: string;
      tipoorigen: string;
      estado: string;
      fechaprocesado: string | null;
      idusuarioorigen: number | null;
      jsongenerado: string;
      errormessage: string | null;
      estadoimportacion: string;
      fechaverificacion: string | null;
      motivofallo: string | null;
    }>`SELECT idexpediente, ordinale2e, hashdetectado,
              to_char(fechadeteccion, 'YYYY-MM-DD HH24:MI:SS') AS fechadeteccion, tipoorigen, estado,
              fechaprocesado::text, idusuarioorigen, jsongenerado, errormessage, estadoimportacion,
              fechaverificacion::text, motivofallo
       FROM expedientes_legacy.tbe2ecola ORDER BY idcola`.execute(bd.db)
  ).rows;
}

async function hashes() {
  const { rows } = await sql<{ id: number; ultima: string | null; actual: string | null }>`
    SELECT idexpediente AS id, hashultimaexportacion AS ultima, hashactual AS actual
    FROM expedientes_legacy.tbexpedientes WHERE idexpediente = ANY(${[RAIZ, HIJO, LIBRE]}::int[])
    ORDER BY idexpediente`.execute(bd.db);
  return rows.map((r) => [r.id, r.ultima, r.actual]);
}

const hitosDe = async (id: number) =>
  (
    await sql<{ n: string }>`SELECT count(*) AS n FROM expedientes_legacy.tbexpedienteshitos
      WHERE idexpediente = ${id}`.execute(bd.db)
  ).rows[0]?.n;

beforeAll(async () => {
  bd = await crearBd();
  await sembrarUsuarios(bd.db, PASSWORD_PRUEBAS, PASSWORD_PRUEBAS);
  // `lanzadera_legacy.tbusuariosaplicaciones` (réplica 0017) está vacía: el JSON saca los responsables a null.
});
afterAll(async () => {
  await bd.cerrar();
});
beforeEach(async () => {
  await limpiarEstado(bd.db);
  for (const t of ["tbe2eenlaces", "tbe2ecola", "tbultimocambio"]) {
    await sql`DELETE FROM ${sql.table(`expedientes_legacy.${t}`)}`.execute(bd.db);
  }
  await sql`DELETE FROM expedientes_legacy.tbexpedienteshitos WHERE idexpediente = ANY(${IDS}::int[])`.execute(
    bd.db,
  );
  await sql`DELETE FROM expedientes_legacy.tbexpedientes WHERE idexpediente = ANY(${IDS}::int[])`.execute(
    bd.db,
  );
  await sql`UPDATE expedientes_legacy.tbexpedientes SET ordinale2e = NULL`.execute(bd.db);
  await crear(RAIZ, null);
  await crear(HIJO, RAIZ);
  await crear(LIBRE, null);
  await enlazar(RAIZ, 1);
  await enlazar(HIJO, 2);
  await sql`SELECT setval(${SECUENCIA}, 100, true)`.execute(bd.db);
  stderr = [];
  app = await montar();
  cookie = await sesionDe(app, TRAMITADORA);
});
afterEach(async () => {
  await app.close();
});

describe("Aviso de cambio", () => {
  it("un cambio en un expediente enlazado encola la familia: fila Auto/Pendiente completa y HashActual de la raíz", async () => {
    await sql`UPDATE expedientes_legacy.tbexpedientes SET hashultimaexportacion = 'entregado'
      WHERE idexpediente = ${RAIZ}`.execute(bd.db);
    // El aviso llega por un miembro que no es la raíz: la fila y los hashes son de la raíz.
    const res = await nuevoHito(HIJO, HITO_A);
    expect(res.statusCode, res.body).toBeLessThan(300);

    const esperado = await generarJsonE2E(bd.db, FAMILIA, {
      generadoEn: INSTANTE,
      usuario: USUARIO,
      ordinal: 101,
    });
    expect(esperado.json).toContain("Entrega");
    expect(esperado.json).toContain(`"user": "${USUARIO}"`);
    expect(await cola()).toEqual([
      {
        idexpediente: RAIZ,
        ordinale2e: 101, // de la secuencia
        hashdetectado: esperado.hash,
        fechadeteccion: "2026-12-14 11:00:00",
        tipoorigen: "Auto",
        estado: "Pendiente",
        fechaprocesado: null,
        idusuarioorigen: null, // el legacy pasa 0 (ManualE2EExport.bas:134)
        jsongenerado: esperado.json,
        errormessage: null,
        estadoimportacion: "Pendiente",
        fechaverificacion: null,
        motivofallo: null,
      },
    ]);
    expect(await hashes()).toEqual([
      [RAIZ, "entregado", esperado.hash],
      [HIJO, null, null],
      [LIBRE, null, null],
    ]);
    expect(eventos(stderr)).toEqual([]);
  });

  it("entregada la fila por Automatización, un aviso sin cambios no encola nada, tampoco por un hijo", async () => {
    await nuevoHito(RAIZ, HITO_A);
    expect(await cola()).toHaveLength(1);
    await entregar();
    const antes = { cola: await cola(), hashes: await hashes() };
    expect(antes.cola[0]).toMatchObject({ estado: "Enviado" });

    // Mismo hito, misma fecha: se reescribe con otro id interno, pero el JSON es el mismo.
    const { rows: sustituir } = await sql`SELECT idhitoexpediente AS id, descripcion, importe,
        to_char(fechagarantiahito, 'YYYY-MM-DD') AS "finGarantia"
      FROM expedientes_legacy.tbexpedienteshitos WHERE idexpediente = ${RAIZ}`.execute(bd.db);
    const res = await nuevoHito(RAIZ, { ...HITO_A, sustituir });
    expect(res.statusCode, res.body).toBeLessThan(300);
    await avisador().avisar({ expediente: HIJO, log: logSilencioso });

    expect(await cola()).toEqual(antes.cola);
    expect(await hashes()).toEqual(antes.hashes);
  });

  it("dos cambios antes de la entrega dejan dos filas pendientes, con otro ordinal y otro hash", async () => {
    await nuevoHito(RAIZ, HITO_A);
    const res = await nuevoHito(HIJO, HITO_B);
    expect(res.statusCode, res.body).toBeLessThan(300);

    const filas = await cola();
    expect(filas.map((f) => [f.idexpediente, f.ordinale2e, f.estado])).toEqual([
      [RAIZ, 101, "Pendiente"],
      [RAIZ, 102, "Pendiente"],
    ]);
    expect(filas[1]?.hashdetectado).not.toBe(filas[0]?.hashdetectado);
    expect(await hashes()).toEqual([
      [RAIZ, null, filas[1]?.hashdetectado],
      [HIJO, null, null],
      [LIBRE, null, null],
    ]);
  });

  it("un expediente sin enlazar (o con el enlace dado de baja) no exporta nada", async () => {
    const res = await nuevoHito(LIBRE, HITO_A);
    expect(res.statusCode, res.body).toBeLessThan(300);
    await sql`UPDATE expedientes_legacy.tbe2eenlaces SET fechabaja = '2026-12-02 09:00:00'
      WHERE idexpediente = ${HIJO}`.execute(bd.db);
    expect((await nuevoHito(HIJO, HITO_B)).statusCode).toBeLessThan(300);

    expect(await cola()).toEqual([]);
    expect(await hashes()).toEqual([
      [RAIZ, null, null],
      [HIJO, null, null],
      [LIBRE, null, null],
    ]);
  });

  it("si no se puede encolar: lo guardado se mantiene, sin fila, HashActual sin cambiar y un ERROR", async () => {
    await sql`ALTER TABLE expedientes_legacy.tbe2ecola
      ADD CONSTRAINT t_fallo CHECK (idexpediente <> ${sql.raw(String(RAIZ))})`.execute(bd.db);
    try {
      const res = await nuevoHito(RAIZ, HITO_A);
      expect(res.statusCode, res.body).toBeLessThan(300);
    } finally {
      await sql`ALTER TABLE expedientes_legacy.tbe2ecola DROP CONSTRAINT t_fallo`.execute(bd.db);
    }

    expect(await hitosDe(RAIZ)).toBe("1");
    expect(await cola()).toEqual([]);
    expect(await hashes()).toEqual([
      [RAIZ, null, null],
      [HIJO, null, null],
      [LIBRE, null, null],
    ]);
    const errores = eventos(stderr).filter(
      (e) => e.log.level === "ERROR" && e.message.includes("encolar para E2E el cambio"),
    );
    expect(errores).toHaveLength(1);
    expect(errores[0]?.details).toMatchObject({ expediente: RAIZ });
  });

  it("los avisos simultáneos de la misma familia se serializan: una fila cada uno, sin errores", async () => {
    const errores: string[] = [];
    const log = { info: () => {}, error: (_o: object, m: string) => errores.push(m) };
    const aviso = avisador();
    await Promise.all([
      aviso.avisar({ expediente: RAIZ, log }),
      aviso.avisar({ expediente: HIJO, log }),
      aviso.avisar({ expediente: RAIZ, log }),
    ]);

    expect(errores).toEqual([]);
    const filas = await cola();
    expect(filas.map((f) => f.ordinale2e)).toEqual([101, 102, 103]);
    expect(new Set(filas.map((f) => f.hashdetectado)).size).toBe(1);
  });

  it("un miembro de la familia sin ordinal recibe un nextval de la secuencia antes de exportar y el JSON no lleva OrdinalE2E null", async () => {
    await sql`SELECT setval('expedientes_legacy.tbexpedientes_ordinale2e_seq', 40)`.execute(bd.db);
    await crear(NUEVO, RAIZ);
    const res = await nuevoHito(RAIZ, HITO_A);
    expect(res.statusCode, res.body).toBeLessThan(300);

    // El máximo era 2 (RAIZ=1, HIJO=2) y la secuencia está en 40: el nuevo recibe 41 (no MAX+1) en
    // TbExpedientes y no se crea enlace.
    const { rows } = await sql<{ o: number | null }>`SELECT ordinale2e AS o
      FROM expedientes_legacy.tbexpedientes WHERE idexpediente = ${NUEVO}`.execute(bd.db);
    expect(rows[0]?.o).toBe(41);
    const enlaces = await sql`SELECT 1 FROM expedientes_legacy.tbe2eenlaces
      WHERE idexpediente = ${NUEVO}`.execute(bd.db);
    expect(enlaces.rows).toEqual([]);

    const filas = await cola();
    expect(filas).toHaveLength(1);
    const json = filas[0]?.jsongenerado ?? "";
    expect(json).not.toMatch(/"OrdinalE2E": null/);
    expect(json).toContain('"OrdinalE2E": 41');
    const esperado = await generarJsonE2E(bd.db, [RAIZ, HIJO, NUEVO], {
      generadoEn: INSTANTE,
      usuario: USUARIO,
      ordinal: 101,
    });
    expect(json).toBe(esperado.json);
    expect(eventos(stderr)).toEqual([]);
  });

  it("un expediente que no existe no lanza ni escribe nada", async () => {
    const errores: string[] = [];
    await avisador().avisar({
      expediente: 987654321,
      log: { info: () => {}, error: (_o, m) => errores.push(m) },
    });
    expect(errores).toEqual([]);
    expect(await cola()).toEqual([]);
    expect(await hashes()).toEqual([
      [RAIZ, null, null],
      [HIJO, null, null],
      [LIBRE, null, null],
    ]);
  });

  it("enlazar un miembro nuevo y dos avisos de la misma familia a la vez terminan sin error ni interbloqueo, con una fila cada uno", async () => {
    await crear(NUEVO, RAIZ);
    await sql`INSERT INTO expedientes_legacy.tbexpedienteshitos
      (idexpediente, descripcion, fechahito) VALUES (${RAIZ}, 'Entrega', '2026-05-04')`.execute(
      bd.db,
    );
    const errores: string[] = [];
    const log = { info: () => {}, error: (_o: object, m: string) => errores.push(m) };
    const aviso = avisador();
    const [enlace] = await Promise.all([
      app.inject({ method: "POST", url: `/api/expedientes/${NUEVO}/e2e`, headers: cookie }),
      aviso.avisar({ expediente: RAIZ, log }),
      aviso.avisar({ expediente: HIJO, log }),
    ]);

    expect(enlace.statusCode, enlace.body).toBe(200);
    expect(errores).toEqual([]);
    expect(eventos(stderr)).toEqual([]);
    const filas = await cola();
    expect(filas).toHaveLength(3);
  });
});
