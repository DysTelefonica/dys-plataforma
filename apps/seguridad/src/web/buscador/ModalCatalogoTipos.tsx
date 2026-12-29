import { useEffect, useState } from "react";
import type { TipoCatalogo } from "../../shared/buscador";
import { Icon } from "../Icon";

type Props = {
  abierto: boolean;
  tipos: readonly TipoCatalogo[];
  exportando: boolean;
  onCerrar: () => void;
  onElegirTipo: (idTipo: number) => void;
  onExportarTipos: () => void;
};

function normalizar(texto: string): string {
  return texto
    .toLowerCase()
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "");
}

export function ModalCatalogoTipos({
  abierto,
  tipos,
  exportando,
  onCerrar,
  onElegirTipo,
  onExportarTipos,
}: Props) {
  const [filtro, setFiltro] = useState("");

  useEffect(() => {
    if (!abierto) return;
    const alTecla = (evento: KeyboardEvent) => {
      if (evento.key === "Escape") onCerrar();
    };
    window.addEventListener("keydown", alTecla);
    return () => window.removeEventListener("keydown", alTecla);
  }, [abierto, onCerrar]);

  if (!abierto) return null;

  const aguja = normalizar(filtro.trim());
  const visibles = aguja
    ? tipos.filter(
        (t) =>
          String(t.id).includes(aguja) ||
          normalizar(t.nombre).includes(aguja) ||
          normalizar(t.descripcion).includes(aguja),
      )
    : tipos;

  return (
    <div
      className="modal-fondo"
      role="dialog"
      aria-modal="true"
      aria-labelledby="titulo-catalogo-tipos"
      onClick={(e) => {
        if (e.target === e.currentTarget) onCerrar();
      }}
      onKeyDown={(e) => {
        if (e.key === "Escape") onCerrar();
      }}
    >
      <div className="modal-caja">
        <div className="modal-cabecera">
          <div>
            <h2 id="titulo-catalogo-tipos">Catálogo de tipos de registro ({tipos.length})</h2>
            <p className="intro">
              Consulte la descripción de cada categoría de Seguridad o seleccione una para buscar.
            </p>
          </div>
          <button
            type="button"
            className="btn-icono"
            onClick={onCerrar}
            aria-label="Cerrar catálogo de tipos"
          >
            <Icon nombre="x" tam="sm" />
          </button>
        </div>

        <div className="modal-controles">
          <label htmlFor="filtro-catalogo-tipos" className="sr-only">
            Filtrar tipos de registro
          </label>
          <input
            id="filtro-catalogo-tipos"
            type="search"
            value={filtro}
            onChange={(e) => setFiltro(e.target.value)}
            placeholder="Filtrar por n.º, nombre o descripción…"
          />
          <button
            type="button"
            className="btn btn-compacto"
            disabled={exportando || tipos.length === 0}
            onClick={onExportarTipos}
          >
            <Icon nombre="download" tam="sm" />
            <span>{exportando ? "Exportando…" : "Exportar Excel"}</span>
          </button>
        </div>

        <div className="tabla-envoltura modal-tabla">
          <table className="tabla-registros">
            <thead>
              <tr>
                <th scope="col" className="col-id">
                  ID
                </th>
                <th scope="col">Tipo de registro</th>
                <th scope="col">Descripción</th>
                <th scope="col" className="col-accion">
                  Acción
                </th>
              </tr>
            </thead>
            <tbody>
              {visibles.map((t) => (
                <tr key={t.id}>
                  <td className="col-id">{t.id}</td>
                  <td>
                    <b>{t.nombre}</b>
                  </td>
                  <td>{t.descripcion}</td>
                  <td className="col-accion">
                    <button
                      type="button"
                      className="btn btn-compacto"
                      onClick={() => {
                        onElegirTipo(t.id);
                        onCerrar();
                      }}
                    >
                      Buscar
                    </button>
                  </td>
                </tr>
              ))}
              {visibles.length === 0 && (
                <tr>
                  <td colSpan={4} className="intro">
                    Ningún tipo coincide con «{filtro}».
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
