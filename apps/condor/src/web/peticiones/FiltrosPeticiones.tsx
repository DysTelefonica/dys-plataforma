import { useEffect, useId, useRef, useState } from "react";
import type { OpcionesPeticiones } from "../../shared/peticiones";
import { PanelFiltros } from "../PanelFiltros";
import { Selector } from "../solicitudes/FiltrosSolicitudes";
import { type Filtros, numeroDeFiltros, RESULTADOS, VINCULACIONES } from "./filtros";

const SIN_OPCIONES: OpcionesPeticiones = {
  subsuministradores: [],
  expedientes: [],
  responsablesCalidad: [],
};

type Props = {
  filtros: Filtros;
  /** Undefined while loading and after an error. */
  opciones: OpcionesPeticiones | undefined;
  /** What is wrong with the dates. */
  aviso: string | undefined;
  /** Beside an open record they fold into a button, to leave it their width. */
  plegables: boolean;
  alLeerFechas: (legibles: boolean) => void;
  cambiar: (cambios: Partial<Filtros>) => void;
  quitar: () => void;
};

/** Search of `frmPeticionesSub` at 26be0a2, the same for every role. */
export function FiltrosPeticiones(props: Props) {
  const { filtros, opciones = SIN_OPCIONES, aviso, plegables } = props;
  const { alLeerFechas, cambiar, quitar } = props;
  const { fechaDesde, fechaHasta } = filtros;
  const fechas = useRef<HTMLFormElement>(null);
  const id = useId();
  const [abiertos] = useState(
    () =>
      Boolean(filtros.resultado || filtros.vinculacion || filtros.responsableCalidad) ||
      matchMedia("(min-width: 901px)").matches,
  );
  const numero = (valor: string) => (valor ? Number(valor) : undefined);

  /** Back to the dates of the URL, also over something that is not a date. */
  const reponerFechas = () => {
    fechas.current?.reset();
    alLeerFechas(true);
  };
  // biome-ignore lint/correctness/useExhaustiveDependencies: only when the dates of the URL change.
  useEffect(reponerFechas, [fechaDesde, fechaHasta]);

  /** As in the Access, a date applies on leaving it or with Enter, not at each key. */
  const aplicarFechas = (formulario: HTMLFormElement, buscar: boolean) => {
    const legibles = formulario.checkValidity();
    alLeerFechas(legibles);
    if (!legibles) return;
    const datos = new FormData(formulario);
    const nuevas = {
      fechaDesde: String(datos.get("fechaDesde")),
      fechaHasta: String(datos.get("fechaHasta")),
    };
    if (buscar || nuevas.fechaDesde !== fechaDesde || nuevas.fechaHasta !== fechaHasta) {
      cambiar(nuevas);
    }
  };

  const campoFecha = (nombre: "fechaDesde" | "fechaHasta", etiqueta: string) => (
    <div className="sol-campo">
      <label htmlFor={`${id}${nombre}`}>{etiqueta}</label>
      <input
        id={`${id}${nombre}`}
        name={nombre}
        type="date"
        max="9999-12-31"
        defaultValue={filtros[nombre]}
        aria-invalid={aviso ? true : undefined}
        aria-describedby={aviso ? `${id}aviso` : undefined}
      />
    </div>
  );

  return (
    <PanelFiltros
      etiqueta="Filtros de peticiones"
      plegables={plegables}
      puestos={numeroDeFiltros(filtros)}
    >
      <Selector
        etiqueta="Sub-suministrador"
        valor={filtros.subsuministrador}
        opciones={opciones.subsuministradores}
        alCambiar={(v) => cambiar({ subsuministrador: numero(v) })}
      />
      <Selector
        etiqueta="Expediente"
        valor={filtros.expediente}
        opciones={opciones.expedientes}
        alCambiar={(v) => cambiar({ expediente: numero(v) })}
      />
      <form
        ref={fechas}
        className="pet-fechas"
        noValidate
        onBlur={(e) => aplicarFechas(e.currentTarget, false)}
        onSubmit={(e) => {
          e.preventDefault();
          aplicarFechas(e.currentTarget, true);
        }}
      >
        {campoFecha("fechaDesde", "Alta desde")}
        {campoFecha("fechaHasta", "Alta hasta")}
        {aviso && (
          <p id={`${id}aviso`} className="err" role="alert">
            {aviso}
          </p>
        )}
        <button type="submit" className="btn sm">
          Buscar
        </button>
      </form>
      <details open={abiertos}>
        <summary>Más filtros</summary>
        <Selector
          etiqueta="Resultado"
          valor={filtros.resultado}
          opciones={RESULTADOS}
          alCambiar={(v) => cambiar({ resultado: (v || undefined) as Filtros["resultado"] })}
        />
        <Selector
          etiqueta="Vinculación a Condor"
          valor={filtros.vinculacion}
          opciones={VINCULACIONES}
          alCambiar={(v) => cambiar({ vinculacion: (v || undefined) as Filtros["vinculacion"] })}
        />
        <Selector
          etiqueta="Responsable de calidad"
          valor={filtros.responsableCalidad}
          opciones={opciones.responsablesCalidad}
          alCambiar={(v) => cambiar({ responsableCalidad: numero(v) })}
        />
      </details>
      <button
        type="button"
        className="btn sm"
        onClick={() => {
          quitar();
          reponerFechas();
        }}
      >
        Quitar filtros
      </button>
    </PanelFiltros>
  );
}
