import {
  type AltaProyecto,
  altaProyectoSchema,
  type CampoAlta,
  type ExpedienteElegible,
  MENSAJES_ALTA,
  type PersonaElegible,
  type RechazoAlta,
} from "../shared/alta-proyecto";

/* Las reglas del formulario del alta, sin nada de React. */

/** Como están en los controles: lo que falta es un texto vacío. */
export type ValoresAlta = Record<CampoAlta, string>;
export type ErroresAlta = RechazoAlta["campos"];
export type DatosAlta = { valores: ValoresAlta; errores: ErroresAlta };

/** En el orden en que se rellenan. */
export const CAMPOS_ALTA = Object.keys(MENSAJES_ALTA) as CampoAlta[];

// `sv-SE` da la fecha como AAAA-MM-DD.
const DIA_EN_MADRID = new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Madrid" });

/** Todo vacío, con la apertura de hoy. */
export const valoresIniciales = (): ValoresAlta => ({
  ...(Object.fromEntries(CAMPOS_ALTA.map((c) => [c, ""])) as ValoresAlta),
  fechaApertura: DIA_EN_MADRID.format(new Date()),
});

/** Lo que se envía, o todo lo que falta o no vale, con las reglas y los mensajes del servidor. */
export function comprobarAlta(valores: ValoresAlta): { alta?: AltaProyecto; errores: ErroresAlta } {
  const { data, error } = altaProyectoSchema.safeParse(valores);
  const errores: ErroresAlta = {};
  for (const { path } of error?.issues ?? []) {
    const campo = path[0] as CampoAlta;
    errores[campo] = MENSAJES_ALTA[campo];
  }
  return { alta: data, errores };
}

/** Cambia esos campos; el error de cada uno se quita si ya está bien. */
export function cambiarAlta(
  { valores, errores }: DatosAlta,
  cambios: Partial<ValoresAlta>,
): DatosAlta {
  const nuevos = { ...valores, ...cambios };
  const siguen = comprobarAlta(nuevos).errores;
  return {
    valores: nuevos,
    errores: Object.fromEntries(
      Object.entries(errores).filter(([c]) => !(c in cambios) || c in siguen),
    ),
  };
}

/**
 * Lo que cambia al elegir un expediente. Lo que él no tiene se queda como estaba, y si su responsable de Calidad ya no
 * se ofrece, hay que elegir otro.
 */
export function cambiosDeExpediente(
  { id, responsableCalidad, jefeProyecto }: ExpedienteElegible,
  calidad: PersonaElegible[],
): Partial<ValoresAlta> {
  const cambios: Partial<ValoresAlta> = { idExpediente: String(id) };
  if (responsableCalidad) {
    const seOfrece = calidad.some(({ valor }) => valor === responsableCalidad.valor);
    cambios.responsableCalidad = seOfrece ? responsableCalidad.valor : "";
  }
  if (jefeProyecto) cambios.jefeProyecto = jefeProyecto.valor;
  return cambios;
}

export type CambioControl = { a: "Sí" | "No"; cambios: Partial<ValoresAlta>; pregunta?: string };

/** Lo que cambia al decir si requiere control de eficacia y, si se pierde algo escrito, lo que se pregunta antes. */
export function cambioDeControl(v: ValoresAlta, a: CambioControl["a"]): CambioControl {
  if (a === "Sí") {
    return {
      a,
      cambios: { requiereControlEficacia: a, motivoNoRequiereControlEficacia: "" },
      pregunta: v.motivoNoRequiereControlEficacia.trim()
        ? "Ya existen motivos de No Requiere Control de Eficacia. Al cambiar a «Sí» se perderán. ¿Continuar?"
        : undefined,
    };
  }
  return {
    a,
    cambios: { requiereControlEficacia: a, fechaPrevistaControlEficacia: "", controlEficacia: "" },
    pregunta:
      v.fechaPrevistaControlEficacia || v.controlEficacia.trim()
        ? "Ya existen datos del Control de Eficacia. Al cambiar a «No» se perderán. ¿Continuar?"
        : undefined,
  };
}

/** «NEMOTÉCNICO (CÓDIGO)». */
export const nombreExpediente = ({ nemotecnico, codexp }: ExpedienteElegible): string =>
  nemotecnico && codexp ? `${nemotecnico} (${codexp})` : nemotecnico || codexp;
