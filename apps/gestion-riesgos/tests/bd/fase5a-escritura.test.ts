import { mkdtemp, rm } from "node:fs/promises";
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
import { REPARTO_PROPIO } from "../../src/server/seed-personas.js";
import { CABECERA_PASE, type Claves, crearClaves, firmarPase } from "../ayudas.js";
import { type BdTemporal, crearBd } from "./pg.js";

const logger = createLogger({ serviceName: "prueba", environment: "test", enabled: false });

let bd: BdTemporal;
let claves: Claves;
let app: FastifyInstance;
let raizTmp: string;

async function construirMultipart(campos: Record<string, string | File>): Promise<{
  contentType: string;
  payload: Buffer;
}> {
  const form = new FormData();
  for (const [k, v] of Object.entries(campos)) {
    form.set(k, v);
  }
  const req = new Request("http://local/upload", { method: "POST", body: form });
  return {
    contentType: req.headers.get("content-type") ?? "",
    payload: Buffer.from(await req.arrayBuffer()),
  };
}

beforeEach(async () => {
  bd = await crearBd(true);
  await sembrar(bd.db, "2026-12-30", REPARTO_PROPIO);
  raizTmp = await mkdtemp(join(tmpdir(), "gr-fase5a-anexos-"));

  claves = await crearClaves();
  app = await buildApp(
    loadConfig({
      LANZADERA_JWKS: JSON.stringify(claves.jwks),
      ANEXOS_FS_RAIZ: raizTmp,
    }),
    {
      logger,
      db: createDb<Database>(bd.url, logger),
      almacenAnexos: adaptadorAnexosFs(raizTmp),
    },
  );
});

afterEach(async () => {
  await app.close();
  await bd.cerrar();
  await rm(raizTmp, { recursive: true, force: true });
});

const cabecerasCalidad = async () => ({
  [CABECERA_PASE]: await firmarPase(
    claves,
    { EsUsuarioCalidad: true },
    { sub: String(REPARTO_PROPIO.calidad1.id), nombre: REPARTO_PROPIO.calidad1.nombre },
  ),
  "sec-fetch-site": "same-origin",
});

const cabecerasTecnicoAutorizado = async () => ({
  [CABECERA_PASE]: await firmarPase(
    claves,
    { EsUsuarioTecnico: true },
    { sub: String(REPARTO_PROPIO.tecnico1.id), nombre: REPARTO_PROPIO.tecnico1.nombre },
  ),
  "sec-fetch-site": "same-origin",
});

