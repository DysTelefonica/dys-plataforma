/**
 * Reglas de negocio de la cabecera del expediente, calcadas del legacy como funciones puras para
 * que las compartan la web y el servidor. Las rutas son del repositorio `DysTelefonica/Expedientes`
 * (`src/…`); las lecturas de base de datos que el legacy hace dentro de cada regla llegan aquí
 * ya resueltas en un contexto.
 *
 * Convenciones del legacy que se conservan:
 * - `Option Compare Database`: los textos se comparan sin distinguir mayúsculas.
 * - Las fechas son `YYYY-MM-DD` (`Date` de VBA sin hora ni zona horaria); `IsDate` es «fecha válida».
 * - Los mensajes son literales del legacy, con sus erratas (por ejemplo, «mneses»).
 */

import { ESTADOS_TITULO, type EstadoTitulo } from "./estados.js";

export type Valor = string | number | null | undefined;

/** Los campos de `TbExpedientes` que usan estas reglas, con los nombres de columna. */
export type CabeceraExpediente = {
  titulo?: Valor;
  codexp?: Valor;
  codexplargo?: Valor;
  npedido?: Valor;
  nemotecnico?: Valor;
  codproyecto?: Valor;
  ambito?: Valor;
  tipo?: Valor;
  ordinal?: Valor;
  aplicaestado?: Valor;
  agedysaplica?: Valor;
  agedysgenerico?: Valor;
  hpsaplica?: Valor;
  postagedo?: Valor;
  esam?: Valor;
  eslote?: Valor;
  esexpediente?: Valor;
  esbasado?: Valor;
  idexpedientepadre?: Valor;
  idresponsablecalidad?: Valor;
  idresponsableseguridad?: Valor;
  garantiameses?: Valor;
  fechapreoferta?: Valor;
  fechaoferta?: Valor;
  fechaadjudicacion?: Valor;
  fechadesestimada?: Valor;
  fechaperdida?: Valor;
  fechainiciocontrato?: Valor;
  fechafincontrato?: Valor;
  fechafirmacontrato?: Valor;
  fechacertificacion?: Valor;
  fechafingarantia?: Valor;
};

/** Del expediente padre, lo que necesitan el tipo y el nemotécnico calculados. */
export type PadreExpediente = { esam?: Valor; eslote?: Valor; nemotecnico?: Valor };

// ── Utilidades VBA ─────────────────────────────────────────────────────────────────────────────

const texto = (v: Valor): string => (v === null || v === undefined ? "" : String(v));
const vacio = (v: Valor): boolean => texto(v) === "";
/** `a = b` con `Option Compare Database`. */
const igual = (a: Valor, b: Valor): boolean => texto(a).toLowerCase() === texto(b).toLowerCase();
const esSi = (v: Valor): boolean => igual(v, "Sí");
/** `<> "Sí" And <> "No"`: el valor no es ninguno de los dos. */
const noEsSiNo = (v: Valor): boolean => !igual(v, "Sí") && !igual(v, "No");

/** `IsDate` para una fecha `YYYY-MM-DD`: con forma de fecha y que exista en el calendario. */
export function esFecha(v: Valor): boolean {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(texto(v));
  if (!m) return false;
  const [anio, mes, dia] = [Number(m[1]), Number(m[2]), Number(m[3])];
  return mes >= 1 && mes <= 12 && dia >= 1 && dia <= diasDelMes(anio, mes);
}

const diasDelMes = (anio: number, mes: number): number =>
  new Date(Date.UTC(anio, mes, 0)).getUTCDate();

const NUMERICO = /^[+-]?(\d+([.,]\d*)?|[.,]\d+)([eE][+-]?\d+)?$/;

/**
 * `IsNumeric` para un texto o un número. Aproximación del `IsNumeric` de VBA con coma o punto como
 * decimal y sin separadores de millares, monedas ni prefijos hexadecimales.
 */
export function esNumerico(v: Valor): boolean {
  if (typeof v === "number") return Number.isFinite(v);
  return NUMERICO.test(texto(v).trim());
}

const aNumero = (v: Valor): number =>
  typeof v === "number" ? v : Number(texto(v).trim().replace(",", "."));

