import { useQuery } from "@tanstack/react-query";
import { type FormEvent, useState } from "react";
import { useSearchParams } from "react-router";
import type { Me } from "../shared/me";
import { ErrorApi, fetchBiblioteca } from "./api";
import { Pendientes } from "./pendientes/Pendientes";

export function BibliotecaRiesgos({ me }: { me: Me }) {
  const [params, setParams] = useSearchParams();
  const qInicial = params.get("q") ?? "";
  const familiaInicial = params.get("familia") ?? "";
  const soloActivosInicial = params.get("soloActivos") !== "false";

  const [texto, setTexto] = useState(qInicial);
  const [familia, setFamilia] = useState(familiaInicial);
  const [soloActivos, setSoloActivos] = useState(soloActivosInicial);

  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ["biblioteca", qInicial, familiaInicial, soloActivosInicial],
    queryFn: ({ signal }) =>
      fetchBiblioteca(
        { q: qInicial, familia: familiaInicial, soloActivos: soloActivosInicial },
        signal,
      ),
  });

  const aplicarFiltros = (e: FormEvent) => {
    e.preventDefault();
    const next = new URLSearchParams();
    if (texto.trim()) next.set("q", texto.trim());
    if (familia) next.set("familia", familia);
    if (!soloActivos) next.set("soloActivos", "false");
    setParams(next);
  };

  const cambiarSoloActivos = (marcado: boolean) => {
    setSoloActivos(marcado);
    const next = new URLSearchParams(params);
    if (marcado) next.delete("soloActivos");
    else next.set("soloActivos", "false");
    setParams(next);
  };

  const limpiar = () => {
    setTexto("");
    setFamilia("");
    setSoloActivos(true);
    setParams({});
  };

  const estadoError = error instanceof ErrorApi ? error.estado : undefined;
  const mensajeError =
    error instanceof ErrorApi && error.texto
      ? error.texto
      : "No se ha podido cargar la biblioteca de riesgos.";

  return (
    <div className="gestiones-page">
      <header className="page-head">
        <div>
          <h1>Biblioteca de riesgos</h1>
          <p className="sub">
            Catálogo maestro de riesgos de referencia para Calidad y Administración (consulta en
            solo lectura).
          </p>
        </div>
      </header>

      <Pendientes etiqueta="Pendiente en la biblioteca" lugar="biblioteca" rol={me.rol} />

      <form className="filtros-bar" onSubmit={aplicarFiltros} aria-label="Filtrar biblioteca">
        <div className="campo grow">
          <label htmlFor="bib-q">Buscar</label>
          <input
            id="bib-q"
            type="search"
            value={texto}
            onChange={(e) => setTexto(e.target.value)}
            placeholder="Código, tipo, familia o descripción…"
          />
        </div>
        <div className="campo">
          <label htmlFor="bib-familia">Familia</label>
          <select id="bib-familia" value={familia} onChange={(e) => setFamilia(e.target.value)}>
            <option value="">Todas las familias</option>
            {(data?.familias ?? []).map((f) => (
              <option key={f} value={f}>
                {f}
              </option>
            ))}
          </select>
        </div>
        <label className="check-inline">
          <input
            type="checkbox"
            checked={soloActivos}
            onChange={(e) => cambiarSoloActivos(e.target.checked)}
          />
          <span>Solo activos</span>
        </label>
        <div className="filtros-botones">
          <button type="submit" className="btn pri">
            Buscar
          </button>
          {(qInicial || familiaInicial || !soloActivosInicial) && (
            <button type="button" className="btn" onClick={limpiar}>
              Limpiar
            </button>
          )}
        </div>
      </form>

      {isLoading ? (
        <p role="status">Cargando biblioteca de riesgos…</p>
      ) : error ? (
        <div className={`note ${estadoError === 403 ? "amb" : "red"}`} role="alert">
          <b>{mensajeError}</b>{" "}
          {estadoError !== 403 && (
            <button type="button" className="btn" onClick={() => void refetch()}>
              Reintentar
            </button>
          )}
        </div>
      ) : !data || data.elementos.length === 0 ? (
        <div className="empty-box" role="status">
          <p>
            <b>No se han encontrado riesgos en la biblioteca con los filtros indicados.</b>
          </p>
          <p className="sub">
            Pruebe a ampliar la búsqueda, cambiar la familia o desmarcar «Solo activos».
          </p>
        </div>
      ) : (
        <section className="tabla-bloque" aria-label="Catálogo de la biblioteca de riesgos">
          <p className="sub" role="status">
            {data.total === 1
              ? "1 riesgo de biblioteca encontrado."
              : `${data.total} riesgos de biblioteca encontrados.`}
          </p>
          <div className="tabla-wrap">
            <table className="tabla-datos">
              <thead>
                <tr>
                  <th scope="col">Código</th>
                  <th scope="col">Tipo</th>
                  <th scope="col">Familia</th>
                  <th scope="col">Descripción</th>
                  <th scope="col">Estado</th>
                  <th scope="col">Alta / Modificación</th>
                </tr>
              </thead>
              <tbody>
                {data.elementos.map((item) => (
                  <tr key={item.idRiesgoTipo}>
                    <td>
                      <strong>{item.codigo}</strong>
                    </td>
                    <td>{item.tipo ?? "—"}</td>
                    <td>{item.familia ?? "—"}</td>
                    <td>{item.descripcion || "—"}</td>
                    <td>
                      <span className={`gr-badge ${item.activo ? "ok" : "neu"}`}>
                        {item.activo ? "Activo" : "Inactivo"}
                      </span>
                    </td>
                    <td>
                      <span>{item.fechaAlta ?? "—"}</span>
                      {item.fechaModificacion && (
                        <span className="tabla-sub">Mod.: {item.fechaModificacion}</span>
                      )}
                      {item.usuario && <span className="tabla-sub">{item.usuario}</span>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </div>
  );
}
