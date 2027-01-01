import { createLogger } from "@dys/registro";
import type { FastifyInstance } from "fastify";
import {
  type CompiledQuery,
  type DatabaseConnection,
  type Driver,
  Kysely,
  PostgresAdapter,
  PostgresIntrospector,
  PostgresQueryCompiler,
  type QueryResult,
} from "kysely";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { buildApp } from "../src/server/app.js";
import { loadConfig } from "../src/server/config.js";
import type { Database } from "../src/server/db.js";
import {
  CABECERA_CONFIRMAR_ACTUAR,
  CODIGO_CONFLICTO_DEPENDENCIAS,
  conflictoBajaSchema,
  esFechaCalendarioValida,
  longitudAlGuardar,
  SIN_CAMBIOS,
  validarCuerpoParaTipo,
} from "../src/shared/escritura.js";
import { fichaRegistroSchema } from "../src/shared/ficha.js";
import { obtenerTipo } from "../src/shared/tipos.js";
import { CABECERA_PASE, type Claves, crearClaves, firmarPase } from "./ayudas.js";

const MISMO_ORIGEN = { "sec-fetch-site": "same-origin" };
const ORIGEN_CRUZADO = { "sec-fetch-site": "cross-site" };

const CUERPO_MINIMO = {
  asunto: "Registro sintético de prueba",
  fecha: "2026-04-15",
  juridicas: { tde: true, tme: false, tsol: false, tis: false },
  notas: "Nota inicial de prueba",
  camposEspecificos: {},
};

function crearLoggerConCaptura() {
  const lineas: string[] = [];
  const destino = {
    write: (linea: string) => {
      lineas.push(linea);
    },
  };
  const logger = createLogger({
    serviceName: "prueba",
    environment: "test",
    stdout: destino,
    stderr: destino,
  });
  return { logger, lineas };
}

function crearKyselySimulado(
  manejador: (sqlText: string, params: readonly unknown[]) => QueryResult<unknown>,
): { db: Kysely<Database>; consultas: CompiledQuery[]; auditoria: Record<string, unknown>[] } {
  const consultas: CompiledQuery[] = [];
  const auditoria: Record<string, unknown>[] = [];
  const conexion: DatabaseConnection = {
    async executeQuery<R>(compiledQuery: CompiledQuery): Promise<QueryResult<R>> {
      consultas.push(compiledQuery);
      if (compiledQuery.sql.startsWith('insert into "seguridad"."auditoria"')) {
        const colsMatch = /\(([^)]+)\)/.exec(compiledQuery.sql)?.[1] ?? "";
        const cols = colsMatch.split(", ").map((c) => c.replaceAll('"', ""));
        auditoria.push(Object.fromEntries(cols.map((c, i) => [c, compiledQuery.parameters[i]])));
        return { rows: [] } as QueryResult<R>;
      }
      return manejador(compiledQuery.sql, compiledQuery.parameters) as QueryResult<R>;
    },
    streamQuery(): AsyncIterableIterator<never> {
      throw new Error("Streaming not used in unit tests");
    },
  };
  const driver: Driver = {
    async init() {},
    async acquireConnection() {
      return conexion;
    },
    async beginTransaction() {},
    async commitTransaction() {},
    async rollbackTransaction() {},
    async releaseConnection() {},
    async destroy() {},
  };
  const db = new Kysely<Database>({
    dialect: {
      createAdapter: () => new PostgresAdapter(),
      createDriver: () => driver,
      createIntrospector: (d) => new PostgresIntrospector(d),
      createQueryCompiler: () => new PostgresQueryCompiler(),
    },
  });
  return { db, consultas, auditoria };
}

function tipoObligatorio(id: number) {
  const tipo = obtenerTipo(id);
  if (!tipo) throw new Error(`Missing certified type ${id}`);
  return tipo;
}

