import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { FastifyInstance, LightMyRequestResponse } from "fastify";
import { sql } from "kysely";
import pg from "pg";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, inject, it } from "vitest";
import { buildApp } from "../src/server/app.js";
import { createDb } from "../src/server/db.js";
import { sembrarUsuarios } from "../src/server/identidad/provisional/seed-usuarios.js";
import { createLogger, type StructuredLogEvent } from "../src/server/logging/index.js";
import { sembrar } from "../src/server/seed-datos.js";
import { actualizarInformeSchema } from "../src/shared/actualizar-informe.js";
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
 * NC-1 (#45, odd/tasks/nc1-juridicaexp.md): `TbNoConformidades.JuridicaExp` = CadenaContratistas del expediente,
 * en la misma transacción que cada cambio de empresas. La regla es `Expediente.GetCadenaJerarquica("MAIN")`
 * (classes/Expediente.cls:777-873) y el UPDATE es `ActualizarNCsContratistas` (modules/FUNCIONES UTILES.bas:5442-5467).
 * El fixture es el de la parte Empresas (uat/datos/preparacion-empresas.sql, sección NC-1), el mismo de la UAT; los
 * bordes de la cadena (comillas, longitud, espacios, sin nombre) usan expedientes propios de esta prueba (99790).
 */

const N = "noconformidades_legacy.tbnoconformidades";
/** Expedientes del fixture (UAT-NC-01 a UAT-NC-08) y empresas. */
const ALTA = 99730;
const QUITAR = 99731;
const INFORME = 99732;
const CONTROL = 99733;
const SIN_NC = 99734;
const RENOMBRAR = 99735;
const RENOMBRAR_CONTROL = 99736;
const NIVEL = 99737;
const UNC30 = 99700030;
const UNC31 = 99700031;
const UNC32 = 99700032;
const SIN_NEM = 99700033;
const UNC34 = 99700034;
/** Expediente y empresas propias de los bordes. */
const BORDE = 99790;
const NC_BORDE = 99791001;

let bd: BdTemporal;
let app: FastifyInstance;
let cookie: { cookie: string };
let stdout: string[] = [];

const rutaFixture = join(import.meta.dirname, "..", "uat", "datos", "preparacion-empresas.sql");
async function aplicarFixture(url: string): Promise<void> {
  const cliente = new pg.Client({ connectionString: url });
  await cliente.connect();
  try {
    await cliente.query(readFileSync(rutaFixture, "utf8"));
  } finally {
    await cliente.end();
  }
}

/** Devuelve el estado del fixture NC-1 (y deja limpios los bordes) antes de cada prueba. */
async function reiniciar(): Promise<void> {
  await sql`DELETE FROM ${sql.table(N)} WHERE idnoconformidad BETWEEN 99741001 AND 99741999
    OR idnoconformidad BETWEEN ${NC_BORDE} AND ${NC_BORDE + 99}`.execute(bd.db);
  await sql`DELETE FROM gestion_riesgos_legacy.tbproyectos WHERE idproyecto = 99742001`.execute(
    bd.db,
  );
  await sql`DELETE FROM expedientes_legacy.tbexpedientessuministradores
    WHERE idexpediente BETWEEN 99730 AND 99737 OR idexpediente = ${BORDE}`.execute(bd.db);
  await sql`DELETE FROM expedientes_legacy.tbsuministradores
    WHERE idsuministrador BETWEEN 99790001 AND 99790099`.execute(bd.db);
  await sql`UPDATE expedientes_legacy.tbsuministradores SET nombre = 'UAT NC renombrar', nemotecnico = 'UNC34'
    WHERE idsuministrador = ${UNC34}`.execute(bd.db);
  await aplicarFixture(bd.url);
}

beforeAll(async () => {
  bd = await crearBd();
  await sembrar(bd.db);
  await aplicarFixture(bd.url);
  await sql`INSERT INTO expedientes_legacy.tbexpedientes (idexpediente, titulo, codexp, contratistaprincipal)
    VALUES (${BORDE}, 'NC bordes de la cadena', 'NC/BORDE', 'No')`.execute(bd.db);
});
afterAll(async () => {
  await bd.cerrar();
});

async function crearAppDe(
  db = bd.db,
  logger?: ReturnType<typeof createLogger>,
): Promise<FastifyInstance> {
  return buildApp({
    commit: "test",
    db,
    sessionSecret: SESSION_SECRET,
    ahora: () => new Date("2026-12-14T10:00:00Z"),
    avisoCambioE2E: { avisar: async () => {} },
    ...(logger && { logger }),
  });
}

beforeEach(async () => {
  stdout = [];
  await limpiarEstado(bd.db);
  await reiniciar();
  await sembrarUsuarios(bd.db, PASSWORD_PRUEBAS, PASSWORD_PRUEBAS);
  app = await crearAppDe(
    bd.db,
    createLogger({
      serviceName: "expedientes-web",
      environment: "test",
      stdout: { write: (l) => stdout.push(l) },
      stderr: { write: () => {} },
    }),
  );
  cookie = await sesionDe(app, TRAMITADORA);
});
afterEach(async () => {
  await app.close();
});

const url = (exp: number, rel?: number) =>
  `/api/expedientes/${exp}/suministradores${rel === undefined ? "" : `/${rel}`}`;
const poner = (
  exp: number,
  idsuministrador: number,
  idpadre: number | null = null,
  headers: Record<string, string> = cookie,
) =>
  app.inject({
    method: "POST",
    url: url(exp),
    headers,
    payload: { idsuministrador, idpadre },
  });
const mover = (
  exp: number,
  rel: number,
  idpadre: number | null,
  headers: Record<string, string> = cookie,
) => app.inject({ method: "PATCH", url: url(exp, rel), headers, payload: { idpadre } });
const quitar = (exp: number, rel: number, headers: Record<string, string> = cookie) =>
  app.inject({ method: "DELETE", url: url(exp, rel), headers });
const informe = (exp: number | string, headers: Record<string, string> = cookie) =>
  app.inject({ method: "POST", url: `/api/expedientes/${exp}/actualizar-informe`, headers });

type FilaNc = { id: number; cadena: string | null; version: string };
/** Las NC de un expediente con su `xmin`: cambia si y solo si la fila se ha escrito. */
async function ncs(exp: number | null): Promise<FilaNc[]> {
  const { rows } = await sql<FilaNc>`
    SELECT idnoconformidad AS id, juridicaexp AS cadena, xmin::text AS version
    FROM ${sql.table(N)}
    WHERE idexpediente IS NOT DISTINCT FROM ${exp} AND idnoconformidad < 99790000
    ORDER BY idnoconformidad`.execute(bd.db);
  return rows;
}
const cadenas = async (exp: number) => (await ncs(exp)).map((n) => n.cadena);
const relacionDe = async (exp: number, empresa: number) =>
  (
    await sql<{ id: number }>`SELECT idexpedientesuministrador AS id
      FROM expedientes_legacy.tbexpedientessuministradores
      WHERE idexpediente = ${exp} AND idsuministrador = ${empresa}`.execute(bd.db)
  ).rows[0]?.id as number;

/** Todo lo que no debe cambiar al escribir otro expediente: las NC de control, la sin idexpediente y Gestión de Riesgos. */
async function ajenos() {
  return {
    control: await ncs(CONTROL),
    sinId: await ncs(null),
    riesgos: (
      await sql`SELECT * FROM gestion_riesgos_legacy.tbproyectos ORDER BY idproyecto`.execute(bd.db)
    ).rows,
  };
}

/** Un trigger que falla en la operación de la tabla dada. */
async function fallarEn(tabla: string, operacion: "INSERT" | "UPDATE" | "DELETE") {
  await sql`CREATE OR REPLACE FUNCTION public.nc1_fallo() RETURNS trigger LANGUAGE plpgsql
    AS $$ BEGIN RAISE EXCEPTION 'fallo provocado por la prueba'; END $$`.execute(bd.db);
  await sql
    .raw(
      `CREATE TRIGGER nc1_fallo BEFORE ${operacion} ON ${tabla} FOR EACH ROW EXECUTE FUNCTION public.nc1_fallo()`,
    )
    .execute(bd.db);
  return async () => {
    await sql.raw(`DROP TRIGGER IF EXISTS nc1_fallo ON ${tabla}`).execute(bd.db);
  };
}

describe("reglas de la cadena (Expediente.GetCadenaJerarquica «MAIN»)", () => {
  const empresa = async (
    id: number,
    nombre: string | null,
    nemotecnico: string | null,
    cif = `B-NC-${id}`,
  ) => {
    await sql`INSERT INTO expedientes_legacy.tbsuministradores (idsuministrador, nombre, cif, nemotecnico)
      VALUES (${id}, ${nombre}, ${cif}, ${nemotecnico})`.execute(bd.db);
  };
  const ncBorde = async () => {
    await sql`INSERT INTO ${sql.table(N)} (idnoconformidad, codigonoconformidad, expediente, idexpediente, juridicaexp)
      VALUES (${NC_BORDE}, 'NC-BORDE', 'NC/BORDE', ${BORDE}, 'VIEJA')`.execute(bd.db);
  };
  const cadenaBorde = async () =>
    (
      await sql<{
        c: string | null;
      }>`SELECT juridicaexp AS c FROM ${sql.table(N)} WHERE idnoconformidad = ${NC_BORDE}`.execute(
        bd.db,
      )
    ).rows[0]?.c;
  const idE = (n: number) => 99790000 + n;

  it("una empresa: su nemotécnico", async () => {
    await ncBorde();
    await empresa(idE(1), "Alfa Ingeniería", "ALFA");
    const res = await poner(BORDE, idE(1));
    expect(res.statusCode, res.body).toBe(201);
    expect(await cadenaBorde()).toBe("ALFA");
  });

  it("varias (UTE): separadas por «|», por nemotécnico y sin distinguir mayúsculas", async () => {
    await ncBorde();
    await empresa(idE(1), "Beta Sistemas", "beta");
    await empresa(idE(2), "Alfa Ingeniería", "ALFA");
    await empresa(idE(3), "Omega", "OMEGA");
    for (const e of [idE(1), idE(3), idE(2)]) {
      expect((await poner(BORDE, e)).statusCode).toBe(201);
    }
    expect(await cadenaBorde()).toBe("ALFA|beta|OMEGA");
  });

  it("sin nemotécnico (nulo o vacío) aporta su nombre y ordena antes que las que lo tienen", async () => {
    await ncBorde();
    await empresa(idE(1), "Delta", null);
    await empresa(idE(2), "Alfa", "ALFA");
    await empresa(idE(3), "Cero", "");
    for (const e of [idE(2), idE(1), idE(3)]) {
      expect((await poner(BORDE, e)).statusCode).toBe(201);
    }
    // Jet ordena primero los nulos, después los vacíos y por último los textos.
    expect(await cadenaBorde()).toBe("Delta|Cero|ALFA");
  });

  it("solo cuentan las raíces contratistas principales: ni subcontratas, ni raíces que no son principales", async () => {
    await ncBorde();
    await empresa(idE(1), "Alfa", "ALFA");
    await empresa(idE(2), "Beta", "BETA");
    await empresa(idE(3), "Gamma", "GAMA");
    const alfa = (await poner(BORDE, idE(1))).json().nodos[0].id as number;
    expect((await poner(BORDE, idE(2), alfa)).statusCode).toBe(201);
    // Una raíz que el Access marca como subcontrata (Participación Telefónica), no como principal.
    await sql`INSERT INTO expedientes_legacy.tbexpedientessuministradores
      (idexpediente, idsuministrador, idpadre, contratistaprincipal, subcontratista, descripcon)
      VALUES (${BORDE}, ${idE(3)}, NULL, 'No', 'Sí', 'Subcontratista')`.execute(bd.db);
    // La raíz «subcontrata» no estaba cuando se calculó la cadena: se recalcula y sigue sin entrar.
    await sql`UPDATE ${sql.table(N)} SET juridicaexp = 'VIEJA'`.execute(bd.db);
    expect((await informe(BORDE)).statusCode).toBe(200);
    expect(await cadenaBorde()).toBe("ALFA");
  });

  it("no recorta espacios: el Access escribe el nemotécnico tal cual", async () => {
    await ncBorde();
    await empresa(idE(1), "Con espacios", "  ZETA ");
    expect((await poner(BORDE, idE(1))).statusCode).toBe(201);
    expect(await cadenaBorde()).toBe("  ZETA ");
  });

  it("una empresa sin nombre ni nemotécnico no aporta nada: si es la única, la cadena es NULL (no vacía)", async () => {
    await ncBorde();
    await empresa(idE(1), null, null);
    expect((await poner(BORDE, idE(1))).statusCode).toBe(201);
    expect(await cadenaBorde()).toBeNull();
    await empresa(idE(2), "Alfa", "ALFA");
    expect((await poner(BORDE, idE(2))).statusCode).toBe(201);
    // El vacío inicial se salta, como `If sResultado = "" Then sResultado = sNombre`.
    expect(await cadenaBorde()).toBe("ALFA");
  });

  it("un apóstrofo en el nombre se escribe intacto (el Access rompe su SQL por concatenación)", async () => {
    await ncBorde();
    await empresa(idE(1), "O'Brien Ltd", null);
    const res = await poner(BORDE, idE(1));
    expect(res.statusCode, res.body).toBe(201);
    expect(await cadenaBorde()).toBe("O'Brien Ltd");
  });

  it("más de 255 caracteres no cabe en `juridicaexp`: la escritura falla y no se guarda nada", async () => {
    await ncBorde();
    for (let i = 1; i <= 26; i++) await empresa(idE(i), `Empresa ${i}`, `EMPRE-${100 + i}`);
    for (let i = 1; i <= 25; i++) {
      expect((await poner(BORDE, idE(i))).statusCode).toBe(201);
    }
    const antes = await sql`SELECT * FROM expedientes_legacy.tbexpedientessuministradores
      WHERE idexpediente = ${BORDE} ORDER BY 1`.execute(bd.db);
    const cadena = await cadenaBorde();
    expect(cadena?.length).toBeLessThanOrEqual(255);
    const res = await poner(BORDE, idE(26));
    expect(res.statusCode).toBe(500);
    expect(
      (
        await sql`SELECT * FROM expedientes_legacy.tbexpedientessuministradores
      WHERE idexpediente = ${BORDE} ORDER BY 1`.execute(bd.db)
      ).rows,
    ).toEqual(antes.rows);
    expect(await cadenaBorde()).toBe(cadena);
  });
});

describe("cada escritura de empresas actualiza JuridicaExp de las NC de ese expediente", () => {
  it("alta de una empresa: las NC del expediente (vacía y desfasada) pasan a la cadena; el control, la NC sin id y Gestión de Riesgos no se tocan", async () => {
    const antes = await ajenos();
    const res = await poner(ALTA, UNC30);
    expect(res.statusCode, res.body).toBe(201);
    expect(await cadenas(ALTA)).toEqual(["UNC30", "UNC30"]);
    expect(await ajenos()).toEqual(antes);
    expect((await ncs(null)).map((n) => n.cadena)).toEqual(["SIN-IDEXPEDIENTE"]);
    expect((await ncs(CONTROL)).map((n) => n.cadena)).toEqual(["UAT-NC-CONTROL"]);
  });

  it("una segunda contratista forma la UTE «UNC30|UNC31» (orden por nemotécnico)", async () => {
    expect((await poner(ALTA, UNC31)).statusCode).toBe(201);
    expect((await poner(ALTA, UNC30)).statusCode).toBe(201);
    expect(await cadenas(ALTA)).toEqual(["UNC30|UNC31", "UNC30|UNC31"]);
  });

  it("empresa sin nemotécnico: la cadena lleva su nombre", async () => {
    expect((await poner(ALTA, SIN_NEM)).statusCode).toBe(201);
    expect(await cadenas(ALTA)).toEqual(["UAT NC sin nemotécnico", "UAT NC sin nemotécnico"]);
  });

  it("cambio (mover un nivel): subir una subcontratista a la raíz la añade; bajarla la quita", async () => {
    const beta = await relacionDe(NIVEL, UNC31);
    expect((await mover(NIVEL, beta, null)).statusCode).toBe(200);
    expect(await cadenas(NIVEL)).toEqual(["UNC30|UNC31"]);
    const alfa = await relacionDe(NIVEL, UNC30);
    expect((await mover(NIVEL, beta, alfa)).statusCode).toBe(200);
    expect(await cadenas(NIVEL)).toEqual(["UNC30"]);
  });

  it("cambio: bajar una contratista principal bajo otra la saca de la cadena", async () => {
    const beta = await relacionDe(QUITAR, UNC31);
    const alfa = await relacionDe(QUITAR, UNC30);
    expect((await mover(QUITAR, beta, alfa)).statusCode).toBe(200);
    expect(await cadenas(QUITAR)).toEqual(["UNC30", "UNC30"]);
  });

  it("EXP-111 quitar: una a una; al quedar sin contratistas, NULL (no cadena vacía)", async () => {
    const antes = await ajenos();
    expect((await quitar(QUITAR, await relacionDe(QUITAR, UNC31))).statusCode).toBe(200);
    expect(await cadenas(QUITAR)).toEqual(["UNC30", "UNC30"]);
    expect((await quitar(QUITAR, await relacionDe(QUITAR, UNC30))).statusCode).toBe(200);
    expect(await cadenas(QUITAR)).toEqual([null, null]);
    expect(await ajenos()).toEqual(antes);
  });

  it("sin cambio de cadena no se escribe: la subcontrata que sube o baja no toca las NC (IS DISTINCT FROM)", async () => {
    const antes = await ncs(NIVEL);
    // Quitar la subcontratista (el hijo) no cambia la cadena.
    expect((await quitar(NIVEL, await relacionDe(NIVEL, UNC31))).statusCode).toBe(200);
    expect(await ncs(NIVEL)).toEqual(antes);
    // Añadirla de nuevo bajo la raíz, tampoco.
    const alfa = await relacionDe(NIVEL, UNC30);
    expect((await poner(NIVEL, UNC32, alfa)).statusCode).toBe(201);
    expect(await ncs(NIVEL)).toEqual(antes);
  });

  it("un expediente sin NC: la escritura funciona y no toca ninguna otra fila", async () => {
    const antes = await ajenos();
    const todas = (
      await sql`SELECT idnoconformidad, juridicaexp, xmin::text FROM ${sql.table(N)} ORDER BY 1`.execute(
        bd.db,
      )
    ).rows;
    expect((await poner(SIN_NC, UNC31)).statusCode).toBe(201);
    expect(await cadenas(SIN_NC)).toEqual([]);
    expect(await ajenos()).toEqual(antes);
    expect(
      (
        await sql`SELECT idnoconformidad, juridicaexp, xmin::text FROM ${sql.table(N)} ORDER BY 1`.execute(
          bd.db,
        )
      ).rows,
    ).toEqual(todas);
  });

  it("renombrar el nemotécnico de la empresa (Gestor de entidades) actualiza las NC donde es contratista principal, y solo ahí", async () => {
    const control = await ncs(RENOMBRAR_CONTROL);
    const res = await app.inject({
      method: "PUT",
      url: `/api/entidades/empresas/${UNC34}`,
      headers: cookie,
      payload: {
        nombre: "UAT NC renombrar",
        cif: "UATC-0034",
        nemotecnico: "UNC34X",
        direccion: null,
        cp: null,
        ciudad: null,
        tramitadoraHps: "No",
      },
    });
    expect(res.statusCode, res.body).toBe(200);
    expect(await cadenas(RENOMBRAR)).toEqual(["UNC34X"]);
    // En el 99736 es subcontratista: su cadena («UNC30») no cambia y la fila ni se escribe.
    expect(await ncs(RENOMBRAR_CONTROL)).toEqual(control);
  });

  it("renombrar solo el nombre de una empresa con nemotécnico no cambia la cadena: no se escribe", async () => {
    const antes = await ncs(RENOMBRAR);
    const res = await app.inject({
      method: "PUT",
      url: `/api/entidades/empresas/${UNC34}`,
      headers: cookie,
      payload: {
        nombre: "UAT NC renombrada",
        cif: "UATC-0034",
        nemotecnico: "UNC34",
        direccion: null,
        cp: null,
        ciudad: null,
        tramitadoraHps: "No",
      },
    });
    expect(res.statusCode, res.body).toBe(200);
    expect(await ncs(RENOMBRAR)).toEqual(antes);
  });

  it("nunca escribe en Gestión de Riesgos: la fila de riesgos queda idéntica tras todas las operaciones", async () => {
    const antes = (
      await sql`SELECT * FROM gestion_riesgos_legacy.tbproyectos ORDER BY idproyecto`.execute(bd.db)
    ).rows;
    expect(antes).toHaveLength(1);
    expect((await poner(ALTA, UNC30)).statusCode).toBe(201);
    expect((await quitar(QUITAR, await relacionDe(QUITAR, UNC31))).statusCode).toBe(200);
    expect((await informe(INFORME)).statusCode).toBe(200);
    expect(
      (
        await sql`SELECT * FROM gestion_riesgos_legacy.tbproyectos ORDER BY idproyecto`.execute(
          bd.db,
        )
      ).rows,
    ).toEqual(antes);
  });

  it("el mismo UPDATE solo escribe `juridicaexp`: el resto de columnas de la NC quedan iguales", async () => {
    const col = async () =>
      (
        await sql`SELECT (to_jsonb(n) - 'juridicaexp') AS resto FROM ${sql.table(N)} n
          WHERE idexpediente = ${ALTA} ORDER BY idnoconformidad`.execute(bd.db)
      ).rows;
    const antes = await col();
    expect((await poner(ALTA, UNC30)).statusCode).toBe(201);
    expect(await col()).toEqual(antes);
  });
});

describe("EXP-074 «Actualizar para informe»: POST /api/expedientes/:id/actualizar-informe", () => {
  it("recalcula las NC desfasadas del expediente, responde cuántas escribió y deja el resto intacto", async () => {
    const antes = await ajenos();
    const res = await informe(INFORME);
    expect(res.statusCode, res.body).toBe(200);
    expect(actualizarInformeSchema.parse(res.json())).toEqual({ actualizadas: 2 });
    expect(await cadenas(INFORME)).toEqual(["UNC32", "UNC32"]);
    expect(await ajenos()).toEqual(antes);
  });

  it("repetirlo no escribe nada más (IS DISTINCT FROM): 0 actualizadas y las filas no cambian de versión", async () => {
    expect((await informe(INFORME)).statusCode).toBe(200);
    const antes = await ncs(INFORME);
    const res = await informe(INFORME);
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ actualizadas: 0 });
    expect(await ncs(INFORME)).toEqual(antes);
  });

  it("un expediente sin NC: 200 con 0 actualizadas", async () => {
    const res = await informe(SIN_NC);
    expect(res.statusCode, res.body).toBe(200);
    expect(res.json()).toEqual({ actualizadas: 0 });
  });

  it("un expediente cuya cadena es NULL borra la cadena vieja de sus NC", async () => {
    expect((await quitar(INFORME, await relacionDe(INFORME, UNC32))).statusCode).toBe(200);
    await sql`UPDATE ${sql.table(N)} SET juridicaexp = 'VIEJA' WHERE idexpediente = ${INFORME}`.execute(
      bd.db,
    );
    const res = await informe(INFORME);
    expect(res.json()).toEqual({ actualizadas: 2 });
    expect(await cadenas(INFORME)).toEqual([null, null]);
  });

  it("no registra último cambio (el Access no lo hace al actualizar para informe)", async () => {
    const filas = async () =>
      (await sql`SELECT count(*)::int AS n FROM expedientes_legacy.tbultimocambio`.execute(bd.db))
        .rows[0];
    const antes = await filas();
    expect((await informe(INFORME)).statusCode).toBe(200);
    expect(await filas()).toEqual(antes);
  });

  it("un expediente que no existe: 404; un id mal formado: 400; nada cambia", async () => {
    const antes = await ncs(INFORME);
    const no = await informe(99799999);
    expect(no.statusCode).toBe(404);
    expect(no.json()).toEqual({ error: "Expediente no encontrado." });
    for (const malo of ["-1", "abc", "1.5"]) {
      const res = await informe(malo);
      expect(res.statusCode, malo).toBe(400);
      expect(res.json()).toEqual({ error: "El identificador del expediente no es válido." });
    }
    expect(await ncs(INFORME)).toEqual(antes);
  });
});

