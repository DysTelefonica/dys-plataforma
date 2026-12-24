import type { UserLogContext } from "@dys/registro";
import type { Identidad } from "./identidad.js";

export function userContextFromIdentity(identidad: Identidad | null): UserLogContext | undefined {
  if (!identidad) return undefined;
  const user: UserLogContext = {
    id: identidad.usuarioId,
    name: identidad.nombre,
    roles: identidad.adminGeneral ? ["admin_general"] : [],
  };
  if (identidad.suplantacion) {
    user.actor_id = identidad.suplantacion.actor.id;
    user.actor_name = identidad.suplantacion.actor.nombre;
    user.impersonation_mode = identidad.suplantacion.modo;
  }
  return user;
}