describe("validarCuerpoParaTipo", () => {
  it("validates real calendar dates and rejects impossible dates", () => {
    expect(esFechaCalendarioValida("2026-04-15")).toBe(true);
    expect(esFechaCalendarioValida("2024-02-29")).toBe(true);
    expect(esFechaCalendarioValida("2026-02-29")).toBe(false);
    expect(esFechaCalendarioValida("2026-02-31")).toBe(false);
    expect(esFechaCalendarioValida("2026-13-01")).toBe(false);
    expect(esFechaCalendarioValida("15-04-2026")).toBe(false);
  });

  it("enforces mandatory asunto, fecha, and at least one juridica", () => {
    const tipo11 = tipoObligatorio(11);

    const sinAsunto = validarCuerpoParaTipo(tipo11, { ...CUERPO_MINIMO, asunto: "   " });
    expect(sinAsunto.ok).toBe(false);
    if (!sinAsunto.ok) expect(sinAsunto.erroresCampo.asunto).toBeDefined();

    const fechaInvalida = validarCuerpoParaTipo(tipo11, { ...CUERPO_MINIMO, fecha: "2026-02-31" });
    expect(fechaInvalida.ok).toBe(false);
    if (!fechaInvalida.ok) expect(fechaInvalida.erroresCampo.fecha).toBeDefined();

    const fechaMesInvalido = validarCuerpoParaTipo(tipo11, {
      ...CUERPO_MINIMO,
      fecha: "2026-13-01",
    });
    expect(fechaMesInvalido.ok).toBe(false);
    if (!fechaMesInvalido.ok) expect(fechaMesInvalido.erroresCampo.fecha).toBeDefined();

    const sinJuridicas = validarCuerpoParaTipo(tipo11, {
      ...CUERPO_MINIMO,
      juridicas: { tde: false, tme: false, tsol: false, tis: false },
    });
    expect(sinJuridicas.ok).toBe(false);
    if (!sinJuridicas.ok) expect(sinJuridicas.erroresCampo.juridicas).toBeDefined();
  });

  it("enforces per-type notas limits: tbbuzonte (255) vs tbcorrespondencia (> 255 allowed)", () => {
    const tipo5 = tipoObligatorio(5);
    const tipo13 = tipoObligatorio(13);

    expect(validarCuerpoParaTipo(tipo5, { ...CUERPO_MINIMO, notas: "a".repeat(255) }).ok).toBe(
      true,
    );
    const excesoBuzon = validarCuerpoParaTipo(tipo5, { ...CUERPO_MINIMO, notas: "a".repeat(256) });
    expect(excesoBuzon.ok).toBe(false);
    if (!excesoBuzon.ok) expect(excesoBuzon.erroresCampo.notas).toContain("255");

    expect(validarCuerpoParaTipo(tipo13, { ...CUERPO_MINIMO, notas: "a".repeat(600) }).ok).toBe(
      true,
    );
  });

  it("enforces tbnormativas.soportenormativa max 50 and allows multiline expediente > 255", () => {
    const tipo22 = tipoObligatorio(22);
    expect(
      validarCuerpoParaTipo(tipo22, {
        ...CUERPO_MINIMO,
        camposEspecificos: { soportenormativa: "a".repeat(50) },
      }).ok,
    ).toBe(true);

    const soporteExcedido = validarCuerpoParaTipo(tipo22, {
      ...CUERPO_MINIMO,
      camposEspecificos: { soportenormativa: "a".repeat(51) },
    });
    expect(soporteExcedido.ok).toBe(false);
    if (!soporteExcedido.ok) {
      expect(soporteExcedido.erroresCampo["camposEspecificos.soportenormativa"]).toContain("50");
    }

    const tipo2 = tipoObligatorio(2);
    const tipo3 = tipoObligatorio(3);
    const expedienteLargo = `${"Linea de expediente prueba\n".repeat(20)}fin`;
    expect(expedienteLargo.length).toBeGreaterThan(255);

    const res2 = validarCuerpoParaTipo(tipo2, {
      ...CUERPO_MINIMO,
      camposEspecificos: { expedientematclasificadoreciboentrega: expedienteLargo },
    });
    expect(res2.ok).toBe(true);

    const res3 = validarCuerpoParaTipo(tipo3, {
      ...CUERPO_MINIMO,
      camposEspecificos: { expedientematclasificadorecibotransporte: expedienteLargo },
    });
    expect(res3.ok).toBe(true);
  });

  it("rejects unknown extra column keys and invalid extra calendar dates, keeps texts as typed and stores blanks as null", () => {
    const tipo1 = tipoObligatorio(1);

    const claveDesconocida = validarCuerpoParaTipo(tipo1, {
      ...CUERPO_MINIMO,
      camposEspecificos: { columna_inventada: "valor" },
    });
    expect(claveDesconocida.ok).toBe(false);
    if (!claveDesconocida.ok) {
      expect(claveDesconocida.erroresCampo["camposEspecificos.columna_inventada"]).toBeDefined();
    }

    const fechaExtraInvalida = validarCuerpoParaTipo(tipo1, {
      ...CUERPO_MINIMO,
      camposEspecificos: { fecharecibidomatclasificadosintegracion: "2026-02-30" },
    });
    expect(fechaExtraInvalida.ok).toBe(false);
    if (!fechaExtraInvalida.ok) {
      expect(
        fechaExtraInvalida.erroresCampo[
          "camposEspecificos.fecharecibidomatclasificadosintegracion"
        ],
      ).toBeDefined();
    }

    const normalizado = validarCuerpoParaTipo(tipo1, {
      asunto: "  Asunto limpio  ",
      fecha: "2026-04-15",
      juridicas: { tde: false, tme: true, tsol: false, tis: false },
      notas: "   ",
      camposEspecificos: {
        numerorecibomatclasificadosintegracion: "   ",
        fecharecibidomatclasificadosintegracion: "",
        refdelcontratomatclasificadosintegracion: "  CTR-01  ",
      },
    });
    expect(normalizado.ok).toBe(true);
    if (normalizado.ok) {
      expect(normalizado.datos.asunto).toBe("  Asunto limpio  ");
      expect(normalizado.datos.notas).toBeNull();
      expect(normalizado.datos.camposEspecificos).toEqual({
        numerorecibomatclasificadosintegracion: null,
        fecharecibidomatclasificadosintegracion: null,
        refdelcontratomatclasificadosintegracion: "  CTR-01  ",
        clasificacion: null,
      });
    }
  });
});

