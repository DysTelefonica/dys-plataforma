import {
  type DragEvent,
  type MouseEvent,
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
} from "react";
import { useBlocker } from "react-router";
import { MAX_BYTES_ADJUNTO, sanearNombreLocalAdjunto } from "../../shared/fase3";
import type { AdjuntoFicha } from "../../shared/ficha";
import { ErrorApi, subirAdjunto } from "../api";
import { Icon } from "../Icon";

const ESTADOS = {
  espera: "En espera",
  subiendo: "Subiendo…",
  subido: "Subido",
  fallido: "No se ha subido",
};

type Elegido = {
  clave: number;
  archivo: File;
  estado: keyof typeof ESTADOS;
  motivo?: string | undefined;
  /** The connection was lost with it once: it may have arrived. */
  sinRespuesta?: boolean;
};
/** `rechazado`: it did not even pass the checks here, so it was not sent. */
export type ArchivoFallido = { nombre: string; motivo: string; rechazado?: boolean };

const MAX_MB = Math.round(MAX_BYTES_ADJUNTO / (1024 * 1024));
const SIN_EXISTENTES: readonly AdjuntoFicha[] = [];
let ultimaClave = 0;

function formatearTamano(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1).replace(".", ",")} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2).replace(".", ",")} MB`;
}

/** The name the server gives it, to compare with others without capital letters; empty if it is not valid. */
function nombreComparable({ name }: File): string {
  const saneado = sanearNombreLocalAdjunto(name);
  return saneado.ok ? saneado.nombre.toLowerCase() : "";
}

/** Why each file cannot be uploaded, by its key. It depends on the rest: removing one may make another valid. */
function rechazar(
  elegidos: readonly Elegido[],
  enRegistro: ReadonlySet<string | undefined>,
): Map<number, string> {
  const vistos = new Set<string>();
  const rechazos = new Map<number, string>();
  for (const { clave, archivo, estado } of elegidos) {
    const saneado = sanearNombreLocalAdjunto(archivo.name);
    const nombre = nombreComparable(archivo);
    let motivo: string | undefined;
    if (estado === "subido") motivo = undefined;
    else if (archivo.size === 0) motivo = "El archivo está vacío.";
    else if (archivo.size > MAX_BYTES_ADJUNTO)
      motivo = `El archivo supera el tamaño máximo permitido de ${MAX_MB} MB.`;
    else if (!saneado.ok) motivo = saneado.error;
    else if (enRegistro.has(nombre))
      motivo = "Ya existe un archivo adjunto con el mismo nombre en este registro.";
    else if (vistos.has(nombre)) motivo = "Ya ha elegido otro archivo con el mismo nombre.";
    if (motivo) rechazos.set(clave, motivo);
    else vistos.add(nombre);
  }
  return rechazos;
}

/** The files chosen to be attached to a record, and their upload one after another. */
export function useAdjuntosElegidos(existentes: readonly AdjuntoFicha[] = SIN_EXISTENTES) {
  const [lista, setElegidos] = useState<readonly Elegido[]>([]);
  const enRegistro = new Set(existentes.map((a) => a.nombreLocal?.trim().toLowerCase()));
  // Those already there when chosen were rejected, not sent: one that was sent and now appears had arrived.
  const elegidos = lista.map((e): Elegido => {
    const llego = e.estado === "fallido" && e.sinRespuesta;
    return llego && enRegistro.has(nombreComparable(e.archivo))
      ? { ...e, estado: "subido", motivo: undefined }
      : e;
  });
  const rechazos = rechazar(elegidos, enRegistro);
  const pendientes = elegidos.filter((e) => e.estado !== "subido" && !rechazos.has(e.clave));

  const anadir = (archivos: FileList | null) => {
    const nuevos = [...(archivos ?? [])].map((archivo): Elegido => {
      ultimaClave += 1;
      return { clave: ultimaClave, archivo, estado: "espera" };
    });
    setElegidos((prev) => [...prev, ...nuevos]);
  };
  const quitar = (clave: number) => setElegidos((prev) => prev.filter((e) => e.clave !== clave));
  const vaciar = useCallback(() => setElegidos([]), []);

  /** Uploads what is not uploaded yet. It never throws: a failure does not stop the rest, and is told at the end. */
  const subir = async (idTipo: number, idRegistro: number, confirmado: boolean) => {
    const marcar = (clave: number, cambios: Pick<Elegido, "estado"> & Partial<Elegido>) =>
      setElegidos((prev) =>
        prev.map((e) => (e.clave === clave ? { ...e, motivo: undefined, ...cambios } : e)),
      );
    let subidos = elegidos.filter((e) => e.estado === "subido").length;
    const fallidos = elegidos.flatMap(({ clave, archivo }): ArchivoFallido[] => {
      const motivo = rechazos.get(clave);
      return motivo ? [{ nombre: archivo.name, motivo, rechazado: true }] : [];
    });
    for (const { clave, archivo } of pendientes) {
      marcar(clave, { estado: "subiendo" });
      try {
        await subirAdjunto(idTipo, idRegistro, archivo, confirmado);
        subidos += 1;
        marcar(clave, { estado: "subido" });
      } catch (error) {
        const motivo =
          error instanceof ErrorApi
            ? (error.texto ?? "No se ha podido subir el documento adjunto. Inténtelo de nuevo.")
            : "Se ha perdido la conexión y no se sabe si el archivo ha llegado. Compruébelo en «Documentos adjuntos».";
        fallidos.push({ nombre: archivo.name, motivo });
        // An error without text is of the gateway: the server has not answered either.
        const sinRespuesta = !(error instanceof ErrorApi && error.texto);
        marcar(clave, { estado: "fallido", motivo, ...(sinRespuesta && { sinRespuesta }) });
      }
    }
    return { subidos, fallidos };
  };

  return { elegidos, rechazos, pendientes, anadir, quitar, vaciar, subir };
}

export type AdjuntosElegidos = ReturnType<typeof useAdjuntosElegidos>;

/** Only there while uploading: nobody leaves, because what is waiting would be lost. The router admits one at a time. */
export function RetenerSubida() {
  const navegacion = useBlocker(true);
  useEffect(() => {
    if (navegacion.state === "blocked") navegacion.reset();
  }, [navegacion]);
  useEffect(() => {
    const preguntar = (evento: BeforeUnloadEvent) => evento.preventDefault();
    window.addEventListener("beforeunload", preguntar);
    return () => window.removeEventListener("beforeunload", preguntar);
  }, []);
  return null;
}

/** Drop zone, file picker and list of the chosen files with what happens to each one. */
export function ListaAdjuntosElegidos({
  adjuntos: { elegidos, rechazos, anadir, quitar },
  bloqueado,
}: {
  adjuntos: AdjuntosElegidos;
  bloqueado: boolean;
}) {
  const id = useId();
  const entrada = useRef<HTMLInputElement>(null);
  const lista = useRef<HTMLUListElement>(null);
  const [arrastrando, setArrastrando] = useState(false);

  // Dropped beside the zone, the browser would open the file in place of the page.
  useEffect(() => {
    const impedir = (evento: globalThis.DragEvent) => {
      if (evento.dataTransfer?.types.includes("Files")) evento.preventDefault();
    };
    window.addEventListener("dragover", impedir);
    window.addEventListener("drop", impedir);
    return () => {
      window.removeEventListener("dragover", impedir);
      window.removeEventListener("drop", impedir);
    };
  }, []);

  const alSoltar = (evento: DragEvent<HTMLLabelElement>) => {
    evento.preventDefault();
    setArrastrando(false);
    if (!bloqueado) anadir(evento.dataTransfer.files);
  };

  const alQuitar = (evento: MouseEvent<HTMLButtonElement>, clave: number) => {
    // The focus goes to the next file, before its button disappears.
    const botones = [...(lista.current?.querySelectorAll("button") ?? [])];
    const indice = botones.indexOf(evento.currentTarget);
    (botones[indice + 1] ?? botones[indice - 1] ?? entrada.current)?.focus();
    quitar(clave);
  };

  return (
    <div className="adjuntos-elegidos">
      <input
        ref={entrada}
        id={id}
        type="file"
        multiple
        className="sr-only"
        onChange={(evento) => {
          anadir(evento.target.files);
          // So that choosing the same file again after removing it fires onChange.
          evento.target.value = "";
        }}
        disabled={bloqueado}
      />
      <label
        htmlFor={id}
        className={arrastrando ? "zona-soltar activa" : "zona-soltar"}
        onDragOver={(evento) => {
          evento.preventDefault();
          if (!bloqueado) setArrastrando(true);
        }}
        onDragLeave={(evento) => {
          if (!evento.currentTarget.contains(evento.relatedTarget as Node | null))
            setArrastrando(false);
        }}
        onDrop={alSoltar}
      >
        <Icon nombre="upload" tam="lg" />
        <span className="zona-soltar-texto">
          Arrastre archivos aquí o selecciónelos desde su equipo (hasta {MAX_MB} MB cada uno).
        </span>
        <span className="btn btn-compacto">
          <Icon nombre="paperclip" tam="sm" />
          <span>Seleccionar archivos</span>
        </span>
      </label>

      <ul ref={lista} className="ficha-lista" aria-live="polite" aria-label="Archivos elegidos">
        {elegidos.map(({ clave, archivo, estado, motivo }) => {
          const error = rechazos.get(clave) ?? motivo;
          const idError = `${id}-error-${clave}`;
          return (
            <li key={clave} className="archivo-seleccionado">
              <div className="archivo-seleccionado-datos" aria-atomic="true">
                <Icon nombre="file" tam="sm" />
                <div>
                  <p className="archivo-seleccionado-nombre">{archivo.name}</p>
                  <p className="item-meta">
                    {formatearTamano(archivo.size)} · {ESTADOS[error ? "fallido" : estado]}
                  </p>
                  {error && (
                    <p id={idError} className="campo-error">
                      {error}
                    </p>
                  )}
                </div>
              </div>
              {estado !== "subido" && (
                <button
                  type="button"
                  className="btn-icono-sutil"
                  onClick={(evento) => alQuitar(evento, clave)}
                  disabled={bloqueado}
                  aria-label={`Quitar ${archivo.name}`}
                  aria-describedby={error ? idError : undefined}
                >
                  <Icon nombre="x" tam="sm" />
                </button>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}
