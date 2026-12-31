import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { useNavigate } from "react-router";
import { CODIGO_CONFLICTO_DEPENDENCIAS, type RecuentosBaja } from "../../shared/escritura";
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

const esConflicto = (error: unknown): error is ErrorApi =>
  error instanceof ErrorApi &&
  error.estado === 409 &&
  error.codigo === CODIGO_CONFLICTO_DEPENDENCIAS;

/** The answer was lost or is not the application's: the deletion may have been committed. */
const sinRespuestaSegura = (error: unknown): boolean =>
  error instanceof ErrorApi
    ? error.estado >= 500 && (!error.texto || error.estado === 500)
    : error !== null;

const yaNoExiste = (error: unknown): boolean =>
  error instanceof ErrorApi && error.estado === 404 && error.texto !== undefined;

/** Confirms the deletion of a record with the attachments and relations that go with it. */
export function ModalEliminarRegistro({ abierto, ficha, me, onCerrar }: Props) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [confirmarActuar, setConfirmarActuar] = useState(false);
  const [confirmarRecuentos, setConfirmarRecuentos] = useState(false);
  /** The counts of the last 409: they replace those of the record as it was opened. */
  const [recuentosNuevos, setRecuentosNuevos] = useState<RecuentosBaja | null>(null);

  const modoActuar = me.suplantacion?.modo === "actuar";

  const mutacion = useMutation({
    mutationFn: ({ confirmado, ...recuentos }: RecuentosBaja & { confirmado: boolean }) =>
      eliminarRegistro(ficha.idTipo, ficha.id, recuentos, confirmado).then(
        () => "Registro eliminado correctamente.",
        (error) => {
          if (!yaNoExiste(error)) throw error;
          return "El registro ya está eliminado.";
        },
      ),
    onError: (error) => {
      if (!esConflicto(error)) return;
      const { adjuntos = 0, relaciones = 0 } = error.detalles ?? {};
      setRecuentosNuevos({ adjuntos, relaciones });
      // What was confirmed is no longer what would be deleted.
      setConfirmarActuar(false);
      setConfirmarRecuentos(false);
      queryClient.invalidateQueries({ queryKey: ["registro-ficha", ficha.idTipo, ficha.id] });
    },
    onSuccess: async (aviso) => {
      queryClient.removeQueries({ queryKey: ["registro-ficha", ficha.idTipo, ficha.id] });
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["registro-ficha"] }),
        queryClient.invalidateQueries({ queryKey: ["registro-resumen"] }),
        queryClient.invalidateQueries({ queryKey: ["registros"] }),
        queryClient.invalidateQueries({ queryKey: ["relaciones"] }),
        queryClient.invalidateQueries({ queryKey: ["relaciones-detalle"] }),
      ]);
      onCerrar();
      navigate(`/buscador?tipo=${ficha.idTipo}`, {
        state: { aviso },
      });
    },
  });

  const { isPending, reset } = mutacion;

  useEffect(() => {
    if (!abierto) {
      reset();
      setConfirmarActuar(false);
      setConfirmarRecuentos(false);
      setRecuentosNuevos(null);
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
  const { adjuntos, relaciones } = recuentosNuevos ?? {
    adjuntos: ficha.adjuntos.length,
    relaciones: ficha.relaciones.length,
  };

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

          <div className="note red" role="alert">
            {recuentosNuevos && !sinRespuestaSegura(mutacion.error) && (
              <p>
                Los documentos adjuntos o las relaciones no coinciden con los que se mostraban. No
                se ha eliminado nada: revise los recuentos nuevos.
              </p>
            )}
            <p>
              <b>Esta acción es irreversible.</b> El registro #{ficha.id} se eliminará
              permanentemente y no podrá recuperarse.
            </p>
            {adjuntos + relaciones > 0 && (
              <p className="detalle-conflicto-baja">
                {adjuntos + relaciones === 1 ? "Se eliminará" : "Se eliminarán"} también{" "}
                <b>{describirDependencias(adjuntos, relaciones)}</b>.
                {relaciones > 0 && " Los registros relacionados se conservan."}
              </p>
            )}
          </div>

          {mutacion.error && !esConflicto(mutacion.error) && (
            <p className="note red" role="alert">
              {sinRespuestaSegura(mutacion.error)
                ? "No se sabe si el registro se ha eliminado: no ha llegado la respuesta del servidor. Compruebe en el buscador si sigue ahí antes de repetir."
                : (errorApi?.texto ?? "No se ha podido eliminar el registro. Inténtelo de nuevo.")}
            </p>
          )}

          {recuentosNuevos && (
            <div className="confirmacion-actuar">
              <label className="confirmacion-actuar-label">
                <input
                  type="checkbox"
                  checked={confirmarRecuentos}
                  onChange={(e) => setConfirmarRecuentos(e.target.checked)}
                  disabled={mutacion.isPending}
                />
                <span>He revisado los recuentos nuevos</span>
              </label>
            </div>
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
            disabled={
              mutacion.isPending ||
              (modoActuar && !confirmarActuar) ||
              (recuentosNuevos !== null && !confirmarRecuentos)
            }
            onClick={() =>
              mutacion.mutate({ adjuntos, relaciones, confirmado: modoActuar && confirmarActuar })
            }
          >
            <Icon nombre="trash" tam="sm" />
            <span>{mutacion.isPending ? "Eliminando…" : "Eliminar definitivamente"}</span>
          </button>
        </div>
      </div>
    </div>
  );
}
