import { BotonProximamente } from "@dys/ui/BotonProximamente";
import { type Lugar, pendientesDe } from "./lista";

type Props = { lugar: Lugar; etiqueta: string; idTipo?: number };

/** The pending actions of one place of a screen, with its name. Nothing if there is none. */
export function Pendientes({ lugar, etiqueta, idTipo }: Props) {
  const pendientes = pendientesDe(lugar, idTipo);
  if (pendientes.length === 0) return null;
  return (
    // biome-ignore lint/a11y/useSemanticElements: a fieldset is for the controls of a form.
    <div className="pendientes" role="group" aria-label={etiqueta}>
      {pendientes.map(({ clave, nombre, condicion }) => (
        <BotonProximamente key={clave} clave={clave} nombre={nombre} condicion={condicion} />
      ))}
    </div>
  );
}
