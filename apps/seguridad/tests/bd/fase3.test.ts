import { access, mkdtemp, readdir, readFile, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  adaptadorAnexosFs,
  ErrorAlmacenAnexos,
  type PuertoAlmacenAnexos,
} from "@dys/almacen-ficheros";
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
} from "../../src/shared/escritura.js";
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

  it("stores an attachment of exactly 50 MB and rejects one more byte without leaving anything", async () => {
    const limite = 50 * 1024 * 1024;
    const headers = {
      ...(await cabeceras()),
      "content-type": "application/octet-stream",
      [CABECERA_NOMBRE_ADJUNTO]: "grande.pdf",
    };
    const subir = (payload: Buffer) =>
      app.inject({ method: "POST", url: "/api/registros/11/2/adjuntos", headers, payload });
    const guardados = async () =>
      (
        await sql`SELECT 1 FROM seguridad_legacy.tb0adjuntos
        WHERE idtiporegistro = 11 AND idregistro = 2`.execute(bd.db)
      ).rows.length;

    const excedido = Buffer.alloc(limite + 1, 1);
    const rechazado = await subir(excedido);
    expect(rechazado.statusCode).toBe(413);
    expect(rechazado.json()).toEqual({
      error: "El archivo supera el tamaño máximo permitido de 50 MB.",
    });
    expect(await guardados()).toBe(0);
    expect(await readdir(dirAnexos)).toEqual([]);

    const res = await subir(excedido.subarray(1));
    expect(res.statusCode, res.body).toBe(201);
    expect(await guardados()).toBe(1);
    const [fichero = ""] = await readdir(dirAnexos);
    expect((await stat(join(dirAnexos, fichero))).size).toBe(limite);
  });

  describe("deleting a record with its attachments and relations", () => {
    const URL_BORRAR = "/api/registros/11/2";
    const CONFIRMADOS = "?adjuntos=2&relaciones=2";

    const subir = async (url: string, nombre: string) => {
      const res = await app.inject({
        method: "POST",
        url: `${url}/adjuntos`,
        headers: await cabeceras(
          { EsUsuarioTecnico: true },
          {},
          {
            "content-type": "application/octet-stream",
            [CABECERA_NOMBRE_ADJUNTO]: nombre,
          },
        ),
        payload: Buffer.from(`contenido de ${nombre}`),
      });
      expect(res.statusCode, res.body).toBe(201);
      return adjuntoFichaSchema.parse(res.json());
    };
    const relacionar = async (url: string, idTipoDestino: number, idRegistroDestino: number) => {
      const res = await app.inject({
        method: "POST",
        url: `${url}/relaciones`,
        headers: await cabeceras(),
        payload: { idTipoDestino, idRegistroDestino },
      });
      expect(res.statusCode, res.body).toBe(201);
      return relacionFichaSchema.parse(res.json());
    };
    /** 11:2 gets two attachments and a relation in each direction; 15:2 and 11:1 have their own. */
    const preparar = async () => {
      const propios = [
        await subir(URL_BORRAR, "reservado-uno.pdf"),
        await subir(URL_BORRAR, "reservado-dos.pdf"),
      ];
      await subir("/api/registros/15/2", "ajeno-mismo-numero.pdf");
      await subir("/api/registros/11/1", "ajeno-mismo-tipo.pdf");
      const relaciones = [
        await relacionar(URL_BORRAR, 15, 2),
        await relacionar("/api/registros/22/2", 11, 2),
      ];
      await relacionar("/api/registros/15/2", 18, 1);
      await relacionar("/api/registros/11/1", 15, 2);
      return { propios, relaciones };
    };
    type Fila = Record<string, unknown>;
    const filas = async (tabla: string, orden: string) =>
      (
        await sql<{ fila: Fila }>`SELECT to_jsonb(t) AS fila
          FROM ${sql.table(`seguridad_legacy.${tabla}`)} t ORDER BY ${sql.ref(orden)}`.execute(
          bd.db,
        )
      ).rows.map((r) => r.fila);
    const estado = async () => ({
      adjuntos: await filas("tb0adjuntos", "idadjunto"),
      relaciones: await filas("tb0registrosrelacionados", "idregistrorelacion"),
      contratistas: await filas("tbfichacontratista", "idfichacontratista"),
      relacionados: [
        await filas("tbformacion", "idformacion"),
        await filas("tbnormativas", "idnormativa"),
      ],
      ficheros: (await readdir(dirAnexos)).sort(),
    });
    const conAlmacen = async (almacen?: PuertoAlmacenAnexos, registro = logger) =>
      buildApp(loadConfig({ LANZADERA_JWKS: JSON.stringify(claves.jwks) }), {
        logger: registro,
        db: createDb<Database>(bd.url, logger),
        ...(almacen ? { almacen } : {}),
      });
    const registroConCaptura = () => {
      const lineas: string[] = [];
      const destino = { write: (linea: string) => void lineas.push(linea) };
      return {
        lineas,
        registro: createLogger({
          serviceName: "prueba",
          environment: "test",
          stdout: destino,
          stderr: destino,
        }),
      };
    };

    it("deletes everything of that record in one step and nothing of the others", async () => {
      const { propios, relaciones } = await preparar();
      const antes = await estado();
      expect(antes.ficheros).toHaveLength(4);

      const res = await app.inject({
        method: "DELETE",
        url: `${URL_BORRAR}${CONFIRMADOS}`,
        headers: await cabeceras(),
      });
      expect(res.statusCode, res.body).toBe(204);

      const idsAdjuntos = propios.map((a) => a.id);
      const idsRelaciones = relaciones.map((r) => r.idRelacion);
      const nombres = propios.map((a) => a.nombreAlmacen);
      expect(await estado()).toEqual({
        ...antes,
        adjuntos: antes.adjuntos.filter((a) => !idsAdjuntos.includes(a.idadjunto as number)),
        relaciones: antes.relaciones.filter(
          (r) => !idsRelaciones.includes(r.idregistrorelacion as number),
        ),
        contratistas: antes.contratistas.filter((c) => c.idfichacontratista !== 2),
        ficheros: antes.ficheros.filter((f) => !nombres.includes(f)),
      });
    });

    it("removes every repeated row of the ordered pair, keeps the inverse one and audits it once", async () => {
      // Seeded relation 2: 5/1 is the origin and 13/1 the related record.
      const { rows } = await sql<{
        id: number;
      }>`INSERT INTO seguridad_legacy.tb0registrosrelacionados
        (idtiporegistroarelacionar, idregistroarelacionar, idtiporegistrorelacionado, idregistrorelacionado)
        VALUES (5, 1, 13, 1), (13, 1, 5, 1), (5, 1, 13, 2), (5, 2, 13, 1), (5, 1, 18, 1)
        RETURNING idregistrorelacion::int AS id`.execute(bd.db);
      const repetida = rows[0]?.id;
      const antes = await estado();
      const { lineas, registro } = registroConCaptura();
      const otra = await conAlmacen(undefined, registro);
      try {
        const quitar = async (url: string) =>
          (await otra.inject({ method: "DELETE", url, headers: await cabeceras() })).statusCode;
        // From a record that is not in the relation, nothing is removed.
        expect(await quitar(`/api/registros/18/1/relaciones/${repetida}`)).toBe(404);
        expect(await estado()).toEqual(antes);
        // From the related record, too.
        expect(await quitar(`/api/registros/13/1/relaciones/${repetida}`)).toBe(204);
      } finally {
        await otra.close();
      }
      expect(await estado()).toEqual({
        ...antes,
        relaciones: antes.relaciones.filter(
          (r) => r.idregistrorelacion !== 2 && r.idregistrorelacion !== repetida,
        ),
      });
      const bajas = lineas
        .map((l) => JSON.parse(l))
        .filter((l) => l.event?.action === "seguridad.relacion.delete");
      expect(bajas.map((l) => l.details)).toEqual([
        { relacion_id: repetida, tipo_id: 13, registro_id: 1, filas: 2 },
      ]);
    });

    it("deletes nothing and answers 409 with the real counts unless both are the confirmed ones", async () => {
      await preparar();
      const antes = await estado();
      for (const consulta of [
        "",
        "?adjuntos=2",
        "?relaciones=2",
        "?adjuntos=1&relaciones=2",
        "?adjuntos=2&relaciones=3",
      ]) {
        const res = await app.inject({
          method: "DELETE",
          url: `${URL_BORRAR}${consulta}`,
          headers: await cabeceras(),
        });
        expect(res.statusCode, consulta).toBe(409);
        expect(res.json()).toEqual({
          error:
            "El registro tiene 2 documentos adjuntos y 2 relaciones. Para eliminarlo, confirme esos recuentos.",
          codigo: CODIGO_CONFLICTO_DEPENDENCIAS,
          adjuntos: 2,
          relaciones: 2,
        });
      }
      // Confirmed ones that are no longer there count as a change too.
      const sinNada = await app.inject({
        method: "DELETE",
        url: "/api/registros/18/2?adjuntos=1",
        headers: await cabeceras(),
      });
      expect(sinNada.statusCode).toBe(409);
      expect(sinNada.json()).toMatchObject({
        error:
          "El registro no tiene documentos adjuntos ni relaciones. Para eliminarlo, confirme esos recuentos.",
        adjuntos: 0,
        relaciones: 0,
      });
      expect(await estado()).toEqual(antes);
    });

    it("deletes nothing while the storage is down, and does not need it without attachments", async () => {
      await preparar();
      const antes = await estado();
      const conErrorDeLectura: PuertoAlmacenAnexos = {
        ...adaptadorAnexosFs(dirAnexos),
        existe: async () => {
          throw new ErrorAlmacenAnexos("error-lectura", "read failure");
        },
      };
      for (const [almacen, esperado] of [
        [undefined, 503],
        [adaptadorAnexosFs(join(dirAnexos, "no-montado")), 503],
        [conErrorDeLectura, 502],
      ] as const) {
        const otra = await conAlmacen(almacen);
        try {
          const res = await otra.inject({
            method: "DELETE",
            url: `${URL_BORRAR}${CONFIRMADOS}`,
            headers: await cabeceras(),
          });
          expect(res.statusCode, res.body).toBe(esperado);
          expect(await estado()).toEqual(antes);
          const soloRelacion = await otra.inject({
            method: "DELETE",
            url: "/api/registros/22/1?relaciones=9",
            headers: await cabeceras(),
          });
          expect(soloRelacion.statusCode).toBe(409);
        } finally {
          await otra.close();
        }
      }
      const sinAlmacen = await conAlmacen();
      try {
        const res = await sinAlmacen.inject({
          method: "DELETE",
          url: "/api/registros/22/1?relaciones=1",
          headers: await cabeceras(),
        });
        expect(res.statusCode, res.body).toBe(204);
      } finally {
        await sinAlmacen.close();
      }
    });

    it("answers 204 and logs only identifiers when a file cannot be removed", async () => {
      const { propios } = await preparar();
      const { lineas, registro } = registroConCaptura();
      const [primero, segundo] = propios;
      const real = adaptadorAnexosFs(dirAnexos);
      const otra = await conAlmacen(
        {
          ...real,
          borrar: async (clave) => {
            if (clave === primero?.nombreAlmacen) {
              throw new ErrorAlmacenAnexos("error-escritura", `cannot remove ${clave}`);
            }
            await real.borrar(clave);
          },
        },
        registro,
      );
      try {
        const res = await otra.inject({
          method: "DELETE",
          url: `${URL_BORRAR}${CONFIRMADOS}`,
          headers: await cabeceras(),
        });
        expect(res.statusCode, res.body).toBe(204);
      } finally {
        await otra.close();
      }
      const { adjuntos, ficheros } = await estado();
      expect(adjuntos.filter((a) => a.idtiporegistro === 11 && a.idregistro === 2)).toEqual([]);
      expect(ficheros).toContain(primero?.nombreAlmacen);
      expect(ficheros).not.toContain(segundo?.nombreAlmacen);

      const texto = lineas.join("\n");
      const huerfanos = lineas.filter((l) => l.includes("seguridad.adjunto.fichero_huerfano"));
      expect(huerfanos).toHaveLength(1);
      expect(huerfanos[0]).toContain(`"adjunto_id":${primero?.id}`);
      const baja = lineas
        .map((l) => JSON.parse(l))
        .filter((l) => l.event?.action === "seguridad.registro.delete");
      expect(baja).toHaveLength(1);
      expect(baja[0].details).toEqual({ tipo_id: 11, registro_id: 2, adjuntos: 2, relaciones: 2 });
      for (const a of propios) {
        expect(texto).not.toContain(a.nombreAlmacen);
        expect(texto).not.toContain(a.nombreLocal);
      }
    });

    it("waits for what the legacy application is still saving, and gives up without deleting", async () => {
      await preparar();
      const borrar = async () =>
        app.inject({
          method: "DELETE",
          url: `${URL_BORRAR}${CONFIRMADOS}`,
          headers: await cabeceras(),
        });
      // As the legacy application does: the row first, then the file, and only then the commit.
      const guardando = (dura: (peticion: ReturnType<typeof borrar>) => Promise<unknown>) =>
        bd.db.transaction().execute(async (trx) => {
          await sql`INSERT INTO seguridad_legacy.tb0adjuntos
            (idtiporegistro, idregistro, fechaadjunto, nombreadjuntolocal, nombreadjunto)
            VALUES (11, 2, now(), 'nuevo.pdf', '11_99999.pdf')`.execute(trx);
          const peticion = borrar();
          await dura(peticion);
          return { peticion };
        });
      const antes = await estado();

      const deshecha = guardando(async (peticion) => {
        const res = await peticion;
        expect(res.statusCode, res.body).toBe(503);
        expect(res.json()).toEqual({ error: expect.stringContaining("Inténtelo de nuevo") });
        throw new Error("rollback");
      });
      await expect(deshecha).rejects.toThrow("rollback");
      expect(await estado()).toEqual(antes);

      const { peticion } = await guardando((enCurso) =>
        Promise.race([enCurso, new Promise((sigue) => setTimeout(sigue, 500))]),
      );
      const res = await peticion;
      expect(res.statusCode, res.body).toBe(409);
      expect(res.json()).toMatchObject({ adjuntos: 3, relaciones: 2 });
      const despues = await estado();
      expect(despues.adjuntos).toHaveLength(antes.adjuntos.length + 1);
      expect({ ...despues, adjuntos: [] }).toEqual({ ...antes, adjuntos: [] });
    });

    it("keeps rows and files when the transaction fails", async () => {
      await preparar();
      // The record goes last: its attachments and relations are already deleted when this fails.
      await sql
        .raw(`CREATE FUNCTION public.falla() RETURNS trigger LANGUAGE plpgsql
        AS $$ BEGIN RAISE EXCEPTION 'fallo provocado'; END $$`)
        .execute(bd.db);
      await sql
        .raw(`CREATE TRIGGER falla BEFORE DELETE ON seguridad_legacy.tbfichacontratista
        FOR EACH ROW EXECUTE FUNCTION public.falla()`)
        .execute(bd.db);
      const antes = await estado();
      const res = await app.inject({
        method: "DELETE",
        url: `${URL_BORRAR}${CONFIRMADOS}`,
        headers: await cabeceras(),
      });
      expect(res.statusCode).toBe(500);
      expect(await estado()).toEqual(antes);
    });

    it("does not relate to a record that is being deleted", async () => {
      const headers = await cabeceras();
      const antes = await filas("tb0registrosrelacionados", "idregistrorelacion");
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
      expect(await filas("tb0registrosrelacionados", "idregistrorelacion")).toEqual(antes);
    });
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
