import { type ReactNode, useState } from "react";
import type { EnvioRac, EstadoHistorial, RechazoCalidad } from "../../shared/historial";
import type { CambiosRechazo } from "../../shared/rechazo";
import { rutaAdjunto } from "../api";
import { Descargar } from "../Descargar";
import { duracion, fechaYHora, o } from "./formato";

/** What somebody wrote: a very long word breaks instead of widening its table. */
export const libre = (guardado: string | null, falta?: string) => (
  <span className="sol-libre">{o(guardado, falta)}</span>
);
const cuando = (guardada: string | null) => (guardada ? fechaYHora(guardada) : "N/A");

/** Part of the record that folds. It starts open where its tables fit, and folded on narrow screens. */
export function Parte({
  titulo,
  cuenta,
  children,
}: {
  titulo: string;
  cuenta?: string;
  children: ReactNode;
}) {
  const [abierta] = useState(() => matchMedia("(min-width: 901px)").matches);
  return (
    <details className="sol-parte" open={abierta}>
      <summary>
        <h3>{titulo}</h3>
        {cuenta && <span className="sub"> {cuenta}</span>}
      </summary>
      {children}
    </details>
  );
}

type Fila = {
  clave: string | number;
  actual?: boolean;
  /** One for each column; the first one names the row. Null if the column does not apply. */
  celdas: ReactNode[];
  /** In the whole width, under the cells. */
  debajo?: ReactNode;
};

/** Table that turns into one card for each row where it does not fit, as the list does. */
export function Tabla({
  nombre,
  conTitulo,
  columnas,
  filas,
}: {
  nombre: string;
  conTitulo?: boolean;
  columnas: string[];
  filas: Fila[];
}) {
  return (
    <table className="sol-datos" aria-label={conTitulo ? undefined : nombre}>
      {conTitulo && <caption>{nombre}</caption>}
      <thead>
        <tr>
          {columnas.map((columna) => (
            <th key={columna} scope="col">
              {columna}
            </th>
          ))}
        </tr>
      </thead>
      {filas.map(({ clave, actual, celdas, debajo }) => (
        <tbody key={clave}>
          <tr aria-current={actual ? "step" : undefined}>
            <th scope="row">{celdas[0]}</th>
            {columnas.slice(1).map((columna, i) => (
              <td key={columna} data-l={columna}>
                {celdas[i + 1]}
              </td>
            ))}
          </tr>
          {debajo && (
            <tr>
              <td colSpan={columnas.length}>{debajo}</td>
            </tr>
          )}
        </tbody>
      ))}
    </table>
  );
}

/** `tbestados` id (`modEnumeradores.bas:44` at 26be0a2). */
const RECHAZADA = 9;

type PropsEstados = {
  idSolicitud: string;
  estados: EstadoHistorial[];
  /** Name of the current state. Without it, nothing says which of the others are still to come. */
  actual: string | null | undefined;
  /** The one of the summary, which changes after a rejection by Calidad. */
  descripcionActual: string | null;
};

/**
 * Steps of `GenerarHTML_VisualizadorDeEstado` (`WorkflowServicio.cls:98` at 26be0a2) with the times of
 * `GenerarHTML_GraficoTiempos` (`:3190`). The steps leave out Rechazado or, if it is the current one, Aprobada.
 */
export function Estados({ idSolicitud, estados, actual, descripcionActual }: PropsEstados) {
  const idActual = estados.find((e) => e.nombre === actual)?.id;
  const marcaDe = (e: EstadoHistorial): [marca: string, clase: string] | undefined => {
    if (e.detalle) return ["Pasado", "b-grn"];
    if (idActual === undefined) return undefined;
    if (e.id === idActual) return ["Actual", "b-amb"];
    return [e.id === RECHAZADA || idActual === RECHAZADA ? "No aplica" : "Futuro", "b-gry"];
  };
  return (
    <Tabla
      nombre="Estados y tiempos"
      columnas={["Estado", "Tiempo", "Inicio", "Fin", "Cerrado por", "Vueltas"]}
      filas={estados.map((e) => {
        const marca = marcaDe(e);
        const esActual = e.id === idActual;
        const descripcion = o(esActual ? descripcionActual : e.descripcion, "");
        const d = e.detalle;
        return {
          clave: e.id,
          actual: esActual,
          celdas: [
            <>
              {e.nombre}
              {marca && (
                <>
                  {" "}
                  <span className={`badge ${marca[1]}`}>{marca[0]}</span>
                </>
              )}
              {descripcion && <p className="sub">{descripcion}</p>}
            </>,
            // After going back, a later state can already have some time.
            d || esActual || e.minutos > 0 ? duracion(e.minutos) : null,
            ...(d ? [cuando(d.inicio), cuando(d.fin), o(d.cerradoPor), d.vueltas] : []),
          ],
          debajo: d && d.idAdjunto !== null && (
            <Descargar ruta={rutaAdjunto(idSolicitud, d.idAdjunto)}>
              Descargar el documento<span className="sr"> de {e.nombre}</span>
            </Descargar>
          ),
        };
      })}
    />
  );
}

