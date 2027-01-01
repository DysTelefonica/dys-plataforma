import type { Me } from "../shared/me";
import type { NombreIcono } from "./Icon";

/** Navigation entries shared by the sidebar menu and the home cards. */
export type Entrada = {
  nombre: string;
  icono: NombreIcono;
  descripcion: string;
  ruta: string;
  /** When omitted, visible to all authorized roles. */
  roles?: readonly Me["rol"][];
  /** With the number of pending tasks beside its name. */
  contador?: true;
};

export const SECCIONES_CONDOR: readonly Entrada[] = [
  {
    nombre: "Solicitudes",
    descripcion:
      "Busque solicitudes por código, expediente, tipo, estado, suministrador o persona responsable.",
    icono: "file",
    ruta: "/solicitudes",
    roles: ["administrador", "calidad"],
  },
  {
    nombre: "Mis solicitudes",
    descripcion: "Consulte las solicitudes de los expedientes de los que usted es responsable.",
    icono: "file",
    ruta: "/solicitudes",
    roles: ["tecnico"],
  },
  {
    nombre: "Tareas pendientes",
    descripcion: "Consulte solo las solicitudes pendientes para su perfil.",
    icono: "clock",
    ruta: "/solicitudes?soloPendientes=true",
    contador: true,
  },
  {
    nombre: "Peticiones de sub-suministradores",
    descripcion:
      "Busque peticiones por sub-suministrador, expediente, fecha de alta, resultado, vinculación o responsable de calidad.",
    icono: "clip",
    ruta: "/peticiones",
  },
];

/** The options of `frm0OtrosAdmin` at 26be0a2, which only the Administrador opens. */
const ADMINISTRACION: readonly Entrada[] = [
  {
    nombre: "Registro de cambios",
    descripcion: "Consulte qué datos se han cambiado, quién lo hizo y cuándo.",
    icono: "book",
    ruta: "/registros/cambios",
  },
  {
    nombre: "Registro de errores",
    descripcion: "Consulte los errores de la aplicación, con su descripción y su contexto.",
    icono: "alert",
    ruta: "/registros/errores",
  },
  {
    nombre: "Expedientes",
    descripcion:
      "Busque expedientes con PECAL por código, nemotécnico, responsable de calidad o responsable técnico.",
    icono: "layers",
    ruta: "/expedientes",
  },
];

/** Two entries open the list and its records: «Tareas pendientes» is the current one only while that filter is on. */
export function esActual(ruta: string, pathname: string, search: string): boolean {
  const [camino, propia] = ruta.split("?");
  const pendientes = (consulta?: string) =>
    new URLSearchParams(consulta).get("soloPendientes") === "true";
  const dentro = pathname === camino || pathname.startsWith(`${camino}/`);
  return dentro && pendientes(propia) === pendientes(search);
}

/** Returns the Condor sections visible for the given role. */
export function seccionesParaRol(rol: Me["rol"]): readonly Entrada[] {
  return SECCIONES_CONDOR.filter((entrada) => !entrada.roles || entrada.roles.includes(rol));
}

export const administracionParaRol = (rol: Me["rol"]): readonly Entrada[] =>
  rol === "administrador" ? ADMINISTRACION : [];
