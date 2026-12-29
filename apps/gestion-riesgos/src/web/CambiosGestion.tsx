import { useQuery } from "@tanstack/react-query";
import { Link, useParams } from "react-router";
import { ErrorApi, fetchCambiosGestion } from "./api";

export function CambiosGestion() {
  const { id } = useParams();
  const idProyecto = Number(id);
  const valido = Number.isInteger(idProyecto) && idProyecto > 0;

  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ["cambios-gestion", idProyecto],
    queryFn: ({ signal }) => fetchCambiosGestion(idProyecto, signal),
    enabled: valido,
  });

  if (!valido) {
    return (
      <div className="gestiones-page">
        <p className="note amb" role="alert">
          El identificador de gestión de riesgo no es válido.
        </p>
        <p>
          <Link to="/gestiones">Volver a Gestiones de riesgo</Link>
        </p>
      </div>
    );
  }

  const estadoError = error instanceof ErrorApi ? error.estado : undefined;
  const mensajeError =
    error instanceof ErrorApi && error.texto
      ? error.texto
      : "No se ha podido cargar el control de cambios.";

  return (
    <div className="gestiones-page">
      <header className="page-head">
        <div>
          <nav className="crumb" aria-label="Ruta de navegación">
            <Link to="/gestiones">Gestiones de riesgo</Link>
            <span aria-hidden="true">›</span>
            <Link to={`/gestiones/${idProyecto}/arbol`}>
              {data?.proyecto.proyecto ?? `Proyecto ${idProyecto}`}
            </Link>
            <span aria-hidden="true">›</span>
            <span className="cur">Control de cambios</span>
          </nav>
          <h1>Control de cambios</h1>
          <p className="sub">
            {data
              ? `${data.proyecto.proyecto} — ${data.proyecto.nombreProyecto} · Registro histórico en solo lectura.`
              : "Historial de cambios registrados entre ediciones del proyecto."}
          </p>
        </div>
        <div className="page-actions">
          <Link className="btn" to={`/gestiones/${idProyecto}/arbol`}>
            Volver al árbol
          </Link>
          <Link className="btn" to={`/gestiones/${idProyecto}/anexos`}>
            Anexos
          </Link>
        </div>
      </header>

      {isLoading ? (
        <p role="status">Cargando control de cambios…</p>
      ) : error ? (
        <div className={`note ${estadoError === 403 ? "amb" : "red"}`} role="alert">
          <b>{mensajeError}</b>{" "}
          {estadoError !== 403 && estadoError !== 404 && (
            <button type="button" className="btn" onClick={() => void refetch()}>
              Reintentar
            </button>
          )}
        </div>
      ) : !data || data.cambios.length === 0 ? (
        <div className="empty-box" role="status">
          <p>
            <b>No constan cambios registrados en el historial de esta gestión de riesgo.</b>
          </p>
          <p className="sub">
            Los cambios entre ediciones aparecen aquí a medida que se registran nuevas versiones.
          </p>
        </div>
      ) : (
        <section className="tabla-bloque" aria-label="Listado del control de cambios">
          <p className="sub" role="status">
            {data.total === 1 ? "1 cambio registrado." : `${data.total} cambios registrados.`}
          </p>
          <div className="tabla-wrap">
            <table className="tabla-datos">
              <thead>
                <tr>
                  <th scope="col">Ediciones</th>
                  <th scope="col">Riesgo</th>
                  <th scope="col">Campo</th>
                  <th scope="col">Descripción</th>
                  <th scope="col">Fecha de registro</th>
                </tr>
              </thead>
              <tbody>
                {data.cambios.map((c) => (
                  <tr key={c.idCambio}>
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
