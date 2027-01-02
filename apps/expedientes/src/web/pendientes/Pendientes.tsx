import { BotonProximamente } from "@dys/ui/BotonProximamente";
import { EnlaceProximamente } from "@dys/ui/EnlaceProximamente";
import type { Enlace } from "@dys/ui/enlace";
import { Link } from "react-router";
import { rutaDePendiente } from "./destinos";
import { type Contexto, type Pendiente, pendientesDe } from "./lista";

const enlace: Enlace = ({ destino, className, children }) => (
  <Link to={destino} className={className}>
    {children}
  </Link>
);

/** It leads to the painted screen where the action is; without one, it is a disabled button. */
function Accion({ clave, nombre, condicion }: Pendiente) {
  const destino = rutaDePendiente(clave);
  const comun = { clave, nombre, condicion };
  return destino ? (
    <EnlaceProximamente {...comun} destino={destino} enlace={enlace} />
  ) : (
    <BotonProximamente {...comun} />
  );
}

/** The pending actions of one place of a screen, with its name. Nothing if there is none. */
export function Pendientes({ etiqueta, ...contexto }: Contexto & { etiqueta: string }) {
  const pendientes = pendientesDe(contexto);
  return pendientes.length === 0 ? null : (
    // biome-ignore lint/a11y/useSemanticElements: a fieldset is for the controls of a form.
    <div className="pendientes" role="group" aria-label={etiqueta}>
      {pendientes.map((pendiente) => (
        <Accion key={pendiente.clave} {...pendiente} />
      ))}
    </div>
  );
}
