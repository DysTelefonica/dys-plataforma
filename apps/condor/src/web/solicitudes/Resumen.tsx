import { Fragment, type ReactNode } from "react";
import type { ResumenSolicitud } from "../../shared/solicitud";
import { fecha, fechaYHora, o } from "./formato";

type Props = { resumen: ResumenSolicitud };

const noConformidad = (nc: ResumenSolicitud["ncAsociada"]) =>
  nc ? o(nc.codigo, `ID: ${nc.id} (No encontrada)`) : "N/A";

/** Fields of `GenerarHTML_FichaResumen` (`WorkflowServicio.cls:3083` at 26be0a2), in its order. */
export function Resumen({
  resumen: r,
  tiempoCiclo,
  verDetalle,
}: Props & { tiempoCiclo: ReactNode; verDetalle?: () => void }) {
  // The Access offers the reason beside the decision too (`WorkflowServicio.cls:3136`).
  const decision =
    verDetalle && r.motivoRechazo !== null && r.decisionCalidad !== null ? (
      <>
        {r.decisionCalidad}{" "}
        <button type="button" className="descarga" onClick={verDetalle}>
          [Ver Detalle]
        </button>
      </>
    ) : (
      r.decisionCalidad
    );
  const campos: [string, ReactNode][] = [
    ["Tipo", r.tipoNombre],
    ["F. Solicitud", fecha(r.fechaCreacion)],
    ["Decisión Calidad", decision],
    ["NC Asociada", noConformidad(r.ncAsociada)],
    ["Expediente", `${o(r.nemotecnico)} (${o(r.codigoExpediente)})`],
    ["Contratista", o(r.contratistas.join(" | "))],
    ["Sub-suministradores", o(r.subsuministradores.join(" | "))],
    ["Resp. Técnico", o(r.responsableTecnico)],
    ["Técnico Calidad", o(r.responsableCalidad)],
    ["Creado por", `${o(r.creadaPor)} el ${fechaYHora(r.fechaCreacion)}`],
    ["Tiempo de Ciclo", tiempoCiclo],
  ];
  return (
    <dl className="sol-kv">
      {campos
        // The Access leaves out the whole row when there is no decision.
        .filter(([, valor]) => valor !== null)
        .map(([nombre, valor]) => (
          <Fragment key={nombre}>
            <dt>{nombre}</dt>
            <dd>{valor}</dd>
          </Fragment>
        ))}
    </dl>
  );
}

/** `AvisoRechazada` (`CancelacionFormHelper.bas:65` at 26be0a2), with its sentence. */
export function AvisoRechazada({ resumen: { rechazada, rechazo } }: Props) {
  if (!rechazada) return null;
  return (
    <div className="note red">
      <p>
        <b>La solicitud está rechazada: solo se puede consultar o deshacer el rechazo.</b>
      </p>
      {rechazo && (
        <p className="sol-texto">
          Rechazada el {fecha(rechazo.fecha)} por {o(rechazo.usuario)}. Motivo: {o(rechazo.motivo)}
        </p>
      )}
    </div>
  );
}
