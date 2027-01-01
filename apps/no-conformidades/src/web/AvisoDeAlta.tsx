import { useEffect, useRef, useState } from "react";
import { useLocation } from "react-router";
import type { Me } from "../shared/me";
import { ErrorApi } from "./api";
import { avisarAlCerrar, avisarDelAlta } from "./api-correos";
import type { Base } from "./Detalle";
import { Dialogo } from "./Dialogo";

/** Lo que deja en la dirección un alta: al salir de su ficha se avisa a Calidad. */
export type RecienCreada = { recienCreada?: true };

const FICHA = /^\/(proyecto|nc-auditoria)\/(\d+)(?=\/|$)/;
/** De qué no conformidad es esa dirección: su ficha o una de sus pantallas. */
export function fichaDe(pathname: string): { base: Base; id: number } | undefined {
  const [, cual, id] = FICHA.exec(pathname) ?? [];
  return cual
    ? { base: cual === "proyecto" ? "nc-proyecto" : "nc-auditoria", id: Number(id) }
    : undefined;
}

/**
 * Al salir de la ficha de una no conformidad recién dada de alta se avisa a Calidad por correo; si no tiene acciones, no se
 * manda y se dice (Form_FormNCProyecto.cls:75-83 y Form_FormNCAuditoria.cls:74-82). También al cerrar la página, aunque
 * entonces ya no se puede decir nada.
 */
export function AvisoDeAlta({ me }: { me: Me }) {
  const { pathname, state } = useLocation();
  const pendiente = useRef<{ base: Base; id: number }>(undefined);
  const [mensaje, setMensaje] = useState<string>();
  const aqui = fichaDe(pathname);
  const suya = aqui && `${aqui.base}/${aqui.id}`;
  const recien = (state as RecienCreada | null)?.recienCreada === true;
  // biome-ignore lint/correctness/useExhaustiveDependencies: `aqui` es lo mismo que `suya`, pero cambia en cada pintado.
  useEffect(() => {
    const nc = pendiente.current;
    if (nc && suya !== `${nc.base}/${nc.id}`) {
      pendiente.current = undefined;
      avisarDelAlta(me, nc).then(
        ({ aviso }) => setMensaje(aviso ?? undefined),
        (error) =>
          setMensaje(
            // Sin red antes de enviarlo se sabe que no ha salido; la no conformidad sí está grabada.
            error instanceof ErrorApi && error.estado === 0
              ? "La no conformidad está grabada. No hay conexión y el aviso a Calidad no se ha enviado."
              : (error instanceof ErrorApi && error.texto) ||
                  "La no conformidad está grabada, pero no se sabe si el aviso a Calidad ha quedado en la cola de correo.",
          ),
      );
    }
    if (recien && aqui) pendiente.current = aqui;
  }, [suya, recien, me]);
  useEffect(() => {
    const alCerrar = () => {
      if (pendiente.current) avisarAlCerrar(me, pendiente.current);
      pendiente.current = undefined;
    };
    window.addEventListener("pagehide", alCerrar);
    return () => window.removeEventListener("pagehide", alCerrar);
  }, [me]);
  return (
    mensaje && (
      <Dialogo
        titulo="Aviso a Calidad"
        texto={mensaje}
        no="Entendido"
        onNo={() => setMensaje(undefined)}
      />
    )
  );
}
