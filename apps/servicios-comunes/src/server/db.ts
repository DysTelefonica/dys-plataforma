import type { StructuredLogger } from "@dys/registro";
import { type ColumnType, type Generated, Kysely, PostgresDialect } from "kysely";
import pg from "pg";
import type { Decision } from "../shared/catalogo.js";
import type { EstadoConfirmacion, OrdenConfirmacion } from "../shared/confirmaciones.js";
import type { Alcance } from "../shared/maquinas.js";
import type { Columna, TipoMovimiento, TipoPantallazo, TipoVinculo } from "../shared/tablero.js";

type Marca = ColumnType<Date, Date, Date>;

export type TareasTable = {
  id: Generated<number>;
  aplicacion: string;
  titulo: string;
  descripcion: string;
  autor: string;
  /** La cuenta de quien la dio de alta; vacía en las anteriores a la regla y en las de un cliente máquina. Nunca sale al navegador. */
  autor_id: ColumnType<string | null, string | null | undefined, string | null>;
  /** De 1 a 10 nombres, en el orden en que se escribieron. */
  solicitantes: string[];
  /** De 0 a 10 nombres. */
  resolutores: ColumnType<string[], string[] | undefined, string[]>;
  pantalla: string;
  columna: Columna;
  fecha_prevista: ColumnType<string | null, string | null | undefined, string | null>;
  fecha_realizacion: ColumnType<string | null, string | null | undefined, string | null>;
  creada_en: Marca;
  actualizada_en: Marca;
};

export type RondasTable = {
  tarea_id: number;
  numero: number;
  version_desplegada: ColumnType<string | null, string | null | undefined, string | null>;
  ficha_resultado: ColumnType<
    "aprobada" | "rechazada" | null,
    "aprobada" | "rechazada" | null | undefined,
    "aprobada" | "rechazada" | null
  >;
  ficha_probado: ColumnType<string | null, string | null | undefined, string | null>;
  ficha_mal: ColumnType<string | null, string | null | undefined, string | null>;
  ficha_version: ColumnType<string | null, string | null | undefined, string | null>;
  ficha_autor: ColumnType<string | null, string | null | undefined, string | null>;
  ficha_en: ColumnType<Date | null, Date | null | undefined, Date | null>;
  cerrada_en: ColumnType<Date | null, Date | null | undefined, Date | null>;
  cerrada_motivo: ColumnType<string | null, string | null | undefined, string | null>;
};

export type VinculosTable = {
  id: Generated<number>;
  tarea_id: number;
  ronda: number;
  tipo: TipoVinculo;
  repositorio: string;
  numero: number;
  autor: string;
  creado_en: Marca;
  motivo_tarde: ColumnType<string | null, string | null | undefined, never>;
  commit: ColumnType<string | null, string | null | undefined, string | null>;
  fecha_union: ColumnType<Date | null, Date | null | undefined, Date | null>;
};

export type MovimientosTable = {
  id: Generated<number>;
  tarea_id: number;
  momento: Marca;
  autor: string;
  actor: string | null;
  /** El token personal con el que lo hizo la persona: su número y su nombre; vacíos si no fue con un token. */
  token_id: number | null;
  token_nombre: string | null;
  tipo: TipoMovimiento;
  de: Columna | null;
  a: Columna | null;
  ronda: number | null;
  texto: string;
};

export type PantallazosTable = {
  id: Generated<number>;
  tarea_id: number;
  ronda: number | null;
  tipo: TipoPantallazo;
  bytes: number;
  clave: string;
  autor: string;
  subido_en: Marca;
  retirado_en: ColumnType<Date | null, Date | null | undefined, Date | null>;
};

export type ClientesTable = {
  client_id: string;
  nombre: string;
  secreto_hash: string;
  alcances: Alcance[];
  autorizado_por: string | null;
  version_secreto: Generated<number>;
  creado_en: Marca;
  secreto_caduca_en: Marca;
  revocado_en: ColumnType<Date | null, Date | null | undefined, Date | null>;
};

export type ClientesMovimientosTable = {
  id: Generated<number>;
  client_id: string;
  tipo: "alta" | "rotar" | "revocar";
  alcances: Alcance[];
  autorizado_por: string | null;
  version_secreto: number;
  hecho_en: Marca;
};

