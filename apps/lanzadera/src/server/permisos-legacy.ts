import { type Kysely, sql } from "kysely";
import type { PermisosAplicacion } from "../shared/permisos.js";
import type { Database } from "./db.js";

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

/**
 * Regla de acceso a una aplicación: algún indicador activo que no sea `EsUsuarioSinAcceso` ni
 * `EsUsuarioCalidadAvisos`, y `EsUsuarioSinAcceso` sin activar. Sin excepciones por aplicación.
 */
export function tieneAcceso(p: PermisosAplicacion): boolean {
  if (p.EsUsuarioSinAcceso) return false;
  return (
    p.EsUsuarioAdministrador ||
    p.EsUsuarioCalidad ||
    p.EsUsuarioEconomia ||
    p.EsUsuarioSecretaria ||
    p.EsUsuarioTecnico
  );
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
    activa: unica && fila.activado === -1 && fila.fechabaja === null && fila.fechabloqueo === null,
    esAdministrador: unica && esSi(fila.esadministrador),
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
