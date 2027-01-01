import { type Kysely, sql } from "kysely";
import type { PermisosAplicacion } from "../shared/permisos.js";
import type { Database } from "./db.js";

/**
 * Un momento tal como lo guarda Access en sus columnas de fecha, que no llevan zona: la hora de Madrid, sea cual sea la
 * zona del proceso y la de la base.
 */
export const horaDeMadrid = (momento: Date) =>
  sql`(${momento.toISOString()}::timestamptz AT TIME ZONE 'Europe/Madrid')`;

export type PermisosLegacy = { idAplicacion: number; permisos: PermisosAplicacion };

type Fila = {
  idaplicacion: number;
  esusuarioadministrador: string | null;
  esusuariocalidad: string | null;
  esusuarioeconomia: string | null;
  esusuariosecretaria: string | null;
  esusuariotecnico: string | null;
  esusuariosinacceso: string | null;
  esusuariocalidadavisos: string | null;
};

/** Access los guarda como texto («Sí», «No» o sin valor) y los compara sin distinguir mayúsculas. */
export const esSi = (valor: string | null): boolean => valor?.toLowerCase() === "sí";

/**
 * Permisos de una persona en cada aplicación, tal como están en el legacy. Solo lee. Que haya una
 * fila no significa que la persona pueda entrar: puede llevar `EsUsuarioSinAcceso` o ningún permiso.
 */
export async function permisosLegacyDe(
  db: Kysely<Database>,
  correo: string,
): Promise<PermisosLegacy[]> {
  const { rows } = await sql<Fila>`
    SELECT idaplicacion, esusuarioadministrador, esusuariocalidad, esusuarioeconomia,
           esusuariosecretaria, esusuariotecnico, esusuariosinacceso, esusuariocalidadavisos
    FROM lanzadera_legacy.tbusuariosaplicacionespermisos
    WHERE lower(btrim(correousuario)) = lower(btrim(${correo}))
    ORDER BY idaplicacion`.execute(db);
  return rows.map((f) => ({
    idAplicacion: f.idaplicacion,
    permisos: {
      EsUsuarioAdministrador: esSi(f.esusuarioadministrador),
      EsUsuarioCalidad: esSi(f.esusuariocalidad),
      EsUsuarioEconomia: esSi(f.esusuarioeconomia),
      EsUsuarioSecretaria: esSi(f.esusuariosecretaria),
      EsUsuarioTecnico: esSi(f.esusuariotecnico),
      EsUsuarioSinAcceso: esSi(f.esusuariosinacceso),
      EsUsuarioCalidadAvisos: esSi(f.esusuariocalidadavisos),
    },
  }));
}

/** Una fila está activa con `activado = -1` y sin fecha de baja ni de bloqueo. */
export const filaActiva = (f: {
  activado: number;
  fechabaja: Date | string | null;
  fechabloqueo: Date | string | null;
}): boolean => f.activado === -1 && f.fechabaja === null && f.fechabloqueo === null;

/** Cuántas filas tiene una persona en `tbusuariosaplicaciones`: ninguna, una, o más de una (no se sabe cuál vale). */
export async function filasLegacyDe(db: Kysely<Database>, correo: string): Promise<number> {
  const { rows } = await sql<{ filas: string }>`
    SELECT count(*) AS filas FROM lanzadera_legacy.tbusuariosaplicaciones
    WHERE lower(btrim(correousuario)) = lower(btrim(${correo}))`.execute(db);
  return Number(rows[0]?.filas ?? 0);
}

export type PersonaLegacy = { activa: boolean; esAdministrador: boolean };

/**
 * Estado de una persona en `tbusuariosaplicaciones`, o `null` si no tiene fila. Está activa con
 * `activado = -1` y sin fecha de baja ni de bloqueo; es administradora general con `esadministrador` «Sí».
 * Solo lee y nunca pide las columnas de contraseña.
 */
export async function personaLegacyDe(
  db: Kysely<Database>,
  correo: string,
): Promise<PersonaLegacy | null> {
  const { rows } = await sql<{
    activado: number;
    fechabaja: Date | null;
    fechabloqueo: Date | null;
    esadministrador: string | null;
  }>`
    SELECT activado, fechabaja, fechabloqueo, esadministrador
    FROM lanzadera_legacy.tbusuariosaplicaciones
    WHERE lower(btrim(correousuario)) = lower(btrim(${correo}))`.execute(db);
  const fila = rows[0];
  if (!fila) return null;
  // La clave distingue mayúsculas: si hay más de una fila no se sabe cuál vale, así que no entra.
  const unica = rows.length === 1;
  return {
    activa: unica && filaActiva(fila),
    esAdministrador: unica && esSi(fila.esadministrador),
  };
}

export type FichaLegacy = {
  id: number;
  /** Con la grafía guardada. */
  correo: string;
  nombre: string | null;
  usuarioRed: string | null;
  esAdministrador: boolean;
};

const NOMBRE_MAX = 200;

/** Recorta sin dejar medio carácter al final. */
const recortar = (texto: string) => texto.slice(0, NOMBRE_MAX).replace(/[\uD800-\uDBFF]$/, "");

