import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import type { AdjuntoFicha } from "../../shared/ficha";
import type { Me } from "../../shared/me";
import { Icon } from "../Icon";
import { ListaAdjuntosElegidos, RetenerSubida, useAdjuntosElegidos } from "./AdjuntosElegidos";

type Props = {
  abierto: boolean;
  idTipo: number;
  idRegistro: number;
  adjuntosExistentes: readonly AdjuntoFicha[];
  me: Me;
  onCerrar: () => void;
  onExito: (mensaje: string) => void;
};

/** Accessible modal to upload one or several attachments to a record. */
export function ModalSubirAdjunto({
  abierto,
  idTipo,
  idRegistro,
  adjuntosExistentes,
  me,
  onCerrar,
  onExito,
}: Props) {
  const queryClient = useQueryClient();
  const adjuntos = useAdjuntosElegidos(adjuntosExistentes);
  const { elegidos, pendientes, vaciar, subir } = adjuntos;
  const [confirmarActuar, setConfirmarActuar] = useState(false);

  const modoActuar = me.suplantacion?.modo === "actuar";

  const mutacion = useMutation({
    mutationFn: (confirmado: boolean) => subir(idTipo, idRegistro, confirmado),
    onSuccess: async ({ subidos, fallidos }) => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["registro-ficha", idTipo, idRegistro] }),
        queryClient.invalidateQueries({ queryKey: ["registro-resumen", idTipo, idRegistro] }),
        queryClient.invalidateQueries({ queryKey: ["registros"] }),
        queryClient.invalidateQueries({ queryKey: ["relaciones"] }),
        queryClient.invalidateQueries({ queryKey: ["relaciones-detalle"] }),
      ]);
      if (fallidos.length > 0) return;
      onCerrar();
      onExito(
        subidos === 1
          ? "Documento adjunto subido correctamente."
          : `Se han subido ${subidos} documentos adjuntos.`,
      );
    },
  });

  const { isPending, reset } = mutacion;

  useEffect(() => {
    if (!abierto) {
      reset();
      vaciar();
      setConfirmarActuar(false);
      return;
    }
    const alTecla = (evento: KeyboardEvent) => {
      if (evento.defaultPrevented) return;
      if (evento.key === "Escape" && !isPending) onCerrar();
    };
    window.addEventListener("keydown", alTecla);
    return () => window.removeEventListener("keydown", alTecla);
  }, [abierto, isPending, onCerrar, reset, vaciar]);

  if (!abierto) return null;

  let textoSubir = "Subir adjunto";
  if (isPending) textoSubir = "Subiendo…";
  else if (pendientes.length > 0 && pendientes.every((e) => e.estado === "fallido"))
    textoSubir = "Reintentar";
  else if (pendientes.length > 1) textoSubir = `Subir ${pendientes.length} adjuntos`;

  return (
    <div
      className="modal-fondo"
      role="dialog"
      aria-modal="true"
      aria-labelledby="titulo-subir-adjunto"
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
      <div className="modal-caja modal-adjunto">
        <div className="modal-cabecera">
          <div>
            <h2 id="titulo-subir-adjunto">Subir documento adjunto</h2>
            <p className="intro">Registro #{idRegistro}</p>
          </div>
          <button
            type="button"
            className="btn-icono"
            onClick={onCerrar}
            disabled={mutacion.isPending}
            aria-label="Cerrar ventana de subida de adjunto"
          >
            <Icon nombre="x" tam="sm" />
          </button>
        </div>

        <div className="modal-cuerpo-eliminar">
          {isPending && <RetenerSubida />}
          <ListaAdjuntosElegidos adjuntos={adjuntos} bloqueado={isPending} />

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
                  Confirmo que deseo adjuntar{" "}
                  {elegidos.length > 1 ? "estos archivos" : "este archivo"} actuando en nombre de{" "}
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
            {elegidos.some((e) => e.estado === "subido") ? "Cerrar" : "Cancelar"}
          </button>
          <button
            type="button"
            className="btn pri btn-compacto"
            disabled={pendientes.length === 0 || isPending || (modoActuar && !confirmarActuar)}
            onClick={() => mutacion.mutate(modoActuar && confirmarActuar)}
          >
            <Icon nombre="upload" tam="sm" />
            <span>{textoSubir}</span>
          </button>
        </div>
      </div>
    </div>
  );
}
