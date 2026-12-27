import { type ReactNode, useId, useLayoutEffect, useRef } from "react";

type Props = {
  titulo: string;
  texto: ReactNode;
  /** Sin él, solo informa. */
  si?: string;
  no: string;
  onSi?: () => void;
  /** También con Esc. */
  onNo: () => void;
  /** Lo que hace `si` no se puede deshacer. */
  peligro?: boolean;
  /** Se está haciendo: ni se repite ni se cierra. */
  ocupado?: boolean;
  /** `si` todavía no se puede pulsar. */
  espera?: boolean;
  /** Por qué no se puede pulsar `si`. */
  impedido?: string | false;
  /** Lo que ha pasado al intentarlo. */
  children?: ReactNode;
};

/** Una pregunta antes de perder algo. Empieza en la respuesta que no pierde nada, y el foco vuelve a donde estaba. */
export function Dialogo({
  titulo,
  texto,
  si,
  no,
  onSi,
  onNo,
  peligro,
  ocupado,
  espera,
  impedido,
  children,
}: Props) {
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
      onClose={(e) => {
        if (e.currentTarget.open) return;
        if (ocupado) e.currentTarget.showModal();
        else onNo();
      }}
      onCancel={(e) => ocupado && e.preventDefault()}
    >
      <div className="dh">
        <h2 id={`${id}-titulo`}>{titulo}</h2>
      </div>
      <div className="db alta">
        <p id={`${id}-texto`}>{texto}</p>
        {children}
        {impedido && (
          <p className="sub" id={`${id}-impedido`}>
            {impedido}
          </p>
        )}
      </div>
      <div className="dfoot">
        {si && (
          <button
            type="button"
            className={impedido ? "btn" : peligro ? "btn pri dng" : "btn pri"}
            disabled={ocupado || espera}
            aria-disabled={impedido ? true : undefined}
            aria-describedby={impedido ? `${id}-impedido` : undefined}
            onClick={() => !impedido && onSi?.()}
          >
            {si}
          </button>
        )}
        <button
          type="button"
          className={si ? "btn" : "btn pri"}
          ref={boton}
          disabled={ocupado}
          onClick={onNo}
        >
          {no}
        </button>
      </div>
    </dialog>
  );
}
