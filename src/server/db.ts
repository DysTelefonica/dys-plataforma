import { type Generated, Kysely, PostgresDialect } from "kysely";
import pg from "pg";
import type { Perfil } from "../shared/perfil.js";

export const SCHEMA = "lanzadera";

export type UsuariosTable = {
  id: Generated<number>;
  email: string;
  nombre: string;
  cargo: string;
  es_admin: Generated<boolean>;
  password_hash: string;
  fallos_login: Generated<number>;
  bloqueado_hasta: Date | null;
};

export type AplicacionesTable = {
  id: Generated<number>;
  clave: string;
  nombre: string;
  descripcion: string;
};

export type AccesosTable = {
  usuario_id: number;
  aplicacion_id: number;
  perfil: Perfil;
};

export type SesionesTable = {
  /** Hash SHA-256 del identificador opaco que viaja firmado en la cookie. */
  id: string;
  usuario_id: number;
  /** Reservado para la suplantación (T3); todavía sin comportamiento. */
  sujeto_id: number | null;
  creada_en: Generated<Date>;
  expira_en: Date;
};

export type Database = {
  usuarios: UsuariosTable;
  aplicaciones: AplicacionesTable;
  accesos: AccesosTable;
  sesiones: SesionesTable;
};

/** Conexión con el esquema `lanzadera` como esquema por defecto de todas las consultas. */
export function createDb(databaseUrl: string): Kysely<Database> {
  return new Kysely<Database>({
    dialect: new PostgresDialect({ pool: new pg.Pool({ connectionString: databaseUrl }) }),
  }).withSchema(SCHEMA);
}
