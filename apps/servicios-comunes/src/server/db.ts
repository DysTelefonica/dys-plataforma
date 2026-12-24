import { type ColumnType, type Generated, Kysely, PostgresDialect } from "kysely";
import pg from "pg";
import type { Columna, TipoMovimiento, TipoPantallazo, TipoVinculo } from "../shared/tablero.js";

type Marca = ColumnType<Date, Date, Date>;

export type TareasTable = {
  id: Generated<number>;
  aplicacion: string;
  titulo: string;
  descripcion: string;
  autor: string;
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
};

export type MovimientosTable = {
  id: Generated<number>;
  tarea_id: number;
  momento: Marca;
  autor: string;
  actor: string | null;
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
};

/** Solo el esquema `desarrollo`; sus tablas de migraciones no se consultan desde aquí. */
export type Database = {
  "desarrollo.tareas": TareasTable;
  "desarrollo.rondas": RondasTable;
  "desarrollo.vinculos": VinculosTable;
  "desarrollo.movimientos": MovimientosTable;
  "desarrollo.pantallazos": PantallazosTable;
};

export function createDb(databaseUrl: string): Kysely<Database> {
  const pool = new pg.Pool({ connectionString: databaseUrl });
  pool.on("error", (err) => {
    // 57P01: el servidor cerró la conexión al apagarse; no es un fallo de la aplicación.
    if ((err as { code?: string }).code === "57P01") return;
    console.error("Error inesperado en una conexión inactiva de PostgreSQL:", err);
  });
  return new Kysely<Database>({ dialect: new PostgresDialect({ pool }) });
}