/** Redondeo de VBA (`CInt`, `CLng`, argumento de `DateAdd`): al par más próximo en el .5. */
const redondeoVba = (n: number): number =>
  Math.abs(n % 1) === 0.5 ? 2 * Math.round(n / 2) : Math.round(n);

/** `Format(n, "00")`: redondea el .5 hacia fuera y rellena a dos cifras. */
function formato00(v: Valor): string {
  const n = aNumero(v);
  const redondeado = Math.sign(n) * Math.round(Math.abs(n));
  const cifras = String(Math.abs(redondeado)).padStart(2, "0");
  return redondeado < 0 ? `-${cifras}` : cifras;
}

/** `DateAdd("m", meses, fecha)`: el día se recorta al fin del mes de destino (31-ene + 1 = 28/29-feb). */
function sumarMeses(fecha: string, meses: number): string {
  const [anio, mes, dia] = fecha.split("-").map(Number) as [number, number, number];
  const total = anio * 12 + (mes - 1) + redondeoVba(meses);
  const nuevoAnio = Math.floor(total / 12);
  const nuevoMes = (total % 12) + 1;
  const nuevoDia = Math.min(dia, diasDelMes(nuevoAnio, nuevoMes));
  const dos = (n: number) => String(n).padStart(2, "0");
  return `${String(nuevoAnio).padStart(4, "0")}-${dos(nuevoMes)}-${dos(nuevoDia)}`;
}

// ── Fechas irregulares ─────────────────────────────────────────────────────────────────────────

/**
 * `SonFechasIrregulares` (`modules/FUNCIONES UTILES.bas:5026-5085`): el motivo literal (lo que el
 * legacy devuelve tras «Sí|») o `null` si las fechas son regulares («No|»).
 */
export function fechasIrregulares(c: CabeceraExpediente): string | null {
  if (esFecha(c.fechadesestimada)) return null; // :5035-5038
  if (esFecha(c.fechaperdida)) return null; // :5040-5042
  const inicio = esFecha(c.fechainiciocontrato);
  const fin = esFecha(c.fechafincontrato);
  const meses = esNumerico(c.garantiameses);
  if (inicio && !fin) return "Fecha inicio contrato rellena y no lo está Fecha Fin contrato"; // :5044-5045
  if (fin && !inicio) return "Fecha fin contrato rellena y no lo está Fecha inicio contrato"; // :5049-5050
  if (inicio && !meses) {
    return "Fecha inicio contrato rellena y no lo están los mneses de garantía"; // :5054-5055
  }
  const firma = esFecha(c.fechafirmacontrato);
  if (firma && (!inicio || !fin || !meses)) {
    return "Fecha firma del contrato rellena pero una de estas tres no están rellenas.FechaInicioContrato,FechaFinContrato o GARANTIAMESES "; // :5059-5061
  }
  if (esFecha(c.fechacertificacion) && (!inicio || !fin || !meses || !firma)) {
    return "Fecha certificación rellena pero una de estas 4 no están rellenas.FechaInicioContrato,FechaFinContrato,GARANTIAMESES o FECHAFIRMACONTRATO "; // :5067-5070
  }
  return null;
}

// ── Estado ─────────────────────────────────────────────────────────────────────────────────────

export const ESTADOS = [
  "Preoferta",
  "Oferta",
  "Adjudicada",
  "EnEjecucion",
  "EnGarantia",
  "Cerrado",
  "Desestimado",
  "Perdido",
  "NoAPlica",
  "Desconocido",
] as const;
/** `EnumEstados` (`modules/Variables Globales.bas:200`). */
export type EstadoCalculado = (typeof ESTADOS)[number];

/** El error de tipos de `GetESTADOCalculado` (`FUNCIONES UTILES.bas:4964`): una regla del legacy, no un fallo. */
export class ErrorEstadoLegacy extends Error {}

