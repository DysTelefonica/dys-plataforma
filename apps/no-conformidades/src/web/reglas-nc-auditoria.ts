import { TITULOS_TIPO, type TipoNcAuditoria } from "../shared/auditorias";
import { MENSAJES_DOCUMENTO } from "../shared/documentos-proyecto";
import {
  altaNcAuditoriaSchema,
  type CampoNcAuditoria,
  type EdicionNcAuditoria,
  MENSAJES_NC_AUDITORIA,
  type NcAuditoriaCreada,
  type NcAuditoriaGuardada,
  type OpcionesAltaNcAuditoria,
  type ValoresNcAuditoria,
} from "../shared/escritura-nc-auditoria";
import { type Errores, hoyEnMadrid, type Opcion } from "./alta";
import { iguales } from "./definir-busqueda";
import { fusionarCampos, igualSegun, ocultosDelControl, PLAN } from "./reglas-edicion";

/* Las reglas del alta y de la edición de una no conformidad de auditoría, sin nada de React. */

/** En el orden en que se rellenan. */
export const CAMPOS_NC: CampoNcAuditoria[] = [
  ...(["tipo", "descripcion", "causa", "puntoNorma", "responsable", "fechaApertura"] as const),
  ...(["requiereAccion", "motivoNoAccion"] as const),
  ...(["requiereControlEficacia", "motivoNoRequiereControlEficacia"] as const),
  ...(["fechaPrevistaControlEficacia", "controlEficacia"] as const),
];

/** Como se llama cada uno en el formulario. */
export const ETIQUETAS_NC: Record<CampoNcAuditoria, string> = {
  tipo: "Tipo",
  descripcion: "Descripción",
  causa: "Causa raíz y análisis",
  puntoNorma: "Punto de la norma",
  responsable: "Responsable de la implantación",
  fechaApertura: "Fecha de apertura",
  requiereAccion: "¿Requiere acciones correctivas?",
  motivoNoAccion: "Motivo de que no requiera acciones correctivas",
  requiereControlEficacia: "¿Requiere control de eficacia?",
  motivoNoRequiereControlEficacia: "Motivo de que no lo requiera",
  fechaPrevistaControlEficacia: "Fecha prevista del control de eficacia",
  controlEficacia: "Control de eficacia",
};

/** En el alta se dice además de qué auditoría es. */
export type ValoresAltaNc = ValoresNcAuditoria & { auditoria: string };

/** Todo vacío, con la apertura de hoy y la auditoría desde la que se viene. */
export const valoresInicialesNc = (auditoria: string): ValoresAltaNc => ({
  ...(Object.fromEntries(CAMPOS_NC.map((c) => [c, ""])) as ValoresNcAuditoria),
  fechaApertura: hoyEnMadrid(),
  auditoria,
});

/** Lo que no se ve según lo que se ha contestado. */
const ocultos = (v: ValoresNcAuditoria): CampoNcAuditoria[] => [
  ...(v.requiereAccion === "No" ? [] : (["motivoNoAccion"] as const)),
  ...ocultosDelControl(v.requiereControlEficacia),
];

/** Lo que no se ve se pierde solo si cambia la respuesta que lo oculta. */
function aGuardar(v: ValoresNcAuditoria, base: ValoresNcAuditoria): ValoresNcAuditoria {
  const cambia = (c: CampoNcAuditoria) => {
    const respuesta = c === "motivoNoAccion" ? "requiereAccion" : "requiereControlEficacia";
    return v[respuesta] !== base[respuesta];
  };
  return { ...v, ...Object.fromEntries(ocultos(v).map((c) => [c, cambia(c) ? "" : base[c]])) };
}

/** Todo lo que falta o no vale, con las reglas y los mensajes del servidor. */
function comprobar(valores: ValoresNcAuditoria): Errores<ValoresNcAuditoria> {
  const errores: Errores<ValoresNcAuditoria> = {};
  for (const { path, code, message } of altaNcAuditoriaSchema.safeParse(valores).error?.issues ??
    []) {
    const campo = path[0] as CampoNcAuditoria;
    const suyo = code === "too_big" ? MENSAJES_DOCUMENTO.largo : MENSAJES_NC_AUDITORIA[campo];
    errores[campo] ??= code === "custom" ? message : suyo;
  }
  return errores;
}

