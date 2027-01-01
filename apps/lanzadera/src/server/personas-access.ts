import { type Kysely, sql } from "kysely";
import type { FichaPersona, PermisosLectura, PersonaSinCuenta } from "../shared/personas.js";
import { aplicacionesSinFila } from "./aplicaciones-admin.js";
import type { Database } from "./db.js";
import { type Cuenta, fichaDe, perfilDe } from "./ficha.js";
import { esSi, filaActiva } from "./permisos-legacy.js";

/** Sin cuenta en la web: ningún correo de `lanzadera.usuarios` coincide, sin contar mayúsculas ni espacios. */
const SIN_CUENTA = sql`NOT EXISTS (
  SELECT 1 FROM lanzadera.usuarios u WHERE lower(btrim(u.email)) = lower(btrim(a.correousuario)))`;

/**
 * Las personas de `tbusuariosaplicaciones` que no tienen cuenta en la web, también las desactivadas, las dadas de baja
 * y las administradoras. Solo lee y pide cada columna por su nombre: nunca las de contraseña. Un correo repetido sale
 * una vez y como no activa, porque no se sabe cuál de sus filas vale (como en `activasLegacy`); las filas sin correo no
 * se pueden comparar y salen todas.
 */
export async function personasSinCuenta(db: Kysely<Database>): Promise<PersonaSinCuenta[]> {
  const { rows } = await sql<{
    id: number;
    clave: string;
    correousuario: string;
    nombre: string | null;
    esadministrador: string | null;
    activado: number;
    fechabaja: Date | null;
    fechabloqueo: Date | null;
  }>`
    SELECT a.id, lower(btrim(a.correousuario)) AS clave, a.correousuario, a.nombre, a.esadministrador,
           a.activado, a.fechabaja, a.fechabloqueo
    FROM lanzadera_legacy.tbusuariosaplicaciones a
    WHERE ${SIN_CUENTA}
    ORDER BY a.id`.execute(db);
  const personas = new Map<string, PersonaSinCuenta>();
  for (const f of rows) {
    const clave = f.clave || `sin-correo-${f.id}`;
    const repetida = personas.get(clave);
    if (repetida) {
      repetida.activa = false;
      repetida.esAdmin ||= esSi(f.esadministrador);
      continue;
    }
    const email = f.correousuario.trim();
    personas.set(clave, {
      id: f.id,
      nombre: f.nombre?.trim() || email || "Sin nombre",
      email,
      esAdmin: esSi(f.esadministrador),
      activa: filaActiva(f),
    });
  }
  return [...personas.values()].sort((a, b) => a.nombre.localeCompare(b.nombre, "es"));
}

/** Una persona sin cuenta, por el `id` de su fila de Access; `null` si no existe o ya tiene cuenta. */
async function cuentaDeAccess(db: Kysely<Database>, id: number): Promise<Cuenta | null> {
  const { rows } = await sql<{ correousuario: string; nombre: string | null }>`
    SELECT a.correousuario, a.nombre FROM lanzadera_legacy.tbusuariosaplicaciones a
    WHERE a.id = ${id} AND ${SIN_CUENTA}`.execute(db);
  const fila = rows[0];
  return fila ? { email: fila.correousuario, nombre: fila.nombre ?? "" } : null;
}

/** La ficha de una persona sin cuenta; `null` como en `cuentaDeAccess`. */
export async function fichaSinCuenta(
  db: Kysely<Database>,
  id: number,
): Promise<FichaPersona | null> {
  const cuenta = await cuentaDeAccess(db, id);
  return cuenta && fichaDe(db, cuenta);
}

/**
 * Los permisos guardados de una persona en cualquier estado, solo para verlos: con cuenta (`id` de la web) o sin ella
 * (`id` de su fila de Access). Para cambiarlos sigue mandando `correoParaPermisos`. Enseña las mismas aplicaciones que
 * la pantalla de cambiar permisos: ni las que no tienen fila en `tbaplicaciones` ni las que la web no conoce.
 */
export async function permisosGuardadosDe(
  db: Kysely<Database>,
  id: number,
  conCuenta: boolean,
): Promise<PermisosLectura | null> {
  const cuenta = conCuenta
    ? await db
        .selectFrom("usuarios")
        .select(["email", "nombre"])
        .where("id", "=", id)
        .executeTakeFirst()
    : await cuentaDeAccess(db, id);
  if (!cuenta) return null;
  const { administrador, activado, aplicaciones } = await perfilDe(db, cuenta);
  const sinFila = new Set((await aplicacionesSinFila(db)).map((a) => a.clave));
  return {
    administrador,
    activado,
    aplicaciones: aplicaciones.filter((a) => !sinFila.has(a.clave)),
  };
}
