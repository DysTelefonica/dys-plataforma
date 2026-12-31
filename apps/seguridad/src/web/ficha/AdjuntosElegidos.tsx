import { useCallback, useEffect, useState } from "react";
import { useBlocker } from "react-router";
import { MAX_BYTES_ADJUNTO, sanearNombreLocalAdjunto } from "../../shared/fase3";
import type { AdjuntoFicha } from "../../shared/ficha";
import { ErrorApi, subirAdjunto } from "../api";

export const ESTADOS = {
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
};

export const MAX_MB = Math.round(MAX_BYTES_ADJUNTO / (1024 * 1024));
let ultimaClave = 0;

/** Why each file cannot be uploaded, by its key. It depends on the rest: removing one may make another valid. */
function rechazar(
  elegidos: readonly Elegido[],
  existentes: readonly AdjuntoFicha[],
): Map<number, string> {
  const enRegistro = new Set(existentes.map((a) => a.nombreLocal?.trim().toLowerCase()));
  const vistos = new Set<string>();
  const rechazos = new Map<number, string>();
  for (const { clave, archivo, estado } of elegidos) {
    const saneado = sanearNombreLocalAdjunto(archivo.name);
    const nombre = saneado.ok ? saneado.nombre.toLowerCase() : "";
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
export function useAdjuntosElegidos(existentes: readonly AdjuntoFicha[]) {
  const [elegidos, setElegidos] = useState<readonly Elegido[]>([]);
  const rechazos = rechazar(elegidos, existentes);
  const pendientes = elegidos.filter((e) => e.estado !== "subido" && !rechazos.has(e.clave));

  const anadir = (archivos: FileList | null) => {
    const nuevos = [...(archivos ?? [])].map(
      (archivo): Elegido => ({ clave: ++ultimaClave, archivo, estado: "espera" }),
    );
    setElegidos((prev) => [...prev, ...nuevos]);
  };
  const quitar = (clave: number) => setElegidos((prev) => prev.filter((e) => e.clave !== clave));
  const vaciar = useCallback(() => setElegidos([]), []);

  /** Uploads what is not uploaded yet. It never throws: a failure does not stop the rest, and is counted at the end. */
  const subir = async (idTipo: number, idRegistro: number, confirmado: boolean) => {
    const marcar = (clave: number, estado: Elegido["estado"], motivo?: string) =>
      setElegidos((prev) => prev.map((e) => (e.clave === clave ? { ...e, estado, motivo } : e)));
    let subidos = elegidos.filter((e) => e.estado === "subido").length;
    let fallidos = rechazos.size;
    for (const { clave, archivo } of pendientes) {
      marcar(clave, "subiendo");
      try {
        await subirAdjunto(idTipo, idRegistro, archivo, confirmado);
        subidos += 1;
        marcar(clave, "subido");
      } catch (error) {
        const motivo =
          error instanceof ErrorApi
            ? (error.texto ?? "No se ha podido subir el documento adjunto. Inténtelo de nuevo.")
            : "Se ha perdido la conexión y no se sabe si el archivo ha llegado. Compruébelo en «Documentos adjuntos».";
        fallidos += 1;
        marcar(clave, "fallido", motivo);
      }
    }
    return { subidos, fallidos };
  };

  return { elegidos, rechazos, pendientes, anadir, quitar, vaciar, subir };
}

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
