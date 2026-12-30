import { useMutation, useQueryClient } from "@tanstack/react-query";
import {
  type ChangeEvent,
  type DragEvent,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from "react";
import { MAX_BYTES_ADJUNTO, sanearNombreLocalAdjunto } from "../../shared/fase3";
import type { AdjuntoFicha } from "../../shared/ficha";
import type { Me } from "../../shared/me";
import { ErrorApi, subirAdjunto } from "../api";
import { Icon } from "../Icon";

type Props = {
  abierto: boolean;
  idTipo: number;
  idRegistro: number;
  adjuntosExistentes: readonly AdjuntoFicha[];
  me: Me;
  onCerrar: () => void;
  onExito: (mensaje: string) => void;
};

const MAX_MB = Math.round(MAX_BYTES_ADJUNTO / (1024 * 1024));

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
  const inputRef = useRef<HTMLInputElement>(null);

  const [archivo, setArchivo] = useState<File | null>(null);
  const [errorLocal, setErrorLocal] = useState<string | null>(null);
  const [arrastrando, setArrastrando] = useState(false);
  const [confirmarActuar, setConfirmarActuar] = useState(false);

  const modoActuar = me.suplantacion?.modo === "actuar";

  const nombresExistentes = useMemo(() => {
    const conjunto = new Set<string>();
    for (const adj of adjuntosExistentes) {
      const nombre = adj.nombreLocal?.trim().toLowerCase();
      if (nombre) conjunto.add(nombre);
    }
    return conjunto;
  }, [adjuntosExistentes]);

  const mutacion = useMutation({
    mutationFn: ({ fichero, confirmado }: { fichero: File; confirmado: boolean }) =>
      subirAdjunto(idTipo, idRegistro, fichero, confirmado),
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["registro-ficha", idTipo, idRegistro] }),
        queryClient.invalidateQueries({ queryKey: ["registro-resumen", idTipo, idRegistro] }),
        queryClient.invalidateQueries({ queryKey: ["registros"] }),
        queryClient.invalidateQueries({ queryKey: ["relaciones"] }),
        queryClient.invalidateQueries({ queryKey: ["relaciones-detalle"] }),
      ]);
      onCerrar();
      onExito("Documento adjunto subido correctamente.");
    },
  });

  const { isPending, reset } = mutacion;

  useEffect(() => {
    if (!abierto) {
      reset();
      setArchivo(null);
      setErrorLocal(null);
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
  }, [abierto, isPending, onCerrar, reset]);

  if (!abierto) return null;

  const seleccionarArchivo = (candidato: File | null) => {
    mutacion.reset();
    if (!candidato) {
      setArchivo(null);
      setErrorLocal(null);
      return;
    }
    if (candidato.size === 0) {
      setArchivo(null);
      setErrorLocal("El archivo seleccionado está vacío.");
      return;
    }
    if (candidato.size > MAX_BYTES_ADJUNTO) {
      setArchivo(null);
      setErrorLocal(`El archivo supera el tamaño máximo permitido de ${MAX_MB} MB.`);
      return;
    }
    const saneado = sanearNombreLocalAdjunto(candidato.name);
    if (!saneado.ok) {
      setArchivo(null);
      setErrorLocal(saneado.error);
      return;
    }
    setErrorLocal(null);
    setArchivo(candidato);
  };

  const alCambiarInput = (evento: ChangeEvent<HTMLInputElement>) => {
    const elegido = evento.target.files?.[0] ?? null;
    seleccionarArchivo(elegido);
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
    if (mutacion.isPending) return;
    const elegido = evento.dataTransfer.files?.[0] ?? null;
    seleccionarArchivo(elegido);
  };

  const nombreSaneado = archivo ? sanearNombreLocalAdjunto(archivo.name) : null;
  const esDuplicado =
    nombreSaneado?.ok === true && nombresExistentes.has(nombreSaneado.nombre.toLowerCase());

  const errorServidorTexto = mutacion.error
    ? mutacion.error instanceof ErrorApi
      ? (mutacion.error.texto ?? "No se ha podido subir el documento adjunto. Inténtelo de nuevo.")
      : "No se ha podido conectar con el servidor. Inténtelo de nuevo."
    : null;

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
          <input
            ref={inputRef}
            id={idInput}
            type="file"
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
              Arrastre un archivo aquí o selecciónelo desde su equipo.
            </span>
            <span className="btn btn-compacto">
              <Icon nombre="paperclip" tam="sm" />
              <span>Seleccionar archivo</span>
            </span>
          </label>

          {archivo && (
            <div className="archivo-seleccionado">
              <div className="archivo-seleccionado-datos">
                <Icon nombre="file" tam="sm" />
                <div>
                  <p className="archivo-seleccionado-nombre">{archivo.name}</p>
                  <p className="item-meta">{formatearTamano(archivo.size)}</p>
                </div>
              </div>
              <button
                type="button"
                className="btn-icono-sutil"
                onClick={() => {
                  seleccionarArchivo(null);
                  if (inputRef.current) inputRef.current.value = "";
                }}
                disabled={mutacion.isPending}
                aria-label="Quitar archivo seleccionado"
              >
                <Icon nombre="x" tam="sm" />
              </button>
            </div>
          )}

          {esDuplicado && !errorServidorTexto && (
            <p className="note amb" role="status">
              Ya existe un archivo adjunto con el mismo nombre en este registro. Si continúa, el
              servidor rechazará la subida para evitar duplicados.
            </p>
          )}

          {errorLocal && (
            <p className="note red" role="alert">
              {errorLocal}
            </p>
          )}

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
                  Confirmo que deseo adjuntar este archivo actuando en nombre de <b>{me.nombre}</b>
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
            className="btn pri btn-compacto"
            disabled={!archivo || mutacion.isPending || (modoActuar && !confirmarActuar)}
            onClick={() => {
              if (!archivo) return;
              mutacion.mutate({ fichero: archivo, confirmado: modoActuar && confirmarActuar });
            }}
          >
            <Icon nombre="upload" tam="sm" />
            <span>{mutacion.isPending ? "Subiendo…" : "Subir adjunto"}</span>
          </button>
        </div>
      </div>
    </div>
  );
}
