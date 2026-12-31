import { useQuery } from "@tanstack/react-query";
import { Route, Routes } from "react-router";
import { ErrorApi, fetchMe } from "./api";
import { Inicio } from "./Inicio";

export function App() {
  const { data: me, error, refetch } = useQuery({ queryKey: ["me"], queryFn: fetchMe });
  const { estado } = error instanceof ErrorApi ? error : {};

  if (me && estado !== 403) {
    return (
      <main id="main">
        <Routes>
          <Route path="*" element={<Inicio me={me} />} />
        </Routes>
      </main>
    );
  }

  return (
    <main>
      <h1>APGEDYS</h1>
      {estado === 403 ? (
        <p className="note amb" role="alert">
          <b>No tiene acceso a APGEDYS.</b> Pídalo a quien administra la Lanzadera.
        </p>
      ) : estado === 401 ? (
        <p className="note amb" role="alert">
          <b>No ha iniciado sesión.</b> Entre desde la Lanzadera.
        </p>
      ) : error ? (
        <p className="note red" role="alert">
          <b>No se ha podido conectar con el servidor.</b>{" "}
          <button type="button" className="btn" onClick={() => void refetch()}>
            Reintentar
          </button>
        </p>
      ) : (
        <p role="status">Cargando…</p>
      )}
      <p>
        <a href="/">Volver a la Lanzadera</a>
      </p>
    </main>
  );
}
