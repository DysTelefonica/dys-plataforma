import type { FormEvent } from "react";
import type { TipoCatalogo } from "../../shared/buscador";
import { Icon } from "../Icon";
import { Pendientes } from "../pendientes/Pendientes";
import { type ClaveJuridica, JURIDICAS } from "./formato";

export type BorradorFiltros = {
  tipo?: number;
  q: string;
  asunto: string;
  notas: string;
  desde: string;
  hasta: string;
  tde: boolean;
  tme: boolean;
  tsol: boolean;
  tis: boolean;
  campos: Record<string, string>;
};

type Props = {
  borrador: BorradorFiltros;
  tipos: readonly TipoCatalogo[];
  tipoSeleccionado: TipoCatalogo | undefined;
  opcionesTipo: Record<string, string[]> | undefined;
  cargandoOpciones: boolean;
  masFiltrosAbierto: boolean;
  onCambiarMasFiltros: (abierto: boolean) => void;
  onCambiarBorrador: (cambios: Partial<BorradorFiltros>) => void;
  onSeleccionarTipo: (idTipo: number | undefined) => void;
  onCambiarCampo: (clave: string, valor: string) => void;
  onBuscar: () => void;
  onLimpiar: () => void;
  onAbrirCatalogo: () => void;
  destacarTipo?: boolean;
};

