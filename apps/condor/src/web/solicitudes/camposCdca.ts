import type { DatosCdca } from "../../shared/datos-cdca";
import type { Pestana } from "../../shared/datos-solicitud";
import {
  type Campo,
  CLASIFICACION,
  casillas,
  DECISION,
  grupo,
  opcion,
  siNo,
  VARIACION,
} from "./campos";
import { o } from "./formato";

type Propios = {
  general: Campo[];
  rac: Campo[];
  /** Whose answer `esAutoridadDiseno` is. */
  empresa: string;
  disposicion: string;
  decide: string;
};

/** What changes between `subfrmDatosCDCA_*` and `subfrmDatosCDCASUB_*`. */
function propios(datos: DatosCdca): Propios {
  const parte2 = grupo(
    ["Código", o(datos.rac.racCodigo)],
    ["Observaciones", o(datos.rac.observacionesRac)],
    ["Nombre", o(datos.rac.racNombre)],
  );
  if (datos.tipo === "CD_CA") {
    const { general: g } = datos;
    return {
      general: [
        ["Nº del contrato", o(g.numContrato), "mitad"],
        ["Referencia del Suministrador", o(g.refSuministrador), "mitad"],
        ["Suministrador (Nombre y Dirección)", o(g.suministradorNombreDir)],
      ],
      rac: [["Parte 2 - A cumplimentar por el RAC delegador", parte2]],
      empresa: "suministrador",
      disposicion: "Parte 3 - Disposición a cumplimentar por el órgano de contratación",
      decide: "Órgano de Contratación",
    };
  }
  const { general: g, rac } = datos;
  return {
    general: [
      ["Referencia del Suministrador", o(g.refSuministrador), "mitad"],
      ["Referencia del Sub-Suministrador", o(g.refSubsuministrador), "mitad"],
      ["Suministrador (Nombre y Dirección)", o(g.suministradorPrincipalNombreDir)],
      ["Sub-Suministrador (Nombre y Dirección)", o(g.subsuministradorNombreDir)],
    ],
    rac: [
      ["Parte 2 - A cumplimentar por el RAC delegado", parte2],
      [
        "Parte 4 - A cumplimentar por el RAC delegador",
        grupo(
          ["Observaciones", o(rac.observacionesRacDelegador)],
          ["Nombre", o(rac.racNombreDelegador)],
        ),
      ],
    ],
    // The form says «El suministrador», but stores the answer of the sub-supplier
    // (`Form_subfrmDatosCDCASUB_Impacto.form.txt:1147` and `.cls:34`).
    empresa: "sub-suministrador",
    disposicion: "Parte 3 - Disposición del suministrador principal",
    decide: "Suministrador Principal",
  };
}

/** Signature that may not apply. */
const opcional = (aplica: boolean, nombre: string | null) =>
  grupo(["Aplica", siNo(aplica), "mitad"], ["Nombre", o(nombre), "mitad"]);

/** Fields of `subfrmDatosCDCA_*` and `subfrmDatosCDCASUB_*` (26be0a2), in the order of each form. */
export function camposCdca(datos: DatosCdca): Record<Pestana, Campo[]> {
  const { general: g, detalle: d, motivos: m, aprobacion: a, autoridad: f } = datos;
  const { general, rac, empresa, disposicion, decide } = propios(datos);
  return {
    general: [
      ...general,
      ["Referencia de desviaciones o concesiones previas", o(g.refDesviacionesPrevias)],
      ["Requiere Modificación del contrato", siNo(g.requiereModificacionContrato)],
    ],
    detalle: [
      [
        "Identificación del material o componente (incluido el nº de pieza)",
        o(d.identificacionMaterial),
      ],
      ["Especificación / Plano Nº", o(d.numPlanoEspecificacion)],
      ["Cantidad / Periodo", o(d.cantidadPeriodo), "mitad"],
      ["Nº de serie / lote", o(d.numSerieLote), "mitad"],
      ["Causa de la No conformidad", o(d.causaNc)],
      [
        "Descripción y efecto de la No conformidad (acciones correctivas)",
        o(d.descripcionImpactoNc),
      ],
    ],
    motivos: [
      [
        "Características afectadas",
        casillas(
          ["Prestaciones", m.afectaPrestaciones],
          ["Seguridad", m.afectaSeguridad],
          ["Fiabilidad", m.afectaFiabilidad],
          ["Vida Útil", m.afectaVidaUtil],
          ["Medio Ambiente", m.afectaMedioambiente],
          ["Intercambiabilidad", m.afectaIntercambiabilidad],
          ["Mantenibilidad", m.afectaMantenibilidad],
          ["Apariencia", m.afectaApariencia],
          ["Otros", m.afectaOtros],
        ),
      ],
      ["Coste", opcion(m.impactoCoste, VARIACION), "mitad"],
      // Without a cost, this tab was never saved (`Form_subfrmDatosCDCA_Impacto.cls:31`).
      [
        "NC Considerada",
        opcion(m.clasificacionNc, CLASIFICACION, Boolean(m.impactoCoste)),
        "mitad",
      ],
      [
        `El ${empresa} es la Autoridad de Diseño`,
        m.esAutoridadDiseno === null ? "Sin contestar" : siNo(m.esAutoridadDiseno),
      ],
      ["Identificar a la Autoridad de Diseño", o(m.identificacionAutoridadDiseno)],
      ["Efecto en la fecha de entrega contractual", o(m.efectoFechaEntrega)],
    ],
    aprobacion: [
      [
        "Aprobación del responsable de ingeniería",
        grupo(["Nombre", o(a.firmaAprobacionRespIngenieriaNombre)]),
      ],
      [
        "Aprobación del responsable de producción",
        opcional(a.aplicaRespProduccion, a.firmaAprobacionRespProduccionNombre),
      ],
      [
        "Aprobación del responsable de calidad",
        grupo(["Nombre", o(a.firmaAprobacionRespCalidadNombre)]),
      ],
      [
        "Aprobación del responsable del diseño",
        opcional(a.aplicaRespDisenio, a.firmaAprobacionRespDisenioNombre),
      ],
      [
        "Aprobación del representante del suministrador",
        opcional(a.aplicaRepresentanteSum, a.firmaAprobacionRepresentanteSumNombre),
      ],
    ],
    rac,
    autoridad: [
      [
        disposicion,
        grupo(
          [`Decisión (${decide})`, opcion(f.decisionFinal, DECISION)],
          ["Observaciones", o(f.observacionesFinales)],
          ["Nombre", o(f.nombreFirmanteFinal)],
        ),
      ],
    ],
  };
}