/**
 * `GetESTADOCalculado` (`modules/FUNCIONES UTILES.bas:4878-4966`; el error, `:4964`) con `hoy` (`Date`) como
 * `YYYY-MM-DD`. Usa el `fechafingarantia` de la cabecera, no el recalculado, como el legacy. Si ya
 * pasó la fecha final y no hay fin de garantía, `CDate("")` falla en el legacy (error 13) y aquí
 * se lanza ese mismo error, con el texto que el legacy deja en `p_Error`.
 */
export function estadoCalculado(c: CabeceraExpediente, hoy: string): EstadoCalculado {
  if (igual(c.aplicaestado, "No")) return "NoAPlica"; // :4886-4892 (cualquier otro valor sigue a las fechas)
  if (fechasIrregulares(c) !== null) return "Desconocido"; // :4897-4904
  if (esFecha(c.fechadesestimada)) return "Desestimado"; // :4906-4909
  if (esFecha(c.fechaperdida)) return "Perdido"; // :4911-4914
  if (!esFecha(c.fechaadjudicacion)) {
    if (esFecha(c.fechaoferta)) return "Oferta"; // :4916-4918
    return esFecha(c.fechapreoferta) ? "Preoferta" : "Oferta"; // :4919-4927
  }
  if (!esFecha(c.fechafincontrato)) return "Adjudicada"; // :4929-4933
  const final = esFecha(c.fechacertificacion) ? c.fechacertificacion : c.fechafincontrato; // :4939-4942
  if (hoy <= texto(final)) return "EnEjecucion"; // :4944-4947
  if (!esFecha(c.fechafingarantia)) {
    throw new ErrorEstadoLegacy(
      "El método GetESTADOCalculado ha devuelto el p_Error: \nNo coinciden los tipos",
    ); // :4964
  }
  return hoy > texto(c.fechafingarantia) ? "Cerrado" : "EnGarantia"; // :4949-4955
}

/**
 * `Entorno.ColEstadosTitulo` (`classes/Entorno.cls:1535`): lo que `ESTADOCalculadoTexto` devuelve. Los
 * títulos viven solo en `ESTADOS_TITULO` (`estados.ts`), en el mismo orden que `EnumEstados`.
 */
const TEXTO = Object.fromEntries(
  ESTADOS.map((e, i) => [e, ESTADOS_TITULO[i] as EstadoTitulo]),
) as Record<EstadoCalculado, EstadoTitulo>;

/** `Entorno.ColEstadosTituloMejorado` (`classes/Entorno.cls:1567`): `ESTADOCalculadoTitulo`. */
const TITULO: Record<EstadoCalculado, string> = {
  ...TEXTO,
  Preoferta: "En fase de PreOferta",
  Oferta: "En fase de Oferta",
  EnEjecucion: "En fase de Ejecución",
  EnGarantia: "En Garantía",
};

/** `Entorno.ColEstados` (`classes/Entorno.cls:1469`): los identificadores. */
const IDENTIFICADOR: Record<EstadoCalculado, string> = {
  ...TEXTO,
  Preoferta: "PreOferta",
  EnEjecucion: "EnEjecucion",
  EnGarantia: "EnGarantia",
};

/** `Expediente.ESTADOCalculadoTexto` (`classes/Expediente.cls:618`): lo que escribe Registrar (`Operaciones:79`). */
export const estadoTexto = (e: EstadoCalculado): EstadoTitulo => TEXTO[e];
/** `Expediente.ESTADOCalculadoTitulo` (`classes/Expediente.cls:641`). */
export const estadoTitulo = (e: EstadoCalculado): string => TITULO[e];
/** El identificador de `Entorno.ColEstados`, el que la web usa en la bandeja (`EnEjecucion`). */
export const estadoIdentificador = (e: EstadoCalculado): string => IDENTIFICADOR[e];

// ── Fin de garantía ────────────────────────────────────────────────────────────────────────────

/**
 * `Expediente.FechaFinGarantiaCalculada` (`classes/Expediente.cls:471-499`): los meses de garantía
 * desde la recepción, o desde el fin de contrato si no la hay; `null` sin fin de contrato o sin
 * meses numéricos.
 */
