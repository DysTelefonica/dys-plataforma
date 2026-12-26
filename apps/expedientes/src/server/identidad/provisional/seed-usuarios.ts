import { hash } from "@node-rs/argon2";
import { type Kysely, sql } from "kysely";
import type { Perfil } from "../../../shared/perfil.js";
import type { Database } from "../../db.js";
import { ID_LANZADERA_BASE, PERSONAS } from "../../seed-datos.js";

type Usuario = {
  email: string;
  nombre: string;
  cargo: string;
  perfil: Perfil;
  esAdmin: boolean;
};

/** Las personas sintéticas del seed (los responsables de los expedientes): Mis tareas podrá filtrar por su nombre. */
const TRAMITADORAS: Usuario[] = PERSONAS.map((p) => ({
  email: p.correo,
  nombre: p.nombre,
  cargo: p.perfil === "Responsable" ? "Responsable de contratación" : "Contratación",
  perfil: p.perfil,
  esAdmin: false,
}));

const ADMINISTRADORES: Usuario[] = [
  ["administradora01@ejemplo.invalid", "Administradora 01"],
  ["administradora02@ejemplo.invalid", "Administradora 02"],
].map(([email, nombre]) => ({
  email: email as string,
  nombre: nombre as string,
  cargo: "Administración de la plataforma",
  perfil: "Responsable",
  esAdmin: true,
}));

export const USUARIOS: readonly Usuario[] = [...TRAMITADORAS, ...ADMINISTRADORES];

export { ID_LANZADERA_BASE };

/** Mapeo sintético y estable: orden en `USUARIOS` y parte local del correo de ejemplo (nunca el de un usuario de red real). */
const mapeoLanzadera = (indice: number, emailEjemplo: string) => ({
  id_lanzadera: ID_LANZADERA_BASE + indice + 1,
  usuario_red: emailEjemplo.split("@")[0] as string,
});

/** Las dos cuentas de demostración cuyo correo se puede cambiar (SEED_TRAMITADORA_EMAIL, SEED_ADMIN_EMAIL). */
export const CORREO_TRAMITADORA_DEMO = "tramitadora01@ejemplo.invalid";
export const CORREO_ADMIN_DEMO = "administradora01@ejemplo.invalid";

/** Correos que sustituyen a los de las cuentas de demostración; ausente = el de ejemplo. */
export type CorreosDemo = { tramitadora?: string; admin?: string };

/** La siembra pedida solo para una base vacía ha encontrado usuarios: no se cambia nada. */
export class BaseConUsuarios extends Error {}

/** La siembra pedida solo para una base vacía ha encontrado datos copiados de Access: no se cambia nada. */
export class BaseConDatosLegacy extends Error {}

/**
 * ¿Alguna tabla de un esquema `*_legacy` tiene filas? Vale para cualquiera, no solo para las que esta aplicación
 * conoce. `tbaplicaciones` no cuenta: es el catálogo de aplicaciones, que la propia réplica rellena.
 */
async function hayDatosLegacy(db: Kysely<Database>): Promise<boolean> {
  const { rows } = await sql<{ esquema: string; tabla: string }>`
    SELECT n.nspname AS esquema, c.relname AS tabla
    FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname LIKE '%\\_legacy' AND c.relkind IN ('r', 'p') AND c.relname <> 'tbaplicaciones'
    ORDER BY 1, 2`.execute(db);
  for (const { esquema, tabla } of rows) {
    const { rows: hay } = await sql<{ hay: boolean }>`
      SELECT EXISTS (SELECT 1 FROM ${sql.table(`${esquema}.${tabla}`)}) AS hay`.execute(db);
    if (hay[0]?.hay) return true;
  }
  return false;
}

/** Deja los usuarios sintéticos en su estado inicial (también sin bloqueos); se puede repetir. Con `soloBaseVacia`, comprueba dentro de la misma transacción, y con un cerrojo que serializa dos siembras simultáneas, que no hay ningún usuario ni datos copiados de Access, y si los hay lanza `BaseConUsuarios` o `BaseConDatosLegacy` sin cambiar nada. `password` es la de las tramitadoras y `passwordAdmin` la de los administradores; no hay contraseña por defecto. Con `conPase`, las cuentas de demostración con el correo de una persona real no llevan el mapeo sintético ni se les cambia el que tengan: las enlaza su primer pase, que con otro `id_lanzadera` daría 409. */
export async function sembrarUsuarios(
  db: Kysely<Database>,
  password: string,
  passwordAdmin: string,
  correos: CorreosDemo = {},
  conPase = false,
  soloBaseVacia = false,
): Promise<void> {
  const passwordHash = await hash(password);
  const passwordHashAdmin = await hash(passwordAdmin);
  const sustituto: Record<string, string | undefined> = {
    [CORREO_TRAMITADORA_DEMO]: correos.tramitadora,
    [CORREO_ADMIN_DEMO]: correos.admin,
  };
  const usuarios = USUARIOS.map((u, i) => ({
    ...u,
    ...mapeoLanzadera(i, u.email),
    email: sustituto[u.email] ?? u.email,
    demo: u.email in sustituto,
    sinMapeo: conPase && !!sustituto[u.email],
  }));
  await db.transaction().execute(async (trx) => {
    if (soloBaseVacia) {
      await sql`SELECT pg_advisory_xact_lock(hashtext('seed-usuarios'))`.execute(trx);
      const alguno = await trx
        .selectFrom("expedientes.usuarios")
        .select("id")
        .limit(1)
        .executeTakeFirst();
      if (alguno) throw new BaseConUsuarios();
      if (await hayDatosLegacy(trx)) throw new BaseConDatosLegacy();
    }
    // Las cuentas de demostración se reconocen por su nombre: si su correo cambió (o vuelve al de
    // ejemplo), se renombra la misma fila, así no queda una cuenta con el correo anterior y su id
    // (sesiones, auditoría) se conserva.
    for (const u of usuarios.filter((x) => x.demo)) {
      await trx
        .updateTable("expedientes.usuarios")
        .set({ email: u.email })
        .where("nombre", "=", u.nombre)
        .where("es_admin", "=", u.esAdmin)
        .where("email", "<>", u.email)
        .execute();
    }
    // El mapeo es único (id y usuario de red sin mayúsculas): se libera el de las filas que se van a
    // reasignar (relleno de 0009 en otro orden, correos renombrados) antes de asignar el definitivo.
    await trx
      .updateTable("expedientes.usuarios")
      .set({ id_lanzadera: null, usuario_red: null })
      .where((eb) =>
        eb.or([
          eb(
            "email",
            "in",
            usuarios.filter((u) => !u.sinMapeo).map((u) => u.email),
          ),
          eb(
            "id_lanzadera",
            "in",
            usuarios.map((u) => u.id_lanzadera),
          ),
          eb(
            eb.fn("lower", ["usuario_red"]),
            "in",
            usuarios.map((u) => u.usuario_red.toLowerCase()),
          ),
        ]),
      )
      .execute();
    for (const u of usuarios) {
      const fila = {
        nombre: u.nombre,
        cargo: u.cargo,
        perfil: u.perfil,
        es_admin: u.esAdmin,
        password_hash: u.esAdmin ? passwordHashAdmin : passwordHash,
        fallos_login: 0,
        bloqueado_hasta: null,
        ...(!u.sinMapeo && { id_lanzadera: u.id_lanzadera, usuario_red: u.usuario_red }),
      };
      await trx
        .insertInto("expedientes.usuarios")
        .values({ email: u.email, ...fila })
        .onConflict((oc) => oc.column("email").doUpdateSet(fila))
        .execute();
    }
  });
}
