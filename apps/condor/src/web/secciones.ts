import type { Me } from "../shared/me";
import type { NombreIcono } from "./Icon";

/** Navigation entries shared by the sidebar menu and the home cards. */
export type Entrada = {
  nombre: string;
  icono: NombreIcono;
  descripcion: string;
  /** Only entries already implemented carry a route. */
  ruta?: string;
  /** When omitted, visible to all authorized roles. */
  roles?: readonly Me["rol"][];
};

export const SECCIONES_CONDOR: readonly Entrada[] = [
  {
    nombre: "Solicitudes",
    descripcion:
      "Consulte y tramite solicitudes PC, CD_CA, CD_CA_SUB y PC_SUB según su estado y perfil.",
    icono: "file",
    ruta: "/solicitudes",
  },
  {
    nombre: "Peticiones a subcontratistas",
    descripcion:
      "Gestione las peticiones de subcontratista, sus respuestas y la documentación asociada.",
    icono: "clip",
    roles: ["administrador", "calidad"],
  },
  {
    nombre: "Consultas",
    descripcion: "Busque solicitudes por expediente, código, tipo, estado o persona responsable.",
    icono: "search",
  },
  {
    nombre: "Administración",
    descripcion:
      "Consulte registros operativos y opciones de mantenimiento reservadas al perfil Administrador.",
    icono: "lock",
    roles: ["administrador"],
  },
];

/** Returns the Condor sections visible for the given role. */
export function seccionesParaRol(rol: Me["rol"]): readonly Entrada[] {
  return SECCIONES_CONDOR.filter((entrada) => !entrada.roles || entrada.roles.includes(rol));
}