export function fechaFinGarantia(c: CabeceraExpediente): string | null {
  if (!esFecha(c.fechafincontrato)) return null; // :477-479
  if (!esNumerico(c.garantiameses)) return null; // :480-482
  const base = esFecha(c.fechacertificacion) ? c.fechacertificacion : c.fechafincontrato; // :484-488
  return sumarMeses(texto(base), aNumero(c.garantiameses));
}

/**
 * La fecha de fin de garantía que lleva el formulario al registrar: la recalculan los `BeforeUpdate`
 * de Fin de contrato, Meses de garantía y Recepción (`forms/Form_FormExpedienteFechas.cls:51-120`,
 * `:259-290`) con la regla de `fechaFinGarantia`; si no se toca ninguno de los tres, el campo
 * conserva la fecha guardada (que `estadoCalculado` usa tal cual, `Operaciones:79-80`). Vacía como `""`.
 */
export function finGarantiaDelFormulario(
  inicial: CabeceraExpediente,
  formulario: CabeceraExpediente,
): string {
  const cambia = (["fechafincontrato", "garantiameses", "fechacertificacion"] as const).some(
    (k) => texto(inicial[k]).toLowerCase() !== texto(formulario[k]).toLowerCase(),
  );
  return cambia ? (fechaFinGarantia(formulario) ?? "") : texto(inicial.fechafingarantia);
}

// ── Tipo ───────────────────────────────────────────────────────────────────────────────────────

/** `EnumTipoExpediente` (`modules/Variables Globales.bas:176`), sin `EXPHPS`, que nunca se calcula. */
export const TIPO_EXPEDIENTE = {
  AM: 1,
  Lote: 2,
  BasadoDeAM: 3,
  BasadoDeLote: 4,
  EXPIndividual: 5,
} as const;
export type TipoExpediente = (typeof TIPO_EXPEDIENTE)[keyof typeof TIPO_EXPEDIENTE];

/**
 * `getTipoCalculado` (`modules/FUNCIONES UTILES.bas:4836-4876`): AM, Lote, Expediente y, por
 * último, Basado (de AM o de Lote según el padre); `null` si no sale ninguno (en el legacy, 0).
 */
export function tipoCalculado(
  c: CabeceraExpediente,
  padre: Pick<PadreExpediente, "esam" | "eslote"> | null,
): TipoExpediente | null {
  if (esSi(c.esam)) return TIPO_EXPEDIENTE.AM;
  if (esSi(c.eslote)) return TIPO_EXPEDIENTE.Lote;
  if (esSi(c.esexpediente)) return TIPO_EXPEDIENTE.EXPIndividual;
  if (esSi(c.esbasado) && padre) {
    if (esSi(padre.esam)) return TIPO_EXPEDIENTE.BasadoDeAM;
    if (esSi(padre.eslote)) return TIPO_EXPEDIENTE.BasadoDeLote;
  }
  return null;
}

const TEXTO_TIPO: Record<TipoExpediente, string> = {
  1: "Acuerdo Marco",
  2: "Lote",
  3: "Contrato Basado de AM",
  4: "Contrato Basado de Lote",
  5: "Expediente individual",
};

/** `Expediente.TipoCalculadoTexto` (`classes/Expediente.cls:1615`) con `Entorno.ColTiposExpedientes` (`:356`). */
export const tipoCalculadoTexto = (tipo: TipoExpediente | null): string | null =>
  tipo === null ? null : TEXTO_TIPO[tipo];

/**
 * `Expediente.TipoInformeCalculado` (`classes/Expediente.cls:1646-1685`): AM, Lote, Basado o C
 * (con el basado antes que el expediente, al revés que el tipo); vacío si no es ninguno.
 */
export function tipoInformeCalculado(c: CabeceraExpediente): "AM" | "Lote" | "Basado" | "C" | "" {
  if (esSi(c.esam)) return "AM";
  if (esSi(c.eslote)) return "Lote";
  if (esSi(c.esbasado)) return "Basado";
  if (esSi(c.esexpediente)) return "C";
  return "";
}

// ── Nemotécnico y ordinal ──────────────────────────────────────────────────────────────────────

/**
 * `GetNemotecnicoCalculado` (`modules/FUNCIONES UTILES.bas:4968-5021`). `ejercito` es el nombre del
 * ejército del expediente (`null` si no tiene).
 */
