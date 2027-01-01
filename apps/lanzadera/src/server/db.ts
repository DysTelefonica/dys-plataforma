import { createKyselyLogHandler, type StructuredLogger } from "@dys/registro";
import { type Generated, Kysely, PostgresDialect } from "kysely";
import pg from "pg";

export const SCHEMA = "lanzadera";

export type UsuariosTable = {
  id: Generated<number>;
  email: string;
  nombre: string;
  cargo: string;
  password_hash: string;
  fallos_login: Generated<number>;
  bloqueado_hasta: Date | null;
  contrasena_desde: Generated<Date>;
};

export type AplicacionesTable = {
  id: Generated<number>;
  clave: string;
  nombre: string;
  descripcion: string;
};

export type SesionesTable = {
  /** Hash SHA-256 del identificador opaco que viaja firmado en la cookie. */
  id: string;
  usuario_id: number;
  /** Mientras dura una suplantación: la persona vista. */
  sujeto_id: number | null;
  /** La suplantación en curso de esta sesión, si la hay. */
  suplantacion_id: number | null;
  creada_en: Generated<Date>;
  /** Fin de la duración máxima: la actividad no lo mueve. */
  expira_en: Date;
  /** Última actividad de la persona, con unos minutos de margen. */
  ultima_actividad: Generated<Date>;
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

export type EnlacesAccesoTable = {
  id: Generated<number>;
  usuario_id: number;
  /** Quién lo creó; `null` si vino de una orden en el servidor. */
  creado_por: number | null;
  /** SHA-256 del token; el token en claro no se guarda. */
  token_hash: string;
  creado_en: Date;
  expira_en: Date;
  usado_en: Date | null;
  cancelado_en: Date | null;
};

export type AuditoriaAdministracionTable = {
  id: Generated<number>;
  momento: Date;
  /** `null` cuando el cambio viene de una orden en el servidor. */
  actor_id: number | null;
  accion:
    | "administrador_registrado"
    | "persona_registrada"
    | "enlace_creado"
    | "enlace_usado"
    | "permisos_cambiados"
    | "contrasena_cambiada"
    | "persona_datos_cambiados"
    | "administrador_concedido"
    | "administrador_retirado"
    | "persona_activada"
    | "persona_desactivada"
    | "token_creado"
    | "token_retirado"
    | "confirmacion_creada"
    | "confirmacion_confirmada"
    | "confirmacion_rechazada";
  sujeto_id: number;
  /** Nunca correos, nombres, tokens ni hashes. */
  detalle: Record<string, unknown>;
};

export type EntradasAplicacionTable = {
  id: Generated<number>;
  momento: Date;
  sesion_id: string;
  /** Clave de la aplicación. */
  aplicacion: string;
  actor_id: number;
  sujeto_id: number | null;
  suplantacion_id: number | null;
  resultado: "entrada" | "sin_acceso" | "solo_lectura" | "suplantacion_terminada";
};

export type AccesosSesionTable = {
  id: Generated<number>;
  momento: Date;
  evento: "entrada" | "rechazo" | "salida" | "caducidad";
  motivo: "contrasena" | "bloqueo" | "no_activa" | "desconocida" | null;
  usuario_id: number | null;
  sesion_id: string | null;
  ip: string | null;
};

export type TokensPersonalesTable = {
  id: Generated<number>;
  usuario_id: number;
  nombre: string;
  /** SHA-256 del valor; el valor en claro no se guarda. */
  huella: string;
  /** Los 4 primeros caracteres tras `dys_`. */
  principio: string;
  /** La lista exacta del día de su creación. */
  ambitos: string[];
  creado_en: Date;
  caduca_en: Date;
  retirado_en: Date | null;
  /** `null` si se retiró solo, al cambiar la contraseña con un enlace. */
  retirado_por: number | null;
  ultimo_uso: Date | null;
  ultimo_uso_ip: string | null;
};

export type ConfirmacionesPendientesTable = {
  id: Generated<number>;
  usuario_id: number;
  token_id: number;
  token_nombre: string;
  orden:
    | "alta-persona"
    | "editar-datos-persona"
    | "cambiar-permisos-persona"
    | "quitar-permisos-persona";
  sujeto_id: number | null;
  datos: Record<string, unknown>;
  texto: string;
  estado: Generated<"pendiente" | "confirmada" | "rechazada" | "caducada" | "obsoleta">;
  creado_en: Date;
  caduca_en: Date;
  resuelto_en: Date | null;
};

export type AuditoriaResultadosTable = {
  id: Generated<number>;
  auditoria_id: number;
  momento: Date;
  /** Código de estado HTTP de la respuesta; `null` en un evento intermedio. */
  resultado: number | null;
  detalle: Record<string, unknown>;
};

export type Database = {
  usuarios: UsuariosTable;
  aplicaciones: AplicacionesTable;
  sesiones: SesionesTable;
  suplantaciones: SuplantacionesTable;
  auditoria: AuditoriaTable;
  avisos_usuario: AvisosUsuarioTable;
  enlaces_acceso: EnlacesAccesoTable;
  auditoria_administracion: AuditoriaAdministracionTable;
  entradas_aplicacion: EntradasAplicacionTable;
  accesos_sesion: AccesosSesionTable;
  tokens_personales: TokensPersonalesTable;
  confirmaciones_pendientes: ConfirmacionesPendientesTable;
  auditoria_resultados: AuditoriaResultadosTable;
  auditoria_aplicaciones: AuditoriaAplicacionesTable;
  auditoria_personas_access: AuditoriaPersonasAccessTable;
};

export type AuditoriaPersonasAccessTable = {
  id: Generated<number>;
  momento: Date;
  actor_id: number;
  accion: "persona_activada";
  /** El `id` de la fila de Access, no el de una cuenta de la web. */
  id_access: number;
  /** Nunca correos ni nombres. */
  detalle: Record<string, unknown>;
};

export type AuditoriaAplicacionesTable = {
  id: Generated<number>;
  momento: Date;
  actor_id: number;
  accion: "aplicacion_datos_cambiados";
  idaplicacion: number;
  /** Por cada columna cambiada, su valor anterior y el nuevo. */
  detalle: Record<string, { anterior: string | null; nuevo: string | null }>;
};

export type CreateDbOptions = {
  /** Con registro, las consultas fallidas o lentas y los errores del pool salen por él; sin él, no se registra nada. */
  logger?: StructuredLogger;
};

/** Conexión con el esquema `lanzadera` como esquema por defecto de todas las consultas. */
export function createDb(databaseUrl: string, options: CreateDbOptions = {}): Kysely<Database> {
  const pool = new pg.Pool({ connectionString: databaseUrl });
  const { logger } = options;
  if (logger) {
    pool.on("error", (err) => {
      logger.error("dependency.pool_error", "Unexpected idle PostgreSQL pool error", err, {
        category: "dependency",
        dependency: { type: "database", target: "postgresql", operation: "pool" },
      });
    });
  }
  // El pool solo atiende a las conexiones libres: sin esto, perder una en uso tiraría el servidor. Lo que se estuviera
  // haciendo con ella falla por su cuenta.
  pool.on("connect", (cliente) => {
    cliente.on("error", (err) => {
      const { code } = err as { code?: string };
      if (code === "57P01") return;
      logger?.warn("dependency.connection_closed", "PostgreSQL connection lost", {
        category: "dependency",
        dependency: { type: "database", target: "postgresql", operation: "connection" },
        details: { code },
      });
    });
  });
  return new Kysely<Database>({
    dialect: new PostgresDialect({ pool }),
    ...(logger ? { log: createKyselyLogHandler(logger) } : {}),
  }).withSchema(SCHEMA);
}
