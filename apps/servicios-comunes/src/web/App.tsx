import { useQuery } from "@tanstack/react-query";
import { Catalogo } from "./catalogo";
import { ResultadosCatalogo } from "./catalogo-resultados";
import type { RutaCatalogo } from "./catalogo-ruta";
import { api } from "./cliente";
import { Proveedor } from "./contexto";
import { mensajeDe } from "./errores";
import { Sesion } from "./sesion";
import { Tablero } from "./tablero";

/** `catalogo`: la dirección pide el catálogo de funciones, no el tablero (`leerRuta`). */
export function App({ catalogo = null }: { catalogo?: RutaCatalogo | null }) {
  const consulta = useQuery({
    queryKey: ["me"],
    queryFn: ({ signal }) => api.me(signal),
    retry: false,
  });

  return (
    <>
      <a className="skip" href="#main">
        Saltar al contenido
      </a>
      <main id="main" tabIndex={-1}>
        <Sesion me={consulta.data} catalogo={catalogo !== null} />
        {consulta.isPending ? (
          <p className="sub" role="status">
            Cargando…
          </p>
        ) : !consulta.data ? (
          <div className="note red" role="alert" style={{ maxWidth: 720 }}>
            <span>
              <b>No se ha podido cargar su sesión.</b> {mensajeDe(consulta.error, false)}
            </span>{" "}
            <button type="button" className="btn mini" onClick={() => void consulta.refetch()}>
              Reintentar
            </button>
          </div>
        ) : catalogo ? (
          // Antes de mirar el papel en el tablero: el catálogo lo responde cualquiera que entre en la aplicación.
          catalogo.clave && catalogo.resultados ? (
            <ResultadosCatalogo clave={catalogo.clave} />
          ) : (
            <Catalogo clave={catalogo.clave} me={consulta.data} />
          )
        ) : !consulta.data.adminGeneral && consulta.data.aplicaciones.length === 0 ? (
          <div className="note amb" role="status" style={{ maxWidth: 720 }}>
            <span>
              <h1 style={{ fontSize: 18, marginBottom: 4 }}>
                Sin acceso a las tareas de desarrollo
              </h1>
              No tiene acceso a este tablero. Hace falta ser tramitador de alguna aplicación o
              administrador general. Pida el acceso a quien gestione sus permisos.
            </span>
          </div>
        ) : (
          <Proveedor me={consulta.data}>
            <Tablero />
          </Proveedor>
        )}
      </main>
    </>
  );
}
