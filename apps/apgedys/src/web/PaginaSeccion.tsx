import { lazy, Suspense } from "react";
import { Navigate, useParams } from "react-router";
import type { Me } from "../shared/me";
import { ENTRADAS } from "./pendientes/destinos";
import { seccionesPara } from "./pendientes/lista";
import { Pendientes } from "./pendientes/Pendientes";

// The painted screens are only loaded when one of them is opened.
const PaginaPendiente = lazy(() =>
  import("./PaginaPendiente").then((modulo) => ({ default: modulo.PaginaPendiente })),
);

const Pintada = ({ clave, rol }: { clave: string; rol: Me["rol"] }) => (
  <Suspense fallback={<p role="status">Cargando la pantalla…</p>}>
    <PaginaPendiente clave={clave} rol={rol} />
  </Suspense>
);

/** A screen that is opened from another one. */
export function PaginaPantalla({ rol }: { rol: Me["rol"] }) {
  return <Pintada clave={useParams().clave ?? ""} rol={rol} />;
}

/** The screen of a menu entry, that the web does not have yet: how it will be and what it will let a person do. */
export function PaginaSeccion({ ruta, rol }: { ruta: string; rol: Me["rol"] }) {
  const seccion = seccionesPara(rol).find((s) => s.ruta === ruta);
  const clave = Object.keys(ENTRADAS).find((id) => ENTRADAS[id] === ruta);
  if (!seccion || !clave) return <Navigate to="/" replace />;

  return (
    <>
      <Pintada clave={clave} rol={rol} />
      <p className="note blu">
        Estas son las acciones que tendrá «{seccion.titulo}». Pulse una para ver dónde estará.
      </p>
      <Pendientes ruta={ruta} rol={rol} />
    </>
  );
}