describe("Fase 5 Slice 5A: Anexos, Evidencias y Publicación (BD)", () => {
  it("ejecuta subida, descarga segura, renombrado con unicidad y eliminación de anexos en edición/riesgo/acción", async () => {
    const almacen = adaptadorAnexosFs(raizTmp);

    // 1. Plan-level upload is rejected with 400.
    const mpPlan = await construirMultipart({
      ambito: "plan",
      titulo: "No permitido",
      fichero: new File(["abc"], "plan.pdf", { type: "application/pdf" }),
    });
    const resPlan = await app.inject({
      method: "POST",
      url: "/api/gestiones/1/anexos",
      headers: { ...(await cabecerasTecnicoAutorizado()), "content-type": mpPlan.contentType },
      payload: mpPlan.payload,
    });
    expect(resPlan.statusCode).toBe(400);

    // 2. Upload edition annex -> <PPP>E<EEE>_01.pdf + stored physically.
    const mpEd = await construirMultipart({
      ambito: "edicion",
      titulo: "Acta comité técnico",
      fichero: new File(["contenido-acta-edicion"], "acta.pdf", { type: "application/pdf" }),
    });
    const resEd = await app.inject({
      method: "POST",
      url: "/api/gestiones/1/anexos",
      headers: { ...(await cabecerasTecnicoAutorizado()), "content-type": mpEd.contentType },
      payload: mpEd.payload,
    });
    expect(resEd.statusCode).toBe(201);
    const anexoEd = resEd.json().anexo;
    expect(anexoEd.nombreArchivo).toBe("001E003_01.pdf");
    expect(anexoEd.evidenciaUte).toBe(false);
    expect(anexoEd.evidenciaSuministrador).toBe(false);
    expect(await almacen.existe("001E003_01.pdf")).toBe(true);

    // 3. Case-insensitive duplicate title in same scope -> 409.
    const mpDup = await construirMultipart({
      ambito: "edicion",
      titulo: "ACTA COMITÉ TÉCNICO",
      fichero: new File(["otro"], "acta2.pdf", { type: "application/pdf" }),
    });
    const resDup = await app.inject({
      method: "POST",
      url: "/api/gestiones/1/anexos",
      headers: { ...(await cabecerasTecnicoAutorizado()), "content-type": mpDup.contentType },
      payload: mpDup.payload,
    });
    expect(resDup.statusCode).toBe(409);

    // 4. Upload risk annex -> <CodigoUnico>_01.txt.
    const mpRiesgo = await construirMultipart({
      ambito: "riesgo",
      idRiesgo: "3",
      titulo: "Evidencia de seguimiento R001",
      fichero: new File(["detalle-riesgo"], "nota.txt", { type: "text/plain" }),
    });
    const resRiesgo = await app.inject({
      method: "POST",
      url: "/api/gestiones/1/anexos",
      headers: { ...(await cabecerasTecnicoAutorizado()), "content-type": mpRiesgo.contentType },
      payload: mpRiesgo.payload,
    });
    expect(resRiesgo.statusCode).toBe(201);
    expect(resRiesgo.json().anexo.nombreArchivo).toBe("EXP-PRUEBA-01-R001_01.txt");

    // 5. Download edition annex with safe headers.
    const resDescarga = await app.inject({
      method: "GET",
      url: `/api/gestiones/1/anexos/${anexoEd.idAnexo}/descargar`,
      headers: await cabecerasTecnicoAutorizado(),
    });
    expect(resDescarga.statusCode).toBe(200);
    expect(resDescarga.headers["content-disposition"]).toContain("attachment;");
    expect(resDescarga.headers["x-content-type-options"]).toBe("nosniff");
    expect(resDescarga.body).toBe("contenido-acta-edicion");

    // 6. Rename annex -> 200.
    const resRen = await app.inject({
      method: "PATCH",
      url: `/api/gestiones/1/anexos/${anexoEd.idAnexo}`,
      headers: await cabecerasTecnicoAutorizado(),
      payload: { titulo: "Acta comité técnico revisada" },
    });
    expect(resRen.statusCode).toBe(200);
    expect(resRen.json().anexo.titulo).toBe("Acta comité técnico revisada");

    // 7. Delete annex -> removes DB row and physical file.
    const resDel = await app.inject({
      method: "DELETE",
      url: `/api/gestiones/1/anexos/${anexoEd.idAnexo}`,
      headers: await cabecerasTecnicoAutorizado(),
    });
    expect(resDel.statusCode).toBe(200);
    expect(await almacen.existe("001E003_01.pdf")).toBe(false);
  });

  it("gestiona evidencia UTE (reemplazo con confirmación) y sincronización + evidencia de suministradores", async () => {
    const almacen = adaptadorAnexosFs(raizTmp);

    // Project 1 starts with enute='No' -> 409.
    const mpUte1 = await construirMultipart({
      fichero: new File(["acuerdo-ute-v1"], "ute1.pdf", { type: "application/pdf" }),
    });
    const resNoUte = await app.inject({
      method: "POST",
      url: "/api/gestiones/1/publicacion/evidencia-ute",
      headers: { ...(await cabecerasTecnicoAutorizado()), "content-type": mpUte1.contentType },
      payload: mpUte1.payload,
    });
    expect(resNoUte.statusCode).toBe(409);

    // Enable UTE on project 1 and upload UTE evidence.
    await sql`UPDATE gestion_riesgos_legacy.tbproyectos SET enute = 'Sí' WHERE idproyecto = 1`.execute(
      bd.db,
    );
    const resUte1 = await app.inject({
      method: "POST",
      url: "/api/gestiones/1/publicacion/evidencia-ute",
      headers: { ...(await cabecerasTecnicoAutorizado()), "content-type": mpUte1.contentType },
      payload: mpUte1.payload,
    });
    expect(resUte1.statusCode).toBe(201);
    const ute1 = resUte1.json().anexo;
    expect(ute1.titulo).toBe("ED 3 Acuerdo tratamiento Riesgos con miembros de UTE");
    expect(ute1.evidenciaUte).toBe(true);

    // Second upload without reemplazar=true -> 409 asking confirmation.
    const mpUte2 = await construirMultipart({
      fichero: new File(["acuerdo-ute-v2"], "ute2.pdf", { type: "application/pdf" }),
    });
    const resUteConf = await app.inject({
      method: "POST",
      url: "/api/gestiones/1/publicacion/evidencia-ute",
      headers: { ...(await cabecerasTecnicoAutorizado()), "content-type": mpUte2.contentType },
      payload: mpUte2.payload,
    });
    expect(resUteConf.statusCode).toBe(409);
    expect(resUteConf.json().codigo).toBe("EVIDENCIA_UTE_EXISTENTE");

    // Upload with reemplazar=true -> replaces old annex and deletes old file.
    const mpUteRep = await construirMultipart({
      fichero: new File(["acuerdo-ute-v2"], "ute2.pdf", { type: "application/pdf" }),
      reemplazar: "true",
    });
    const resUteRep = await app.inject({
      method: "POST",
      url: "/api/gestiones/1/publicacion/evidencia-ute",
      headers: { ...(await cabecerasTecnicoAutorizado()), "content-type": mpUteRep.contentType },
      payload: mpUteRep.payload,
    });
    expect(resUteRep.statusCode).toBe(201);
    expect(resUteRep.json().reemplazadoId).toBe(ute1.idAnexo);
    expect(await almacen.existe(ute1.nombreArchivo)).toBe(false);

    // Supplier sync: configure parent consortium supplier (id=10, consorciopropio='Sí') + direct child (id=2).
    await sql`
      INSERT INTO expedientes_legacy.tbsuministradores (idsuministrador, nombre, cif, consorciopropio)
      VALUES (10, 'Consorcio Propio Prueba', 'B00000010', 'Sí')
    `.execute(bd.db);
    await sql`
      INSERT INTO expedientes_legacy.tbexpedientessuministradores
        (idexpedientesuministrador, idexpediente, idsuministrador, idpadre, contratistaprincipal, subcontratista)
      VALUES
        (10, 1, 10, NULL, 'Sí', 'No'),
        (11, 1, 2, 10, 'No', 'Sí')
    `.execute(bd.db);

    const resSync = await app.inject({
      method: "POST",
      url: "/api/gestiones/1/publicacion/suministradores/sincronizar",
      headers: await cabecerasTecnicoAutorizado(),
      payload: {},
    });
    expect(resSync.statusCode).toBe(200);
    // Replaces seeded obsolete supplier #1 with eligible child supplier #2.
    expect(resSync.json()).toMatchObject({ insertados: 1, eliminados: 1 });
    const regSum = resSync.json().suministradores[0];
    expect(regSum.idSuministrador).toBe(2);

    // Upload supplier evidence -> auto-title + links idanexo.
    const mpSum = await construirMultipart({
      fichero: new File(["acuerdo-sum"], "sum.pdf", { type: "application/pdf" }),
    });
    const resSumUp = await app.inject({
      method: "POST",
      url: `/api/gestiones/1/publicacion/suministradores/${regSum.id}/evidencia`,
      headers: { ...(await cabecerasTecnicoAutorizado()), "content-type": mpSum.contentType },
      payload: mpSum.payload,
    });
    expect(resSumUp.statusCode).toBe(201);
    expect(resSumUp.json().anexo.titulo).toBe(
      "ED 3 Acuerdo tratamiento Riesgos con Suministrador Empresa Prueba B",
    );
    expect(resSumUp.json().anexo.evidenciaSuministrador).toBe(true);

    // Delete supplier evidence -> clears idanexo and removes file.
    const resSumDel = await app.inject({
      method: "DELETE",
      url: `/api/gestiones/1/publicacion/suministradores/${regSum.id}/evidencia`,
      headers: await cabecerasTecnicoAutorizado(),
    });
    expect(resSumDel.statusCode).toBe(200);
    expect(await almacen.existe(resSumUp.json().anexo.nombreArchivo)).toBe(false);
  });

  it("ejecuta el flujo completo de publicación: informe bloqueado (409), propuesta, retirada, rechazo atómico de Calidad, notas y log", async () => {
    // Initially edition 3 has supplier 1 without evidence AND R004 requires PC without PC -> blocked (409).
    const resBloq = await app.inject({
      method: "POST",
      url: "/api/gestiones/1/publicacion/proponer",
      headers: await cabecerasTecnicoAutorizado(),
      payload: {},
    });
    expect(resBloq.statusCode).toBe(409);
    expect(resBloq.json().errores.length).toBeGreaterThan(0);

    // Upload supplier 1 evidence and enable closing-mode dispensation (propuestaesultimaedicion = -1) -> publishable!
    const mpSum = await construirMultipart({
      fichero: new File(["acuerdo"], "sum1.pdf", { type: "application/pdf" }),
    });
    const resUpSum = await app.inject({
      method: "POST",
      url: "/api/gestiones/1/publicacion/suministradores/1/evidencia",
      headers: { ...(await cabecerasTecnicoAutorizado()), "content-type": mpSum.contentType },
      payload: mpSum.payload,
    });
    expect(resUpSum.statusCode).toBe(201);

    await sql`
      UPDATE gestion_riesgos_legacy.tbproyectosediciones
      SET propuestaesultimaedicion = -1
      WHERE idedicion = 2
    `.execute(bd.db);

    // Técnico proposes publication -> 200 + tblogpublicaciones row.
    const resProp = await app.inject({
      method: "POST",
      url: "/api/gestiones/1/publicacion/proponer",
      headers: await cabecerasTecnicoAutorizado(),
      payload: {},
    });
    expect(resProp.statusCode).toBe(200);
    expect(resProp.json()).toMatchObject({
      estadoPropuesta: "propuesta",
      usuarioProponePublicar: REPARTO_PROPIO.tecnico1.nombre,
      propuestaEsUltimaEdicion: true,
    });

    // Técnico withdraws proposal -> keeps propuestaesultimaedicion = true + logs withdrawal.
    const resQuitar = await app.inject({
      method: "POST",
      url: "/api/gestiones/1/publicacion/quitar-propuesta",
      headers: await cabecerasTecnicoAutorizado(),
      payload: {},
    });
    expect(resQuitar.statusCode).toBe(200);
    expect(resQuitar.json()).toMatchObject({
      estadoPropuesta: "pendiente",
      fechaPreparadaParaPublicar: null,
      propuestaEsUltimaEdicion: true,
    });

    // Re-propose so Calidad can reject.
    const resProp2 = await app.inject({
      method: "POST",
      url: "/api/gestiones/1/publicacion/proponer",
      headers: await cabecerasTecnicoAutorizado(),
      payload: {},
    });
    expect(resProp2.statusCode).toBe(200);

    // Técnico cannot reject (403).
    const resRechTec = await app.inject({
      method: "POST",
      url: "/api/gestiones/1/publicacion/rechazar",
      headers: await cabecerasTecnicoAutorizado(),
      payload: { motivo: "No debería poder" },
    });
    expect(resRechTec.statusCode).toBe(403);

    // Calidad rejects atomically -> clears proposal, saves reason, keeps propuestaesultimaedicion, logs rejection.
    const resRechCal = await app.inject({
      method: "POST",
      url: "/api/gestiones/1/publicacion/rechazar",
      headers: await cabecerasCalidad(),
      payload: { motivo: "Revisar valoración del riesgo R004 antes de publicar." },
    });
    expect(resRechCal.statusCode).toBe(200);
    expect(resRechCal.json()).toMatchObject({
      estadoPropuesta: "rechazada",
      fechaPreparadaParaPublicar: null,
      propuestaRechazadaMotivo: "Revisar valoración del riesgo R004 antes de publicar.",
      usuarioCalidadRechazaPropuesta: REPARTO_PROPIO.calidad1.nombre,
      propuestaEsUltimaEdicion: true,
    });

    // Calidad saves and clears notes (Técnico gets 403).
    const resNotasTec = await app.inject({
      method: "PUT",
      url: "/api/gestiones/1/publicacion/notas",
      headers: await cabecerasTecnicoAutorizado(),
      payload: { notas: "Intento técnico" },
    });
    expect(resNotasTec.statusCode).toBe(403);

    const resNotas = await app.inject({
      method: "PUT",
      url: "/api/gestiones/1/publicacion/notas",
      headers: await cabecerasCalidad(),
      payload: { notas: "Validado acuerdo de suministrador y cierre." },
    });
    expect(resNotas.statusCode).toBe(200);
    expect(resNotas.json().notasCalidadParaPublicar).toBe(
      "Validado acuerdo de suministrador y cierre.",
    );

    // GET /publicacion returns full history (4 events: propose, withdraw, propose, reject).
    const resCtx = await app.inject({
      method: "GET",
      url: "/api/gestiones/1/publicacion",
      headers: await cabecerasCalidad(),
    });
    expect(resCtx.statusCode).toBe(200);
    expect(resCtx.json().historialPublicaciones).toHaveLength(4);
    expect(resCtx.json().edicion.notasCalidadParaPublicar).toBe(
      "Validado acuerdo de suministrador y cierre.",
    );
  });
});
