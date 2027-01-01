import { useMutation, useQueryClient } from "@tanstack/react-query";
import { type ChangeEvent, type DragEvent, useEffect, useId, useState } from "react";
import type { AdjuntoFicha } from "../../shared/ficha";
import type { Me } from "../../shared/me";
import { Icon } from "../Icon";
import { ESTADOS, MAX_MB, RetenerSubida, useAdjuntosElegidos } from "./AdjuntosElegidos";

type Props = {
  abierto: boolean;
  idTipo: number;
  idRegistro: number;
  adjuntosExistentes: readonly AdjuntoFicha[];
  me: Me;
  onCerrar: () => void;
  onExito: (mensaje: string) => void;
};

function formatearTamano(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1).replace(".", ",")} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2).replace(".", ",")} MB`;
}

/** Accessible attachment upload modal with drag-and-drop dropzone and native file input. */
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
  const idInput = useId();
  const { elegidos, rechazos, pendientes, anadir, quitar, vaciar, subir } =
    useAdjuntosElegidos(adjuntosExistentes);
  const [arrastrando, setArrastrando] = useState(false);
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
      if (fallidos > 0) return;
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
      setArrastrando(false);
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

  const alCambiarInput = (evento: ChangeEvent<HTMLInputElement>) => {
    anadir(evento.target.files);
    // Reset input value so picking the same file again after clearing fires onChange.
    evento.target.value = "";
  };

  const alArrastrarSobre = (evento: DragEvent<HTMLLabelElement>) => {
    evento.preventDefault();
    if (!mutacion.isPending) setArrastrando(true);
  };

  const alSalirArrastre = (evento: DragEvent<HTMLLabelElement>) => {
    if (evento.currentTarget.contains(evento.relatedTarget as Node | null)) return;
    setArrastrando(false);
  };

  const alSoltar = (evento: DragEvent<HTMLLabelElement>) => {
    evento.preventDefault();
    setArrastrando(false);
    if (!mutacion.isPending) anadir(evento.dataTransfer.files);
  };

  let textoSubir = "Subir adjunto";
  if (isPending) textoSubir = "Subiendo…";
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
            <p className="intro">
              Registro #{idRegistro} · Tamaño máximo: {MAX_MB} MB.
            </p>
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
          <input
            id={idInput}
            type="file"
            multiple
            className="sr-only"
            onChange={alCambiarInput}
            disabled={mutacion.isPending}
          />
          <label
            htmlFor={idInput}
            className={arrastrando ? "zona-soltar activa" : "zona-soltar"}
            onDragOver={alArrastrarSobre}
            onDragLeave={alSalirArrastre}
            onDrop={alSoltar}
          >
            <Icon nombre="upload" tam="lg" />
            <span className="zona-soltar-texto">
              Arrastre archivos aquí o selecciónelos desde su equipo.
            </span>
            <span className="btn btn-compacto">
              <Icon nombre="paperclip" tam="sm" />
              <span>Seleccionar archivos</span>
            </span>
          </label>

          <ul className="ficha-lista" aria-live="polite" aria-label="Archivos elegidos">
            {elegidos.map(({ clave, archivo, estado, motivo }) => {
              const error = rechazos.get(clave) ?? motivo;
              return (
                <li key={clave} className="archivo-seleccionado">
                  <div className="archivo-seleccionado-datos" aria-atomic="true">
                    <Icon nombre="file" tam="sm" />
                    <div>
                      <p className="archivo-seleccionado-nombre">{archivo.name}</p>
                      <p className="item-meta">
                        {formatearTamano(archivo.size)} · {ESTADOS[error ? "fallido" : estado]}
                      </p>
                      {error && <p className="campo-error">{error}</p>}
                    </div>
                  </div>
                  {estado !== "subido" && (
                    <button
                      type="button"
                      className="btn-icono-sutil"
                      onClick={() => quitar(clave)}
                      disabled={isPending}
                      aria-label={`Quitar ${archivo.name}`}
                    >
                      <Icon nombre="x" tam="sm" />
                    </button>
                  )}
                </li>
              );
            })}
          </ul>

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