describe("permisos: nada se escribe sin ellos", () => {
  const llamadas = (headers?: Record<string, string>) => [
    () => poner(ALTA, UNC30, null, headers),
    () => mover(NIVEL, 99719010, null, headers),
    () => quitar(QUITAR, 99719001, headers),
    () => informe(INFORME, headers),
  ];
  const huella = async () => ({
    alta: await ncs(ALTA),
    quitar: await ncs(QUITAR),
    informe: await ncs(INFORME),
    nivel: await ncs(NIVEL),
    ...(await ajenos()),
  });

  it("sin sesión: 401", async () => {
    const antes = await huella();
    for (const llamar of llamadas({})) expect((await llamar()).statusCode).toBe(401);
    expect(await huella()).toEqual(antes);
  });

  it("un perfil Consulta (técnico): 403 en las cuatro, con su mensaje", async () => {
    const antes = await huella();
    const tecnico = await sesionDe(app, CONSULTA);
    for (const llamar of llamadas(tecnico)) {
      const res: LightMyRequestResponse = await llamar();
      expect(res.statusCode).toBe(403);
      expect(res.json()).toEqual({
        error: "Solo las personas tramitadoras pueden modificar las empresas del expediente.",
      });
    }
    expect(await huella()).toEqual(antes);
  });

  async function suplantar(modo: "ver" | "actuar") {
    const headers = await sesionDe(app, ADMIN1);
    const { id } = await bd.db
      .selectFrom("expedientes.usuarios")
      .select("id")
      .where("email", "=", TRAMITADORA)
      .executeTakeFirstOrThrow();
    const inicio = await app.inject({
      method: "POST",
      url: "/api/suplantacion",
      headers,
      payload: { sujetoId: id, motivo: "Revisar las empresas de la ficha", minutos: 30 },
    });
    expect(inicio.statusCode, inicio.body).toBe(201);
    if (modo === "actuar") {
      const a = await app.inject({
        method: "POST",
        url: "/api/suplantacion/actuar",
        headers,
        payload: { motivo: "Corregir las empresas de un expediente" },
      });
      expect(a.statusCode, a.body).toBe(200);
    }
    return headers;
  }

  it("«Ver como»: 403 de solo lectura en las cuatro", async () => {
    const antes = await huella();
    const headers = await suplantar("ver");
    for (const llamar of llamadas(headers)) {
      const res = await llamar();
      expect(res.statusCode).toBe(403);
      expect(res.json().error).toMatch(/^Solo lectura/);
    }
    expect(await huella()).toEqual(antes);
  });

  it("«Actuar como» sin confirmar: 428 y nada cambia; confirmando, escribe", async () => {
    const antes = await huella();
    const headers = await suplantar("actuar");
    for (const llamar of llamadas(headers)) expect((await llamar()).statusCode).toBe(428);
    expect(await huella()).toEqual(antes);
    const con = await informe(INFORME, { ...headers, "x-confirmar-actuar": "1" });
    expect(con.statusCode, con.body).toBe(200);
    expect(await cadenas(INFORME)).toEqual(["UNC32", "UNC32"]);
  });

  it("un perfil Responsable (permiso Tramitador) también puede", async () => {
    const res = await informe(INFORME, await sesionDe(app, ADMIN1));
    expect(res.statusCode, res.body).toBe(200);
  });
});

