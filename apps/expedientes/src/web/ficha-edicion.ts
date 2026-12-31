import {
  type CabeceraExpediente,
  esNumerico,
  estadoCalculado,
  estadoTitulo,
  finGarantiaDelFormulario,
  nemotecnicoCalculado,
  TIPO_EXPEDIENTE,
  tipoCalculado,
  tipoCalculadoTexto,
} from "../shared/expediente-dominio";
import type { Campo, Ficha } from "../shared/ficha";
import {
  AGEDYS,
  type CuerpoRegistrar,
  type DatosEdicion,
  type OpcionCombo,
  opcionAgedys,
} from "../shared/registrar";

/*
 * Funciones puras del modo de edición de General y Fechas, para poder probarlas sin pintar nada.
 * Calcan los manejadores de `forms/Form_FormExpedienteGeneral.cls` y `Form_FormExpedienteFechas.cls`.
 * El formulario guarda todo como texto, como los controles de Access; `cuerpoDe` lo convierte a lo que
 * valida el servidor.
 */

export type Formulario = { [K in keyof CuerpoRegistrar]: string };

const texto = (v: string | number | null | undefined): string =>
  v === null || v === undefined ? "" : String(v);
const valorDe = (campos: Campo[], clave: string) => campos.find((c) => c.clave === clave)?.valor;

// 21 cifras significativas son más de las que tiene cualquier número guardado: no se redondea ninguno.
const IMPORTE_EDITABLE = new Intl.NumberFormat("es-ES", {
  useGrouping: true,
  maximumSignificantDigits: 21,
});

/** Un importe guardado, como texto editable: `parseImporte` de lo que se muestra da el mismo número. */
export const textoImporte = (importe: number | null): string =>
  importe === null ? "" : IMPORTE_EDITABLE.format(importe);

/** El formulario con lo que está guardado (`EstablecerDatos` de los dos subformularios). */
export function formularioDe(ficha: Ficha): Formulario {
  const g = (clave: string) => texto(valorDe(ficha.general, clave));
  const f = (clave: string) => texto(valorDe(ficha.fechas, clave));
  const importe = (clave: string) => {
    const valor = valorDe(ficha.general, clave) ?? null;
    return textoImporte(valor === null ? null : Number(valor));
  };
  const e = ficha.edicion;
  return {
    ambito: g("ambito"),
    aplicaestado: texto(e.aplicaestado),
    agedys: opcionAgedys(e.agedysaplica, e.agedysgenerico) ?? "",
    hpsaplica: g("hpsaplica"),
    codexp: g("codexp"),
    codexplargo: g("codexplargo"),
    importelicitacion: importe("importelicitacion"),
    importecontratacion: importe("importecontratacion"),
    titulo: g("titulo"),
    objetocontrato: g("objetocontrato"),
    idgradoclasificacion: texto(e.idgradoclasificacion),
    nemotecnico: g("nemotecnico"),
    // `EstablecerDatos` (`:341-344`) solo carga el ordinal guardado si es numérico: uno que no lo es
    // queda vacío en el combo y `Registrar` lo escribe como NULL (`ExpedienteOperaciones.cls:204-208`).
    ordinal: esNumerico(e.ordinal) ? texto(e.ordinal) : "",
    idorganocontratacion: texto(e.idorganocontratacion),
    idejercito: texto(e.idejercito),
    idoficinaprograma: texto(e.idoficinaprograma),
    idresponsablecalidad: texto(e.idresponsablecalidad),
    idresponsableseguridad: texto(e.idresponsableseguridad),
    cods4h: g("cods4h"),
    npedido: g("npedido"),
    codproyecto: g("codproyecto"),
    codigoactividad: g("codigoactividad"),
    accesosharepoint: g("accesosharepoint"),
    observaciones: g("observaciones"),
    // Sin valor, el control muestra «Sí» (`Form_FormExpedienteGeneral.cls:411-413`).
    postagedo: texto(e.postagedo) || "Sí",
    aplicatareas4h: g("aplicatareas4h"),
    fechainiciolicitacion: f("fechainiciolicitacion"),
    fechapreoferta: f("fechapreoferta"),
    fechaoferta: f("fechaoferta"),
    fechadesestimada: f("fechadesestimada"),
    fechaperdida: f("fechaperdida"),
    fechainiciocontrato: f("fechainiciocontrato"),
    fechafincontrato: f("fechafincontrato"),
    garantiameses: texto(e.garantiameses),
    fechaadjudicacion: f("fechaadjudicacion"),
    fechafirmacontrato: f("fechafirmacontrato"),
    fechacertificacion: f("fechacertificacion"),
  };
}

