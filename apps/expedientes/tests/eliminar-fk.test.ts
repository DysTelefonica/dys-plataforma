import type { FastifyInstance } from "fastify";
import { sql } from "kysely";
import pg from "pg";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { buildApp } from "../src/server/app.js";
import type {
  PuertoUsoExpediente,
  UsoAplicacion,
} from "../src/server/dependencias-externas/puerto.js";
import { crearAdaptadorDependencias } from "../src/server/dependencias-externas/real.js";
import { sembrarUsuarios } from "../src/server/identidad/provisional/seed-usuarios.js";
import { createLogger, type StructuredLogEvent } from "../src/server/logging/index.js";
import { sembrar } from "../src/server/seed-datos.js";
import { USO_CONCURRENTE } from "../src/shared/eliminar.js";
import { PASSWORD_PRUEBAS } from "./contrasena-pruebas.js";
import { limpiarEstado, SESSION_SECRET, sesionDe, TRAMITADORA } from "./helpers.js";
import { type BdTemporal, crearBd } from "./pg.js";

/*
 * Baja con las claves ajenas hacia tbexpedientes (réplica 0020, odd/tasks/fk-idexpediente.md S3 y S4, L2): el DELETE que
 * una clave ajena rechaza (23503) se traduce a 409, nunca a 500, tras un ROLLBACK TO SAVEPOINT y un recuento en la
 * misma transacción. Datos sintéticos en el rango 9.500.000.
 *
 * La baja bloquea la fila del expediente (FOR UPDATE) antes de contar, y cualquier INSERT de otra conexión que
 * referencie ese expediente espera a ese bloqueo (la clave ajena toma FOR KEY SHARE sobre el padre): el uso «insertado
 * entre el recuento y el DELETE» no se puede producir tal cual. Por eso el 23503 se provoca con un recuento atrasado
 * (un puerto de prueba cuya primera respuesta es la de antes de que la fila existiera) sobre una fila ya confirmada por
 * otra conexión, y el caso de la carrera real (S4) comprueba que la otra aplicación espera y es ella la que falla.
 */

const X = 9_500_001;
const HIJO = 9_500_001;
const RUTA = "/api/expedientes";
const RESUMEN = "Este expediente se usa en otras aplicaciones y no se puede eliminar: ";

let bd: BdTemporal;
let app: FastifyInstance;
let cookie: { cookie: string };
let stdout: string[];

const logger = () =>
  createLogger({
    serviceName: "expedientes-web",
    environment: "test",
    stdout: { write: (l) => stdout.push(l) },
    stderr: { write: () => {} },
  });

/** Un puerto de prueba: `respuesta(n, real)` decide qué devuelve la n-ésima consulta (1, 2…). */
function puerto(
  respuesta: (n: number, real: () => Promise<UsoAplicacion[]>) => Promise<UsoAplicacion[]>,
): PuertoUsoExpediente & { llamadas: () => number } {
  const real = crearAdaptadorDependencias(bd.db);
  let n = 0;
  return {
    usos(expediente, ejecutor) {
      n += 1;
      return respuesta(n, () => real.usos(expediente, ejecutor));
    },
    llamadas: () => n,
  };
}

async function arrancar(usoExpediente: PuertoUsoExpediente) {
  app = await buildApp({
    commit: "test",
    db: bd.db,
    sessionSecret: SESSION_SECRET,
    ahora: () => new Date("2026-12-23T10:00:00Z"),
    logger: logger(),
    usoExpediente,
  });
  cookie = await sesionDe(app, TRAMITADORA);
}

const eliminar = () => app.inject({ method: "DELETE", url: `${RUTA}/${X}`, headers: cookie });

const hijosDe = async () =>
  (
    await sql<{ n: number }>`SELECT count(*)::int AS n FROM agedys_legacy.tbproyectos
      WHERE idexpediente = ${X}`.execute(bd.db)
  ).rows[0]?.n;