describe("atomicidad: o se guarda todo o no se guarda nada", () => {
  const estado = async () => ({
    relaciones: (
      await sql`SELECT * FROM expedientes_legacy.tbexpedientessuministradores
        WHERE idexpediente = ${ALTA} ORDER BY 1`.execute(bd.db)
    ).rows,
    cabecera: (
      await sql`SELECT contratistaprincipal FROM expedientes_legacy.tbexpedientes
        WHERE idexpediente = ${ALTA}`.execute(bd.db)
    ).rows,
    nc: await ncs(ALTA),
    cambio: (
      await sql`SELECT count(*)::int AS n FROM expedientes_legacy.tbultimocambio`.execute(bd.db)
    ).rows,
  });

  it("si falla el UPDATE de las NC, el alta se deshace entera y la respuesta no es 200", async () => {
    const antes = await estado();
    const deshacer = await fallarEn(N, "UPDATE");
    try {
      const res = await poner(ALTA, UNC30);
      expect(res.statusCode).toBe(500);
    } finally {
      await deshacer();
    }
    expect(await estado()).toEqual(antes);
  });

  it("si falla el UPDATE de las NC, quitar y mover tampoco dejan nada a medias", async () => {
    const antes = {
      quitar: await ncs(QUITAR),
      rel: await relacionDe(QUITAR, UNC31),
      nivel: await ncs(NIVEL),
    };
    const deshacer = await fallarEn(N, "UPDATE");
    try {
      expect((await quitar(QUITAR, antes.rel)).statusCode).toBe(500);
      expect((await mover(NIVEL, await relacionDe(NIVEL, UNC31), null)).statusCode).toBe(500);
    } finally {
      await deshacer();
    }
    expect(await ncs(QUITAR)).toEqual(antes.quitar);
    expect(await relacionDe(QUITAR, UNC31)).toBe(antes.rel);
    expect(await ncs(NIVEL)).toEqual(antes.nivel);
    expect(await relacionDe(NIVEL, UNC31)).toBeDefined();
  });

  it("si falla el cambio del expediente, las NC no se tocan", async () => {
    const antes = await estado();
    const deshacer = await fallarEn("expedientes_legacy.tbexpedientessuministradores", "INSERT");
    try {
      expect((await poner(ALTA, UNC30)).statusCode).toBe(500);
    } finally {
      await deshacer();
    }
    expect(await estado()).toEqual(antes);
  });

  it("un rechazo del expediente (409 de empresa duplicada) no deja la NC cambiada", async () => {
    expect((await poner(ALTA, UNC30)).statusCode).toBe(201);
    const antes = await ncs(ALTA);
    expect((await poner(ALTA, UNC30)).statusCode).toBe(409);
    expect(await ncs(ALTA)).toEqual(antes);
  });

  it("si falla el UPDATE de las NC, renombrar la empresa se deshace: el nemotécnico no cambia", async () => {
    const deshacer = await fallarEn(N, "UPDATE");
    try {
      const res = await app.inject({
        method: "PUT",
        url: `/api/entidades/empresas/${UNC34}`,
        headers: cookie,
        payload: {
          nombre: "UAT NC renombrar",
          cif: "UATC-0034",
          nemotecnico: "UNC34Z",
          direccion: null,
          cp: null,
          ciudad: null,
          tramitadoraHps: "No",
        },
      });
      expect(res.statusCode).toBe(500);
    } finally {
      await deshacer();
    }
    const { rows } = await sql<{ n: string }>`SELECT nemotecnico AS n
      FROM expedientes_legacy.tbsuministradores WHERE idsuministrador = ${UNC34}`.execute(bd.db);
    expect(rows[0]?.n).toBe("UNC34");
    expect(await cadenas(RENOMBRAR)).toEqual(["UNC34"]);
  });

  it("si falla el UPDATE, «Actualizar para informe» responde 500 y no cambia nada", async () => {
    const antes = await ncs(INFORME);
    const deshacer = await fallarEn(N, "UPDATE");
    try {
      expect((await informe(INFORME)).statusCode).toBe(500);
    } finally {
      await deshacer();
    }
    expect(await ncs(INFORME)).toEqual(antes);
  });
});