/** El nombre con el que se muestra a una persona: el suyo, o su correo si no lo tiene. */
export const nombreDe = (ficha: FichaLegacy) => recortar(ficha.nombre?.trim() || ficha.correo);

/** Datos de una persona activa para su pase, o `null` si no está activa o su correo está repetido. */
export async function fichaLegacyDe(
  db: Kysely<Database>,
  correo: string,
): Promise<FichaLegacy | null> {
  const { rows } = await sql<{
    id: number;
    correousuario: string;
    nombre: string | null;
    usuariored: string | null;
    activado: number;
    fechabaja: Date | null;
    fechabloqueo: Date | null;
    esadministrador: string | null;
  }>`
    SELECT id, correousuario, nombre, usuariored, activado, fechabaja, fechabloqueo, esadministrador
    FROM lanzadera_legacy.tbusuariosaplicaciones
    WHERE lower(btrim(correousuario)) = lower(btrim(${correo}))`.execute(db);
  const fila = rows[0];
  if (!fila || rows.length > 1 || !filaActiva(fila)) return null;
  return {
    id: fila.id,
    correo: fila.correousuario.trim(),
    nombre: fila.nombre,
    usuarioRed: fila.usuariored,
    esAdministrador: esSi(fila.esadministrador),
  };
}

/** Correos (en minúsculas) de entre los dados que son administradores generales. */
export async function administradoresLegacy(
  db: Kysely<Database>,
  correos: string[],
): Promise<Set<string>> {
  if (correos.length === 0) return new Set();
  const { rows } = await sql<{ correousuario: string; esadministrador: string | null }>`
    SELECT correousuario, esadministrador
    FROM lanzadera_legacy.tbusuariosaplicaciones
    WHERE lower(btrim(correousuario)) IN (${sql.join(correos.map((c) => c.trim().toLowerCase()))})`.execute(
    db,
  );
  return new Set(
    rows.filter((f) => esSi(f.esadministrador)).map((f) => f.correousuario.trim().toLowerCase()),
  );
}

/** ¿Hay alguna persona administradora general activa en el legacy, tenga o no cuenta en la web? */
export async function hayAdministradorActivo(db: Kysely<Database>): Promise<boolean> {
  const { rows } = await sql<{
    activado: number;
    fechabaja: Date | null;
    fechabloqueo: Date | null;
    esadministrador: string | null;
  }>`
    SELECT activado, fechabaja, fechabloqueo, esadministrador
    FROM lanzadera_legacy.tbusuariosaplicaciones
    WHERE esadministrador IS NOT NULL`.execute(db);
  return rows.some((f) => esSi(f.esadministrador) && filaActiva(f));
}

/**
 * Los correos de las personas administradoras generales activas, sin repetir y por orden. Con la clave repetida por
 * mayúsculas no se sabe cuál fila vale: no cuenta (como en `personaLegacyDe`). Solo lee.
 */
export async function correosAdministradoresActivos(db: Kysely<Database>): Promise<string[]> {
  const { rows } = await sql<{
    correousuario: string;
    activado: number;
    fechabaja: Date | null;
    fechabloqueo: Date | null;
    esadministrador: string | null;
  }>`
    SELECT correousuario, activado, fechabaja, fechabloqueo, esadministrador
    FROM lanzadera_legacy.tbusuariosaplicaciones
    WHERE correousuario LIKE '%@%'`.execute(db);
  const filasPorCorreo = new Map<string, number>();
  for (const f of rows) {
    const correo = f.correousuario.trim().toLowerCase();
    filasPorCorreo.set(correo, (filasPorCorreo.get(correo) ?? 0) + 1);
  }
  return rows
    .filter((f) => esSi(f.esadministrador) && filaActiva(f))
    .map((f) => f.correousuario.trim())
    .filter((c) => filasPorCorreo.get(c.toLowerCase()) === 1)
    .sort();
}

/** Correos (en minúsculas) de entre los dados cuya fila única del legacy está activa. */
export async function activasLegacy(db: Kysely<Database>, correos: string[]): Promise<Set<string>> {
  if (correos.length === 0) return new Set();
  const { rows } = await sql<{
    correousuario: string;
    activado: number;
    fechabaja: Date | null;
    fechabloqueo: Date | null;
  }>`
    SELECT correousuario, activado, fechabaja, fechabloqueo
    FROM lanzadera_legacy.tbusuariosaplicaciones
    WHERE lower(btrim(correousuario)) IN (${sql.join(correos.map((c) => c.trim().toLowerCase()))})`.execute(
    db,
  );
  // Con la clave repetida por mayúsculas no se sabe cuál vale: no está activa (como en `personaLegacyDe`).
  const filasPorCorreo = new Map<string, number>();
  const activas = new Set<string>();
  for (const f of rows) {
    const correo = f.correousuario.trim().toLowerCase();
    filasPorCorreo.set(correo, (filasPorCorreo.get(correo) ?? 0) + 1);
    if (filaActiva(f)) activas.add(correo);
  }
  return new Set([...activas].filter((c) => filasPorCorreo.get(c) === 1));
}
