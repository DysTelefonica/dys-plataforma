import { useQuery } from "@tanstack/react-query";
import { type FormEvent, useState } from "react";
import { Link, useSearchParams } from "react-router";
import { ErrorApi, fetchCambiosGlobal } from "./api";

export function CambiosGlobal() {
  const [params, setParams] = useSearchParams();
  const qInicial = params.get("q") ?? "";
  const [texto, setTexto] = useState(qInicial);

  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ["cambios-global", qInicial],
    queryFn: ({ signal }) => fetchCambiosGlobal(qInicial, signal),
  });

  const aplicarFiltro = (e: FormEvent) => {
    e.preventDefault();
    const next = new URLSearchParams();
    if (texto.trim()) next.set("q", texto.trim());
    setParams(next);
  };

  const limpiar = () => {
    setTexto("");
    setParams({});
  };

  const estadoError = error instanceof ErrorApi ? error.estado : undefined;
  const mensajeError =
    error instanceof ErrorApi && error.texto
      ? error.texto
      : "No se ha podido cargar el control de cambios.";

  return (
    <div className="gestiones-page">
      <header className="page-head">
        <div>
          <h1>Control de cambios</h1>
          <p className="sub">
            Registro global de cambios recientes en los planes de riesgo (consulta en solo lectura).
          </p>
          <p className="sub">
            Los cambios de cada versión están en{" "}
            <Link to="/versiones">Versiones de la aplicación</Link>.
          </p>
        </div>
      </header>

      <form
        className="filtros-bar"
        onSubmit={aplicarFiltro}
        aria-label="Filtrar control de cambios"
      >
        <div className="campo grow">
          <label htmlFor="cambios-q">Buscar</label>
          <input
            id="cambios-q"
            type="search"
            value={texto}
            onChange={(e) => setTexto(e.target.value)}
            placeholder="Proyecto, expediente, riesgo, campo o descripción…"
          />
        </div>
        <div className="filtros-botones">
          <button type="submit" className="btn pri">
            Buscar
          </button>
          {qInicial && (
            <button type="button" className="btn" onClick={limpiar}>
              Limpiar
            </button>
          )}
        </div>
      </form>

      {isLoading ? (
        <p role="status">Cargando control de cambios…</p>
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
            <b>No se han encontrado cambios con los criterios indicados.</b>
          </p>
          <p className="sub">
            Pruebe a limpiar la búsqueda o consulte el historial desde el árbol de una gestión de
            riesgo.
          </p>
        </div>
      ) : (
        <section className="tabla-bloque" aria-label="Listado global del control de cambios">
          <p className="sub" role="status">
            {data.total === 1
              ? "1 cambio registrado."
              : `${data.total} cambios registrados (máximo 200 más recientes).`}
          </p>
          <div className="tabla-wrap">
            <table className="tabla-datos">
              <thead>
                <tr>
                  <th scope="col">Proyecto</th>
                  <th scope="col">Ediciones</th>
                  <th scope="col">Riesgo</th>
                  <th scope="col">Campo</th>
                  <th scope="col">Descripción</th>
                  <th scope="col">Fecha de registro</th>
                </tr>
              </thead>
              <tbody>
                {data.elementos.map((c) => (
                  <tr key={c.idCambio}>
                    <td>
                      <Link className="fila-link" to={`/gestiones/${c.idProyecto}/arbol`}>
                        <strong>{c.proyecto}</strong>
                        <span className="tabla-sub">{c.nombreProyecto}</span>
                      </Link>
                    </td>
                    <td>
                      <span className="gr-badge info">
                        {c.edicionInicial != null
                          ? `Ed. ${c.edicionInicial} → Ed. ${c.edicionFinal}`
                          : `Alta · Ed. ${c.edicionFinal}`}
                      </span>
                    </td>
                    <td>{c.riesgo ?? "—"}</td>
                    <td>{c.nombreCampo ?? "—"}</td>
                    <td>{c.descripcion ?? "—"}</td>
                    <td>{c.fechaRegistro ?? "—"}</td>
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
