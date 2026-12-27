import {
  type AltaProyecto,
  altaProyectoSchema,
  type CampoAlta,
  DETECTADO_POR,
  ENTIDADES_RESPONSABLES,
  type ExpedienteElegible,
  MENSAJES_ALTA,
  type OpcionesAlta,
  type PersonaElegible,
  type RechazoAlta,
  textoDetectadoPor,
} from "../shared/alta-proyecto";
import { iguales } from "./definir-busqueda";

/* Las reglas del formulario del alta, sin nada de React. */

/** Como están en los controles: lo que falta es un texto vacío. */
export type ValoresAlta = Record<CampoAlta, string>;
export type ErroresAlta = RechazoAlta["campos"];
export type DatosAlta = { valores: ValoresAlta; errores: ErroresAlta };

/* Lo mismo en cualquier formulario de una no conformidad: también en los de auditoría. */
export type Errores<V> = Partial<Record<keyof V, string>>;
export type Datos<V> = { valores: V; errores: Errores<V> };

/** En el orden en que se rellenan. */
export const CAMPOS_ALTA = Object.keys(MENSAJES_ALTA) as CampoAlta[];

/** Como se llama cada uno en el formulario. */
export const ETIQUETAS: Record<CampoAlta, string> = {
  idExpediente: "Expediente",
  descripcion: "Descripción",
  causa: "Causa raíz y análisis",
  idTipo: "Tipología",
  fechaApertura: "Fecha de apertura",
  detectadoPor: "Detectado por",
  entidadResponsable: "Entidad responsable",
  responsableCalidad: "Responsable de Calidad",
  jefeProyecto: "Jefe de proyecto",
  requiereControlEficacia: "¿Requiere control de eficacia?",
  fechaPrevistaControlEficacia: "Fecha prevista del control de eficacia",
  controlEficacia: "Control de eficacia",
  motivoNoRequiereControlEficacia: "Motivo de que no lo requiera",
  vehiculo: "Vehículo",
  concesion: "Condor",
};

// `sv-SE` da la fecha como AAAA-MM-DD.
const DIA_EN_MADRID = new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Madrid" });
export const hoyEnMadrid = (): string => DIA_EN_MADRID.format(new Date());

/** Todo vacío, con la apertura de hoy. */
export const valoresIniciales = (): ValoresAlta => ({
  ...(Object.fromEntries(CAMPOS_ALTA.map((c) => [c, ""])) as ValoresAlta),
  fechaApertura: hoyEnMadrid(),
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
export function cambiarDatos<V>(
  { valores, errores }: Datos<V>,
  cambios: Partial<V>,
  comprobar: (valores: V) => { errores: Errores<V> },
): Datos<V> {
  const nuevos = { ...valores, ...cambios };
  const siguen = comprobar(nuevos).errores;
  return {
    valores: nuevos,
    errores: Object.fromEntries(
      Object.entries(errores).filter(([c]) => !(c in cambios) || c in siguen),
    ) as Errores<V>,
  };
}
export const cambiarAlta = (datos: DatosAlta, cambios: Partial<ValoresAlta>): DatosAlta =>
  cambiarDatos(datos, cambios, comprobarAlta);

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

export type Opcion = { valor: string | number; texto: string };
/** Las de cada campo que se elige de una lista. */
export type Listas = Partial<Record<CampoAlta, Opcion[]>>;

const personas = (xs: PersonaElegible[]) => xs.map((p) => ({ valor: p.valor, texto: p.nombre }));

/** Lo guardado que ya no se ofrece se ofrece también, como valor actual: se puede dejar. */
export function listas(
  { tipos, calidad, jefes }: OpcionesAlta,
  actuales?: Partial<ValoresAlta>,
): Listas {
  const deHoy: Listas = {
    idTipo: tipos.map((t) => ({ valor: t.id, texto: t.nombre })),
    detectadoPor: DETECTADO_POR.map((valor) => ({ valor, texto: textoDetectadoPor(valor) })),
    entidadResponsable: iguales(ENTIDADES_RESPONSABLES),
    responsableCalidad: personas(calidad),
    jefeProyecto: personas(jefes),
  };
  const conActual = ([campo, opciones]: [string, Opcion[]]) => {
    const actual = actuales?.[campo as CampoAlta];
    if (!actual || opciones.some((o) => String(o.valor) === actual)) return [campo, opciones];
    // Un usuario de red puede estar guardado con otras mayúsculas.
    const parecida = opciones.find((o) => String(o.valor).toLowerCase() === actual.toLowerCase());
    const texto = parecida?.texto ?? (campo === "idTipo" ? `Tipo ${actual}` : actual);
    return [campo, [{ valor: actual, texto: `${texto} (valor actual)` }, ...opciones]];
  };
  return Object.fromEntries(Object.entries(deHoy).map(conActual));
}

/** «NEMOTÉCNICO (CÓDIGO)». */
export const nombreExpediente = ({ nemotecnico, codexp }: ExpedienteElegible): string =>
  nemotecnico && codexp ? `${nemotecnico} (${codexp})` : nemotecnico || codexp;
