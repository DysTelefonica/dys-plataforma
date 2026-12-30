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

export type Bloque = {
  id: string;
  titulo: string;
  entradas: readonly Entrada[];
};

export const ROLES_APGEDYS: Record<Me["rol"], string> = {
  administrador: "Administrador",
  calidad: "Calidad",
  economia: "Economía",
  secretaria: "Secretaría",
  tecnico: "Técnico",
};

/** Unified APGEDYS functional blocks derived from the official function catalog (`a2`–`a9`). */
export const BLOQUES_APGEDYS: readonly Bloque[] = [
  {
    id: "ambito-tecnico",
    titulo: "Ámbito técnico",
    entradas: [
      {
        nombre: "DPDs",
        descripcion: "Alta, detalle y seguimiento técnico de Documentos de Prestación de Depósito.",
        icono: "file",
      },
      {
        nombre: "Facturación y visado técnico",
        descripcion: "Facturación técnica, visado técnico y pagos técnicos.",
        icono: "check",
      },
      {
        nombre: "Expedientes, ofertas y visado documental",
        descripcion: "Expedientes, proyectos, ofertas, recepción y visado documental.",
        icono: "clip",
      },
      {
        nombre: "Consultas, informes y anexos técnicos",
        descripcion: "Suministradores, consultas, informes de valoración y anexos técnicos.",
        icono: "search",
      },
    ],
  },
  {
    id: "ambito-economico",
    titulo: "Ámbito económico",
    entradas: [
      {
        nombre: "Proyectos y pedidos",
        descripcion: "Gestión económica de proyectos, solicitudes SRM y pedidos.",
        icono: "layers",
      },
      {
        nombre: "Cestas, condicionamientos y adjudicación",
        descripcion: "Cestas de compra, condicionamientos y cartas de adjudicación.",
        icono: "batch",
      },
      {
        nombre: "Facturación, pagos NoDYS y GTV",
        descripcion:
          "Facturación a clientes y proveedores, pagos NoDYS, orden de pago y compras generales GTV.",
        icono: "book",
      },
      {
        nombre: "Suministradores, provisiones y tareas",
        descripcion: "Suministradores económicos, calendario de provisiones y tareas pendientes.",
        icono: "clock",
      },
    ],
  },
];

/** Returns the APGEDYS blocks and entries visible for the given role. */
export function bloquesParaRol(rol: Me["rol"]): readonly Bloque[] {
  return BLOQUES_APGEDYS.map((bloque) => ({
    ...bloque,
    entradas: bloque.entradas.filter((entrada) => !entrada.roles || entrada.roles.includes(rol)),
  })).filter((bloque) => bloque.entradas.length > 0);
}
