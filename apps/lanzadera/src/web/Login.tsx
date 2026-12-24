import { useMutation, useQueryClient } from "@tanstack/react-query";
import { type FormEvent, useId, useState } from "react";
import { ApiError, iniciarSesion } from "./api";
import { Icon } from "./Icon";
import { rutaDeVuelta } from "./volver";

function mensaje(error: unknown): string {
  if (error instanceof ApiError && error.status === 401) return error.message;
  return "No se ha podido iniciar sesión. Inténtalo de nuevo.";
}

type PropsAcceso = {
  titulo: string;
  aviso?: string;
  emailInicial?: string;
  /** Con la sesión ya abierta; el botón sigue ocupado hasta que termina. */
  alEntrar: () => Promise<unknown> | undefined;
};

/** El formulario de acceso, para la página de entrada y para volver a entrar cuando la sesión caduca. */
export function FormularioAcceso({ titulo, aviso, emailInicial = "", alEntrar }: PropsAcceso) {
  const id = useId();
  const [email, setEmail] = useState(emailInicial);
  const [password, setPassword] = useState("");
  const entrar = useMutation({
    mutationFn: () => iniciarSesion(email, password),
    onSuccess: alEntrar,
  });

  function enviar(e: FormEvent) {
    e.preventDefault();
    entrar.mutate();
  }

  return (
    <form className="card login-card" onSubmit={enviar}>
      <div className="brand login-brand">
        <span className="logo">
          <Icon nombre="grid" />
        </span>
        <span>
          Lanzadera<small>· Defensa y Seguridad</small>
        </span>
      </div>
      <h1>{titulo}</h1>
      {aviso && <p>{aviso}</p>}
      <div className="fld">
        <label htmlFor={`${id}-email`}>Correo electrónico</label>
        <input
          id={`${id}-email`}
          type="email"
          autoComplete="username"
          required
          value={email}
          onChange={(e) => setEmail(e.target.value)}
        />
      </div>
      <div className="fld">
        <label htmlFor={`${id}-password`}>Contraseña</label>
        <input
          id={`${id}-password`}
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
  );
}

export function Login() {
  const queryClient = useQueryClient();
  return (
    <main className="login">
      <FormularioAcceso
        titulo="Iniciar sesión"
        alEntrar={() => {
          const vuelta = rutaDeVuelta(window.location.search);
          if (vuelta) window.location.assign(vuelta);
          else return queryClient.invalidateQueries({ queryKey: ["me"] });
        }}
      />
    </main>
  );
}
