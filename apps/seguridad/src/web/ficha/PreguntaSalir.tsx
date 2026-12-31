import { useId, useLayoutEffect, useRef } from "react";

type Props = { onGuardar: () => void; onSalir: () => void; onSeguir: () => void };

/** Asks before losing what has been typed. It starts in the answer that loses nothing, which is also Escape. */
export function PreguntaSalir({ onGuardar, onSalir, onSeguir }: Props) {
  const dialogo = useRef<HTMLDialogElement>(null);
  const seguir = useRef<HTMLButtonElement>(null);
  const id = useId();

  // Closed before React removes it from the page: afterwards it would not give the focus back.
  useLayoutEffect(() => {
    const abierto = dialogo.current;
    abierto?.showModal();
    seguir.current?.focus();
    return () => abierto?.close();
  }, []);

  return (
    <dialog
      ref={dialogo}
      aria-labelledby={`${id}-titulo`}
      aria-describedby={`${id}-texto`}
      // The form below also listens to Escape.
      onKeyDown={(e) => e.stopPropagation()}
      onCancel={(e) => {
        e.preventDefault();
        onSeguir();
      }}
    >
      <div className="dh">
        <h2 id={`${id}-titulo`}>¿Desea guardar los cambios antes de salir?</h2>
      </div>
      <div className="db">
        <p id={`${id}-texto`}>Si sale sin guardar, se pierde lo que ha escrito.</p>
      </div>
      <div className="dfoot">
        <button type="button" className="btn" onClick={onSalir}>
          Salir sin guardar
        </button>
        <button type="button" className="btn" ref={seguir} onClick={onSeguir}>
          Seguir editando
        </button>
        <button type="button" className="btn pri" onClick={onGuardar}>
          Guardar
        </button>
      </div>
    </dialog>
  );
}
