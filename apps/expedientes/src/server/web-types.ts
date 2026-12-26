import type { Generated } from "kysely";
import type { Decision } from "../shared/catalogo.js";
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
  /** `TbUsuariosAplicaciones.ID` de la persona en el legacy; en el provisional, un id sintético desde 900001. */
  id_lanzadera: number | null;
  /** `TbUsuariosAplicaciones.UsuarioRed`: la clave del legacy en sus tablas de configuración. */
  usuario_red: string | null;
};

export type SesionesTable = {
  /** Hash SHA-256 del identificador opaco que viaja firmado en la cookie. */
  id: string;
  usuario_id: number;
  /** La suplantación en curso de esta sesión, si la hay: el sujeto sale de ella. */
  suplantacion_id: number | null;
  creada_en: Generated<Date>;
  expira_en: Date;
};

export type SuplantacionesTable = {
  id: Generated<number>;
  actor_id: number;
  sujeto_id: number;
  motivo: string;
  inicio: Date;
  fin_previsto: Date;
  fin_real: Date | null;
  /** Momento en que se escaló a «Actuar como», con su segundo motivo. */
  modo_actuar_desde: Date | null;
  motivo_actuar: string | null;
  finalizada_por: "actor" | "caducada" | "revocada" | null;
};

export type AuditoriaTable = {
  id: Generated<number>;
  momento: Date;
  actor_id: number;
  sujeto_id: number | null;
  suplantacion_id: number | null;
  metodo: string;
  ruta: string;
  ip: string;
  /** Código de estado HTTP de la respuesta; `null` en los eventos del sistema (caducidad). */
  resultado: number | null;
  detalle: Record<string, unknown>;
};

export type AvisosUsuarioTable = {
  id: Generated<number>;
  usuario_id: number;
  momento: Date;
  texto: string;
  leido: Generated<boolean>;
};

export type CatalogoRespuestasTable = {
  usuario_id: number;
  funcion_id: string;
  decision: Decision | null;
  comentario: Generated<string>;
  /** Versión del catálogo de funciones con la que se respondió. */
  version: string;
  actualizada_en: Date;
};

/** Lo que decía una respuesta antes de quitarla o cambiarla: solo se añade. */
export type CatalogoRespuestasAnterioresTable = {
  id: Generated<number>;
  usuario_id: number;
  funcion_id: string;
  decision: Decision | null;
  comentario: string;
  version: string;
  respondida_en: Date;
  quitada_en: Date;
};

export type CatalogoCierresTable = {
  usuario_id: number;
  version: string;
  terminado_en: Date;
};

export type WebTables = {
  "expedientes.usuarios": UsuariosTable;
  "expedientes.sesiones": SesionesTable;
  "expedientes.suplantaciones": SuplantacionesTable;
  "expedientes.auditoria": AuditoriaTable;
  "expedientes.avisos_usuario": AvisosUsuarioTable;
  "expedientes.catalogo_respuestas": CatalogoRespuestasTable;
  "expedientes.catalogo_respuestas_anteriores": CatalogoRespuestasAnterioresTable;
  "expedientes.catalogo_cierres": CatalogoCierresTable;
};
