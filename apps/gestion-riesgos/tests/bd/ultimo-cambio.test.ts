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
import { type BdTemporal, crearBd } from "./pg.js";

const logger = createLogger({ serviceName: "prueba", environment: "test", enabled: false });
const { calidad1, calidad2, tecnico1 } = REPARTO_PROPIO;

let bd: BdTemporal;
let claves: Claves;
let app: FastifyInstance;
let restringida: Awaited<ReturnType<typeof conectarConRolRestringido>>;

beforeEach(async () => {
  bd = await crearBd(true);
  await sembrar(bd.db, "2026-12-29", REPARTO_PROPIO);
  await sql`
    INSERT INTO expedientes_legacy.tbexpedientes (idexpediente, ordinale2e, codexp, titulo)
    VALUES (2, 1002, 'EXP-PRUEBA-02', 'Expediente sintético de prueba dos')`.execute(bd.db);
  await sql`
    INSERT INTO expedientes_legacy.tbexpedientesresponsables
      (idexpediente, idusuario, correosiempre, esjefeproyecto, espreventa)
    VALUES (2, ${tecnico1.id}, 'Sí', 'Sí', 'No')`.execute(bd.db);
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

type Metodo = "GET" | "POST" | "PATCH" | "DELETE";
type Opciones = { persona?: typeof calidad1; actuando?: boolean };

async function enviar(
  method: Metodo,
  url: string,
  payload?: Record<string, unknown>,
  { persona = calidad1, actuando = false }: Opciones = {},
) {
  const pase = await firmarPase(
    claves,
    persona === tecnico1 ? { EsUsuarioTecnico: true } : { EsUsuarioCalidad: true },
    {
      sub: String(persona.id),
      nombre: persona.nombre,
      ...(actuando && {
        suplantacion: {
          actor_id_lanzadera: "9",
          actor_nombre: "Persona Prueba09",
          modo: "actuar",
        },
      }),
    },
  );
  const headers = {
    [CABECERA_PASE]: pase,
    "sec-fetch-site": "same-origin",
    "x-confirmar-actuar": "1",
  };
  return app.inject({ method, url, headers, ...(payload && { payload }) });
}

async function pedir(...peticion: Parameters<typeof enviar>) {
  const res = await enviar(...peticion);
  expect(res.statusCode, `${peticion[0]} ${peticion[1]}: ${res.body}`).toBeLessThan(300);
  return res.json();
}

const GESTION = {
  idExpediente: 2,
  proyecto: "EXP-PRUEBA-02",
  nombreProyecto: "Proyecto Prueba Dos",
  juridica: "Jurídica Prueba A",
  cliente: "Cliente Prueba",
  codigoDocumento: "GR-EXP-PRUEBA-02",
  nombreUsuarioCalidad: calidad1.nombre,
  elaborado: tecnico1.nombre,
  revisado: calidad1.nombre,
  aprobado: calidad2.nombre,
  paraInformeAvisos: "Sí",
  enUte: "Sí",
  correoRac: "prueba-rac@empresa.test",
  fechaPrevistaCierre: "2027-08-01",
};
const TRASLADADO = {
  descripcion: "Retraso en el suministro",
  causaRaiz: "Fabricante único",
  fechaDetectado: "2026-12-20",
  trasladar: "Sí",
  codRiesgoBiblioteca: "BIB-001",
};
const NO_TRASLADADO = {
  ...TRASLADADO,
  trasladar: "No",
  motivoNoIntegrado: "Asumido en el contrato",
};

const EDICION = {
  elaborado: tecnico1.nombre,
  revisado: calidad1.nombre,
  aprobado: calidad2.nombre,
  fechaMaxProximaPublicacion: "2027-03-01",
};
const RIESGO = {
  descripcion: "Riesgo sintético de prueba",
  causaRaiz: "Causa de prueba",
  fechaDetectado: "2026-12-20",
  entidadDetecta: "Persona",
  detectadoPor: tecnico1.nombre,
  origen: "Ejecución",
  codRiesgoBiblioteca: "BIB-002",
  plazo: "Medio",
  coste: "Medio",
  calidad: "Medio",
  vulnerabilidad: "Medio",
  mitigacion: "Reducir",
};

const ANTERIOR = { fecha: "2026-01-02 03:04:05", usuario: "anterior" };
const FECHA_MAX = "2026-02-03";

type Fila = {
  idproyecto: number;
  fecha: string;
  usuario: string;
  max: string;
  maxProyecto: string;
};
const leerEdiciones = async () =>
  (
    await sql<Fila>`
      SELECT idproyecto, e.fechaultimocambio::text AS fecha, e.usuarioultimocambio AS usuario,
        e.fechamaxproximapublicacion::date::text AS max,
        p.fechamaxproximapublicacion::date::text AS "maxProyecto"
      FROM gestion_riesgos_legacy.tbproyectosediciones e
      JOIN gestion_riesgos_legacy.tbproyectos p USING (idproyecto) ORDER BY idedicion`.execute(
      bd.db,
    )
  ).rows;

/** Runs a write after setting known values on every edition, and returns what they hold then. */
async function trasEscribir(...peticion: Parameters<typeof pedir>) {
  await sql`
    UPDATE gestion_riesgos_legacy.tbproyectosediciones SET fechaultimocambio = ${ANTERIOR.fecha},
      usuarioultimocambio = ${ANTERIOR.usuario}, fechamaxproximapublicacion = ${FECHA_MAX}
  `.execute(bd.db);
  await sql`UPDATE gestion_riesgos_legacy.tbproyectos
    SET fechamaxproximapublicacion = ${FECHA_MAX}`.execute(bd.db);
  const respuesta = await pedir(...peticion);
  return { respuesta, ediciones: await leerEdiciones() };
}

async function esperarIntactas(...peticion: Parameters<typeof pedir>) {
  const { respuesta, ediciones } = await trasEscribir(...peticion);
  expect(ediciones.length).toBeGreaterThan(0);
  expect(ediciones, peticion.slice(0, 2).join(" ")).toMatchObject(ediciones.map(() => ANTERIOR));
  return { respuesta, ediciones };
}

/** A write on an offer risk that leaves both the last change and the next publication as they were. */
async function esperarSinMarca(...peticion: Parameters<typeof pedir>) {
  const { respuesta, ediciones } = await esperarIntactas(...peticion);
  const fechas = { max: FECHA_MAX, maxProyecto: FECHA_MAX };
  expect(ediciones).toMatchObject(ediciones.map(() => fechas));
  return respuesta;
}

/** A transferred risk stamps its edition and recalculates when the next one is due at the latest. */
async function esperarSellada(idProyecto: number, ...peticion: Parameters<typeof pedir>) {
  const { respuesta, ediciones } = await trasEscribir(...peticion);
  const { rows } = await sql<{ max: string }>`
    SELECT (fecharegistroinicial::date + 7)::text AS max
    FROM gestion_riesgos_legacy.tbproyectos WHERE idproyecto = ${idProyecto}`.execute(bd.db);
  const max = rows[0]?.max;
  const suyas = ediciones.filter((e) => e.idproyecto === idProyecto);
  expect(suyas).toMatchObject([{ usuario: calidad1.usuariored, max, maxProyecto: max }]);
  expect(suyas[0]?.fecha).not.toBe(ANTERIOR.fecha);
  const ajenas = ediciones.filter((e) => e.idproyecto !== idProyecto);
  expect(ajenas).toMatchObject(ajenas.map(() => ({ ...ANTERIOR, max: FECHA_MAX })));
  return respuesta;
}

const usuarioRegistra = async (idRiesgoExt: number) =>
  (
    await sql<{ usuarioregistra: string | null }>`
      SELECT usuarioregistra FROM gestion_riesgos_legacy.tbriesgosaintegrar
      WHERE idriesgoext = ${idRiesgoExt}`.execute(bd.db)
  ).rows[0]?.usuarioregistra;

describe("último cambio de la edición (BD)", () => {
  it("crear y editar una gestión no lo tocan", async () => {
    const { idProyecto } = await pedir("POST", "/api/gestiones", GESTION);
    expect((await leerEdiciones()).filter((e) => e.idproyecto === idProyecto)).toMatchObject([
      { fecha: null, usuario: null },
    ]);
    await esperarIntactas("PATCH", `/api/gestiones/${idProyecto}`, { ...GESTION, cliente: "Otro" });
  });

  it("editar, marcar, eliminar y reabrir una edición no lo tocan", async () => {
    const activa = "/api/gestiones/1/ediciones/2";
    await esperarIntactas("PATCH", activa, EDICION);
    const marca = { propuestaEsUltimaEdicion: true };
    await esperarIntactas("PATCH", `${activa}/ultima-publicacion`, marca, { persona: tecnico1 });
    await esperarIntactas("DELETE", activa);
    await sql`UPDATE gestion_riesgos_legacy.tbproyectosediciones
      SET fechapublicacion = '2026-12-28'`.execute(bd.db);
    await esperarIntactas("POST", "/api/gestiones/1/ediciones/1/reabrir");
  });

  it("un riesgo de oferta solo lo cambia si se traslada a la edición", async () => {
    const { idProyecto } = await pedir("POST", "/api/gestiones", GESTION);
    const ruta = `/api/gestiones/${idProyecto}/riesgos-oferta`;
    const { idRiesgoExt } = await esperarSinMarca("POST", ruta, NO_TRASLADADO);
    const oferta = `${ruta}/${idRiesgoExt}`;
    await esperarSinMarca("PATCH", oferta, { ...NO_TRASLADADO, causaRaiz: "Otra" });
    await esperarSellada(idProyecto, "PATCH", oferta, TRASLADADO);
    await esperarSellada(idProyecto, "PATCH", oferta, { ...TRASLADADO, causaRaiz: "Otra" });
    await esperarSinMarca("PATCH", oferta, NO_TRASLADADO);
    await esperarSinMarca("DELETE", oferta);

    const alta = await esperarSellada(idProyecto, "POST", ruta, TRASLADADO);
    await esperarSinMarca("DELETE", `${ruta}/${alta.idRiesgoExt}`);
  });

  it("el riesgo de oferta guarda el usuario de red, también con «Actuar como»", async () => {
    const { idProyecto } = await pedir("POST", "/api/gestiones", GESTION);
    const ruta = `/api/gestiones/${idProyecto}/riesgos-oferta`;
    const { idRiesgoExt } = await pedir("POST", ruta, NO_TRASLADADO);
    expect(await usuarioRegistra(idRiesgoExt)).toBe(calidad1.usuariored);

    const comoOtra = { persona: calidad2, actuando: true };
    await pedir("PATCH", `${ruta}/${idRiesgoExt}`, TRASLADADO, comoOtra);
    expect(await usuarioRegistra(idRiesgoExt)).toBe(calidad2.usuariored);
    expect((await leerEdiciones()).at(-1)?.usuario).toBe(calidad2.usuariored);

    const otro = { ...NO_TRASLADADO, causaRaiz: "Transporte" };
    const alta = await pedir("POST", ruta, otro, comoOtra);
    expect(await usuarioRegistra(alta.idRiesgoExt)).toBe(calidad2.usuariored);
  });

  describe("si la cuenta no tiene usuario de red", () => {
    let proyecto: string;
    let oferta: string;

    beforeEach(async () => {
      proyecto = `/api/gestiones/${(await pedir("POST", "/api/gestiones", GESTION)).idProyecto}`;
      const { idRiesgoExt } = await pedir("POST", `${proyecto}/riesgos-oferta`, NO_TRASLADADO);
      oferta = `${proyecto}/riesgos-oferta/${idRiesgoExt}`;
      await sql`UPDATE lanzadera_legacy.tbusuariosaplicaciones SET usuariored = ' '
        WHERE id = ${calidad1.id}`.execute(bd.db);
    });

    const datosGuardados = async () =>
      (
        await sql`
          SELECT t::text FROM gestion_riesgos_legacy.tbproyectos t
          UNION ALL SELECT t::text FROM gestion_riesgos_legacy.tbproyectosediciones t
          UNION ALL SELECT t::text FROM gestion_riesgos_legacy.tbriesgos t
          UNION ALL SELECT t::text FROM gestion_riesgos_legacy.tbriesgosaintegrar t
          ORDER BY 1`.execute(bd.db)
      ).rows;

    it.each<[string, Metodo, () => string, Record<string, unknown>]>([
      ["crear un riesgo", "POST", () => "/api/gestiones/1/riesgos", RIESGO],
      ["crear un riesgo de oferta", "POST", () => `${proyecto}/riesgos-oferta`, TRASLADADO],
      ["editar un riesgo de oferta", "PATCH", () => oferta, TRASLADADO],
    ])("%s se rechaza y no guarda nada", async (_caso, metodo, ruta, cuerpo) => {
      const antes = await datosGuardados();
      const res = await enviar(metodo, ruta(), cuerpo);
      expect([res.statusCode, res.json()]).toEqual([
        409,
        {
          error:
            "No se puede guardar: la cuenta con la que trabaja no tiene usuario de red. Pida a la administración de la Lanzadera que lo complete.",
        },
      ]);
      expect(await datosGuardados()).toEqual(antes);
    });

    it("lo que no guarda autor sigue funcionando", async () => {
      await pedir("DELETE", oferta);
      await pedir("PATCH", proyecto, GESTION);
      await pedir("PATCH", "/api/gestiones/1/ediciones/2", EDICION);
      await pedir("POST", "/api/gestiones", { ...GESTION, paraInformeAvisos: "No" });
    });
  });

  it.each([
    ["un usuario de red", tecnico1.usuariored.toUpperCase(), tecnico1.nombre],
    ["un nombre ya guardado", calidad2.nombre, calidad2.nombre],
    ["un usuario de red desconocido", "prueba99", "prueba99"],
    ["nada", null, null],
  ])("el árbol y el buscador muestran bien %s", async (_caso, guardado, visible) => {
    await sql`UPDATE gestion_riesgos_legacy.tbproyectosediciones
      SET usuarioultimocambio = ${guardado}`.execute(bd.db);
    const arbol = await pedir("GET", "/api/gestiones/1/arbol");
    const buscador = await pedir("GET", "/api/gestiones?q=EXP-PRUEBA-01");
    expect([arbol.edicion.usuarioUltimoCambio, buscador.gestiones[0].usuarioUltimoCambio]).toEqual([
      visible,
      visible,
    ]);
  });
});
