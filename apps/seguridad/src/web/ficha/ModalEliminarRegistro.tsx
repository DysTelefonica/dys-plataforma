import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { useNavigate } from "react-router";
import { CODIGO_CONFLICTO_DEPENDENCIAS } from "../../shared/escritura";
import type { FichaRegistro } from "../../shared/ficha";
import type { Me } from "../../shared/me";
import { ErrorApi, eliminarRegistro } from "../api";
import { Icon } from "../Icon";

type Props = {
  abierto: boolean;
  ficha: FichaRegistro;
  me: Me;
  onCerrar: () => void;
};

function describirDependencias(adjuntos: number, relaciones: number): string {
  const partes: string[] = [];
  if (adjuntos > 0) {
    partes.push(adjuntos === 1 ? "1 documento adjunto" : `${adjuntos} documentos adjuntos`);
  }
  if (relaciones > 0) {
    partes.push(relaciones === 1 ? "1 relación" : `${relaciones} relaciones`);
  }
  return partes.join(" y ");
}

/** Safe-delete confirmation modal with client pre-check and HTTP 409 dependency conflict handling. */
export function ModalEliminarRegistro({ abierto, ficha, me, onCerrar }: Props) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [confirmarActuar, setConfirmarActuar] = useState(false);

  const modoActuar = me.suplantacion?.modo === "actuar";

  const mutacion = useMutation({
    mutationFn: (confirmado: boolean) => eliminarRegistro(ficha.idTipo, ficha.id, confirmado),
    onSuccess: async () => {
      queryClient.removeQueries({ queryKey: ["registro-ficha", ficha.idTipo, ficha.id] });
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["registros"] }),
        queryClient.invalidateQueries({ queryKey: ["relaciones"] }),
      ]);
      onCerrar();
      navigate(`/buscador?tipo=${ficha.idTipo}`, {
        state: { aviso: "Registro eliminado correctamente." },
      });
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

  if (!abierto) return null;

  const errorApi = mutacion.error instanceof ErrorApi ? mutacion.error : null;
  const esConflicto409 =
    errorApi?.estado === 409 && errorApi.codigo === CODIGO_CONFLICTO_DEPENDENCIAS;

  const adjuntos = esConflicto409
    ? (errorApi.detalles?.adjuntos ?? ficha.adjuntos.length)
    : ficha.adjuntos.length;
  const relaciones = esConflicto409
    ? (errorApi.detalles?.relaciones ?? ficha.relaciones.length)
    : ficha.relaciones.length;
  const tieneDependencias = adjuntos > 0 || relaciones > 0;

  return (
    <div
      className="modal-fondo"
      role="dialog"
      aria-modal="true"
      aria-labelledby="titulo-eliminar-registro"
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
            <h2 id="titulo-eliminar-registro">Eliminar registro #{ficha.id}</h2>
            <p className="intro">
              {ficha.idTipo} · {ficha.tipoNombre}
            </p>
          </div>
          <button
            type="button"
            className="btn-icono"
            onClick={onCerrar}
            disabled={mutacion.isPending}
            aria-label="Cerrar confirmación de eliminación"
          >
            <Icon nombre="x" tam="sm" />
          </button>
        </div>

        <div className="modal-cuerpo-eliminar">
          <div className="resumen-registro-eliminar">
            <span className="etiqueta-grupo">Registro seleccionado</span>
            <p className="asunto-eliminar">
              <b>#{ficha.id}</b> · {ficha.asunto || "(Sin asunto)"}
            </p>
          </div>

          {tieneDependencias ? (
            <div className="note amb" role="alert">
              <p>
                <b>No se puede eliminar este registro</b> porque tiene{" "}
                {describirDependencias(adjuntos, relaciones)}.
              </p>
              <p className="detalle-conflicto-baja">
                Para evitar elementos huérfanos, retire primero esas dependencias antes de
                eliminarlo (documentos adjuntos: {adjuntos}; relaciones: {relaciones}).
              </p>
            </div>
          ) : (
            <div className="note red" role="alert">
              <b>Esta acción es irreversible.</b> El registro #{ficha.id} se eliminará
              permanentemente y no podrá recuperarse.
            </div>
          )}

          {mutacion.error && !esConflicto409 && (
            <p className="note red" role="alert">
              {errorApi
                ? (errorApi.texto ?? "No se ha podido eliminar el registro. Inténtelo de nuevo.")
                : "No se ha podido conectar con el servidor. Inténtelo de nuevo."}
            </p>
          )}

          {!tieneDependencias && modoActuar && (
            <div className="confirmacion-actuar">
              <label className="confirmacion-actuar-label">
                <input
                  type="checkbox"
                  checked={confirmarActuar}
                  onChange={(e) => setConfirmarActuar(e.target.checked)}
                  disabled={mutacion.isPending}
                />
                <span>
                  Confirmo que deseo eliminar este registro actuando en nombre de <b>{me.nombre}</b>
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
            disabled={tieneDependencias || mutacion.isPending || (modoActuar && !confirmarActuar)}
            onClick={() => mutacion.mutate(modoActuar && confirmarActuar)}
          >
            <Icon nombre="trash" tam="sm" />
            <span>{mutacion.isPending ? "Eliminando…" : "Eliminar definitivamente"}</span>
          </button>
        </div>
      </div>
    </div>
  );
}
