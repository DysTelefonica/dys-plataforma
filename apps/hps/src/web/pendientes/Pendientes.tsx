import { BotonProximamente } from "@dys/ui/BotonProximamente";
import { EnlaceProximamente } from "@dys/ui/EnlaceProximamente";
import type { Enlace } from "@dys/ui/enlace";
import { Link } from "react-router";
import { rutaDePendiente } from "./destinos";
import { type Contexto, type Pendiente, pendientesDe } from "./lista";

type Bloque = { etiqueta: string; pendientes: readonly Pendiente[] };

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

const Botones = ({ etiqueta, pendientes }: Bloque) => (
  // biome-ignore lint/a11y/useSemanticElements: a fieldset is for the controls of a form.
  <div className="pendientes" role="group" aria-label={etiqueta}>
    {pendientes.map((pendiente) => (
      <Accion key={pendiente.clave} {...pendiente} />
    ))}
  </div>
);

/** The pending actions of one place of a screen, with its name. Nothing if there is none. */
export function Pendientes({ etiqueta, ...contexto }: Contexto & { etiqueta: string }) {
  const pendientes = pendientesDe(contexto);
  return pendientes.length === 0 ? null : <Botones etiqueta={etiqueta} pendientes={pendientes} />;
}

/** The same, under the heading of each block, for a screen that does not exist yet. */
export function Apartados(contexto: Contexto) {
  const apartados = new Map<string, Pendiente[]>();
  for (const pendiente of pendientesDe(contexto)) {
    const grupo = pendiente.grupo ?? "";
    apartados.set(grupo, [...(apartados.get(grupo) ?? []), pendiente]);
  }
  return [...apartados].map(([grupo, pendientes]) => (
    <section className="area" key={grupo}>
      <h2>{grupo}</h2>
      <Botones etiqueta={grupo} pendientes={pendientes} />
    </section>
  ));
}
