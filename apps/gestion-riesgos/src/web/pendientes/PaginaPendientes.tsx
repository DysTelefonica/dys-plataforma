import { lazy, Suspense } from "react";
import { useParams } from "react-router";
import type { Me } from "../../shared/me";
import { type Lugar, pendientesDe } from "./lista";
import { Apartados } from "./Pendientes";

// The painted screens are only loaded when one of them is opened.
const PaginaPendiente = lazy(() =>
  import("../PaginaPendiente").then((modulo) => ({ default: modulo.PaginaPendiente })),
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

const TITULOS = {
  publicacion: "Publicación de la edición",
  indicadores: "Informe indicador",
  versiones: "Versiones de la aplicación",
} as const satisfies Partial<Record<Lugar, string>>;

/** A screen with its own address that the web does not have yet: how it will be and what it will let a person do. */
export function PaginaPendientes({ me, lugar }: { me: Me; lugar: keyof typeof TITULOS }) {
  const titulo = TITULOS[lugar];
  if (pendientesDe({ lugar, rol: me.rol }).length === 0) {
    return (
      <div className="gestiones-page">
        <h1>{titulo}</h1>
        <p className="note amb" role="status">
          Este apartado es de Calidad y Administración.
        </p>
      </div>
    );
  }
  return (
    <div className="gestiones-page">
      <Pintada
        clave={lugar === "publicacion" && me.rol === "tecnico" ? "publicacion-tecnico" : lugar}
        me={me}
      />
      <p className="note blu">
        Estas son las acciones que tendrá «{titulo}». Pulse una para ver dónde estará.
      </p>
      <Apartados lugar={lugar} rol={me.rol} />
    </div>
  );
}