const VACIA = Object.fromEntries(CAMPOS_NC.map((c) => [c, ""])) as ValoresNcAuditoria;

/** Lo que se envía, o todo lo que falta o no vale. */
export function comprobarAltaNc({ auditoria, ...valores }: ValoresAltaNc): {
  alta?: ValoresNcAuditoria;
  errores: Errores<ValoresAltaNc>;
} {
  const alta = aGuardar(valores, VACIA);
  const errores: Errores<ValoresAltaNc> = {
    ...(auditoria === "" && { auditoria: "Elija la auditoría" }),
    ...comprobar(alta),
  };
  return Object.keys(errores).length > 0 ? { errores } : { alta, errores };
}

/** Sin acciones correctivas no puede haber control de eficacia. `control`, lo que se había contestado antes. */
export const elegirAccion = (a: "Sí" | "No", control: string) => ({
  requiereAccion: a,
  requiereControlEficacia: a === "No" ? "No" : control,
});

const DE_TIPO: Record<TipoNcAuditoria, string> = {
  NC: "las no conformidades",
  OB: "las observaciones",
  OP: "las oportunidades de mejora",
};

export const avisoNumero = (guardado: string, tipo: string, numero: string): string | undefined =>
  tipo === guardado || !(tipo in DE_TIPO)
    ? undefined
    : `Al grabar cambia su número: deja de ser la ${numero} y toma el siguiente de ${DE_TIPO[tipo as TipoNcAuditoria]}.`;

/** Al decir que no requiere acciones. `acciones`, cuántas tiene ya. */
export function avisoCierre(antes: string, ahora: string, acciones: number): string | undefined {
  if (ahora !== "No" || antes === "No") return undefined;
  const suyas =
    acciones === 1
      ? " La acción que ya tiene se conserva."
      : ` Las ${acciones} acciones que ya tiene se conservan.`;
  return `Al grabar quedará cerrada en su fecha de apertura.${acciones > 0 ? suyas : ""}`;
}

export type ListasNc = Record<"tipo" | "puntoNorma" | "responsable", Opcion[]>;

/** Lo guardado que ya no se ofrece se ofrece también, como valor actual: se puede dejar. */
export function listasNc(
  { tipos, puntosNorma, responsables }: OpcionesAltaNcAuditoria,
  actuales?: ValoresNcAuditoria,
): ListasNc {
  const con = (campo: keyof ListasNc, opciones: Opcion[]) => {
    const actual = actuales?.[campo];
    return !actual || opciones.some((o) => o.valor === actual)
      ? opciones
      : [{ valor: actual, texto: `${actual} (valor actual)` }, ...opciones];
  };
  return {
    tipo: con(
      "tipo",
      tipos.map((t) => ({ valor: t.valor, texto: t.nombre })),
    ),
    puntoNorma: con("puntoNorma", iguales(puntosNorma)),
    responsable: con(
      "responsable",
      responsables.map((p) => ({ valor: p.valor, texto: p.nombre })),
    ),
  };
}

const comparable = (punto: string) => punto.trim().replace(/\s+/g, " ").toLowerCase();
/** No está en la lista: al grabar, el servidor lo añade. */
export const esPuntoNuevo = (punto: string, lista: string[]): boolean =>
  !lista.some((p) => comparable(p) === comparable(punto));

export type PartidaNc = {
  /** Lo guardado, tal como lo dio el servidor. */
  base: ValoresNcAuditoria;
  /** Con lo que empieza el formulario. */
  puesto: ValoresNcAuditoria;
};

/** El Access deja abierta la que no requiere acciones y sí control, que ya no se puede guardar: se propone «No». */
export const partirNc = (base: ValoresNcAuditoria): PartidaNc => ({
  base,
  puesto: base.requiereAccion === "No" ? { ...base, requiereControlEficacia: "No" } : base,
});

