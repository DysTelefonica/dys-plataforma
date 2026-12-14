import { type FormEvent, type ReactNode, useId, useState } from "react";
import { MOTIVO_MIN } from "../shared/suplantacion";

type Props = {
  etiqueta?: string;
  ayuda: string;
  sugerencias?: string[];
  /** Resto de campos y notas, entre el motivo y los botones. */
  children?: ReactNode;
  etiquetaEnviar: ReactNode;
  enviando: boolean;
  /** Mensaje del servidor si el envío falló. */
  error?: string;
  onEnviar: (motivo: string) => void;
  onCancelar: () => void;
  /** Botón de envío en rojo (modo actuar). */
  peligro?: boolean;
};

/** Formulario de un motivo obligatorio (≥ 10 caracteres), compartido por «Ver como» y «Actuar como». */
export function FormularioMotivo({
  etiqueta = "Motivo",
  ayuda,
  sugerencias,
  children,
  etiquetaEnviar,
  enviando,
  error,
  onEnviar,
  onCancelar,
  peligro,
}: Props) {
  const [motivo, setMotivo] = useState("");
  const [intentado, setIntentado] = useState(false);
  const id = useId();
  const invalido = motivo.trim().length < MOTIVO_MIN;

  function enviar(e: FormEvent) {
    e.preventDefault();
    setIntentado(true);
    if (!invalido) onEnviar(motivo.trim());
  }

  return (
    <form onSubmit={enviar} noValidate>
      <div className="db">
        <div className="fld">
          <label htmlFor={`${id}-m`}>
            {etiqueta}{" "}
            <span className="req-m" aria-hidden="true">
              *
            </span>
            <span className="sr">(obligatorio)</span>
          </label>
          <textarea
            id={`${id}-m`}
            value={motivo}
            onChange={(e) => setMotivo(e.target.value)}
            required
            // biome-ignore lint/a11y/noAutofocus: el diálogo se abre para escribir el motivo
            autoFocus
            aria-invalid={intentado && invalido}
            aria-describedby={`${id}-h ${id}-e`}
            placeholder="Qué ha comunicado la persona o qué quieres comprobar"
          />
          <p className="hint" id={`${id}-h`}>
            {ayuda}
          </p>
          <p className="err" id={`${id}-e`} hidden={!(intentado && invalido)}>
            Indica el motivo (al menos {MOTIVO_MIN} caracteres) para poder empezar la sesión.
          </p>
          {sugerencias && (
            <fieldset className="sugg">
              <legend className="sr">Motivos frecuentes</legend>
              {sugerencias.map((s) => (
                <button key={s} type="button" className="chipb" onClick={() => setMotivo(s)}>
                  {s}
                </button>
              ))}
            </fieldset>
          )}
        </div>
        {children}
        {error && (
          <p className="err" role="alert">
            {error}
          </p>
        )}
      </div>
      <div className="dfoot">
        <button className="btn" type="button" onClick={onCancelar}>
          Cancelar
        </button>
        <button
          className={peligro ? "btn pri dng" : "btn pri"}
          type="submit"
          disabled={enviando}
          aria-busy={enviando}
        >
          {etiquetaEnviar}
        </button>
      </div>
    </form>
  );
}