describe("concurrencia: renombrar una empresa a la vez que se escribe en un expediente que la usa", () => {
  it("25 parejas simultáneas (PUT de la empresa y POST de la misma empresa en el expediente): ninguna da 40P01 y la NC queda con el último nemotécnico", async () => {
    const raiz = await relacionDe(RENOMBRAR, UNC34);
    for (let i = 1; i <= 25; i++) {
      const nemotecnico = `UNC34R${i}`;
      const [put, post] = await Promise.all([
        app.inject({
          method: "PUT",
          url: `/api/entidades/empresas/${UNC34}`,
          headers: cookie,
          payload: {
            nombre: "UAT NC renombrar",
            cif: "UATC-0034",
            nemotecnico,
            direccion: null,
            cp: null,
            ciudad: null,
            tramitadoraHps: "No",
          },
        }),
        poner(RENOMBRAR, UNC34, raiz),
      ]);
      expect([put.statusCode, post.statusCode], `pareja ${i}: ${put.body} ${post.body}`).toEqual([
        200, 201,
      ]);
      expect(await cadenas(RENOMBRAR), `pareja ${i}`).toEqual([nemotecnico]);
      await sql`DELETE FROM expedientes_legacy.tbexpedientessuministradores
        WHERE idexpediente = ${RENOMBRAR} AND idpadre = ${raiz}`.execute(bd.db);
    }
  });
});

