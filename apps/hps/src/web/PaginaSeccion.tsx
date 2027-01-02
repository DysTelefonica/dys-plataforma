import { lazy, Suspense } from "react";
import { useParams } from "react-router";
import type { Me } from "../shared/me";
import { ENTRADAS } from "./pendientes/destinos";
import { Apartados } from "./pendientes/Pendientes";
import { SECCIONES_HPS, SECCIONES_SOLICITUDES } from "./secciones";

// The painted screens are only loaded when one of them is opened.
const PaginaPendiente = lazy(() =>
  import("./PaginaPendiente").then((modulo) => ({ default: modulo.PaginaPendiente })),
);

const Pintada = ({ clave, me }: { clave: string; me: Me }) => (
  <Suspense fallback={<p role="status">Cargando la pantalla…</p>}>
    <PaginaPendiente clave={clave} me={me} />
  </Suspense>
);

/** A screen that is opened from another one. */
export function PaginaPantalla({ me }: { me: Me }) {
  return <Pintada clave={useParams().clave ?? ""} me={me} />;
}

/** The screen of a menu entry that the web does not have yet: how it will be and what it will let a person do. */
export function PaginaSeccion({ ruta, me }: { ruta: string; me: Me }) {
  const entrada = [...SECCIONES_HPS, ...SECCIONES_SOLICITUDES].find((e) => e.ruta === ruta);
  if (!entrada?.pagina) return null;
  const clave = Object.keys(ENTRADAS).find((id) => ENTRADAS[id] === ruta);
  return (
    <>
      {clave ? (
        <Pintada clave={clave} me={me} />
      ) : (
        <>
          <h1>{entrada.nombre}</h1>
          <p className="intro">{entrada.descripcion}</p>
        </>
      )}
      <p className="note blu">
        Estas son las acciones que tendrá «{entrada.nombre}». Pulse una para ver dónde estará.
      </p>
      <Apartados lugar={entrada.pagina} rol={me.rol} />
    </>
  );
}