/** Filas del expediente en las tablas propias que la baja borra antes que `tbexpedientes` (prueba del SAVEPOINT). */
const propias = async () =>
  (
    await sql<{ n: number }>`SELECT (
        (SELECT count(*) FROM expedientes_legacy.tbexpedienteshitos WHERE idexpediente = ${X}) +
        (SELECT count(*) FROM expedientes_legacy.tbexpedientesmodificados WHERE idexpediente = ${X}) +
        (SELECT count(*) FROM expedientes_legacy.tbexpedientes WHERE idexpediente = ${X}))::int AS n`.execute(
      bd.db,
    )
  ).rows[0]?.n;
const insertarHijo = () =>
  sql`INSERT INTO agedys_legacy.tbproyectos (id_proyectos, codproyectos, idexpediente)
    VALUES (${HIJO}, 'DPD-FK-1', ${X})`.execute(bd.db);
const avisos = () =>
  stdout
    .map((l) => JSON.parse(l) as StructuredLogEvent)
    .filter((e) => e.event.code === "expediente.baja.uso_concurrente");

beforeAll(async () => {
  bd = await crearBd();
  await sembrar(bd.db);
});
afterAll(async () => {
  await bd.cerrar();
});
beforeEach(async () => {
  stdout = [];
  await limpiarEstado(bd.db);
  await sembrarUsuarios(bd.db, PASSWORD_PRUEBAS, PASSWORD_PRUEBAS);
  await sql`DELETE FROM agedys_legacy.tbproyectos WHERE id_proyectos = ${HIJO}`.execute(bd.db);
  await sql`DELETE FROM expedientes_legacy.tbexpedienteshitos WHERE idexpediente = ${X}`.execute(
    bd.db,
  );
  await sql`DELETE FROM expedientes_legacy.tbexpedientesmodificados WHERE idexpediente = ${X}`.execute(
    bd.db,
  );
  await sql`DELETE FROM expedientes_legacy.tbexpedientes WHERE idexpediente = ${X}`.execute(bd.db);
  await sql`INSERT INTO expedientes_legacy.tbexpedientes (idexpediente, titulo, codexp, cods4h, contratistaprincipal)
    VALUES (${X}, 'Se elimina (FK)', 'EXP/FK-1', 'S4H-FK-1', 'No')`.execute(bd.db);
  await sql`INSERT INTO expedientes_legacy.tbexpedienteshitos (idexpediente, descripcion)
    VALUES (${X}, 'Hito FK')`.execute(bd.db);
  await sql`INSERT INTO expedientes_legacy.tbexpedientesmodificados (idexpediente, nmodificado)
    VALUES (${X}, 'M-FK')`.execute(bd.db);
});
afterEach(async () => {
  await app.close();
  await sql`DELETE FROM agedys_legacy.tbproyectos WHERE id_proyectos = ${HIJO}`.execute(bd.db);
});

