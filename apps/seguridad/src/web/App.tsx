import { useQuery } from "@tanstack/react-query";
import { lazy, Suspense } from "react";
import { Route, Routes, useLocation } from "react-router";
import { SUPLANTACION } from "../shared/me";
import { ErrorApi, fetchMe } from "./api";
import { Banner } from "./Banner";
import { Cabecera } from "./Cabecera";
import { Inicio } from "./Inicio";
import { LimiteError } from "./LimiteError";
import { Menu } from "./Menu";
import { SesionCaducada } from "./SesionCaducada";

const PaginaAyuda = lazy(() =>
  import("./PaginaAyuda").then((modulo) => ({ default: modulo.PaginaAyuda })),
);

const PaginaBuscador = lazy(() =>
  import("./PaginaBuscador").then((modulo) => ({ default: modulo.PaginaBuscador })),
);

const PaginaFicha = lazy(() =>
  import("./PaginaFicha").then((modulo) => ({ default: modulo.PaginaFicha })),
);

const PaginaRelaciones = lazy(() =>
  import("./PaginaRelaciones").then((modulo) => ({ default: modulo.PaginaRelaciones })),
);

const PaginaInalcanzables = lazy(() =>
  import("./PaginaInalcanzables").then((modulo) => ({ default: modulo.PaginaInalcanzables })),
);

export function App() {
  const { pathname } = useLocation();
  const { data: me, error, refetch } = useQuery({ queryKey: ["me"], queryFn: fetchMe });
  const { estado, codigo } = error instanceof ErrorApi ? error : {};

  if (me && estado !== 403) {
    const caducada = estado === 401;
    return (
      <>
        <a className="skip" href="#main">
          Saltar al contenido
        </a>
        {me.suplantacion && <Banner sujeto={me.nombre} {...me.suplantacion} />}
        <Cabecera me={me} />
        {me.entornoPruebas && (
          <p className="aviso-pruebas" role="note" aria-label="Entorno de pruebas">
            <b>Entorno de pruebas:</b> los datos no son reales.
          </p>
        )}
        <div className="shell">
          <Menu me={me} />
          <main id="main" tabIndex={-1}>
            {caducada && <SesionCaducada />}
            <LimiteError resetKey={pathname}>
              <Suspense fallback={<p role="status">Cargando pantalla…</p>}>
                <Routes>
                  <Route path="/buscador" element={<PaginaBuscador me={me} />} />
                  <Route path="/registros/:idTipo/:id" element={<PaginaFicha me={me} />} />
                  <Route path="/relaciones" element={<PaginaRelaciones me={me} />} />
                  <Route path="/anexos-inalcanzables" element={<PaginaInalcanzables />} />
                  <Route path="/ayuda" element={<PaginaAyuda me={me} />} />
                  <Route path="*" element={<Inicio me={me} />} />
                </Routes>
              </Suspense>
            </LimiteError>
          </main>
        </div>
      </>
    );
  }

  return (
    <main>
      <h1>Seguridad</h1>
      {estado === 403 && codigo === SUPLANTACION ? (
        <p className="note amb" role="alert">
          <b>No se puede entrar en Seguridad con este modo de ver o actuar como otra persona.</b>{" "}
          Salga antes de ese modo en la Lanzadera.
        </p>
      ) : estado === 403 ? (
        <p className="note amb" role="alert">
          <b>No tiene acceso a Seguridad.</b> Pídalo a quien administra la Lanzadera.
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
