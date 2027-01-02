import { useQuery } from "@tanstack/react-query";
import { lazy, Suspense } from "react";
import { Route, Routes } from "react-router";
import { SUPLANTACION } from "../shared/me";
import { AnexosGestion } from "./AnexosGestion";
import { ArbolRiesgos } from "./ArbolRiesgos";
import { ErrorApi, fetchMe } from "./api";
import { Banner } from "./Banner";
import { BibliotecaRiesgos } from "./BibliotecaRiesgos";
import { BuscadorGestiones } from "./BuscadorGestiones";
import { Cabecera } from "./Cabecera";
import { CambiosGestion } from "./CambiosGestion";
import { CambiosGlobal } from "./CambiosGlobal";
import { ConfirmarActuar } from "./ConfirmarActuar";
import { DatosProyecto } from "./DatosProyecto";
import { FichaRiesgo } from "./FichaRiesgo";
import { Inicio } from "./Inicio";
import { Menu } from "./Menu";
import { NuevaGestion } from "./NuevaGestion";
import { PaginaPantalla, PaginaPendientes } from "./pendientes/PaginaPendientes";
import { SesionCaducada } from "./SesionCaducada";
import { TareasPendientes } from "./TareasPendientes";
import { UltimoProyecto } from "./UltimoProyecto";

const SIN_PERMISO = (
  <div className="gestiones-page">
    <h1>Acceso restringido</h1>
    <p className="note amb" role="alert">
      <b>No tiene permisos para consultar la biblioteca de riesgos.</b> Esta sección está reservada
      a los perfiles de Calidad y Administrador.
    </p>
  </div>
);

const SIN_PERMISO_PROYECTO = (
  <div className="gestiones-page">
    <h1>Acceso restringido</h1>
    <p className="note amb" role="alert">
      <b>No tiene permisos para consultar los datos del proyecto.</b> Esta sección está reservada a
      los perfiles de Calidad y Administrador.
    </p>
  </div>
);

const SIN_PERMISO_NUEVA_GESTION = (
  <div className="gestiones-page">
    <h1>Acceso restringido</h1>
    <p className="note amb" role="alert">
      <b>No tiene permisos para dar de alta una nueva gestión de riesgo.</b> Esta sección está
      reservada a los perfiles de Calidad y Administrador.
    </p>
  </div>
);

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
        {me.suplantacion?.modo === "actuar" && (
          <ConfirmarActuar
            key={`${me.nombre}|${me.suplantacion.actor}`}
            sujeto={me.nombre}
            actor={me.suplantacion.actor}
          />
        )}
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
              <Route path="/tareas" element={<TareasPendientes me={me} />} />
              <Route path="/gestiones" element={<BuscadorGestiones me={me} />} />
              <Route
                path="/gestiones/nueva"
                element={
                  me.rol === "tecnico" ? SIN_PERMISO_NUEVA_GESTION : <NuevaGestion me={me} />
                }
              />
              <Route path="/gestiones/:id/arbol" element={<ArbolRiesgos me={me} />} />
              <Route path="/gestiones/:id/riesgos/:riesgoId" element={<FichaRiesgo me={me} />} />
              <Route path="/gestiones/:id/anexos" element={<AnexosGestion />} />
              <Route path="/gestiones/:id/cambios" element={<CambiosGestion />} />
              <Route
                path="/gestiones/:id/proyecto"
                element={me.rol === "tecnico" ? SIN_PERMISO_PROYECTO : <DatosProyecto me={me} />}
              />
              <Route path="/cambios" element={<CambiosGlobal />} />
              <Route
                path="/gestiones/:id/publicacion"
                element={<PaginaPendientes me={me} lugar="publicacion" />}
              />
              <Route
                path="/indicadores"
                element={<PaginaPendientes me={me} lugar="indicadores" />}
              />
              <Route path="/versiones" element={<PaginaPendientes me={me} lugar="versiones" />} />
              <Route path="/pantallas/:clave" element={<PaginaPantalla me={me} />} />
              <Route
                path="/biblioteca"
                element={me.rol === "tecnico" ? SIN_PERMISO : <BibliotecaRiesgos me={me} />}
              />
              <Route path="/ultimo-proyecto" element={<UltimoProyecto />} />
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
      <h1>Gestión de Riesgos</h1>
      {estado === 403 && codigo === SUPLANTACION ? (
        <p className="note amb" role="alert">
          <b>
            No se puede entrar en Gestión de Riesgos con este modo de ver o actuar como otra
            persona.
          </b>{" "}
          Salga antes de ese modo en la Lanzadera.
        </p>
      ) : estado === 403 ? (
        <p className="note amb" role="alert">
          <b>No tiene acceso a Gestión de Riesgos.</b> Pídalo a quien administra la Lanzadera.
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
