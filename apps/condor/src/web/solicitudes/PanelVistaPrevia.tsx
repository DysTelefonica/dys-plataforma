import type { DetalleSolicitud, EstadoCatalogo } from "../../shared/solicitudes";
import { claseEstado, claseTipo } from "./ListaSolicitudes";

type Props = {
  detalle: DetalleSolicitud | undefined;
  cargando: boolean;
  error: string | undefined;
  estados: readonly EstadoCatalogo[];
  onCerrar: () => void;
};

/** Read-only preview pane: workflow progress, expediente, responsables, attachments and next milestone. */
export function PanelVistaPrevia({ detalle, cargando, error, estados, onCerrar }: Props) {
  if (error) {
    return (
      <aside className="sol-detalle" aria-label="Vista previa de la solicitud">
        <p className="note red" role="alert">
          {error}
        </p>
        <button type="button" className="btn sol-btn-compacto" onClick={onCerrar}>
          Cerrar vista previa
        </button>
      </aside>
    );
  }

  if (!detalle) {
    return (
      <aside className="sol-detalle" aria-label="Vista previa de la solicitud">
        <p role="status">{cargando ? "Cargando vista previa…" : "Seleccione una solicitud."}</p>
      </aside>
    );
  }

  const ordenados = [...estados].sort(
    (a, b) => (a.orden ?? a.id) - (b.orden ?? b.id) || a.id - b.id,
  );
  const actual = ordenados.findIndex((e) => e.id === detalle.estado.id);
  const enFlujo = ordenados.filter((e) => !e.esFinal || e.id === detalle.estado.id);

  return (
    <aside className="sol-detalle" aria-label="Vista previa de la solicitud">
      <div className="sol-detalle-top">
        <span className={claseTipo(detalle.tipo)}>{detalle.tipo}</span>
        <span className={claseEstado(detalle.estado.id)}>
          {detalle.estado.id} · {detalle.estado.nombre}
        </span>
        <button type="button" className="btn sol-btn-compacto" onClick={onCerrar}>
          Cerrar
        </button>
      </div>

      <div>
        <h2 className="num">{detalle.codigo}</h2>
        <p className="sol-detalle-asunto">
          {detalle.titulo ?? "Sin asunto registrado en la ficha"}
        </p>
      </div>

      {enFlujo.length > 0 && (
        <ol className="sol-pasos" aria-label="Progreso del flujo de estados">
          {enFlujo.map((estado) => {
            const posicion = ordenados.indexOf(estado);
            const clase =
              estado.id === detalle.estado.id
                ? "sol-paso ahora"
                : posicion < actual
                  ? "sol-paso hecho"
                  : "sol-paso";
            return (
              <li key={estado.id} className={clase}>
                <span className="num">{estado.id}</span>
                <span>{estado.nombre}</span>
              </li>
            );
          })}
        </ol>
      )}

      <dl className="sol-kv">
        <dt>Expediente</dt>
        <dd className="num">
          {detalle.expediente.codExpediente ?? "N/A"}
          {detalle.expediente.nemotecnico ? ` · ${detalle.expediente.nemotecnico}` : ""}
          {detalle.expediente.pecal && detalle.expediente.pecal.toLowerCase() !== "no"
            ? ` · PECAL ${detalle.expediente.pecal}`
            : ""}
        </dd>
        <dt>Suministrador</dt>
        <dd>{detalle.suministrador ?? "N/A"}</dd>
        <dt>Resp. técnico</dt>
        <dd>{detalle.responsableTecnico ?? "N/A"}</dd>
        <dt>Resp. calidad</dt>
        <dd>{detalle.responsableCalidad ?? "N/A"}</dd>
        <dt>Adjuntos</dt>
        <dd className="num">
          {detalle.adjuntos.total} {detalle.adjuntos.total === 1 ? "fichero" : "ficheros"} en{" "}
          {detalle.adjuntos.etapas} {detalle.adjuntos.etapas === 1 ? "etapa" : "etapas"}
        </dd>
        <dt>NC asociada</dt>
        <dd className="num">
          {detalle.ncAsociada
            ? `${detalle.ncAsociada.codigo ?? "Sin código"} (id ${detalle.ncAsociada.id})`
            : "Ninguna"}
        </dd>
        <dt>Revisión Calidad</dt>
        <dd>{detalle.revisionCalidad.estado}</dd>
        <dt>Días en estado</dt>
        <dd className="num">{detalle.diasEnEstado ?? "Sin fecha"}</dd>
        <dt>Creación</dt>
        <dd className="num">{detalle.fechaCreacion ?? "Sin fecha"}</dd>
      </dl>

      <div className="note blu">
        <b>Siguiente hito:</b> {detalle.resumen}
      </div>

      {detalle.revisionCalidad.comentarios && (
        <div className="sol-caja">
          <b>Comentarios de Calidad:</b> {detalle.revisionCalidad.comentarios}
        </div>
      )}

      <p className="intro">
        Vista previa de solo lectura. La ficha completa por bloques y la descarga de adjuntos se
        activan en la siguiente fase.
      </p>
    </aside>
  );
}
