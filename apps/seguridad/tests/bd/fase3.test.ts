import { access, mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { adaptadorAnexosFs } from "@dys/almacen-ficheros";
import { createLogger } from "@dys/registro";
import type { FastifyInstance } from "fastify";
import { sql } from "kysely";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { buildApp } from "../../src/server/app.js";
import { loadConfig } from "../../src/server/config.js";
import { createDb, type Database } from "../../src/server/db.js";
import { sembrar } from "../../src/server/seed-datos.js";
import { CABECERA_CONFIRMAR_ACTUAR } from "../../src/shared/escritura.js";
import {
  CABECERA_NOMBRE_ADJUNTO,
  CODIGO_ADJUNTO_DUPLICADO,
  CODIGO_RELACION_DUPLICADA,
} from "../../src/shared/fase3.js";
import {
  adjuntoFichaSchema,
  fichaRegistroSchema,
  relacionFichaSchema,
} from "../../src/shared/ficha.js";
import { CABECERA_PASE, type Claves, crearClaves, firmarPase } from "../ayudas.js";
import { type BdTemporal, crearBd } from "./pg.js";

const logger = createLogger({ serviceName: "prueba", environment: "test", enabled: false });
const MISMO_ORIGEN = { "sec-fetch-site": "same-origin" };

describe("Phase-3 relations and attachments write API over PostgreSQL", () => {
  let bd: BdTemporal;
  let claves: Claves;
  let app: FastifyInstance;
  let dirAnexos: string;

  beforeEach(async () => {
    bd = await crearBd(true);
    await sembrar(bd.db);
    dirAnexos = await mkdtemp(join(tmpdir(), "seguridad-bd-fase3-"));
    claves = await crearClaves();
    app = await buildApp(loadConfig({ LANZADERA_JWKS: JSON.stringify(claves.jwks) }), {
      logger,
      db: createDb<Database>(bd.url, logger),
      almacen: adaptadorAnexosFs(dirAnexos),
    });
  });

  afterEach(async () => {
    await app.close();
    await bd.cerrar();
    await rm(dirAnexos, { recursive: true, force: true });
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

  it("creates, deduplicates bidirectionally, exposes idRelacion in ficha, deletes relation, and unblocks safe-delete", async () => {
    const headers = await cabeceras({ EsUsuarioAdministrador: true });

    // Self-relation -> 400
    expect(
      (
        await app.inject({
          method: "POST",
          url: "/api/registros/11/2/relaciones",
          headers,
          payload: { idTipoDestino: 11, idRegistroDestino: 2 },
        })
      ).statusCode,
    ).toBe(400);

    // Missing origin / destination -> 404
    expect(
      (
        await app.inject({
          method: "POST",
          url: "/api/registros/11/99999/relaciones",
          headers,
          payload: { idTipoDestino: 15, idRegistroDestino: 2 },
        })
      ).statusCode,
    ).toBe(404);
    expect(
      (
        await app.inject({
          method: "POST",
          url: "/api/registros/11/2/relaciones",
          headers,
          payload: { idTipoDestino: 15, idRegistroDestino: 99999 },
        })
      ).statusCode,
    ).toBe(404);

    // Create relation (11:2 -> 15:2) -> 201
    const resCreate = await app.inject({
      method: "POST",
      url: "/api/registros/11/2/relaciones",
      headers,
      payload: { idTipoDestino: 15, idRegistroDestino: 2 },
    });
    expect(resCreate.statusCode).toBe(201);
    const creada = relacionFichaSchema.parse(resCreate.json());
    expect(creada.idRelacion).toBeGreaterThan(4);
    expect(creada.idTipo).toBe(15);
    expect(creada.idRegistro).toBe(2);
    expect(creada.direccion).toBe("origen");

    // Duplicate in same direction (A -> B) -> 409
    const resDupAb = await app.inject({
      method: "POST",
      url: "/api/registros/11/2/relaciones",
      headers,
      payload: { idTipoDestino: 15, idRegistroDestino: 2 },
    });
    expect(resDupAb.statusCode).toBe(409);
    expect(resDupAb.json()).toMatchObject({ codigo: CODIGO_RELACION_DUPLICADA });

    // Duplicate in reverse direction (B -> A) -> 409
    const resDupBa = await app.inject({
      method: "POST",
      url: "/api/registros/15/2/relaciones",
      headers,
      payload: { idTipoDestino: 11, idRegistroDestino: 2 },
    });
    expect(resDupBa.statusCode).toBe(409);
    expect(resDupBa.json()).toMatchObject({ codigo: CODIGO_RELACION_DUPLICADA });

    // As the legacy application does: the origin cannot have two related records with the same number.
    const mismoNumero = await app.inject({
      method: "POST",
      url: "/api/registros/11/2/relaciones",
      headers,
      payload: { idTipoDestino: 22, idRegistroDestino: 2 },
    });
    expect(mismoNumero.statusCode).toBe(409);
    expect(mismoNumero.json()).toMatchObject({
      codigo: CODIGO_RELACION_DUPLICADA,
      error: expect.stringContaining("n.º 2"),
    });

    // Also when the other relation is still being saved: the request waits for it and then rejects.
    const { peticion } = await bd.db.transaction().execute(async (trx) => {
      await sql`SELECT 1 FROM seguridad_legacy.tbfichacontratista
        WHERE idfichacontratista = 1 FOR NO KEY UPDATE`.execute(trx);
      await sql`INSERT INTO seguridad_legacy.tb0registrosrelacionados
        (idtiporegistroarelacionar, idregistroarelacionar, idtiporegistrorelacionado, idregistrorelacionado)
        VALUES (11, 1, 18, 2)`.execute(trx);
      const enCurso = app.inject({
        method: "POST",
        url: "/api/registros/11/1/relaciones",
        headers,
        payload: { idTipoDestino: 22, idRegistroDestino: 2 },
      });
      await Promise.race([enCurso, new Promise((sigue) => setTimeout(sigue, 500))]);
      return { peticion: enCurso };
    });
    expect((await peticion).statusCode).toBe(409);

    // GET ficha returns idRelacion on both endpoints
    const fichaOrigen = fichaRegistroSchema.parse(
      (await app.inject({ url: "/api/registros/11/2", headers })).json(),
    );
    expect(fichaOrigen.relaciones).toContainEqual(
      expect.objectContaining({
        idRelacion: creada.idRelacion,
        idTipo: 15,
        idRegistro: 2,
        direccion: "origen",
      }),
    );

    const fichaDestino = fichaRegistroSchema.parse(
      (await app.inject({ url: "/api/registros/15/2", headers })).json(),
    );
    expect(fichaDestino.relaciones).toContainEqual(
      expect.objectContaining({
        idRelacion: creada.idRelacion,
        idTipo: 11,
        idRegistro: 2,
        direccion: "destino",
      }),
    );

    // Safe delete is blocked while relation exists -> 409
    expect(
      (await app.inject({ method: "DELETE", url: "/api/registros/11/2", headers })).statusCode,
    ).toBe(409);

    // Delete relation from destination side -> 204 (leaves unrelated relations intact)
    const resDelRel = await app.inject({
      method: "DELETE",
      url: `/api/registros/15/2/relaciones/${creada.idRelacion}`,
      headers,
    });
    expect(resDelRel.statusCode).toBe(204);

    // Deleting again -> 404
    expect(
      (
        await app.inject({
          method: "DELETE",
          url: `/api/registros/15/2/relaciones/${creada.idRelacion}`,
          headers,
        })
      ).statusCode,
    ).toBe(404);

    // Safe delete of record 11:2 now succeeds -> 204
    expect(
      (await app.inject({ method: "DELETE", url: "/api/registros/11/2", headers })).statusCode,
    ).toBe(204);
  });

  it("uploads attachment with NULL adjuntoencriptado, streams exact download bytes, rejects duplicates, and deletes physical + missing files", async () => {
    const headersBase = await cabeceras({ EsUsuarioTecnico: true });
    const contenido = Buffer.from("%PDF-1.4 Documento de prueba fase 3\n", "utf8");
    const nombreLocal = "Acta evaluación 2026.PDF";

    // An extension the storage does not admit -> 400, and nothing is stored
    for (const nombre of ["acta.a:b", `a.${"b".repeat(253)}`]) {
      const rara = await app.inject({
        method: "POST",
        url: "/api/registros/11/2/adjuntos",
        headers: {
          ...headersBase,
          "content-type": "application/octet-stream",
          [CABECERA_NOMBRE_ADJUNTO]: encodeURIComponent(nombre),
        },
        payload: contenido,
      });
      expect(rara.statusCode, rara.body).toBe(400);
      expect(rara.json()).toMatchObject({ error: expect.stringContaining("extensión") });
    }
    expect(
      (
        await sql`SELECT 1 FROM seguridad_legacy.tb0adjuntos
        WHERE idtiporegistro = 11 AND idregistro = 2`.execute(bd.db)
      ).rows,
    ).toEqual([]);

    // Upload -> 201
    const resUpload = await app.inject({
      method: "POST",
      url: "/api/registros/11/2/adjuntos",
      headers: {
        ...headersBase,
        "content-type": "application/octet-stream",
        [CABECERA_NOMBRE_ADJUNTO]: encodeURIComponent(nombreLocal),
      },
      payload: contenido,
    });
    expect(resUpload.statusCode).toBe(201);
    const adjunto = adjuntoFichaSchema.parse(resUpload.json());
    expect(adjunto.id).toBeGreaterThan(4);
    expect(adjunto.nombreLocal).toBe(nombreLocal);
    const claveEsperada = `11_${String(adjunto.id).padStart(5, "0")}.PDF`;
    expect(adjunto.nombreAlmacen).toBe(claveEsperada);
    expect(adjunto.encriptado).toBe(false);

    // Verify physical file on disk and raw DB column `adjuntoencriptado IS NULL` (D-06)
    expect(await readFile(join(dirAnexos, claveEsperada))).toEqual(contenido);
    const { rows: rawAdj } = await sql<{
      nombreadjunto: string | null;
      adjuntoencriptado: string | null;
    }>`SELECT nombreadjunto, adjuntoencriptado
      FROM seguridad_legacy.tb0adjuntos
      WHERE idadjunto = ${adjunto.id}`.execute(bd.db);
    expect(rawAdj[0]).toEqual({ nombreadjunto: claveEsperada, adjuntoencriptado: null });

    // Download via GET returns exact bytes
    const resDownload = await app.inject({
      url: `/api/registros/11/2/adjuntos/${adjunto.id}`,
      headers: headersBase,
    });
    expect(resDownload.statusCode).toBe(200);
    expect(resDownload.rawPayload).toEqual(contenido);

    // Case-insensitive duplicate upload -> 409
    const resDup = await app.inject({
      method: "POST",
      url: "/api/registros/11/2/adjuntos",
      headers: {
        ...headersBase,
        "content-type": "application/octet-stream",
        [CABECERA_NOMBRE_ADJUNTO]: encodeURIComponent("ACTA EVALUACIÓN 2026.PDF"),
      },
      payload: contenido,
    });
    expect(resDup.statusCode).toBe(409);
    expect(resDup.json()).toMatchObject({ codigo: CODIGO_ADJUNTO_DUPLICADO });

    // Safe delete of record 11:2 blocked while attachment exists -> 409
    expect(
      (await app.inject({ method: "DELETE", url: "/api/registros/11/2", headers: headersBase }))
        .statusCode,
    ).toBe(409);

    // Delete attachment -> 204, DB row AND physical file removed
    const resDel = await app.inject({
      method: "DELETE",
      url: `/api/registros/11/2/adjuntos/${adjunto.id}`,
      headers: headersBase,
    });
    expect(resDel.statusCode).toBe(204);
    await expect(access(join(dirAnexos, claveEsperada))).rejects.toThrow();
    expect(
      (
        await app.inject({
          url: `/api/registros/11/2/adjuntos/${adjunto.id}`,
          headers: headersBase,
        })
      ).statusCode,
    ).toBe(404);

    // Safe delete of record 11:2 succeeds once attachment is removed -> 204
    expect(
      (await app.inject({ method: "DELETE", url: "/api/registros/11/2", headers: headersBase }))
        .statusCode,
    ).toBe(204);

    // Delete seeded attachment whose physical file is missing on disk (21:1 -> adjunto 4) -> 204
    const resDelMissingFile = await app.inject({
      method: "DELETE",
      url: "/api/registros/21/1/adjuntos/4",
      headers: headersBase,
    });
    expect(resDelMissingFile.statusCode).toBe(204);
  });

  it("does not relate to a record that is being deleted", async () => {
    const headers = await cabeceras();
    const relaciones = async () =>
      (
        await sql`SELECT * FROM seguridad_legacy.tb0registrosrelacionados
          ORDER BY idregistrorelacion`.execute(bd.db)
      ).rows;
    const antes = await relaciones();
    const { peticion } = await bd.db.transaction().execute(async (trx) => {
      await sql`DELETE FROM seguridad_legacy.tbfichacontratista
        WHERE idfichacontratista = 2`.execute(trx);
      const enCurso = app.inject({
        method: "POST",
        url: "/api/registros/15/2/relaciones",
        headers,
        payload: { idTipoDestino: 11, idRegistroDestino: 2 },
      });
      await Promise.race([enCurso, new Promise((sigue) => setTimeout(sigue, 500))]);
      return { peticion: enCurso };
    });
    expect((await peticion).statusCode).toBe(404);
    expect(await relaciones()).toEqual(antes);
  });

  it("enforces impersonation (ver 403, actuar 428 / 201 / 204) and audits in seguridad.auditoria", async () => {
    const suplantando = (modo: "ver" | "actuar", extra: Record<string, string> = {}) =>
      cabeceras(
        { EsUsuarioTecnico: true },
        {
          usuario_red: "prueba03",
          suplantacion: { actor_id_lanzadera: "7", actor_nombre: "Persona Prueba09", modo },
        },
        extra,
      );

    // Relations: ver -> 403, actuar without header -> 428, actuar confirmed -> 201 + 204
    expect(
      (
        await app.inject({
          method: "POST",
          url: "/api/registros/11/2/relaciones",
          headers: await suplantando("ver"),
          payload: { idTipoDestino: 15, idRegistroDestino: 2 },
        })
      ).statusCode,
    ).toBe(403);
    expect(
      (
        await app.inject({
          method: "POST",
          url: "/api/registros/11/2/relaciones",
          headers: await suplantando("actuar"),
          payload: { idTipoDestino: 15, idRegistroDestino: 2 },
        })
      ).statusCode,
    ).toBe(428);

    const resRel = await app.inject({
      method: "POST",
      url: "/api/registros/11/2/relaciones",
      headers: await suplantando("actuar", { [CABECERA_CONFIRMAR_ACTUAR]: "1" }),
      payload: { idTipoDestino: 15, idRegistroDestino: 2 },
    });
    expect(resRel.statusCode).toBe(201);
    const rel = relacionFichaSchema.parse(resRel.json());

    expect(
      (
        await app.inject({
          method: "DELETE",
          url: `/api/registros/11/2/relaciones/${rel.idRelacion}`,
          headers: await suplantando("actuar", { [CABECERA_CONFIRMAR_ACTUAR]: "1" }),
        })
      ).statusCode,
    ).toBe(204);

    // Attachments: ver -> 403, actuar without header -> 428, actuar confirmed -> 201 + 204
    const adjHeaders = {
      "content-type": "application/octet-stream",
      [CABECERA_NOMBRE_ADJUNTO]: "suplantado.pdf",
    };
    expect(
      (
        await app.inject({
          method: "POST",
          url: "/api/registros/11/2/adjuntos",
          headers: await suplantando("ver", adjHeaders),
          payload: Buffer.from("contenido"),
        })
      ).statusCode,
    ).toBe(403);
    expect(
      (
        await app.inject({
          method: "POST",
          url: "/api/registros/11/2/adjuntos",
          headers: await suplantando("actuar", adjHeaders),
          payload: Buffer.from("contenido"),
        })
      ).statusCode,
    ).toBe(428);

    const resAdj = await app.inject({
      method: "POST",
      url: "/api/registros/11/2/adjuntos",
      headers: await suplantando("actuar", {
        ...adjHeaders,
        [CABECERA_CONFIRMAR_ACTUAR]: "1",
      }),
      payload: Buffer.from("contenido"),
    });
    expect(resAdj.statusCode).toBe(201);
    const adj = adjuntoFichaSchema.parse(resAdj.json());

    expect(
      (
        await app.inject({
          method: "DELETE",
          url: `/api/registros/11/2/adjuntos/${adj.id}`,
          headers: await suplantando("actuar", { [CABECERA_CONFIRMAR_ACTUAR]: "1" }),
        })
      ).statusCode,
    ).toBe(204);

    const { rows: filasAuditoria } = await sql<{
      actor_id: number;
      sujeto_id: number;
      modo: string;
      metodo: string;
      ruta: string;
    }>`SELECT actor_id, sujeto_id, modo, metodo, ruta
      FROM seguridad.auditoria
      ORDER BY id ASC`.execute(bd.db);

    expect(filasAuditoria).toHaveLength(8);
    expect(filasAuditoria.every((f) => f.actor_id === 7 && f.sujeto_id === 42)).toBe(true);
  });
});
