import { type HTMLAttributes, useLayoutEffect, useRef } from "react";

const CONTROLES = ["a[href]", "button", "input", "select", "textarea"]
  .map((control) => `${control}:not(:disabled)`)
  .join();

/**
 * Backdrop of every dialog of the application. The keyboard focus enters on opening, goes round inside with Tab
 * and Shift+Tab, and goes back on closing to where it was.
 */
export function FondoModal(props: HTMLAttributes<HTMLDivElement>) {
  const referencia = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    const fondo = referencia.current;
    if (!fondo) return;
    const anterior = document.activeElement;
    fondo.focus({ preventScroll: true });

    // In the document: when the control that had the focus is disabled, no element of the dialog has it.
    const alTabular = (evento: KeyboardEvent) => {
      if (evento.key !== "Tab") return;
      // Only the top one, which may be the native dialog of a question.
      if ([...document.querySelectorAll(".modal-fondo, dialog:modal")].at(-1) !== fondo) return;
      const controles = [...fondo.querySelectorAll<HTMLElement>(CONTROLES)];
      const [primero, ultimo] = [controles[0], controles.at(-1)];
      const activo = document.activeElement;
      const sigueDentro =
        activo !== fondo &&
        fondo.contains(activo) &&
        !activo?.matches(":disabled") &&
        activo !== (evento.shiftKey ? primero : ultimo);
      if (sigueDentro) return;
      evento.preventDefault();
      ((evento.shiftKey ? ultimo : primero) ?? fondo).focus();
    };
    document.addEventListener("keydown", alTabular);
    return () => {
      document.removeEventListener("keydown", alTabular);
      // An open question inside would keep the focus from leaving.
      fondo.querySelector<HTMLDialogElement>("dialog:modal")?.close();
      // What opened it may be gone, as the button of what has just been removed: then, the content of the page.
      const sigue = anterior !== document.body && anterior?.isConnected;
      const vuelta = sigue ? anterior : document.getElementById("main");
      if (vuelta instanceof HTMLElement) vuelta.focus({ preventScroll: true });
    };
  }, []);

  return (
    <div
      {...props}
      ref={referencia}
      className="modal-fondo"
      role="dialog"
      aria-modal="true"
      tabIndex={-1}
    />
  );
}
