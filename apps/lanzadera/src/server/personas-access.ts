import { type Kysely, sql } from "kysely";
import {
  type FichaPersona,
  obligatoriosQueFaltan,
  type PermisosLectura,
  type PersonaSinCuenta,
} from "../shared/personas.js";
import { aplicacionesSinFila } from "./aplicaciones-admin.js";
import type { Database } from "./db.js";
import {
  actualizarFila,
  bloquearEdiciones,
  CAMBIADOS,
  cambiosAlReactivar,
  datosDeFila,
  filaDe,
  rechazoDeCampos,
} from "./edicion-personas.js";
import { type Cuenta, fichaDe, perfilDe } from "./ficha.js";
import { esSi, filaActiva } from "./permisos-legacy.js";
import { Rechazo } from "./permisos-personas.js";

const YA_TIENE_CUENTA =
  "Esa persona ya tiene cuenta en la web: búsquela de nuevo en la lista y reactívela desde su ficha.";
const YA_ACTIVA = "Esa persona ya está activa: no hay nada que reactivar.";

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
 * Reactiva en el Access a una persona sin cuenta en la web, con las reglas de `editarPersona`: los mismos bloqueos en el
 * mismo orden y los mismos cambios. Si algo de la ficha que se mostró (`vista`) ya no es así, no escribe nada. Va dentro
 * de la transacción de quien llama y anota en ella lo que había.
 */
export async function reactivarSinCuenta(
  trx: Kysely<Database>,
  p: { momento: Date; actorId: number; actorCorreo: string; id: number; vista: FichaPersona },
): Promise<void> {
  await bloquearEdiciones(trx);
  const { rows } = await sql<{ correousuario: string }>`
    SELECT correousuario FROM lanzadera_legacy.tbusuariosaplicaciones WHERE id = ${p.id}`.execute(
    trx,
  );
  if (!rows[0]) throw new Rechazo(404, "La persona no existe.");
  const fila = await filaDe(trx, rows[0].correousuario, true);
  // Con la fila ya bloqueada: el registro de una persona espera al mismo bloqueo.
  if (!(await cuentaDeAccess(trx, p.id))) throw new Rechazo(409, YA_TIENE_CUENTA);
  if (filaActiva(fila)) throw new Rechazo(409, YA_ACTIVA);
  const actual = await fichaDe(trx, { email: fila.correousuario, nombre: "" });
  if ((Object.keys(actual) as (keyof FichaPersona)[]).some((c) => actual[c] !== p.vista[c])) {
    throw new Rechazo(409, CAMBIADOS);
  }
  const faltan = obligatoriosQueFaltan(datosDeFila(fila));
  if (Object.keys(faltan).length > 0) throw rechazoDeCampos(400, faltan);

  await actualizarFila(trx, fila, cambiosAlReactivar(fila), p.actorCorreo);
  await trx
    .insertInto("auditoria_personas_access")
    .values({
      momento: p.momento,
      actor_id: p.actorId,
      accion: "persona_activada",
      id_access: p.id,
      detalle: { anterior: fila.acceso },
    })
    .execute();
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