const igual = igualSegun<CampoNcAuditoria>(altaNcAuditoriaSchema.shape);

export function hayCambiosNc(valores: ValoresNcAuditoria, base: ValoresNcAuditoria): boolean {
  const ahora = aGuardar(valores, base);
  return CAMPOS_NC.some((c) => !igual(c, ahora[c], base[c]));
}

export type CambioNc = { base: ValoresNcAuditoria; valores: ValoresNcAuditoria };

/** Lo que se envía, o lo que falta o no vale. Un tipo antiguo vale si no se cambia. */
export function comprobarEdicionNc(
  valores: ValoresNcAuditoria,
  base: ValoresNcAuditoria,
): { cambio?: CambioNc; errores: Errores<ValoresNcAuditoria> } {
  const ahora = aGuardar(valores, base);
  const errores = comprobar(ahora);
  if (ahora.tipo && ahora.tipo === base.tipo) delete errores.tipo;
  if (Object.keys(errores).length > 0) return { errores };
  // Lo que no se ha tocado va como llegó.
  const enviados = CAMPOS_NC.map((c) => [c, igual(c, ahora[c], base[c]) ? base[c] : ahora[c]]);
  return { cambio: { base, valores: Object.fromEntries(enviados) }, errores };
}

/** Lo que tiene quien edita con lo que ha guardado otra persona en medio. */
export const fusionarNc = (antes: PartidaNc, mio: ValoresNcAuditoria, ahora: PartidaNc) =>
  fusionarCampos<CampoNcAuditoria>(
    {
      campos: CAMPOS_NC,
      igual,
      abre: (campo, valor) => {
        if (campo !== "requiereAccion") return [];
        // Con «No» no puede haber control: quien lo ha cambiado cuenta con «Sí».
        return valor === "No" ? ["motivoNoAccion"] : ["requiereControlEficacia", ...PLAN];
      },
      ocultos,
    },
    { guardado: antes.base, puesto: antes.puesto },
    mio,
    { guardado: ahora.base, puesto: ahora.puesto },
  );

const CERRADA = "Cerrada";
const nombreDe = ({ tipo, numero }: NcAuditoriaCreada, auditoria: string) =>
  `${((TITULOS_TIPO as Record<string, string>)[tipo] ?? "no conformidad").toLowerCase()} ${numero} de ${auditoria}`;
const juntas = (frases: (string | false)[]) => frases.filter(Boolean).join(" ") || undefined;
const QUEDA_CERRADA = "Queda cerrada en su fecha de apertura.";
const puntoAnadido = (v: ValoresNcAuditoria, puntoNuevo: boolean) =>
  puntoNuevo && `«${v.puntoNorma.trim()}» se ha añadido a la lista de puntos de la norma.`;

export const loCreado = (
  creada: NcAuditoriaCreada,
  auditoria: string,
  valores: ValoresNcAuditoria,
  puntoNuevo: boolean,
) => ({
  hecho: `Creada: ${nombreDe(creada, auditoria)}`,
  ademas: juntas([
    valores.requiereAccion === "No" && QUEDA_CERRADA,
    puntoAnadido(valores, puntoNuevo),
  ]),
});

export function loGrabado(
  guardada: NcAuditoriaGuardada,
  { auditoria, numero }: EdicionNcAuditoria,
  valores: ValoresNcAuditoria,
  puntoNuevo: boolean,
) {
  const estaba = guardada.estadoAntes === CERRADA;
  const esta = guardada.estado === CERRADA;
  const cierra = valores.requiereAccion === "No" ? QUEDA_CERRADA : "Pasa a estar cerrada.";
  return {
    hecho: `Grabada: ${nombreDe(guardada, auditoria)}`,
    ademas: juntas([
      guardada.numero !== numero && `Antes era la ${numero}.`,
      esta && !estaba && cierra,
      estaba && !esta && "Ha dejado de estar cerrada.",
      puntoAnadido(valores, puntoNuevo),
    ]),
  };
}
