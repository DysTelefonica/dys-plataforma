import { BotonProximamente } from "@dys/ui/BotonProximamente";
import type { Me } from "../../shared/me";
import { type Pendiente, pendientesDe } from "./lista";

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
        {pendientes.map(({ clave, nombre, condicion }) => (
          <BotonProximamente key={clave} clave={clave} nombre={nombre} condicion={condicion} />
        ))}
      </div>
    </section>
  ));
}
