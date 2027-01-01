import type { NodoBusqueda } from "../shared/busqueda";
import { codigoDe } from "./busqueda-listas";
import { estadoClase, estadoTexto } from "./etiquetas";
import { fechaNumerica } from "./fechas";
import { Icon } from "./Icon";

const PASTILLA = { AM: "t-am", C: "t-c", L: "t-l", B: "t-b" } as const;
const NOMBRE = { AM: "AM", C: "Individual", L: "Lote", B: "Basado" } as const;

/** Cómo se nombra un elemento de la ruta: el lote por su número, el basado por su Nº Exp. */
export function etiquetaDe(n: NodoBusqueda): string {
  if (n.tipo === "L") return `Lote ${n.ordinal ?? ""}`.trim();
  if (n.tipo === "B") return `Basado ${codigoDe(n)}`;
  return codigoDe(n);
}

function vigencia(n: NodoBusqueda) {
  if (n.inicio && n.fin) return `${fechaNumerica(n.inicio)} – ${fechaNumerica(n.fin)}`;
  if (n.inicio) return `Desde ${fechaNumerica(n.inicio)}`;
  if (n.fin) return `Hasta ${fechaNumerica(n.fin)}`;
  return "Sin fechas";
}

type Props = {
  /** AM › Lote › Basado hasta el último pulsado; vacía si no hay selección. */
  ruta: NodoBusqueda[];
  alAbrir: (id: number) => void;
  alQuitar: () => void;
};

/** «Elemento seleccionado»: el último pulsado en cualquiera de las tres listas, con su ruta. */
export function BusquedaSeleccion({ ruta, alAbrir, alQuitar }: Props) {
  const elegido = ruta[ruta.length - 1];
  return (
    <section className="card bq-strip" aria-labelledby="bq-st">
      <h2 className="sr" id="bq-st">
        Elemento seleccionado
      </h2>
      <div className="bq-st-c">
        {elegido ? (
          <>
            <ol className="bq-cad" aria-label="Ruta de la selección">
              {ruta.map((n, i) => (
                <li key={n.id}>
                  {i > 0 && (
                    <span className="bq-ch" aria-hidden="true">
                      ›
                    </span>
                  )}
                  <span className={`bq-tipo ${PASTILLA[n.tipo]}`}>{NOMBRE[n.tipo]}</span>
                  <span>{etiquetaDe(n)}</span>
                </li>
              ))}
            </ol>
            <p className="bq-st-t" title={elegido.titulo}>
              {elegido.titulo}
            </p>
            <div className="bq-st-d">
              <span>
                Contratista: <b>{elegido.contratista ?? "—"}</b>
              </span>
              <span>
                Órgano: <b>{elegido.organo ?? "—"}</b>
              </span>
              <span>
                Vigencia: <b className="num">{vigencia(elegido)}</b>
              </span>
              {elegido.estado && (
                <span className={`badge b-${estadoClase(elegido.estado)}`}>
                  {estadoTexto(elegido.estado)}
                </span>
              )}
            </div>
          </>
        ) : (
          <p className="bq-st-v">
            Seleccione un acuerdo marco, un lote o un basado para ver aquí su resumen. Con Esc quita
            la selección de la lista activa.
          </p>
        )}
      </div>
      <div className="bq-st-a">
        <button
          type="button"
          className="btn pri mini"
          disabled={!elegido}
          onClick={() => elegido && alAbrir(elegido.id)}
        >
          <Icon nombre="arrow" tam="sm" />
          Abrir ficha
        </button>
        <button type="button" className="btn mini" disabled={!elegido} onClick={alQuitar}>
          Quitar selección
        </button>
      </div>
    </section>
  );
}
