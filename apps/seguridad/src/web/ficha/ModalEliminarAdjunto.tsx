import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import type { AdjuntoFicha } from "../../shared/ficha";
import type { Me } from "../../shared/me";
import { CLAVE_RECUENTO_INALCANZABLES, ErrorApi, eliminarAdjunto } from "../api";
import { FondoModal } from "../FondoModal";
import { Icon } from "../Icon";

type Props = {
  abierto: boolean;
  idTipo: number;
  idRegistro: number;
  adjunto: AdjuntoFicha | null;
  me: Me;
  onCerrar: () => void;
  onExito: (mensaje: string) => void;
};

/** Explicit confirmation modal for removing an attachment from DB and file storage. */
export function ModalEliminarAdjunto({
  abierto,
  idTipo,
  idRegistro,
  adjunto,
  me,
  onCerrar,
  onExito,
}: Props) {
  const queryClient = useQueryClient();
  const [confirmarActuar, setConfirmarActuar] = useState(false);

  const modoActuar = me.suplantacion?.modo === "actuar";

  const mutacion = useMutation({
    mutationFn: ({ idAdjunto, confirmado }: { idAdjunto: number; confirmado: boolean }) =>
      eliminarAdjunto(idTipo, idRegistro, idAdjunto, confirmado),
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["registro-ficha", idTipo, idRegistro] }),
        queryClient.invalidateQueries({ queryKey: ["registro-resumen", idTipo, idRegistro] }),
        queryClient.invalidateQueries({ queryKey: ["registros"] }),
        queryClient.invalidateQueries({ queryKey: ["relaciones"] }),
        queryClient.invalidateQueries({ queryKey: ["relaciones-detalle"] }),
        queryClient.invalidateQueries({ queryKey: CLAVE_RECUENTO_INALCANZABLES }),
      ]);
      onCerrar();
      onExito("Documento adjunto eliminado correctamente.");
    },
  });

  const { isPending, reset } = mutacion;

  useEffect(() => {
    if (!abierto) {
      reset();
      setConfirmarActuar(false);
      return;
    }
    const alTecla = (evento: KeyboardEvent) => {
      if (evento.defaultPrevented) return;
      if (evento.key === "Escape" && !isPending) onCerrar();
    };
    window.addEventListener("keydown", alTecla);
    return () => window.removeEventListener("keydown", alTecla);
  }, [abierto, isPending, onCerrar, reset]);

  if (!abierto || !adjunto) return null;

  const nombreVisible = adjunto.nombreLocal ?? adjunto.nombreAlmacen ?? `Adjunto #${adjunto.id}`;
  const errorServidorTexto = mutacion.error
    ? mutacion.error instanceof ErrorApi
      ? (mutacion.error.texto ??
        "No se ha podido eliminar el documento adjunto. Inténtelo de nuevo.")
      : "No se ha podido conectar con el servidor. Inténtelo de nuevo."
    : null;

  return (
    <FondoModal
      aria-labelledby="titulo-eliminar-adjunto"
      onClick={(e) => {
        if (e.target === e.currentTarget && !mutacion.isPending) onCerrar();
      }}
      onKeyDown={(e) => {
        if (e.key === "Escape" && !mutacion.isPending) {
          e.preventDefault();
          onCerrar();
        }
      }}
    >
      <div className="modal-caja modal-eliminar">
        <div className="modal-cabecera">
          <div>
            <h2 id="titulo-eliminar-adjunto">Quitar documento adjunto</h2>
            <p className="intro">Registro #{idRegistro}</p>
          </div>
          <button
            type="button"
            className="btn-icono"
            onClick={onCerrar}
            disabled={mutacion.isPending}
            aria-label="Cerrar confirmación de eliminación de adjunto"
          >
            <Icon nombre="x" tam="sm" />
          </button>
        </div>

        <div className="modal-cuerpo-eliminar">
          <div className="resumen-registro-eliminar">
            <span className="etiqueta-grupo">Documento seleccionado</span>
            <p className="asunto-eliminar">
              <b>{nombreVisible}</b>
            </p>
            {adjunto.nombreAlmacen && (
              <code className="ficha-codigo-archivo">{adjunto.nombreAlmacen}</code>
            )}
          </div>

          <div className="note red" role="alert">
            <b>Esta acción es irreversible.</b> Se eliminarán permanentemente los metadatos del
            adjunto y el archivo guardado en el almacén.
          </div>

          {errorServidorTexto && (
            <p className="note red" role="alert">
              {errorServidorTexto}
            </p>
          )}

          {modoActuar && (
            <div className="confirmacion-actuar">
              <label className="confirmacion-actuar-label">
                <input
                  type="checkbox"
                  checked={confirmarActuar}
                  onChange={(e) => setConfirmarActuar(e.target.checked)}
                  disabled={mutacion.isPending}
                />
                <span>
                  Confirmo que deseo eliminar este documento adjunto actuando en nombre de{" "}
                  <b>{me.nombre}</b>
                </span>
              </label>
            </div>
          )}
        </div>

        <div className="formulario-pie-acciones">
          <button
            type="button"
            className="btn btn-compacto"
            onClick={onCerrar}
            disabled={mutacion.isPending}
          >
            Cancelar
          </button>
          <button
            type="button"
            className="btn dng btn-compacto"
            disabled={mutacion.isPending || (modoActuar && !confirmarActuar)}
            onClick={() =>
              mutacion.mutate({ idAdjunto: adjunto.id, confirmado: modoActuar && confirmarActuar })
            }
          >
            <Icon nombre="trash" tam="sm" />
            <span>{mutacion.isPending ? "Eliminando…" : "Eliminar adjunto"}</span>
          </button>
        </div>
      </div>
    </FondoModal>
  );
}
