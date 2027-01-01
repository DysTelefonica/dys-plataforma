import type { PermisosAplicacion } from "../shared/permisos";
import type { FichaConCuenta } from "../shared/personas";

export const SIN_DATOS = "Sin datos";
export const NUNCA_CADUCA = "Contraseña: nunca caduca";

/** De «2029-05-03» a «03/05/2029», sin pasar por `Date`: no hay hora ni zona que pueda cambiar el día. */
export function fechaLegible(fecha: string): string {
  const [anio, mes, dia] = fecha.split("-");
  return `${dia}/${mes}/${anio}`;
}

const siNo = (valor: boolean) => (valor ? "Sí" : "No");

/** El aviso del Access («Faltan N días para que su Pass expire»), para la contraseña de la web. `null`: nunca caduca. */
function textoCaducidad(dias: number | null, propia: boolean): string {
  const resto = `contraseña de la Lanzadera web${propia ? "" : " de esta persona"}`;
  const sujeto = `${propia ? "Su" : "La"} ${resto}`;
  if (dias === null) return `${sujeto} nunca caduca.`;
  if (dias === 0) return `${sujeto} caduca hoy.`;
  const cuantos = Math.abs(dias) === 1 ? "1 día" : `${Math.abs(dias)} días`;
  if (dias < 0) return `${sujeto} caducó hace ${cuantos}.`;
  return `${dias === 1 ? "Falta" : "Faltan"} ${cuantos} para que caduque ${propia ? "su" : "la"} ${resto}.`;
}

/**
 * Los datos de una ficha tal como se enseñan, en orden. «Administrador global» es la marca de la persona; el
 * permiso de una aplicación se llama de otra forma (`permisosLegibles`). No incluye nada propio de Access.
 * `propia`: quien la ve es esa persona.
 */
export function filasDeFicha(
  f: FichaConCuenta,
  propia = false,
): { etiqueta: string; valor: string }[] {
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
    ...(f.diasContrasena === undefined
      ? []
      : [
          {
            etiqueta: "Caducidad de la contraseña",
            valor: textoCaducidad(f.diasContrasena, propia),
          },
        ]),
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
