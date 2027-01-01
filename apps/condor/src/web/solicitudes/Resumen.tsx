import { Fragment, type ReactNode } from "react";
import type { ResumenSolicitud } from "../../shared/solicitud";
import { fecha, fechaYHora, o } from "./formato";

type Props = { resumen: ResumenSolicitud };

const noConformidad = (nc: ResumenSolicitud["ncAsociada"]) =>
  nc ? o(nc.codigo, `ID: ${nc.id} (No encontrada)`) : "N/A";

/** Fields of `GenerarHTML_FichaResumen` (`WorkflowServicio.cls:3083` at 26be0a2), in its order. */
export function Resumen({ resumen: r, tiempoCiclo }: Props & { tiempoCiclo: ReactNode }) {
  const campos: [string, ReactNode][] = [
    ["Tipo", r.tipoNombre],
    ["F. Solicitud", fecha(r.fechaCreacion)],
    ["Decisión Calidad", r.decisionCalidad],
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

/** `AvisoRechazada` (`CancelacionFormHelper.bas:65` at 26be0a2). Here the rejection cannot be undone yet. */
export function AvisoRechazada({ resumen: { rechazada, rechazo } }: Props) {
  if (!rechazada) return null;
  return (
    <div className="note red">
      <p>
        <b>La solicitud está rechazada: solo se puede consultar.</b>
      </p>
      {rechazo && (
        <p className="sol-texto">
          Rechazada el {fecha(rechazo.fecha)} por {o(rechazo.usuario)}. Motivo: {o(rechazo.motivo)}
        </p>
      )}
    </div>
  );
}

/** Description and box of the state, and the reason that the Access opens with «Ver Detalle». */
export function EstadoActual({ resumen: r }: Props) {
  return (
    <>
      <p>{o(r.descripcionEstado)}</p>
      {r.avisoEstado && (
        <p className="note blu">
          {r.avisoEstado.titulo && <b>{r.avisoEstado.titulo} </b>}
          {r.avisoEstado.texto}
        </p>
      )}
      {r.motivoRechazo !== null && (
        <p className="note red sol-texto">
          <b>Motivo de rechazo:</b> {o(r.motivoRechazo)}
        </p>
      )}
    </>
  );
}
