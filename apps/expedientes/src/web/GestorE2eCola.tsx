import type { PanelCola } from "../shared/e2e-gestor";
import {
  claseEstadoCola,
  fechaHoraE2e,
  generadoEl,
  resumenAhora,
  resumenAyer,
  textoEspera,
} from "./gestor-e2e";
import { Icon } from "./Icon";

export type SeccionCola = "ahora" | "ayer";

/** Una fecha o, sin dato, un guion con su texto para lectores de pantalla. */
export function SinDato({ lectura }: { lectura: string }) {
  return (
    <>
      <span className="nul" aria-hidden="true">
        —
      </span>
      <span className="sr">{lectura}</span>
    </>
  );
}

const Estado = ({ valor }: { valor: string }) => (
  <span className={`badge ${claseEstadoCola(valor)}`}>{valor}</span>
);

/**
 * Panel fijo de la cola de exportación (`E2EColaHtmlSnapshot`): AHORA (las 50 últimas filas) y AYER, con
 * sus contadores, la espera de la fila pendiente más antigua, «Refrescar» y la hora de la instantánea. Sin acciones sobre las filas.
 */
export function ColaPanel({
  panel,
  cargando,
  error,
  seccion,
  onSeccion,
  nuevo,
  onRefrescar,
  actualizada,
}: {
  panel: PanelCola | undefined;
  cargando: boolean;
  error: boolean;
  seccion: SeccionCola;
  onSeccion: (s: SeccionCola) => void;
  /** `IDCola` de la fila recién encolada, que se resalta. */
  nuevo: number | null;
  onRefrescar: () => void;
  /** Aviso para lectores de pantalla tras refrescar. */
  actualizada: string;
}) {
  const t = panel?.ahora.totales;
  const espera = textoEspera(panel?.ahora.esperaMinutos ?? null);
  return (
    <section className="card ge-dock" aria-labelledby="ge-h-cola">
      <div className="ge-dh">
        <h2 className="cl big" id="ge-h-cola">
          COLA DE EXPORTACIÓN E2E
        </h2>
        <fieldset className="ge-seg" aria-label="Sección de la cola">
          <div className="seg">
            <label>
              <input
                type="radio"
                name="ge-cola"
                checked={seccion === "ahora"}
                onChange={() => onSeccion("ahora")}
              />
              Ahora{" "}
              {t && (
                <span className="n num">
                  {t.total}
                  <span className="sr"> filas</span>
                </span>
              )}
            </label>
            <label>
              <input
                type="radio"
                name="ge-cola"
                checked={seccion === "ayer"}
                onChange={() => onSeccion("ayer")}
              />
              Ayer
            </label>
          </div>
        </fieldset>
        {t && (
          <ul className="ge-tally" aria-label="Resumen de la cola ahora">
            <li>
              Pendiente <b className="num">{t.pendiente}</b>
            </li>
            <li>
              Enviado <b className="num">{t.enviado}</b>
            </li>
            <li>
              Error <b className="num">{t.error}</b>
            </li>
          </ul>
        )}
        <div className="ge-rf">
          <span className="fresh">
            <span className="pulse" aria-hidden="true" />
            <span>{panel ? generadoEl(panel.generadoEl) : "Sin cargar"}</span>
          </span>
          <button className="btn mini" type="button" onClick={onRefrescar} disabled={cargando}>
            <Icon nombre="reset" tam="sm" />
            Refrescar
          </button>
        </div>
      </div>
      <div className="sr" role="status" aria-live="polite">
        {actualizada}
      </div>
      {error && (
        <p className="ge-vac" role="alert">
          <b>No se ha podido cargar la cola.</b> Pulse «Refrescar» para intentarlo de nuevo.
        </p>
      )}
      {!error && !panel && <p className="ge-vac">Cargando la cola…</p>}
      {panel && seccion === "ahora" && (
        <div className="ge-dbody">
          <p className="ge-cn num">{resumenAhora(panel.ahora.totales)}</p>
          {espera && <p className="ge-cn num">{espera}</p>}
          <div className="ge-lw">
            {panel.ahora.filas.length === 0 ? (
              <p className="ge-vac">La cola está vacía</p>
            ) : (
              <table className="ge-tabla" aria-label="Cola E2E ahora (últimas 50 filas)">
                <thead>
                  <tr>
                    <th scope="col" className="r">
                      IDCola
                    </th>
                    <th scope="col" className="r">
                      IDExpediente
                    </th>
                    <th scope="col" className="r">
                      Ordinal
                    </th>
                    <th scope="col">Nemotécnico</th>
                    <th scope="col">Estado</th>
                    <th scope="col">TipoOrigen</th>
                    <th scope="col">F. detección</th>
                    <th scope="col">F. procesado</th>
                  </tr>
                </thead>
                <tbody>
                  {panel.ahora.filas.map((f) => (
                    <tr key={f.idCola} className={f.idCola === nuevo ? "nuevo" : undefined}>
                      <td className="r num">{f.idCola}</td>
                      <td className="r num">{f.idExpediente}</td>
                      <td className="r num">{f.ordinal}</td>
                      <td>
                        {f.nemotecnico ? (
                          <b>{f.nemotecnico}</b>
                        ) : (
                          <SinDato lectura="Sin nemotécnico" />
                        )}
                      </td>
                      <td>
                        <Estado valor={f.estado} />
                      </td>
                      <td>{f.tipoOrigen}</td>
                      <td className="num">{fechaHoraE2e(f.fechaDeteccion)}</td>
                      <td className="num">
                        {fechaHoraE2e(f.fechaProcesado) ?? <SinDato lectura="Sin procesar" />}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </div>
      )}
      {panel && seccion === "ayer" && (
        <div className="ge-dbody">
          <p className="ge-cn num">{resumenAyer(panel.ayer.totales)}</p>
          <div className="ge-lw">
            {panel.ayer.filas.length === 0 ? (
              <p className="ge-vac">Ayer no hubo movimiento de la cola E2E</p>
            ) : (
              <table className="ge-tabla" aria-label={`Cola E2E de ayer (${panel.ayer.dia})`}>
                <thead>
                  <tr>
                    <th scope="col" className="r">
                      IDCola
                    </th>
                    <th scope="col" className="r">
                      IDExpediente
                    </th>
                    <th scope="col" className="r">
                      Ordinal
                    </th>
                    <th scope="col">Estado</th>
                    <th scope="col">EstadoImportacion</th>
                    <th scope="col">F. procesado</th>
                    <th scope="col">F. verificación</th>
                    <th scope="col">Motivo del fallo</th>
                  </tr>
                </thead>
                <tbody>
                  {panel.ayer.filas.map((f) => (
                    <tr key={f.idCola}>
                      <td className="r num">{f.idCola}</td>
                      <td className="r num">{f.idExpediente}</td>
                      <td className="r num">{f.ordinal}</td>
                      <td>
                        <Estado valor={f.estado} />
                      </td>
                      <td>
                        <Estado valor={f.estadoImportacion} />
                      </td>
                      <td className="num">
                        {fechaHoraE2e(f.fechaProcesado) ?? <SinDato lectura="Sin procesar" />}
                      </td>
                      <td className="num">
                        {fechaHoraE2e(f.fechaVerificacion) ?? <SinDato lectura="Sin verificar" />}
                      </td>
                      <td title={f.motivoFallo ?? undefined}>
                        {f.motivoFallo ?? <SinDato lectura="Sin fallo" />}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </div>
      )}
    </section>
  );
}