export type CatalogoParticipantesTable = {
  aplicacion: string;
  usuario_id: string;
  nombre: string;
  terminado_en: ColumnType<Date | null, Date | null | undefined, Date | null>;
  terminado_version: ColumnType<string | null, string | null | undefined, string | null>;
};

export type CatalogoRespuestasTable = {
  aplicacion: string;
  usuario_id: string;
  funcion_id: string;
  decision: Decision | null;
  comentario: string;
  version: string;
  actualizada_en: Marca;
};

/** Lo que decía una respuesta antes de dejarla en blanco o de cambiarla: solo se añaden filas. */
export type CatalogoRespuestasQuitadasTable = {
  id: Generated<number>;
  aplicacion: string;
  usuario_id: string;
  funcion_id: string;
  decision: Decision | null;
  comentario: string;
  version: string;
  respondida_en: Marca;
  quitada_en: Marca;
};

export type CatalogoSuplantacionesTable = {
  id: Generated<number>;
  aplicacion: string;
  usuario_id: string;
  actor_id: string;
  actor_nombre: string;
  accion: "responder" | "terminar";
  funcion_id: string | null;
  hecho_en: Marca;
};

export type ConfirmacionesPendientesTable = {
  id: Generated<number>;
  usuario_id: string;
  token_id: number;
  token_nombre: string;
  orden: OrdenConfirmacion;
  tarea_id: number;
  datos: ColumnType<unknown, string, string>;
  texto: string;
  estado: ColumnType<EstadoConfirmacion, EstadoConfirmacion | undefined, EstadoConfirmacion>;
  creado_en: Marca;
  caduca_en: Marca;
  resuelto_en: ColumnType<Date | null, Date | null | undefined, Date | null>;
};

/** Solo el esquema `desarrollo`; sus tablas de migraciones no se consultan desde aquí. */
export type Database = {
  "desarrollo.tareas": TareasTable;
  "desarrollo.rondas": RondasTable;
  "desarrollo.vinculos": VinculosTable;
  "desarrollo.movimientos": MovimientosTable;
  "desarrollo.pantallazos": PantallazosTable;
  "desarrollo.clientes": ClientesTable;
  "desarrollo.clientes_movimientos": ClientesMovimientosTable;
  "desarrollo.catalogo_participantes": CatalogoParticipantesTable;
  "desarrollo.catalogo_respuestas": CatalogoRespuestasTable;
  "desarrollo.catalogo_respuestas_quitadas": CatalogoRespuestasQuitadasTable;
  "desarrollo.catalogo_suplantaciones": CatalogoSuplantacionesTable;
  "desarrollo.confirmaciones_pendientes": ConfirmacionesPendientesTable;
};

export function createDb(databaseUrl: string, logger?: StructuredLogger): Kysely<Database> {
  const pool = new pg.Pool({ connectionString: databaseUrl });
  pool.on("error", (err) => {
    // 57P01: el servidor cerró la conexión al apagarse; no es un fallo de la aplicación.
    if ((err as { code?: string }).code === "57P01") return;
    // Las órdenes de consola no llevan logger: basta el código, porque el mensaje puede llevar datos.
    if (!logger) {
      console.error("Unexpected idle PostgreSQL pool error", (err as { code?: string }).code ?? "");
      return;
    }
    logger.error("dependency.pool_error", "Unexpected idle PostgreSQL pool error", err, {
      category: "dependency",
      dependency: { type: "database", target: "postgresql", operation: "pool" },
    });
  });
  // El pool solo atiende a las conexiones libres: sin esto, perder una en uso tiraría el servidor. Lo que se estuviera
  // haciendo con ella falla por su cuenta.
  pool.on("connect", (cliente) => {
    cliente.on("error", (err) => {
      const { code } = err as { code?: string };
      if (code === "57P01") return;
      if (!logger) {
        console.error("PostgreSQL connection lost", code ?? "");
        return;
      }
      logger.warn("dependency.connection_closed", "PostgreSQL connection lost", {
        category: "dependency",
        dependency: { type: "database", target: "postgresql", operation: "connection" },
        details: { code },
      });
    });
  });
  return new Kysely<Database>({ dialect: new PostgresDialect({ pool }) });
}
