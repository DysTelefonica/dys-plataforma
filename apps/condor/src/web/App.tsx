import { useQuery } from "@tanstack/react-query";
import { lazy, Suspense } from "react";
import { Route, Routes } from "react-router";
import { SUPLANTACION } from "../shared/me";
import { ErrorApi, fetchMe } from "./api";
import { Banner } from "./Banner";
import { Cabecera } from "./Cabecera";
import { PaginaExpediente } from "./expedientes/PaginaExpediente";
import { PaginaExpedientes } from "./expedientes/PaginaExpedientes";
import { Inicio } from "./Inicio";
import { Menu } from "./Menu";
import { PaginaPantalla } from "./PaginaPantalla";
import { PaginaPeticiones } from "./peticiones/PaginaPeticiones";
import { CAMBIOS, ERRORES } from "./registros/definiciones";
import { PaginaRegistro } from "./registros/PaginaRegistro";
import { SesionCaducada } from "./SesionCaducada";
import { PaginaSolicitudes } from "./solicitudes/PaginaSolicitudes";

const PaginaAyuda = lazy(() =>
  import("./PaginaAyuda").then((modulo) => ({ default: modulo.PaginaAyuda })),
);
export function App() {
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
          <main id="main">
            {caducada && <SesionCaducada />}
            <Routes>
              <Route
                path="/solicitudes"
                element={<PaginaSolicitudes me={me} caducada={caducada} />}
              />
              <Route
                path="/solicitudes/:id"
                element={<PaginaSolicitudes me={me} caducada={caducada} />}
              />
              <Route
                path="/peticiones"
                element={<PaginaPeticiones rol={me.rol} caducada={caducada} />}
              />
              <Route
                path="/peticiones/:id"
                element={<PaginaPeticiones rol={me.rol} caducada={caducada} />}
              />
              <Route
                path="/expedientes"
                element={<PaginaExpedientes me={me} caducada={caducada} />}
              />
              <Route path="/expedientes/:id" element={<PaginaExpediente caducada={caducada} />} />
              {/* With a key, nothing of one log stays when going to the other. */}
              <Route
                path="/registros/cambios"
                element={
                  <PaginaRegistro
                    key="cambios"
                    registro={CAMBIOS}
                    rol={me.rol}
                    caducada={caducada}
                  />
                }
              />
              <Route
                path="/registros/errores"
                element={
                  <PaginaRegistro
                    key="errores"
                    registro={ERRORES}
                    rol={me.rol}
                    caducada={caducada}
                  />
                }
              />
              <Route
                path="/ayuda"
                element={
                  <Suspense fallback={<p role="status">Cargando ayuda…</p>}>
                    <PaginaAyuda me={me} />
                  </Suspense>
                }
              />
              <Route path="/pantallas/:clave" element={<PaginaPantalla me={me} />} />
              <Route path="*" element={<Inicio me={me} />} />
            </Routes>
          </main>
        </div>
      </>
    );
  }

  return (
    <main>
      <h1>Condor</h1>
      {estado === 403 && codigo === SUPLANTACION ? (
        <p className="note amb" role="alert">
          <b>No se puede entrar en Condor con este modo de ver o actuar como otra persona.</b> Salga
          antes de ese modo en la Lanzadera.
        </p>
      ) : estado === 403 ? (
        <p className="note amb" role="alert">
          <b>No tiene acceso a Condor.</b> Pídalo a quien administra la Lanzadera.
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
