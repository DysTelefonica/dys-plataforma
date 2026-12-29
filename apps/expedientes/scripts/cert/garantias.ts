import { type Kysely, type RawBuilder, sql } from "kysely";
import type { Database } from "../../src/server/db.js";
import { comprobar, omitir, type Run, ultimoCambioDe } from "./comprobaciones.js";

/*
 * Las dos garantías transversales del recorrido, de solo lectura:
 *  - identidad: los ids salen de la identidad (las secuencias avanzan y quedan por encima del máximo);
 *    no hay Max+1.
 *  - lo que ya había no cambia: huella de cada tabla sin las filas que ha creado la ejecución.
 */

const L = "expedientes_legacy";

/** Tablas con columna de identidad en las que escribe la web, con esa columna. */
const IDENTIDADES: [string, string][] = [
  ["tbexpedientes", "idexpediente"],
  ["tbexpedientescomerciales", "idcomercialexpediente"],
  ["tbexpedientescpvs", "idcpvexpediente"],
  ["tbexpedientespecal", "idpecalexpediente"],
  ["tbexpedientesracs", "idracexpediente"],
  ["tbexpedienteslugaresejecucion", "idexpedientelugarejecucion"],
  ["tbexpedientesresponsables", "idexpedienteresponsable"],
  ["tbexpedientesrespcalidad", "idexpedienterespcalidad"],
  ["tbexpedientesrespseguridad", "idexpedienterespseguridad"],
  ["tbexpedientesanualidades", "idanualidad"],
  ["tbexpedienteshitos", "idhitoexpediente"],
  ["tbexpedientesmodificados", "idexpedientemodificado"],
  ["tbexpedientessuministradores", "idexpedientesuministrador"],
  ["tbexpedientesanexos", "iddocumento"],
  ["tbe2eenlaces", "idenlace"],
  ["tbultimocambio", "id"],
];

/** Tablas por expediente (llevan `idexpediente`). */
export const POR_EXPEDIENTE = [
  "tbexpedientes",
  "tbexpedientesconentidades",
  "tbexpedientescomerciales",
  "tbexpedientescpvs",
  "tbexpedientespecal",
  "tbexpedientesracs",
  "tbexpedienteslugaresejecucion",
  "tbexpedientesresponsables",
  "tbexpedientesrespcalidad",
  "tbexpedientesrespseguridad",
  "tbexpedientesanualidades",
  "tbexpedienteshitos",
  "tbexpedientesmodificados",
  "tbexpedientessuministradores",
  "tbexpedientesanexos",
  "tbexpedientesjuridicas",
  "tbe2eenlaces",
  "tbe2ecola",
];

/**
 * Tablas de OTRAS aplicaciones que la web lee o escribe, con lo que NO es de la ejecución: las filas propias (marca
 * `CERT-` en el código de la No Conformidad y de la solicitud de Condor y en el nombre del usuario de HPS, correo `cert-%@telefonica.com` en la
 * Lanzadera) quedan fuera de la huella. Todo lo demás no puede cambiar.
 */
const AJENAS: Record<string, RawBuilder<unknown>> = {
  "lanzadera_legacy.tbusuariosaplicaciones": sql`lower(x.correousuario) NOT LIKE 'cert-%@telefonica.com'`,
  "lanzadera_legacy.tbusuariosaplicacionespermisos": sql`lower(x.correousuario) NOT LIKE 'cert-%@telefonica.com'`,
  "noconformidades_legacy.tbnoconformidades": sql`coalesce(x.codigonoconformidad, '') NOT LIKE 'CERT-%'`,
  "hpst_legacy.tbusuarios": sql`coalesce(x.nombre, '') NOT LIKE 'CERT-%'`,
  "hpst_legacy.tbusuarioshistoricos": sql`true`,
  "hpst_legacy.tbusuariossica": sql`true`,
  "hpst_legacy.tbusuariossubcontratas": sql`true`,
  "hpst_legacy.tbusuariosentidades": sql`true`,
  "solicitudes_hps_legacy.tbsolicitudes": sql`true`,
  "condor_legacy.tbsolicitudes": sql`coalesce(x.codigosolicitud, '') NOT LIKE 'CERT-%'`,
  "condor_legacy.tbpeticionessub": sql`true`,
  "agedys_legacy.tbproyectos": sql`true`,
  "agedys_legacy.tbexpedientesanualidades": sql`true`,
  "agedys_legacy.tbexpedientescodigocompras": sql`true`,
  "agedys_legacy.tbfacturascliente": sql`true`,
  "agedys_legacy.tbgtvcontratosexpedientes": sql`true`,
  "gestion_riesgos_legacy.tbproyectos": sql`true`,
  "gestion_riesgos_legacy.tbproyectosedicionessuministradores": sql`true`,
};

