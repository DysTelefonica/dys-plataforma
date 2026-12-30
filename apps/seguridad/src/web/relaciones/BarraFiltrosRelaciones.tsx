import type { TipoCatalogo } from "../../shared/buscador";
import { JURIDICAS } from "../buscador/formato";
import { Icon } from "../Icon";

export type BorradorRelaciones = {
  tipo: number | undefined;
  q: string;
  tde: boolean;
  tme: boolean;
  tsol: boolean;
  tis: boolean;
};

type Props = {
  borrador: BorradorRelaciones;
  tipos: readonly TipoCatalogo[];
  puedeExportar: boolean;
  exportando: boolean;
  onCambiarBorrador: (cambios: Partial<BorradorRelaciones>) => void;
  onSeleccionarTipo: (idTipo: number | undefined) => void;
  onBuscar: () => void;
  onLimpiar: () => void;
  onExportar: () => void;
};

/** Compact filter bar for the Related Records Overview (`SEG-014`). */
export function BarraFiltrosRelaciones({
  borrador,
  tipos,
  puedeExportar,
  exportando,
  onCambiarBorrador,
  onSeleccionarTipo,
  onBuscar,
  onLimpiar,
  onExportar,
}: Props) {
  return (
    <form
      className="buscador-barra"
      aria-label="Filtros de registros con relaciones"
      onSubmit={(e) => {
        e.preventDefault();
        onBuscar();
      }}
    >
      <div className="barra-principal">
        <div className="campo-busqueda">
          <label htmlFor="relaciones-q" className="sr-only">
            Buscar por texto o número de registro
          </label>
          <span className="icono-entrada" aria-hidden="true">
            <Icon nombre="search" tam="sm" />
          </span>
          <input
            id="relaciones-q"
            type="search"
            value={borrador.q}
            placeholder="Asunto, notas o n.º de registro…"
            onChange={(e) => onCambiarBorrador({ q: e.target.value })}
          />
        </div>

        <div className="campo-tipo">
          <label htmlFor="relaciones-tipo" className="sr-only">
            Tipo de registro
          </label>
          <select
            id="relaciones-tipo"
            value={borrador.tipo ?? ""}
            onChange={(e) => {
              const valor = e.target.value;
              onSeleccionarTipo(valor === "" ? undefined : Number(valor));
            }}
          >
            <option value="">Todos los tipos (21)</option>
            {tipos.map((t) => (
              <option key={t.id} value={t.id}>
                {t.id} · {t.nombre}
              </option>
            ))}
          </select>
        </div>

        <fieldset className="chips-juridicas">
          <legend className="sr-only">Entidades jurídicas</legend>
          {JURIDICAS.map((j) => {
            const activo = borrador[j.clave];
            return (
              <button
                key={j.clave}
                type="button"
                className={activo ? "chip-toggle activo" : "chip-toggle"}
                aria-pressed={activo}
                title={j.descripcion}
                onClick={() => onCambiarBorrador({ [j.clave]: !activo })}
              >
                {j.etiqueta}
              </button>
            );
          })}
        </fieldset>

        <div className="barra-acciones">
          <button type="submit" className="btn pri btn-compacto">
            Filtrar
          </button>
          <button type="button" className="btn btn-compacto" onClick={onLimpiar}>
            Limpiar
          </button>
          <button
            type="button"
            className="btn btn-compacto"
            disabled={!puedeExportar || exportando}
            onClick={onExportar}
          >
            <Icon nombre="download" tam="sm" />
            <span>{exportando ? "Exportando…" : "Exportar Excel"}</span>
          </button>
        </div>
      </div>
    </form>
  );
}
