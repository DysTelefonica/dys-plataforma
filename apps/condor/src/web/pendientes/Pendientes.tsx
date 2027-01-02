import { BotonProximamente } from "@dys/ui/BotonProximamente";
import { EnlaceProximamente } from "@dys/ui/EnlaceProximamente";
import type { Enlace } from "@dys/ui/enlace";
import { Link, useLocation } from "react-router";
import { rutaDePendiente } from "./destinos";
import { type Contexto, type Pendiente, pendientesDe, rotulo } from "./lista";

type Props = Contexto & {
  etiqueta: string;
  /** Only some of those of the place. */
  filtro?: (pendiente: Pendiente) => boolean;
  /** Name of the phase that follows the current one. */
  siguiente?: string;
  /** Version that the next draft would have. */
  borrador?: string;
};

/** It leads to the painted screen where the action is, and says where it was pressed, to go back there. */
function Llevar({
  destino,
  ...accion
}: Pick<Pendiente, "clave" | "nombre" | "condicion"> & { destino: string }) {
  const { pathname, search } = useLocation();
  const enlace: Enlace = ({ destino: a, className, children }) => (
    <Link to={a} state={{ desde: `${pathname}${search}` }} className={className}>
      {children}
    </Link>
  );
  return <EnlaceProximamente {...accion} destino={destino} enlace={enlace} />;
}

/** A pending action; without a painted screen, it is a disabled button. */
function Accion({ clave, nombre, condicion }: Pendiente) {
  const destino = rutaDePendiente(clave);
  const comun = { clave, nombre, condicion };
  return destino ? <Llevar {...comun} destino={destino} /> : <BotonProximamente {...comun} />;
}

/** The pending actions of one place of a screen, with its name. Nothing if there is none. */
export function Pendientes({ etiqueta, filtro, siguiente, borrador, ...contexto }: Props) {
  const pendientes = pendientesDe(contexto).filter((p) => filtro?.(p) ?? true);
  if (pendientes.length === 0) return null;
  return (
    // biome-ignore lint/a11y/useSemanticElements: a fieldset is for the controls of a form.
    <div className="pendientes" role="group" aria-label={etiqueta}>
      {pendientes.map((p) => (
        <Accion key={p.clave} {...p} nombre={rotulo(p, siguiente, borrador)} />
      ))}
    </div>
  );
}
