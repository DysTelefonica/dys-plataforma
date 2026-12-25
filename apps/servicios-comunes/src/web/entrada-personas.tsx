import { type KeyboardEvent, useId, useRef, useState } from "react";
import type { ResumenTarea } from "../shared/tablero";
import { NOMBRE_PERSONA_MAX, PERSONAS_MAX } from "../shared/tablero";
import { anadirNombres, quitarNombre, sugerencias } from "./personas";

type Props = {
  etiqueta: string;
  ayuda?: string;
  valor: readonly string[];
  onCambio: (lista: string[]) => void;
  /** Nombres ya usados en las tareas cargadas, para sugerirlos. */
  tareas: readonly Pick<ResumenTarea, "solicitantes" | "resolutores">[];
  /** Mensaje de validación del formulario (p. ej. «al menos uno»). */
  error?: string;
  id?: string;
};

/**
 * Varios nombres en un solo campo: se añaden con Intro o coma (o al salir del campo), cada uno
 * se quita con su botón, hasta 10 sin repetir. Las sugerencias salen de los nombres ya usados.
 */
export function EntradaPersonas({ etiqueta, ayuda, valor, onCambio, tareas, error, id }: Props) {
  const propio = useId();
  const base = id ?? propio;
  const campo = useRef<HTMLInputElement>(null);
  const [escrito, setEscrito] = useState("");
  const [avisos, setAvisos] = useState<string[]>([]);
  const [anuncio, setAnuncio] = useState("");

  const anadir = (texto: string) => {
    const r = anadirNombres(valor, texto);
    setAvisos(r.errores);
    if (r.lista.length > valor.length) {
      onCambio(r.lista);
      const nuevos = r.lista.slice(valor.length);
      setAnuncio(`Añadido ${nuevos.join(", ")}. ${r.lista.length} de ${PERSONAS_MAX}.`);
    }
    setEscrito("");
  };

  const alTeclear = (ev: KeyboardEvent<HTMLInputElement>) => {
    if (ev.code === "Enter" && escrito.trim()) {
      ev.preventDefault();
      anadir(escrito);
    }
  };

  const sugeridas = sugerencias(tareas, escrito, valor);
  return (
    // biome-ignore lint/a11y/useSemanticElements: un grupo con nombre; un fieldset descolocaría el formato de .fld
    <div className="fld personas" role="group" aria-labelledby={`${base}-l`}>
      <span className="lbl" id={`${base}-l`}>
        {etiqueta}
      </span>
      <ul className="chips" aria-label={`${etiqueta}: elegidos`}>
        {valor.map((nombre) => (
          <li key={nombre} className="chip">
            <span>{nombre}</span>
            <button
              type="button"
              className="chip-x"
              aria-label={`Quitar a ${nombre}`}
              onClick={() => {
                onCambio(quitarNombre(valor, nombre));
                setAvisos([]);
                setAnuncio(`Quitado ${nombre}. ${valor.length - 1} de ${PERSONAS_MAX}.`);
                campo.current?.focus();
              }}
            >
              ×
            </button>
          </li>
        ))}
        {valor.length === 0 && <li className="sub">Ninguna persona.</li>}
      </ul>
      <div className="chip-add">
        <input
          ref={campo}
          id={`${base}-i`}
          type="text"
          value={escrito}
          maxLength={NOMBRE_PERSONA_MAX * 3}
          list={`${base}-s`}
          autoComplete="off"
          aria-describedby={`${base}-h${error ? ` ${base}-e` : ""}`}
          aria-invalid={error ? true : undefined}
          aria-label={`${etiqueta}: escribir un nombre`}
          onChange={(ev) => {
            const nativo = ev.nativeEvent as InputEvent;
            // Elegir una sugerencia de la lista la añade directamente; una coma cierra el nombre.
            if (nativo.inputType === "insertReplacementText" || ev.target.value.includes(",")) {
              anadir(ev.target.value);
            } else setEscrito(ev.target.value);
          }}
          onKeyDown={alTeclear}
          onBlur={() => escrito.trim() && anadir(escrito)}
        />
        <datalist id={`${base}-s`}>
          {sugeridas.map((n) => (
            <option key={n} value={n} />
          ))}
        </datalist>
        <button
          type="button"
          className="btn mini"
          disabled={!escrito.trim()}
          onClick={() => {
            anadir(escrito);
            campo.current?.focus();
          }}
        >
          Añadir
        </button>
      </div>
      <p className="hint" id={`${base}-h`}>
        {ayuda ?? "Escriba un nombre y pulse Intro o coma para añadirlo."} Hasta {PERSONAS_MAX}, sin
        repetir.{" "}
        <span className="num">
          {valor.length} de {PERSONAS_MAX}
        </span>
      </p>
      {error && (
        <p className="err" id={`${base}-e`} role="alert">
          {error}
        </p>
      )}
      <ul className="dz-err" role="alert">
        {avisos.map((m) => (
          <li key={m}>{m}</li>
        ))}
      </ul>
      <p className="sr" role="status">
        {anuncio}
      </p>
    </div>
  );
}
