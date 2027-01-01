import type { DatosPc } from "../../shared/datos-pc";
import type { Pestana } from "../../shared/datos-solicitud";
import { type Campo, casillas, grupo, opcion } from "./campos";
import { o } from "./formato";

/** Options, with the words of the Access. */
const VARIACION = ["Aumentará", "Disminuirá", "No Variará"];
const CLASIFICACION = ["Mayor", "Menor"];
const DECISION = ["Aprobado", "No aprobado"];
const MATERIAL = ["Material ya entregado", "Material por entregar"];

/** Fields of `subfrmDatosPC_*` and `subfrmDatosPCSUB_*` (26be0a2), in the order of each form. */
export function camposPc(datos: DatosPc): Record<Pestana, Campo[]> {
  const { general: g, detalle: d, motivos: m, aprobacion: a, autoridad: f } = datos;
  const empresa = datos.tipo === "PC" ? "Suministrador" : "Sub-Suministrador";
  return {
    general: [
      ["Referencia del Contrato/Inspección Oficial", o(g.refContratoInspeccionOficial), "mitad"],
      [`Referencia del ${empresa}`, o(g.referencia), "mitad"],
      ["Denominación del Contrato", o(g.denominacionContrato)],
      [`${empresa} (Nombre y Dirección)`, o(g.nombreDir)],
      ["Objeto del Contrato", o(g.objetoContrato)],
    ],
    detalle: [
      [
        "Descripción del Material, Elemento o Componente afectado",
        o(d.descripcionMaterialAfectado),
      ],
      ["Nº de la especificación, del Plano, etc.", o(d.numPlanoEspecificacion)],
      ["Descripción de la Propuesta de Cambio", o(d.descripcionPropuestaCambio)],
    ],
    motivos: [
      [
        "6. Motivo de la Propuesta de Cambio",
        casillas(
          ["Corregir deficiencias del proyecto", m.motivoCorregirDeficiencias],
          ["Mejorar la capacidad operativa del Sistema", m.motivoMejorarCapacidad],
          ["Aumentar el grado de nacionalización", m.motivoAumentarNacionalizacion],
          ["Mejorar la seguridad del personal", m.motivoMejorarSeguridad],
          ["Mejorar la fiabilidad del Sistema", m.motivoMejorarFiabilidad],
          ["Mejorar el índice coste/eficacia", m.motivoMejorarCosteEficacia],
          ["Otros", m.motivoOtros],
        ),
      ],
      // The Access leaves this box without a label.
      ["Detalle de «Otros»", o(m.motivoOtrosDetalle)],
      [
        "7. Incidencias",
        grupo(
          ["(a) Coste", opcion(m.incidenciaCoste, VARIACION), "mitad"],
          ["(b) Plazo", opcion(m.incidenciaPlazo, VARIACION), "mitad"],
          [
            "(c) Si el Cambio es autorizado",
            casillas(
              ["Seguridad", m.incidenciaSeguridad],
              ["Fiabilidad", m.incidenciaFiabilidad],
              ["Mantenibilidad", m.incidenciaMantenibilidad],
              ["Intercambiabilidad", m.incidenciaIntercambiabilidad],
              ["Vida Útil/Almacén", m.incidenciaVidaUtilAlmacen],
              ["Funcionamiento/Función", m.incidenciaFuncionamientoFuncion],
            ),
          ],
        ),
      ],
      ["8. Clasificación", opcion(m.impactoClasificacion, CLASIFICACION), "mitad"],
      ["9. El cambio afecta a", opcion(m.cambioAfectaAMaterial, MATERIAL), "mitad"],
    ],
    aprobacion: [
      [
        `10. Estudiado y aprobado (Oficina Técnica del ${empresa})`,
        grupo(["Nombre", o(a.firmaOficinaTecnicaNombre)]),
      ],
      [
        `11. Remitido en representación del ${empresa}`,
        grupo(["Nombre", o(a.firmaRepresentanteNombre)]),
      ],
    ],
    rac: [
      [
        "Parte 2 - A cumplimentar por el RAC delegador",
        datos.tipo === "PC"
          ? grupo(
              ["Código", o(datos.rac.racCodigo)],
              ["Observaciones", o(datos.rac.observacionesRac)],
              ["Nombre", o(datos.rac.racNombre)],
            )
          : grupo(
              ["Código", o(datos.rac.racCodigo)],
              ["Observaciones del RAC delegador", o(datos.rac.observacionesRacDelegador)],
              // The Access stores them here on import, and never shows them (`RacImportacionHelper.bas:22`).
              ["Observaciones importadas de Word", o(datos.rac.observacionesRac)],
              ["Nombre Delegador", o(datos.rac.racNombreDelegador)],
              ["Nombre", o(datos.rac.racNombre)],
            ),
      ],
    ],
    autoridad: [
      [
        "Aprobación de la autoridad responsable del diseño (si procede)",
        grupo(
          ["Observaciones", o(f.obsAprobacionAutoridadDiseno)],
          ["Nombre", o(f.nombreAutoridadDiseno)],
        ),
      ],
      [
        "Decisión (Órgano de Contratación)",
        grupo(
          ["Decisión", opcion(f.decisionFinal, DECISION)],
          ["Observaciones", o(f.obsDecisionFinal)],
          ["Nombre", o(f.nombreFirmanteFinal)],
        ),
      ],
    ],
  };
}
