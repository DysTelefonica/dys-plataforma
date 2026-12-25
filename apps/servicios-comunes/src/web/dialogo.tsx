import { type ReactNode, useEffect, useRef } from "react";

type Props = {
  /** Id del título (`h2`/`h1`): etiqueta el diálogo y recibe el foco al abrirse. */
  idTitulo: string;
  clase?: string;
  /** Con `false`, Esc no lo cierra (hay una operación en curso). */
  cerrable?: boolean;
  /** Se llama al cerrarse por el usuario (Esc). Quien lo monta lo desmonta al cerrar por código. */
  onCerrar: () => void;
  children: ReactNode;
};

/**
 * Diálogo modal nativo: el foco entra en el título, el tabulador no sale, Esc cierra y el foco
 * vuelve al control que lo abrió. Se monta al abrir y se desmonta al cerrar.
 */
export function Dialogo({ idTitulo, clase, cerrable = true, onCerrar, children }: Props) {
  const ref = useRef<HTMLDialogElement>(null);
  const alCerrar = useRef(onCerrar);
  alCerrar.current = onCerrar;
  const puedeCerrar = useRef(cerrable);
  puedeCerrar.current = cerrable;

  useEffect(() => {
    const dialogo = ref.current;
    if (!dialogo) return;
    const previo = document.activeElement;
    // `close` llega de forma asíncrona: si el diálogo se ha vuelto a abrir (React monta dos veces en desarrollo), no cuenta.
    const cerrado = () => {
      if (dialogo.open) return;
      if (puedeCerrar.current) alCerrar.current();
      // El navegador puede cerrar con un segundo Esc aunque se haya cancelado el primero.
      else dialogo.showModal();
    };
    const cancelar = (ev: Event) => {
      if (!puedeCerrar.current) ev.preventDefault();
    };
    dialogo.addEventListener("cancel", cancelar);
    dialogo.addEventListener("close", cerrado);
    if (!dialogo.open) dialogo.showModal();
    dialogo.querySelector<HTMLElement>(`#${idTitulo}`)?.focus();
    return () => {
      dialogo.removeEventListener("close", cerrado);
      dialogo.removeEventListener("cancel", cancelar);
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
