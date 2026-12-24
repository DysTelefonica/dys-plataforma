import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef } from "react";
import type { Me } from "../shared/auth";
import { fetchMe } from "./api";
import { FormularioAcceso } from "./Login";
import { puedeSeguir } from "./sesion-caducada";

/**
 * Pide volver a entrar encima de la página, sin quitarla: lo que se estuviera escribiendo sigue ahí. El fondo es opaco,
 * para que quien pase no vea lo que quedó en pantalla. Si entra otra persona, se recarga y no queda nada de la anterior.
 */
export function SesionCaducada({ anterior }: { anterior: Me }) {
  const queryClient = useQueryClient();
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialogo = ref.current;
    if (!dialogo) return;
    dialogo.showModal();
    // Una petición que acaba tarde puede abrir otro diálogo, que quedaría encima: este vuelve arriba.
    const vigia = new MutationObserver((cambios) => {
      const otro = cambios.some(
        ({ target }) => target !== dialogo && (target as Element).matches("dialog[open]"),
      );
      if (!otro) return;
      dialogo.close();
      dialogo.showModal();
    });
    vigia.observe(document.body, { subtree: true, attributeFilter: ["open"] });
    return () => vigia.disconnect();
  }, []);

  async function alEntrar() {
    const actual = await fetchMe();
    if (!puedeSeguir(anterior, actual)) return window.location.reload();
    queryClient.setQueryData(["me"], actual);
    // Solo lo que falló sin sesión: volver a pedirlo todo podría pisar un formulario a medias.
    await queryClient.invalidateQueries({ predicate: (q) => q.state.status === "error" });
  }

  return (
    <dialog
      ref={ref}
      className="caducada"
      aria-label="La sesión ha caducado"
      onCancel={(e) => e.preventDefault()}
      // El navegador puede cerrarlo con un segundo Esc aunque se cancele el primero.
      onClose={(e) => {
        if (!e.currentTarget.open) e.currentTarget.showModal();
      }}
    >
      <FormularioAcceso
        titulo="La sesión ha caducado"
        aviso="Vuelva a entrar para seguir donde estaba. No se ha perdido lo que tuviera escrito."
        emailInicial={anterior.suplantacion ? "" : anterior.usuario.email}
        alEntrar={alEntrar}
      />
    </dialog>
  );
}