/** El resto: catálogos y el último cambio (que la web escribe solo por persona). */
const OTRAS = [
  "tbultimocambio",
  "tbestados",
  "tborganoscontratacion",
  "tboficinasprograma",
  "tbejercitos",
  "tbgradosclasificacion",
  "tbcomerciales",
  "tbcpv",
  "tblugaresejecucion",
  "tbpecal",
  "tbracs",
  "tbsuministradores",
  "tbjuridicas",
  "tbresponsablesporrol",
];

export type Instantanea = {
  /** `max(columna)` de cada tabla con identidad antes de empezar. */
  maximos: Record<string, number>;
  /** Último valor entregado por la secuencia de cada tabla antes de empezar. */
  secuencias: Record<string, number | null>;
  /** Número de filas y huella de cada tabla antes de empezar. */
  huellas: Record<string, { n: number; h: string }>;
  /** Número de filas y huella de cada tabla de otra aplicación, sin las filas propias de la ejecución. */
  ajenas: Record<string, { n: number; h: string }>;
  /** Filas de TbUltimoCambio de la persona antes de empezar (si ya tenía, la web las actualiza). */
  ultimoPrevio: number;
};

const existe = async (db: Kysely<Database>, tabla: string, esquema = L) =>
  (
    await sql<{
      e: boolean;
    }>`SELECT to_regclass(${`${esquema}.${tabla}`}) IS NOT NULL AS e`.execute(db)
  ).rows[0]?.e === true;

/** El último valor entregado por la secuencia de identidad de la columna (`null` si no es de identidad). */
async function secuencia(db: Kysely<Database>, tabla: string, columna: string) {
  const s = (
    await sql<{
      s: string | null;
    }>`SELECT pg_get_serial_sequence(${`${L}.${tabla}`}, ${columna}) AS s`.execute(db)
  ).rows[0]?.s;
  if (!s) return null;
  // `s` sale del catálogo de PostgreSQL, ya con sus comillas.
  const v = (
    await sql<{
      last_value: string;
      is_called: boolean;
    }>`SELECT last_value, is_called FROM ${sql.raw(s)}`.execute(db)
  ).rows[0];
  return v ? Number(v.last_value) - (v.is_called ? 0 : 1) : null;
}

/**
 * MARCA DE AGUA, no MAX+1: el recorrido lee `max(columna)` de cada tabla legacy con identidad una vez al
 * empezar y otra al terminar, solo para detectar residuos (filas nuevas que no sean suyas) y comprobar que
 * las identidades avanzan por la secuencia. No genera ningún id: las inserciones de la web omiten la clave
 * primaria y la toma la identidad. Quien lea el log del servidor verá estas lecturas (26 en una ejecución,
 * 13 tablas × 2) y no debe confundirlas con un MAX+1 (SANEAMIENTO, 2026-12-19).
 */
async function maximo(db: Kysely<Database>, tabla: string, columna: string): Promise<number> {
  return Number(
    (
      await sql<{
        m: string | null;
      }>`SELECT max(${sql.ref(columna)}) AS m FROM ${sql.table(`${L}.${tabla}`)}`.execute(db)
    ).rows[0]?.m ?? 0,
  );
}

/** Número de filas y huella (md5 de sus filas ordenadas) de una tabla con la condición dada sobre `x`. */
export async function huellaDe(
  db: Kysely<Database>,
  tabla: string,
  donde: RawBuilder<unknown> = sql`true`,
): Promise<{ n: number; h: string }> {
  const { rows } = await sql<{ n: number; h: string }>`
    SELECT count(*)::int AS n, md5(coalesce(string_agg(x::text, E'\n' ORDER BY x::text), '')) AS h
    FROM ${sql.table(tabla)} x WHERE ${donde}`.execute(db);
  return rows[0] as { n: number; h: string };
}

/** Huella de una tabla sin las filas de los expedientes `excluir` (ni las de la persona, en TbUltimoCambio). */
export async function huella(db: Kysely<Database>, tabla: string, excluir: number[], u0: number) {
  const donde: RawBuilder<unknown> = POR_EXPEDIENTE.includes(tabla)
    ? sql`x.idexpediente <> ALL(${excluir}::int[])`
    : tabla === "tbultimocambio"
      ? sql`x.idusuariocambio IS DISTINCT FROM ${u0}`
      : sql`true`;
  return huellaDe(db, `${L}.${tabla}`, donde);
}

