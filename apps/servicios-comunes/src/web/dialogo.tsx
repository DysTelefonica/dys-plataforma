import { type ReactNode, useEffect, useRef } from "react";

type Props = {
  /** Id del título (`h2`/`h1`): etiqueta el diálogo y recibe el foco al abrirse. */
  idTitulo: string;
  clase?: string;
  /** Se llama al cerrarse por el usuario (Esc). Quien lo monta lo desmonta al cerrar por código. */
  onCerrar: () => void;
  children: ReactNode;
};

/**
 * Diálogo modal nativo: el foco entra en el título, el tabulador no sale, Esc cierra y el foco
 * vuelve al control que lo abrió. Se monta al abrir y se desmonta al cerrar.
 */
export function Dialogo({ idTitulo, clase, onCerrar, children }: Props) {
  const ref = useRef<HTMLDialogElement>(null);
  const alCerrar = useRef(onCerrar);
  alCerrar.current = onCerrar;

  useEffect(() => {
    const dialogo = ref.current;
    if (!dialogo) return;
    const previo = document.activeElement;
    // `close` llega de forma asíncrona: si el diálogo se ha vuelto a abrir (React monta dos veces en desarrollo), no cuenta.
    const cerrado = () => {
      if (!dialogo.open) alCerrar.current();
    };
    dialogo.addEventListener("close", cerrado);
    if (!dialogo.open) dialogo.showModal();
    dialogo.querySelector<HTMLElement>(`#${idTitulo}`)?.focus();
    return () => {
      dialogo.removeEventListener("close", cerrado);
      if (dialogo.open) dialogo.close();
      if (previo instanceof HTMLElement && previo.isConnected) previo.focus();
    };
  }, [idTitulo]);

  return (
    <dialog ref={ref} className={clase} aria-labelledby={idTitulo}>
      {children}
    </dialog>
  );
}
