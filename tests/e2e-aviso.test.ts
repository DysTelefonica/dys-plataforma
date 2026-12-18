import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { FastifyInstance } from "fastify";
import { sql } from "kysely";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { buildApp } from "../src/server/app.js";
import { crearAdaptadorAvisoE2E } from "../src/server/e2e-exportacion/index.js";
import { generarJsonE2E } from "../src/server/e2e-json/index.js";
import { adaptadorEntregaCarpeta } from "../src/server/entrega-e2e/carpeta.js";
import { sembrarUsuarios } from "../src/server/identidad/provisional/seed-usuarios.js";
import { createLogger, type StructuredLogEvent } from "../src/server/logging/index.js";
import { limpiarEstado, SESSION_SECRET, sesionDe, TRAMITADORA } from "./helpers.js";
import { type BdTemporal, crearBd } from "./pg.js";

/*
 * Aviso de cambio a E2E (NotifyChange, modNotifyChangeE2E.bas:50-135, con el contrato de entrega de
 * odd/tasks/e2e-exportador.md L13-L16): con la carpeta de entrada de E2E configurada, una escritura en
 * un expediente enlazado exporta la familia si su hash cambió: fila «Enviado» en TbE2ECola, fichero en
 * la carpeta, HashUltimaExportacion y HashActual de la raíz. Se prueba por la API (hitos) y con el
 * adaptador directamente para la concurrencia.
 */

let bd: BdTemporal;
let app: FastifyInstance;
let cookie: { cookie: string };
let carpeta: string;
let stderr: string[];

const RAIZ = 9601;
const HIJO = 9602;
const LIBRE = 9603; // individual, sin enlazar
const NUEVO = 9604; // basado nuevo de la familia, sin enlazar ni ordinal
const FAMILIA = [RAIZ, HIJO];
const IDS = [RAIZ, HIJO, LIBRE, NUEVO];
const INSTANTE = new Date("2026-12-14T10:00:00Z"); // 11:00 en Madrid
const SECUENCIA = "expedientes_legacy.tbe2ecola_ordinale2e_seq";
/** `UsuarioRed` de la tramitadora de las pruebas: el meta.user del JSON (el Environ("USERNAME") del legacy). */
const USUARIO = "persona.prueba06";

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
const avisador = () =>
  crearAdaptadorAvisoE2E({
    db: bd.db,
    entrega: adaptadorEntregaCarpeta(carpeta),
    ahora: () => INSTANTE,
  });

const eventos = (lineas: string[]): StructuredLogEvent[] =>
  lineas.map((linea) => JSON.parse(linea) as StructuredLogEvent);

