import { createLogger } from "@dys/registro";
import type { FastifyInstance } from "fastify";
import { sql } from "kysely";
import { afterEach, beforeEach, expect, it } from "vitest";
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

type Escritura = {
  metodo: "POST" | "PATCH" | "DELETE";
  url: string;
  cuerpo?: Record<string, unknown>;
  tecnico?: true;
  cambios?: Record<string, unknown>;
};

async function escribir({ metodo, url, cuerpo, tecnico, cambios }: Escritura) {
  const persona = tecnico ? tecnico1 : calidad1;
  const pase = await firmarPase(
    claves,
    tecnico ? { EsUsuarioTecnico: true } : { EsUsuarioCalidad: true },
    { sub: String(persona.id), nombre: persona.nombre, ...cambios },
  );
  const res = await app.inject({
    method: metodo,
    url,
    headers: {
      [CABECERA_PASE]: pase,
      "sec-fetch-site": "same-origin",
      "x-confirmar-actuar": "1",
    },
    ...(cuerpo && { payload: cuerpo }),
  });
  expect(res.statusCode, `${metodo} ${url}: ${res.body}`).toBeLessThan(300);
  return res.json();
}

const autores = async () =>
  (
    await sql<{ usuarioultimocambio: string }>`
      SELECT DISTINCT usuarioultimocambio FROM gestion_riesgos_legacy.tbproyectosediciones
      WHERE usuarioultimocambio IS NOT NULL`.execute(bd.db)
  ).rows.map((f) => f.usuarioultimocambio);
const olvidarAutores = () =>
  sql`UPDATE gestion_riesgos_legacy.tbproyectosediciones SET usuarioultimocambio = NULL`.execute(
    bd.db,
  );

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
const OFERTA = {
  descripcion: "Retraso en el suministro",
  causaRaiz: "Fabricante único",
  fechaDetectado: "2026-12-20",
  trasladar: "Sí",
  codRiesgoBiblioteca: "BIB-001",
};
const EDICION = {
  elaborado: tecnico1.nombre,
  revisado: calidad1.nombre,
  aprobado: calidad2.nombre,
  fechaMaxProximaPublicacion: "2027-03-01",
  entregadoACliente: false,
  comentarios: "",
};

it("guarda el usuario de red como autor en todas las escrituras y muestra su nombre", async () => {
  const comprobar = async (escritura: Escritura, autor = calidad1.usuariored) => {
    await olvidarAutores();
    const res = await escribir(escritura);
    expect(await autores(), `${escritura.metodo} ${escritura.url}`).toEqual([autor]);
    return res;
  };

  const { idProyecto } = await comprobar({
    metodo: "POST",
    url: "/api/gestiones",
    cuerpo: GESTION,
  });
  const gestion = `/api/gestiones/${idProyecto}`;
  await comprobar({ metodo: "PATCH", url: gestion, cuerpo: { ...GESTION, cliente: "Otro" } });
  const { idRiesgoExt } = await comprobar({
    metodo: "POST",
    url: `${gestion}/riesgos-oferta`,
    cuerpo: OFERTA,
  });
  const { rows } = await sql<{ usuarioregistra: string }>`
    SELECT usuarioregistra FROM gestion_riesgos_legacy.tbriesgosaintegrar
    WHERE idriesgoext = ${idRiesgoExt}`.execute(bd.db);
  expect(rows).toEqual([{ usuarioregistra: calidad1.usuariored }]);
  const oferta = `${gestion}/riesgos-oferta/${idRiesgoExt}`;
  await comprobar({ metodo: "PATCH", url: oferta, cuerpo: { ...OFERTA, causaRaiz: "Otra" } });
  await comprobar({ metodo: "DELETE", url: oferta });

  const { rows: ediciones } = await sql<{ idedicion: number }>`
    SELECT idedicion FROM gestion_riesgos_legacy.tbproyectosediciones
    WHERE idproyecto = 1 AND fechapublicacion IS NULL`.execute(bd.db);
  const activa = `/api/gestiones/1/ediciones/${ediciones[0]?.idedicion}`;
  await comprobar({ metodo: "PATCH", url: activa, cuerpo: EDICION });
  await comprobar(
    {
      metodo: "PATCH",
      url: `${activa}/ultima-publicacion`,
      cuerpo: { propuestaEsUltimaEdicion: true },
      tecnico: true,
    },
    tecnico1.usuariored,
  );
  // Acting as another person stores that person, like the legacy after "Entrar como".
  await comprobar(
    {
      metodo: "PATCH",
      url: activa,
      cuerpo: EDICION,
      tecnico: true,
      cambios: {
        suplantacion: {
          actor_id_lanzadera: "9",
          actor_nombre: "Persona Prueba09",
          modo: "actuar",
        },
      },
    },
    tecnico1.usuariored,
  );

  const pase = await firmarPase(claves, { EsUsuarioCalidad: true }, { sub: String(calidad1.id) });
  const consultar = async (url: string) =>
    (await app.inject({ url, headers: { [CABECERA_PASE]: pase } })).json();
  const autorVisible = async () => [
    (await consultar("/api/gestiones/1/arbol")).edicion.usuarioUltimoCambio,
    (await consultar("/api/gestiones?q=EXP-PRUEBA-01")).gestiones[0].usuarioUltimoCambio,
  ];
  expect(await autorVisible()).toEqual([tecnico1.nombre, tecnico1.nombre]);
  // Rows saved by earlier versions hold the name itself.
  await sql`UPDATE gestion_riesgos_legacy.tbproyectosediciones SET usuarioultimocambio = 'Persona Prueba77'`.execute(
    bd.db,
  );
  expect(await autorVisible()).toEqual(["Persona Prueba77", "Persona Prueba77"]);

  await comprobar({ metodo: "DELETE", url: activa });
  // Deleting the last edition leaves the previous one open again.
  const { rows: publicadas } = await sql<{ idedicion: number }>`
    UPDATE gestion_riesgos_legacy.tbproyectosediciones SET fechapublicacion = '2026-12-28'
    WHERE idproyecto = 1 RETURNING idedicion`.execute(bd.db);
  await comprobar({
    metodo: "POST",
    url: `/api/gestiones/1/ediciones/${publicadas[0]?.idedicion}/reabrir`,
  });
});