describe("S3: el 23503 del DELETE se traduce a 409", () => {
  it("una fila de otra aplicación que el primer recuento no vio: 409 con el mensaje de uso del recuento nuevo, y no se borra nada", async () => {
    await insertarHijo();
    const p = puerto(async (n, real) => (n === 1 ? [] : real()));
    await arrancar(p);
    expect(await propias()).toBe(3);

    const res = await eliminar();

    expect(res.statusCode, res.body).toBe(409);
    expect(res.json()).toEqual({
      error: `${RESUMEN}AGEDYS (1 fila).\nEste expediente está vinculado a los DPDs: \nDPD-FK-1`,
    });
    // El primer recuento (atrasado) y el de después del ROLLBACK TO SAVEPOINT, con el mismo puerto.
    expect(p.llamadas()).toBe(2);
    // Los borrados previos al DELETE rechazado se deshicieron con el SAVEPOINT: nada cambió.
    expect(await propias()).toBe(3);
    expect(await hijosDe()).toBe(1);

    const [aviso, ...resto] = avisos();
    expect(resto).toEqual([]);
    expect(aviso?.log.level).toBe("WARN");
    expect(aviso?.details).toMatchObject({ expediente: X, recuento_actual: true });
  });

  it("si el recuento de después da 0 (la fila hija se borró entretanto): 409 genérico «vuelva a intentarlo», nunca 500", async () => {
    await insertarHijo();
    // La fila hija desaparece (otra conexión la borra y confirma) entre el DELETE rechazado y el recuento.
    const p = puerto(async (n, real) => {
      if (n === 1) return [];
      await sql`DELETE FROM agedys_legacy.tbproyectos WHERE id_proyectos = ${HIJO}`.execute(bd.db);
      return real();
    });
    await arrancar(p);

    const res = await eliminar();

    expect(res.statusCode, res.body).toBe(409);
    expect(res.json()).toEqual({
      error: "Este expediente se usa en otras aplicaciones; vuelva a intentarlo.",
    });
    expect(USO_CONCURRENTE).toBe(
      "Este expediente se usa en otras aplicaciones; vuelva a intentarlo.",
    );
    expect(p.llamadas()).toBe(2);
    expect(await propias()).toBe(3);
    expect(await hijosDe()).toBe(0);
    expect(avisos()[0]?.details).toMatchObject({ expediente: X, recuento_actual: false });

    // Reintentar, como dice el mensaje, ya lo elimina.
    const otra = await eliminar();
    expect(otra.statusCode, otra.body).toBe(200);
    expect(await propias()).toBe(0);
  });

  it("sin uso en otra aplicación, la baja sigue funcionando (200) y no avisa", async () => {
    const p = puerto((_n, real) => real());
    await arrancar(p);
    const res = await eliminar();
    expect(res.statusCode, res.body).toBe(200);
    expect(res.json()).toEqual({ id: X, idpadre: null });
    expect(p.llamadas()).toBe(1);
    expect(await propias()).toBe(0);
    expect(avisos()).toEqual([]);
  });
});

describe("S4: con la clave ajena, otra aplicación no deja huérfanos", () => {
  it("un INSERT de otra aplicación que llega después del recuento espera al bloqueo del expediente y, al terminar la baja, falla con 23503 sin dejar fila", async () => {
    const otra = new pg.Client({ connectionString: bd.url });
    await otra.connect();
    let insercion: Promise<unknown> = Promise.resolve();
    try {
      const pid = (await otra.query<{ pid: number }>("SELECT pg_backend_pid() AS pid")).rows[0]
        ?.pid;
      const p = puerto(async (_n, real) => {
        const usos = await real();
        // La otra aplicación inserta una fila que usa el expediente justo después del recuento.
        insercion = otra
          .query(
            "INSERT INTO agedys_legacy.tbproyectos (id_proyectos, codproyectos, idexpediente) VALUES ($1, 'DPD-FK-1', $2)",
            [HIJO, X],
          )
          .then(
            () => ({ ok: true as const }),
            (error: { code?: string }) => ({ ok: false as const, codigo: error.code }),
          );
        // Espera a que esa conexión esté bloqueada por la fila del expediente (FOR UPDATE de la baja).
        for (let i = 0; i < 100; i++) {
          const { rows } = await sql<{ e: string | null }>`SELECT wait_event_type AS e
            FROM pg_stat_activity WHERE pid = ${pid}`.execute(bd.db);
          if (rows[0]?.e === "Lock") break;
          await new Promise((r) => setTimeout(r, 50));
        }
        return usos;
      });
      await arrancar(p);

      const res = await eliminar();

      expect(res.statusCode, res.body).toBe(200);
      expect(await insercion).toEqual({ ok: false, codigo: "23503" });
      expect(await hijosDe()).toBe(0);
      expect(await propias()).toBe(0);
    } finally {
      await otra.end();
    }
  });
});
