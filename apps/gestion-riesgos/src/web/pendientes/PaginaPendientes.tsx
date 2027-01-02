import { BotonProximamente } from "@dys/ui/BotonProximamente";
import { Link, useParams } from "react-router";
import type { Me } from "../../shared/me";
import { type Lugar, pendientesDe } from "./lista";

const PANTALLAS = {
  publicacion: {
    titulo: "Publicación de la edición",
    intro: "La publicación de una edición todavía no se puede hacer desde la web.",
  },
  indicadores: {
    titulo: "Informe indicador",
    intro: "Los indicadores semestrales todavía no se pueden calcular desde la web.",
  },
  versiones: {
    titulo: "Versiones de la aplicación",
    intro:
      "El historial de versiones todavía no está en la web. «Control de cambios» muestra los cambios de los planes de riesgo.",
  },
} as const satisfies Partial<Record<Lugar, { titulo: string; intro: string }>>;

/** A screen that the web does not have yet: what can be done in it, grouped by section. */
export function PaginaPendientes({ me, lugar }: { me: Me; lugar: keyof typeof PANTALLAS }) {
  const { id } = useParams();
  const { titulo, intro } = PANTALLAS[lugar];
  const pendientes = pendientesDe({ lugar, rol: me.rol });
  const secciones = [...new Set(pendientes.map((p) => p.seccion ?? titulo))];
  return (
    <div className="gestiones-page">
      <header className="page-head">
        <div>
          <h1>{titulo}</h1>
          <p className="sub">{intro}</p>
        </div>
        {id && (
          <div className="page-actions">
            <Link className="btn" to={`/gestiones/${id}/arbol`}>
              Volver al árbol
            </Link>
          </div>
        )}
      </header>
      {pendientes.length === 0 && (
        <p className="note amb" role="status">
          Este apartado es de Calidad y Administración.
        </p>
      )}
      {secciones.map((seccion) => (
        <section className="sec-box" key={seccion} aria-label={seccion}>
          <h2>{seccion}</h2>
          <div className="pendientes">
            {pendientes
              .filter((p) => (p.seccion ?? titulo) === seccion)
              .map((p) => (
                <BotonProximamente key={p.clave} {...p} />
              ))}
          </div>
        </section>
      ))}
    </div>
  );
}
