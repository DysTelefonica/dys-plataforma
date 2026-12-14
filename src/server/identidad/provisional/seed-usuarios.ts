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

/** Deja los usuarios sintéticos en su estado inicial (también sin bloqueos); se puede repetir. `passwordAdmin` es la de los administradores. */
export async function sembrarUsuarios(
  db: Kysely<Database>,
  password: string = PASSWORD_DEV,
  passwordAdmin: string = PASSWORD_DEV,
): Promise<void> {
  const passwordHash = await hash(password);
  const passwordHashAdmin = await hash(passwordAdmin);
  await db.transaction().execute(async (trx) => {
    for (const u of USUARIOS) {
      const fila = {
        nombre: u.nombre,
        cargo: u.cargo,
        perfil: u.perfil,
        es_admin: u.esAdmin,
        password_hash: u.esAdmin ? passwordHashAdmin : passwordHash,
        fallos_login: 0,
        bloqueado_hasta: null,
      };
      await trx
        .insertInto("expedientes.usuarios")
        .values({ email: u.email, ...fila })
        .onConflict((oc) => oc.column("email").doUpdateSet(fila))
        .execute();
    }
  });
}
