export type OrdenConfirmacion =
  | "alta-persona"
  | "editar-datos-persona"
  | "cambiar-permisos-persona"
  | "quitar-permisos-persona";

export type EstadoConfirmacion = "pendiente" | "confirmada" | "rechazada" | "caducada" | "obsoleta";

export type ConfirmacionCreada = {
  codigo: "confirmacion_pendiente";
  confirmacionId: number;
  caducaEn: string;
  mensaje: string;
};

export type ConfirmacionPendienteResumen = {
  id: number;
  aplicacion: string;
  texto: string;
  creadoEn: string;
  caducaEn: string;
};

export type ListaConfirmaciones = {
  confirmaciones: ConfirmacionPendienteResumen[];
};

export type DetalleConfirmacion = {
  id: number;
  orden: OrdenConfirmacion;
  aplicacion: string;
  texto: string;
  estado: EstadoConfirmacion;
  creadoEn: string;
  caducaEn: string;
  resueltoEn: string | null;
};

export type ConfirmacionRechazada = {
  confirmacionId: number;
  estado: "rechazada";
};

export type ConfirmacionConfirmada = {
  confirmacionId: number;
  estado: "confirmada";
  resultado: Record<string, unknown>;
};
