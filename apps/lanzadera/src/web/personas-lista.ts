import type { PermisosLectura } from "../shared/personas";

/** Las iniciales con las que se representa a una persona en la lista. */
export const iniciales = (nombre: string) =>
  nombre
    .split(" ")
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0])
    .join("")
    .toUpperCase();

/** Qué significan los permisos guardados de una persona a la que no se le pueden cambiar. */
export function explicacionPermisos(
  { administrador, activado }: Pick<PermisosLectura, "administrador" | "activado">,
  sinCuenta: boolean,
): string {
  const frases: string[] = [];
  if (sinCuenta) {
    frases.push("No tiene cuenta en la web: estos son sus permisos en la Lanzadera de Access.");
  }
  if (administrador) {
    frases.push(
      activado
        ? "Es una persona administradora global: entra en todas las aplicaciones aunque no tenga ningún permiso marcado."
        : "Ahora no puede entrar; si se reactivara, entraría en todas las aplicaciones aunque no tenga ningún permiso marcado, porque es administradora global.",
    );
  } else if (!activado) {
    frases.push("Ahora no puede entrar: son los permisos que tendría si se reactivara.");
  }
  return frases.join(" ");
}
