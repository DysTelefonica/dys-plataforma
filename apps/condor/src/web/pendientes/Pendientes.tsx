import { BotonProximamente } from "@dys/ui/BotonProximamente";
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

/** The pending actions of one place of a screen, with its name. Nothing if there is none. */
export function Pendientes({ etiqueta, filtro, siguiente, borrador, ...contexto }: Props) {
  const pendientes = pendientesDe(contexto).filter((p) => filtro?.(p) ?? true);
  if (pendientes.length === 0) return null;
  return (
    // biome-ignore lint/a11y/useSemanticElements: a fieldset is for the controls of a form.
    <div className="pendientes" role="group" aria-label={etiqueta}>
      {pendientes.map((p) => (
        <BotonProximamente key={p.clave} {...p} nombre={rotulo(p, siguiente, borrador)} />
      ))}
    </div>
  );
}
