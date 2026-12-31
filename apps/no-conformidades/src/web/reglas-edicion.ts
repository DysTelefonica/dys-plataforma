import type { ZodType } from "zod";
import {
  altaProyectoSchema,
  type CampoAlta,
  type ExpedienteElegible,
  type PersonaElegible,
} from "../shared/alta-proyecto";
import { CAMPOS_VINCULADA, type NcGuardada, type ValoresNc } from "../shared/edicion-proyecto";
import type { FichaNc } from "../shared/ficha-proyecto";
import {
  CAMPOS_ALTA,
  cambiosDeExpediente,
  comprobarAlta,
  type ErroresAlta,
  hoyEnMadrid,
  type ValoresAlta,
} from "./alta";
import { fecha } from "./definir-busqueda";

/* Las reglas de la edición de una no conformidad, sin nada de React. */

/** Lo que había al abrirla o al traer los cambios de otra persona. */
export type Partida = {
  /** Lo guardado, tal como lo dio el servidor: con ello se comprueba que nadie lo ha cambiado. */
  base: ValoresNc;
  /** Con lo que empieza el formulario: lo guardado y, si falta, lo que se propone. */
  puesto: ValoresAlta;
};

/** Lo guardado, como está en los controles. */
export const aFormulario = (v: ValoresNc): ValoresAlta =>
  Object.fromEntries(CAMPOS_ALTA.map((c) => [c, String(v[c] ?? "")])) as ValoresAlta;

/**
 * Sin responsable de Calidad o sin jefe de proyecto se propone el del expediente. Si el expediente ya no existe, hay que
 * elegir otro.
 */
export function partir(
  base: ValoresNc,
  expediente: ExpedienteElegible | null,
  calidad: PersonaElegible[],
): Partida {
  const puesto = aFormulario(base);
  if (!expediente) puesto.idExpediente = "";
  else {
    const { responsableCalidad = "", jefeProyecto = "" } = cambiosDeExpediente(expediente, calidad);
    puesto.responsableCalidad ||= responsableCalidad;
    puesto.jefeProyecto ||= jefeProyecto;
  }
  return { base, puesto };
}

/** Como lo compara el servidor: sin espacios alrededor. Un salto de línea del Access es igual que uno del navegador. */
export const igualSegun = <C extends string>(esquema: Record<C, ZodType>) => {
  const leido = (campo: C, valor: string) =>
    String(esquema[campo].safeParse(valor).data ?? valor).replaceAll("\r\n", "\n");
  return (campo: C, a: string, b: string) => leido(campo, a) === leido(campo, b);
};
const igual = igualSegun<CampoAlta>(altaProyectoSchema.shape);

/** Los que se ven con «Sí» y con «No». */
type DelPlan = "fechaPrevistaControlEficacia" | "controlEficacia";
type DelMotivo = "motivoNoRequiereControlEficacia";
export const PLAN: DelPlan[] = ["fechaPrevistaControlEficacia", "controlEficacia"];
const MOTIVO: DelMotivo[] = ["motivoNoRequiereControlEficacia"];
export const ocultosDelControl = (requiere: string): (DelPlan | DelMotivo)[] =>
  requiere === "Sí" ? MOTIVO : requiere === "No" ? PLAN : [...PLAN, ...MOTIVO];

/** Lo que no se ve se pierde solo si cambia la respuesta que lo oculta. */
function aGuardar(valores: ValoresAlta, base: ValoresAlta): ValoresAlta {
  const { requiereControlEficacia: requiere } = valores;
  const cambia = requiere !== base.requiereControlEficacia;
  const sobran = ocultosDelControl(requiere).map((c) => [c, cambia ? "" : base[c]]);
  return { ...valores, ...Object.fromEntries(sobran) };
}

/** Los campos que se cambian en ella. */
export const camposDe = (vinculada: boolean): CampoAlta[] =>
  vinculada ? [...CAMPOS_VINCULADA] : CAMPOS_ALTA;

export function hayCambios(valores: ValoresAlta, base: ValoresNc, vinculada: boolean): boolean {
  const antes = aFormulario(base);
  const ahora = aGuardar(valores, antes);
  // El jefe de proyecto que se propone cuenta también en una vinculada, aunque en ella no se elija.
  const propuesto = !antes.jefeProyecto && ahora.jefeProyecto !== "";
  return propuesto || camposDe(vinculada).some((c) => !igual(c, ahora[c], antes[c]));
}

const DE_UNA_LISTA: CampoAlta[] = [
  "idTipo",
  "detectadoPor",
  "entidadResponsable",
  "responsableCalidad",
  "jefeProyecto",
];

export type Cambio = { base: ValoresNc; valores: Record<CampoAlta, string | number | null> };

