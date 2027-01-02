import type { FichaExpediente } from "../../shared/expedientes";
import { Campos } from "../Campos";
import { fecha, o } from "../solicitudes/formato";

export const fechaSiHay = (guardada: string | null) => (guardada ? fecha(guardada) : "N/A");

/** Fields of `frmDetalleExpediente` (`frmDetalleExpediente.cls:55` at 26be0a2), in the order of its form. */
export function DatosExpediente({ expediente: e }: { expediente: FichaExpediente }) {
  return (
    <Campos
      campos={[
        ["Título", o(e.titulo)],
        ["Nemotec.", o(e.nemotecnico)],
        ["CodExp", o(e.codigo)],
        ["Cod. Exp Largo", o(e.codigoLargo)],
        ["Cod. Actividad", o(e.codigoActividad)],
        ["Contratistas", o(e.contratistas.join(" | "))],
        ["Subcontratistas", o(e.subcontratistas.join(" | "))],
        ["R. Técnico", o(e.responsableTecnico)],
        ["R. Calidad", o(e.responsableCalidad)],
        ["RAC", o(e.rac)],
        ["F. inicio contrato", fechaSiHay(e.fechaInicio)],
        ["F. fin contrato", fechaSiHay(e.fechaFin)],
        ["F. fin garantía", fechaSiHay(e.fechaFinGarantia)],
      ]}
    />
  );
}