/** El formulario de un alta con la cabecera que propone el servidor (vacía o heredada del padre). */
export function formularioDeCuerpo(c: CuerpoRegistrar): Formulario {
  const f = Object.fromEntries(
    Object.entries(c).map(([k, v]) => [k, texto(v as string | number | null)]),
  ) as Formulario;
  // Sin valor, el control muestra «Sí» (`Form_FormExpedienteGeneral.cls:411-413`).
  return {
    ...f,
    agedys: c.agedys ?? "",
    importelicitacion: textoImporte(c.importelicitacion),
    importecontratacion: textoImporte(c.importecontratacion),
    postagedo: c.postagedo || "Sí",
  };
}

/**
 * Un importe escrito a mano: el punto es siempre de millares y la coma, decimal («1.234,56»). Vacío es
 * «sin importe» (`null`); `undefined` si no es un número o un punto no separa grupos de tres cifras.
 */
export function parseImporte(valor: string): number | null | undefined {
  const t = valor.trim();
  if (t === "") return null;
  if (!/^[+-]?((\d+|\d{1,3}(\.\d{3})+)(,\d*)?|,\d+)$/.test(t)) return undefined;
  const n = Number(t.replaceAll(".", "").replace(",", "."));
  return Number.isFinite(n) ? n : undefined;
}

/** Lo que sigue al nombre del campo cuando `parseImporte` rechaza lo escrito. */
export const FORMATO_IMPORTE =
  "no es válido. Use el punto solo para los millares y la coma para los decimales, como en 1.234,56.";

const idDe = (valor: string): number | null => (valor === "" ? null : Number(valor));

/** El cuerpo del `PUT`, o el motivo por el que el formulario no se puede enviar. */
export function cuerpoDe(f: Formulario): { cuerpo: CuerpoRegistrar } | { error: string } {
  const licitacion = parseImporte(f.importelicitacion);
  if (licitacion === undefined) return { error: `El importe de licitación ${FORMATO_IMPORTE}` };
  const contratacion = parseImporte(f.importecontratacion);
  if (contratacion === undefined) {
    return { error: `El importe de contratación ${FORMATO_IMPORTE}` };
  }
  const agedys = f.agedys === "" ? null : (AGEDYS.find((a) => a === f.agedys) ?? null);
  if (f.agedys !== "" && agedys === null) return { error: "La opción de AGEDYS no es válida." };
  const siNo = (v: string): "" | "Sí" | "No" => (v === "Sí" || v === "No" ? v : "");
  return {
    cuerpo: {
      ...f,
      agedys,
      aplicaestado: siNo(f.aplicaestado),
      hpsaplica: siNo(f.hpsaplica),
      postagedo: siNo(f.postagedo),
      aplicatareas4h: siNo(f.aplicatareas4h),
      importelicitacion: licitacion,
      importecontratacion: contratacion,
      idgradoclasificacion: idDe(f.idgradoclasificacion),
      idorganocontratacion: idDe(f.idorganocontratacion),
      idejercito: idDe(f.idejercito),
      idoficinaprograma: idDe(f.idoficinaprograma),
      idresponsablecalidad: idDe(f.idresponsablecalidad),
      idresponsableseguridad: idDe(f.idresponsableseguridad),
    },
  };
}

/**
 * Los cuatro combos de General con «+» (`ComandoNuevaClasificacion`, `ComandoNuevoEjercito`, `ComandoNuevoOC`
 * y `ComandoNuevaOficinaPrograma`, `Form_FormExpedienteGeneral.cls:40-160`): el catálogo que se da de alta, la
 * lista del combo que se recarga y el campo del formulario que queda elegido.
 */
export const ALTA_GENERAL = {
  grados: { lista: "grados", campo: "idgradoclasificacion" },
  organos: { lista: "organos", campo: "idorganocontratacion" },
  ejercitos: { lista: "ejercitos", campo: "idejercito" },
  oficinas: { lista: "oficinas", campo: "idoficinaprograma" },
} as const;
export type ClaveAltaGeneral = keyof typeof ALTA_GENERAL;

