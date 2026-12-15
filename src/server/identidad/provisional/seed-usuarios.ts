import { hash } from "@node-rs/argon2";
import type { Kysely } from "kysely";
import type { Perfil } from "../../../shared/perfil.js";
import type { Database } from "../../db.js";
import { PERSONAS } from "../../seed-datos.js";

/** Contraseña de desarrollo de todos los usuarios sintéticos (tramitadoras y administradores). Solo local y pruebas. */
export const PASSWORD_DEV = "CONTRASENA-DE-PRUEBA";

type Usuario = {
  email: string;
  nombre: string;
  cargo: string;
  perfil: Perfil;
  esAdmin: boolean;
};

/** Las personas sintéticas del seed (los responsables de los expedientes): Mis tareas podrá filtrar por su nombre. */
const TRAMITADORAS: Usuario[] = PERSONAS.map((p, i) => {
  const perfil: Perfil =
    i < 2 ? "Responsable" : i >= PERSONAS.length - 3 ? "Consulta" : "Tramitación";
  return {
    email: p.correo,
    nombre: p.nombre,
    cargo: perfil === "Responsable" ? "Responsable de contratación" : "Contratación",
    perfil,
    esAdmin: false,
  };
});

const ADMINISTRADORES: Usuario[] = [
  ["persona.prueba01@ejemplo.invalid", "Persona Prueba01"],
  ["persona.prueba02@ejemplo.invalid", "Persona Prueba02"],
].map(([email, nombre]) => ({
  email: email as string,
  nombre: nombre as string,
  cargo: "Administración de la plataforma",
  perfil: "Responsable",
  esAdmin: true,
}));

export const USUARIOS: readonly Usuario[] = [...TRAMITADORAS, ...ADMINISTRADORES];

/** Los ids sintéticos de la Lanzadera empiezan aquí: un rango reservado que no choca con ningún id real. */
export const ID_LANZADERA_BASE = 900000;

/** Mapeo sintético y estable: orden en `USUARIOS` y parte local del correo de ejemplo (nunca el de un usuario de red real). */
const mapeoLanzadera = (indice: number, emailEjemplo: string) => ({
  id_lanzadera: ID_LANZADERA_BASE + indice + 1,
  usuario_red: emailEjemplo.split("@")[0] as string,
});

/** Las dos cuentas de demostración cuyo correo se puede cambiar (SEED_TRAMITADORA_EMAIL, SEED_ADMIN_EMAIL). */
export const CORREO_TRAMITADORA_DEMO = "persona.prueba06@ejemplo.invalid";
export const CORREO_ADMIN_DEMO = "persona.prueba01@ejemplo.invalid";

/** Correos que sustituyen a los de las cuentas de demostración; ausente = el de ejemplo. */
export type CorreosDemo = { tramitadora?: string; admin?: string };

/** Deja los usuarios sintéticos en su estado inicial (también sin bloqueos); se puede repetir. `passwordAdmin` es la de los administradores. */
export async function sembrarUsuarios(
  db: Kysely<Database>,
  password: string = PASSWORD_DEV,
  passwordAdmin: string = PASSWORD_DEV,
  correos: CorreosDemo = {},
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
  }));
  await db.transaction().execute(async (trx) => {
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
            usuarios.map((u) => u.email),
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
        id_lanzadera: u.id_lanzadera,
        usuario_red: u.usuario_red,
      };
      await trx
        .insertInto("expedientes.usuarios")
        .values({ email: u.email, ...fila })
        .onConflict((oc) => oc.column("email").doUpdateSet(fila))
        .execute();
    }
  });
}
