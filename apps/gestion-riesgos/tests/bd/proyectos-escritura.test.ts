import { createLogger } from "@dys/registro";
import type { FastifyInstance } from "fastify";
import { sql } from "kysely";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { buildApp } from "../../src/server/app.js";
import { loadConfig } from "../../src/server/config.js";
import { sembrar } from "../../src/server/seed-datos.js";
import { REPARTO_PROPIO } from "../../src/server/seed-personas.js";
import { CABECERA_PASE, type Claves, crearClaves, firmarPase } from "../ayudas.js";
import { conectarConRolRestringido } from "./permisos-rol.js";
import { type BdTemporal, bloqueando, crearBd } from "./pg.js";

const logger = createLogger({ serviceName: "prueba", environment: "test", enabled: false });

let bd: BdTemporal;
let claves: Claves;
let app: FastifyInstance;
let restringida: Awaited<ReturnType<typeof conectarConRolRestringido>>;

beforeEach(async () => {
  bd = await crearBd(true);
  await sembrar(bd.db, "2026-12-29", REPARTO_PROPIO);
  // Seed a second expediente without project (id=2) and a third without responsables (id=3).
  await sql`
    INSERT INTO expedientes_legacy.tbexpedientes
      (idexpediente, ordinale2e, nemotecnico, titulo, codexp, codproyecto, estado, idresponsablecalidad, fechainiciocontrato, fechafincontrato)
    VALUES
      (2, 1002, 'PRUEBA DOS', 'Expediente sintético de prueba dos', 'EXP-PRUEBA-02', 'PRY-PRUEBA-02', 'En ejecución', ${REPARTO_PROPIO.calidad1.id}, '2026-08-01', '2027-08-01'),
      (3, 1003, 'SIN RESP', 'Expediente sintético sin responsables', 'EXP-SIN-RESP', 'PRY-SIN-RESP', 'En ejecución', ${REPARTO_PROPIO.calidad1.id}, '2026-08-01', '2027-08-01')
  `.execute(bd.db);
  await sql`
    INSERT INTO expedientes_legacy.tbexpedientesjuridicas
      (idexpedientejuridica, idexpediente, idjuridica, contratistaprincipal, subcontratista)
    VALUES
      (2, 2, 1, 'Sí', 'No'),
      (3, 3, 1, 'Sí', 'No')
  `.execute(bd.db);
  await sql`
    INSERT INTO expedientes_legacy.tbexpedientesresponsables
      (idexpediente, idusuario, correosiempre, esjefeproyecto, espreventa)
    VALUES
      (2, ${REPARTO_PROPIO.tecnico1.id}, 'Sí', 'Sí', 'No')
  `.execute(bd.db);
  await sql`
    INSERT INTO gestion_riesgos_legacy.tbbibliotecariesgos
      (codigo, tipo, descripcion, usuario, fechaalta, familia, activo)
    VALUES
      ('RiesgoParaRetipificar', 'Para retipificar', 'Riesgo temporal pendiente de tipificación', ${REPARTO_PROPIO.calidad1.nombre}, '2026-09-01', 'Otros', 'Sí')
  `.execute(bd.db);

  claves = await crearClaves();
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

const cabecerasCalidad = async () => ({
  [CABECERA_PASE]: await firmarPase(
    claves,
    { EsUsuarioCalidad: true },
    { sub: String(REPARTO_PROPIO.calidad1.id), nombre: REPARTO_PROPIO.calidad1.nombre },
  ),
  "sec-fetch-site": "same-origin",
});

const cabecerasTecnico = async () => ({
  [CABECERA_PASE]: await firmarPase(
    claves,
    { EsUsuarioTecnico: true },
    { sub: String(REPARTO_PROPIO.tecnico1.id), nombre: REPARTO_PROPIO.tecnico1.nombre },
  ),
  "sec-fetch-site": "same-origin",
});

const cabecerasVerComoCalidad = async () => ({
  [CABECERA_PASE]: await firmarPase(
    claves,
    { EsUsuarioCalidad: true },
    {
      sub: String(REPARTO_PROPIO.calidad1.id),
      nombre: REPARTO_PROPIO.calidad1.nombre,
      suplantacion: {
        actor_id_lanzadera: "99",
        actor_nombre: "Persona Prueba09",
        modo: "ver",
      },
    },
  ),
  "sec-fetch-site": "same-origin",
});

const payloadGestionValida = (overrides: Record<string, unknown> = {}) => ({
  idExpediente: 2,
  proyecto: "EXP-PRUEBA-02",
  nombreProyecto: "Proyecto Prueba Dos",
  juridica: "Jurídica Prueba A",
  cliente: "Cliente Prueba",
  codigoDocumento: "GR-EXP-PRUEBA-02",
  nombreUsuarioCalidad: REPARTO_PROPIO.calidad1.nombre,
  elaborado: REPARTO_PROPIO.tecnico1.nombre,
  revisado: REPARTO_PROPIO.calidad1.nombre,
  aprobado: REPARTO_PROPIO.calidad2.nombre,
  paraInformeAvisos: "Sí",
  enUte: "Sí",
  correoRac: "prueba-rac@empresa.test",
  fechaPrevistaCierre: "2027-08-01",
  ...overrides,
});

describe("Fase 2 Slice 2A: expedientes, proyectos y riesgos de oferta (BD)", () => {
  it.each([
    ["No", [201, 201], [1, 2]],
    ["Sí", [201, 409], [1]],
  ])(
    "dos altas simultáneas en un expediente, con «Para informe/avisos» = %s, no se pisan",
    async (paraInformeAvisos, estados, ordinales) => {
      const headers = await cabecerasCalidad();
      const enCurso = await bd.db.transaction().execute(async (trx) => {
        // Readers go on, but no request can insert until every one of them is waiting.
        await sql`LOCK TABLE gestion_riesgos_legacy.tbproyectos IN EXCLUSIVE MODE`.execute(trx);
        const lanzadas = ["Proyecto Prueba Dos", "Proyecto Prueba Tres"].map((nombreProyecto) =>
          app.inject({
            method: "POST",
            url: "/api/gestiones",
            headers,
            payload: payloadGestionValida({ nombreProyecto, paraInformeAvisos }),
          }),
        );
        for (let i = 0; i < 40; i++) {
          const { rows } = await sql<{ n: number }>`
          SELECT count(*)::int AS n FROM pg_stat_activity
          WHERE datname = current_database() AND wait_event_type = 'Lock'
        `.execute(trx);
          if ((rows[0]?.n ?? 0) >= lanzadas.length) break;
          await new Promise((resolve) => setTimeout(resolve, 50));
        }
        return { lanzadas };
      });
      const respuestas = await Promise.all(enCurso.lanzadas);
      expect(respuestas.map((r) => r.statusCode).sort()).toEqual(estados);

      const { rows } = await sql<{ ordinal: number }>`
      SELECT ordinal FROM gestion_riesgos_legacy.tbproyectos WHERE idexpediente = 2 ORDER BY ordinal
    `.execute(bd.db);
      expect(rows.map((r) => r.ordinal)).toEqual(ordinales);
    },
  );

  it("busca expedientes y recarga datos derivados solo para Calidad/Admin", async () => {
    const resBuscar = await app.inject({
      url: "/api/expedientes/buscar?q=EXP-PRUEBA",
      headers: await cabecerasCalidad(),
    });
    expect(resBuscar.statusCode).toBe(200);
    const cuerpo = resBuscar.json();
    expect(cuerpo.total).toBe(2);
    expect(cuerpo.tecnicos.length).toBeGreaterThanOrEqual(3);

    const exp1 = cuerpo.expedientes.find((e: { idExpediente: number }) => e.idExpediente === 1);
    const exp2 = cuerpo.expedientes.find((e: { idExpediente: number }) => e.idExpediente === 2);
    expect(exp1.yaTieneGestion).toBe(true);
    expect(exp2.yaTieneGestion).toBe(false);

    const resDatos = await app.inject({
      url: "/api/expedientes/2/datos",
      headers: await cabecerasCalidad(),
    });
    expect(resDatos.statusCode).toBe(200);
    expect(resDatos.json().codExp).toBe("EXP-PRUEBA-02");

    const res404 = await app.inject({
      url: "/api/expedientes/99999/datos",
      headers: await cabecerasCalidad(),
    });
    expect(res404.statusCode).toBe(404);

    const resTec = await app.inject({
      url: "/api/expedientes/buscar",
      headers: await cabecerasTecnico(),
    });
    expect(resTec.statusCode).toBe(403);
  });

  const sembrarSuministradores = () =>
    sql`
      INSERT INTO expedientes_legacy.tbsuministradores (idsuministrador, nombre, cif, nemotecnico)
      VALUES (101, 'Empresa Prueba C', 'B00000101', 'TDE'),
             (102, 'Empresa Prueba D', 'B00000102', 'EXTERNA'),
             (103, 'Empresa Prueba E', 'B00000103', NULL)
    `.execute(bd.db);

  it("deriva del expediente jurídica, UTE, código de documento, nombre y fecha de firma", async () => {
    await sembrarSuministradores();
    await sql`
      INSERT INTO expedientes_legacy.tbexpedientes
        (idexpediente, nemotecnico, titulo, codexp, ordinal, idresponsablecalidad, fechainiciocontrato, fechafincontrato, fechafirmacontrato)
      VALUES (10, 'LOTE PRUEBA', 'Expediente sintético diez', '4943/25', '8', ${REPARTO_PROPIO.calidad1.id}, '2026-08-01', '2027-08-01', '2026-07-15')
    `.execute(bd.db);
    // Only root main contractors with a nemotécnico count, each one once.
    await sql`
      INSERT INTO expedientes_legacy.tbexpedientessuministradores
        (idexpedientesuministrador, idexpediente, idsuministrador, idpadre, contratistaprincipal)
      VALUES (101, 10, 101, NULL, 'Sí'), (102, 10, 102, NULL, 'Sí'), (103, 10, 102, NULL, 'Sí'),
             (104, 10, 103, NULL, 'Sí'), (105, 10, 1, 101, 'Sí'), (106, 10, 2, NULL, 'No')
    `.execute(bd.db);

    const res = await app.inject({
      url: "/api/expedientes/10/datos",
      headers: await cabecerasCalidad(),
    });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({
      codExp: "4943/25",
      juridicas: "TDE|EXTERNA",
      enUteSugerido: true,
      codigoDocumentoSugerido: "IS254943CCCENN",
      nombreProyectoSugerido: "LOTE PRUEBA (GR08)",
      responsableCalidad: REPARTO_PROPIO.calidad1.nombre,
      fechaFinContrato: "2027-08-01",
      fechaFirmaContrato: "2026-07-15",
    });
  });

  it("deja sin proponer lo que el expediente no tiene y usa el título y el código de actividad", async () => {
    await sql`
      INSERT INTO expedientes_legacy.tbexpedientes (idexpediente, titulo, codigoactividad, codproyecto, ordinal)
      VALUES (11, 'Expediente sintético once', 'ACT-11', 'PRY-11', '1')
    `.execute(bd.db);
    const res = await app.inject({
      url: "/api/expedientes/11/datos",
      headers: await cabecerasCalidad(),
    });
    expect(res.json()).toMatchObject({
      codExp: "ACT-11",
      juridicas: "",
      enUteSugerido: false,
      codigoDocumentoSugerido: "",
      nombreProyectoSugerido: "Expediente sintético once",
      responsableCalidad: null,
      fechaFirmaContrato: null,
    });
  });

  /** Expediente 2 with contracting body, signature date and RACs linked in reverse order. */
  const completarExpedienteDos = async (idsRac: number[]) => {
    await sql`
      UPDATE expedientes_legacy.tbexpedientes
      SET idorganocontratacion = 1, fechafirmacontrato = '2026-07-05' WHERE idexpediente = 2
    `.execute(bd.db);
    await sql`
      INSERT INTO expedientes_legacy.tbracs (idrac, rac, correo)
      VALUES (11, 'RAC Prueba11', 'prueba-rac11@empresa.test'), (12, 'RAC Prueba12', 'sin correo'),
             (13, 'RAC Prueba13', NULL), (14, 'RAC Prueba14', 'prueba-rac14@empresa.test')
    `.execute(bd.db);
    for (const idrac of idsRac) {
      await sql`
        INSERT INTO expedientes_legacy.tbexpedientesracs (idexpediente, idrac) VALUES (2, ${idrac})
      `.execute(bd.db);
    }
  };

  const guardado = async (idProyecto: number) => {
    const { rows } = await sql`
      SELECT cliente, correorac, fechafirmacontrato FROM gestion_riesgos_legacy.tbproyectos
      WHERE idproyecto = ${idProyecto}
    `.execute(bd.db);
    return rows[0];
  };

  it.each<[string, number[], string | null]>([
    ["sin RAC", [], null],
    ["con un RAC", [11], "prueba-rac11@empresa.test"],
    ["con varios RAC", [14, 11], "prueba-rac11@empresa.test;prueba-rac14@empresa.test"],
    ["con algún RAC sin «@»", [14, 13, 12], "prueba-rac14@empresa.test"],
  ])("deriva el cliente y el correo RAC %s", async (_caso, idsRac, correoRac) => {
    await completarExpedienteDos(idsRac);
    const headers = await cabecerasCalidad();
    const esperado = { cliente: "Organismo Prueba", correoRac, fechaFirmaContrato: "2026-07-05" };
    const datos = await app.inject({ url: "/api/expedientes/2/datos", headers });
    expect(datos.json()).toMatchObject(esperado);
    const lista = await app.inject({ url: "/api/expedientes/buscar?q=PRUEBA DOS", headers });
    expect(lista.json().expedientes).toMatchObject([esperado]);
  });

  it("el alta guarda el cliente, el correo RAC y la fecha de firma del expediente", async () => {
    await completarExpedienteDos([14, 11]);
    const res = await app.inject({
      method: "POST",
      url: "/api/gestiones",
      headers: await cabecerasCalidad(),
      payload: payloadGestionValida({ fechaFirmaContrato: "2027-08-01" }),
    });
    expect(res.statusCode).toBe(201);
    expect(await guardado(res.json().idProyecto)).toEqual({
      cliente: "Organismo Prueba",
      correorac: "prueba-rac11@empresa.test;prueba-rac14@empresa.test",
      fechafirmacontrato: "05/07/2026",
    });
  });

  it("el alta deja vacío lo que el expediente no tiene, aunque tenga inicio y fin de contrato", async () => {
    const res = await app.inject({
      method: "POST",
      url: "/api/gestiones",
      headers: await cabecerasCalidad(),
      payload: payloadGestionValida({ fechaFirmaContrato: "2027-08-01" }),
    });
    expect(res.statusCode).toBe(201);
    expect(await guardado(res.json().idProyecto)).toEqual({
      cliente: null,
      correorac: null,
      fechafirmacontrato: null,
    });
  });

  it.each([
    ["05/07/2026", "05/07/2026"],
    ["2026-07-05", "2026-07-05"],
    ["pendiente", "pendiente"],
    [null, "12/06/2026"],
  ])(
    "editar otra cosa con la fecha de firma «%s» guardada la deja en «%s»",
    async (antes, despues) => {
      await sql`
      UPDATE gestion_riesgos_legacy.tbproyectos SET fechafirmacontrato = ${antes} WHERE idproyecto = 1
    `.execute(bd.db);
      const { idExpediente: _, ...cuerpo } = payloadGestionValida();
      const res = await app.inject({
        method: "PATCH",
        url: "/api/gestiones/1",
        headers: await cabecerasCalidad(),
        payload: { ...cuerpo, fechaFirmaContrato: "2027-08-01" },
      });
      expect(res.statusCode).toBe(200);
      expect(await guardado(1)).toMatchObject({ fechafirmacontrato: despues });
    },
  );

  it("filtra los expedientes por responsable de Calidad y ofrece las personas de Calidad", async () => {
    await sql`
      INSERT INTO expedientes_legacy.tbexpedientes (idexpediente, titulo, idresponsablecalidad)
      VALUES (12, 'Expediente sintético doce', ${REPARTO_PROPIO.calidad2.id})
    `.execute(bd.db);
    const headers = await cabecerasCalidad();
    const buscar = async (qs: string) =>
      (await app.inject({ url: `/api/expedientes/buscar?${qs}`, headers })).json();

    const cuerpo = await buscar(`idResponsableCalidad=${REPARTO_PROPIO.calidad2.id}`);
    expect(cuerpo.expedientes.map((e: { idExpediente: number }) => e.idExpediente)).toEqual([12]);
    expect(cuerpo.responsablesCalidad).toContainEqual({
      id: REPARTO_PROPIO.calidad2.id,
      nombre: REPARTO_PROPIO.calidad2.nombre,
    });
    expect(cuerpo.responsablesCalidad.map((r: { id: number }) => r.id)).not.toContain(
      REPARTO_PROPIO.tecnico1.id,
    );
    const combinado = await buscar(`idResponsableCalidad=${REPARTO_PROPIO.calidad1.id}&q=doce`);
    expect(combinado).toMatchObject({ total: 0, expedientes: [] });
  });

  it("pagina todos los expedientes de 50 en 50 con el total real", async () => {
    await sql`
      INSERT INTO expedientes_legacy.tbexpedientes (idexpediente, titulo)
      SELECT n, 'Lote paginado ' || n FROM generate_series(101, 151) AS n
    `.execute(bd.db);
    const headers = await cabecerasCalidad();
    const pagina = async (n: number) =>
      (await app.inject({ url: `/api/expedientes/buscar?q=paginado&pagina=${n}`, headers })).json();
    const primera = await pagina(1);
    expect(primera.total).toBe(51);
    expect(primera.expedientes).toHaveLength(50);
    const segunda = await pagina(2);
    expect(segunda.total).toBe(51);
    expect(segunda.expedientes.map((e: { idExpediente: number }) => e.idExpediente)).toEqual([101]);
  });

  it("crea, edita y elimina una gestión de riesgo con IDENTITY nativo y validaciones", async () => {
    // Rejects Elaborado === Revisado.
    const resIgual = await app.inject({
      method: "POST",
      url: "/api/gestiones",
      headers: await cabecerasCalidad(),
      payload: payloadGestionValida({
        elaborado: REPARTO_PROPIO.tecnico1.nombre,
        revisado: REPARTO_PROPIO.tecnico1.nombre,
      }),
    });
    expect(resIgual.statusCode).toBe(400);
    expect(resIgual.json().error).toContain(
      "La persona que elabora no puede ser la misma que revisa.",
    );

    // Rejects expediente without authorized responsibles.
    const resSinResp = await app.inject({
      method: "POST",
      url: "/api/gestiones",
      headers: await cabecerasCalidad(),
      payload: payloadGestionValida({ idExpediente: 3, proyecto: "EXP-SIN-RESP" }),
    });
    expect(resSinResp.statusCode).toBe(400);
    expect(resSinResp.json().error).toContain("responsables autorizados");

    // Creates project + Ed. 1 using native IDENTITY.
    const resCrear = await app.inject({
      method: "POST",
      url: "/api/gestiones",
      headers: await cabecerasCalidad(),
      payload: payloadGestionValida(),
    });
    expect(resCrear.statusCode).toBe(201);
    const creada = resCrear.json();
    expect(creada.idProyecto).toBeGreaterThan(1);
    expect(creada.idEdicion).toBeGreaterThan(2);

    const {
      rows: [filaAntes],
    } = await sql<{
      fecharegistroinicial: Date | null;
      requiereriesgodebiblioteca: string | null;
    }>`
      SELECT fecharegistroinicial, requiereriesgodebiblioteca
      FROM gestion_riesgos_legacy.tbproyectos
      WHERE idproyecto = ${creada.idProyecto}
    `.execute(bd.db);
    expect(filaAntes?.fecharegistroinicial).not.toBeNull();
    expect(filaAntes?.requiereriesgodebiblioteca).toBe("Sí");

    // Rejects duplicate when paraInformeAvisos === "Sí".
    const resDup = await app.inject({
      method: "POST",
      url: "/api/gestiones",
      headers: await cabecerasCalidad(),
      payload: payloadGestionValida(),
    });
    expect(resDup.statusCode).toBe(409);

    // Allows an additional project when paraInformeAvisos === "No"; its ordinal only marks the node.
    const resAdicional = await app.inject({
      method: "POST",
      url: "/api/gestiones",
      headers: await cabecerasCalidad(),
      payload: payloadGestionValida({ paraInformeAvisos: "No" }),
    });
    expect(resAdicional.statusCode).toBe(201);
    expect(resAdicional.json().nombreProyecto).toBe("Proyecto Prueba Dos");
    const { rows: adicional } = await sql`
      SELECT nombreproyecto, nombreparanodo, ordinal FROM gestion_riesgos_legacy.tbproyectos
      WHERE idproyecto = ${resAdicional.json().idProyecto}
    `.execute(bd.db);
    expect(adicional).toEqual([
      {
        nombreproyecto: "Proyecto Prueba Dos",
        nombreparanodo: "Proyecto Prueba Dos (02)",
        ordinal: 2,
      },
    ]);

    // Updates project preserving fecharegistroinicial and requiereriesgodebiblioteca.
    const resPatch = await app.inject({
      method: "PATCH",
      url: `/api/gestiones/${creada.idProyecto}`,
      headers: await cabecerasCalidad(),
      payload: payloadGestionValida({
        nombreProyecto: "Proyecto Prueba Dos Actualizado",
        aprobado: REPARTO_PROPIO.calidad1.nombre,
        paraInformeAvisos: "No",
      }),
    });
    expect(resPatch.statusCode).toBe(200);
    expect(resPatch.json().nombreProyecto).toBe("Proyecto Prueba Dos Actualizado");

    const {
      rows: [filaDespues],
    } = await sql<{
      fecharegistroinicial: Date | null;
      requiereriesgodebiblioteca: string | null;
      nombreproyecto: string | null;
    }>`
      SELECT fecharegistroinicial, requiereriesgodebiblioteca, nombreproyecto
      FROM gestion_riesgos_legacy.tbproyectos
      WHERE idproyecto = ${creada.idProyecto}
    `.execute(bd.db);
    expect(filaDespues?.fecharegistroinicial?.getTime()).toBe(
      filaAntes?.fecharegistroinicial?.getTime(),
    );
    expect(filaDespues?.requiereriesgodebiblioteca).toBe("Sí");
    expect(filaDespues?.nombreproyecto).toBe("Proyecto Prueba Dos Actualizado");

    // Deletes project (including tbultimoproyecto cleanup and FK cascade).
    await sql`
      INSERT INTO gestion_riesgos_legacy.tbultimoproyecto (idproyecto, usuario, fecha)
      VALUES (${creada.idProyecto}, ${REPARTO_PROPIO.calidad1.nombre}, NOW())
    `.execute(bd.db);

    const resDel = await app.inject({
      method: "DELETE",
      url: `/api/gestiones/${creada.idProyecto}`,
      headers: await cabecerasCalidad(),
    });
    expect(resDel.statusCode).toBe(200);
    expect(resDel.json()).toEqual({ eliminado: true, idProyecto: creada.idProyecto });

    const { rows: restantes } = await sql`
      SELECT idedicion FROM gestion_riesgos_legacy.tbproyectosediciones
      WHERE idproyecto = ${creada.idProyecto}
    `.execute(bd.db);
    expect(restantes).toHaveLength(0);
  });

  it("gestiona ciclo CRUD completo de riesgos de oferta en Ed. 1 y bloquea fuera de Ed. 1", async () => {
    // Seeded project 1 is on Ed. 3 -> must reject offer risk creation with 409.
    const resEd3 = await app.inject({
      method: "POST",
      url: "/api/gestiones/1/riesgos-oferta",
      headers: await cabecerasCalidad(),
      payload: {
        descripcion: "Riesgo fuera de edición 1",
        causaRaiz: "Causa prueba",
        fechaDetectado: "2026-12-20",
        trasladar: "Sí",
        codRiesgoBiblioteca: "BIB-001",
      },
    });
    expect(resEd3.statusCode).toBe(409);

    // Create a fresh Ed. 1 project.
    const resCrear = await app.inject({
      method: "POST",
      url: "/api/gestiones",
      headers: await cabecerasCalidad(),
      payload: payloadGestionValida(),
    });
    expect(resCrear.statusCode).toBe(201);
    const { idProyecto } = resCrear.json();

    // Reject RiesgoParaRetipificar.
    const resRetip = await app.inject({
      method: "POST",
      url: `/api/gestiones/${idProyecto}/riesgos-oferta`,
      headers: await cabecerasCalidad(),
      payload: {
        descripcion: "Riesgo con tipo para retipificar",
        causaRaiz: "Causa prueba",
        fechaDetectado: "2026-12-20",
        trasladar: "Sí",
        codRiesgoBiblioteca: "RiesgoParaRetipificar",
      },
    });
    expect(resRetip.statusCode).toBe(400);
    expect(resRetip.json().error).toContain("marcado para retipificar");

    // Create offer risk with trasladar: "Sí" -> creates tbriesgosaintegrar + tbriesgos.
    const resOferta = await app.inject({
      method: "POST",
      url: `/api/gestiones/${idProyecto}/riesgos-oferta`,
      headers: await cabecerasCalidad(),
      payload: {
        descripcion: "Retraso potencial en suministro de equipamiento crítico.",
        causaRaiz: "Dependencia de fabricante externo.",
        fechaDetectado: "2026-12-20",
        trasladar: "Sí",
        codRiesgoBiblioteca: "BIB-001",
      },
    });
    expect(resOferta.statusCode).toBe(201);
    const oferta = resOferta.json();
    expect(oferta.codRiesgo).toBe("Re001");
    expect(oferta.idRiesgoTrasladado).toBeGreaterThan(0);
    expect(oferta.codigoRiesgoTrasladado).toBe("R001");

    // Attach an annex to the transferred risk so we verify annex cleanup on unlink/delete.
    await sql`
      INSERT INTO gestion_riesgos_legacy.tbanexos (idproyecto, idedicion, idriesgo, titulo)
      VALUES (${idProyecto}, ${oferta.idEdicion}, ${oferta.idRiesgoTrasladado}, 'Anexo prueba oferta')
    `.execute(bd.db);

    // Edit offer risk to trasladar: "No" -> deletes linked annex & tbriesgos.
    const resNoTrasladar = await app.inject({
      method: "PATCH",
      url: `/api/gestiones/${idProyecto}/riesgos-oferta/${oferta.idRiesgoExt}`,
      headers: await cabecerasCalidad(),
      payload: {
        descripcion: "Retraso potencial en suministro de equipamiento crítico.",
        causaRaiz: "Dependencia de fabricante externo.",
        fechaDetectado: "2026-12-20",
        trasladar: "No",
        motivoNoIntegrado: "Asumido en condiciones del contrato.",
        codRiesgoBiblioteca: "BIB-001",
      },
    });
    expect(resNoTrasladar.statusCode).toBe(200);
    expect(resNoTrasladar.json().idRiesgoTrasladado).toBeNull();

    const { rows: riesgosTrasDesvincular } = await sql`
      SELECT idriesgo FROM gestion_riesgos_legacy.tbriesgos
      WHERE idriesgo = ${oferta.idRiesgoTrasladado}
    `.execute(bd.db);
    expect(riesgosTrasDesvincular).toHaveLength(0);

    // Toggle back to trasladar: "Sí" and then DELETE offer risk.
    const resReTrasladar = await app.inject({
      method: "PATCH",
      url: `/api/gestiones/${idProyecto}/riesgos-oferta/${oferta.idRiesgoExt}`,
      headers: await cabecerasCalidad(),
      payload: {
        descripcion: "Retraso potencial en suministro de equipamiento crítico (revisado).",
        causaRaiz: "Dependencia de fabricante externo.",
        fechaDetectado: "2026-12-20",
        trasladar: "Sí",
        codRiesgoBiblioteca: "BIB-001",
      },
    });
    expect(resReTrasladar.statusCode).toBe(200);
    const idRiesgoNuevo = resReTrasladar.json().idRiesgoTrasladado;
    expect(idRiesgoNuevo).toBeGreaterThan(0);

    const resDelOferta = await app.inject({
      method: "DELETE",
      url: `/api/gestiones/${idProyecto}/riesgos-oferta/${oferta.idRiesgoExt}`,
      headers: await cabecerasCalidad(),
    });
    expect(resDelOferta.statusCode).toBe(200);
    expect(resDelOferta.json()).toEqual({
      eliminado: true,
      idRiesgoExt: oferta.idRiesgoExt,
      idRiesgoEliminado: idRiesgoNuevo,
    });
  });

  it("bloquea mutaciones en modo «Ver como» sin modificar la base de datos", async () => {
    const res = await app.inject({
      method: "POST",
      url: "/api/gestiones",
      headers: await cabecerasVerComoCalidad(),
      payload: payloadGestionValida(),
    });
    expect(res.statusCode).toBe(403);

    const { rows } = await sql`
      SELECT idproyecto FROM gestion_riesgos_legacy.tbproyectos
    `.execute(bd.db);
    expect(rows).toHaveLength(1);
  });

  it("editar una gestión espera su turno y no pisa las firmas de una edición publicada mientras tanto", async () => {
    const headers = await cabecerasCalidad();
    const [res] = await bloqueando(
      bd,
      (trx) =>
        sql`UPDATE gestion_riesgos_legacy.tbproyectosediciones SET fechapublicacion = '2026-12-29', elaborado = 'Persona Prueba08' WHERE idedicion = 2`.execute(
          trx,
        ),
      () => [
        app.inject({
          method: "PATCH",
          url: "/api/gestiones/1",
          headers,
          payload: payloadGestionValida({ idExpediente: undefined }),
        }),
      ],
    );
    expect(res?.statusCode).toBe(200);
    const { rows } = await sql`
      SELECT elaborado FROM gestion_riesgos_legacy.tbproyectosediciones WHERE idedicion = 2
    `.execute(bd.db);
    expect(rows).toEqual([{ elaborado: "Persona Prueba08" }]);
  });

  it("dos borrados simultáneos de una gestión: uno responde 200 y el otro 404", async () => {
    const headers = await cabecerasCalidad();
    const borrar = () => app.inject({ method: "DELETE", url: "/api/gestiones/1", headers });
    const respuestas = await bloqueando(
      bd,
      () => Promise.resolve(),
      () => [borrar(), borrar()],
    );
    expect(respuestas.map((r) => r.statusCode).sort()).toEqual([200, 404]);
  });
});