const porNombre = (a: OpcionCombo, b: OpcionCombo) =>
  a.nombre.toLowerCase().localeCompare(b.nombre.toLowerCase(), "es") || a.id - b.id;

/**
 * Lo que hacen `m_FormClasificacion_Alta`, `m_FormEjercito_Alta`, `m_FormOC_Alta` y `m_FormOficinaPrograma_Alta`
 * (`Form_FormExpedienteGeneral.cls:601-720`): recargar el combo con el catálogo y elegir la fila nueva. Solo
 * eso: el resto del formulario no cambia y el expediente no se guarda (no llaman a `Registrar`).
 */
export function alAltaGeneral(
  datos: DatosEdicion,
  form: Formulario,
  clave: ClaveAltaGeneral,
  nueva: OpcionCombo,
): { datos: DatosEdicion; form: Formulario } {
  const { lista, campo } = ALTA_GENERAL[clave];
  const opciones = [...datos[lista].filter((o) => o.id !== nueva.id), nueva].sort(porNombre);
  return {
    datos: { ...datos, [lista]: opciones },
    form: { ...form, [campo]: String(nueva.id) },
  };
}

/** Las opciones del combo Ordinal: «01» a «20» (`EstablecerCombos`, `Form_FormExpedienteGeneral.cls:566-568`). */
export const ORDINALES = Array.from({ length: 20 }, (_, i) => String(i + 1).padStart(2, "0"));

/** La opción «N/A» del responsable de seguridad (`:537`) y las personas con ese rol. */
export const opcionesSeguridad = (edicion: DatosEdicion): OpcionCombo[] => [
  { id: 0, nombre: "N/A" },
  ...edicion.seguridad,
];

const AMBITOS = ["DEFENSA", "FUERA", "HPS"];

/** Los ámbitos que ofrece el combo; el valor guardado se conserva tal cual aunque difiera en mayúsculas. */
export function opcionesAmbito(actual: string): string[] {
  if (actual === "") return AMBITOS;
  const igual = AMBITOS.findIndex((a) => a.toLowerCase() === actual.toLowerCase());
  return igual === -1 ? [...AMBITOS, actual] : AMBITOS.map((a, i) => (i === igual ? actual : a));
}

/** `Ambito_AfterUpdate` (`Form_FormExpedienteGeneral.cls:21-31`): el ámbito HPS marca «Aplica HPS». */
export function alElegirAmbito(f: Formulario, ambito: string): Formulario {
  return { ...f, ambito, ...(ambito === "HPS" ? { hpsaplica: "Sí" } : {}) };
}

/** Los campos que tienen botón «Hoy» (`Form_FormExpedienteFechas.cls:7-48`). */
export const CAMPOS_HOY = [
  "fechainiciolicitacion",
  "fechapreoferta",
  "fechaoferta",
  "fechadesestimada",
  "fechaperdida",
  "fechaadjudicacion",
  "fechafirmacontrato",
  "fechacertificacion",
] as const;
export type CampoHoy = (typeof CAMPOS_HOY)[number];

/** El día de hoy (`Date` de VBA) como `YYYY-MM-DD` en la hora local del navegador. */
export function hoyLocal(ahora: Date = new Date()): string {
  const dos = (n: number) => String(n).padStart(2, "0");
  return `${ahora.getFullYear()}-${dos(ahora.getMonth() + 1)}-${dos(ahora.getDate())}`;
}

export const ponerHoy = (f: Formulario, campo: CampoHoy, hoy: string): Formulario => ({
  ...f,
  [campo]: hoy,
});

/**
 * Lo que el formulario sabe de la cabecera para las reglas de dominio: las banderas son las guardadas
 * y `fechafingarantia` la del campo Fin de garantía (vacía si no se pasa).
 */
export function cabeceraDe(
  f: Formulario,
  edicion: DatosEdicion,
  fechafingarantia = "",
): CabeceraExpediente {
  return {
    ...edicion.banderas,
    fechafingarantia,
    aplicaestado: f.aplicaestado,
    nemotecnico: f.nemotecnico,
    ordinal: f.ordinal,
    garantiameses: f.garantiameses,
    fechapreoferta: f.fechapreoferta,
    fechaoferta: f.fechaoferta,
    fechaadjudicacion: f.fechaadjudicacion,
    fechadesestimada: f.fechadesestimada,
    fechaperdida: f.fechaperdida,
    fechainiciocontrato: f.fechainiciocontrato,
    fechafincontrato: f.fechafincontrato,
    fechafirmacontrato: f.fechafirmacontrato,
    fechacertificacion: f.fechacertificacion,
  };
}

