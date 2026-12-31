import { randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import type { FastifyInstance } from "fastify";
import { sql } from "kysely";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { buildApp } from "../src/server/app.js";
import { createDb } from "../src/server/db.js";
import { generarJsonE2E } from "../src/server/e2e-json/index.js";
import { sembrarUsuarios } from "../src/server/identidad/provisional/seed-usuarios.js";
import { createLogger } from "../src/server/logging/index.js";
import { sembrar } from "../src/server/seed-datos.js";
import { MENSAJES_E2E } from "../src/shared/e2e.js";
import { PASSWORD_PRUEBAS } from "./contrasena-pruebas.js";
import { limpiarEstado, SESSION_SECRET, sesionDe, TRAMITADORA } from "./helpers.js";
import { type BdTemporal, crearBd } from "./pg.js";

/*
 * Exportación al enlazar (E2EQueue_EnqueueFamilySnapshot, ManualE2EExport.bas:78-160): Enlazar deja la
 * fila de TbE2ECola «Pendiente», dentro de su transacción y sin tocar los hashes de la raíz. La entrega es
 * del proceso de Automatización.
 */

let bd: BdTemporal;
let app: FastifyInstance;
let cookie: { cookie: string };

const RAIZ = 9401;
const HIJO = 9402;
const OTRO = 9403; // individual, otra familia
const FAMILIA = [RAIZ, HIJO];
const IDS = [RAIZ, HIJO, OTRO];
const INSTANTE = new Date("2026-12-14T10:00:00Z"); // 11:00 en Madrid
const SECUENCIA = "expedientes_legacy.tbreservaordinale2ecola_id_seq";

async function crear(id: number, flags: [string, string, string, string], padre: number | null) {
  const [esam, eslote, esbasado, esexpediente] = flags;
  await sql`INSERT INTO expedientes_legacy.tbexpedientes
    (idexpediente, idexpedientepadre, titulo, codexp, nemotecnico, esam, eslote, esbasado, esexpediente)
    VALUES (${id}, ${padre}, ${`Título ${id}`}, ${`EXP/${id}`}, ${`EXP${id}`},
            ${esam}, ${eslote}, ${esbasado}, ${esexpediente})`.execute(bd.db);
}

async function fijarSecuencia(valor: number) {
  await sql`SELECT setval(${SECUENCIA}, ${valor}, true)`.execute(bd.db);
}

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
      idusuarioorigen: number;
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

/** Todo lo que el enlace puede tocar (sin la secuencia, que no se deshace). */
async function instantanea() {
  const e = await sql`SELECT * FROM expedientes_legacy.tbexpedientes
    WHERE idexpediente = ANY(${IDS}::int[]) ORDER BY idexpediente`.execute(bd.db);
  const l = await sql`SELECT * FROM expedientes_legacy.tbe2eenlaces ORDER BY idenlace`.execute(
    bd.db,
  );
  const q = await sql`SELECT * FROM expedientes_legacy.tbe2ecola ORDER BY idcola`.execute(bd.db);
  return JSON.stringify([e.rows, l.rows, q.rows]);
}

const alternar = (id: number) =>
  app.inject({ method: "POST", url: `/api/expedientes/${id}/e2e`, headers: cookie });

async function usuarioRedDeTramitadora(): Promise<string> {
  const u = await bd.db
    .selectFrom("expedientes.usuarios")
    .select(["usuario_red", "id_lanzadera"])
    .where("email", "=", TRAMITADORA)
    .executeTakeFirstOrThrow();
  if (!u.usuario_red) throw new Error("Tramitadora 01 sin usuario de red");
  return u.usuario_red;
}

beforeAll(async () => {
  bd = await crearBd();
  await sembrar(bd.db);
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
  await sql`DELETE FROM expedientes_legacy.tbexpedientes WHERE idexpediente = ANY(${IDS}::int[])`.execute(
    bd.db,
  );
  await sql`UPDATE expedientes_legacy.tbexpedientes SET ordinale2e = NULL`.execute(bd.db);
  await crear(RAIZ, ["Sí", "No", "No", "No"], null);
  await crear(HIJO, ["No", "Sí", "No", "No"], RAIZ);
  await crear(OTRO, ["No", "No", "No", "Sí"], null);
  await fijarSecuencia(100);
  await sembrarUsuarios(bd.db, PASSWORD_PRUEBAS, PASSWORD_PRUEBAS);
  app = await buildApp({
    commit: "test",
    db: bd.db,
    sessionSecret: SESSION_SECRET,
    ahora: () => INSTANTE,
  });
  cookie = await sesionDe(app, TRAMITADORA);
});
afterEach(async () => {
  await app.close();
});

describe("Enlazar encola la familia", () => {
  it("deja una única fila Auto/Pendiente completa y no toca los hashes de la raíz", async () => {
    // Lo que dejó la última entrega de Automatización: solo ella lo cambia.
    await sql`UPDATE expedientes_legacy.tbexpedientes
      SET hashultimaexportacion = 'entregado', hashactual = 'detectado'
      WHERE idexpediente = ${RAIZ}`.execute(bd.db);
    const res = await alternar(HIJO);
    expect(res.statusCode, res.body).toBe(200);

    const lanzadera = (
      await bd.db
        .selectFrom("expedientes.usuarios")
        .select("id_lanzadera")
        .where("email", "=", TRAMITADORA)
        .executeTakeFirstOrThrow()
    ).id_lanzadera;
    const esperado = await generarJsonE2E(bd.db, FAMILIA, {
      generadoEn: INSTANTE,
      usuario: await usuarioRedDeTramitadora(),
      ordinal: 101,
    });
    expect(await cola()).toEqual([
      {
        idexpediente: RAIZ,
        ordinale2e: 101, // de la secuencia, no de MAX+1
        hashdetectado: esperado.hash,
        fechadeteccion: "2026-12-14 11:00:00",
        tipoorigen: "Auto",
        estado: "Pendiente",
        fechaprocesado: null,
        idusuarioorigen: lanzadera,
        jsongenerado: esperado.json,
        errormessage: null,
        estadoimportacion: "Pendiente",
        fechaverificacion: null,
        motivofallo: null,
      },
    ]);

    const hashes = await sql<{ id: number; h: string | null; a: string | null }>`
      SELECT idexpediente AS id, hashultimaexportacion AS h, hashactual AS a
      FROM expedientes_legacy.tbexpedientes
      WHERE idexpediente = ANY(${IDS}::int[]) ORDER BY idexpediente`.execute(bd.db);
    expect(hashes.rows).toEqual([
      { id: RAIZ, h: "entregado", a: "detectado" },
      { id: HIJO, h: null, a: null },
      { id: OTRO, h: null, a: null },
    ]);
  });

  it("una secuencia por detrás de filas escritas por Access (MAX+1): reintenta con el siguiente valor", async () => {
    for (const o of [101, 102]) {
      await sql`INSERT INTO expedientes_legacy.tbe2ecola
        (idexpediente, ordinale2e, fechadeteccion, tipoorigen, estado, estadoimportacion)
        VALUES (${OTRO}, ${o}, '2026-01-01 00:00:00', 'Auto', 'Pendiente', 'Pendiente')`.execute(
        bd.db,
      );
    }
    const res = await alternar(RAIZ);
    expect(res.statusCode, res.body).toBe(200);
    const filas = await cola();
    expect(filas.map((f) => [f.idexpediente, f.ordinale2e])).toEqual([
      [OTRO, 101],
      [OTRO, 102],
      [RAIZ, 103],
    ]);
    // El meta del JSON lleva el ordinal definitivo, no el del intento fallido.
    expect(filas[2]?.jsongenerado).toContain('"IDExportacion": 103');
  });

  it("agotados los reintentos (3): 409 pidiendo reintentar y todo deshecho", async () => {
    for (const o of [101, 102, 103, 104]) {
      await sql`INSERT INTO expedientes_legacy.tbe2ecola
        (idexpediente, ordinale2e, fechadeteccion, tipoorigen, estado, estadoimportacion)
        VALUES (${OTRO}, ${o}, '2026-01-01 00:00:00', 'Auto', 'Pendiente', 'Pendiente')`.execute(
        bd.db,
      );
    }
    const antes = await instantanea();
    const res = await alternar(RAIZ);
    expect(res.statusCode, res.body).toBe(409);
    expect(res.json().error).toBe(MENSAJES_E2E.choqueOrdinal);
    expect(await instantanea()).toBe(antes);
  });

  it("si no se puede encolar, se deshace el enlace entero (un 23505 ajeno al ordinal no se reintenta): 500", async () => {
    await sql`CREATE UNIQUE INDEX t_ajeno ON expedientes_legacy.tbe2ecola (idexpediente)`.execute(
      bd.db,
    );
    await sql`INSERT INTO expedientes_legacy.tbe2ecola
      (idexpediente, ordinale2e, fechadeteccion, tipoorigen, estado, estadoimportacion)
      VALUES (${RAIZ}, 5, '2026-01-01 00:00:00', 'Auto', 'Pendiente', 'Pendiente')`.execute(bd.db);
    try {
      const antes = await instantanea();
      const res = await alternar(RAIZ);
      expect(res.statusCode, res.body).toBe(500);
      expect(await instantanea()).toBe(antes);
    } finally {
      await sql`DROP INDEX expedientes_legacy.t_ajeno`.execute(bd.db);
    }
  });

  it("una fila sin ordinal, como la inserta Automatización, toma el siguiente del mismo contador", async () => {
    expect((await alternar(RAIZ)).statusCode).toBe(200);
    await sql`INSERT INTO expedientes_legacy.tbe2ecola
      (idexpediente, fechadeteccion, tipoorigen, estado, estadoimportacion)
      VALUES (${OTRO}, '2026-01-01 00:00:00', 'Auto', 'Pendiente', 'Pendiente')`.execute(bd.db);
    expect((await alternar(OTRO)).statusCode).toBe(200);
    expect((await cola()).map((f) => [f.idexpediente, f.ordinale2e])).toEqual([
      [RAIZ, 101],
      [OTRO, 102],
      [OTRO, 103],
    ]);
  });

  it("con el rol de la web basta USAGE sobre el contador; sin él, 500, el motivo en el registro y todo deshecho", async () => {
    const permiso = `GRANT USAGE ON SEQUENCE ${SECUENCIA} TO <rol_web>;`;
    const lista = readFileSync(new URL("../scripts/cert/grants-web.sql", import.meta.url), "utf8");
    expect(lista).toContain(permiso);
    const rol = `web_e2e_${randomBytes(4).toString("hex")}`;
    const conceder = (texto: string) => sql.raw(texto.replaceAll("<rol_web>", rol)).execute(bd.db);
    await sql.raw(`CREATE ROLE ${rol}`).execute(bd.db);
    const db = createDb(`${bd.url}?options=${encodeURIComponent(`-c role=${rol}`)}`);
    const errores: string[] = [];
    const appRol = await buildApp({
      commit: "test",
      db,
      sessionSecret: SESSION_SECRET,
      ahora: () => INSTANTE,
      logger: createLogger({
        serviceName: "expedientes-web",
        environment: "test",
        stdout: { write: () => {} },
        stderr: { write: (l) => errores.push(l) },
      }),
    });
    const enlazar = () =>
      appRol.inject({ method: "POST", url: `/api/expedientes/${RAIZ}/e2e`, headers: cookie });
    try {
      // Tampoco el permiso de la secuencia anterior: la web ya no la usa.
      await conceder(
        lista.replace(permiso, "").replace(/^GRANT .*tbe2ecola_ordinale2e_seq.*$/m, ""),
      );
      const antes = await instantanea();
      const sin = await enlazar();
      expect(sin.statusCode, sin.body).toBe(500);
      // El registro no lleva el mensaje de PostgreSQL, por diseño: sí el código y dónde falló.
      expect(errores.join("")).toMatch(/"code":"42501".*insertarFilaColaE2E/);
      expect(await instantanea()).toBe(antes);

      await conceder(permiso);
      const con = await enlazar();
      expect(con.statusCode, con.body).toBe(200);
      expect((await cola()).map((f) => f.ordinale2e)).toEqual([101]);
    } finally {
      await appRol.close();
      await db.destroy();
      await sql.raw(`DROP OWNED BY ${rol}`).execute(bd.db);
      await sql.raw(`DROP ROLE ${rol}`).execute(bd.db);
    }
  });

  it("desvincular no toca la cola", async () => {
    await alternar(RAIZ);
    const antes = JSON.stringify(await cola());
    const res = await alternar(HIJO);
    expect(res.json()).toMatchObject({ accion: "desvincular", enlazado: false });
    expect(JSON.stringify(await cola())).toBe(antes);
  });
});