export function nemotecnicoCalculado(
  c: CabeceraExpediente,
  ctx: { padre: PadreExpediente | null; ejercito: string | null },
): string {
  const { padre, ejercito } = ctx;
  if (!padre) return texto(c.nemotecnico); // :4976-4980
  const base = texto(padre.nemotecnico);
  if (base === "") return ""; // :4982-4984
  const tipo = tipoCalculado(c, padre);
  const conEjercito = ejercito !== null && ejercito !== "N/A"; // :4989, :5001
  if (tipo === TIPO_EXPEDIENTE.BasadoDeAM || tipo === TIPO_EXPEDIENTE.BasadoDeLote) {
    // :4985-5008
    if (esNumerico(c.ordinal)) {
      const cb = `${base}_CB${formato00(c.ordinal)}`;
      return conEjercito ? `${cb}_${ejercito}` : cb;
    }
    return conEjercito ? `${base}_${ejercito}` : "";
  }
  if (tipo === TIPO_EXPEDIENTE.Lote) {
    return esNumerico(c.ordinal) ? `${base}_L${formato00(c.ordinal)}` : ""; // :5010-5015
  }
  return "";
}

/**
 * `Expediente.OrdinalCalculado` (`classes/Expediente.cls:1718-1747`): `ordinalesHermanos` son los
 * ordinales de los lotes (`EsLote = 'Sí'`) que ya cuelgan del padre (`null` si no hay padre).
 * El «último» es el primero de `ORDER BY Ordinal DESC` (`constructor.bas:1387-1391`), con el
 * ordinal como texto, y el siguiente se da con dos cifras; si el último no es numérico, no hay
 * ordinal.
 */
export function ordinalCalculado(ordinalesHermanos: readonly Valor[] | null): string {
  if (ordinalesHermanos === null) return ""; // :1727-1729
  if (ordinalesHermanos.length === 0) return "01"; // :1731-1732
  const ultimo = ordinalesHermanos
    .map((o) => texto(o))
    .reduce((mayor, o) => (o.toLowerCase() > mayor.toLowerCase() ? o : mayor));
  return esNumerico(ultimo) ? formato00(redondeoVba(aNumero(ultimo)) + 1) : ""; // :1734-1736
}

/**
 * El ordinal que propone el alta de un derivado (`forms/Form_FormExpedienteAltaTipo.cls:140-159`):
 * `ordinalesHermanos` son los de los lotes (alta de lote) o de los basados (alta de basado) que ya
 * cuelgan del padre (`UltimoLoteDerivado` / `UltimoBasadoDerivado`, el primero de
 * `ORDER BY Ordinal DESC`). Sin hermanos o con el último no numérico, «01»; si no, el siguiente con
 * dos cifras (`Format(CInt(ultimo) + 1, "00")`). A diferencia de `ordinalCalculado`, nunca vacío.
 */
export function ordinalPropuestoDerivado(ordinalesHermanos: readonly Valor[]): string {
  if (ordinalesHermanos.length === 0) return "01"; // :150-151
  const ultimo = ordinalesHermanos
    .map((o) => texto(o))
    .reduce((mayor, o) => (o.toLowerCase() > mayor.toLowerCase() ? o : mayor));
  return esNumerico(ultimo) ? formato00(redondeoVba(aNumero(ultimo)) + 1) : "01"; // :153-157
}

/**
 * `AsignarTituloPropuestoDerivado` (`modules/modExpedienteDerivado.bas:64-87`): «L<n> del <título del
 * padre>» para un lote y «CB<n> del <título del padre>» para un basado, con `n` sin ceros a la
 * izquierda (`CStr(CLng(Ordinal))`). Si el ordinal no es numérico, no es lote ni basado o el padre no
 * tiene título, conserva el título que trae.
 */
export function tituloPropuestoDerivado(c: CabeceraExpediente, tituloPadre: Valor): string {
  if (!esNumerico(c.ordinal)) return texto(c.titulo); // :72
  const prefijo = esSi(c.eslote) ? "L" : esSi(c.esbasado) ? "CB" : null; // :73-79
  if (prefijo === null || vacio(tituloPadre)) return texto(c.titulo); // :84-85
  return `${prefijo}${redondeoVba(aNumero(c.ordinal))} del ${texto(tituloPadre)}`; // :86
}

