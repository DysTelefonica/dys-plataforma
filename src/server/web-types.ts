import type { Generated } from "kysely";
import type { Perfil } from "../shared/perfil.js";

/** Tablas del esquema `expedientes`: lo que añade la web, sin tocar `expedientes_legacy`. */
export type UsuariosTable = {
  id: Generated<number>;
  email: string;
  nombre: string;
  cargo: string;
  perfil: Perfil;
  es_admin: Generated<boolean>;
  password_hash: string;
  fallos_login: Generated<number>;
  bloqueado_hasta: Date | null;
};

export type SesionesTable = {
  /** Hash SHA-256 del identificador opaco que viaja firmado en la cookie. */
  id: string;
  usuario_id: number;
  creada_en: Generated<Date>;
  expira_en: Date;
};

export type WebTables = {
  "expedientes.usuarios": UsuariosTable;
  "expedientes.sesiones": SesionesTable;
};