async function montar(opciones: { carpeta?: string } = {}): Promise<FastifyInstance> {
  return buildApp({
    commit: "test",
    db: bd.db,
    sessionSecret: SESSION_SECRET,
    ahora: () => INSTANTE,
    ...(opciones.carpeta !== undefined && { carpetaEntradaE2E: opciones.carpeta }),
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
      fechaprocesado: string;
      idusuarioorigen: number | null;
      jsongenerado: string;
      estadoimportacion: string;
    }>`SELECT idexpediente, ordinale2e, hashdetectado,
              to_char(fechadeteccion, 'YYYY-MM-DD HH24:MI:SS') AS fechadeteccion, tipoorigen, estado,
              to_char(fechaprocesado, 'YYYY-MM-DD HH24:MI:SS') AS fechaprocesado, idusuarioorigen,
              jsongenerado, estadoimportacion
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
  await sembrarUsuarios(bd.db);
  // Lanzadera no está en la réplica: el JSON lee de ella los responsables (vacía, salen a null).
  await sql`CREATE SCHEMA lanzadera_legacy`.execute(bd.db);
  await sql`CREATE TABLE lanzadera_legacy.tbusuariosaplicaciones (
      id integer PRIMARY KEY, correousuario varchar(255), nombre varchar(255))`.execute(bd.db);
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
  carpeta = mkdtempSync(join(tmpdir(), "e2e-aviso-"));
  stderr = [];
  app = await montar({ carpeta });
  cookie = await sesionDe(app, TRAMITADORA);
});
afterEach(async () => {
  await app.close();
  rmSync(carpeta, { recursive: true, force: true });
});

describe("Aviso de cambio con la exportación real", () => {
  it("un cambio en un expediente enlazado exporta la familia: fila, fichero y hashes de la raíz", async () => {
    // El aviso llega por un miembro que no es la raíz: la fila y los hashes son de la raíz.
    const res = await nuevoHito(HIJO, HITO_A);
    expect(res.statusCode, res.body).toBeLessThan(300);

    const filas = await cola();
    expect(filas).toHaveLength(1);
    const fila = filas[0];
    if (!fila) throw new Error("sin fila");
    // IDUsuarioOrigen Null (el legacy pasa 0, ManualE2EExport.bas:134); ordinal de la secuencia.
    expect(fila).toMatchObject({
      idexpediente: RAIZ,
      ordinale2e: 101,
      tipoorigen: "Auto",
      estado: "Enviado",
      estadoimportacion: "Pendiente",
      fechadeteccion: "2026-12-14 11:00:00",
      fechaprocesado: "2026-12-14 11:00:00",
      idusuarioorigen: null,
    });

    const esperado = await generarJsonE2E(bd.db, FAMILIA, {
      generadoEn: INSTANTE,
      usuario: USUARIO,
      ordinal: 101,
    });
    expect(fila.jsongenerado).toBe(esperado.json);
    expect(fila.hashdetectado).toBe(esperado.hash);
    expect(esperado.json).toContain("Entrega");

    const nombre = `${RAIZ}_101_20261214110000.json`;
    expect(readdirSync(carpeta)).toEqual([nombre]);
    const bytes = readFileSync(join(carpeta, nombre));
    expect(bytes.equals(Buffer.from(esperado.json, "utf8"))).toBe(true);

    expect(await hashes()).toEqual([
      [RAIZ, esperado.hash, esperado.hash],
      [HIJO, null, null],
      [LIBRE, null, null],
    ]);
    expect(eventos(stderr)).toEqual([]);
  });

  it("el meta.user del fichero entregado es el UsuarioRed del sujeto", async () => {
    const res = await nuevoHito(HIJO, HITO_A);
    expect(res.statusCode, res.body).toBeLessThan(300);

    const [nombre] = readdirSync(carpeta);
    const json = readFileSync(join(carpeta, nombre as string), "utf8");
    expect(json).toContain(`"user": "${USUARIO}"`);
    expect(json).not.toContain("expedientes-web");
  });

  it("otra escritura que no cambia lo exportado no vuelve a exportar", async () => {
    await nuevoHito(RAIZ, HITO_A);
    const antes = { cola: await cola(), hashes: await hashes(), ficheros: readdirSync(carpeta) };
    expect(antes.cola).toHaveLength(1);

    // Mismo hito, misma fecha: se reescribe con otro id interno, pero el JSON es el mismo.
    const res = await nuevoHito(RAIZ, HITO_A);
    expect(res.statusCode, res.body).toBeLessThan(300);

    expect(await cola()).toEqual(antes.cola);
    expect(await hashes()).toEqual(antes.hashes);
    expect(readdirSync(carpeta)).toEqual(antes.ficheros);
  });

  it("una escritura que cambia lo exportado registra una segunda fila con otro ordinal y hash", async () => {
    await nuevoHito(RAIZ, HITO_A);
    const res = await nuevoHito(HIJO, HITO_B);
    expect(res.statusCode, res.body).toBeLessThan(300);

    const filas = await cola();
    expect(filas.map((f) => [f.idexpediente, f.ordinale2e, f.estado])).toEqual([
      [RAIZ, 101, "Enviado"],
      [RAIZ, 102, "Enviado"],
    ]);
    expect(filas[1]?.hashdetectado).not.toBe(filas[0]?.hashdetectado);
    expect(readdirSync(carpeta).sort()).toEqual([
      `${RAIZ}_101_20261214110000.json`,
      `${RAIZ}_102_20261214110000.json`,
    ]);
    expect(await hashes()).toEqual([
      [RAIZ, filas[1]?.hashdetectado, filas[1]?.hashdetectado],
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
    expect(readdirSync(carpeta)).toEqual([]);
    expect(await hashes()).toEqual([
      [RAIZ, null, null],
      [HIJO, null, null],
      [LIBRE, null, null],
    ]);
  });

  it("si la entrega falla: lo guardado se mantiene, sin fila, sin fichero, HashActual sin cambiar y un ERROR", async () => {
    await app.close();
    app = await montar({ carpeta: join(carpeta, "no-existe") });
    cookie = await sesionDe(app, TRAMITADORA);
    stderr.length = 0;

    const res = await nuevoHito(RAIZ, HITO_A);
    expect(res.statusCode, res.body).toBeLessThan(300);

    expect(await hitosDe(RAIZ)).toBe("1");
    expect(await cola()).toEqual([]);
    expect(readdirSync(carpeta)).toEqual([]);
    expect(await hashes()).toEqual([
      [RAIZ, null, null],
      [HIJO, null, null],
      [LIBRE, null, null],
    ]);
    const errores = eventos(stderr).filter(
      (e) => e.log.level === "ERROR" && e.message.includes("exportar a E2E el cambio"),
    );
    expect(errores).toHaveLength(1);
    expect(errores[0]?.details).toMatchObject({ expediente: RAIZ });
  });

  it("dos avisos simultáneos de la misma familia exportan una sola vez", async () => {
    // Un cambio ya confirmado y sin exportar; dos avisos a la vez por miembros distintos.
    await sql`INSERT INTO expedientes_legacy.tbexpedienteshitos
      (idexpediente, descripcion, fechahito) VALUES (${RAIZ}, 'Entrega', '2026-05-04')`.execute(
      bd.db,
    );
    const aviso = avisador();
    const log = logSilencioso;
    await Promise.all([
      aviso.avisar({ expediente: RAIZ, log }),
      aviso.avisar({ expediente: HIJO, log }),
      aviso.avisar({ expediente: RAIZ, log }),
    ]);

    expect(await cola()).toHaveLength(1);
    expect(readdirSync(carpeta)).toHaveLength(1);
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

  it("tras exportar por la raíz, un aviso por un hijo sin cambios no exporta nada", async () => {
    await nuevoHito(RAIZ, HITO_A);
    const antes = { cola: await cola(), hashes: await hashes(), ficheros: readdirSync(carpeta) };
    expect(antes.cola).toHaveLength(1);

    await avisador().avisar({ expediente: HIJO, log: logSilencioso });

    expect(await cola()).toEqual(antes.cola);
    expect(await hashes()).toEqual(antes.hashes);
    expect(readdirSync(carpeta)).toEqual(antes.ficheros);
  });

  it("un expediente que no existe no lanza ni escribe nada", async () => {
    const errores: string[] = [];
    await avisador().avisar({
      expediente: 987654321,
      log: { info: () => {}, error: (_o, m) => errores.push(m) },
    });
    expect(errores).toEqual([]);
    expect(await cola()).toEqual([]);
    expect(readdirSync(carpeta)).toEqual([]);
    expect(await hashes()).toEqual([
      [RAIZ, null, null],
      [HIJO, null, null],
      [LIBRE, null, null],
    ]);
  });

  it("enlazar un miembro nuevo y dos avisos de la misma familia a la vez terminan sin error ni interbloqueo, con tantos ficheros como filas", async () => {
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
    expect(filas.length).toBeGreaterThanOrEqual(1);
    expect(readdirSync(carpeta)).toHaveLength(filas.length);
  });
});

describe("sin carpeta configurada", () => {
  it("la aplicación mantiene el adaptador del MVP: no exporta ni escribe hashes", async () => {
    await app.close();
    app = await montar();
    cookie = await sesionDe(app, TRAMITADORA);

    const res = await nuevoHito(RAIZ, HITO_A);
    expect(res.statusCode, res.body).toBeLessThan(300);

    expect(await hitosDe(RAIZ)).toBe("1");
    expect(await cola()).toEqual([]);
    expect(readdirSync(carpeta)).toEqual([]);
    expect((await hashes()).every(([, ultima, actual]) => ultima === null && actual === null)).toBe(
      true,
    );
  });
});
