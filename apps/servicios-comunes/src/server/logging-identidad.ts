import type { UserLogContext } from "@dys/registro";
import type { Identidad } from "./identidad.js";

/** Quién hace la petición, para el registro: identificadores, papel y modo. Los nombres y correos no se registran. */
export function userContextFromIdentity(identidad: Identidad | null): UserLogContext | undefined {
  if (!identidad) return undefined;
  const user: UserLogContext = {
    id: identidad.usuarioId,
    roles: identidad.adminGeneral ? ["admin_general"] : [],
  };
  if (identidad.suplantacion) {
    user.actor_id = identidad.suplantacion.actor.id;
    user.impersonation_mode = identidad.suplantacion.modo;
  }
  return user;
}
