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

  // Add special retipification library risk R-PR-30 for Phase 3A integration tests.
  await sql`
    INSERT INTO gestion_riesgos_legacy.tbbibliotecariesgos
      (codigo, tipo, descripcion, usuario, fechaalta, familia, activo)
    VALUES
      ('R-PR-30', 'Para retipificar', 'Riesgo temporal pendiente de tipificación por Calidad', ${REPARTO_PROPIO.calidad1.nombre}, '2026-09-01', 'Otros', 'Sí')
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

const cabecerasTecnicoAutorizado = async () => ({
  [CABECERA_PASE]: await firmarPase(
    claves,
    { EsUsuarioTecnico: true },
    { sub: String(REPARTO_PROPIO.tecnico1.id), nombre: REPARTO_PROPIO.tecnico1.nombre },
  ),
  "sec-fetch-site": "same-origin",
});

const cabecerasTecnicoAjeno = async () => ({
  [CABECERA_PASE]: await firmarPase(
    claves,
    { EsUsuarioTecnico: true },
    { sub: "999", nombre: "Persona Prueba99" },
  ),
  "sec-fetch-site": "same-origin",
});

const cabecerasVerComo = async () => ({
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

const payloadRiesgoValido = (overrides: Record<string, unknown> = {}) => ({
  descripcion: "Descripción libre inicial",
  causaRaiz: "Dependencia de pruebas con proveedor externo.",
  fechaDetectado: "2026-12-20",
  entidadDetecta: "Persona",
  detectadoPor: REPARTO_PROPIO.tecnico1.nombre,
  origen: "Ejecución",
  codRiesgoBiblioteca: "BIB-002",
  idRiesgoPrincipal: null,
  plazo: "Medio",
  coste: "Medio",
  calidad: "Medio",
  vulnerabilidad: "Medio",
  mitigacion: "Reducir",
  priorizacion: null,
  ...overrides,
});

describe("Fase 3 Slice 3A: CRUD de riesgos, valoración, retipificación, borrado y GR-153 (BD)", () => {
  it("expone GET /opciones y dice a un Técnico ajeno que no puede editar", async () => {
    const resTecOk = await app.inject({
      url: "/api/gestiones/1/riesgos/opciones",
      headers: await cabecerasTecnicoAutorizado(),
    });
    expect(resTecOk.statusCode).toBe(200);
    const opciones = resTecOk.json();
    expect(opciones.esEdicionActiva).toBe(true);
    expect(opciones.puedeEditar).toBe(true);
    expect(opciones.puedeCrearOferta).toBe(false);
    expect(opciones.requiereRiesgoDeBiblioteca).toBe(true);
    expect(opciones.responsablesAutorizados).toContain(REPARTO_PROPIO.tecnico1.nombre);
    expect(opciones.suministradoresEdicion).toContain("Empresa Prueba A");
    expect(opciones.matrizValoracion.length).toBe(25);
    expect(opciones.estrategiasMitigacion.map((e: { valor: string }) => e.valor)).toEqual([
      "Aceptar",
      "Evitar",
      "Reducir",
      "Transferir",
    ]);
    // R001 (id=3) existed in Ed. 2 -> not deletable; R003 (id=4) and R004 (id=5) born in Ed. 3 -> deletable.
    expect(opciones.riesgosEliminablesIds).not.toContain(3);
    expect(opciones.riesgosEliminablesIds).toContain(4);

    const resAjeno = await app.inject({
      url: "/api/gestiones/1/riesgos/opciones",
      headers: await cabecerasTecnicoAjeno(),
    });
    expect(resAjeno.json()).toEqual({
      ...opciones,
      puedeEditar: false,
      riesgosEliminablesIds: [],
    });
  });

  it("crea un riesgo con biblioteca, R-PR-30 retipificación, valoración, IDENTITY nativo y GR-153", async () => {
    // Técnico cannot create risk with origen = Oferta.
    const resOfertaTec = await app.inject({
      method: "POST",
      url: "/api/gestiones/1/riesgos",
      headers: await cabecerasTecnicoAutorizado(),
      payload: payloadRiesgoValido({ origen: "Oferta" }),
    });
    expect(resOfertaTec.statusCode).toBe(403);

    // Create risk with R-PR-30 -> unlocks description, sets retipification pending + fechaRiesgoParaRetipificar.
    // Plazo=Coste=Calidad=Medio -> ImpactoGlobal=Alto; Alto x Medio -> Valoracion=Alto; RequierePlanContingencia=Sí.
    const resCrear = await app.inject({
      method: "POST",
      url: "/api/gestiones/1/riesgos",
      headers: await cabecerasTecnicoAutorizado(),
      payload: payloadRiesgoValido({
        codRiesgoBiblioteca: "R-PR-30",
        descripcion: "Riesgo nuevo pendiente de retipificación por Calidad",
        causaRaiz: "Integración sin tipificar aún en catálogo.",
      }),
    });
    expect(resCrear.statusCode).toBe(201);
    const creado = resCrear.json();
    expect(creado.idRiesgo).toBeGreaterThan(5);
    expect(creado.codigoRiesgo).toBe("R005");
    expect(creado.codigoUnico).toBe("001R005");
    expect(creado.impactoGlobal).toBe("Alto");
    expect(creado.valoracion).toBe("Alto");
    expect(creado.requierePlanContingencia).toBe(true);
    expect(creado.riesgoPendienteRetipificacion).toBe(true);
    expect(creado.fechaMaxProximaPublicacion).toMatch(/^\d{4}-\d{2}-\d{2}$/);

    // Verify DB state: retipification dates, usuarioultimocambio = usuariored, fechamaxproximapublicacion stamped.
    const {
      rows: [riesgoRow],
    } = await sql<{
      riesgopendienteretipificacion: string | null;
      fechariesgopararetipificar: Date | null;
      fechariesgoretipificado: Date | null;
      descripcion: string | null;
    }>`
      SELECT riesgopendienteretipificacion, fechariesgopararetipificar, fechariesgoretipificado, descripcion
      FROM gestion_riesgos_legacy.tbriesgos
      WHERE idriesgo = ${creado.idRiesgo}
    `.execute(bd.db);
    expect(riesgoRow?.riesgopendienteretipificacion).toBe("Sí");
    expect(riesgoRow?.fechariesgopararetipificar).not.toBeNull();
    expect(riesgoRow?.fechariesgoretipificado).toBeNull();
    expect(riesgoRow?.descripcion).toBe("Riesgo nuevo pendiente de retipificación por Calidad");

    const {
      rows: [edRow],
    } = await sql<{
      usuarioultimocambio: string | null;
      fechaultimocambio: Date | null;
      fechamaxproximapublicacion: Date | null;
    }>`
      SELECT usuarioultimocambio, fechaultimocambio, fechamaxproximapublicacion
      FROM gestion_riesgos_legacy.tbproyectosediciones
      WHERE idedicion = 2
    `.execute(bd.db);
    expect(edRow?.usuarioultimocambio).toBe(REPARTO_PROPIO.tecnico1.usuariored);
    expect(edRow?.fechaultimocambio).not.toBeNull();
    expect(edRow?.fechamaxproximapublicacion).not.toBeNull();

    // Switch away from R-PR-30 to BIB-002 -> locks description, clears fechariesgopararetipificar, sets fechariesgoretipificado.
    const resRetip = await app.inject({
      method: "PUT",
      url: `/api/gestiones/1/riesgos/${creado.idRiesgo}`,
      headers: await cabecerasCalidad(),
      payload: payloadRiesgoValido({
        codRiesgoBiblioteca: "BIB-002",
        descripcion: "Texto ignorado al elegir BIB-002",
        causaRaiz: "Cambios de alcance en fase de integración.",
        plazo: "Bajo",
        coste: "Bajo",
        calidad: "Bajo",
        vulnerabilidad: "Bajo",
      }),
    });
    expect(resRetip.statusCode).toBe(200);
    expect(resRetip.json().impactoGlobal).toBe("Medio"); // Bajo/Bajo/Bajo -> Medio
    expect(resRetip.json().riesgoPendienteRetipificacion).toBe(false);

    const {
      rows: [trasRetip],
    } = await sql<{
      codriesgobiblioteca: string | null;
      riesgopendienteretipificacion: string | null;
      fechariesgopararetipificar: Date | null;
      fechariesgoretipificado: Date | null;
      descripcion: string | null;
    }>`
      SELECT codriesgobiblioteca, riesgopendienteretipificacion, fechariesgopararetipificar, fechariesgoretipificado, descripcion
      FROM gestion_riesgos_legacy.tbriesgos
      WHERE idriesgo = ${creado.idRiesgo}
    `.execute(bd.db);
    expect(trasRetip?.codriesgobiblioteca).toBe("BIB-002");
    expect(trasRetip?.riesgopendienteretipificacion).toBe("No");
    expect(trasRetip?.fechariesgopararetipificar).toBeNull();
    expect(trasRetip?.fechariesgoretipificado).not.toBeNull();
    expect(trasRetip?.descripcion).toBe(
      "Desviación de esfuerzo por cambios de alcance no contemplados",
    );
  });

  it("limpia campos de aceptación al cambiar mitigación desde Aceptar y rechaza ciclos de principal", async () => {
    // Seeded risk id=4 (R003) has mitigacion='Aceptar' and acceptance fields populated.
    const resLimpiar = await app.inject({
      method: "PUT",
      url: "/api/gestiones/1/riesgos/4",
      headers: await cabecerasCalidad(),
      payload: payloadRiesgoValido({
        codRiesgoBiblioteca: "R-PR-30",
        descripcion: "Cambio menor en el formato de actas de seguimiento.",
        causaRaiz: "Actualización de plantilla administrativa.",
        mitigacion: "Reducir",
        priorizacion: 3,
      }),
    });
    expect(resLimpiar.statusCode).toBe(200);

    const {
      rows: [r4],
    } = await sql<{
      fechamitigacionaceptar: Date | null;
      justificacionaceptacionriesgo: string | null;
      fechajustificacionaceptacionriesgo: Date | null;
      fechaaprobacionaceptacionporcalidad: Date | null;
      fecharechazoaceptacionporcalidad: Date | null;
    }>`
      SELECT fechamitigacionaceptar, justificacionaceptacionriesgo, fechajustificacionaceptacionriesgo,
             fechaaprobacionaceptacionporcalidad, fecharechazoaceptacionporcalidad
      FROM gestion_riesgos_legacy.tbriesgos
      WHERE idriesgo = 4
    `.execute(bd.db);
    expect(r4).toEqual({
      fechamitigacionaceptar: null,
      justificacionaceptacionriesgo: null,
      fechajustificacionaceptacionriesgo: null,
      fechaaprobacionaceptacionporcalidad: null,
      fecharechazoaceptacionporcalidad: null,
    });

    // Link R004 (id=5) -> principal R003 (id=4), then try linking R003 (id=4) -> principal R004 (id=5) => cycle 400.
    const resLink = await app.inject({
      method: "PUT",
      url: "/api/gestiones/1/riesgos/5",
      headers: await cabecerasCalidad(),
      payload: payloadRiesgoValido({
        codRiesgoBiblioteca: "BIB-003",
        causaRaiz: "Entorno compartido.",
        entidadDetecta: "Empresa",
        detectadoPor: "Empresa Prueba A",
        idRiesgoPrincipal: 4,
        priorizacion: 2,
      }),
    });
    expect(resLink.statusCode).toBe(200);

    const resCiclo = await app.inject({
      method: "PUT",
      url: "/api/gestiones/1/riesgos/4",
      headers: await cabecerasCalidad(),
      payload: payloadRiesgoValido({
        codRiesgoBiblioteca: "R-PR-30",
        descripcion: "Cambio menor en el formato de actas de seguimiento.",
        causaRaiz: "Actualización de plantilla administrativa.",
        idRiesgoPrincipal: 5,
        priorizacion: 3,
      }),
    });
    expect(resCiclo.statusCode).toBe(400);
    expect(resCiclo.json().error).toContain("ciclo");
  });

  it("guarda el estado calculado y no deja dar de alta un riesgo ya aceptado", async () => {
    const alta = async (mitigacion: string) =>
      app.inject({
        method: "POST",
        url: "/api/gestiones/1/riesgos",
        headers: await cabecerasCalidad(),
        // Whether there is a contingency plan is not for the client to say.
        payload: payloadRiesgoValido({ mitigacion, contingencia: "Sí" }),
      });
    const leer = async () =>
      (
        await sql`SELECT estado, contingencia, requiereplancontingencia
          FROM gestion_riesgos_legacy.tbriesgos ORDER BY idriesgo`.execute(bd.db)
      ).rows;
    const antes = await leer();
    const rechazo = await alta("Aceptar");
    expect([rechazo.statusCode, rechazo.json().error]).toEqual([
      409,
      "Se ha marcado como aceptado y no se ha justificado.",
    ]);
    expect(await leer()).toEqual(antes);
    expect((await alta("Reducir")).statusCode).toBe(201);
    expect((await leer()).at(-1)).toEqual({
      estado: "Detectado",
      contingencia: "No",
      requiereplancontingencia: "Sí",
    });
  });

  it.each([
    ["Detectado", null, null],
    ["Planificado", null, "2027-01-15"],
    ["Activo", "2026-12-01", "2027-01-15"],
  ])(
    "al editar recalcula el estado con los planes de mitigación: %s",
    async (estado, inicio, fin) => {
      await sql`UPDATE gestion_riesgos_legacy.tbriesgos SET estado = 'Abierto' WHERE idriesgo = 5`.execute(
        bd.db,
      );
      await sql`
      UPDATE gestion_riesgos_legacy.tbriesgosplanmitigaciondetalle AS d
      SET fechainicio = ${inicio}::timestamp, fechafinprevista = ${fin}::timestamp, fechafinreal = NULL
      FROM gestion_riesgos_legacy.tbriesgosplanmitigacionppal AS p
      WHERE p.idmitigacion = d.idmitigacion AND p.idriesgo = 5
    `.execute(bd.db);
      const res = await app.inject({
        method: "PUT",
        url: "/api/gestiones/1/riesgos/5",
        headers: await cabecerasCalidad(),
        payload: payloadRiesgoValido({ mitigacion: "Reducir" }),
      });
      expect(res.statusCode, res.body).toBe(200);
      const { rows } = await sql`
      SELECT estado FROM gestion_riesgos_legacy.tbriesgos WHERE idriesgo = 5
    `.execute(bd.db);
      expect(rows).toEqual([{ estado }]);
    },
  );

  it("la edición espera su turno: 409 sin cambios si otra sesión publica mientras tanto", async () => {
    const headers = await cabecerasCalidad();
    const publicar = sql`UPDATE gestion_riesgos_legacy.tbproyectosediciones SET fechapublicacion = '2026-12-29' WHERE idedicion = 2`;
    const leer = () =>
      sql`SELECT * FROM gestion_riesgos_legacy.tbriesgos ORDER BY 1`.execute(bd.db);
    const antes = (await leer()).rows;
    const [res] = await bloqueando(
      bd,
      (trx) => publicar.execute(trx),
      () => [
        app.inject({
          method: "PUT",
          url: "/api/gestiones/1/riesgos/4",
          headers,
          payload: payloadRiesgoValido(),
        }),
      ],
    );
    expect(res?.statusCode).toBe(409);
    expect((await leer()).rows).toEqual(antes);
  });

  const alta = async (cambios: Record<string, unknown>) =>
    app.inject({
      method: "POST",
      url: "/api/gestiones/1/riesgos",
      headers: await cabecerasCalidad(),
      payload: payloadRiesgoValido(cambios),
    });
  const editar = async (id: number, cambios: Record<string, unknown> = {}) =>
    app.inject({
      method: "PUT",
      url: `/api/gestiones/1/riesgos/${id}`,
      headers: await cabecerasCalidad(),
      payload: payloadRiesgoValido(cambios),
    });
  const guardado = async () => [
    (await sql`SELECT * FROM gestion_riesgos_legacy.tbriesgos ORDER BY 1`.execute(bd.db)).rows,
    (await sql`SELECT * FROM gestion_riesgos_legacy.tbproyectosediciones ORDER BY 1`.execute(bd.db))
      .rows,
  ];

  it("calcula si tiene plan de contingencia sin hacer caso al cliente", async () => {
    const { idRiesgo } = (await alta({ contingencia: "Sí" })).json();
    const leer = async () =>
      (
        await sql`SELECT estado, contingencia, requiereplancontingencia
          FROM gestion_riesgos_legacy.tbriesgos WHERE idriesgo = ${idRiesgo}`.execute(bd.db)
      ).rows;
    const fila = { estado: "Detectado", requiereplancontingencia: "Sí" };
    expect(await leer()).toEqual([{ ...fila, contingencia: "No" }]);
    await sql`INSERT INTO gestion_riesgos_legacy.tbriesgosplancontingenciappal
      (idcontingencia, idriesgo) VALUES (90, ${idRiesgo})`.execute(bd.db);
    const res = await editar(idRiesgo, { causaRaiz: "Otra causa", contingencia: "No" });
    expect(res.statusCode, res.body).toBe(200);
    expect(await leer()).toEqual([{ ...fila, contingencia: "Sí" }]);
  });

  it("no deja aceptar desde la ficha y guardar sin cambios no escribe nada", async () => {
    const { idRiesgo } = (await alta({})).json();
    let antes = await guardado();
    expect((await editar(idRiesgo)).json().error).toBe("Ningún cambio que guardar.");
    for (const [estado, motivo] of [
      ["Incompleto", "grabar primero los datos"],
      ["RetiradoSinVisar", "en fase de ser retirado"],
      ["Materializado", "está materializado"],
      ["Detectado", "no se ha justificado"],
    ] as const) {
      await sql`UPDATE gestion_riesgos_legacy.tbriesgos SET estado = ${estado}
        WHERE idriesgo = ${idRiesgo}`.execute(bd.db);
      antes = await guardado();
      const res = await editar(idRiesgo, { mitigacion: "Aceptar" });
      expect([res.statusCode, res.json().error]).toEqual([409, expect.stringContaining(motivo)]);
      expect(await guardado()).toEqual(antes);
    }
  });

  it("al editar pone la fecha del día en el estado, como el origen", async () => {
    const { idRiesgo } = (await alta({})).json();
    const leer = async () =>
      (
        await sql<{ fechaestado: string }>`SELECT fechaestado
          FROM gestion_riesgos_legacy.tbriesgos WHERE idriesgo = ${idRiesgo}`.execute(bd.db)
      ).rows[0]?.fechaestado;
    const hoy = await leer();
    await sql`UPDATE gestion_riesgos_legacy.tbriesgos SET fechaestado = '2026-11-03'
      WHERE idriesgo = ${idRiesgo}`.execute(bd.db);
    expect((await editar(idRiesgo, { causaRaiz: "Otra causa" })).statusCode).toBe(200);
    expect(await leer()).toBe(hoy);
  });

  it("solo comprueba duplicados si cambian la descripción o la causa raíz", async () => {
    const { idRiesgo } = (await alta({})).json();
    await sql`INSERT INTO gestion_riesgos_legacy.tbriesgos
      (idedicion, codigounico, codigoriesgo, descripcion, causaraiz)
      SELECT idedicion, '001R099', 'R099', descripcion, causaraiz
      FROM gestion_riesgos_legacy.tbriesgos WHERE idriesgo = ${idRiesgo}`.execute(bd.db);
    expect((await editar(idRiesgo, { plazo: "Alto" })).statusCode).toBe(200);
    expect((await editar(idRiesgo, { causaRaiz: "Otra causa" })).statusCode).toBe(200);
    expect((await editar(idRiesgo)).statusCode).toBe(409);
  });

  it("da códigos distintos y consecutivos a dos altas simultáneas en la misma edición", async () => {
    const headers = await cabecerasCalidad();
    const alta = (descripcion: string) =>
      app.inject({
        method: "POST",
        url: "/api/gestiones/1/riesgos",
        headers,
        payload: payloadRiesgoValido({ codRiesgoBiblioteca: "R-PR-30", descripcion }),
      });
    const respuestas = await bloqueando(
      bd,
      () => Promise.resolve(),
      () => [alta("Primer riesgo simultáneo"), alta("Segundo riesgo simultáneo")],
    );
    expect(respuestas.map((r) => r.statusCode)).toEqual([201, 201]);
    expect(respuestas.map((r) => r.json().codigoRiesgo).sort()).toEqual(["R005", "R006"]);
    expect(respuestas.map((r) => r.json().codigoUnico).sort()).toEqual(["001R005", "001R006"]);
  });

  it.each([
    [
      "publica la edición",
      sql`UPDATE gestion_riesgos_legacy.tbproyectosediciones SET fechapublicacion = '2026-12-29' WHERE idedicion = 2`,
    ],
    [
      "cierra la gestión",
      sql`UPDATE gestion_riesgos_legacy.tbproyectos SET fechacierre = '2026-12-29' WHERE idproyecto = 1`,
    ],
  ])(
    "responde 409 sin insertar si otra sesión %s mientras el alta espera",
    async (_caso, cambio) => {
      const contar = async () =>
        (await sql`SELECT idriesgo FROM gestion_riesgos_legacy.tbriesgos`.execute(bd.db)).rows
          .length;
      const antes = await contar();
      const headers = await cabecerasCalidad();
      const [res] = await bloqueando(
        bd,
        (trx) => cambio.execute(trx),
        () => [
          app.inject({
            method: "POST",
            url: "/api/gestiones/1/riesgos",
            headers,
            payload: payloadRiesgoValido(),
          }),
        ],
      );
      expect(res?.statusCode).toBe(409);
      expect(await contar()).toBe(antes);
    },
  );

  it("bloquea mutaciones en edición publicada (409) y en modo Ver como (403)", async () => {
    // Impersonation blocked before DB mutation.
    const resVerComo = await app.inject({
      method: "POST",
      url: "/api/gestiones/1/riesgos",
      headers: await cabecerasVerComo(),
      payload: payloadRiesgoValido(),
    });
    expect(resVerComo.statusCode).toBe(403);

    // Edit risk belonging to published edition 2 (id=1) -> 409.
    const resPublicada = await app.inject({
      method: "PUT",
      url: "/api/gestiones/1/riesgos/1",
      headers: await cabecerasCalidad(),
      payload: payloadRiesgoValido(),
    });
    expect(resPublicada.statusCode).toBe(409);

    // Publish active edition 3 -> create must fail with 409.
    await sql`
      UPDATE gestion_riesgos_legacy.tbproyectosediciones
      SET fechapublicacion = '2026-12-29 00:00:00'
      WHERE idedicion = 2
    `.execute(bd.db);
    const resPostPub = await app.inject({
      method: "POST",
      url: "/api/gestiones/1/riesgos",
      headers: await cabecerasCalidad(),
      payload: payloadRiesgoValido(),
    });
    expect(resPostPub.statusCode).toBe(409);
  });
});