const hayCampos = (cambios: CambiosRechazo) => cambios.bloques.some((b) => b.campos.length > 0);

/** `GenerarHTML_DeltasRechazo` (`WorkflowServicio.cls:3942` at 26be0a2), here for each rejection. */
function Cambios({ rechazo: { fecha, cambios } }: { rechazo: RechazoCalidad }) {
  if (!cambios) return <p className="sub">No se guardó ningún cambio tras este rechazo.</p>;
  if (cambios.ilegible) {
    return (
      <p className="note amb">Hay cambios guardados tras este rechazo, pero no se pueden leer.</p>
    );
  }
  if (!hayCampos(cambios)) {
    return (
      <p className="sub">
        Los datos que se cambiaron tras este rechazo volvieron a su valor anterior.
      </p>
    );
  }
  return (
    <details>
      <summary>
        Ver cambios<span className="sr"> tras el rechazo del {cuando(fecha)}</span>
      </summary>
      {cambios.bloques.map(({ nombre, campos }) =>
        campos.length === 0 ? (
          <p key={nombre} className="sub">
            {nombre}: sin cambios.
          </p>
        ) : (
          <Tabla
            key={nombre}
            nombre={nombre}
            conTitulo
            columnas={["Campo", "Antes", "Después", "Modificado por"]}
            filas={campos.map((c) => ({
              clave: c.campo,
              celdas: [
                libre(c.campo),
                libre(c.antes, "(Vacío)"),
                libre(c.despues, "(Vacío)"),
                `${o(c.modificadoPor)}${c.fecha ? ` el ${fechaYHora(c.fecha)}` : ""}`,
              ],
            }))}
          />
        ),
      )}
    </details>
  );
}

/** Said without opening anything: the current notice can have no changes while an earlier rejection has them. */
export function recuentoRechazos(rechazos: RechazoCalidad[]): string {
  const con = rechazos.filter((r) => r.cambios && (r.cambios.ilegible || hayCampos(r.cambios)));
  return `(${rechazos.length}${con.length > 0 ? `, ${con.length} con cambios` : ""})`;
}

/** `ConstruirListadoRechazos` (`WorkflowServicio.cls:678` at 26be0a2), newest first. */
export function Rechazos({ rechazos }: { rechazos: RechazoCalidad[] }) {
  if (rechazos.length === 0) return <p className="sub">No hay rechazos de Calidad.</p>;
  return (
    <Tabla
      nombre="Rechazos de Calidad"
      columnas={["Fecha", "Persona", "Motivo", "Comentarios"]}
      filas={rechazos.map((r, i) => ({
        // They have no number. Counting from the oldest one, a new rejection does not move the open ones.
        clave: rechazos.length - i,
        celdas: [
          r.fecha ? fechaYHora(r.fecha) : "Sin fecha",
          o(r.autor),
          libre(r.motivo),
          libre(r.comentarios),
        ],
        debajo: <Cambios rechazo={r} />,
      }))}
    />
  );
}

const RESULTADOS: Record<EnvioRac["resultado"], [nombre: string, clase: string]> = {
  APROBADO: ["Aprobado", "b-grn"],
  COMENTARIOS: ["Con comentarios", "b-amb"],
  PENDIENTE: ["Pendiente", "b-gry"],
};

/** `GenerarHTML_HistorialRAC` (`WorkflowServicio.cls:4039` at 26be0a2), last round first. */
export function EnviosRac({ idSolicitud, envios }: { idSolicitud: string; envios: EnvioRac[] }) {
  if (envios.length === 0) return <p className="sub">No hay envíos al RAC.</p>;
  return (
    <Tabla
      nombre="Envíos al RAC"
      columnas={["Vuelta", "Resultado", "Envío", "Recepción", "Persona", "Comentarios"]}
      filas={envios.map((e, i) => {
        const [resultado, clase] = RESULTADOS[e.resultado];
        return {
          clave: envios.length - i,
          celdas: [
            e.vuelta === null ? "Sin número" : `Vuelta ${e.vuelta}`,
            <span key="resultado" className={`badge ${clase}`}>
              {resultado}
            </span>,
            cuando(e.envio),
            cuando(e.recepcion),
            o(e.usuario),
            libre(e.observaciones),
          ],
          debajo: e.idAdjunto !== null && (
            <Descargar ruta={rutaAdjunto(idSolicitud, e.idAdjunto)}>
              Descargar el documento
              {e.vuelta !== null && <span className="sr"> de la vuelta {e.vuelta}</span>}
            </Descargar>
          ),
        };
      })}
    />
  );
}
