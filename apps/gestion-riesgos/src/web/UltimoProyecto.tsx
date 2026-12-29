import { useQuery } from "@tanstack/react-query";
import { Link, Navigate } from "react-router";
import { ErrorApi, fetchUltimoProyecto } from "./api";

export function UltimoProyecto() {
  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ["ultimo-proyecto"],
    queryFn: ({ signal }) => fetchUltimoProyecto(signal),
  });

  if (isLoading) {
    return (
      <div className="gestiones-page">
        <h1>Último proyecto</h1>
        <p role="status">Buscando la última gestión de riesgo consultada…</p>
      </div>
    );
  }

  if (error) {
    const texto =
      error instanceof ErrorApi && error.texto
        ? error.texto
        : "No se ha podido consultar su último proyecto.";
    return (
      <div className="gestiones-page">
        <h1>Último proyecto</h1>
        <div className="note red" role="alert">
          <b>{texto}</b>{" "}
          <button type="button" className="btn" onClick={() => void refetch()}>
            Reintentar
          </button>
        </div>
        <p>
          <Link to="/gestiones">Ir a Gestiones de riesgo</Link>
        </p>
      </div>
    );
  }

  if (data?.idProyecto != null) {
    return <Navigate to={`/gestiones/${data.idProyecto}/arbol`} replace />;
  }

  return (
    <div className="gestiones-page">
      <h1>Último proyecto</h1>
      <div className="empty-box" role="status">
        <p>
          <b>Todavía no hay registrada ninguna gestión de riesgo reciente para su usuario.</b>
        </p>
        <p className="sub">
          Acceda al buscador de gestiones de riesgo para abrir el árbol de cualquier proyecto
          disponible para su perfil.
        </p>
        <p>
          <Link className="btn pri" to="/gestiones">
            Ir a Gestiones de riesgo
          </Link>
        </p>
      </div>
    </div>
  );
}
