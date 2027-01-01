import { once } from "node:events";
import { access, mkdtemp, readdir, readFile, rm, stat } from "node:fs/promises";
import { request } from "node:http";
import { type AddressInfo, connect, createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { json } from "node:stream/consumers";
import {
  adaptadorAnexosFs,
  ErrorAlmacenAnexos,
  type PuertoAlmacenAnexos,
} from "@dys/almacen-ficheros";
import { createLogger } from "@dys/registro";
import type { FastifyInstance } from "fastify";
import { sql } from "kysely";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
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
  MAX_BYTES_ADJUNTO,
  SUBIDA_AGOTADA,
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

    it("counts and deletes attachments without a stored file name, without calling the storage for them", async () => {
      await sql`INSERT INTO seguridad_legacy.tb0adjuntos (idtiporegistro, idregistro, fechaadjunto, nombreadjunto)
        VALUES (18, 2, '2026-01-01', NULL), (18, 2, '2026-01-01', ''), (18, 2, '2026-01-01', '  ')`.execute(
        bd.db,
      );
      const borrados: string[] = [];
      const real = adaptadorAnexosFs(dirAnexos);
      const otra = await conAlmacen({
        ...real,
        borrar: async (clave) => void borrados.push(clave),
      });
      try {
        const pedir = async (adjuntos: number) =>
          otra.inject({
            method: "DELETE",
            url: `/api/registros/18/2?adjuntos=${adjuntos}`,
            headers: await cabeceras(),
          });
        const sinContarlos = await pedir(0);
        expect(sinContarlos.statusCode).toBe(409);
        expect(sinContarlos.json()).toMatchObject({ adjuntos: 3, relaciones: 0 });
        const res = await pedir(3);
        expect(res.statusCode, res.body).toBe(204);
      } finally {
        await otra.close();
      }
      const { adjuntos } = await estado();
      expect(adjuntos.filter((x) => x.idtiporegistro === 18 && x.idregistro === 2)).toEqual([]);
      expect(borrados).toEqual([]);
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

    it("answers a deadlock like a wait that ran out, without deleting", async () => {
      await preparar();
      const antes = await estado();
      const deshecha = bd.db.transaction().execute(async (trx) => {
        // The deletion locks attachments first and then waits here for the relations.
        await sql`LOCK TABLE seguridad_legacy.tb0registrosrelacionados IN ROW EXCLUSIVE MODE`.execute(
          trx,
        );
        const peticion = app.inject({
          method: "DELETE",
          url: `${URL_BORRAR}${CONFIRMADOS}`,
          headers: await cabeceras(),
        });
        await vi.waitFor(async () => {
          const { rows } = await sql`SELECT 1 FROM pg_locks WHERE NOT granted
            AND relation = 'seguridad_legacy.tb0registrosrelacionados'::regclass`.execute(trx);
          expect(rows).toHaveLength(1);
        });
        await sql`LOCK TABLE seguridad_legacy.tb0adjuntos IN ROW EXCLUSIVE MODE`.execute(trx);
        const res = await peticion;
        expect(res.statusCode, res.body).toBe(503);
        expect(res.json()).toEqual({ error: expect.stringContaining("Inténtelo de nuevo") });
        throw new Error("rollback");
      });
      await expect(deshecha).rejects.toThrow("rollback");
      expect(await estado()).toEqual(antes);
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

    describe("while an attachment is being uploaded", () => {
      afterEach(() => app.server.closeAllConnections());

      const cabecerasSubida = (nombre: string) =>
        cabeceras(
          { EsUsuarioTecnico: true },
          {},
          { "content-type": "application/octet-stream", [CABECERA_NOMBRE_ADJUNTO]: nombre },
        );
      const temporales = async () =>
        (await readdir(dirAnexos)).filter((nombre) => nombre.endsWith(".tmp"));
      /** Sends the headers and, if given, part of the body over a real connection, and leaves it open. */
      const empezar = async (registro: string, nombre: string, parte?: string) => {
        if (!app.server.listening) await app.listen({ host: "127.0.0.1", port: 0 });
        const peticion = request({
          host: "127.0.0.1",
          port: (app.server.address() as AddressInfo).port,
          method: "POST",
          path: `/api/registros/${registro}/adjuntos`,
          headers: await cabecerasSubida(nombre),
        });
        peticion.on("error", () => undefined);
        const respuesta = once(peticion, "response").then(async ([res]) => ({
          estado: res.statusCode,
          cuerpo: await json(res),
        }));
        respuesta.catch(() => undefined);
        if (parte === undefined) peticion.flushHeaders();
        else {
          const antes = (await temporales()).length;
          peticion.write(parte);
          await vi.waitFor(async () => expect(await temporales()).toHaveLength(antes + 1), 5_000);
        }
        return { peticion, respuesta };
      };
      const borrar = async (registro: string) => {
        const url = `/api/registros/${registro}`;
        const res = await app.inject({ method: "DELETE", url, headers: await cabeceras() });
        expect(res.statusCode, res.body).toBe(204);
      };

      it("deletes another record, and then stores the whole file", async () => {
        const antes = await estado();
        const { peticion, respuesta } = await empezar("11/1", "lenta.PDF", "primera ");
        await borrar("11/2");
        peticion.end("segunda");
        const { estado: codigo, cuerpo } = await respuesta;
        expect(codigo).toBe(201);
        const { id, nombreAlmacen, fecha } = adjuntoFichaSchema.parse(cuerpo);
        expect(nombreAlmacen).toBe(`11_${String(id).padStart(5, "0")}.PDF`);
        const despues = await estado();
        expect(despues.ficheros).toEqual([nombreAlmacen]);
        expect(await readFile(join(dirAnexos, nombreAlmacen ?? ""), "utf8")).toBe(
          "primera segunda",
        );
        expect(despues.adjuntos).toEqual([
          ...antes.adjuntos,
          {
            idadjunto: id,
            idregistro: 1,
            idtiporegistro: 11,
            fechaadjunto: expect.stringContaining(`${fecha}T`),
            nombreadjuntolocal: "lenta.PDF",
            nombreadjunto: nombreAlmacen,
            adjuntoencriptado: null,
          },
        ]);
      });

      it("deletes that same record, and the upload ends in 404 leaving nothing", async () => {
        const antes = await estado();
        const { peticion, respuesta } = await empezar("11/2", "tarde.pdf", "primera ");
        await borrar("11/2");
        peticion.end("segunda");
        expect(await respuesta).toEqual({
          estado: 404,
          cuerpo: { error: "No se ha encontrado el registro." },
        });
        const despues = await estado();
        expect(despues.adjuntos).toEqual(antes.adjuntos);
        expect(despues.ficheros).toEqual([]);
      });

      it("stores only one of two simultaneous uploads with the same name", async () => {
        const antes = await estado();
        const subidas = [
          await empezar("11/2", "igual.pdf", "una "),
          await empezar("11/2", "IGUAL.pdf", "otra "),
        ];
        for (const { peticion } of subidas) peticion.end("entera");
        const respuestas = await Promise.all(subidas.map((s) => s.respuesta));
        expect(respuestas.map((r) => r.estado).sort()).toEqual([201, 409]);
        expect(respuestas.find((r) => r.estado === 409)?.cuerpo).toEqual({
          error: "Ya existe un archivo adjunto con el mismo nombre en este registro.",
          codigo: CODIGO_ADJUNTO_DUPLICADO,
        });
        const despues = await estado();
        expect(despues.adjuntos).toHaveLength(antes.adjuntos.length + 1);
        expect(despues.ficheros).toEqual([despues.adjuntos.at(-1)?.nombreadjunto]);
      });

      it("answers an unknown record or a repeated name without waiting for the body", async () => {
        await subir(URL_BORRAR, "repetido.pdf");
        for (const [registro, esperado] of Object.entries({ "11/99999": 404, "11/2": 409 })) {
          const { peticion, respuesta } = await empezar(registro, "repetido.pdf");
          expect((await respuesta).estado).toBe(esperado);
          peticion.destroy();
        }
      });

      it("leaves neither row nor file when the client disconnects or the file is too large", async () => {
        const antes = await estado();
        const { peticion } = await empezar("11/2", "cortada.pdf", "primera ");
        peticion.destroy();
        await vi.waitFor(async () => expect(await temporales()).toEqual([]), 5_000);
        // Without a declared length the limit is only found while receiving.
        const grande = await empezar("11/2", "grande.pdf", "x");
        grande.peticion.end(Buffer.alloc(MAX_BYTES_ADJUNTO));
        expect((await grande.respuesta).estado).toBe(413);
        expect(await estado()).toEqual(antes);
      });

      it("receives three files at once, and rejects one more until another ends, however it ends", async () => {
        const intentar = async (nombre: string) =>
          app.inject({
            method: "POST",
            url: `${URL_BORRAR}/adjuntos`,
            headers: await cabecerasSubida(nombre),
            payload: Buffer.from("contenido"),
          });
        const antes = await estado();
        // Twice: a place that was not given back would be missing the second time.
        for (const vuelta of ["a", "b"]) {
          const [cortada, ...enteras] = [
            await empezar("11/2", `${vuelta}1.pdf`, "primera "),
            await empezar("11/2", `${vuelta}2.pdf`, "primera "),
            await empezar("11/1", `${vuelta}3.pdf`, "primera "),
          ];
          for (let veces = 0; veces < 2; veces += 1) {
            // Only its headers: the answer does not wait for the file.
            const { peticion, respuesta } = await empezar("11/2", `${vuelta}4.pdf`);
            expect(await respuesta).toEqual({
              estado: 503,
              cuerpo: {
                error:
                  "En este momento se están subiendo otros archivos y este no se ha guardado. Espere unos segundos y vuelva a intentarlo.",
              },
            });
            peticion.destroy();
          }
          expect(await temporales()).toHaveLength(3);
          cortada?.peticion.destroy();
          await vi.waitFor(async () =>
            expect((await intentar(`${vuelta}4.pdf`)).statusCode).toBe(201),
          );
          for (const { peticion, respuesta } of enteras) {
            peticion.end("segunda");
            expect((await respuesta).estado).toBe(201);
          }
        }
        const despues = await estado();
        expect(despues.adjuntos).toHaveLength(antes.adjuntos.length + 6);
        expect(despues.ficheros).toHaveLength(6);
      });

      it("cuts who keeps sending a byte now and then, leaves nothing and gives its place back", async () => {
        expect(app.server.requestTimeout).toBe(5 * 60 * 1000);
        // How often Node looks for the expired ones; it is read when it starts listening.
        Object.assign(app.server, { connectionsCheckingInterval: 100 });
        const antes = await estado();
        const lentas = [
          await empezar("11/2", "lenta1.pdf", "x"),
          await empezar("11/2", "lenta2.pdf", "x"),
          await empezar("11/2", "lenta3.pdf", "x"),
        ];
        const goteo = setInterval(() => {
          for (const { peticion } of lentas) peticion.write("x");
        }, 100);
        try {
          const cuarta = await empezar("11/2", "cuarta.pdf");
          expect((await cuarta.respuesta).estado).toBe(503);
          cuarta.peticion.destroy();
          Object.assign(app.server, { requestTimeout: 1_000, headersTimeout: 1_000 });
          await vi.waitFor(async () => expect(await temporales()).toEqual([]), 10_000);
        } finally {
          clearInterval(goteo);
        }
        expect(await estado()).toEqual(antes);
        await subir(URL_BORRAR, "cuarta.pdf");
      });

      it("tells in Spanish who did not send the whole file in time that it was not stored", async () => {
        Object.assign(app.server, { connectionsCheckingInterval: 100 });
        const antes = await estado();
        const { respuesta } = await empezar("11/2", "lenta.pdf", "x");
        Object.assign(app.server, { requestTimeout: 1_000, headersTimeout: 1_000 });
        expect(await respuesta).toEqual({ estado: 408, cuerpo: { error: SUBIDA_AGOTADA } });
        await vi.waitFor(async () => expect(await estado()).toEqual(antes), 5_000);
      });

      it.each([
        [
          "the record",
          sql`SELECT 1 FROM seguridad_legacy.tbfichacontratista
            WHERE idfichacontratista = 2 FOR UPDATE`,
        ],
        [
          "the attachments",
          sql`LOCK TABLE seguridad_legacy.tb0adjuntos IN SHARE ROW EXCLUSIVE MODE`,
        ],
      ])(
        "gives up storing while somebody holds %s, and gives the places back",
        async (_que, bloqueo) => {
          const antes = await estado();
          const deshecha = bd.db.transaction().execute(async (trx) => {
            await bloqueo.execute(trx);
            const subidas = ["1.pdf", "2.pdf", "3.pdf"].map(async (nombre) =>
              app.inject({
                method: "POST",
                url: `${URL_BORRAR}/adjuntos`,
                headers: await cabecerasSubida(nombre),
                payload: Buffer.from("contenido"),
              }),
            );
            const respuestas = await Promise.race([
              Promise.all(subidas),
              new Promise<never>((_sigue, falla) =>
                setTimeout(falla, 15_000, new Error("still waiting")),
              ),
            ]);
            for (const res of respuestas) {
              expect(res.statusCode, res.body).toBe(503);
              expect(res.json()).toEqual({
                error:
                  "No se ha guardado el archivo: en este momento alguien está guardando este registro o eliminando cualquier otro, y hay que esperar a que termine. Inténtelo de nuevo en unos segundos.",
              });
            }
            throw new Error("rollback");
          });
          await expect(deshecha).rejects.toThrow("rollback");
          expect(await estado()).toEqual(antes);
          await subir(URL_BORRAR, "1.pdf");
        },
      );

      it.each([
        ["waits for a commit still in progress and finds its row", 1, 201],
        ["keeps the file of a commit that ends after giving up, and audits it then", 6, 500],
      ])("when the answer of the commit is lost, %s", async (_caso, segundos, esperado) => {
        await sql
          .raw(`CREATE FUNCTION public.tarda() RETURNS trigger LANGUAGE plpgsql
          AS $$ BEGIN PERFORM pg_sleep(${segundos}); RETURN NULL; END $$;
          CREATE CONSTRAINT TRIGGER tarda AFTER INSERT ON seguridad_legacy.tb0adjuntos
          DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.tarda()`)
          .execute(bd.db);
        // Between the server and PostgreSQL: it delivers the first commit and hangs up on the server.
        const real = new URL(bd.url);
        const url = new URL(bd.url);
        let cortado = false;
        const intermedio = createServer((servidor) => {
          const base = connect(Number(real.port), real.hostname);
          for (const extremo of [servidor, base]) extremo.on("error", () => undefined);
          base.pipe(servidor);
          servidor.on("data", (datos) => {
            base.write(datos);
            if (cortado || !datos.includes("commit")) return;
            cortado = true;
            servidor.destroy();
          });
          // PostgreSQL goes on with what it has already received.
          servidor.on("close", () => base.resume().end());
        });
        await once(intermedio.listen(0, "127.0.0.1"), "listening");
        url.hostname = "127.0.0.1";
        url.port = String((intermedio.address() as AddressInfo).port);
        const { lineas, registro } = registroConCaptura();
        const otra = await buildApp(loadConfig({ LANZADERA_JWKS: JSON.stringify(claves.jwks) }), {
          logger: registro,
          db: createDb<Database>(url.href, logger),
          almacen: adaptadorAnexosFs(dirAnexos),
        });
        try {
          const res = await otra.inject({
            method: "POST",
            url: `${URL_BORRAR}/adjuntos`,
            headers: await cabecerasSubida("reservado.pdf"),
            payload: Buffer.from("contenido"),
          });
          expect(cortado).toBe(true);
          expect(res.statusCode, res.body).toBe(esperado);
          await vi.waitFor(async () => {
            const { adjuntos, ficheros } = await estado();
            const fila = adjuntos.find((a) => a.nombreadjuntolocal === "reservado.pdf");
            expect(ficheros).toEqual([fila?.nombreadjunto]);
          }, 15_000);
          const codigo = esperado === 201 ? "confirmacion_perdida" : "fichero_huerfano";
          expect(lineas.filter((l) => l.includes(`seguridad.adjunto.${codigo}`))).toEqual([
            expect.stringMatching(/"registro_id":2,"adjunto_id":\d+/),
          ]);
          const altas = () =>
            lineas.filter((l) => l.includes('"action":"seguridad.adjunto.create"'));
          await vi.waitFor(() => expect(altas()).toHaveLength(1), 5_000);
          const [adjunto] = (await estado()).adjuntos.slice(-1);
          expect(JSON.parse(altas()[0] ?? "").details).toEqual({
            tipo_id: 11,
            registro_id: 2,
            adjunto_id: adjunto?.idadjunto,
            bytes: 9,
          });
          expect(lineas.join("\n")).not.toMatch(/reservado|11_\d{5}/);
        } finally {
          await otra.close();
          intermedio.close();
        }
      });

      it("leaves neither row nor file when the storage or the commit fails, and logs a failed cleanup", async () => {
        const antes = await estado();
        const real = adaptadorAnexosFs(dirAnexos);
        const sinConfirmar: PuertoAlmacenAnexos = {
          ...real,
          recibir: async (...datos) => ({
            ...(await real.recibir(...datos)),
            confirmar: async () =>
              Promise.reject(new ErrorAlmacenAnexos("error-escritura", "cannot rename")),
          }),
        };
        const sinBorrar: PuertoAlmacenAnexos = {
          ...real,
          borrar: async (clave) =>
            Promise.reject(new ErrorAlmacenAnexos("error-escritura", `cannot remove ${clave}`)),
        };
        const { lineas, registro } = registroConCaptura();
        const intentar = async (almacen: PuertoAlmacenAnexos) => {
          const otra = await conAlmacen(almacen, registro);
          const res = await otra.inject({
            method: "POST",
            url: `${URL_BORRAR}/adjuntos`,
            headers: await cabecerasSubida("reservado.pdf"),
            payload: Buffer.from("contenido"),
          });
          await otra.close();
          return res.statusCode;
        };
        expect(await intentar(sinConfirmar)).toBe(502);
        expect(await estado()).toEqual(antes);

        // Deferred: the insert goes well and it is the commit that fails.
        await sql
          .raw(`CREATE FUNCTION public.falla() RETURNS trigger LANGUAGE plpgsql
          AS $$ BEGIN RAISE EXCEPTION 'fallo provocado'; END $$;
          CREATE CONSTRAINT TRIGGER falla AFTER INSERT ON seguridad_legacy.tb0adjuntos
          DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.falla()`)
          .execute(bd.db);
        expect(await intentar(real)).toBe(500);
        expect(await estado()).toEqual(antes);

        expect(await intentar(sinBorrar)).toBe(500);
        const { ficheros, ...resto } = await estado();
        expect({ ...resto, ficheros: [] }).toEqual(antes);
        expect(ficheros).toHaveLength(1);
        const huerfanos = lineas.filter((l) => l.includes("seguridad.adjunto.fichero_huerfano"));
        expect(huerfanos).toEqual([expect.stringMatching(/"registro_id":2,"adjunto_id":\d+/)]);
        expect(lineas.join("\n")).not.toMatch(/reservado|11_\d{5}/);
      });
    });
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
