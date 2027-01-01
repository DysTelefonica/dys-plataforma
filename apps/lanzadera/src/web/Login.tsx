import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { type FormEvent, useEffect, useId, useRef, useState } from "react";
import { ApiError, fetchOpciones, iniciarSesion, pedirEnlaceDeAcceso } from "./api";
import { Icon } from "./Icon";
import { rutaDeVuelta } from "./volver";

function mensaje(error: unknown): string {
  if (error instanceof ApiError && error.status === 401) return error.message;
  return "No se ha podido iniciar sesión. Inténtelo de nuevo.";
}

type PropsAcceso = {
  titulo: string;
  aviso?: string;
  emailInicial?: string;
  /** Con la sesión ya abierta; el botón sigue ocupado hasta que termina. */
  alEntrar: () => Promise<unknown> | undefined;
  /** Solo en la página de entrada y solo si la función está activada: abre «He olvidado mi contraseña». */
  alOlvidar?: () => void;
};

/** El formulario de acceso, para la página de entrada y para volver a entrar cuando la sesión caduca. */
export function FormularioAcceso({
  titulo,
  aviso,
  emailInicial = "",
  alEntrar,
  alOlvidar,
}: PropsAcceso) {
  const id = useId();
  const formulario = useRef<HTMLFormElement>(null);
  const [email, setEmail] = useState(emailInicial);
  const [password, setPassword] = useState("");
  const entrar = useMutation({
    mutationFn: () => iniciarSesion(email, password),
    onSuccess: alEntrar,
  });

  // Se empieza por lo que falta: la contraseña si el correo ya está escrito, y si no, el correo.
  useEffect(() => {
    const campos = formulario.current?.querySelectorAll("input") ?? [];
    const vacio = [...campos].find((campo) => !campo.value);
    if (!vacio) return;
    // Dentro del diálogo de la sesión caducada, que se abre después, el foco va al campo con `autofocus`.
    vacio.autofocus = true;
    vacio.focus();
  }, []);

  function enviar(e: FormEvent) {
    e.preventDefault();
    entrar.mutate();
  }

  return (
    <form className="card login-card" onSubmit={enviar} ref={formulario}>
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
          name="email"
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
          name="password"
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
      {alOlvidar && (
        <button className="btn" type="button" onClick={alOlvidar}>
          He olvidado mi contraseña
        </button>
      )}
      <p className="hint">
        Acceso provisional hasta que esté disponible la autenticación definitiva.
      </p>
    </form>
  );
}

/** La respuesta es la misma tenga o no cuenta quien escribe, y así se dice: no confirma que exista. */
export const MENSAJE_ENLACE_PEDIDO =
  "Si hay una cuenta activa con ese correo, recibirá un mensaje con un enlace para elegir una contraseña nueva. Si no le llega en unos minutos, pídalo a quien administra la Lanzadera.";

function mensajeOlvido(error: unknown): string {
  if (error instanceof ApiError && (error.status === 400 || error.status === 429)) {
    return error.message;
  }
  return "No se ha podido enviar la petición. Inténtelo de nuevo.";
}

/** «He olvidado mi contraseña»: pide el enlace por correo. Al terminar, el foco pasa al mensaje y se anuncia. */
export function FormularioOlvido({ alVolver }: { alVolver: () => void }) {
  const id = useId();
  const [email, setEmail] = useState("");
  const mensaje = useRef<HTMLParagraphElement>(null);
  const pedir = useMutation({ mutationFn: () => pedirEnlaceDeAcceso(email) });

  useEffect(() => {
    if (pedir.isSuccess) mensaje.current?.focus();
  }, [pedir.isSuccess]);

  function enviar(e: FormEvent) {
    e.preventDefault();
    // Una vez pedido, o mientras se pide, no se vuelve a pedir.
    if (pedir.isPending || pedir.isSuccess) return;
    pedir.mutate();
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
      <h1>He olvidado mi contraseña</h1>
      {pedir.isSuccess ? (
        <p className="note" role="status" tabIndex={-1} ref={mensaje}>
          <Icon nombre="check" />
          <span>{MENSAJE_ENLACE_PEDIDO}</span>
        </p>
      ) : (
        <>
          <p className="hint">
            Escriba su correo electrónico y le enviaremos un enlace para elegir una contraseña
            nueva.
          </p>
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
          {pedir.isError && (
            <p className="err" role="alert">
              {mensajeOlvido(pedir.error)}
            </p>
          )}
          <button className="btn pri" type="submit" disabled={pedir.isPending}>
            {pedir.isPending ? "Enviando…" : "Enviar enlace"}
          </button>
        </>
      )}
      <button className="btn" type="button" onClick={alVolver}>
        Volver a iniciar sesión
      </button>
    </form>
  );
}

export function Login() {
  const queryClient = useQueryClient();
  const [olvidada, setOlvidada] = useState(false);
  // Si no se puede saber, no se ofrece: la función apagada no debe verse por un fallo de la consulta.
  const opciones = useQuery({
    queryKey: ["opciones"],
    queryFn: fetchOpciones,
    retry: false,
    staleTime: 60_000,
  });
  const conOlvido = opciones.data?.enlacePorCorreo === true;
  return (
    <main className="login">
      {olvidada && conOlvido ? (
        <FormularioOlvido alVolver={() => setOlvidada(false)} />
      ) : (
        <FormularioAcceso
          titulo="Iniciar sesión"
          alOlvidar={conOlvido ? () => setOlvidada(true) : undefined}
          alEntrar={() => {
            const vuelta = rutaDeVuelta(window.location.search);
            if (vuelta) window.location.assign(vuelta);
            else return queryClient.invalidateQueries({ queryKey: ["me"] });
          }}
        />
      )}
    </main>
  );
}
