import type { AplicacionVisible } from "../shared/me.js";
import type { Aplicacion } from "./config.js";
import type { Identidad } from "./identidad.js";

/**
 * Las aplicaciones configuradas sobre las que la persona trabaja: todas para el administrador
 * general; si no, aquellas donde tiene el permiso de tramitador de su entrada y no está sin acceso.
 */
export function aplicacionesVisibles(
  identidad: Identidad,
  aplicaciones: readonly Aplicacion[],
): AplicacionVisible[] {
  return aplicaciones
    .filter((aplicacion) => {
      if (identidad.adminGeneral) return true;
      const permisos = identidad.permisosPorAplicacion[aplicacion.clave];
      return permisos?.[aplicacion.permisoTramitador] === true && !permisos.EsUsuarioSinAcceso;
    })
    .map(({ clave, nombre, repositorio }) => ({ clave, nombre, repositorio }));
}
