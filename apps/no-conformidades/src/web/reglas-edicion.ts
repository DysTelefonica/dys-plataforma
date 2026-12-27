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

/** Sin responsable de Calidad se propone el del expediente. Si el expediente ya no existe, hay que elegir otro. */
export function partir(
  base: ValoresNc,
  expediente: ExpedienteElegible | null,
  calidad: PersonaElegible[],
): Partida {
  const puesto = aFormulario(base);
  if (!expediente) puesto.idExpediente = "";
  else if (!puesto.responsableCalidad) {
    puesto.responsableCalidad = cambiosDeExpediente(expediente, calidad).responsableCalidad ?? "";
  }
  return { base, puesto };
}

/** Como lo compara el servidor: sin espacios alrededor. Un salto de línea del Access es igual que uno del navegador. */
const leido = (campo: CampoAlta, valor: string) =>
  String(altaProyectoSchema.shape[campo].safeParse(valor).data ?? valor).replaceAll("\r\n", "\n");
const igual = (campo: CampoAlta, a: string, b: string) => leido(campo, a) === leido(campo, b);

/** Los que se ven con «Sí» y con «No». */
const PLAN: CampoAlta[] = ["fechaPrevistaControlEficacia", "controlEficacia"];
const MOTIVO: CampoAlta[] = ["motivoNoRequiereControlEficacia"];
const ocultos = (requiere: string) =>
  requiere === "Sí" ? MOTIVO : requiere === "No" ? PLAN : [...PLAN, ...MOTIVO];

/** Lo que no se ve se pierde solo si cambia la respuesta que lo oculta. */
function aGuardar(valores: ValoresAlta, base: ValoresAlta): ValoresAlta {
  const { requiereControlEficacia: requiere } = valores;
  const cambia = requiere !== base.requiereControlEficacia;
  const sobran = ocultos(requiere).map((c) => [c, cambia ? "" : base[c]]);
  return { ...valores, ...Object.fromEntries(sobran) };
}

/** Los campos que se cambian en ella. */
export const camposDe = (vinculada: boolean): CampoAlta[] =>
  vinculada ? [...CAMPOS_VINCULADA] : CAMPOS_ALTA;

export function hayCambios(valores: ValoresAlta, base: ValoresNc, vinculada: boolean): boolean {
  const antes = aFormulario(base);
  const ahora = aGuardar(valores, antes);
  return camposDe(vinculada).some((c) => !igual(c, ahora[c], antes[c]));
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
  valores: ValoresAlta,
  base: ValoresNc,
  eficacia: FichaNc["eficacia"],
): boolean {
  if (valores.requiereControlEficacia !== "No" || base.requiereControlEficacia === "No") {
    return false;
  }
  const resultado = [eficacia?.fecha, eficacia?.resultado, eficacia?.conforme];
  return [...PLAN.flatMap((c) => [base[c], valores[c]]), ...resultado].some(Boolean);
}

/**
 * Lo que tiene quien edita (`mio`) con lo que ha guardado otra persona en medio. Lo que no había tocado toma el valor de
 * ahora (`traidos`); lo que han cambiado las dos se queda como lo tiene (`choques`).
 */
export function fusionar(
  antes: Partida,
  mio: ValoresAlta,
  ahora: Partida,
): { valores: ValoresAlta; traidos: CampoAlta[]; choques: CampoAlta[] } {
  const guardado = { antes: aFormulario(antes.base), ahora: aFormulario(ahora.base) };
  const cambiado = (c: CampoAlta) => !igual(c, guardado.antes[c], guardado.ahora[c]);
  const tocado = (c: CampoAlta) => !igual(c, mio[c], antes.puesto[c]);
  const valores = { ...mio };
  const traidos: CampoAlta[] = [];
  const choques: CampoAlta[] = [];
  for (const c of CAMPOS_ALTA) {
    // Quien ha escrito el plan o el motivo cuenta con esa respuesta: si se cambiara, dejaría de verlo.
    const visibles =
      c !== "requiereControlEficacia" ? [] : mio[c] === "Sí" ? PLAN : mio[c] === "No" ? MOTIVO : [];
    if (![c, ...visibles].some(tocado)) {
      valores[c] = ahora.puesto[c];
      if (cambiado(c)) traidos.push(c);
    } else if (cambiado(c) && !igual(c, mio[c], guardado.ahora[c])) choques.push(c);
  }
  const seVe = (c: CampoAlta) => !ocultos(valores.requiereControlEficacia).includes(c);
  return { valores, traidos: traidos.filter(seVe), choques: choques.filter(seVe) };
}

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