describe("what is stored of a text", () => {
  it("counts line breaks as they are stored, and drops the outer blanks of a list value", () => {
    const buzon = tipoObligatorio(5);
    const notas = `${"n".repeat(250)}\n\n`;
    expect(longitudAlGuardar(notas)).toBe(254);
    expect(validarCuerpoParaTipo(buzon, { ...CUERPO_MINIMO, notas }).ok).toBe(true);
    expect(longitudAlGuardar(`${notas}\n`)).toBe(256);
    expect(validarCuerpoParaTipo(buzon, { ...CUERPO_MINIMO, notas: `${notas}\n` }).ok).toBe(false);

    const conLista = validarCuerpoParaTipo(tipoObligatorio(1), {
      ...CUERPO_MINIMO,
      camposEspecificos: { clasificacion: " Reservado " },
    });
    expect(conLista.ok && conLista.datos.camposEspecificos.clasificacion).toBe("Reservado");
  });
});

describe("write routes without DB (auth, CSRF, param validation, 503)", () => {
  let claves: Claves;
  let app: FastifyInstance;

  beforeEach(async () => {
    claves = await crearClaves();
    const { logger } = crearLoggerConCaptura();
    app = await buildApp(loadConfig({ LANZADERA_JWKS: JSON.stringify(claves.jwks) }), { logger });
  });
  afterEach(() => app.close());

  const conPase = async (permisos: Record<string, boolean> = { EsUsuarioTecnico: true }) => ({
    [CABECERA_PASE]: await firmarPase(claves, permisos),
    ...MISMO_ORIGEN,
  });

  it("rejects unauthenticated (401), no-access (403), and cross-origin CSRF (403)", async () => {
    expect(
      (
        await app.inject({
          method: "POST",
          url: "/api/registros/11",
          headers: MISMO_ORIGEN,
          payload: CUERPO_MINIMO,
        })
      ).statusCode,
    ).toBe(401);

    const sinAcceso = await conPase({ EsUsuarioSinAcceso: true });
    for (const req of [
      { method: "POST" as const, url: "/api/registros/11", payload: CUERPO_MINIMO },
      { method: "PUT" as const, url: "/api/registros/11/1", payload: CUERPO_MINIMO },
      { method: "DELETE" as const, url: "/api/registros/11/1" },
    ]) {
      const res = await app.inject({ ...req, headers: sinAcceso });
      expect(res.statusCode).toBe(403);
    }

    const paseValido = await firmarPase(claves, { EsUsuarioAdministrador: true });
    for (const req of [
      { method: "POST" as const, url: "/api/registros/11", payload: CUERPO_MINIMO },
      { method: "PUT" as const, url: "/api/registros/11/1", payload: CUERPO_MINIMO },
      { method: "DELETE" as const, url: "/api/registros/11/1" },
    ]) {
      const res = await app.inject({
        ...req,
        headers: { [CABECERA_PASE]: paseValido, ...ORIGEN_CRUZADO },
      });
      expect(res.statusCode).toBe(403);
    }
  });

  it("returns 400 for invalid tipo (14, 0, abc) and invalid ID (0, -1, abc)", async () => {
    const headers = await conPase();
    for (const url of ["/api/registros/14", "/api/registros/0", "/api/registros/abc"]) {
      const res = await app.inject({ method: "POST", url, headers, payload: CUERPO_MINIMO });
      expect(res.statusCode).toBe(400);
    }
    for (const url of [
      "/api/registros/14/1",
      "/api/registros/0/1",
      "/api/registros/abc/1",
      "/api/registros/11/0",
      "/api/registros/11/-1",
      "/api/registros/11/abc",
    ]) {
      expect(
        (await app.inject({ method: "PUT", url, headers, payload: CUERPO_MINIMO })).statusCode,
      ).toBe(400);
      expect((await app.inject({ method: "DELETE", url, headers })).statusCode).toBe(400);
    }
  });

  it("returns 400 when a confirmed count is not a non-negative integer", async () => {
    const headers = await conPase();
    for (const nombre of ["adjuntos", "relaciones"]) {
      for (const valor of ["-1", "1.5", "abc", "", "1e3", "%201", `1&${nombre}=2`]) {
        const consulta = `${nombre}=${valor}`;
        const res = await app.inject({
          method: "DELETE",
          url: `/api/registros/11/1?${consulta}`,
          headers,
        });
        expect(res.statusCode, consulta).toBe(400);
        expect(res.json()).toEqual({ error: `Parámetros no válidos: ${nombre}.` });
      }
    }
  });

  it("returns 503 without DB on POST, PUT, and DELETE", async () => {
    const headers = await conPase();
    expect(
      (
        await app.inject({
          method: "POST",
          url: "/api/registros/11",
          headers,
          payload: CUERPO_MINIMO,
        })
      ).statusCode,
    ).toBe(503);
    expect(
      (
        await app.inject({
          method: "PUT",
          url: "/api/registros/11/1",
          headers,
          payload: CUERPO_MINIMO,
        })
      ).statusCode,
    ).toBe(503);
    expect(
      (await app.inject({ method: "DELETE", url: "/api/registros/11/1", headers })).statusCode,
    ).toBe(503);
  });
});

