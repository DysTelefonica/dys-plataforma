/**
 * Los estados de `tbexpedientes.estado`. La columna guarda los TÍTULOS de `Entorno.ColEstadosTitulo`
 * (`classes/Entorno.cls:1535-1567`), no los identificadores de `ColEstados` (`EnEjecucion`, `EnGarantia`):
 * `Expediente.ESTADOCalculadoTexto` (`classes/Expediente.cls:618-632`) escribe el título y
 * `ExpedienteOperaciones.cls:79,386-387` lo guarda en `ESTADO` (si está vacío no escribe nada: queda NULL).
 * El orden es el del combo del legacy (`RellenarComboEstado`, `FUNCIONES UTILES.bas:83-107`).
 * `tbestados` tiene otros textos y no es la fuente (docs/defectos-legacy.md).
 */
export const ESTADOS_TITULO = [
  "PreOferta",
  "Oferta",
  "Adjudicada",
  "Ejecución",
  "Garantía",
  "Cerrado",
  "Desestimado",
  "Perdido",
  "NoAPlica",
  "Desconocido",
] as const;
export type EstadoTitulo = (typeof ESTADOS_TITULO)[number];

/** El texto que se muestra, indexado por el valor guardado. */
export const ESTADO_TEXTO: Readonly<Record<EstadoTitulo, string>> = {
  PreOferta: "Preoferta",
  Oferta: "Oferta",
  Adjudicada: "Adjudicada",
  Ejecución: "En ejecución",
  Garantía: "En garantía",
  Cerrado: "Cerrado",
  Desestimado: "Desestimado",
  Perdido: "Perdido",
  NoAPlica: "No aplica",
  Desconocido: "Desconocido",
};
