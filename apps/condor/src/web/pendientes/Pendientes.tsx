import { type Contexto, type Pendiente, pendientesDe } from "./lista";

/** A pending control can take the focus, so that it is read, and does nothing. */
export function BotonPendiente({ pendiente }: { pendiente: Pendiente }) {
  return (
    <button
      type="button"
      className="btn sm pendiente"
      aria-disabled="true"
      data-pendiente={pendiente.clave}
    >
      <span>{pendiente.nombre}</span>
      <small className="pd">Próximamente</small>
      {pendiente.condicion && <small>{pendiente.condicion}</small>}
    </button>
  );
}

/** The pending actions of one place of a screen, with its name. Nothing if there is none. */
export function Pendientes({ etiqueta, ...contexto }: Contexto & { etiqueta: string }) {
  const pendientes = pendientesDe(contexto);
  if (pendientes.length === 0) return null;
  return (
    // biome-ignore lint/a11y/useSemanticElements: a fieldset is for the controls of a form.
    <div className="pendientes" role="group" aria-label={etiqueta}>
      {pendientes.map((pendiente) => (
        <BotonPendiente key={pendiente.clave} pendiente={pendiente} />
      ))}
    </div>
  );
}