// ── Normalización y validación ─────────────────────────────────────────────────────────────────

/**
 * Lo que `Registrar` (`classes/ExpedienteOperaciones.cls:68-83`) deja en la cabecera antes de
 * validarla y de guardarla: `POSTAGEDO` distinto de Sí/No pasa a «Sí»; `HPSAplica` vacío pasa a
 * «No» (`:992`) y en el ámbito HPS a «Sí»; un ordinal numérico se da con dos cifras; el
 * responsable de seguridad «0» queda vacío. No modifica la entrada.
 */
export function normalizarCabecera(c: CabeceraExpediente): CabeceraExpediente {
  const nueva: CabeceraExpediente = { ...c };
  if (noEsSiNo(nueva.postagedo)) nueva.postagedo = "Sí"; // :68-69
  if (vacio(nueva.hpsaplica)) nueva.hpsaplica = "No"; // :992
  if (igual(nueva.ambito, "HPS")) nueva.hpsaplica = "Sí"; // :77
  if (esNumerico(nueva.ordinal)) nueva.ordinal = formato00(nueva.ordinal); // :78
  if (texto(nueva.idresponsableseguridad) === "0") nueva.idresponsableseguridad = null; // :83
  return nueva;
}

/** Lo que `MotivoNoOK` consulta en la base de datos o en otros objetos, ya resuelto. */
export type ContextoMotivoNoOK = {
  /** `p_ObjExpedienteAlInicio`: la cabecera guardada antes de editar; `null` en un alta. */
  inicial: CabeceraExpediente | null;
  /** El expediente padre (`IDExpedientePadre`), para el tipo calculado. */
  padre: Pick<PadreExpediente, "esam" | "eslote"> | null;
  /** `CadenaDPDs <> ""`: el expediente tiene DPDs vinculados. */
  tieneDpds: boolean;
  /** `TienePECAL = Sí`. */
  tienePecal: boolean;
  /**
   * El `IDExpediente` que ya tiene el mismo valor (`getExpedientePorCampo` y `getExpediente` por
   * nemotécnico); solo se mira si el valor es nuevo o ha cambiado.
   */
  duplicados: Partial<
    Record<
      "titulo" | "codexp" | "codexplargo" | "npedido" | "nemotecnico" | "codproyecto",
      number | null
    >
  >;
};

export const MOTIVO_SIN_RESPONSABLE_CALIDAD =
  "Expediente adjudicado con PECAL requiere un Responsable de Calidad";

/** El Access solo dice la primera frase. «Cambiar Tipo» no ofrece AM a un AM: hay que pasar por independiente. */
export const AM_GUARDADO_CON_PADRE =
  "Un Acuerdo Marco no puede tener padre. Para quitárselo, en la búsqueda pulse «Cambiar Tipo» y elija «Convertir a Expediente Independiente»; después, repítalo con «Convertir a Acuerdo Marco». Si tiene derivados, antes hay que cambiarlos de padre";

/**
 * `MotivoNoOK` (`classes/ExpedienteOperaciones.cls:861-1123`) para la cabecera (no los hijos, los
 * anexos ni los responsables): el primer motivo, con su texto literal y en el orden del legacy,
 * o `null` si la cabecera es válida. Se espera la cabecera ya pasada por `normalizarCabecera`.
 */
