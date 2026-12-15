import { z } from "zod";

export const perfilSchema = z.enum(["Consulta", "Tramitación", "Responsable"]);

export type Perfil = z.infer<typeof perfilSchema>;

/**
 * Los permisos del legacy: «Tramitador» (administrador de la aplicación, con todo el control del
 * producto) y «Técnico» (solo lectura). Los perfiles que guarda la web no cambian; esto es la
 * traducción interna. No es el administrador de plataforma de «Ver como» (`es_admin`).
 */
export type Permiso = "Tramitador" | "Técnico";

export function permisoDe(perfil: Perfil): Permiso {
  return perfil === "Consulta" ? "Técnico" : "Tramitador";
}

/** El `EsAdministrador` del legacy: control total del producto (por ejemplo, las empresas del expediente y Entidades). */
export const esTramitador = (perfil: Perfil): boolean => permisoDe(perfil) === "Tramitador";
