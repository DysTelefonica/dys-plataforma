import { BotonProximamente } from "@dys/ui/BotonProximamente";
import { EnlaceProximamente } from "@dys/ui/EnlaceProximamente";
import type { Enlace } from "@dys/ui/enlace";
import { Link, useParams } from "react-router";
import type { Me } from "../../shared/me";
import { numero, rutaDePendiente } from "./destinos";
import { type Contexto, type Pendiente, pendientesDe } from "./lista";

const enlace: Enlace = ({ destino, className, children }) => (
  <Link to={destino} className={className}>
    {children}
  </Link>
);

/** It leads to the painted screen where the action is; without one, it is a disabled button. */
function Accion({ clave, nombre, condicion, rol }: Pendiente & { rol: Me["rol"] | undefined }) {
  const { id, riesgoId } = useParams();
  const destino = rutaDePendiente(clave, rol, { gestion: numero(id), riesgo: numero(riesgoId) });
  const comun = { clave, nombre, condicion };
  return destino ? (
    <EnlaceProximamente {...comun} destino={destino} enlace={enlace} />
  ) : (
    <BotonProximamente {...comun} />
  );
}

type Bloque = { etiqueta: string; rol?: Me["rol"]; pendientes: readonly Pendiente[] };

const Botones = ({ etiqueta, rol, pendientes }: Bloque) => (
  // biome-ignore lint/a11y/useSemanticElements: a fieldset is for the controls of a form.
  <div className="pendientes" role="group" aria-label={etiqueta}>
    {pendientes.map((pendiente) => (
      <Accion key={pendiente.clave} {...pendiente} rol={rol} />
    ))}
  </div>
);

/** The pending actions of one place of a screen, with its name. Nothing if there is none. */
export function Pendientes({ etiqueta, ...contexto }: Contexto & { etiqueta: string }) {
  const pendientes = pendientesDe(contexto);
  return pendientes.length === 0 ? null : (
    <Botones etiqueta={etiqueta} rol={contexto.rol} pendientes={pendientes} />
  );
}

/** The same, under the heading of each section, for a screen that does not exist yet. */
export function Apartados(contexto: Contexto) {
  const pendientes = pendientesDe(contexto);
  const secciones = [...new Set(pendientes.map((p) => p.seccion ?? ""))];
  return secciones.map((seccion) => (
    <section className="sec-box" key={seccion}>
      <h2>{seccion}</h2>
      <Botones
        etiqueta={seccion}
        rol={contexto.rol}
        pendientes={pendientes.filter((p) => (p.seccion ?? "") === seccion)}
      />
    </section>
  ));
}
