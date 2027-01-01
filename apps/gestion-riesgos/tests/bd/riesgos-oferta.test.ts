import { createLogger } from "@dys/registro";
import type { FastifyInstance } from "fastify";
import { sql } from "kysely";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { buildApp } from "../../src/server/app.js";
import { loadConfig } from "../../src/server/config.js";
import { sembrar } from "../../src/server/seed-datos.js";
import { REPARTO_PROPIO } from "../../src/server/seed-personas.js";
import { CABECERA_PASE, crearClaves, firmarPase } from "../ayudas.js";
import { conectarConRolRestringido } from "./permisos-rol.js";
import { type BdTemporal, bloqueando, crearBd } from "./pg.js";

const logger = createLogger({ serviceName: "prueba", environment: "test", enabled: false });
const RUTA = "/api/gestiones/1/riesgos-oferta";

let bd: BdTemporal;
let app: FastifyInstance;
let restringida: Awaited<ReturnType<typeof conectarConRolRestringido>>;
let headers: Record<string, string>;

/** Leaves project 1 with a single unpublished edition 1 (idedicion 2) and no risks. */
beforeEach(async () => {
  bd = await crearBd(true);
  await sembrar(bd.db, "2026-12-29", REPARTO_PROPIO);
  await sql`DELETE FROM gestion_riesgos_legacy.tbproyectosediciones WHERE idedicion = 1`.execute(
    bd.db,
  );
  await sql`DELETE FROM gestion_riesgos_legacy.tbriesgos`.execute(bd.db);
  await sql`UPDATE gestion_riesgos_legacy.tbproyectosediciones SET edicion = 1`.execute(bd.db);
  const claves = await crearClaves();
  headers = {
    [CABECERA_PASE]: await firmarPase(
      claves,
      { EsUsuarioCalidad: true },
      { sub: String(REPARTO_PROPIO.calidad1.id), nombre: REPARTO_PROPIO.calidad1.nombre },
    ),
    "sec-fetch-site": "same-origin",
  };
  restringida = await conectarConRolRestringido(bd);
  app = await buildApp(loadConfig({ LANZADERA_JWKS: JSON.stringify(claves.jwks) }), {
    logger,
    db: restringida.db,
  });
});

afterEach(async () => {
  await app.close();
  await restringida.retirarRol();
  await bd.cerrar();
});

const cuerpo = (cambios: Record<string, unknown> = {}) => ({
  descripcion: "Retraso en el suministro",
  causaRaiz: "Fabricante único",
  fechaDetectado: "2026-12-20",
  trasladar: "Sí",
  codRiesgoBiblioteca: "BIB-001",
  ...cambios,
});
const NO_TRASLADAR = { trasladar: "No", motivoNoIntegrado: "Asumido en el contrato" };

const crear = (cambios?: Record<string, unknown>) =>
  app.inject({ method: "POST", url: RUTA, headers, payload: cuerpo(cambios) });
const editar = (id: number, cambios?: Record<string, unknown>) =>
  app.inject({ method: "PATCH", url: `${RUTA}/${id}`, headers, payload: cuerpo(cambios) });

type Fila = Record<string, unknown>;
const riesgos = async () =>
  (await sql<Fila>`SELECT * FROM gestion_riesgos_legacy.tbriesgos ORDER BY idriesgo`.execute(bd.db))
    .rows;
const ofertas = async () =>
  (
    await sql<Fila>`SELECT * FROM gestion_riesgos_legacy.tbriesgosaintegrar ORDER BY idriesgoext`.execute(
      bd.db,
    )
  ).rows;

const sinBiblioteca = () =>
  sql`UPDATE gestion_riesgos_legacy.tbproyectos SET requiereriesgodebiblioteca = 'No'`.execute(
    bd.db,
  );