export function motivoNoOK(c: CabeceraExpediente, ctx: ContextoMotivoNoOK): string | null {
  const { inicial } = ctx;

  // 1. Obligatorios básicos (:880-902)
  if (vacio(c.titulo)) return "El título del expediente es obligatorio";
  if (noEsSiNo(c.esam)) return "No se ha rellenado EsAM";
  if (noEsSiNo(c.eslote)) return "No se ha rellenado EsLote";
  if (noEsSiNo(c.esexpediente)) return "No se ha rellenado EsExpediente";
  if (noEsSiNo(c.esbasado)) return "No se ha rellenado EsBasado";
  if (noEsSiNo(c.aplicaestado)) return "APLICAESTADO se ha de rellenar";

  // 2. Coherencia de fechas (:905-911)
  if (esSi(c.aplicaestado)) {
    const irregular = fechasIrregulares(c);
    if (irregular !== null) return irregular;
  }

  // 3. Tipología (:923-940)
  if (esSi(c.esam)) {
    if (esSi(c.eslote)) return "No puede ser Acuerdo Marco y Lote a la vez";
    if (esSi(c.esexpediente)) return "No puede ser Acuerdo Marco y Expediente individual a la vez";
    if (esSi(c.esbasado)) return "No puede ser Acuerdo Marco y Basado a la vez";
    if (!vacio(c.idexpedientepadre)) {
      return inicial ? AM_GUARDADO_CON_PADRE : "Un Acuerdo Marco no puede tener padre";
    }
  }
  if (esSi(c.eslote)) {
    if (esSi(c.esam)) return "No puede ser Acuerdo Marco y Lote a la vez";
    if (esSi(c.esexpediente)) return "No puede ser Lote y Expediente individual a la vez";
    if (esSi(c.esbasado)) return "No puede ser Lote y Basado a la vez";
  }
  if (
    igual(c.esam, "No") &&
    igual(c.eslote, "No") &&
    igual(c.esexpediente, "No") &&
    igual(c.esbasado, "No")
  ) {
    return "Debe seleccionar un tipo (EsAM, EsLote, EsExpediente o EsBasado)";
  }

  // 4. Código y tipo (:942-966)
  if (vacio(c.tipo) && tipoCalculadoTexto(tipoCalculado(c, ctx.padre)) === null) {
    return "El Tipo de expediente es obligatorio";
  }
  if (vacio(c.codexp) && !esSi(c.eslote)) {
    return "El código de Expediente es obligatorio (salvo para Lotes)";
  }
  if (!vacio(c.ordinal) && !esNumerico(c.ordinal)) return "El ordinal ha de ser un valor numérico";

  // 5. AGEDYS (:968-990)
  if (vacio(c.agedysaplica)) return "Se ha de indicar si aplica a AGEDYS";
  if (esSi(c.agedysaplica) && vacio(c.agedysgenerico)) {
    return "Si aplica Agedys, indicar si es genérico";
  }
  if (!esSi(c.agedysaplica) && inicial && esSi(inicial.agedysaplica) && ctx.tieneDpds) {
    return "No se puede quitar AGEDYS: ya tiene DPDs vinculados.";
  }

  // 6. Duplicados (:993-1076): solo si el valor es nuevo o ha cambiado
  const repetido = (
    campo: keyof ContextoMotivoNoOK["duplicados"],
    mensaje: string,
  ): string | null => {
    if (vacio(c[campo])) return null; // el título no puede llegar vacío aquí
    if (inicial && igual(inicial[campo], c[campo])) return null;
    const otro = ctx.duplicados[campo];
    return otro === null || otro === undefined
      ? null
      : `${mensaje} ya existe en el Expediente ID: ${otro}`;
  };
  const duplicado =
    repetido("titulo", "El Título") ??
    repetido("codexp", "El Código corto") ??
    repetido("codexplargo", "El Código Largo") ??
    repetido("npedido", "El NPedido") ??
    repetido("nemotecnico", "El Nemotécnico") ??
    repetido("codproyecto", "El Código de Proyecto");
  if (duplicado !== null) return duplicado;

  // Ámbito (:1078) y PECAL (:1083)
  if (vacio(c.ambito)) return "Se ha de indicar un ámbito (Defensa, Fuera o HPS)";

  // `Adjudicado` (`Expediente.cls:501`) y `ResponsableCalidad Is Nothing` (sin `IDResponsableCalidad`).
  const adjudicado =
    !esFecha(c.fechadesestimada) && !esFecha(c.fechaperdida) && esFecha(c.fechaadjudicacion);
  if (ctx.tienePecal && vacio(c.idresponsablecalidad) && adjudicado) {
    return MOTIVO_SIN_RESPONSABLE_CALIDAD;
  }

  return null;
}
