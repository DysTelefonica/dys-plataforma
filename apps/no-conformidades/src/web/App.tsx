import { useQuery } from "@tanstack/react-query";
import { ErrorApi, fetchMe } from "./api";

export function App() {
  const { data: me, error, refetch } = useQuery({ queryKey: ["me"], queryFn: fetchMe });
  const estado = error instanceof ErrorApi ? error.estado : undefined;

  return (
    <main>
      <h1>No Conformidades</h1>
      {estado === 403 ? (
        <p className="note amb" role="alert">
          <b>No tiene acceso a No Conformidades.</b> Pídalo a quien administra la Lanzadera.
        </p>
      ) : me ? (
        <>
          {/* Lo que hay en pantalla se queda: solo se avisa. */}
          {estado === 401 && (
            <p className="note amb" role="alert">
              <b>Su sesión ha caducado.</b> <a href={import.meta.env.BASE_URL}>Volver a entrar</a>
            </p>
          )}
          <p>
            Ha entrado <b>{me.nombre}</b>
          </p>
        </>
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
