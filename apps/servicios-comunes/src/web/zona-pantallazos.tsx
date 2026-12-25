import { useCallback, useEffect, useId, useRef, useState } from "react";
import { PANTALLAZOS_MAX } from "../shared/tablero";
import { useContexto } from "./contexto";
import { avisoDatosReales, evaluarFichero, formatearTamano, nombreVisible } from "./pantallazos";
import type { Elemento } from "./subidas";

export type Coleccion = {
  elementos: readonly Elemento[];
  errores: readonly string[];
  anuncio: string;
  max: number;
  anadir: (ficheros: readonly File[]) => Promise<void>;
  quitar: (id: string) => void;
  reemplazar: (lista: readonly Elemento[]) => void;
  reiniciar: () => void;
};

/** Los pantallazos preparados en un formulario: se pegan, se arrastran o se eligen, y se pueden quitar antes de enviar. */
export function useColeccion(max: number = PANTALLAZOS_MAX): Coleccion {
  const [elementos, setElementos] = useState<readonly Elemento[]>([]);
  const [errores, setErrores] = useState<readonly string[]>([]);
  const [anuncio, setAnuncio] = useState("");
  const actual = useRef<readonly Elemento[]>([]);
  const orden = useRef(0);
  const fijar = useCallback((lista: readonly Elemento[]) => {
    actual.current = lista;
    setElementos(lista);
  }, []);

  useEffect(
    () => () => {
      for (const e of actual.current) if (e.vista) URL.revokeObjectURL(e.vista);
    },
    [],
  );

  const anadir = useCallback(
    async (ficheros: readonly File[]) => {
      const rechazos: string[] = [];
      let nuevos = 0;
      for (const f of ficheros) {
        const cabecera = new Uint8Array(await f.slice(0, 8).arrayBuffer());
        const r = evaluarFichero(
          { nombre: f.name, bytes: f.size, cabecera },
          actual.current.length,
          max,
        );
        if (!r.ok) {
          rechazos.push(r.mensaje);
          continue;
        }
        fijar([
          ...actual.current,
          {
            id: `p${++orden.current}`,
            nombre: nombreVisible(f.name, r.tipo, orden.current),
            tipo: r.tipo,
            bytes: f.size,
            archivo: f,
            vista: URL.createObjectURL(f),
            estado: "pendiente",
          },
        ]);
        nuevos++;
      }
      setErrores(rechazos);
      const total = actual.current.length;
      setAnuncio(
        `${nuevos} ${nuevos === 1 ? "pantallazo añadido" : "pantallazos añadidos"}. ${total} de ${max}.${
          rechazos.length
            ? ` ${rechazos.length} ${rechazos.length === 1 ? "fichero rechazado" : "ficheros rechazados"}.`
            : ""
        }`,
      );
    },
    [max, fijar],
  );

  const quitar = useCallback(
    (id: string) => {
      const quitado = actual.current.find((e) => e.id === id);
      if (!quitado) return;
      if (quitado.vista) URL.revokeObjectURL(quitado.vista);
      fijar(actual.current.filter((e) => e.id !== id));
      setErrores([]);
      setAnuncio(
        `Pantallazo ${quitado.nombre} quitado. Quedan ${actual.current.length} de ${max}.`,
      );
    },
    [fijar, max],
  );

  const reiniciar = useCallback(() => {
    for (const e of actual.current) if (e.vista) URL.revokeObjectURL(e.vista);
    fijar([]);
    setErrores([]);
    setAnuncio("");
  }, [fijar]);

  return { elementos, errores, anuncio, max, anadir, quitar, reemplazar: fijar, reiniciar };
}

type Props = {
  coleccion: Coleccion;
  titulo: string;
  ayuda?: string;
  grande?: boolean;
  /** Si el aviso de datos reales también cubre los nombres de personas (alta de tarea). */
  conNombres?: boolean;
};

