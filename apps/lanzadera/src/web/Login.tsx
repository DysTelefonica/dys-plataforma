import { useMutation, useQueryClient } from "@tanstack/react-query";
import { type FormEvent, useState } from "react";
import { ApiError, iniciarSesion } from "./api";
import { Icon } from "./Icon";
import { rutaDeVuelta } from "./volver";

function mensaje(error: unknown): string {
  if (error instanceof ApiError && error.status === 401) return error.message;
  return "No se ha podido iniciar sesión. Inténtalo de nuevo.";
}

export function Login() {
  const queryClient = useQueryClient();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const entrar = useMutation({
    mutationFn: () => iniciarSesion(email, password),
    onSuccess: () => {
      // Puede haber entrado otra persona tras caducar la sesión: no se le enseña nada de la anterior.
      queryClient.removeQueries({ predicate: (q) => q.queryKey[0] !== "me" });
      const vuelta = rutaDeVuelta(window.location.search);
      if (vuelta) window.location.assign(vuelta);
      else return queryClient.invalidateQueries({ queryKey: ["me"] });
    },
  });

  function enviar(e: FormEvent) {
    e.preventDefault();
    entrar.mutate();
  }

  return (
    <main className="login">
      <form className="card login-card" onSubmit={enviar}>
        <div className="brand login-brand">
          <span className="logo">
            <Icon nombre="grid" />
          </span>
          <span>
            Lanzadera<small>· Defensa y Seguridad</small>
          </span>
        </div>
        <h1>Iniciar sesión</h1>
        <div className="fld">
          <label htmlFor="email">Correo electrónico</label>
          <input
            id="email"
            type="email"
            autoComplete="username"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
          />
        </div>
        <div className="fld">
          <label htmlFor="password">Contraseña</label>
          <input
            id="password"
            type="password"
            autoComplete="current-password"
            required
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
        </div>
        {entrar.isError && (
          <p className="err" role="alert">
            {mensaje(entrar.error)}
          </p>
        )}
        <button className="btn pri" type="submit" disabled={entrar.isPending}>
          {entrar.isPending ? "Entrando…" : "Entrar"}
        </button>
        <p className="hint">
          Acceso provisional hasta que esté disponible la autenticación definitiva.
        </p>
      </form>
    </main>
  );
}
