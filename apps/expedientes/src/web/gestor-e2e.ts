import type { PanelCola } from "../shared/e2e-gestor";
import { MOTIVO_BAJA_GESTOR } from "../shared/e2e-gestor";
import type { NombreIcono } from "./Icon";

/*
 * Textos y estados del Gestor E2E que no dependen de React (`GestorE2e.tsx`): fechas del legacy,
 * concordancia, qué acciones se habilitan y por qué, y los resúmenes de la cola.
 */

/** `YYYY-MM-DD HH:MM:SS` (hora de Madrid) → `dd/mm/aaaa`; `null` si no hay dato. */
export const fechaE2e = (instante: string | null): string | null =>
  instante ? `${instante.slice(8, 10)}/${instante.slice(5, 7)}/${instante.slice(0, 4)}` : null;

/** `YYYY-MM-DD HH:MM:SS` → `dd/mm/aaaa HH:MM:SS`; `null` si no hay dato. */
export const fechaHoraE2e = (instante: string | null): string | null =>
  instante ? `${fechaE2e(instante)} ${instante.slice(11, 19)}` : null;

export const generadoEl = (instante: string): string =>
  `Generado el ${fechaE2e(instante)} a las ${instante.slice(11, 19)}`;

const plural = (n: number, uno: string, varios: string) => (n === 1 ? uno : varios);

export const textoContadorEnlaces = (n: number): string => `${n} ${plural(n, "enlace", "enlaces")}`;

/** «Familia: N hijos» del legacy (solo los hijos directos). */
export const textoHijos = (n: number): string => `Familia: ${n} ${plural(n, "hijo", "hijos")}`;

/** El texto de la confirmación de «Desvincular»: cuántos expedientes con enlace vivo se dan de baja. */
export const textoConfirmarDesvincular = (
  nemotecnico: string | null,
  enlazados: number,
): string => {
  const quien = nemotecnico ? `«${nemotecnico}»` : "el expediente";
  const cuantos = `${enlazados} ${plural(enlazados, "expediente", "expedientes")}`;
  const les = plural(enlazados, "Se le dará", "Se les dará");
  return `¿Desvincular ${quien} y toda su familia (${cuantos}) de E2E? ${les} de baja con el motivo «${MOTIVO_BAJA_GESTOR}».`;
};

export type EstadoAcciones = {
  desvincular: boolean;
  exportar: boolean;
  json: boolean;
  /** Por qué están como están: se muestra siempre junto a los botones. */
  motivo: string;
  icono: Extract<NombreIcono, "info" | "eye">;
};

/**
 * Qué acciones se pueden usar con la fila elegida. «Desvincular» y «Exportar a E2E ahora» exigen enlace
 * vivo (`HabilitarDesvincular`); «Generar JSON» vale con cualquier fila. En «Ver como» no se escribe.
 */
export function estadoAcciones({
  verComo,
  fila,
  familia,
}: {
  verComo: boolean;
  fila: { fechaBaja: string | null } | null;
  familia: { miembros: number; enlazados: number } | undefined;
}): EstadoAcciones {
  if (verComo) {
    return {
      desvincular: false,
      exportar: false,
      json: false,
      motivo: "«Ver como» es de solo lectura: las acciones están desactivadas.",
      icono: "eye",
    };
  }
  if (!fila) {
    return {
      desvincular: false,
      exportar: false,
      json: false,
      motivo: "Seleccione un enlace de la lista para actuar sobre él.",
      icono: "info",
    };
  }
  if (fila.fechaBaja) {
    return {
      desvincular: false,
      exportar: false,
      json: true,
      motivo: `Este enlace está dado de baja desde el ${fechaE2e(fila.fechaBaja)}: solo puede generarse su JSON.`,
      icono: "info",
    };
  }
  return {
    desvincular: true,
    exportar: true,
    json: true,
    motivo: familia
      ? `Actúan sobre la familia completa: ${familia.miembros} ${plural(familia.miembros, "expediente", "expedientes")} (la raíz y toda su descendencia).`
      : "Actúan sobre la familia completa: la raíz y toda su descendencia.",
    icono: "info",
  };
}

/** Color del estado de una fila de la cola (`Estado` y `EstadoImportacion` reales de `TbE2ECola`). */
export function claseEstadoCola(estado: string): "b-amb" | "b-grn" | "b-red" | "b-gry" {
  if (estado === "Pendiente") return "b-amb";
  if (estado === "Enviado" || estado === "Procesado") return "b-grn";
  if (estado === "Error" || estado === "Fallido") return "b-red";
  return "b-gry";
}

type TotalesAhora = PanelCola["ahora"]["totales"];
type TotalesAyer = PanelCola["ayer"]["totales"];

/** `CalcularTotalesAhora` del legacy: total y desglose por estado y origen. */
export const resumenAhora = (t: TotalesAhora): string =>
  t.total === 0
    ? "Total encolado = 0 filas"
    : `Total encolado = ${t.total} ${plural(t.total, "fila", "filas")} · Estado: Pendiente ${t.pendiente}, Enviado ${t.enviado}, Error ${t.error} · Origen: Auto ${t.auto}, Manual ${t.manual}`;

/** Cuánto lleva esperando la fila «Pendiente» más antigua; `null` si no hay ninguna. */
export function textoEspera(minutos: number | null): string | null {
  if (minutos === null) return null;
  const horas = Math.floor(minutos / 60);
  const dias = Math.floor(horas / 24);
  const partes =
    dias > 0
      ? [`${dias} ${plural(dias, "día", "días")}`, horas % 24 > 0 && `y ${horas % 24} h`]
      : [horas > 0 && `${horas} h`, minutos % 60 > 0 && `${minutos % 60} min`];
  const tiempo = partes.filter(Boolean).join(" ") || "menos de 1 min";
  return `La fila pendiente más antigua espera desde hace ${tiempo}.`;
}

/** `CalcularTotalesAyer` del legacy. */
export const resumenAyer = (t: TotalesAyer): string =>
  t.total === 0
    ? "Total ayer = 0 filas"
    : `Total ayer = ${t.total} ${plural(t.total, "fila", "filas")} (${t.pendientes} pendientes + ${t.procesadas} procesadas + ${t.fallidas} fallidas)`;

/** El nombre del adjunto que manda el servidor (`E2E_Expediente_<ID>_<yyyymmddhhnnss>.json`). */
export const nombreDescarga = (contentDisposition: string | null, id: number): string =>
  /filename="([^"]+)"/.exec(contentDisposition ?? "")?.[1] ?? `E2E_Expediente_${id}.json`;
