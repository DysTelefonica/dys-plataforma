import { type ReactNode, useEffect, useId, useRef } from "react";
import { Icon, type NombreIcono } from "./Icon";

type Props = {
  titulo: string;
  descripcion?: string;
  icono: NombreIcono;
  /** Se llama al cerrar con Esc o con la cruz. */
  onCerrar: () => void;
  children: ReactNode;
};

/** Diálogo modal nativo: el montaje lo abre, el foco queda dentro y Esc lo cierra. */
export function Dialogo({ titulo, descripcion, icono, onCerrar, children }: Props) {
  const ref = useRef<HTMLDialogElement>(null);
  const tituloId = useId();
  const descripcionId = useId();

  useEffect(() => {
    const dialogo = ref.current;
    if (!dialogo || dialogo.open) return;
    // Quien abre el diálogo: al cerrarlo, también con sus botones, el foco vuelve ahí y no se pierde.
    const anterior = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    dialogo.showModal();
    // Al abrirse, el navegador enfoca la cruz, que va primero: si hay algo que escribir, se empieza por ahí.
    dialogo
      .querySelector<HTMLElement>('input:not([type="radio"], [type="checkbox"]), textarea')
      ?.focus();
    return () => {
      if (anterior?.isConnected) anterior.focus();
    };
  }, []);

  return (
    <dialog
      ref={ref}
      className="mid"
      aria-labelledby={tituloId}
      aria-describedby={descripcion ? descripcionId : undefined}
      onClose={(e) => {
        // React propaga también el cierre de un diálogo abierto dentro de este: solo cuenta el propio.
        if (e.target === e.currentTarget) onCerrar();
      }}
    >
      <div className="dh">
        <Icon nombre={icono} tam="lg" />
        <div>
          <h2 id={tituloId}>{titulo}</h2>
          {descripcion && <p id={descripcionId}>{descripcion}</p>}
        </div>
        <button className="iconbtn x" type="button" onClick={onCerrar} aria-label="Cerrar">
          <Icon nombre="x" />
        </button>
      </div>
      {children}
    </dialog>
  );
}
