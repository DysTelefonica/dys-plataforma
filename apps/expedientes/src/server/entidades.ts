import type { FastifyInstance } from "fastify";
import { type Kysely, type SqlBool, sql } from "kysely";
import {
  type ClaveEntidad,
  claveEntidadSchema,
  consultaEntidadSchema,
  type FilaEntidad,
  type ListaEntidad,
} from "../shared/entidades.js";
import { esTramitador } from "../shared/perfil.js";
import { contiene } from "./busqueda.js";
import type { Database } from "./db.js";
import { errorDeConsulta, plegar } from "./expedientes.js";

const SOLO_TRAMITADORES = "Solo las personas tramitadoras pueden consultar las entidades.";

/** Tabla, id y nombre de cada catálogo: la lista blanca que llega al SQL; nada sale del cliente. */
export const TABLAS: Record<ClaveEntidad, { tabla: string; id: string; nombre: string }> = {
  comerciales: { tabla: "tbcomerciales", id: "idcomercial", nombre: "comercial" },
  cpv: { tabla: "tbcpv", id: "idcpv", nombre: "cpv" },
  ejercitos: { tabla: "tbejercitos", id: "idejercito", nombre: "ejercito" },
  empresas: { tabla: "tbsuministradores", id: "idsuministrador", nombre: "nombre" },
  lugares: { tabla: "tblugaresejecucion", id: "idlugarejecucion", nombre: "lugarejecucion" },
  oficinas: { tabla: "tboficinasprograma", id: "idoficinaprograma", nombre: "oficinaprograma" },
  organos: {
    tabla: "tborganoscontratacion",
    id: "idorganocontratacion",
    nombre: "organocontratacion",
  },
  pecal: { tabla: "tbpecal", id: "idpecal", nombre: "pecal" },
  racs: { tabla: "tbracs", id: "idrac", nombre: "rac" },
  grados: {
    tabla: "tbgradosclasificacion",
    id: "idgradoclasificacion",
    nombre: "gradoclasificacion",
  },
};

/**
 * Gestor de entidades (legacy `Form0BDGestorEntidades`): consulta y búsqueda en solo lectura.
 * Como en el legacy (`EsAdministrador`), solo para quien tiene el permiso de tramitador.
 */
export function registrarEntidades(app: FastifyInstance, db: Kysely<Database>) {
  app.get<{ Params: { clave: string } }>("/api/entidades/:clave", async (request, reply) => {
    const identidad = request.identidad;
    if (!identidad || !esTramitador(identidad.perfil)) {
      return reply.code(403).send({ error: SOLO_TRAMITADORES });
    }
    const clave = claveEntidadSchema.safeParse(request.params.clave);
    if (!clave.success) return reply.code(404).send({ error: "Catálogo desconocido." });
    const consulta = consultaEntidadSchema.safeParse(request.query);
    if (!consulta.success) {
      return reply.code(400).send({ error: errorDeConsulta(consulta.error) });
    }

    const t = TABLAS[clave.data];
    const nombre = sql.ref(`t.${t.nombre}`);
    const empresas = clave.data === "empresas";
    const q = consulta.data.q;
    const donde = q
      ? empresas
        ? sql<SqlBool>`${contiene(nombre, q)} OR ${contiene(sql.ref("t.cif"), q)}`
        : contiene(nombre, q)
      : sql<SqlBool>`true`;
    const extra = empresas
      ? sql`, t.cif, t.nemotecnico, t.direccion, t.cp, t.ciudad, t.tramitadorahps AS "tramitadoraHps"`
      : clave.data === "racs"
        ? sql`, t.correo`
        : sql``;

    const { rows } = await sql<FilaEntidad>`
      SELECT ${sql.ref(`t.${t.id}`)} AS id, ${nombre} AS nombre, t.descripcion ${extra}
      FROM ${sql.table(`expedientes_legacy.${t.tabla}`)} t
      WHERE ${donde}
      ORDER BY ${plegar(nombre)} NULLS LAST, 1`.execute(db);
    const respuesta: ListaEntidad = { clave: clave.data, filas: rows };
    return respuesta;
  });
}
