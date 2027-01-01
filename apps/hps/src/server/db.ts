import type { StructuredLogger } from "@dys/registro";
import { Kysely, PostgresDialect } from "kysely";
import pg from "pg";

/** Tables queried by the server; additional legacy tables are declared as queries are added. */
export type Database = {
  "hps.auditoria": {
    momento: Date;
    actor_id: number;
    sujeto_id: number;
    modo: "ver" | "actuar";
    metodo: string;
    ruta: string;
    correlacion: string;
  };
  "hpst_legacy.tbhps": {
    idusuario: number;
    tipohps: string;
    f_concesion: Date | null;
    f_caducidad: Date | null;
    grado: string | null;
    f_baja: Date | null;
    renovacion: string | null;
    f_solicitud: Date | null;
    especialidad: string | null;
  };
  "hpst_legacy.tbhpssubcontratas": {
    idsubcontrata: number;
    tipohps: string;
    f_concesion: Date | null;
    f_caducidad: Date | null;
    grado: string | null;
    f_baja: Date | null;
    renovacion: string | null;
    f_solicitud: Date | null;
    especialidad: string | null;
  };
  "hpst_legacy.tbusuarios": {
    id: number;
    dni: string;
    nombre: string;
    apellido_1: string;
    apellido_2: string;
    correo_e: string | null;
    idexpediente: number | null;
    idempresausuario: number | null;
    idempresahps: number | null;
    motivo_hps: string | null;
    f_curso: Date | null;
    cursoenvigor: string | null;
    requiere_curso: string | null;
    f_baja: Date | null;
    referenciabaja: string | null;
  };
  "hpst_legacy.tbusuarioshistoricos": {
    id: number;
    dni: string;
    nombre: string;
    apellido_1: string;
    apellido_2: string;
    correo_e: string | null;
    idexpediente: number | null;
    idempresausuario: number | null;
    motivo_hps: string | null;
    f_curso: Date | null;
    cursoenvigor: string | null;
    requiere_curso: string | null;
    referenciabaja: string | null;
  };
  "hpst_legacy.tbusuariossica": {
    id: string;
    idhps: number | null;
    nombre: string;
    apellido_1: string;
    apellido_2: string;
    correo_e: string | null;
    tramitacionexterna: string | null;
    observaciones: string | null;
  };
  "hpst_legacy.tbusuariossubcontratas": {
    idsubcontrata: number;
    dni: string;
    nombre: string;
    apellido1: string;
    apellido2: string;
    email: string | null;
    idexpediente: number | null;
    idempresausuario: number | null;
    motivo_hps: string | null;
    observaciones: string | null;
    fechacursotlf: Date | null;
    idusuariohps: number | null;
  };
  "hpst_legacy.tbobservaciones": {
    idobservacion: number;
    id: number;
    fecha: Date;
    observacion: string;
    tipo: string | null;
  };
  "expedientes_legacy.tbexpedientes": {
    idexpediente: number;
    nemotecnico: string;
    titulo: string | null;
    ambito: string | null;
    estado: string | null;
  };
  "expedientes_legacy.tbsuministradores": {
    idsuministrador: number;
    nombre: string;
    cif: string | null;
    tramitadorahps: string | null;
  };
};

/** The server uses `Database`; migrations that create schemas and tables use `unknown`. */
export function createDb<T = unknown>(databaseUrl: string, logger: StructuredLogger): Kysely<T> {
  const pool = new pg.Pool({ connectionString: databaseUrl });
  pool.on("error", (err) => {
    // 57P01: server closed an idle connection during shutdown; not an application error.
    if ((err as { code?: string }).code === "57P01") return;
    logger.error("dependency.pool_error", "Unexpected idle PostgreSQL pool error", err, {
      category: "dependency",
      dependency: { type: "database", target: "postgresql", operation: "pool" },
    });
  });
  // The pool only handles idle connections: without this, losing one in use would end the server. Whatever was using
  // it fails on its own.
  pool.on("connect", (client) => {
    client.on("error", (err) => {
      const { code } = err as { code?: string };
      if (code === "57P01") return;
      logger.warn("dependency.connection_closed", "PostgreSQL connection lost", {
        category: "dependency",
        dependency: { type: "database", target: "postgresql", operation: "connection" },
        details: { code },
      });
    });
  });
  return new Kysely<T>({ dialect: new PostgresDialect({ pool }) });
}
