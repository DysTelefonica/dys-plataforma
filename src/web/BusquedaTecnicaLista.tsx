import { type KeyboardEvent, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { FilaTecnica } from "../shared/busqueda-tecnica";
import {
  ALTO_CABECERA,
  ALTO_FILA,
  desplazamientoPara,
  filasVisibles,
  miles,
  moverSeleccion,
  ventana,
} from "./busqueda-tecnica";
import { estadoClase, estadoTexto } from "./etiquetas";
import { fechaNumericaLarga } from "./fechas";

export const NOMBRE_TIPO = {
  AM: "Acuerdo marco",
  L: "Lote",
  B: "Basado",
  C: "Expediente individual",
} as const;

const fecha = (dia: string | null) =>
  dia ? (
    <span className="num">{fechaNumericaLarga(dia)}</span>
  ) : (
    <span className="nul" role="img" aria-label="Sin dato">
      —
    </span>
  );

/** «--» si no aplica (como el legacy), la insignia del estado y «Sin dato» si el cálculo falló. */
function celdaEstado(estado: string | null) {
  if (estado === "NoAPlica") {
    return (
      <span className="nul" role="img" aria-label="No aplica">
        --
      </span>
    );
  }
  if (estado === null) {
    return (
      <span className="nul" role="img" aria-label="Sin dato">
        —
      </span>
    );
  }
  return <span className={`badge b-${estadoClase(estado)}`}>{estadoTexto(estado)}</span>;
}

type Props = {
  filas: readonly FilaTecnica[];
  seleccion: number | null;
  alSeleccionar: (id: number) => void;
  alAbrir: (id: number) => void;
  /** Dice dónde está el visor («Filas 1–11 de 2.381»), para el pie de la lista. */
  alMover: (texto: string) => void;
};

/**
 * Lista plana virtualizada: solo se pintan las filas de la ventana visible (más un margen) con la
 * cabecera fija. Sin dependencias: el alto de fila es constante, así que la posición de cada fila
 * es `índice × alto`. El foco se queda en el contenedor y la fila activa se anuncia con
 * `aria-activedescendant`.
 */
export function BusquedaTecnicaLista({ filas, seleccion, alSeleccionar, alAbrir, alMover }: Props) {
  const visor = useRef<HTMLDivElement>(null);
  const [desplazamiento, setDesplazamiento] = useState(0);
  const [alto, setAlto] = useState(0);
  const indices = useMemo(() => new Map(filas.map((f, i) => [f.id, i])), [filas]);
  const indiceSeleccion = seleccion === null ? -1 : (indices.get(seleccion) ?? -1);

  useLayoutEffect(() => {
    const el = visor.current;
    if (!el) return;
    const medir = () => setAlto(el.clientHeight);
    medir();
    const observador = new ResizeObserver(medir);
    observador.observe(el);
    return () => observador.disconnect();
  }, []);

  // Con otra lista, la fila seleccionada (si sigue) se centra y, si no, se vuelve arriba.
  // biome-ignore lint/correctness/useExhaustiveDependencies: solo importa que cambie la lista
  useEffect(() => {
    const el = visor.current;
    if (!el) return;
    const destino =
      indiceSeleccion >= 0 ? desplazamientoPara(indiceSeleccion, 0, el.clientHeight, true) : 0;
    el.scrollTop = destino;
    setDesplazamiento(destino);
  }, [filas]);

  const visibles = filasVisibles(filas.length, desplazamiento, alto);
  const primera = visibles?.primera;
  const ultima = visibles?.ultima;
  useEffect(() => {
    alMover(
      primera !== undefined && ultima !== undefined
        ? `Filas ${miles(primera)}–${miles(ultima)} de ${miles(filas.length)}`
        : "Sin filas",
    );
  }, [primera, ultima, filas.length, alMover]);

  const { desde, hasta } = ventana(filas.length, desplazamiento, alto);
  const seleccionar = (indice: number) => {
    const fila = filas[indice];
    if (!fila) return;
    alSeleccionar(fila.id);
    const el = visor.current;
    if (el) {
      const destino = desplazamientoPara(indice, el.scrollTop, el.clientHeight);
      if (destino !== el.scrollTop) el.scrollTop = destino;
    }
  };

  const teclear = (evento: KeyboardEvent) => {
    const { key: tecla } = evento;
    if (tecla === "Enter") {
      const fila = filas[indiceSeleccion];
      if (fila) {
        evento.preventDefault();
        alAbrir(fila.id);
      }
      return;
    }
    const porPagina = Math.floor(((visor.current?.clientHeight ?? 0) - ALTO_CABECERA) / ALTO_FILA);
    const destino = moverSeleccion(tecla, indiceSeleccion, filas.length, porPagina);
    if (destino === null) return;
    evento.preventDefault();
    seleccionar(destino);
  };

  const pintadas = filas.slice(desde, hasta);

  return (
    <div
      className="bt-vl"
      ref={visor}
      onScroll={(e) => setDesplazamiento(e.currentTarget.scrollTop)}
    >
      <table
        className="bt-tb"
        // biome-ignore lint/a11y/noNoninteractiveElementToInteractiveRole: rejilla de filas seleccionables (patrón grid de WAI-ARIA), enfocable para el teclado
        role="grid"
        tabIndex={0}
        aria-label="Lista de Expedientes Filtrados"
        aria-rowcount={filas.length + 1}
        aria-readonly="true"
        aria-activedescendant={indiceSeleccion >= 0 ? `bt-r${seleccion}` : undefined}
        onKeyDown={teclear}
      >
        <colgroup>
          <col className="bt-c-tipo" />
          <col className="bt-c-cod" />
          <col />
          <col className="bt-c-fecha" />
          <col className="bt-c-fecha" />
          <col className="bt-c-gar" />
          <col className="bt-c-est" />
        </colgroup>
        <thead>
          <tr aria-rowindex={1}>
            <th scope="col">Tipo</th>
            <th scope="col">Nº Exp</th>
            <th scope="col">Título</th>
            <th scope="col">F. inicio</th>
            <th scope="col">F. fin</th>
            <th scope="col">F. fin garantía</th>
            <th scope="col">Estado</th>
          </tr>
        </thead>
        <tbody>
          {desde > 0 && (
            // biome-ignore lint/a11y/noInteractiveElementToNoninteractiveRole: fila de relleno de la ventana, sin contenido
            <tr className="bt-esp" role="presentation" style={{ height: desde * ALTO_FILA }}>
              <td colSpan={7} />
            </tr>
          )}
          {pintadas.map((f, k) => {
            const i = desde + k;
            return (
              // biome-ignore lint/a11y/useKeyWithClickEvents: el teclado se atiende en la rejilla (flechas, Intro)
              <tr
                key={f.id}
                id={`bt-r${f.id}`}
                className={i % 2 ? "par" : undefined}
                data-id={f.id}
                aria-rowindex={i + 2}
                aria-selected={f.id === seleccion}
                onClick={() => {
                  alSeleccionar(f.id);
                  visor.current
                    ?.querySelector<HTMLElement>("table")
                    ?.focus({ preventScroll: true });
                }}
                onDoubleClick={() => alAbrir(f.id)}
              >
                <td>
                  <span className={`bq-tipo t-${f.tipo.toLowerCase()}`} title={NOMBRE_TIPO[f.tipo]}>
                    {f.tipo}
                  </span>
                </td>
                <td className="num" title={f.codExp ?? undefined}>
                  {f.codExp ? <b>{f.codExp}</b> : <span className="nul">—</span>}
                </td>
                <td title={f.titulo}>{f.titulo}</td>
                <td>{fecha(f.inicio)}</td>
                <td>{fecha(f.fin)}</td>
                <td>{fecha(f.finGarantia)}</td>
                <td>{celdaEstado(f.estado)}</td>
              </tr>
            );
          })}
          {hasta < filas.length && (
            // biome-ignore lint/a11y/noInteractiveElementToNoninteractiveRole: fila de relleno de la ventana, sin contenido
            <tr
              className="bt-esp"
              role="presentation"
              style={{ height: (filas.length - hasta) * ALTO_FILA }}
            >
              <td colSpan={7} />
            </tr>
          )}
        </tbody>
      </table>
    </div>
  );
}
