import { useQuery } from "@tanstack/react-query";
import { SUPLANTACION } from "../shared/me";
import { ErrorApi, fetchMe } from "./api";
import { Cabecera } from "./Cabecera";
import { Menu } from "./Menu";

export function App() {
  const { data: me, error, refetch } = useQuery({ queryKey: ["me"], queryFn: fetchMe });
  const { estado, codigo } = error instanceof ErrorApi ? error : {};

  if (me && estado !== 403) {
    return (
      <>
        <a className="skip" href="#main">
          Saltar al contenido
        </a>
        <Cabecera me={me} />
        <div className="shell">
          <Menu me={me} />
          <main id="main">
            <h1>No Conformidades</h1>
            {/* Lo que hay en pantalla se queda: solo se avisa. */}
            {estado === 401 && (
              <p className="note amb" role="alert">
                <b>Su sesión ha caducado.</b> <a href={import.meta.env.BASE_URL}>Volver a entrar</a>
              </p>
            )}
            <p>
              Ha entrado <b>{me.nombre}</b>
            </p>
          </main>
        </div>
      </>
    );
  }

  return (
    <main>
      <h1>No Conformidades</h1>
      {estado === 403 && codigo === SUPLANTACION ? (
        <p className="note amb" role="alert">
          <b>No se puede entrar en No Conformidades mientras ve o actúa como otra persona.</b> Salga
          antes de ese modo en la Lanzadera.
        </p>
      ) : estado === 403 ? (
        <p className="note amb" role="alert">
          <b>No tiene acceso a No Conformidades.</b> Pídalo a quien administra la Lanzadera.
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
