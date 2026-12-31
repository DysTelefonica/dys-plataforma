import { useQuery } from "@tanstack/react-query";
import { lazy, Suspense } from "react";
import { Route, Routes } from "react-router";
import { SUPLANTACION } from "../shared/me";
import { AuditoriaDocumentos } from "./AuditoriaDocumentos";
import { Auditorias } from "./Auditorias";
import { AvisoDeAlta } from "./AvisoDeAlta";
import { ErrorApi, fetchMe } from "./api";
import { Banner } from "./Banner";
import { Buscar } from "./Buscar";
import { BuscarNcAuditoria } from "./BuscarNcAuditoria";
import { Cabecera } from "./Cabecera";
import { Ficha } from "./Ficha";
import { FichaNcAuditoria } from "./FichaNcAuditoria";
import { Indicadores } from "./Indicadores";
import { Inicio } from "./Inicio";
import { Menu } from "./Menu";
import { Nueva } from "./Nueva";
import { NuevaNcAuditoria } from "./NuevaNcAuditoria";
import { Seguimiento } from "./Seguimiento";
import { SesionCaducada } from "./SesionCaducada";
import { Tipos } from "./Tipos";
import { Vinculada } from "./Vinculada";

const PaginaAyuda = lazy(() =>
  import("./PaginaAyuda").then((modulo) => ({ default: modulo.PaginaAyuda })),
);

const soloCalidad = (titulo: string, texto: string) => (
  <>
    <h1>{titulo}</h1>
    <p className="note amb" role="alert">
      <b>{texto}</b>
    </p>
  </>
);
const SOLO_CALIDAD = soloCalidad(
  "Auditorías",
  "Las auditorías solo las ven Calidad y los administradores.",
);
const EDICION_SOLO_CALIDAD = soloCalidad(
  "Edición de no conformidad de proyecto",
  "Solo Calidad y los administradores cambian no conformidades.",
);
const ALTA_SOLO_CALIDAD = soloCalidad(
  "Alta de no conformidad de proyecto",
  "Solo Calidad y los administradores dan de alta no conformidades.",
);
const TIPOS_SOLO_CALIDAD = soloCalidad(
  "Tipos de no conformidad",
  "Los tipos solo los ven y los cambian Calidad y los administradores.",
);
const INDICADORES_SOLO_CALIDAD = soloCalidad(
  "Indicadores de proyecto",
  "Los indicadores solo los ven Calidad y los administradores.",
);

export function App() {
  const { data: me, error, refetch } = useQuery({ queryKey: ["me"], queryFn: fetchMe });
  const { estado, codigo } = error instanceof ErrorApi ? error : {};

  if (me && estado !== 403) {
    const caducada = estado === 401;
    const tecnico = me.rol === "tecnico";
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
            <AvisoDeAlta me={me} />
            <Routes>
              <Route
                path="/nueva"
                element={tecnico ? ALTA_SOLO_CALIDAD : <Nueva me={me} caducada={caducada} />}
              />
              <Route path="/proyecto" element={<Buscar me={me} caducada={caducada} />} />
              <Route path="/proyecto/:id" element={<Ficha me={me} caducada={caducada} />} />
              <Route
                path="/proyecto/:id/editar"
                element={
                  tecnico ? EDICION_SOLO_CALIDAD : <Ficha me={me} caducada={caducada} editando />
                }
              />
              <Route
                path="/proyecto/:id/vinculada"
                element={tecnico ? ALTA_SOLO_CALIDAD : <Vinculada me={me} caducada={caducada} />}
              />
              <Route
                path="/seguimiento"
                element={
                  <Seguimiento key="proyecto" ambito="proyecto" me={me} caducada={caducada} />
                }
              />
              <Route
                path="/seguimiento-auditorias"
                element={
                  tecnico ? (
                    SOLO_CALIDAD
                  ) : (
                    <Seguimiento key="auditoria" ambito="auditoria" me={me} caducada={caducada} />
                  )
                }
              />
              <Route
                path="/tipos"
                element={tecnico ? TIPOS_SOLO_CALIDAD : <Tipos me={me} caducada={caducada} />}
              />
              <Route
                path="/indicadores"
                element={tecnico ? INDICADORES_SOLO_CALIDAD : <Indicadores caducada={caducada} />}
              />
              <Route
                path="/auditorias"
                element={tecnico ? SOLO_CALIDAD : <Auditorias me={me} caducada={caducada} />}
              />
              {/* La `key` la separa de la lista, que es la misma pantalla con la ventana cerrada. */}
              <Route
                path="/nueva-auditoria"
                element={
                  tecnico ? (
                    SOLO_CALIDAD
                  ) : (
                    <Auditorias key="nueva" me={me} caducada={caducada} nueva />
                  )
                }
              />
              <Route
                path="/auditorias/:id/documentos"
                element={
                  tecnico ? SOLO_CALIDAD : <AuditoriaDocumentos me={me} caducada={caducada} />
                }
              />
              <Route
                path="/nueva-nc-auditoria"
                element={tecnico ? SOLO_CALIDAD : <NuevaNcAuditoria me={me} caducada={caducada} />}
              />
              <Route
                path="/nc-auditoria"
                element={tecnico ? SOLO_CALIDAD : <BuscarNcAuditoria me={me} caducada={caducada} />}
              />
              <Route
                path="/nc-auditoria/:id"
                element={tecnico ? SOLO_CALIDAD : <FichaNcAuditoria me={me} caducada={caducada} />}
              />
              <Route
                path="/nc-auditoria/:id/editar"
                element={
                  tecnico ? SOLO_CALIDAD : <FichaNcAuditoria me={me} caducada={caducada} editando />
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
              <Route
                path="*"
                element={
                  <>
                    {caducada && <SesionCaducada />}
                    <Inicio me={me} />
                  </>
                }
              />
            </Routes>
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
          <b>
            No se puede entrar en No Conformidades con este modo de ver o actuar como otra persona.
          </b>{" "}
          Salga antes de ese modo en la Lanzadera.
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
