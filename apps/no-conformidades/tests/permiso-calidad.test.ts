import Fastify from "fastify";
import type { Kysely } from "kysely";
import { expect, it } from "vitest";
import { registrarAccionesProyecto } from "../src/server/acciones-proyecto.js";
import { registrarAltaProyecto } from "../src/server/alta-proyecto.js";
import { registrarAuditorias } from "../src/server/auditorias.js";
import { registrarBorradoAccionesProyecto } from "../src/server/borrado-acciones-proyecto.js";
import { registrarControlEficacia } from "../src/server/control-eficacia.js";
import type { Database } from "../src/server/db.js";
import { registrarEscrituraDocumentos } from "../src/server/documentos-proyecto.js";
import { registrarEdicionAuditoria } from "../src/server/edicion-auditoria.js";
import { registrarEdicionProyecto } from "../src/server/edicion-proyecto.js";
import { registrarEscrituraNcAuditoria } from "../src/server/escritura-nc-auditoria.js";
import { registrarFichaProyecto } from "../src/server/ficha-proyecto.js";
import type { Identidad } from "../src/server/identidad.js";
import { registrarIndicadores } from "../src/server/indicadores.js";
import { registrarNotasBorradoProyecto } from "../src/server/notas-borrado-proyecto.js";
import { registrarSeguimiento } from "../src/server/seguimiento.js";
import { registrarTareasProyecto } from "../src/server/tareas-proyecto.js";
import { registrarTiposProyecto } from "../src/server/tipos-proyecto.js";
import { registrarVinculadaProyecto } from "../src/server/vinculada-proyecto.js";

const RUTAS = [
  "/api/nc-proyecto/1/historial",
  "/api/nc-proyecto/alta/opciones",
  "/api/nc-proyecto/1/edicion",
  "PUT /api/nc-proyecto/1/control-eficacia",
  "/api/nc-proyecto/1/vinculadas",
  "POST /api/nc-proyecto/1/acciones",
  "PUT /api/nc-proyecto/1/acciones/1",
  "/api/nc-proyecto/1/acciones/1/edicion",
  "POST /api/nc-proyecto/1/acciones/1/tareas",
  "PUT /api/nc-proyecto/1/tareas/1",
  "/api/nc-proyecto/1/tareas/1/edicion",
  "POST /api/nc-proyecto/1/documentos",
  "POST /api/nc-proyecto/1/tareas/1/documentos",
  "PUT /api/nc-proyecto/1/documentos/1",
  "DELETE /api/nc-proyecto/1/documentos/1",
  "DELETE /api/nc-proyecto/1/acciones/1",
  "DELETE /api/nc-proyecto/1/tareas/1",
  "/api/nc-proyecto/1/vinculada",
  "POST /api/nc-proyecto/1/vinculada",
  "/api/expedientes",
  "/api/auditorias",
  "POST /api/auditorias",
  "PUT /api/auditorias/1",
  "DELETE /api/auditorias/1",
  "POST /api/auditorias/1/documentos",
  "PUT /api/auditorias/1/documentos/1",
  "DELETE /api/auditorias/1/documentos/1",
  "/api/nc-auditoria",
  "/api/nc-auditoria/opciones",
  "/api/nc-auditoria/1",
  "/api/nc-auditoria/1/historial",
  "/api/nc-auditoria/acciones/1/historial",
  "/api/nc-auditoria/tareas/1/historial",
  "/api/nc-auditoria/documentos/1",
  "/api/nc-auditoria/alta/opciones",
  "/api/nc-auditoria/1/edicion",
  "POST /api/auditorias/1/nc",
  "PUT /api/nc-auditoria/1",
  "PUT /api/nc-auditoria/1/control-eficacia",
  "PUT /api/nc-auditoria/1/nota",
  "DELETE /api/nc-auditoria/1/nota",
  "POST /api/nc-auditoria/1/borrado",
  "DELETE /api/nc-auditoria/1/borrado",
  "POST /api/nc-auditoria/1/acciones",
  "PUT /api/nc-auditoria/1/acciones/1",
  "/api/nc-auditoria/1/acciones/1/edicion",
  "POST /api/nc-auditoria/1/acciones/1/tareas",
  "PUT /api/nc-auditoria/1/tareas/1",
  "/api/nc-auditoria/1/tareas/1/edicion",
  "POST /api/nc-auditoria/1/documentos",
  "POST /api/nc-auditoria/1/tareas/1/documentos",
  "DELETE /api/nc-auditoria/1/acciones/1",
  "DELETE /api/nc-auditoria/1/tareas/1",
  "PUT /api/nc-auditoria/1/documentos/1",
  "DELETE /api/nc-auditoria/1/documentos/1",
  "/api/seguimiento/auditoria/tareas",
  "/api/seguimiento/auditoria/revision",
  "/api/seguimiento/auditoria/inicial",
  "/api/tipos",
  "POST /api/tipos",
  "PUT /api/tipos/1",
  "DELETE /api/tipos/1",
  "/api/indicadores",
  "/api/indicadores/REPLAN/excel",
];

/** Las rutas solas, sin el control de acceso que va delante: aquí se ve si el permiso se sostiene por sí mismo. */
async function pedir(ruta: string, identidad?: object) {
  const [url = "", method = "GET"] = ruta.split(" ").toReversed();
  const app = Fastify();
  app.addHook("onRequest", async (request) => {
    if (identidad) request.identidad = identidad as Identidad;
  });
  // Quien no puede ver algo no llega a consultar nada.
  let tocada = false;
  const db = new Proxy(
    {},
    {
      get: () => {
        tocada = true;
      },
    },
  );
  registrarFichaProyecto(app, db as Kysely<Database>);
  registrarAltaProyecto(app, db as Kysely<Database>);
  registrarVinculadaProyecto(app, db as Kysely<Database>);
  registrarEdicionProyecto(app, db as Kysely<Database>);
  registrarControlEficacia(app, db as Kysely<Database>);
  registrarNotasBorradoProyecto(app, db as Kysely<Database>);
  registrarAccionesProyecto(app, db as Kysely<Database>);
  registrarTareasProyecto(app, db as Kysely<Database>);
  registrarEscrituraDocumentos(app, db as Kysely<Database>, undefined);
  registrarBorradoAccionesProyecto(app, db as Kysely<Database>);
  registrarAuditorias(app, db as Kysely<Database>, "/no-existe");
  registrarEscrituraNcAuditoria(app, db as Kysely<Database>);
  registrarEdicionAuditoria(app, db as Kysely<Database>, undefined);
  registrarSeguimiento(app, db as Kysely<Database>);
  registrarTiposProyecto(app, db as Kysely<Database>);
  registrarIndicadores(app, db as Kysely<Database>);
  const { statusCode } = await app.inject({
    method: method as "GET" | "POST" | "PUT" | "DELETE",
    url,
  });
  await app.close();
  expect(tocada).toBe(false);
  return statusCode;
}

it.each(RUTAS)(
  "%s: sin identidad falla, y con un papel que no es de la lista responde 403",
  async (url) => {
    expect(await pedir(url)).toBe(500);
    expect(await pedir(url, { rol: "tecnico" })).toBe(403);
    expect(await pedir(url, { rol: "otro" })).toBe(403);
    expect(await pedir(url, {})).toBe(403);
  },
);
