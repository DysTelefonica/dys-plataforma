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
import { conectarConRolRestringido } from "./permisos-rol.js";
import { type BdTemporal, crearBd } from "./pg.js";

const logger = createLogger({ serviceName: "prueba", environment: "test", enabled: false });

let bd: BdTemporal;
let claves: Claves;
let app: FastifyInstance;

beforeEach(async () => {
  bd = await crearBd(true);
  await sembrar(bd.db, "2026-12-29", REPARTO_PROPIO);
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

const cabecerasCalidad = async () => ({
  [CABECERA_PASE]: await firmarPase(
    claves,
    { EsUsuarioCalidad: true },
    { sub: String(REPARTO_PROPIO.calidad1.id), nombre: REPARTO_PROPIO.calidad1.nombre },
  ),
});

const cabecerasTecnicoAutorizado = async () => ({
  [CABECERA_PASE]: await firmarPase(
    claves,
    { EsUsuarioTecnico: true },
    { sub: String(REPARTO_PROPIO.tecnico1.id), nombre: REPARTO_PROPIO.tecnico1.nombre },
  ),
});

const cabecerasTecnicoSinProyecto = async () => ({
  [CABECERA_PASE]: await firmarPase(
    claves,
    { EsUsuarioTecnico: true },
    { sub: "999", nombre: "Persona Prueba99" },
  ),
});

describe("gestiones y árbol de riesgos (BD)", () => {
  it("lista gestiones con filtros y respeta el alcance por perfil [GR-021/buscar-y-filtrar]", async () => {
    const resCalidad = await app.inject({
      url: "/api/gestiones?q=EXP-PRUEBA&estado=activas",
      headers: await cabecerasCalidad(),
    });
    expect(resCalidad.statusCode).toBe(200);
    const cuerpo = resCalidad.json();
    expect(cuerpo.total).toBe(1);
    expect(cuerpo.gestiones[0]).toMatchObject({
      idProyecto: 1,
      proyecto: "EXP-PRUEBA-01",
      edicionActual: 3,
      edicionActivaPublicada: false,
      riesgosActivos: 3,
    });

    const resTecOk = await app.inject({
      url: "/api/gestiones",
      headers: await cabecerasTecnicoAutorizado(),
    });
    expect(resTecOk.statusCode).toBe(200);
    expect(resTecOk.json().total).toBe(1);

    const resTecVacio = await app.inject({
      url: "/api/gestiones",
      headers: await cabecerasTecnicoSinProyecto(),
    });
    expect(resTecVacio.statusCode).toBe(200);
    expect(resTecVacio.json()).toEqual({ total: 0, gestiones: [] });
  });

  it("exporta gestiones a Excel (.xlsx)", async () => {
    const res = await app.inject({
      url: "/api/gestiones/excel",
      headers: await cabecerasCalidad(),
    });
    expect(res.statusCode).toBe(200);
    expect(res.headers["content-type"]).toContain("spreadsheetml.sheet");
    expect(res.headers["content-disposition"]).toContain("gestiones-riesgo.xlsx");
    expect(res.rawPayload.subarray(0, 2).toString("utf8")).toBe("PK");
  });

  it("consulta /api/ultimo-proyecto respetando autorización [GR-010/recordar-el-ultimo]", async () => {
    await sql`
      INSERT INTO gestion_riesgos_legacy.tbultimoproyecto (idproyecto, usuario, fecha)
      VALUES (1, ${REPARTO_PROPIO.tecnico1.usuariored.toUpperCase()}, '2026-12-28 10:00:00')
    `.execute(bd.db);

    const res = await app.inject({
      url: "/api/ultimo-proyecto",
      headers: await cabecerasTecnicoAutorizado(),
    });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({
      idProyecto: 1,
      proyecto: "EXP-PRUEBA-01",
      nombreProyecto: "Proyecto Prueba Uno",
    });

    const resOtro = await app.inject({
      url: "/api/ultimo-proyecto",
      headers: await cabecerasTecnicoSinProyecto(),
    });
    expect(resOtro.statusCode).toBe(200);
    expect(resOtro.json().idProyecto).toBeNull();
  });

  it("registra el último proyecto con el rol restringido, en una sola fila por usuario", async () => {
    const usuario = REPARTO_PROPIO.tecnico1.usuariored;
    const filas = async () =>
      (
        await sql<{ idproyecto: number; usuario: string }>`
          SELECT idproyecto, usuario FROM gestion_riesgos_legacy.tbultimoproyecto`.execute(bd.db)
      ).rows;
    const otro = await sql<{ idproyecto: number }>`
      INSERT INTO gestion_riesgos_legacy.tbproyectos (proyecto, cadenanombreautorizados)
      VALUES ('EXP-PRUEBA-90', ${REPARTO_PROPIO.tecnico1.nombre}) RETURNING idproyecto`.execute(
      bd.db,
    );
    const idOtro = otro.rows[0]?.idproyecto;

    const restringida = await conectarConRolRestringido(bd);
    const appRol = await buildApp(loadConfig({ LANZADERA_JWKS: JSON.stringify(claves.jwks) }), {
      logger,
      db: restringida.db,
    });
    const registrar = async (idProyecto: unknown, cabeceras: Record<string, string>) =>
      (
        await appRol.inject({
          method: "PUT",
          url: "/api/ultimo-proyecto",
          headers: { ...cabeceras, "sec-fetch-site": "same-origin" },
          payload: { idProyecto },
        })
      ).statusCode;
    try {
      const tecnico = await cabecerasTecnicoAutorizado();
      expect(await registrar(1, tecnico)).toBe(204);
      expect(await filas()).toEqual([{ idproyecto: 1, usuario }]);
      // The legacy may have stored the same user with another case.
      await sql`UPDATE gestion_riesgos_legacy.tbultimoproyecto SET usuario = upper(usuario)`.execute(
        bd.db,
      );
      expect(await registrar(idOtro, tecnico)).toBe(204);
      const guardado = [{ idproyecto: idOtro, usuario: usuario.toUpperCase() }];
      expect(await filas()).toEqual(guardado);
      const res = await appRol.inject({ url: "/api/ultimo-proyecto", headers: tecnico });
      expect(res.json().idProyecto).toBe(idOtro);

      expect(await registrar(1, await cabecerasTecnicoSinProyecto())).toBe(403);
      expect(await registrar(99999, tecnico)).toBe(404);
      expect(await registrar("x", tecnico)).toBe(400);
      const verComo = {
        [CABECERA_PASE]: await firmarPase(
          claves,
          { EsUsuarioTecnico: true },
          {
            sub: String(REPARTO_PROPIO.tecnico1.id),
            nombre: REPARTO_PROPIO.tecnico1.nombre,
            suplantacion: {
              actor_id_lanzadera: "9",
              actor_nombre: "Persona Prueba09",
              modo: "ver",
            },
          },
        ),
      };
      expect(await registrar(1, verComo)).toBe(403);
      expect(await filas()).toEqual(guardado);
    } finally {
      await appRol.close();
      await restringida.retirarRol();
    }
  });

  it("carga el árbol de edición activa y publicada, aplica publicabilidad 2026-11-02 y deniega 403 a técnico no autorizado [GR-048/arbol-de-cuatro-niveles]", async () => {
    const resActiva = await app.inject({
      url: "/api/gestiones/1/arbol",
      headers: await cabecerasCalidad(),
    });
    expect(resActiva.statusCode).toBe(200);
    const arbol = resActiva.json();
    expect(arbol.edicion.edicion).toBe(3);
    expect(arbol.edicion.publicada).toBe(false);
    // Edition 3 has 1 supplier and 0 evidence anexos -> edition incomplete on its own check.
    expect(arbol.edicion.incompleto).toBe(true);
    expect(arbol.riesgos).toHaveLength(3);
    expect(arbol.riesgos[0].codigo).toBe("R001");
    expect(arbol.riesgos[0].historico).toHaveLength(2);
    expect(arbol.riesgos[0].planes).toHaveLength(2);

    // Published edition 2 must NEVER be incomplete on any node.
    const resPub = await app.inject({
      url: "/api/gestiones/1/arbol?edicion=2",
      headers: await cabecerasCalidad(),
    });
    expect(resPub.statusCode).toBe(200);
    const pub = resPub.json();
    expect(pub.edicion.edicion).toBe(2);
    expect(pub.edicion.publicada).toBe(true);
    expect(pub.edicion.incompleto).toBe(false);
    expect(pub.publicabilidad.totalIncompletos).toBe(0);

    // Unauthorized Técnico -> 403.
    const res403 = await app.inject({
      url: "/api/gestiones/1/arbol",
      headers: await cabecerasTecnicoSinProyecto(),
    });
    expect(res403.statusCode).toBe(403);
  });

  it.each([
    [
      "un usuario de red",
      REPARTO_PROPIO.tecnico1.usuariored.toUpperCase(),
      REPARTO_PROPIO.tecnico1.nombre,
    ],
    ["un nombre ya guardado", REPARTO_PROPIO.calidad2.nombre, REPARTO_PROPIO.calidad2.nombre],
    ["un usuario de red desconocido", "prueba99", "prueba99"],
    ["nada", null, null],
  ])(
    "el árbol y el buscador muestran quién hizo el último cambio con %s",
    async (_caso, guardado, visible) => {
      await sql`UPDATE gestion_riesgos_legacy.tbproyectosediciones
      SET usuarioultimocambio = ${guardado}`.execute(bd.db);
      const restringida = await conectarConRolRestringido(bd);
      const conRol = await buildApp(loadConfig({ LANZADERA_JWKS: JSON.stringify(claves.jwks) }), {
        logger,
        db: restringida.db,
      });
      try {
        const pedir = async (url: string) =>
          (await conRol.inject({ url, headers: await cabecerasCalidad() })).json();
        const arbol = await pedir("/api/gestiones/1/arbol");
        const { gestiones } = await pedir("/api/gestiones?q=EXP-PRUEBA-01");
        expect([arbol.edicion.usuarioUltimoCambio, gestiones[0].usuarioUltimoCambio]).toEqual([
          visible,
          visible,
        ]);
      } finally {
        await conRol.close();
        await restringida.retirarRol();
      }
    },
  );

  it("exporta el árbol de riesgos a Excel (.xlsx)", async () => {
    const res = await app.inject({
      url: "/api/gestiones/1/excel?edicion=3",
      headers: await cabecerasCalidad(),
    });
    expect(res.statusCode).toBe(200);
    expect(res.headers["content-type"]).toContain("spreadsheetml.sheet");
    expect(res.headers["content-disposition"]).toContain("arbol-riesgos-EXP-PRUEBA-01-ed3.xlsx");
    expect(res.rawPayload.subarray(0, 2).toString("utf8")).toBe("PK");
  });
});

describe("filtros y columnas del buscador de gestiones (BD)", () => {
  /** Project 2: closed, tecnico2, calidad2. Project 3: active, tecnico1 only in the authorized names. */
  beforeEach(async () => {
    await sql`
      INSERT INTO gestion_riesgos_legacy.tbproyectos
        (idproyecto, idexpediente, proyecto, nombreproyecto, nombreusuariocalidad,
         cadenanombreautorizados, fechaprevistacierre, fechacierre)
      VALUES
        (2, 2, 'EXP-PRUEBA-02', 'Proyecto Prueba Dos', ${REPARTO_PROPIO.calidad2.nombre},
         ${REPARTO_PROPIO.tecnico2.nombre}, '2026-10-31', '2026-10-15'),
        (3, NULL, 'EXP-PRUEBA-03', 'Proyecto Prueba Tres', NULL,
         ${REPARTO_PROPIO.tecnico1.nombre}, NULL, NULL)
    `.execute(bd.db);
    await sql`
      INSERT INTO expedientes_legacy.tbexpedientes (idexpediente, codexp)
      VALUES (2, 'EXP-PRUEBA-02')
    `.execute(bd.db);
    await sql`
      INSERT INTO expedientes_legacy.tbexpedientesresponsables
        (idexpedienteresponsable, idexpediente, idusuario)
      VALUES (50, 2, ${REPARTO_PROPIO.tecnico2.id})
    `.execute(bd.db);
  });

  const ids = async (consulta: string, headers: Record<string, string>) => {
    const res = await app.inject({ url: `/api/gestiones?${consulta}`, headers });
    expect(res.statusCode).toBe(200);
    return res.json().gestiones.map((g: { idProyecto: number }) => g.idProyecto);
  };

  it("filtra por responsable del expediente y por responsable de Calidad [GR-021/buscar-y-filtrar]", async () => {
    const calidad = await cabecerasCalidad();
    expect(await ids("", calidad)).toEqual([1, 2, 3]);
    expect(await ids("responsable=persona prueba02", calidad)).toEqual([1, 2]);
    expect(await ids("responsable=Persona Prueba01", calidad)).toEqual([1]);
    expect(await ids("calidad=persona prueba04", calidad)).toEqual([2]);
    expect(await ids("responsable=Persona Prueba02&calidad=Persona Prueba03", calidad)).toEqual([
      1,
    ]);
    expect(await ids("responsable=Persona Prueba02&estado=cerradas", calidad)).toEqual([2]);
    expect(await ids("responsable=Persona%25", calidad)).toEqual([]);
  });

  it("un Técnico solo ve sus proyectos con cualquier combinación de filtros", async () => {
    const tecnico = await cabecerasTecnicoAutorizado();
    expect(await ids("", tecnico)).toEqual([1, 3]);
    expect(await ids("responsable=&calidad=&estado=todas", tecnico)).toEqual([1, 3]);
    expect(await ids("responsable=Persona Prueba02", tecnico)).toEqual([1]);
    expect(await ids("calidad=Persona Prueba04", tecnico)).toEqual([]);
    expect(await ids("q=EXP-PRUEBA-02&estado=cerradas", tecnico)).toEqual([]);
    for (const consulta of ["responsable=a&responsable=b", `calidad=${"x".repeat(256)}`]) {
      const res = await app.inject({ url: `/api/gestiones?${consulta}`, headers: tecnico });
      expect([res.statusCode, res.json()]).toEqual([
        400,
        { error: "Los filtros de búsqueda no son válidos." },
      ]);
    }
  });

  it("ofrece en cada lista solo los nombres de los proyectos visibles, con el rol restringido", async () => {
    const { db, retirarRol } = await conectarConRolRestringido(bd);
    const restringida = await buildApp(
      loadConfig({ LANZADERA_JWKS: JSON.stringify(claves.jwks) }),
      { logger, db },
    );
    try {
      const opciones = async (headers: Record<string, string>) =>
        (await restringida.inject({ url: "/api/gestiones/opciones-filtro", headers })).json();
      expect(await opciones(await cabecerasCalidad())).toEqual({
        responsables: ["Persona Prueba01", "Persona Prueba02"],
        calidad: ["Persona Prueba03", "Persona Prueba04"],
      });
      expect(await opciones(await cabecerasTecnicoAutorizado())).toEqual({
        responsables: ["Persona Prueba01", "Persona Prueba02"],
        calidad: ["Persona Prueba03"],
      });
      expect(await opciones(await cabecerasTecnicoSinProyecto())).toEqual({
        responsables: [],
        calidad: [],
      });
      const lista = await restringida.inject({
        url: "/api/gestiones?responsable=Persona Prueba02&calidad=Persona Prueba04",
        headers: await cabecerasCalidad(),
      });
      expect(lista.json().total).toBe(1);
    } finally {
      await restringida.close();
      await retirarRol();
    }
  });

  it("devuelve la última edición publicada y las fechas de cierre [GR-021/columnas-del-listado]", async () => {
    const res = await app.inject({ url: "/api/gestiones", headers: await cabecerasCalidad() });
    const [uno, dos] = res.json().gestiones;
    expect(uno.edicionActual).toBe(3);
    expect(uno.ultimaPublicada).toEqual({ edicion: 2, fecha: "2026-10-30" });
    expect(dos).toMatchObject({
      ultimaPublicada: null,
      fechaPrevistaCierre: "2026-10-31",
      fechaCierre: "2026-10-15",
      responsableCalidad: "Persona Prueba04",
    });
  });
});
