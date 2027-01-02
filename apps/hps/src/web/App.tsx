import { useQuery } from "@tanstack/react-query";
import { lazy, Suspense, useState } from "react";
import { Route, Routes, useLocation } from "react-router";
import { SUPLANTACION } from "../shared/me";
import { ErrorApi, fetchMe } from "./api";
import { Banner } from "./Banner";
import { Cabecera } from "./Cabecera";
import { Inicio } from "./Inicio";
import { Menu } from "./Menu";
import { PaginaConsultas } from "./PaginaConsultas";
import { PaginaPantalla, PaginaSeccion } from "./PaginaSeccion";
import { SesionCaducada } from "./SesionCaducada";
import { type ModuloHps, SECCIONES_SOLICITUDES } from "./secciones";

const PaginaAyuda = lazy(() =>
  import("./PaginaAyuda").then((modulo) => ({ default: modulo.PaginaAyuda })),
);

export function App() {
  const { pathname } = useLocation();
  // A direct link to a screen of Solicitudes opens its menu.
  const [modulo, setModulo] = useState<ModuloHps>(() =>
    SECCIONES_SOLICITUDES.some((e) => e.ruta === pathname) ? "solicitudes" : "hps",
  );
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
          <Menu me={me} modulo={modulo} onCambiarModulo={setModulo} />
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
              <Route path="/consultas" element={<PaginaConsultas rol={me.rol} />} />
              <Route path="/personal" element={<PaginaSeccion ruta="/personal" me={me} />} />
              <Route path="/historico" element={<PaginaSeccion ruta="/historico" me={me} />} />
              <Route path="/sica" element={<PaginaSeccion ruta="/sica" me={me} />} />
              <Route
                path="/subcontratas"
                element={<PaginaSeccion ruta="/subcontratas" me={me} />}
              />
              <Route path="/indicadores" element={<PaginaSeccion ruta="/indicadores" me={me} />} />
              <Route path="/solicitudes" element={<PaginaSeccion ruta="/solicitudes" me={me} />} />
              <Route path="/tareas" element={<PaginaSeccion ruta="/tareas" me={me} />} />
              <Route
                path="/responsables"
                element={<PaginaSeccion ruta="/responsables" me={me} />}
              />
              <Route
                path="/justificaciones"
                element={<PaginaSeccion ruta="/justificaciones" me={me} />}
              />
              <Route
                path="/informe-control"
                element={<PaginaSeccion ruta="/informe-control" me={me} />}
              />
              <Route
                path="/motivos-plantillas"
                element={<PaginaSeccion ruta="/motivos-plantillas" me={me} />}
              />
              <Route path="/correos" element={<PaginaSeccion ruta="/correos" me={me} />} />
              <Route
                path="/configuracion"
                element={<PaginaSeccion ruta="/configuracion" me={me} />}
              />
              <Route path="/pantallas/:clave" element={<PaginaPantalla me={me} />} />
              <Route
                path="*"
                element={<Inicio me={me} modulo={modulo} onCambiarModulo={setModulo} />}
              />
            </Routes>
          </main>
        </div>
      </>
    );
  }

  return (
    <main>
      <h1>HPS</h1>
      {estado === 403 && codigo === SUPLANTACION ? (
        <p className="note amb" role="alert">
          <b>No se puede entrar en HPS con este modo de ver o actuar como otra persona.</b> Salga
          antes de ese modo en la Lanzadera.
        </p>
      ) : estado === 403 ? (
        <p className="note amb" role="alert">
          <b>No tiene acceso a HPS.</b> Pídalo a quien administra la Lanzadera.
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
