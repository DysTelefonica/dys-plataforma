import { BotonProximamente } from "@dys/ui/BotonProximamente";
import { type Contexto, pendientesDe } from "./lista";

/** The pending actions of one place of a screen, with its name. Nothing if there is none. */
export function Pendientes({ etiqueta, ...contexto }: Contexto & { etiqueta: string }) {
  const pendientes = pendientesDe(contexto);
  if (pendientes.length === 0) return null;
  return (
    // biome-ignore lint/a11y/useSemanticElements: a fieldset is for the controls of a form.
    <div className="pendientes" role="group" aria-label={etiqueta}>
      {pendientes.map((pendiente) => (
        <BotonProximamente key={pendiente.clave} {...pendiente} />
      ))}
    </div>
  );
}