export function BarraFiltros({
  borrador,
  tipos,
  tipoSeleccionado,
  opcionesTipo,
  cargandoOpciones,
  masFiltrosAbierto,
  onCambiarMasFiltros,
  onCambiarBorrador,
  onSeleccionarTipo,
  onCambiarCampo,
  onBuscar,
  onLimpiar,
  onAbrirCatalogo,
  destacarTipo,
}: Props) {
  const numMasFiltros = [
    borrador.asunto.trim(),
    borrador.notas.trim(),
    borrador.desde,
    borrador.hasta,
  ].filter(Boolean).length;

  const alEnviar = (evento: FormEvent) => {
    evento.preventDefault();
    onBuscar();
  };

  const alternarJuridica = (clave: ClaveJuridica) => {
    onCambiarBorrador({ [clave]: !borrador[clave] });
  };

  return (
    <form className="buscador-barra" onSubmit={alEnviar} aria-label="Filtros de búsqueda">
      <div className="barra-principal">
        <div className="campo-busqueda">
          <label htmlFor="buscador-q" className="sr-only">
            Buscar por asunto, notas o n.º de registro
          </label>
          <span className="icono-entrada" aria-hidden="true">
            <Icon nombre="search" tam="sm" />
          </span>
          <input
            id="buscador-q"
            type="search"
            value={borrador.q}
            onChange={(e) => onCambiarBorrador({ q: e.target.value })}
            placeholder="Asunto, notas o n.º de registro…"
            autoComplete="off"
          />
        </div>

        <div className="campo-tipo">
          <label htmlFor="buscador-tipo" className="sr-only">
            Tipo de registro
          </label>
          <select
            id="buscador-tipo"
            className={destacarTipo && borrador.tipo === undefined ? "select-destacado" : undefined}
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
          <button
            type="button"
            className="btn btn-compacto"
            onClick={onAbrirCatalogo}
            title="Consultar y exportar el catálogo de los 21 tipos de registro"
          >
            <Icon nombre="catalog" tam="sm" />
            <span>Catálogo de tipos</span>
          </button>
        </div>

        <fieldset className="chips-juridicas" aria-label="Entidades jurídicas">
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
                onClick={() => alternarJuridica(j.clave)}
              >
                {j.etiqueta}
              </button>
            );
          })}
        </fieldset>

        <div className="barra-acciones">
          <button
            type="button"
            className="btn btn-compacto"
            aria-expanded={masFiltrosAbierto}
            aria-controls="panel-mas-filtros"
            onClick={() => onCambiarMasFiltros(!masFiltrosAbierto)}
          >
            <Icon nombre="filter" tam="sm" />
            <span>Más filtros{numMasFiltros > 0 ? ` (${numMasFiltros})` : ""}</span>
          </button>
          <button type="submit" className="btn pri btn-compacto">
            Buscar
          </button>
          <button type="button" className="btn btn-compacto" onClick={onLimpiar}>
            Limpiar
          </button>
        </div>
      </div>

      {masFiltrosAbierto && (
        <div id="panel-mas-filtros" className="panel-filtros-extra">
          <div className="campo-form">
            <label htmlFor="filtro-asunto">Asunto</label>
            <input
              id="filtro-asunto"
              type="text"
              value={borrador.asunto}
              onChange={(e) => onCambiarBorrador({ asunto: e.target.value })}
              placeholder="Contiene en asunto…"
            />
          </div>
          <div className="campo-form">
            <label htmlFor="filtro-notas">Notas</label>
            <input
              id="filtro-notas"
              type="text"
              value={borrador.notas}
              onChange={(e) => onCambiarBorrador({ notas: e.target.value })}
              placeholder="Contiene en notas…"
            />
          </div>
          <div className="campo-form">
            <label htmlFor="filtro-desde">Fecha desde</label>
            <input
              id="filtro-desde"
              type="date"
              value={borrador.desde}
              onChange={(e) => onCambiarBorrador({ desde: e.target.value })}
            />
          </div>
          <div className="campo-form">
            <label htmlFor="filtro-hasta">Fecha hasta</label>
            <input
              id="filtro-hasta"
              type="date"
              value={borrador.hasta}
              onChange={(e) => onCambiarBorrador({ hasta: e.target.value })}
            />
          </div>
        </div>
      )}

      {tipoSeleccionado && (
        <section className="panel-campos-tipo" aria-labelledby="titulo-campos-tipo">
          <div className="cabecera-campos-tipo">
            <h2 id="titulo-campos-tipo">
              Filtros específicos · {tipoSeleccionado.id}. {tipoSeleccionado.nombre}
            </h2>
            <span className="descripcion-tipo">{tipoSeleccionado.descripcion}</span>
          </div>

          {tipoSeleccionado.campos.length === 0 ? (
            <p className="intro">
              Este tipo no dispone de campos específicos adicionales; puede combinar asunto, notas,
              fechas y entidades jurídicas.
            </p>
          ) : (
            <div className="rejilla-campos-tipo">
              {tipoSeleccionado.campos.map((campo) => {
                if (campo.tipo === "lista") {
                  const opciones = opcionesTipo?.[campo.columna] ?? campo.opcionesEstaticas ?? [];
                  return (
                    <div className="campo-form" key={campo.columna}>
                      <label htmlFor={`campo-${campo.columna}`}>{campo.etiqueta}</label>
                      <select
                        id={`campo-${campo.columna}`}
                        value={borrador.campos[campo.columna] ?? ""}
                        onChange={(e) => onCambiarCampo(campo.columna, e.target.value)}
                      >
                        <option value="">
                          {cargandoOpciones && opciones.length === 0 ? "Cargando…" : "Todos"}
                        </option>
                        {opciones.map((opcion) => (
                          <option key={opcion} value={opcion}>
                            {opcion}
                          </option>
                        ))}
                      </select>
                    </div>
                  );
                }

                if (campo.tipo === "fecha") {
                  return (
                    <div className="campo-form campo-rango-fecha" key={campo.columna}>
                      <span className="etiqueta-grupo">{campo.etiqueta}</span>
                      <div className="rango-fechas-inputs">
                        <label htmlFor={`campo-${campo.columna}-desde`} className="sr-only">
                          {campo.etiqueta} desde
                        </label>
                        <input
                          id={`campo-${campo.columna}-desde`}
                          type="date"
                          aria-label={`${campo.etiqueta} desde`}
                          value={borrador.campos[`${campo.columna}__desde`] ?? ""}
                          onChange={(e) =>
                            onCambiarCampo(`${campo.columna}__desde`, e.target.value)
                          }
                        />
                        <span aria-hidden="true">–</span>
                        <label htmlFor={`campo-${campo.columna}-hasta`} className="sr-only">
                          {campo.etiqueta} hasta
                        </label>
                        <input
                          id={`campo-${campo.columna}-hasta`}
                          type="date"
                          aria-label={`${campo.etiqueta} hasta`}
                          value={borrador.campos[`${campo.columna}__hasta`] ?? ""}
                          onChange={(e) =>
                            onCambiarCampo(`${campo.columna}__hasta`, e.target.value)
                          }
                        />
                      </div>
                    </div>
                  );
                }

                const sugerencias = opcionesTipo?.[campo.columna];
                const idLista = `sugerencias-${campo.columna}`;
                return (
                  <div className="campo-form" key={campo.columna}>
                    <label htmlFor={`campo-${campo.columna}`}>{campo.etiqueta}</label>
                    <input
                      id={`campo-${campo.columna}`}
                      type="text"
                      list={sugerencias && idLista}
                      value={borrador.campos[campo.columna] ?? ""}
                      onChange={(e) => onCambiarCampo(campo.columna, e.target.value)}
                      placeholder={`Filtrar por ${campo.etiqueta.toLowerCase()}…`}
                    />
                    {sugerencias && (
                      <datalist id={idLista}>
                        {sugerencias.map((valor) => (
                          <option key={valor} value={valor} />
                        ))}
                      </datalist>
                    )}
                  </div>
                );
              })}
            </div>
          )}
          <Pendientes
            lugar="filtros-tipo"
            idTipo={tipoSeleccionado.id}
            etiqueta="Lo que falta en los filtros del tipo"
          />
        </section>
      )}
    </form>
  );
}