/** La foto de antes de escribir nada. */
export async function instantanea(db: Kysely<Database>, u0: number): Promise<Instantanea> {
  const maximos: Instantanea["maximos"] = {};
  const secuencias: Instantanea["secuencias"] = {};
  for (const [tabla, columna] of IDENTIDADES) {
    maximos[tabla] = await maximo(db, tabla, columna);
    secuencias[tabla] = await secuencia(db, tabla, columna);
  }
  const huellas: Instantanea["huellas"] = {};
  for (const tabla of [...POR_EXPEDIENTE, ...OTRAS]) {
    if (await existe(db, tabla)) huellas[tabla] = await huella(db, tabla, [], u0);
  }
  const ajenas: Instantanea["ajenas"] = {};
  for (const [tabla, donde] of Object.entries(AJENAS)) {
    const [esquema, nombre] = tabla.split(".") as [string, string];
    if (await existe(db, nombre, esquema)) ajenas[tabla] = await huellaDe(db, tabla, donde);
  }
  return {
    maximos,
    secuencias,
    huellas,
    ajenas,
    ultimoPrevio: (await ultimoCambioDe({ db, u0 })).length,
  };
}

/** Los ids salen de la identidad: la secuencia avanza, queda por encima del máximo y los ids nuevos están por encima del máximo previo. */
export async function seccionSecuencias(run: Run): Promise<void> {
  const S = "secuencias";
  const { db, antes, creados } = run;
  for (const [tabla, columna] of IDENTIDADES) {
    const ref = `${tabla}.${columna}`;
    const propias =
      tabla === "tbultimocambio"
        ? sql`idusuariocambio = ${run.u0}`
        : sql`idexpediente = ANY(${creados}::int[])`;
    const { rows } = await sql<{ n: number; minimo: number | null }>`SELECT count(*)::int AS n,
        min(${sql.ref(columna)}) AS minimo
      FROM ${sql.table(`${L}.${tabla}`)} WHERE ${propias}`.execute(db);
    const n = rows[0]?.n ?? 0;
    const minimo = rows[0]?.minimo ?? null;
    if (tabla === "tbultimocambio" && antes.ultimoPrevio > 0) {
      omitir(
        run,
        S,
        ref,
        "la persona ya tenía fila en TbUltimoCambio: la web la actualiza, no inserta",
      );
      continue;
    }
    const seq = await secuencia(db, tabla, columna);
    const previa = antes.secuencias[tabla] ?? null;
    const max = await maximo(db, tabla, columna);
    const maxPrevio = antes.maximos[tabla] ?? 0;
    if (seq === null || previa === null) {
      comprobar(run, S, `${ref} es de identidad`, false, "sin secuencia de identidad");
      continue;
    }
    // Cada alta consume un valor aunque el expediente se elimine después: los de tbexpedientes son los creados.
    const requeridos = tabla === "tbexpedientes" ? creados.length : n;
    const ok =
      seq - previa >= requeridos &&
      seq >= max &&
      (minimo === null || minimo > maxPrevio) &&
      requeridos > 0;
    comprobar(
      run,
      S,
      `${ref}: secuencia ${previa} → ${seq} (máximo ${max}; ids nuevos desde ${minimo ?? "-"} > máximo previo ${maxPrevio})`,
      ok,
      `valores consumidos ${seq - previa}, necesarios ${requeridos}; secuencia ≥ máximo: ${seq >= max}; nuevos por encima del máximo previo: ${minimo === null || minimo > maxPrevio}`,
    );
  }
}

/** Lo que ya había no cambia: cada tabla, sin lo que ha creado la ejecución, tiene la misma huella. */
export async function seccionIntactos(run: Run): Promise<void> {
  const S = "intactos";
  const { db, antes, creados } = run;
  for (const [tabla, previa] of Object.entries(antes.huellas)) {
    const ahora = await huella(db, tabla, creados, run.u0);
    comprobar(
      run,
      S,
      `${tabla}: las ${previa.n} filas previas no cambian`,
      ahora.n === previa.n && ahora.h === previa.h,
      `filas ${previa.n} → ${ahora.n}, huella ${previa.h === ahora.h ? "igual" : "distinta"}`,
    );
  }
  // Otras aplicaciones: la web solo escribe en ellas lo que la ejecución anotó (filas `CERT-`); el resto no cambia.
  for (const [tabla, previa] of Object.entries(antes.ajenas)) {
    const ahora = await huellaDe(db, tabla, AJENAS[tabla]);
    comprobar(
      run,
      "intactos-ajenas",
      `${tabla}: las ${previa.n} filas previas de otra aplicación no cambian`,
      ahora.n === previa.n && ahora.h === previa.h,
      `filas ${previa.n} → ${ahora.n}, huella ${previa.h === ahora.h ? "igual" : "distinta"}`,
    );
  }
}