/** Lo que se envía, o lo que falta o no vale. Lo antiguo que ya no se ofrece vale si no se cambia. */
export function comprobarEdicion(
  valores: ValoresAlta,
  base: ValoresNc,
  vinculada: boolean,
): { cambio?: Cambio; errores: ErroresAlta } {
  const antes = aFormulario(base);
  const ahora = aGuardar(valores, antes);
  const { errores } = comprobarAlta(ahora);
  for (const c of DE_UNA_LISTA) if (ahora[c] && igual(c, ahora[c], antes[c])) delete errores[c];
  const suyos = camposDe(vinculada);
  for (const c of CAMPOS_ALTA) if (!suyos.includes(c)) delete errores[c];
  if (Object.keys(errores).length > 0) return { errores };
  // Lo que no se ha tocado va como llegó.
  const enviados = CAMPOS_ALTA.map((c) => [c, igual(c, ahora[c], antes[c]) ? base[c] : ahora[c]]);
  return { cambio: { base, valores: Object.fromEntries(enviados) }, errores };
}

/** De «Sí» a «No» con algo del control de eficacia, guardado o recién escrito: se pregunta antes de grabar. */
export function pierdeControl(
  valores: Record<DelPlan | "requiereControlEficacia", string>,
  base: Record<DelPlan | "requiereControlEficacia", string>,
  eficacia: FichaNc["eficacia"],
): boolean {
  if (valores.requiereControlEficacia !== "No" || base.requiereControlEficacia === "No") {
    return false;
  }
  const resultado = [eficacia?.fecha, eficacia?.resultado, eficacia?.conforme];
  return [...PLAN.flatMap((c) => [base[c], valores[c]]), ...resultado].some(Boolean);
}

export type Fusion<C extends string> = {
  valores: Record<C, string>;
  traidos: C[];
  choques: C[];
};
/** Lo guardado, como está en los controles, y con lo que empieza el formulario. */
type Lado<C extends string> = { guardado: Record<C, string>; puesto: Record<C, string> };

/**
 * Lo que tiene quien edita (`mio`) con lo que ha guardado otra persona en medio. Lo que no había tocado toma el valor de
 * ahora (`traidos`); lo que han cambiado las dos se queda como lo tiene (`choques`).
 */
export function fusionarCampos<C extends string>(
  {
    campos,
    igual,
    abre,
    ocultos,
  }: {
    campos: C[];
    igual: (campo: C, a: string, b: string) => boolean;
    /** Los que se ven por haber contestado eso en ese campo, además de los del control de eficacia. */
    abre?: (campo: C, valor: string) => C[];
    ocultos: (valores: Record<C, string>) => C[];
  },
  antes: Lado<C>,
  mio: Record<C, string>,
  ahora: Lado<C>,
): Fusion<C> {
  const cambiado = (c: C) => !igual(c, antes.guardado[c], ahora.guardado[c]);
  const tocado = (c: C) => !igual(c, mio[c], antes.puesto[c]);
  const valores = { ...mio };
  const traidos: C[] = [];
  const choques: C[] = [];
  for (const c of campos) {
    // Quien ha escrito el plan o el motivo cuenta con esa respuesta: si se cambiara, dejaría de verlo.
    const delControl =
      c !== "requiereControlEficacia" ? [] : mio[c] === "Sí" ? PLAN : mio[c] === "No" ? MOTIVO : [];
    const visibles = [...(delControl as string[] as C[]), ...(abre?.(c, mio[c]) ?? [])];
    if (![c, ...visibles].some(tocado)) {
      valores[c] = ahora.puesto[c];
      if (cambiado(c)) traidos.push(c);
    } else if (cambiado(c) && !igual(c, mio[c], ahora.guardado[c])) choques.push(c);
  }
  const seVe = (c: C) => !ocultos(valores).includes(c);
  return { valores, traidos: traidos.filter(seVe), choques: choques.filter(seVe) };
}

const lado = ({ base, puesto }: Partida): Lado<CampoAlta> => ({
  guardado: aFormulario(base),
  puesto,
});
export const fusionar = (antes: Partida, mio: ValoresAlta, ahora: Partida): Fusion<CampoAlta> =>
  fusionarCampos<CampoAlta>(
    { campos: CAMPOS_ALTA, igual, ocultos: (v) => ocultosDelControl(v.requiereControlEficacia) },
    lado(antes),
    mio,
    lado(ahora),
  );

/** «No se ha grabado: <quien> ha cambiado esta no conformidad a las <hora>.», con el día si no ha sido hoy. */
export function textoConflicto(quien: string | null, cuando: string | null): string {
  const [dia = "", hora = ""] = cuando?.split("T") ?? [];
  const elDia = dia && dia !== hoyEnMadrid() ? ` el ${fecha(dia)}` : "";
  const aLas = hora && ` a las ${hora.slice(0, 5)}`;
  return `No se ha grabado: ${quien ?? "otra persona"} ha cambiado esta no conformidad${elDia}${aLas}.`;
}

/** La frase del Access al cerrarse o reabrirse (modFichaNCGeneral.bas:92-97). */
export function textoCierre({ estadoAntes, estado }: NcGuardada): string | undefined {
  if (!estadoAntes || (estadoAntes === "Cerrada") === (estado === "Cerrada")) return undefined;
  return estado === "Cerrada"
    ? "La NC de proyecto pasa a estar cerrada"
    : "La NC de proyecto ha dejado de estar cerrada";
}