describe("write routes with simulated DB (CRUD, roles, impersonation, D106 audit)", () => {
  let claves: Claves;

  beforeEach(async () => {
    claves = await crearClaves();
  });

  function crearMockFicha(id = 77, asunto = "Asunto confidencial prueba") {
    return {
      id,
      asunto,
      fecha: "2026-04-15",
      fecha_registro: "2026-04-15",
      usuario_registra: "prueba01",
      notas: "Notas secretas prueba",
      j_tde: true,
      j_tme: false,
      j_tsol: false,
      j_tis: false,
    };
  }

  it("rejects invalid body with 400 and erroresCampo without writing on POST and PUT", async () => {
    const { logger } = crearLoggerConCaptura();
    const { db, consultas } = crearKyselySimulado(() => ({ rows: [crearMockFicha(1)] }));
    const app = await buildApp(loadConfig({ LANZADERA_JWKS: JSON.stringify(claves.jwks) }), {
      logger,
      db,
    });
    try {
      const headers = { [CABECERA_PASE]: await firmarPase(claves), ...MISMO_ORIGEN };
      const cuerpoMalo = {
        asunto: "",
        fecha: "2026-02-31",
        juridicas: { tde: false, tme: false, tsol: false, tis: false },
      };

      const resPost = await app.inject({
        method: "POST",
        url: "/api/registros/11",
        headers,
        payload: cuerpoMalo,
      });
      expect(resPost.statusCode).toBe(400);
      expect(resPost.json()).toMatchObject({
        error: expect.any(String),
        erroresCampo: expect.objectContaining({ asunto: expect.any(String) }),
      });
      expect(consultas).toHaveLength(0);

      const resPut = await app.inject({
        method: "PUT",
        url: "/api/registros/11/1",
        headers,
        payload: cuerpoMalo,
      });
      expect(resPut.statusCode).toBe(400);
      expect(resPut.json()).toMatchObject({
        error: expect.any(String),
        erroresCampo: expect.objectContaining({ asunto: expect.any(String) }),
      });

      expect(consultas.filter((c) => /^\s*UPDATE/.test(c.sql))).toHaveLength(0);
    } finally {
      await app.close();
    }
  });

  it("POST returns 201 + Location + FichaRegistro, allows both roles, uses identity PK and emits D106 ID-only audit log", async () => {
    const { logger, lineas } = crearLoggerConCaptura();
    const { db, consultas } = crearKyselySimulado((sqlText) => {
      if (sqlText.includes("INSERT INTO")) return { rows: [{ id: 77 }] };
      if (sqlText.includes("tbfichacontratista")) {
        return { rows: [crearMockFicha(77)] };
      }
      return { rows: [] };
    });
    const app = await buildApp(loadConfig({ LANZADERA_JWKS: JSON.stringify(claves.jwks) }), {
      logger,
      db,
    });
    try {
      for (const [permisos, usuarioRed] of [
        [{ EsUsuarioAdministrador: true }, "prueba01"],
        [{ EsUsuarioTecnico: true }, "prueba02"],
      ] as const) {
        const headers = {
          [CABECERA_PASE]: await firmarPase(claves, permisos, { usuario_red: usuarioRed }),
          ...MISMO_ORIGEN,
        };
        const res = await app.inject({
          method: "POST",
          url: "/api/registros/11",
          headers,
          payload: {
            asunto: "Asunto confidencial prueba",
            fecha: "2026-04-15",
            juridicas: { tde: true, tme: false, tsol: false, tis: false },
            notas: "Notas secretas prueba",
            camposEspecificos: {},
          },
        });
        expect(res.statusCode).toBe(201);
        expect(res.headers.location).toBe("/api/registros/11/77");
        const ficha = fichaRegistroSchema.parse(res.json());
        expect(ficha.id).toBe(77);
        expect(ficha.idTipo).toBe(11);
      }

      const inserts = consultas.filter((c) => c.sql.includes("INSERT INTO"));
      expect(inserts).toHaveLength(2);
      // Never passes PK column in INSERT column list
      expect(inserts[0]?.sql).not.toContain('("idfichacontratista"');
      expect(inserts[0]?.sql).toContain("timezone('Europe/Madrid', now())::timestamp(0)");
      expect(inserts[0]?.parameters).toContain("prueba01");
      expect(inserts[0]?.parameters).toContain("Sí");
      expect(inserts[0]?.parameters).toContain("No");
      expect(inserts[1]?.parameters).toContain("prueba02");

      // D106: audit log contains ONLY opaque IDs; zero asunto, notas, field values, names, or emails
      const eventos = lineas
        .map((l) => JSON.parse(l) as Record<string, unknown>)
        .filter(
          (e) =>
            (e.event as { action?: string } | undefined)?.action === "seguridad.registro.create",
        );
      expect(eventos).toHaveLength(2);
      expect(eventos[0]).toMatchObject({
        user: { id: "42" },
        details: { tipo_id: 11, registro_id: 77 },
      });
      const textoLogs = lineas.join("\n");
      expect(textoLogs).not.toContain("Asunto confidencial prueba");
      expect(textoLogs).not.toContain("Notas secretas prueba");
      expect(textoLogs).not.toContain("Persona Prueba01");
      expect(textoLogs).not.toContain("persona@example.invalid");
    } finally {
      await app.close();
    }
  });

  it("PUT returns 200 with updated FichaRegistro + D106 audit log, and 404 when missing", async () => {
    const { logger, lineas } = crearLoggerConCaptura();
    let existe = true;
    const { db } = crearKyselySimulado((sqlText) => {
      if (existe && sqlText.includes("tbfichacontratista")) {
        return { rows: [crearMockFicha(12)] };
      }
      return { rows: [] };
    });
    const app = await buildApp(loadConfig({ LANZADERA_JWKS: JSON.stringify(claves.jwks) }), {
      logger,
      db,
    });
    try {
      const headers = { [CABECERA_PASE]: await firmarPase(claves), ...MISMO_ORIGEN };

      const resOk = await app.inject({
        method: "PUT",
        url: "/api/registros/11/12",
        headers,
        payload: {
          ...CUERPO_MINIMO,
          asunto: "Asunto actualizado secreto",
          notas: "Nota actualizada secreta",
        },
      });
      expect(resOk.statusCode).toBe(200);
      expect(fichaRegistroSchema.parse(resOk.json()).id).toBe(12);

      const eventos = lineas
        .map((l) => JSON.parse(l) as Record<string, unknown>)
        .filter(
          (e) =>
            (e.event as { action?: string } | undefined)?.action === "seguridad.registro.update",
        );
      expect(eventos).toHaveLength(1);
      expect(eventos[0]).toMatchObject({
        user: { id: "42" },
        details: { tipo_id: 11, registro_id: 12 },
      });
      const textoLogs = lineas.join("\n");
      expect(textoLogs).not.toContain("Asunto actualizado secreto");
      expect(textoLogs).not.toContain("Nota actualizada secreta");

      const sinCambios = await app.inject({
        method: "PUT",
        url: "/api/registros/11/12",
        headers,
        payload: { asunto: "Asunto confidencial prueba", juridicas: { tde: true } },
      });
      expect(sinCambios.statusCode).toBe(400);
      expect(sinCambios.json()).toMatchObject({ error: SIN_CAMBIOS });
      expect(lineas.filter((l) => l.includes("seguridad.registro.update"))).toHaveLength(1);

      existe = false;
      const res404 = await app.inject({
        method: "PUT",
        url: "/api/registros/11/999",
        headers,
        payload: CUERPO_MINIMO,
      });
      expect(res404.statusCode).toBe(404);
      expect(res404.json()).toEqual({ error: "No se ha encontrado el registro." });
    } finally {
      await app.close();
    }
  });

  it("DELETE returns 204 when clean, 404 when missing, and 409 when dependencies exist", async () => {
    const { logger, lineas } = crearLoggerConCaptura();
    let estado = { existe: true, adjuntos: 0, relaciones: 0 };
    const { db, consultas } = crearKyselySimulado((sqlText) => {
      if (sqlText.includes("FOR UPDATE")) {
        return { rows: estado.existe ? [{ id: 5 }] : [] };
      }
      if (sqlText.includes("DELETE FROM")) return { rows: [] };
      if (sqlText.includes("FROM seguridad_legacy.tb0adjuntos")) {
        return { rows: [{ total: estado.adjuntos }] };
      }
      if (sqlText.includes("FROM seguridad_legacy.tb0registrosrelacionados")) {
        return { rows: [{ total: estado.relaciones }] };
      }
      return { rows: [] };
    });
    const app = await buildApp(loadConfig({ LANZADERA_JWKS: JSON.stringify(claves.jwks) }), {
      logger,
      db,
    });
    try {
      const headers = { [CABECERA_PASE]: await firmarPase(claves), ...MISMO_ORIGEN };

      // Clean delete -> 204 + D106 audit
      const res204 = await app.inject({ method: "DELETE", url: "/api/registros/11/5", headers });
      expect(res204.statusCode).toBe(204);
      expect(res204.body).toBe("");
      expect(consultas.some((c) => c.sql.includes("DELETE FROM"))).toBe(true);
      const eventos = lineas
        .map((l) => JSON.parse(l) as Record<string, unknown>)
        .filter(
          (e) =>
            (e.event as { action?: string } | undefined)?.action === "seguridad.registro.delete",
        );
      expect(eventos).toHaveLength(1);
      expect(eventos[0]).toMatchObject({
        user: { id: "42" },
        details: { tipo_id: 11, registro_id: 5, adjuntos: 0, relaciones: 0 },
      });

      // Missing -> 404
      estado = { existe: false, adjuntos: 0, relaciones: 0 };
      const res404 = await app.inject({ method: "DELETE", url: "/api/registros/11/5", headers });
      expect(res404.statusCode).toBe(404);

      // Attachments + relations -> 409 with exact counts and no DELETE issued
      consultas.length = 0;
      estado = { existe: true, adjuntos: 2, relaciones: 3 };
      const res409 = await app.inject({ method: "DELETE", url: "/api/registros/11/5", headers });
      expect(res409.statusCode).toBe(409);
      const conflicto = conflictoBajaSchema.parse(res409.json());
      expect(conflicto).toEqual({
        error: expect.stringContaining("2 documentos adjuntos"),
        codigo: CODIGO_CONFLICTO_DEPENDENCIAS,
        adjuntos: 2,
        relaciones: 3,
      });
      expect(conflicto.error).toContain("3 relaciones");
      expect(consultas.some((c) => c.sql.includes("DELETE FROM"))).toBe(false);
    } finally {
      await app.close();
    }
  });

  it("enforces impersonation: ver -> 403, actuar without header -> 428, actuar with X-Confirmar-Actuar: 1 -> succeeds and audits", async () => {
    const { logger } = crearLoggerConCaptura();
    const { db, auditoria } = crearKyselySimulado((sqlText) => {
      if (sqlText.includes("INSERT INTO")) return { rows: [{ id: 88 }] };
      if (sqlText.includes("UPDATE")) return { rows: [{ id: 88 }] };
      if (sqlText.includes("FOR UPDATE")) return { rows: [{ id: 88 }] };
      if (sqlText.includes("count(*)")) return { rows: [{ total: 0 }] };
      if (sqlText.includes("tbfichacontratista")) {
        return { rows: [crearMockFicha(88)] };
      }
      return { rows: [] };
    });
    const app = await buildApp(loadConfig({ LANZADERA_JWKS: JSON.stringify(claves.jwks) }), {
      logger,
      db,
    });
    try {
      const conModo = async (modo: "ver" | "actuar", extra: Record<string, string> = {}) => ({
        [CABECERA_PASE]: await firmarPase(
          claves,
          { EsUsuarioTecnico: true },
          { suplantacion: { actor_id_lanzadera: "7", actor_nombre: "Persona Prueba09", modo } },
        ),
        ...MISMO_ORIGEN,
        ...extra,
      });

      // ver -> 403
      expect(
        (
          await app.inject({
            method: "POST",
            url: "/api/registros/11",
            headers: await conModo("ver"),
            payload: CUERPO_MINIMO,
          })
        ).statusCode,
      ).toBe(403);

      // actuar without confirmation header -> 428
      expect(
        (
          await app.inject({
            method: "PUT",
            url: "/api/registros/11/88",
            headers: await conModo("actuar"),
            payload: CUERPO_MINIMO,
          })
        ).statusCode,
      ).toBe(428);

      // actuar with X-Confirmar-Actuar: 1 -> succeeds
      const confirmada = { [CABECERA_CONFIRMAR_ACTUAR]: "1" };
      expect(
        (
          await app.inject({
            method: "POST",
            url: "/api/registros/11",
            headers: await conModo("actuar", confirmada),
            payload: CUERPO_MINIMO,
          })
        ).statusCode,
      ).toBe(201);
      expect(
        (
          await app.inject({
            method: "PUT",
            url: "/api/registros/11/88",
            headers: await conModo("actuar", confirmada),
            payload: CUERPO_MINIMO,
          })
        ).statusCode,
      ).toBe(200);
      expect(
        (
          await app.inject({
            method: "DELETE",
            url: "/api/registros/11/88",
            headers: await conModo("actuar", confirmada),
          })
        ).statusCode,
      ).toBe(204);

      expect(auditoria).toHaveLength(5);
      expect(auditoria.map((a) => [a.modo, a.metodo])).toEqual([
        ["ver", "POST"],
        ["actuar", "PUT"],
        ["actuar", "POST"],
        ["actuar", "PUT"],
        ["actuar", "DELETE"],
      ]);
    } finally {
      await app.close();
    }
  });
});
