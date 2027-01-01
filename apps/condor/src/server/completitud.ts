import type { Kysely } from "kysely";
import type { DatosCdca } from "../shared/datos-cdca.js";
import type { DatosPc } from "../shared/datos-pc.js";
import { esTipoCdca, leerDatosCdca } from "./datos-cdca.js";
import { esTipoPc, leerDatosPc } from "./datos-pc.js";
import type { Database } from "./db.js";

/** Without a stored row (`guardados`), `general` only has calculated values. */
export type DatosLeidos = (DatosPc | DatosCdca) & { guardados: boolean };

type Texto = string | null;
/** `Trim` of VBA only removes spaces: a line break counts as text. */
const conTexto = (...textos: Texto[]) => textos.every((t) => /[^ ]/.test(t ?? ""));
const esOpcion = (texto: Texto, opciones: string[]) =>
  opciones.includes((texto ?? "").replace(/^ +| +$/g, "").toUpperCase());

const VARIACION = ["AUMENTARÁ", "DISMINUIRÁ", "NO VARIARÁ"];
const CLASIFICACION = ["MAYOR", "MENOR"];
const MATERIAL = ["MATERIAL YA ENTREGADO", "MATERIAL POR ENTREGAR"];

/** At least one, and «Otros» only with its detail. */
const conMotivo = (m: DatosPc["motivos"]) =>
  m.motivoOtros
    ? conTexto(m.motivoOtrosDetalle)
    : m.motivoCorregirDeficiencias ||
      m.motivoMejorarCapacidad ||
      m.motivoAumentarNacionalizacion ||
      m.motivoMejorarSeguridad ||
      m.motivoMejorarFiabilidad ||
      m.motivoMejorarCosteEficacia;

/**
 * Which parts of a solicitud are complete, to show it and to let it advance. Same rules as the `Es…Completa` of
 * `DatosPCServicio.cls:666`, `DatosPCSUBServicio.cls:494`, `DatosCDCAServicio.cls:631` and
 * `DatosCDCASUBServicio.cls:446` at 26be0a2. Nothing is complete without a stored row.
 */
export function partesCompletas(datos?: DatosLeidos) {
  if (!datos?.guardados) return { general: false, tecnica: false, aprobacion: false, rac: false };
  const rac = conTexto(datos.rac.racCodigo, datos.rac.racNombre);
  if (datos.tipo === "PC" || datos.tipo === "PC_SUB") {
    const { general: g, detalle, motivos, aprobacion } = datos;
    return {
      general:
        conTexto(g.refContratoInspeccionOficial, g.referencia, g.denominacionContrato) &&
        conTexto(g.nombreDir, g.objetoContrato),
      tecnica:
        conTexto(detalle.descripcionMaterialAfectado, detalle.descripcionPropuestaCambio) &&
        esOpcion(motivos.incidenciaCoste, VARIACION) &&
        esOpcion(motivos.incidenciaPlazo, VARIACION) &&
        esOpcion(motivos.impactoClasificacion, CLASIFICACION) &&
        esOpcion(motivos.cambioAfectaAMaterial, MATERIAL) &&
        conMotivo(motivos),
      aprobacion: conTexto(
        aprobacion.firmaOficinaTecnicaNombre,
        aprobacion.firmaRepresentanteNombre,
      ),
      rac,
    };
  }
  const { detalle, motivos, aprobacion: a } = datos;
  // CD_CA_SUB also asks for `requiereModificacionContrato`, which is never empty in a stored row.
  const general =
    datos.tipo === "CD_CA"
      ? [
          datos.general.numContrato,
          datos.general.refSuministrador,
          datos.general.suministradorNombreDir,
        ]
      : [
          datos.general.refSubsuministrador,
          datos.general.suministradorPrincipalNombreDir,
          datos.general.subsuministradorNombreDir,
        ];
  return {
    general: conTexto(...general),
    tecnica:
      conTexto(detalle.identificacionMaterial, detalle.causaNc, detalle.descripcionImpactoNc) &&
      esOpcion(motivos.impactoCoste, VARIACION) &&
      esOpcion(motivos.clasificacionNc, CLASIFICACION),
    aprobacion: conTexto(a.firmaAprobacionRespIngenieriaNombre, a.firmaAprobacionRespCalidadNombre),
    rac,
  };
}

/** Reads the stored row. A type that is not one of the four has nothing complete. */
export async function leerPartesCompletas(db: Kysely<Database>, id: number, tipo: string) {
  if (esTipoPc(tipo)) return partesCompletas(await leerDatosPc(db, id, tipo));
  return partesCompletas(esTipoCdca(tipo) ? await leerDatosCdca(db, id, tipo) : undefined);
}
