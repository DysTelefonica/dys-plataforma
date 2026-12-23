import type { UserLogContext } from "@dys/registro";
import type { Identidad } from "./identidad/puerto.js";

export function userContextFromIdentity(identidad: Identidad | null): UserLogContext | undefined {
  if (!identidad) return undefined;
  const roles = identidad.esAdmin ? [identidad.perfil, "admin"] : [identidad.perfil];
  const user: UserLogContext = {
    id: identidad.usuarioId,
    name: identidad.nombre,
    roles,
  };
  if (identidad.suplantacion) {
    user.actor_id = identidad.suplantacion.actor.id;
    user.actor_name = identidad.suplantacion.actor.nombre;
    user.impersonation_mode = identidad.suplantacion.modo;
  }
  return user;
}
