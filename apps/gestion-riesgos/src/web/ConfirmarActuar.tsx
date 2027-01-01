import { type UseMutationOptions, useMutation } from "@tanstack/react-query";
import { useEffect, useLayoutEffect, useRef } from "react";
import { EscrituraCancelada, registrarConfirmacion } from "./api";

/** `useMutation` for writes: declining the «Actuar como» confirmation is not an error. */
export function useEscritura<D, V = void>(opciones: UseMutationOptions<D, Error, V>) {
  const escritura = useMutation({
    ...opciones,
    onError: (error, ...resto) =>
      error instanceof EscrituraCancelada ? undefined : opciones.onError?.(error, ...resto),
  });
  const { error } = escritura;
  // The button that asked is disabled until the write settles: only now can it take the focus back.
  useEffect(() => {
    if (error instanceof EscrituraCancelada && error.origen instanceof HTMLElement) {
      error.origen.focus();
    }
  }, [error]);
  return escritura;
}

/** Asks before each write while `actor` acts as `sujeto`. Esc, or leaving the mode, declines. */
export function ConfirmarActuar({ sujeto, actor }: { sujeto: string; actor: string }) {
  const refDialogo = useRef<HTMLDialogElement>(null);
  const refCancelar = useRef<HTMLButtonElement>(null);

  useLayoutEffect(() => {
    const dialogo = refDialogo.current;
    if (!dialogo) return;
    registrarConfirmacion(
      () =>
        new Promise((resolver) => {
          dialogo.returnValue = "";
          dialogo.addEventListener("close", () => resolver(dialogo.returnValue === "si"), {
            once: true,
          });
          dialogo.showModal();
          refCancelar.current?.focus();
        }),
    );
    return () => {
      registrarConfirmacion(null);
      dialogo.close();
    };
  }, []);

  return (
    <dialog
      ref={refDialogo}
      role="alertdialog"
      aria-labelledby="actuar-titulo"
      aria-describedby="actuar-texto"
    >
      <form method="dialog" className="confirm-box warn">
        <h2 id="actuar-titulo">¿Confirma el cambio como {sujeto}?</h2>
        <p id="actuar-texto">
          Está actuando en nombre de <b>{sujeto}</b>. Quedará registrado que el cambio lo ha hecho{" "}
          <b>{actor}</b>.
        </p>
        <div className="form-actions">
          <button type="submit" value="si" className="btn pri">
            Confirmar
          </button>
          <button type="submit" value="no" className="btn" ref={refCancelar}>
            Cancelar
          </button>
        </div>
      </form>
    </dialog>
  );
}
