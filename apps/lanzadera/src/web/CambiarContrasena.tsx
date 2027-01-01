import { useMutation, useQueryClient } from "@tanstack/react-query";
import { type FormEvent, useId, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { CONTRASENA_MAX, CONTRASENA_MIN } from "../shared/personas";
import { cambiarContrasena, ResultadoDesconocido } from "./api";
import { Dialogo } from "./Dialogo";
import { Icon } from "./Icon";

function Campo({
  etiqueta,
  valor,
  error,
  nueva = false,
  onCambio,
}: {
  etiqueta: string;
  valor: string;
  /** Qué falla en este campo, si ya se ha intentado enviar. */
  error?: string | false;
  nueva?: boolean;
  onCambio: (valor: string) => void;
}) {
  const id = useId();
  return (
    <div className="fld">
      <label htmlFor={id}>{etiqueta}</label>
      <input
        id={id}
        type="password"
        autoComplete={nueva ? "new-password" : "current-password"}
        required
        maxLength={CONTRASENA_MAX}
        aria-invalid={Boolean(error)}
        aria-describedby={error ? `${id}-error` : undefined}
        value={valor}
        onChange={(e) => onCambio(e.target.value)}
      />
      {error && (
        <p className="err" id={`${id}-error`} role="alert">
          {error}
        </p>
      )}
    </div>
  );
}

/**
 * La contraseña nueva y su repetición, con sus reglas: las comparten cambiarla desde dentro y elegir otra al entrar con
 * la caducada. `revisar` señala lo que falla, lleva el foco al primer campo con error y dice si se puede enviar.
 */
export function useContrasenaNueva(actual: string) {
  const [nueva, setNueva] = useState("");
  const [repetida, setRepetida] = useState("");
  const [intentado, setIntentado] = useState(false);
  const [rechazo, setRechazo] = useState<string>();
  const errorNueva =
    nueva.trim().length === 0 || nueva.length < CONTRASENA_MIN
      ? `La contraseña debe tener entre ${CONTRASENA_MIN} y ${CONTRASENA_MAX} caracteres.`
      : nueva === actual && "La contraseña nueva debe ser distinta de la actual.";
  const errorRepetida = nueva !== repetida && "Las dos contraseñas no coinciden.";
  const enfocarError = (formulario: HTMLFormElement | null) =>
    formulario?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus();

  return {
    nueva,
    intentado,
    revisar(formulario: HTMLFormElement | null): boolean {
      flushSync(() => {
        setRechazo(undefined);
        setIntentado(true);
      });
      enfocarError(formulario);
      return !errorNueva && !errorRepetida;
    },
    /** El servidor no admite la nueva: su mensaje sale en el campo. */
    rechazar(mensaje: string, formulario: HTMLFormElement | null) {
      flushSync(() => setRechazo(mensaje));
      enfocarError(formulario);
    },
    campos: (
      <>
        <Campo
          etiqueta="Contraseña nueva"
          nueva
          valor={nueva}
          error={(intentado && errorNueva) || rechazo}
          onCambio={(valor) => {
            setRechazo(undefined);
            setNueva(valor);
          }}
        />
        <Campo
          etiqueta="Repita la contraseña nueva"
          nueva
          valor={repetida}
          error={intentado && errorRepetida}
          onCambio={setRepetida}
        />
        <p className="hint">
          Entre {CONTRASENA_MIN} y {CONTRASENA_MAX} caracteres. Evite palabras comunes, secuencias,
          repeticiones, su correo y el nombre de la aplicación.
        </p>
      </>
    ),
  };
}

/** Cada persona cambia su contraseña. Esta sesión sigue abierta; el servidor cierra las demás. */
export function CambiarContrasena({ onCerrar }: { onCerrar: () => void }) {
  const [actual, setActual] = useState("");
  const eleccion = useContrasenaNueva(actual);
  const formulario = useRef<HTMLFormElement>(null);
  const queryClient = useQueryClient();
  const cambiar = useMutation({
    mutationFn: () => cambiarContrasena(actual, eleccion.nueva),
    // Los días que le quedan han cambiado en «Mi perfil» y en su ficha.
    onSuccess: () => {
      for (const clave of ["perfil", "ficha"])
        void queryClient.invalidateQueries({ queryKey: [clave] });
    },
  });
  const sinSaber = cambiar.error instanceof ResultadoDesconocido;

  /** Mientras se envía no se cierra: la contraseña podría cambiar sin que la persona lo supiera. */
  function cerrar() {
    if (!cambiar.isPending) return onCerrar();
    // Con Escape el navegador ya lo ha cerrado cuando avisa: se vuelve a abrir, con lo escrito.
    const dialogo = formulario.current?.closest("dialog");
    if (dialogo && !dialogo.open) dialogo.showModal();
  }

  function enviar(e: FormEvent) {
    e.preventDefault();
    if (eleccion.revisar(formulario.current) && actual) cambiar.mutate();
  }

  return (
    <Dialogo icono="lock" titulo="Cambiar contraseña" onCerrar={cerrar}>
      {cambiar.isSuccess || sinSaber ? (
        <>
          <div className="db">
            {sinSaber ? (
              // Sin el formulario: si ya ha cambiado, repetirlo fallaría por la contraseña actual.
              <p className="degbox" role="alert">
                <Icon nombre="alert" />
                <span>
                  No sabemos si la contraseña ha cambiado. La próxima vez, pruebe a entrar con la
                  nueva y, si no funciona, con la anterior.
                </span>
              </p>
            ) : (
              <div className="note" role="status">
                <Icon nombre="check" />
                <div>
                  <b>Contraseña cambiada</b>
                  <br />
                  Es la de la Lanzadera web. La de la Lanzadera de Access no cambia.
                  <br />
                  Sigue dentro en esta ventana. Si tenía la sesión abierta en otro sitio, se ha
                  cerrado.
                </div>
              </div>
            )}
          </div>
          <div className="dfoot">
            <button className="btn pri" type="button" onClick={onCerrar}>
              Cerrar
            </button>
          </div>
        </>
      ) : (
        <form onSubmit={enviar} noValidate ref={formulario}>
          <div className="db">
            <Campo
              etiqueta="Contraseña actual"
              valor={actual}
              error={eleccion.intentado && !actual && "Escriba su contraseña actual."}
              onCambio={setActual}
            />
            {eleccion.campos}
            {cambiar.isError && (
              <p className="err" role="alert">
                {cambiar.error.message}
              </p>
            )}
          </div>
          <div className="dfoot">
            <button className="btn" type="button" onClick={cerrar} disabled={cambiar.isPending}>
              Cancelar
            </button>
            <button
              className="btn pri"
              type="submit"
              disabled={cambiar.isPending}
              aria-busy={cambiar.isPending}
            >
              Cambiar contraseña
            </button>
          </div>
        </form>
      )}
    </Dialogo>
  );
}