describe("el rol de la web: SELECT y UPDATE (juridicaexp) sobre la tabla de No Conformidades", () => {
  let bd2: BdTemporal;
  let appRol: FastifyInstance;
  let dbRol: ReturnType<typeof createDb>;
  const ROL = `t_web_${Math.random().toString(16).slice(2, 10)}`;

  beforeEach(async () => {
    bd2 = await crearBd();
    await sembrar(bd2.db);
    await aplicarFixture(bd2.url);
    await sembrarUsuarios(bd2.db, PASSWORD_PRUEBAS, PASSWORD_PRUEBAS);
    await sql.raw(`CREATE ROLE ${ROL} LOGIN PASSWORD 'x'`).execute(bd2.db);
    for (const sentencia of [
      `GRANT USAGE ON SCHEMA expedientes, expedientes_legacy, noconformidades_legacy, hpst_legacy, solicitudes_hps_legacy, gestion_riesgos_legacy, agedys_legacy TO ${ROL}`,
      `GRANT ALL ON ALL TABLES IN SCHEMA expedientes, expedientes_legacy TO ${ROL}`,
      `GRANT ALL ON ALL SEQUENCES IN SCHEMA expedientes, expedientes_legacy TO ${ROL}`,
      `GRANT SELECT ON ALL TABLES IN SCHEMA hpst_legacy, solicitudes_hps_legacy, gestion_riesgos_legacy, agedys_legacy TO ${ROL}`,
      `GRANT SELECT ON noconformidades_legacy.tbnoconformidades TO ${ROL}`,
      `GRANT UPDATE (juridicaexp) ON noconformidades_legacy.tbnoconformidades TO ${ROL}`,
    ]) {
      await sql.raw(sentencia).execute(bd2.db);
    }
    const u = new URL(bd2.url);
    u.username = ROL;
    u.password = "x";
    dbRol = createDb(u.href);
    appRol = await crearAppDe(dbRol);
  });
  afterEach(async () => {
    await appRol.close();
    await dbRol.destroy();
    await bd2.cerrar();
    const admin = new pg.Client({ connectionString: inject("pgAdminUrl") });
    await admin.connect();
    await admin.query(`DROP ROLE IF EXISTS ${ROL}`);
    await admin.end();
  });

  const cadenasDe = async (exp: number) =>
    (
      await sql<{
        c: string | null;
      }>`SELECT juridicaexp AS c FROM ${sql.table(N)} WHERE idexpediente = ${exp} ORDER BY idnoconformidad`.execute(
        bd2.db,
      )
    ).rows.map((r) => r.c);

  it("con SELECT y UPDATE (juridicaexp) basta: la web escribe esa columna y ninguna otra", async () => {
    const sesion = await sesionDe(appRol, TRAMITADORA);
    const res = await appRol.inject({
      method: "POST",
      url: url(ALTA),
      headers: sesion,
      payload: { idsuministrador: UNC30, idpadre: null },
    });
    expect(res.statusCode, res.body).toBe(201);
    expect(await cadenasDe(ALTA)).toEqual(["UNC30", "UNC30"]);
    // Sin ningún privilegio de escritura en Gestión de Riesgos: el rol ni lo intenta.
    const { rows } = await sql<{
      p: boolean;
    }>`SELECT has_table_privilege(${ROL}, 'gestion_riesgos_legacy.tbproyectos', 'UPDATE') AS p`.execute(
      bd2.db,
    );
    expect(rows[0]?.p).toBe(false);
  });

  it("sin el GRANT UPDATE (juridicaexp) la escritura falla (no es 200) y no deja nada: ni la empresa ni la NC", async () => {
    await sql
      .raw(`REVOKE UPDATE (juridicaexp) ON noconformidades_legacy.tbnoconformidades FROM ${ROL}`)
      .execute(bd2.db);
    const sesion = await sesionDe(appRol, TRAMITADORA);
    const antes = await cadenasDe(ALTA);
    const res = await appRol.inject({
      method: "POST",
      url: url(ALTA),
      headers: sesion,
      payload: { idsuministrador: UNC30, idpadre: null },
    });
    expect(res.statusCode).toBe(500);
    expect(await cadenasDe(ALTA)).toEqual(antes);
    const { rows } = await sql`SELECT 1 FROM expedientes_legacy.tbexpedientessuministradores
      WHERE idexpediente = ${ALTA}`.execute(bd2.db);
    expect(rows).toHaveLength(0);
  });
});

