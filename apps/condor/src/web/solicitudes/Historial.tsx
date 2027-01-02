import { Fragment, type ReactNode, useState } from "react";
import type { EnvioRac, EstadoHistorial, RechazoCalidad } from "../../shared/historial";
import type { CambiosRechazo } from "../../shared/rechazo";
import { rutaAdjunto } from "../api";
import { Descargar } from "../Descargar";
import { duracion, fecha, fechaYHora, o } from "./formato";

/** What somebody wrote: a very long word breaks instead of widening its table. */
export const libre = (guardado: string | null, falta?: string) => (
  <span className="sol-libre">{o(guardado, falta)}</span>
);
/** The lists of the Access only say the day; the time stays at hand. */
const dia = (guardada: string | null) =>
  guardada ? <span title={fechaYHora(guardada)}>{fecha(guardada)}</span> : "-";

/** Part of the record that folds. It starts open where its tables fit, and folded on narrow screens. */
export function Parte({
  titulo,
  cuenta,
  cerrada,
  children,
}: {
  titulo: string;
  cuenta?: string;
  /** Folded on every screen until somebody asks for it. */
  cerrada?: boolean;
  children: ReactNode;
}) {
  const [abierta] = useState(() => !cerrada && matchMedia("(min-width: 901px)").matches);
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
      {filas.map(({ clave, celdas, debajo }) => (
        <tbody key={clave}>
          <tr>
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

/** `GenerarHTML_GraficoTiempos` (`WorkflowServicio.cls:3190` at 26be0a2): «Ver Tiempos», with 0m if never there. */
export function Estados({ estados }: { estados: EstadoHistorial[] }) {
  return (
    <Tabla
      nombre="Tiempos por Fase (Acumulado)"
      columnas={["Estado", "Tiempo"]}
      filas={estados.map((e) => ({ clave: e.id, celdas: [e.nombre, duracion(e.minutos)] }))}
    />
  );
}

const hayCampos = (cambios: CambiosRechazo) => cambios.bloques.some((b) => b.campos.length > 0);

/** `GenerarHTML_DeltasRechazo` (`WorkflowServicio.cls:3942` at 26be0a2), here for each rejection. */
function Cambios({ rechazo: { fecha: rechazado, cambios } }: { rechazo: RechazoCalidad }) {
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
        Ver cambios
        <span className="sr"> tras el rechazo del {rechazado ? fechaYHora(rechazado) : "-"}</span>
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
                `${o(c.modificadoPor, "")}${c.fecha ? ` el ${fechaYHora(c.fecha)}` : ""}`,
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

/** Label and value lines, as the Access writes each entry of its lists. */
function Lineas({ filas }: { filas: [etiqueta: string, valor: ReactNode][] }) {
  return (
    <dl className="sol-fase-datos">
      {filas.map(([etiqueta, valor]) => (
        <Fragment key={etiqueta}>
          <dt>{etiqueta}:</dt>
          <dd>{valor}</dd>
        </Fragment>
      ))}
    </dl>
  );
}

/** `ConstruirListadoRechazos` (`WorkflowServicio.cls:678` at 26be0a2), newest first. */
export function Rechazos({ rechazos }: { rechazos: RechazoCalidad[] }) {
  if (rechazos.length === 0) return <p className="sub">No hay rechazos de Calidad.</p>;
  // They have no number. Counting from the oldest one, a new rejection does not move the open ones.
  const numerados = rechazos.map((r, i) => ({ r, numero: rechazos.length - i }));
  return (
    <ol className="sol-entradas" aria-label="Rechazos de Calidad">
      {numerados.map(({ r, numero }) => (
        <li key={numero}>
          <Lineas
            filas={[
              ["Fecha", dia(r.fecha)],
              ["Autor", libre(r.autor, "")],
              ["Motivo", libre(r.motivo, "")],
              ["Comentarios", libre(r.comentarios, "")],
            ]}
          />
          <Cambios rechazo={r} />
        </li>
      ))}
    </ol>
  );
}

const RESULTADOS: Record<EnvioRac["resultado"], string> = {
  APROBADO: "b-grn",
  COMENTARIOS: "b-amb",
  PENDIENTE: "b-gry",
};

/**
 * Rounds with the RAC, last one first: the «Hitos RAC» of a phase (`ConstruirListadoRAC`,
 * `WorkflowServicio.cls:721`) or, with `titulo`, the history page (`GenerarHTML_HistorialRAC`, `:4039`).
 */
export function EnviosRac({
  idSolicitud,
  envios,
  titulo,
}: {
  idSolicitud: string;
  envios: EnvioRac[];
  /** Heading of the history page. */
  titulo?: string;
}) {
  if (envios.length === 0) return <p className="sub">No hay envíos al RAC.</p>;
  return (
    <ol className="sol-entradas" aria-label={titulo ?? "Hitos RAC"}>
      {envios
        .map((e, i) => ({ e, numero: envios.length - i }))
        .map(({ e, numero }) => {
          const version = e.vuelta === null ? "Sin número" : `Vuelta ${e.vuelta}`;
          const resultado = (
            <span className={`badge ${RESULTADOS[e.resultado]}`}>{e.resultado}</span>
          );
          const word = e.idAdjunto !== null && (
            <Descargar ruta={rutaAdjunto(idSolicitud, e.idAdjunto)}>
              [Word]
              {e.vuelta !== null && <span className="sr"> de la vuelta {e.vuelta}</span>}
            </Descargar>
          );
          const datos: [string, ReactNode][] = [
            ["Envio", dia(e.envio)],
            ["Recepcion", dia(e.recepcion)],
            ["Usuario", libre(e.usuario, "")],
          ];
          const observaciones = libre(e.observaciones, "(Vacio)");
          return (
            <li key={numero}>
              {titulo ? (
                <>
                  <p className="sol-ventana-titulo">
                    {titulo}
                    {e.vuelta !== null && ` (v${e.vuelta})`}
                  </p>
                  <div>{word}</div>
                  <div>{resultado}</div>
                  <Lineas filas={datos} />
                  <p>{observaciones}</p>
                </>
              ) : (
                <>
                  {envios.length > 1 && <p className="sol-ventana-titulo">{version}</p>}
                  <Lineas
                    filas={[
                      ...datos,
                      [
                        "Resultado",
                        <Fragment key="resultado">
                          {resultado} {word}
                        </Fragment>,
                      ],
                      ["Obs", observaciones],
                    ]}
                  />
                </>
              )}
            </li>
          );
        })}
    </ol>
  );
}