export function ZonaPantallazos({ coleccion, titulo, ayuda, grande, conNombres }: Props) {
  const aviso = avisoDatosReales(useContexto().me.datosReales, conNombres);
  const id = useId();
  const raiz = useRef<HTMLDivElement>(null);
  const entrada = useRef<HTMLInputElement>(null);
  const [encima, setEncima] = useState(false);
  const { anadir, elementos, errores, anuncio, max } = coleccion;

  // Solo se intercepta el pegado si el portapapeles trae imágenes: un texto sigue su curso.
  useEffect(() => {
    const alPegar = (ev: ClipboardEvent) => {
      const imagenes = [...(ev.clipboardData?.files ?? [])].filter((f) =>
        f.type.startsWith("image/"),
      );
      if (imagenes.length === 0 || !raiz.current) return;
      const dialogo = raiz.current.closest("dialog");
      if (dialogo && !(ev.target instanceof Node && dialogo.contains(ev.target))) return;
      ev.preventDefault();
      void anadir(imagenes);
    };
    document.addEventListener("paste", alPegar);
    return () => document.removeEventListener("paste", alPegar);
  }, [anadir]);

  const lista = useRef<HTMLUListElement>(null);
  const quitarYEnfocar = (idElemento: string, posicion: number) => {
    coleccion.quitar(idElemento);
    // El foco pasa al «Quitar» siguiente (o al anterior); si no queda ninguno, a la zona.
    queueMicrotask(() => {
      const botones = lista.current?.querySelectorAll<HTMLElement>("button");
      const destino = botones?.[Math.min(posicion, (botones?.length ?? 0) - 1)];
      (destino ?? entrada.current?.parentElement?.querySelector<HTMLElement>("button"))?.focus();
    });
  };

  return (
    <div className="fld dz" ref={raiz}>
      <span className="lbl" id={`${id}-l`}>
        {titulo}
      </span>
      {/* biome-ignore lint/a11y/useSemanticElements: grupo con nombre; el área de soltar no es un fieldset */}
      <div
        className={`drop${grande ? " big" : ""}${encima ? " over" : ""}`}
        role="group"
        aria-labelledby={`${id}-l`}
        aria-describedby={`${id}-h${aviso ? ` ${id}-a` : ""}`}
        onDragOver={(ev) => {
          ev.preventDefault();
          setEncima(true);
        }}
        onDragLeave={() => setEncima(false)}
        onDrop={(ev) => {
          ev.preventDefault();
          setEncima(false);
          void anadir([...ev.dataTransfer.files]);
        }}
      >
        <svg
          className="ic"
          viewBox="0 0 24 24"
          width={grande ? 40 : 28}
          height={grande ? 40 : 28}
          aria-hidden="true"
          focusable="false"
        >
          <rect
            x="3"
            y="4"
            width="18"
            height="14"
            rx="2"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.8"
          />
          <circle cx="9" cy="9.5" r="1.6" fill="currentColor" />
          <path d="M4 16l5-4 4 3 3-2 4 3" fill="none" stroke="currentColor" strokeWidth="1.8" />
        </svg>
        <div>
          <p className="dz-main">
            <b>Pegue aquí con Ctrl+V</b>
          </p>
          <p className="dz-sub">
            Puede pegar varias capturas seguidas, arrastrarlas hasta aquí o{" "}
            <button type="button" className="btn mini" onClick={() => entrada.current?.click()}>
              Elegir ficheros
            </button>
          </p>
        </div>
        <input
          ref={entrada}
          type="file"
          className="sr"
          accept="image/png,image/jpeg"
          multiple
          tabIndex={-1}
          aria-hidden="true"
          onChange={(ev) => {
            void anadir([...(ev.target.files ?? [])]);
            ev.target.value = "";
          }}
        />
      </div>
      {aviso && (
        <p className="note amb" id={`${id}-a`}>
          <span>
            <b>{aviso}</b>
          </span>
        </p>
      )}
      <p className="hint" id={`${id}-h`}>
        PNG o JPEG, hasta 5 MB cada uno.{" "}
        <b className="num">
          {elementos.length} de {max}
        </b>
        {ayuda ? ` · ${ayuda}` : ""}
      </p>
      <ul className="thumbs dzl" ref={lista} aria-label="Pantallazos preparados para enviar">
        {elementos.map((e, i) => (
          <li key={e.id}>
            <span className="th box">{e.vista && <img src={e.vista} alt="" />}</span>
            <span className="cap">
              {e.nombre} · {formatearTamano(e.bytes)}
            </span>
            {e.estado === "fallido" && <span className="cap err">No se subió: {e.error}</span>}
            {e.estado === "subido" && <span className="cap">Subido</span>}
            {e.estado !== "subido" && (
              <button
                type="button"
                className="btn mini"
                aria-label={`Quitar el pantallazo ${e.nombre}`}
                onClick={() => quitarYEnfocar(e.id, i)}
              >
                Quitar
              </button>
            )}
          </li>
        ))}
      </ul>
      <ul className="dz-err" role="alert">
        {errores.map((m) => (
          <li key={m}>{m}</li>
        ))}
        {elementos.length >= max && <li className="ok">Ha llegado al máximo de {max}.</li>}
      </ul>
      <p className="sr" role="status">
        {anuncio}
      </p>
    </div>
  );
}
