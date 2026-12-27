import { useId, useLayoutEffect, useRef } from "react";

type Props = {
  titulo: string;
  texto: string;
  si: string;
  no: string;
  onSi: () => void;
  /** También con Esc. */
  onNo: () => void;
};

/** Una pregunta antes de perder algo. Empieza en la respuesta que no pierde nada, y el foco vuelve a donde estaba. */
export function Dialogo({ titulo, texto, si, no, onSi, onNo }: Props) {
  const dialogo = useRef<HTMLDialogElement>(null);
  const boton = useRef<HTMLButtonElement>(null);
  const id = useId();
  // Se cierra antes de que React lo quite de la página: después ya no devolvería el foco.
  useLayoutEffect(() => {
    const abierto = dialogo.current;
    abierto?.showModal();
    boton.current?.focus();
    return () => abierto?.close();
  }, []);
  return (
    <dialog
      ref={dialogo}
      aria-labelledby={`${id}-titulo`}
      aria-describedby={`${id}-texto`}
      // Llega más tarde: si se ha vuelto a abrir (React monta dos veces en desarrollo), no cuenta.
      onClose={(e) => !e.currentTarget.open && onNo()}
    >
      <div className="dh">
        <h2 id={`${id}-titulo`}>{titulo}</h2>
      </div>
      <p className="db" id={`${id}-texto`}>
        {texto}
      </p>
      <div className="dfoot">
        <button type="button" className="btn pri" onClick={onSi}>
          {si}
        </button>
        <button type="button" className="btn" ref={boton} onClick={onNo}>
          {no}
        </button>
      </div>
    </dialog>
  );
}
