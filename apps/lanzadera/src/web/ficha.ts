import type { PermisosAplicacion } from "../shared/permisos";
import type { FichaPersona } from "../shared/personas";

export const SIN_DATOS = "Sin datos";
export const NUNCA_CADUCA = "Contraseña: nunca caduca";

/** De «2029-05-03» a «03/05/2029», sin pasar por `Date`: no hay hora ni zona que pueda cambiar el día. */
export function fechaLegible(fecha: string): string {
  const [anio, mes, dia] = fecha.split("-");
  return `${dia}/${mes}/${anio}`;
}

const siNo = (valor: boolean) => (valor ? "Sí" : "No");

/**
 * Los datos de una ficha tal como se enseñan, en orden. «Administrador global» es la marca de la persona; el
 * permiso de una aplicación se llama de otra forma (`permisosLegibles`). No incluye nada propio de Access.
 */
export function filasDeFicha(f: FichaPersona): { etiqueta: string; valor: string }[] {
  const texto = (valor: string | null) => valor ?? SIN_DATOS;
  const fecha = (valor: string | null) => (valor ? fechaLegible(valor) : SIN_DATOS);
  return [
    { etiqueta: "Nombre", valor: texto(f.nombre) },
    { etiqueta: "Correo electrónico", valor: texto(f.correo) },
    { etiqueta: "Matrícula", valor: texto(f.matricula) },
    { etiqueta: "Teléfono", valor: texto(f.telefono) },
    { etiqueta: "Móvil", valor: texto(f.movil) },
    { etiqueta: "Usuario de red", valor: texto(f.usuarioRed) },
    { etiqueta: "Administrador global", valor: siNo(f.administrador) },
    {
      etiqueta: "Activado",
      // Bloqueada (también desde Access) y sin baja: se dice desde cuándo, igual que la lista la marca desactivada.
      valor:
        !f.activado && f.fechaBloqueo && !f.fechaBaja
          ? `Bloqueada desde el ${fechaLegible(f.fechaBloqueo)}`
          : siNo(f.activado),
    },
    { etiqueta: NUNCA_CADUCA, valor: siNo(f.nuncaCaduca) },
    { etiqueta: "Fecha de alta", valor: fecha(f.fechaAlta) },
    { etiqueta: "Fecha de baja", valor: fecha(f.fechaBaja) },
    { etiqueta: "Fecha de bloqueo", valor: fecha(f.fechaBloqueo) },
    { etiqueta: "Responsable", valor: texto(f.responsable) },
  ];
}

/** Los permisos de una aplicación, con los nombres de la pantalla de permisos. */
const ETIQUETAS: { clave: keyof PermisosAplicacion; etiqueta: string }[] = [
  { clave: "EsUsuarioAdministrador", etiqueta: "Tramita todas las funciones" },
  { clave: "EsUsuarioCalidad", etiqueta: "Calidad" },
  { clave: "EsUsuarioEconomia", etiqueta: "Economía" },
  { clave: "EsUsuarioSecretaria", etiqueta: "Secretaría" },
  { clave: "EsUsuarioTecnico", etiqueta: "Técnico" },
  { clave: "EsUsuarioCalidadAvisos", etiqueta: "Avisos de calidad" },
  { clave: "EsUsuarioSinAcceso", etiqueta: "Sin acceso" },
];

export function permisosLegibles(permisos: PermisosAplicacion | null): string {
  const marcados = ETIQUETAS.filter((e) => permisos?.[e.clave]).map((e) => e.etiqueta);
  return marcados.length > 0 ? marcados.join(", ") : "Sin permisos";
}
