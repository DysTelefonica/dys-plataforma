import { useQuery } from "@tanstack/react-query";
import { lazy, Suspense, useState } from "react";
import { Route, Routes } from "react-router";
import { SUPLANTACION } from "../shared/me";
import { ErrorApi, fetchMe } from "./api";
import { Cabecera } from "./Cabecera";
import { Inicio } from "./Inicio";
import { Menu } from "./Menu";
import { SesionCaducada } from "./SesionCaducada";

const PaginaAyuda = lazy(() =>
  import("./PaginaAyuda").then((modulo) => ({ default: modulo.PaginaAyuda })),
);

export function App() {
  const [plegado, setPlegado] = useState(false);
  const { data: me, error, refetch } = useQuery({ queryKey: ["me"], queryFn: fetchMe });
  const { estado, codigo } = error instanceof ErrorApi ? error : {};

  if (me && estado !== 403) {
    const caducada = estado === 401;
    return (
      <>
        <a className="skip" href="#main">
          Saltar al contenido
        </a>
        <Cabecera me={me} />
        {me.entornoPruebas && (
          <p className="aviso-pruebas" role="note" aria-label="Entorno de pruebas">
            <b>Entorno de pruebas:</b> los datos no son reales.
          </p>
        )}
        <div className="shell" data-plegado={plegado ? "si" : "no"}>
          <Menu
            me={me}
            plegado={plegado}
            onAlternarPlegado={() => setPlegado((actual) => !actual)}
          />
          <main id="main">
            {caducada && <SesionCaducada />}
            <Routes>
              <Route
                path="/ayuda"
                element={
                  <Suspense fallback={<p role="status">Cargando ayuda…</p>}>
                    <PaginaAyuda me={me} />
                  </Suspense>
                }
              />
              <Route path="*" element={<Inicio me={me} />} />
            </Routes>
          </main>
        </div>
      </>
    );
  }

  return (
    <main>
      <h1>APGEDYS</h1>
      {estado === 403 && codigo === SUPLANTACION ? (
        <p className="note amb" role="alert">
          <b>No se puede entrar en APGEDYS con este modo de ver o actuar como otra persona.</b>{" "}
          Salga antes de ese modo en la Lanzadera.
        </p>
      ) : estado === 403 ? (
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
