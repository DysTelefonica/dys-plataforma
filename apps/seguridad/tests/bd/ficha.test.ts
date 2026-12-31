import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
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
import { fichaRegistroSchema } from "../../src/shared/ficha.js";
import { CABECERA_PASE, type Claves, crearClaves, firmarPase } from "../ayudas.js";
import { type BdTemporal, crearBd } from "./pg.js";

/** The search form of each type, as it is called in the legacy application. */
const FORMULARIOS_BUSQUEDA: readonly [number, string][] = [
  [1, "FormMatClasificadoSIntegracionBusqueda"],
  [2, "FormMatClasificadoReciboEntregaBusqueda"],
  [3, "FormMatClasificadoReciboTransporteBusqueda"],
  [4, "FormSOlDocClasBusqueda"],
  [5, "FormBuzonTEBusqueda"],
  [6, "FormNombramientoJSBusqueda"],
  [7, "FormHSEMHSESBusqueda"],
  [8, "FormSeguridadEdificioBusqueda"],
  [9, "FormInformeBusqueda"],
  [10, "FormAcreditacionSistemaBusqueda"],
  [11, "FormFichaContratistaBusqueda"],
  [12, "FormInventarioDocumentacionClasificadaBusqueda"],
  [13, "FormCorrespondenciaBusqueda"],
  [15, "FormFormacionBusqueda"],
  [16, "FormCriptoBusqueda"],
  [17, "FormInspeccionesAuditoriasSeguridadBusqueda"],
  [18, "FormCertificadosBusqueda"],
  [19, "FormPoderesSeguridadBusqueda"],
  [20, "FormPlanesSeguridadBusqueda"],
  [21, "FormENSBusqueda"],
  [22, "FormNormativaBusqueda"],
];

const logger = createLogger({ serviceName: "prueba", environment: "test", enabled: false });

describe("typed record detail, attachments and contextual help over PostgreSQL", () => {
  let bd: BdTemporal;
  let claves: Claves;
  let app: FastifyInstance;
  let dirAnexos: string;

  beforeEach(async () => {
    bd = await crearBd(true);
    await sembrar(bd.db);
    dirAnexos = await mkdtemp(join(tmpdir(), "seguridad-bd-anexos-"));
    await writeFile(join(dirAnexos, "13_00003.pdf"), Buffer.from("%PDF-1.4 prueba\n", "utf8"));
    await mkdir(join(dirAnexos, "documentos de ayuda"), { recursive: true });
    await writeFile(
      join(dirAnexos, "documentos de ayuda", "guia-correspondencia-prueba.pdf"),
      Buffer.from("Guia correspondencia prueba\n", "utf8"),
    );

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

  const cabeceras = async () => ({ [CABECERA_PASE]: await firmarPase(claves) });

  it("GET /api/registros/:idTipo/:id returns full typed fields, encrypted attachments, bidirectional relations and help docs", async () => {
    const headers = await cabeceras();

    const res13 = await app.inject({ url: "/api/registros/13/1", headers });
    expect(res13.statusCode).toBe(200);
    const ficha13 = fichaRegistroSchema.parse(res13.json());
    expect(ficha13.idTipo).toBe(13);
    expect(ficha13.almacenDisponible).toBe(true);
    expect(ficha13.adjuntos).toHaveLength(1);
    expect(ficha13.adjuntos[0]?.encriptado).toBe(true);
    expect(ficha13.adjuntos[0]?.nombreAlmacen).toBe("13_00003.pdf");
    expect(ficha13.relaciones).toEqual([
      expect.objectContaining({ idTipo: 5, idRegistro: 1, direccion: "destino" }),
    ]);
    expect(ficha13.documentosAyuda).toEqual([
      { formulario: "FormCorrespondencia", archivo: "guia-correspondencia-prueba.pdf" },
    ]);

    // Verify specific certified columns on types 3, 18, and 20
    const ficha3 = fichaRegistroSchema.parse(
      (await app.inject({ url: "/api/registros/3/1", headers })).json(),
    );
    expect(
      ficha3.camposEspecificos.find((c) => c.columna === "remitentematclasificadorecibotransporte")
        ?.valor,
    ).toBe("Centro Prueba Sur");

    const ficha18 = fichaRegistroSchema.parse(
      (await app.inject({ url: "/api/registros/18/1", headers })).json(),
    );
    expect(
      ficha18.camposEspecificos.find((c) => c.columna === "referenciacertificado")?.valor,
    ).toBe("CRT-PRUEBA-001");

    const ficha20 = fichaRegistroSchema.parse(
      (await app.inject({ url: "/api/registros/20/1", headers })).json(),
    );
    expect(
      ficha20.camposEspecificos.find((c) => c.columna === "referenciaplanseguridad")?.valor,
    ).toBe("PLN-PRUEBA-001");
  });

  it("streams seeded attachments and contextual help docs from storage", async () => {
    const headers = await cabeceras();

    const resAdj = await app.inject({ url: "/api/registros/13/1/adjuntos/3", headers });
    expect(resAdj.statusCode).toBe(200);
    expect(resAdj.headers["content-type"]).toBe("application/octet-stream");
    expect(resAdj.headers["content-disposition"]).toContain('filename="oficio-entrada-01.pdf"');

    const resAyuda = await app.inject({
      url: "/api/ayuda-documental/FormCorrespondencia/guia-correspondencia-prueba.pdf",
      headers,
    });
    expect(resAyuda.statusCode).toBe(200);
    expect(resAyuda.headers["content-type"]).toBe("application/octet-stream");
    expect(resAyuda.headers["content-disposition"]).toContain(
      'filename="guia-correspondencia-prueba.pdf"',
    );
  });

  it("offers the help documents of the advanced search, of the search of each type and of a new record", async () => {
    const headers = await cabeceras();
    const pedir = async (consulta: string) => {
      const res = await app.inject({ url: `/api/ayuda-documental?${consulta}`, headers });
      return [res.statusCode, res.json()];
    };
    expect(await pedir("pantalla=busqueda&tipo=13")).toEqual([200, { documentos: [] }]);

    // Capital letters and outer blanks do not count.
    const alta = (formulario: string, archivo: string) =>
      sql`INSERT INTO seguridad_legacy.tb0herramientadocayuda VALUES (${formulario}, ${archivo})`.execute(
        bd.db,
      );
    await alta("Form0RegistrosBusquedaAvanzada", "avanzada.pdf");
    for (const [id, formulario] of FORMULARIOS_BUSQUEDA)
      await alta(` ${formulario.toUpperCase()} `, `busqueda-${id}.pdf`);

    const propia = { formulario: "Form0RegistrosBusquedaAvanzada", archivo: "avanzada.pdf" };
    expect(await pedir("pantalla=busqueda")).toEqual([200, { documentos: [propia] }]);
    for (const [id, formulario] of FORMULARIOS_BUSQUEDA) {
      const delTipo = { formulario: formulario.toUpperCase(), archivo: `busqueda-${id}.pdf` };
      expect(await pedir(`pantalla=busqueda&tipo=${id}`)).toEqual([
        200,
        { documentos: [propia, delTipo] },
      ]);
    }

    const guia = { formulario: "FormCorrespondencia", archivo: "guia-correspondencia-prueba.pdf" };
    expect(await pedir("pantalla=registro&tipo=13")).toEqual([200, { documentos: [guia] }]);
    expect(await pedir("pantalla=registro&tipo=1")).toEqual([200, { documentos: [] }]);

    for (const mala of ["", "pantalla=otra", "pantalla=registro", "pantalla=busqueda&tipo=14"])
      expect((await pedir(mala))[0], mala).toBe(400);
  });
});
