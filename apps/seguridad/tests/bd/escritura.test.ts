import { createLogger } from "@dys/registro";
import type { FastifyInstance } from "fastify";
import { sql } from "kysely";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { buildApp } from "../../src/server/app.js";
import { loadConfig } from "../../src/server/config.js";
import { createDb, type Database } from "../../src/server/db.js";
import { sembrar } from "../../src/server/seed-datos.js";
import {
  CABECERA_CONFIRMAR_ACTUAR,
  CODIGO_CONFLICTO_DEPENDENCIAS,
  conflictoBajaSchema,
  SIN_CAMBIOS,
  SIN_USUARIO_DE_RED,
} from "../../src/shared/escritura.js";
import { type FichaRegistro, fichaRegistroSchema } from "../../src/shared/ficha.js";
import { type DefinicionTipo, obtenerTipo, TIPOS_CERTIFICADOS } from "../../src/shared/tipos.js";
import { CABECERA_PASE, type Claves, crearClaves, firmarPase } from "../ayudas.js";
import { type BdTemporal, crearBd } from "./pg.js";

const logger = createLogger({ serviceName: "prueba", environment: "test", enabled: false });
const MISMO_ORIGEN = { "sec-fetch-site": "same-origin" };

describe("record create, update and safe delete over PostgreSQL", () => {
  let bd: BdTemporal;
  let claves: Claves;
  let app: FastifyInstance;

  beforeEach(async () => {
    bd = await crearBd(true);
    await sembrar(bd.db);
    claves = await crearClaves();
    app = await buildApp(loadConfig({ LANZADERA_JWKS: JSON.stringify(claves.jwks) }), {
      logger,
      db: createDb<Database>(bd.url, logger),
    });
  });

  afterEach(async () => {
    await app.close();
    await bd.cerrar();
  });

  const cabeceras = async (
    permisos: Parameters<typeof firmarPase>[1] = { EsUsuarioTecnico: true },
    cambios: Record<string, unknown> = {},
    extra: Record<string, string> = {},
  ) => ({
    [CABECERA_PASE]: await firmarPase(claves, permisos, cambios),
    ...MISMO_ORIGEN,
    ...extra,
  });

  it("POST creates records across representative types with identity PK, exact Sí/No, Madrid fecharegistro and usuarioregistra", async () => {
    const headersRed = await cabeceras(
      { EsUsuarioAdministrador: true },
      { usuario_red: "prueba01" },
    );
    const headersTecnico = await cabeceras({ EsUsuarioTecnico: true });

    // Type 5 (tbbuzonte): 255-char notas allowed, 256 rejected
    const res5 = await app.inject({
      method: "POST",
      url: "/api/registros/5",
      headers: headersRed,
      payload: {
        asunto: "Consulta buzón creada en prueba",
        fecha: "2026-04-10",
        juridicas: { tde: true, tme: false, tsol: true, tis: false },
        notas: "N".repeat(255),
        camposEspecificos: {
          remitentebuzonte: "prueba01@seguridad.invalid",
          destinatariobuzonte: "buzon.prueba@seguridad.invalid",
        },
      },
    });
    expect(res5.statusCode).toBe(201);
    const ficha5 = fichaRegistroSchema.parse(res5.json());
    expect(ficha5.id).toBeGreaterThan(2);
    expect(res5.headers.location).toBe(`/api/registros/5/${ficha5.id}`);
    expect(ficha5.usuarioRegistra).toBe("prueba01");
    expect(ficha5.fechaRegistro).toMatch(/^\d{4}-\d{2}-\d{2}$/);

    // Verify exact raw DB values: Sí/No with accent and non-null fecharegistro
    const raw5 = await sql<{
      fecharegistro: Date | null;
      usuarioregistra: string | null;
      juridicatde: string | null;
      juridicatme: string | null;
      juridicatsol: string | null;
      juridicatis: string | null;
    }>`SELECT fecharegistro, usuarioregistra, juridicatde, juridicatme, juridicatsol, juridicatis
      FROM seguridad_legacy.tbbuzonte
      WHERE idbuzonte = ${ficha5.id}`.execute(bd.db);
    expect(raw5.rows[0]).toMatchObject({
      fecharegistro: expect.any(Date),
      usuarioregistra: "prueba01",
      juridicatde: "Sí",
      juridicatme: "No",
      juridicatsol: "Sí",
      juridicatis: "No",
    });

    const res5Exceso = await app.inject({
      method: "POST",
      url: "/api/registros/5",
      headers: headersRed,
      payload: {
        asunto: "Consulta buzón exceso",
        fecha: "2026-04-10",
        juridicas: { tde: true, tme: false, tsol: false, tis: false },
        notas: "N".repeat(256),
      },
    });
    expect(res5Exceso.statusCode).toBe(400);

    // Type 22 (tbnormativas): 50-char soportenormativa allowed, 51 rejected
    const res22 = await app.inject({
      method: "POST",
      url: "/api/registros/22",
      headers: headersTecnico,
      payload: {
        asunto: "Normativa prueba creada",
        fecha: "2026-04-11",
        juridicas: { tde: false, tme: true, tsol: false, tis: false },
        notas: "Notas normativa prueba",
        camposEspecificos: {
          clasificacionauditoria: "General",
          soportenormativa: "S".repeat(50),
          nrefnormativa: "NRM-NEW-01",
        },
      },
    });
    expect(res22.statusCode).toBe(201);
    const ficha22 = fichaRegistroSchema.parse(res22.json());
    expect(ficha22.usuarioRegistra).toBe("prueba");
    expect(ficha22.camposEspecificos.find((c) => c.columna === "soportenormativa")?.valor).toBe(
      "S".repeat(50),
    );

    // Type 2 (tbmatclasificadoreciboentrega): multiline text expediente > 255 chars
    const expedienteLargo = `${"Detalle expediente línea prueba\n".repeat(12)}Fin`;
    const res2 = await app.inject({
      method: "POST",
      url: "/api/registros/2",
      headers: headersRed,
      payload: {
        asunto: "Recibo entrega con expediente largo",
        fecha: "2026-04-12",
        juridicas: { tde: true, tme: false, tsol: false, tis: false },
        camposEspecificos: {
          numeromatclasificadoreciboentrega: "ENT-NEW-01",
          destinatariomatclasificadoreciboentrega: "Unidad Prueba",
          expedientematclasificadoreciboentrega: expedienteLargo,
          clasificacion: "Confidencial",
        },
      },
    });
    expect(res2.statusCode).toBe(201);
    const ficha2 = fichaRegistroSchema.parse(res2.json());
    expect(
      ficha2.camposEspecificos.find((c) => c.columna === "expedientematclasificadoreciboentrega")
        ?.valor,
    ).toBe(expedienteLargo.replaceAll("\n", "\r\n"));

    // Type 13 (tbcorrespondencia): all 9 extra fields
    const res13 = await app.inject({
      method: "POST",
      url: "/api/registros/13",
      headers: headersRed,
      payload: {
        asunto: "Correspondencia completa prueba",
        fecha: "2026-04-13",
        juridicas: { tde: true, tme: true, tsol: false, tis: false },
        notas: "Observaciones de correspondencia",
        camposEspecificos: {
          tipocorrespondenciaacreditacionsistema: "Entrada",
          referenciacorrespondencia: "COR-NEW-01",
          remitentecorrespondencia: "Organismo Prueba",
          destinatariocorrespondencia: "Seguridad Prueba",
          numeroasicorrespondencia: "ASI-NEW-01",
          modoentradacorrespondencia: "Correo Postal",
          modosalidacorrespondencia: "Mano",
          ubicacioncorrespondencia: "Carpeta Prueba",
          soportecorrespondencia: "Digital",
        },
      },
    });
    expect(res13.statusCode).toBe(201);
    const ficha13 = fichaRegistroSchema.parse(res13.json());
    expect(ficha13.camposEspecificos).toHaveLength(9);
    expect(
      ficha13.camposEspecificos.find((c) => c.columna === "modoentradacorrespondencia")?.valor,
    ).toBe("Correo Postal");

    // Type 11 (tbfichacontratista): 0 extra fields
    const res11 = await app.inject({
      method: "POST",
      url: "/api/registros/11",
      headers: headersTecnico,
      payload: {
        asunto: "Ficha contratista sin campos extra",
        fecha: "2026-04-14",
        juridicas: { tde: false, tme: false, tsol: false, tis: true },
      },
    });
    expect(res11.statusCode).toBe(201);
    const ficha11 = fichaRegistroSchema.parse(res11.json());
    expect(ficha11.camposEspecificos).toEqual([]);

    // Type 1 (tbmatclasificadosintegracion): extra date field
    const res1 = await app.inject({
      method: "POST",
      url: "/api/registros/1",
      headers: headersRed,
      payload: {
        asunto: "Integración con fecha de recibo",
        fecha: "2026-04-15",
        juridicas: { tde: true, tme: false, tsol: false, tis: false },
        camposEspecificos: {
          numerorecibomatclasificadosintegracion: "INT-NEW-01",
          fecharecibidomatclasificadosintegracion: "2026-04-18",
          refdelcontratomatclasificadosintegracion: "CTR-NEW-01",
          clasificacion: "Difusión Limitada",
        },
      },
    });
    expect(res1.statusCode).toBe(201);
    const ficha1 = fichaRegistroSchema.parse(res1.json());
    expect(
      ficha1.camposEspecificos.find((c) => c.columna === "fecharecibidomatclasificadosintegracion")
        ?.valor,
    ).toBe("2026-04-18");
  });

  it("PUT updates record fields, clears optional fields to NULL, and returns 404 when missing", async () => {
    const headers = await cabeceras({ EsUsuarioTecnico: true }, { usuario_red: "prueba02" });

    const resPut = await app.inject({
      method: "PUT",
      url: "/api/registros/1/2",
      headers,
      payload: {
        asunto: "Solicitud integración actualizada",
        fecha: "2026-05-01",
        juridicas: { tde: false, tme: false, tsol: true, tis: true },
        notas: "",
        camposEspecificos: {
          numerorecibomatclasificadosintegracion: "INT-UPD-02",
          fecharecibidomatclasificadosintegracion: "",
          refdelcontratomatclasificadosintegracion: null,
          clasificacion: "Reservado",
        },
      },
    });
    expect(resPut.statusCode).toBe(200);
    const ficha = fichaRegistroSchema.parse(resPut.json());
    expect(ficha.asunto).toBe("Solicitud integración actualizada");
    expect(ficha.fecha).toBe("2026-05-01");
    expect(ficha.notas).toBeNull();
    expect(ficha.usuarioRegistra).toBe("prueba02");
    expect(ficha.juridicas).toEqual({ tde: false, tme: false, tsol: true, tis: true });
    expect(
      ficha.camposEspecificos.find((c) => c.columna === "fecharecibidomatclasificadosintegracion")
        ?.valor,
    ).toBeNull();
    expect(
      ficha.camposEspecificos.find((c) => c.columna === "refdelcontratomatclasificadosintegracion")
        ?.valor,
    ).toBeNull();

    const res404 = await app.inject({
      method: "PUT",
      url: "/api/registros/1/99999",
      headers,
      payload: {
        asunto: "Inexistente",
        fecha: "2026-05-01",
        juridicas: { tde: true, tme: false, tsol: false, tis: false },
      },
    });
    expect(res404.statusCode).toBe(404);
  });

  /** Leaves in the row what the legacy data can hold and the form does not show as is. */
  const conDatosDelLegacy = async (tipo: DefinicionTipo): Promise<number> => {
    const tabla = sql.table(`seguridad_legacy.${tipo.tabla}`);
    const { rows } = await sql<{ id: number }>`
      SELECT min(${sql.ref(tipo.pk)})::int AS id FROM ${tabla}`.execute(bd.db);
    const id = rows[0]?.id as number;
    const textos = [
      tipo.notas,
      ...tipo.campos.filter((c) => c.tipo !== "fecha").map((c) => c.columna),
    ];
    const fechas = [
      tipo.fecha,
      ...tipo.campos.filter((c) => c.tipo === "fecha").map((c) => c.columna),
    ];
    await sql`UPDATE ${tabla} SET ${sql.join([
      ...textos.map((c) => sql`${sql.ref(c)} = ${"  uno\r\ndos \r\n"}`),
      ...fechas.map((c) => sql`${sql.ref(c)} = '2026-03-04 17:45:06'::timestamp`),
      sql`juridicatde = 'Sí'`,
      sql`juridicatme = NULL`,
      sql`juridicatsol = 'No'`,
      sql`juridicatis = ''`,
      sql`usuarioregistra = 'anterior'`,
      sql`fecharegistro = '2020-01-02 03:04:05'::timestamp`,
    ])} WHERE ${sql.ref(tipo.pk)} = ${id}`.execute(bd.db);
    return id;
  };
  const filaDe = async (tipo: DefinicionTipo, id: number): Promise<Record<string, unknown>> => {
    const { rows } = await sql<{ fila: Record<string, unknown> }>`
      SELECT to_jsonb(r) AS fila FROM ${sql.table(`seguridad_legacy.${tipo.tabla}`)} r
      WHERE ${sql.ref(tipo.pk)} = ${id}`.execute(bd.db);
    return rows[0]?.fila ?? {};
  };
  /** The whole record, as the edit form holds it. */
  const cuerpoDe = (ficha: FichaRegistro) => ({
    asunto: ficha.asunto,
    fecha: ficha.fecha,
    juridicas: ficha.juridicas,
    notas: ficha.notas,
    camposEspecificos: Object.fromEntries(ficha.camposEspecificos.map((c) => [c.columna, c.valor])),
  });

  it("does not write without a network user, neither a new record nor an edit", async () => {
    const tipo = obtenerTipo(11) as DefinicionTipo;
    const antes = await filaDe(tipo, 2);
    for (const usuario_red of [null, "  "]) {
      const headers = await cabeceras({ EsUsuarioAdministrador: true }, { usuario_red });
      const payload = {
        asunto: "Sin usuario",
        fecha: "2026-04-10",
        juridicas: { tde: true, tme: false, tsol: false, tis: false },
      };
      for (const [method, url] of [
        ["POST", "/api/registros/11"],
        ["PUT", "/api/registros/11/2"],
      ] as const) {
        const res = await app.inject({ method, url, headers, payload });
        expect(res.statusCode, `${method} ${res.body}`).toBe(403);
        expect(res.json()).toMatchObject({ error: SIN_USUARIO_DE_RED });
      }
    }
    expect(await filaDe(tipo, 2)).toEqual(antes);
    const { rows } = await sql`SELECT 1 FROM seguridad_legacy.tbfichacontratista
      WHERE asuntofichacontratista = 'Sin usuario'`.execute(bd.db);
    expect(rows).toEqual([]);
  });

  it("PUT writes only the changed field in each of the 21 types, and nothing without changes", async () => {
    const headers = await cabeceras({ EsUsuarioTecnico: true }, { usuario_red: "prueba02" });
    for (const tipo of TIPOS_CERTIFICADOS) {
      const id = await conDatosDelLegacy(tipo);
      const url = `/api/registros/${tipo.id}/${id}`;
      const antes = await filaDe(tipo, id);
      const ficha = fichaRegistroSchema.parse((await app.inject({ url, headers })).json());
      // An empty flag shows as checked, as in the legacy form; only «No» clears it.
      expect(ficha.juridicas, tipo.nombre).toEqual({
        tde: true,
        tme: true,
        tsol: false,
        tis: true,
      });

      const igual = await app.inject({ method: "PUT", url, headers, payload: cuerpoDe(ficha) });
      expect(igual.statusCode, tipo.nombre).toBe(400);
      expect(igual.json()).toMatchObject({ error: SIN_CAMBIOS });
      expect(await filaDe(tipo, id), tipo.nombre).toEqual(antes);

      const res = await app.inject({
        method: "PUT",
        url,
        headers,
        payload: { ...cuerpoDe(ficha), asunto: "Solo cambia el asunto" },
      });
      expect(res.statusCode, `${tipo.nombre}: ${res.body}`).toBe(200);
      const despues = await filaDe(tipo, id);
      expect(despues, tipo.nombre).toEqual({
        ...antes,
        [tipo.asunto]: "Solo cambia el asunto",
        usuarioregistra: "prueba02",
        fecharegistro: despues.fecharegistro,
      });
      expect(despues.fecharegistro).not.toBe(antes.fecharegistro);
    }
  });

  it("PUT accepts only the changed fields, checks the whole record and keeps line breaks as the legacy does", async () => {
    const headers = await cabeceras({ EsUsuarioTecnico: true }, { usuario_red: "prueba02" });
    const tipo = obtenerTipo(1) as DefinicionTipo;
    const id = await conDatosDelLegacy(tipo);
    const url = `/api/registros/1/${id}`;
    const antes = await filaDe(tipo, id);
    const editar = (payload: object) => app.inject({ method: "PUT", url, headers, payload });

    const res = await editar({ notas: "  una\notra ", juridicas: { tme: false } });
    expect(res.statusCode, res.body).toBe(200);
    const despues = await filaDe(tipo, id);
    expect(despues).toEqual({
      ...antes,
      [tipo.notas]: "  una\r\notra ",
      juridicatme: "No",
      usuarioregistra: "prueba02",
      fecharegistro: despues.fecharegistro,
    });

    for (const payload of [
      { asunto: "  " },
      { fecha: "" },
      { juridicas: { tde: false, tis: false } },
      { camposEspecificos: { inventada: "x" } },
      { inventado: "x" },
    ]) {
      expect((await editar(payload)).statusCode, JSON.stringify(payload)).toBe(400);
    }
    expect(await filaDe(tipo, id)).toEqual(despues);

    // Blanks where there is nothing change nothing.
    await sql`UPDATE ${sql.table(`seguridad_legacy.${tipo.tabla}`)} SET ${sql.ref(tipo.notas)} = NULL
      WHERE ${sql.ref(tipo.pk)} = ${id}`.execute(bd.db);
    expect((await editar({ notas: "   " })).json()).toMatchObject({ error: SIN_CAMBIOS });

    // What nobody has touched is not checked against the web limits.
    await sql`UPDATE ${sql.table(`seguridad_legacy.${tipo.tabla}`)}
      SET ${sql.ref(tipo.notas)} = ${"n".repeat(20_001)}, ${sql.ref(tipo.fecha)} = '1899-12-30'
      WHERE ${sql.ref(tipo.pk)} = ${id}`.execute(bd.db);
    expect((await editar({ asunto: "Con notas largas" })).statusCode).toBe(200);
  });

  it("DELETE blocks with 409 on attachments or relations (origin/destination), deletes clean records (204), and returns 404 when missing", async () => {
    const headers = await cabeceras({ EsUsuarioAdministrador: true });

    // 1. Seeded record with attachment only: idTipo=21, id=1 (attachment id=4, 0 relations)
    const resAdj = await app.inject({ method: "DELETE", url: "/api/registros/21/1", headers });
    expect(resAdj.statusCode).toBe(409);
    expect(conflictoBajaSchema.parse(resAdj.json())).toMatchObject({
      codigo: CODIGO_CONFLICTO_DEPENDENCIAS,
      adjuntos: 1,
      relaciones: 0,
    });
    expect((await app.inject({ url: "/api/registros/21/1", headers })).statusCode).toBe(200);

    // 2. Seeded record as relation origin only: idTipo=20, id=1 (relation id=4, 0 attachments)
    const resOrigen = await app.inject({ method: "DELETE", url: "/api/registros/20/1", headers });
    expect(resOrigen.statusCode).toBe(409);
    expect(conflictoBajaSchema.parse(resOrigen.json())).toMatchObject({
      codigo: CODIGO_CONFLICTO_DEPENDENCIAS,
      adjuntos: 0,
      relaciones: 1,
    });
    expect((await app.inject({ url: "/api/registros/20/1", headers })).statusCode).toBe(200);

    // 3. Seeded record as relation destination only: idTipo=22, id=1 (relation id=4, 0 attachments)
    const resDestino = await app.inject({ method: "DELETE", url: "/api/registros/22/1", headers });
    expect(resDestino.statusCode).toBe(409);
    expect(conflictoBajaSchema.parse(resDestino.json())).toMatchObject({
      codigo: CODIGO_CONFLICTO_DEPENDENCIAS,
      adjuntos: 0,
      relaciones: 1,
    });
    expect((await app.inject({ url: "/api/registros/22/1", headers })).statusCode).toBe(200);

    // 4. Clean record (seeded idTipo=11, id=2 has 0 attachments and 0 relations) -> 204 then GET 404
    const resClean = await app.inject({ method: "DELETE", url: "/api/registros/11/2", headers });
    expect(resClean.statusCode).toBe(204);
    expect((await app.inject({ url: "/api/registros/11/2", headers })).statusCode).toBe(404);

    // 5. Missing ID -> 404
    const res404 = await app.inject({ method: "DELETE", url: "/api/registros/11/99999", headers });
    expect(res404.statusCode).toBe(404);
  });

  it("enforces impersonation rules over real PostgreSQL and audits in seguridad.auditoria", async () => {
    const suplantando = (modo: "ver" | "actuar", extra: Record<string, string> = {}) =>
      cabeceras(
        { EsUsuarioTecnico: true },
        {
          usuario_red: "prueba03",
          suplantacion: { actor_id_lanzadera: "7", actor_nombre: "Persona Prueba09", modo },
        },
        extra,
      );

    const payload = {
      asunto: "Registro en modo suplantacion",
      fecha: "2026-04-20",
      juridicas: { tde: true, tme: false, tsol: false, tis: false },
    };

    // ver -> 403
    expect(
      (
        await app.inject({
          method: "POST",
          url: "/api/registros/11",
          headers: await suplantando("ver"),
          payload,
        })
      ).statusCode,
    ).toBe(403);

    // actuar without X-Confirmar-Actuar -> 428
    expect(
      (
        await app.inject({
          method: "POST",
          url: "/api/registros/11",
          headers: await suplantando("actuar"),
          payload,
        })
      ).statusCode,
    ).toBe(428);

    // actuar with X-Confirmar-Actuar: 1 -> POST 201, PUT 200, DELETE 204
    const confirmada = { [CABECERA_CONFIRMAR_ACTUAR]: "1" };
    const resPost = await app.inject({
      method: "POST",
      url: "/api/registros/11",
      headers: await suplantando("actuar", confirmada),
      payload,
    });
    expect(resPost.statusCode).toBe(201);
    const creado = fichaRegistroSchema.parse(resPost.json());

    const resPut = await app.inject({
      method: "PUT",
      url: `/api/registros/11/${creado.id}`,
      headers: await suplantando("actuar", confirmada),
      payload: { ...payload, asunto: "Registro suplantado editado" },
    });
    expect(resPut.statusCode).toBe(200);

    const resDel = await app.inject({
      method: "DELETE",
      url: `/api/registros/11/${creado.id}`,
      headers: await suplantando("actuar", confirmada),
    });
    expect(resDel.statusCode).toBe(204);

    const { rows: filasAuditoria } = await sql<{
      actor_id: number;
      sujeto_id: number;
      modo: string;
      metodo: string;
      ruta: string;
    }>`SELECT actor_id, sujeto_id, modo, metodo, ruta
      FROM seguridad.auditoria
      ORDER BY id ASC`.execute(bd.db);

    expect(filasAuditoria).toEqual([
      { actor_id: 7, sujeto_id: 42, modo: "ver", metodo: "POST", ruta: "/api/registros/11" },
      { actor_id: 7, sujeto_id: 42, modo: "actuar", metodo: "POST", ruta: "/api/registros/11" },
      { actor_id: 7, sujeto_id: 42, modo: "actuar", metodo: "POST", ruta: "/api/registros/11" },
      {
        actor_id: 7,
        sujeto_id: 42,
        modo: "actuar",
        metodo: "PUT",
        ruta: `/api/registros/11/${creado.id}`,
      },
      {
        actor_id: 7,
        sujeto_id: 42,
        modo: "actuar",
        metodo: "DELETE",
        ruta: `/api/registros/11/${creado.id}`,
      },
    ]);
  });
});