describe("riesgos trasladados desde la oferta (BD)", () => {
  it.each([
    ["al darlo de alta", () => crear()],
    ["al trasladarlo después", async () => editar((await crear(NO_TRASLADAR)).json().idRiesgoExt)],
  ])("guarda el riesgo como la aplicación legacy %s", async (_caso, trasladar) => {
    const res = await trasladar();
    expect(res.json()).toMatchObject({ trasladar: true, codigoRiesgoTrasladado: "R001" });
    expect(await riesgos()).toMatchObject([
      {
        estado: "Incompleto",
        codigoriesgo: "R001",
        codigounico: "001R001",
        origen: "Oferta",
        entidaddetecta: null,
        detectadopor: null,
        contingencia: "No",
        requiereplancontingencia: "No",
        hayerrorenriesgo: "No",
        causaraiz: "Fabricante único",
        priorizacion: null,
      },
    ]);
  });

  it("recalcula el estado del riesgo ya trasladado con sus datos y sus planes", async () => {
    const { idRiesgoExt, idRiesgoTrasladado } = (await crear()).json();
    await sql`
      UPDATE gestion_riesgos_legacy.tbriesgos
      SET plazo = 'Bajo', coste = 'Bajo', calidad = 'Bajo', impactoglobal = 'Medio',
        vulnerabilidad = 'Bajo', valoracion = 'Medio', mitigacion = 'Reducir',
        entidaddetecta = 'Persona', detectadopor = 'Persona Prueba01', fechaestado = '2026-01-01'
    `.execute(bd.db);
    expect((await editar(idRiesgoExt, { causaRaiz: "Otra causa" })).statusCode).toBe(200);
    const [detectado] = await riesgos();
    expect(detectado).toMatchObject({ estado: "Detectado", causaraiz: "Otra causa" });
    expect(detectado?.fechaestado).not.toBe("2026-01-01");

    await sql`
      INSERT INTO gestion_riesgos_legacy.tbriesgosplanmitigacionppal (idmitigacion, idriesgo)
      VALUES (90, ${idRiesgoTrasladado})`.execute(bd.db);
    await sql`
      INSERT INTO gestion_riesgos_legacy.tbriesgosplanmitigaciondetalle
        (idaccionmitigacion, idmitigacion, fechainicio) VALUES (90, 90, '2026-12-21')`.execute(
      bd.db,
    );
    expect((await editar(idRiesgoExt)).statusCode).toBe(200);
    expect(await riesgos()).toMatchObject([{ estado: "Activo", codigounico: "001R001" }]);
  });

  it("con biblioteca solo es duplicado si coinciden descripción y causa raíz con otro riesgo", async () => {
    expect((await crear()).statusCode).toBe(201);
    const otraCausa = await crear({ causaRaiz: "Transporte" });
    expect(otraCausa.statusCode).toBe(201);
    expect((await crear(NO_TRASLADAR)).statusCode).toBe(201);
    const antes = [await riesgos(), await ofertas()];

    const alta = await crear();
    expect(alta.statusCode).toBe(409);
    expect(alta.json().error).toContain("misma descripción y causa raíz");
    expect((await editar(otraCausa.json().idRiesgoExt)).statusCode).toBe(409);
    expect([await riesgos(), await ofertas()]).toEqual(antes);
  });

  it("sin biblioteca da la siguiente prioridad y no guarda la causa raíz", async () => {
    await sinBiblioteca();
    const alta = await crear({ descripcion: "Riesgo uno" });
    const { idRiesgoExt } = (await crear({ ...NO_TRASLADAR, descripcion: "Riesgo dos" })).json();
    expect((await editar(idRiesgoExt, { descripcion: "Riesgo dos" })).statusCode).toBe(200);
    expect(await riesgos()).toMatchObject([
      { priorizacion: 1, causaraiz: null },
      { priorizacion: 2, causaraiz: null },
    ]);
    expect((await ofertas()).map((o) => o.causaraiz)).toEqual([null, null]);

    // A withdrawn risk frees its priority; editing keeps a root cause that was already stored.
    await sql`UPDATE gestion_riesgos_legacy.tbriesgos
      SET estado = 'Retirado', fecharetirado = '2026-12-01' WHERE priorizacion = 2`.execute(bd.db);
    await crear({ descripcion: "Riesgo tres" });
    expect((await riesgos()).map((r) => r.priorizacion)).toEqual([1, 2, 2]);
    await sql`UPDATE gestion_riesgos_legacy.tbriesgos SET causaraiz = 'Anterior'`.execute(bd.db);
    await editar(alta.json().idRiesgoExt, { descripcion: "Riesgo uno", causaRaiz: "Nueva" });
    expect((await riesgos())[0]).toMatchObject({ priorizacion: 1, causaraiz: "Anterior" });
  });

  it("sin biblioteca basta con repetir la descripción", async () => {
    await sinBiblioteca();
    expect((await crear(NO_TRASLADAR)).statusCode).toBe(201);
    expect((await crear({ causaRaiz: "Transporte" })).statusCode).toBe(409);
    expect(await ofertas()).toHaveLength(1);
    expect(await riesgos()).toEqual([]);
  });

  it("da códigos distintos a dos altas simultáneas", async () => {
    const respuestas = await bloqueando(
      bd,
      () => Promise.resolve(),
      () => [crear(), crear({ causaRaiz: "Transporte" })],
    );
    expect(respuestas.map((r) => r.statusCode)).toEqual([201, 201]);
    expect(respuestas.map((r) => r.json().codRiesgo).sort()).toEqual(["Re001", "Re002"]);
    expect((await riesgos()).map((r) => r.codigounico).sort()).toEqual(["001R001", "001R002"]);
  });

  it("responde 409 sin cambios si otra sesión publica mientras esperan", async () => {
    const { idRiesgoExt } = (await crear()).json();
    const antes = [await riesgos(), await ofertas()];
    const respuestas = await bloqueando(
      bd,
      (trx) =>
        sql`UPDATE gestion_riesgos_legacy.tbproyectosediciones SET fechapublicacion = '2026-12-29'`.execute(
          trx,
        ),
      () => [
        crear({ causaRaiz: "Transporte" }),
        editar(idRiesgoExt, { causaRaiz: "Transporte" }),
        app.inject({ method: "DELETE", url: `${RUTA}/${idRiesgoExt}`, headers }),
      ],
    );
    expect(respuestas.map((r) => r.statusCode)).toEqual([409, 409, 409]);
    expect([await riesgos(), await ofertas()]).toEqual(antes);
  });
});
