import { sql } from "kysely";
import type { BdTemporal } from "./pg.js";

/** Esquema legacy certificado; el contrato PostgreSQL pactado con SANEAMIENTO. */
export type Columna = {
  nombre: string;
  tipo: string;
  nulo: boolean;
  defecto: string | null;
  identidad: boolean;
  /** `true` si Access no puede leer el tipo por ODBC (jsonb, arrays, uuid, enums, intervalos...). */
  noOdbc: boolean;
};
export type ClaveForanea = { nombre: string; definicion: string };
export type Tabla = {
  columnas: Columna[];
  clavePrimaria: string[];
  clavesForaneas: ClaveForanea[];
};
export type Esquema = Record<string, Tabla>;

export const AYUDA =
  "Consulta el contrato PostgreSQL pactado con SANEAMIENTO: expedientes_legacy solo admite cambios aditivos.";

const FILAS_COLUMNAS = sql<{
  tabla: string;
  nombre: string;
  tipo: string;
  nulo: boolean;
  defecto: string | null;
  identidad: string;
  typtype: string;
  typcategory: string;
  typname: string;
}>`
  SELECT c.relname AS tabla, a.attname AS nombre,
         format_type(a.atttypid, a.atttypmod) AS tipo,
         NOT a.attnotnull AS nulo,
         pg_get_expr(d.adbin, d.adrelid) AS defecto,
         a.attidentity AS identidad,
         t.typtype, t.typcategory, t.typname
  FROM pg_attribute a
  JOIN pg_class c ON c.oid = a.attrelid
  JOIN pg_type t ON t.oid = a.atttypid
  LEFT JOIN pg_attrdef d ON d.adrelid = a.attrelid AND d.adnum = a.attnum
  WHERE c.relnamespace = 'expedientes_legacy'::regnamespace
    AND c.relkind = 'r' AND a.attnum > 0 AND NOT a.attisdropped
  ORDER BY c.relname, a.attnum`;

const FILAS_CLAVES = sql<{ tabla: string; columna: string }>`
  SELECT c.relname AS tabla, a.attname AS columna
  FROM pg_index i
  JOIN pg_class c ON c.oid = i.indrelid
  CROSS JOIN LATERAL unnest(i.indkey) WITH ORDINALITY AS k(attnum, orden)
  JOIN pg_attribute a ON a.attrelid = c.oid AND a.attnum = k.attnum
  WHERE i.indisprimary AND c.relnamespace = 'expedientes_legacy'::regnamespace
  ORDER BY c.relname, k.orden`;

const FILAS_FORANEAS = sql<{ tabla: string; nombre: string; definicion: string }>`
  SELECT c.relname AS tabla, k.conname AS nombre, pg_get_constraintdef(k.oid) AS definicion
  FROM pg_constraint k
  JOIN pg_class c ON c.oid = k.conrelid
  WHERE k.contype = 'f' AND k.connamespace = 'expedientes_legacy'::regnamespace
  ORDER BY c.relname, k.conname`;

const TIPOS_NO_ODBC = new Set(["json", "jsonb", "uuid", "interval", "timestamptz", "timetz"]);

/** Lee de la base migrada la forma de `expedientes_legacy`. */
export async function leerEsquema(bd: BdTemporal): Promise<Esquema> {
  const esquema: Esquema = {};
  for (const f of (await FILAS_COLUMNAS.execute(bd.db)).rows) {
    esquema[f.tabla] ??= { columnas: [], clavePrimaria: [], clavesForaneas: [] };
    const tabla = esquema[f.tabla] as Tabla;
    tabla.columnas.push({
      nombre: f.nombre,
      tipo: f.tipo,
      nulo: f.nulo,
      defecto: f.defecto,
      identidad: f.identidad !== "",
      noOdbc: f.typtype === "e" || f.typcategory === "A" || TIPOS_NO_ODBC.has(f.typname),
    });
  }
  for (const f of (await FILAS_CLAVES.execute(bd.db)).rows) {
    esquema[f.tabla]?.clavePrimaria.push(f.columna);
  }
  for (const f of (await FILAS_FORANEAS.execute(bd.db)).rows) {
    esquema[f.tabla]?.clavesForaneas.push({ nombre: f.nombre, definicion: f.definicion });
  }
  return esquema;
}

