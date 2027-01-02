import { BotonProximamente } from "@dys/ui/BotonProximamente";
import { EnlaceProximamente } from "@dys/ui/EnlaceProximamente";
import type { Enlace } from "@dys/ui/enlace";
import { Link } from "react-router";
import type { Me } from "../../shared/me";
import { rutaDePendiente } from "./destinos";
import { type Pendiente, pendientesDe } from "./lista";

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

/** What will be on a page, by section. */
export function Pendientes({ ruta, rol }: { ruta: string; rol: Me["rol"] }) {
  const grupos = new Map<string, Pendiente[]>();
  for (const p of pendientesDe(ruta, rol)) grupos.set(p.grupo, [...(grupos.get(p.grupo) ?? []), p]);
  return [...grupos].map(([grupo, pendientes], i) => (
    <section className="pane" key={grupo} aria-labelledby={`grupo-${i}`}>
      <div className="pane-head">
        <h2 id={`grupo-${i}`}>{grupo}</h2>
      </div>
      <div className="pane-body pendientes">
        {pendientes.map((pendiente) => (
          <Accion key={pendiente.clave} {...pendiente} />
        ))}
      </div>
    </section>
  ));
}
