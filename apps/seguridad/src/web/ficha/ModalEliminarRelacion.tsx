import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import type { RelacionFicha } from "../../shared/ficha";
import type { Me } from "../../shared/me";
import { ErrorApi, eliminarRelacion } from "../api";
import { textoOrigen } from "../buscador/formato";
import { Icon } from "../Icon";

export type RelacionParaEliminar = {
  idRelacion: number;
  idTipo: number;
  tipoAlias: string;
  idRegistro: number;
  asunto: string | null;
  direccion: RelacionFicha["direccion"];
};

type Props = {
  abierto: boolean;
  idTipoOrigen: number;
  idRegistroOrigen: number;
  relacion: RelacionParaEliminar | null;
  me: Me;
  onCerrar: () => void;
  onExito: (mensaje: string) => void;
};

/** Reusable confirmation modal for removing a bidirectional link between two records. */
export function ModalEliminarRelacion({
  abierto,
  idTipoOrigen,
  idRegistroOrigen,
  relacion,
  me,
  onCerrar,
  onExito,
}: Props) {
  const queryClient = useQueryClient();
  const [confirmarActuar, setConfirmarActuar] = useState(false);

  const modoActuar = me.suplantacion?.modo === "actuar";

  const mutacion = useMutation({
    mutationFn: ({ idRelacion, confirmado }: { idRelacion: number; confirmado: boolean }) =>
      eliminarRelacion(idTipoOrigen, idRegistroOrigen, idRelacion, confirmado),
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["registro-ficha"] }),
        queryClient.invalidateQueries({ queryKey: ["registro-resumen"] }),
        queryClient.invalidateQueries({ queryKey: ["registros"] }),
        queryClient.invalidateQueries({ queryKey: ["relaciones"] }),
        queryClient.invalidateQueries({ queryKey: ["relaciones-detalle"] }),
      ]);
      onCerrar();
      onExito("Relación eliminada correctamente.");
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

  if (!abierto || !relacion) return null;

  const errorServidorTexto = mutacion.error
    ? mutacion.error instanceof ErrorApi
      ? (mutacion.error.texto ?? "No se ha podido eliminar la relación. Inténtelo de nuevo.")
      : "No se ha podido conectar con el servidor. Inténtelo de nuevo."
    : null;

  return (
    <div
      className="modal-fondo"
      role="dialog"
      aria-modal="true"
      aria-labelledby="titulo-eliminar-relacion"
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
            <h2 id="titulo-eliminar-relacion">Quitar relación</h2>
            <p className="intro">Registro #{idRegistroOrigen}</p>
          </div>
          <button
            type="button"
            className="btn-icono"
            onClick={onCerrar}
            disabled={mutacion.isPending}
            aria-label="Cerrar confirmación de eliminación de relación"
          >
            <Icon nombre="x" tam="sm" />
          </button>
        </div>

        <div className="modal-cuerpo-eliminar">
          <div className="resumen-registro-eliminar">
            <span className="etiqueta-grupo">Registro vinculado</span>
            <p className="asunto-eliminar">
              <b>
                {relacion.tipoAlias} · #{relacion.idRegistro}
              </b>{" "}
              · {relacion.asunto || "(Sin asunto)"}
            </p>
            <p className="intro">{textoOrigen(relacion)}</p>
          </div>

          <p className="note amb" role="status">
            Se eliminará únicamente el vínculo entre ambos registros. Los registros y sus documentos
            adjuntos permanecerán intactos.
          </p>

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
                  Confirmo que deseo quitar esta relación actuando en nombre de <b>{me.nombre}</b>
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
              mutacion.mutate({
                idRelacion: relacion.idRelacion,
                confirmado: modoActuar && confirmarActuar,
              })
            }
          >
            <Icon nombre="trash" tam="sm" />
            <span>{mutacion.isPending ? "Quitando…" : "Quitar relación"}</span>
          </button>
        </div>
      </div>
    </div>
  );
}