/**
 * Compara el esquema actual con el certificado y devuelve los problemas, cada uno con su causa.
 * Un cambio aditivo permitido (columna o tabla nueva, nullable o con valor por defecto y de tipo
 * compatible con ODBC) solo exige actualizar la referencia.
 */
export function compararEsquemas(referencia: Esquema, actual: Esquema): string[] {
  const rompen: string[] = [];
  const aditivos: string[] = [];

  for (const [nombreTabla, ref] of Object.entries(referencia)) {
    const act = actual[nombreTabla];
    if (!act) {
      rompen.push(`${nombreTabla}: la tabla se ha eliminado o renombrado`);
      continue;
    }
    if (ref.clavePrimaria.join(",") !== act.clavePrimaria.join(",")) {
      rompen.push(
        `${nombreTabla}: la clave primaria era (${ref.clavePrimaria}) y ahora es (${act.clavePrimaria})`,
      );
    }
    const foraneas = (t: Tabla) => t.clavesForaneas.map((k) => `${k.nombre} ${k.definicion}`);
    if (foraneas(ref).join("\n") !== foraneas(act).join("\n")) {
      rompen.push(
        `${nombreTabla}: las claves foráneas eran [${foraneas(ref).join("; ")}] y ahora son [${foraneas(act).join("; ")}]`,
      );
    }
    for (const c of ref.columnas) {
      const n = act.columnas.find((x) => x.nombre === c.nombre);
      const id = `${nombreTabla}.${c.nombre}`;
      if (!n) {
        rompen.push(`${id}: la columna se ha eliminado o renombrado`);
        continue;
      }
      if (n.tipo !== c.tipo) rompen.push(`${id}: el tipo era ${c.tipo} y ahora es ${n.tipo}`);
      if (n.nulo !== c.nulo) {
        rompen.push(
          `${id}: ${c.nulo ? "admitía" : "no admitía"} NULL y ahora ${n.nulo ? "sí" : "no"}`,
        );
      }
      if (n.defecto !== c.defecto) {
        rompen.push(`${id}: el valor por defecto era ${c.defecto} y ahora es ${n.defecto}`);
      }
      if (n.identidad !== c.identidad) rompen.push(`${id}: cambia la columna de identidad`);
    }
  }

  for (const [nombreTabla, act] of Object.entries(actual)) {
    const ref = referencia[nombreTabla];
    const nuevas = ref
      ? act.columnas.filter((c) => !ref.columnas.some((r) => r.nombre === c.nombre))
      : act.columnas;
    if (!ref) aditivos.push(`${nombreTabla}: tabla nueva`);
    for (const c of nuevas) {
      const id = `${nombreTabla}.${c.nombre}`;
      if (!c.nulo && c.defecto === null && !c.identidad) {
        rompen.push(
          `${id}: columna NOT NULL sin valor por defecto (el legacy no la conoce al insertar)`,
        );
      } else if (c.noOdbc) {
        rompen.push(`${id}: el tipo ${c.tipo} no se puede leer por ODBC desde Access`);
      } else {
        aditivos.push(`${id}: columna nueva`);
      }
    }
  }

  const problemas = rompen.map((m) => `Cambio no aditivo en expedientes_legacy: ${m}. ${AYUDA}`);
  if (rompen.length === 0 && aditivos.length > 0) {
    problemas.push(
      `Cambio aditivo sin reflejar en la referencia (${aditivos.join("; ")}). Actualiza ` +
        "tests/fixtures/esquema-legacy.json en el mismo PR con " +
        "`ACTUALIZAR_ESQUEMA_LEGACY=1 pnpm test tests/contrato-legacy.test.ts` y explica el " +
        `impacto en el legacy en el PR. ${AYUDA}`,
    );
  }
  return problemas;
}