/** El Fin de garantía que muestra la pestaña Fechas, solo lectura (`BeforeUpdate` de los tres campos). */
export function finGarantiaVista(
  inicial: Formulario,
  f: Formulario,
  edicion: DatosEdicion,
  finGuardado: string,
): string {
  return finGarantiaDelFormulario(
    cabeceraDe(inicial, edicion, finGuardado),
    cabeceraDe(f, edicion),
  );
}

/**
 * «ESTADO: …» de la pestaña Fechas (`Form_FormExpedienteFechas.cls:224`): `ESTADOCalculadoTitulo` en
 * mayúsculas; si el estado no se puede calcular, el motivo. `finGuardado` es el Fin de garantía guardado.
 */
export function estadoVista(
  inicial: Formulario,
  f: Formulario,
  edicion: DatosEdicion,
  hoy: string,
  finGuardado: string,
): { texto: string } | { error: string } {
  const cabecera = cabeceraDe(f, edicion, finGarantiaVista(inicial, f, edicion, finGuardado));
  try {
    return { texto: estadoTitulo(estadoCalculado(cabecera, hoy)).toUpperCase() };
  } catch (error) {
    return { error: error instanceof Error ? error.message : String(error) };
  }
}

/** El texto del campo Tipo, solo lectura (`TipoCalculadoTexto`, `Form_FormExpedienteGeneral.cls:393-395`). */
export function tipoVista(edicion: DatosEdicion): string {
  return tipoCalculadoTexto(tipoCalculado(edicion.banderas, edicion.padre)) ?? "";
}

/**
 * Los campos de General en lectura, con el número según el tipo guardado como lo muestra el formulario
 * (`EstablecerDatos`, `:329-355`): el AM y el expediente individual no lo tienen (se ocultan rótulo y
 * control), el lote lo llama «N.º de lote» y los basados «N.º de basado». Sin tipo se deja tal cual.
 */
export function camposGeneralVista(campos: Campo[]): Campo[] {
  const tipo = texto(valorDe(campos, "tipo"));
  if (tipo === "Acuerdo Marco" || tipo === "Expediente individual") {
    return campos.filter((c) => c.clave !== "ordinal");
  }
  if (tipo.startsWith("Contrato Basado")) {
    return campos.map((c) => (c.clave === "ordinal" ? { ...c, etiqueta: "N.º de basado" } : c));
  }
  return campos;
}

/**
 * Qué se ve del ordinal y del botón «Nemotécnico» según el tipo (`EstablecerDatos`, `:313-340`):
 * el AM y el expediente individual no tienen ordinal ni botón; el lote lo llama «N.º de lote» y los
 * basados «N.º de basado» (los «Nº DE LOTE» y «Nº BASADO» del legacy), y solo ellos tienen el botón.
 */
export function reglasOrdinal(edicion: DatosEdicion): {
  visible: boolean;
  etiqueta: string;
  botonNemotecnico: boolean;
} {
  const tipo = tipoCalculado(edicion.banderas, edicion.padre);
  if (tipo === TIPO_EXPEDIENTE.AM || tipo === TIPO_EXPEDIENTE.EXPIndividual) {
    return { visible: false, etiqueta: "", botonNemotecnico: false };
  }
  const lote = tipo === TIPO_EXPEDIENTE.Lote;
  const basado = tipo === TIPO_EXPEDIENTE.BasadoDeAM || tipo === TIPO_EXPEDIENTE.BasadoDeLote;
  return {
    visible: true,
    etiqueta: lote ? "N.º de lote" : "N.º de basado",
    botonNemotecnico: lote || basado,
  };
}

/**
 * El botón «Nemotécnico» (`ComandoRellenarNemotecnico_Click`, `:162-182`): el nemotécnico que sale
 * del padre, el ordinal y el ejército elegidos en el formulario.
 */
export function nemotecnicoDe(
  f: Formulario,
  edicion: DatosEdicion,
  ejercitos: OpcionCombo[],
): string {
  const ejercito = ejercitos.find((e) => String(e.id) === f.idejercito)?.nombre ?? null;
  return nemotecnicoCalculado(cabeceraDe(f, edicion), { padre: edicion.padre, ejercito });
}