describe("registro ECS", () => {
  const eventos = () => stdout.map((l) => JSON.parse(l) as StructuredLogEvent);
  const auditorias = () =>
    eventos().filter((e) => e.event.action === "expediente.juridicaexp.update");

  it("una escritura que cambia NC deja una auditoría en una línea con el expediente y el nº de filas, sin la cadena", async () => {
    expect((await poner(ALTA, UNC30)).statusCode).toBe(201);
    const [auditoria, ...resto] = auditorias();
    expect(resto).toHaveLength(0);
    expect(auditoria?.event.outcome).toBe("success");
    expect(auditoria?.resource).toMatchObject({ type: "expediente", id: String(ALTA) });
    expect(auditoria?.details).toMatchObject({ filas: 2 });
    for (const linea of stdout) {
      expect(linea.trim().split("\n")).toHaveLength(1);
      expect(linea).not.toContain("UNC30");
    }
  });

  it("sin filas cambiadas no hay auditoría", async () => {
    expect((await informe(SIN_NC)).statusCode).toBe(200);
    expect(auditorias()).toHaveLength(0);
  });

  it("renombrar una empresa audita las filas escritas con la empresa como recurso", async () => {
    const res = await app.inject({
      method: "PUT",
      url: `/api/entidades/empresas/${UNC34}`,
      headers: cookie,
      payload: {
        nombre: "UAT NC renombrar",
        cif: "UATC-0034",
        nemotecnico: "UNC34X",
        direccion: null,
        cp: null,
        ciudad: null,
        tramitadoraHps: "No",
      },
    });
    expect(res.statusCode, res.body).toBe(200);
    const [auditoria] = auditorias();
    expect(auditoria?.resource).toMatchObject({ type: "entidad", id: `empresas:${UNC34}` });
    expect(auditoria?.details).toMatchObject({ filas: 1, expedientes: 2 });
  });

  it("«Actualizar para informe» audita las filas escritas", async () => {
    expect((await informe(INFORME)).statusCode).toBe(200);
    const [auditoria] = auditorias();
    expect(auditoria?.details).toMatchObject({ filas: 2 });
  });
});
