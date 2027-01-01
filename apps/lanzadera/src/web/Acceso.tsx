import { useMutation } from "@tanstack/react-query";
import { type FormEvent, useEffect, useState } from "react";
import { CONTRASENA_MAX, CONTRASENA_MIN } from "../shared/personas";
import { ApiError, usarEnlaceAcceso } from "./api";
import { Icon } from "./Icon";

/** El token viaja solo en el fragmento de la dirección: no llega al servidor ni a ningún registro. */
const tokenDeLaDireccion = () => window.location.hash.replace(/^#/, "");

/** Página pública del enlace de un solo uso: la persona elige su contraseña y pasa al inicio de sesión. */
export function Acceso() {
  const [token] = useState(tokenDeLaDireccion);
  const [password, setPassword] = useState("");
  const [repetida, setRepetida] = useState("");
  const [intentado, setIntentado] = useState(false);

  // Una vez leído, el token sale de la barra de direcciones y del historial.
  useEffect(() => {
    if (window.location.hash) {
      window.history.replaceState(null, "", window.location.pathname + window.location.search);
    }
  }, []);

  const fijar = useMutation({ mutationFn: () => usarEnlaceAcceso(token, password) });

  const largo = password.length >= CONTRASENA_MIN && password.length <= CONTRASENA_MAX;
  const valida = largo && password.trim().length > 0 && password === repetida;

  function enviar(e: FormEvent) {
    e.preventDefault();
    setIntentado(true);
    if (valida) fijar.mutate();
  }

  if (fijar.isSuccess) {
    return (
      <main className="login">
        <div className="card login-card">
          <h1>Contraseña guardada</h1>
          <p className="note">
            <Icon nombre="check" />
            <span>Ya puede iniciar sesión con su correo y la contraseña que ha elegido.</span>
          </p>
          <a className="btn pri" href="/">
            Ir al inicio de sesión
          </a>
        </div>
      </main>
    );
  }

  if (!token) {
    return (
      <main className="login">
        <div className="card login-card">
          <h1>Enlace no válido</h1>
          <p className="degbox" role="alert">
            <Icon nombre="alert" />
            <span>Falta el enlace de acceso. Solicite uno nuevo a su administrador.</span>
          </p>
          <a className="btn" href="/">
            Ir al inicio de sesión
          </a>
        </div>
      </main>
    );
  }

  return (
    <main className="login">
      <form className="card login-card" onSubmit={enviar} noValidate>
        <div className="brand login-brand">
          <span className="logo">
            <Icon nombre="grid" />
          </span>
          <span>
            Lanzadera<small>· Defensa y Seguridad</small>
          </span>
        </div>
        <h1>Elija su contraseña</h1>
        <p className="hint">
          Este enlace solo sirve una vez y es para la contraseña de la Lanzadera web: la de la
          Lanzadera de Access no cambia. La contraseña lleva entre {CONTRASENA_MIN} y{" "}
          {CONTRASENA_MAX} caracteres. Evite palabras comunes, secuencias, repeticiones, su correo y
          el nombre de la aplicación.
        </p>
        <div className="fld">
          <label htmlFor="acceso-password">Contraseña nueva</label>
          <input
            id="acceso-password"
            type="password"
            autoComplete="new-password"
            required
            aria-invalid={intentado && !largo}
            aria-describedby="acceso-password-error"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
          <p className="err" id="acceso-password-error" hidden={!(intentado && !valida && !largo)}>
            La contraseña debe tener entre {CONTRASENA_MIN} y {CONTRASENA_MAX} caracteres.
          </p>
        </div>
        <div className="fld">
          <label htmlFor="acceso-repetida">Repita la contraseña</label>
          <input
            id="acceso-repetida"
            type="password"
            autoComplete="new-password"
            required
            aria-invalid={intentado && password !== repetida}
            aria-describedby="acceso-repetida-error"
            value={repetida}
            onChange={(e) => setRepetida(e.target.value)}
          />
          <p
            className="err"
            id="acceso-repetida-error"
            hidden={!(intentado && password !== repetida)}
          >
            Las dos contraseñas no coinciden.
          </p>
        </div>
        {fijar.isError && (
          <p className="err" role="alert">
            {fijar.error instanceof ApiError
              ? fijar.error.message
              : "No se ha podido guardar la contraseña. Inténtelo de nuevo."}
          </p>
        )}
        <button className="btn pri" type="submit" disabled={fijar.isPending}>
          {fijar.isPending ? "Guardando…" : "Guardar contraseña"}
        </button>
      </form>
    </main>
  );
}
