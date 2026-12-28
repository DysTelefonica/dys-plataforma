import { useEffect, useRef, useState } from "react";
import type { DetalleTarea } from "../shared/tablero";
import { CANCELADA, useContexto } from "./contexto";
import { ErrorApi, mensajeDe } from "./errores";

/**
 * Una escritura que devuelve el detalle de la tarea: solo corre una vez a la vez (un doble clic no
 * la repite), pide confirmación en una suplantación de «actuar» y deja el error a la vista.
 */
export function useAccion() {
  const { escribir, aplicarDetalle } = useContexto();
  const [enviando, setEnviando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const ocupada = useRef(false);

  async function ejecutar<T extends DetalleTarea>(
    descripcion: string,
    accion: (opciones: { confirmarActuar?: boolean }) => Promise<T>,
    /** Otra persona se ha adelantado (409): recibe el motivo, para refrescar lo que se ve. */
    alConflicto?: (motivo: string) => void,
  ): Promise<T | null> {
    if (ocupada.current) return null;
    ocupada.current = true;
    setEnviando(true);
    setError(null);
    try {
      const r = await escribir(descripcion, accion);
      if (r === CANCELADA) return null;
      aplicarDetalle(r);
      return r;
    } catch (e) {
      setError(mensajeDe(e, true));
      if (e instanceof ErrorApi && e.estado === 409) alConflicto?.(mensajeDe(e, true));
      return null;
    } finally {
      ocupada.current = false;
      setEnviando(false);
    }
  }
  return { enviando, error, setError, ejecutar };
}

/** El motivo de un rechazo, en rojo, anunciado y con el foco: lo escrito en el formulario se conserva. */
export function ErrorFormulario({ mensaje }: { mensaje: string | null }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (mensaje) ref.current?.focus();
  }, [mensaje]);
  if (!mensaje) return null;
  return (
    <div className="note red" role="alert" tabIndex={-1} ref={ref} style={{ marginBottom: 10 }}>
      <span>{mensaje}</span>
    </div>
  );
}

/** Mensaje de un campo, enlazado con `aria-describedby`. */
export const ErrorCampo = ({ id, mensaje }: { id: string; mensaje?: string }) => (
  <p className="err" id={id} role="alert">
    {mensaje}
  </p>
);

/** Lleva el foco al primer campo con error. */
export const enfocar = (id: string) => document.getElementById(id)?.focus();
