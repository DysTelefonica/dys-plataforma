import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { type FormEvent, useEffect, useId, useRef, useState } from "react";
import { CONTRASENA_CADUCADA } from "../shared/auth";
import {
  ApiError,
  cambiarCaducada,
  fetchOpciones,
  iniciarSesion,
  pedirEnlaceDeAcceso,
} from "./api";
import { useContrasenaNueva } from "./CambiarContrasena";
import { Icon } from "./Icon";
import { rutaDeVuelta } from "./volver";

function mensaje(error: unknown): string {
  if (error instanceof ApiError && error.status === 401) return error.message;
  return "No se ha podido iniciar sesión. Inténtelo de nuevo.";
}

const YA_NO_VALE =
  "La contraseña anterior ya no vale para entrar: puede que la haya cambiado en otra ventana o que el acceso esté bloqueado unos minutos. Vuelva a iniciar sesión.";
const SIN_SABER =
  "No sabemos si la contraseña ha cambiado. Pruebe a entrar con la nueva y, si no funciona, con la anterior.";

/** ¿Ha acertado la contraseña y no entra solo porque ha caducado? */
const haCaducado = (error: unknown) =>
  error instanceof ApiError &&
  (error.cuerpo as { codigo?: string } | null)?.codigo === CONTRASENA_CADUCADA.codigo;

type PropsAcceso = {
  titulo: string;
  aviso?: string;
  emailInicial?: string;
  /** Con la sesión ya abierta; el botón sigue ocupado hasta que termina. */
  alEntrar: () => Promise<unknown> | undefined;
  /** Solo en la página de entrada y solo si la función está activada: abre «He olvidado mi contraseña». */
  alOlvidar?: () => void;
  /** Qué hacer si no se recuerda la contraseña y no está esa función. */
  sinOlvido?: string;
};

/**
 * El acceso, para la página de entrada y para volver a entrar cuando la sesión caduca. Con la contraseña caducada pasa a
 * pedir otra. La que se acaba de escribir solo está en este estado: al volver o al entrar, se olvida.
 */
export function FormularioAcceso(props: PropsAcceso) {
  const [caducada, setCaducada] = useState<{ email: string; actual: string } | null>(null);
  const [vuelta, setVuelta] = useState<{ email: string; motivo?: string }>();
  if (caducada) {
    return (
      <FormularioCaducada
        {...caducada}
        alEntrar={props.alEntrar}
        alVolver={(motivo) => {
          setVuelta({ email: caducada.email, motivo });
          setCaducada(null);
        }}
      />
    );
  }
  return (
    <FormularioEntrada
      {...props}
      emailInicial={vuelta?.email ?? props.emailInicial}
      motivo={vuelta?.motivo}
      alCaducar={(email, actual) => setCaducada({ email, actual })}
    />
  );
}

/** Elegir otra contraseña en lugar de la caducada. Siempre se puede volver, salvo mientras se envía. */
function FormularioCaducada({
  email,
  actual,
  alEntrar,
  alVolver,
}: {
  email: string;
  actual: string;
  alEntrar: PropsAcceso["alEntrar"];
  alVolver: (motivo?: string) => void;
}) {
  const id = useId();
  const formulario = useRef<HTMLFormElement>(null);
  const eleccion = useContrasenaNueva(actual);
  const cambiar = useMutation({
    mutationFn: () => cambiarCaducada(email, actual, eleccion.nueva),
    // Sin esto, la contraseña seguiría unos minutos en la memoria de las peticiones.
    gcTime: 0,
    onSuccess: alEntrar,
    onError: (error) => {
      if (!(error instanceof ApiError)) return alVolver(SIN_SABER);
      if (error.status === 401) alVolver(YA_NO_VALE);
      else if (error.status === 409) alVolver(error.message);
      else if (error.status === 400) eleccion.rechazar(error.message, formulario.current);
    },
  });
  useEffect(() => {
    formulario.current?.querySelector<HTMLElement>("input:not([readonly])")?.focus();
  }, []);

  function enviar(e: FormEvent) {
    e.preventDefault();
    if (eleccion.revisar(formulario.current)) cambiar.mutate();
  }

  return (
    <form className="card login-card" onSubmit={enviar} noValidate ref={formulario}>
      <Marca />
      <h1>Elija una contraseña nueva</h1>
      <p role="alert">{CONTRASENA_CADUCADA.error}</p>
      <div className="fld">
        <label htmlFor={id}>Correo electrónico</label>
        <input id={id} name="email" type="email" autoComplete="username" readOnly value={email} />
      </div>
      {eleccion.campos}
      <p className="hint">La contraseña de la Lanzadera de Access no cambia.</p>
      {cambiar.isError && !(cambiar.error instanceof ApiError && cambiar.error.status === 400) && (
        <p className="err" role="alert">
          {cambiar.error.message}
        </p>
      )}
      <button
        className="btn pri"
        type="submit"
        disabled={cambiar.isPending}
        aria-busy={cambiar.isPending}
      >
        {cambiar.isPending ? "Guardando…" : "Guardar y entrar"}
      </button>
      <button className="btn" type="button" disabled={cambiar.isPending} onClick={() => alVolver()}>
        Volver a iniciar sesión
      </button>
    </form>
  );
}

const Marca = () => (
  <div className="brand login-brand">
    <span className="logo">
      <Icon nombre="grid" />
    </span>
    <span>
      Lanzadera<small>· Defensa y Seguridad</small>
    </span>
  </div>
);

function FormularioEntrada({
  titulo,
  aviso,
  emailInicial = "",
  motivo,
  alEntrar,
  alCaducar,
  alOlvidar,
  sinOlvido,
}: PropsAcceso & {
  /** Por qué se ha vuelto aquí sin cambiar la contraseña caducada. */
  motivo?: string;
  alCaducar: (email: string, actual: string) => void;
}) {
  const id = useId();
  const formulario = useRef<HTMLFormElement>(null);
  const [email, setEmail] = useState(emailInicial);
  const [password, setPassword] = useState("");
  const entrar = useMutation({
    // Lo enviado, no lo que haya ahora en los campos: pueden cambiar mientras se espera.
    mutationFn: (e: { email: string; password: string }) => iniciarSesion(e.email, e.password),
    gcTime: 0,
    onSuccess: alEntrar,
    onError: (error, e) => {
      if (haCaducado(error)) alCaducar(e.email, e.password);
    },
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
    entrar.mutate({ email, password });
  }

  return (
    <form className="card login-card" onSubmit={enviar} ref={formulario}>
      <Marca />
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
      {motivo && entrar.isIdle && (
        <p className="err" role="alert">
          {motivo}
        </p>
      )}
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
      {sinOlvido && <p className="hint">{sinOlvido}</p>}
      <p className="hint">
        Use su contraseña de la Lanzadera web, no la de la Lanzadera de Access. Acceso provisional
        hasta que esté disponible la autenticación definitiva.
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
      <Marca />
      <h1>He olvidado mi contraseña</h1>
      {pedir.isSuccess ? (
        <p className="note" role="status" tabIndex={-1} ref={mensaje}>
          <Icon nombre="check" />
          <span>{MENSAJE_ENLACE_PEDIDO}</span>
        </p>
      ) : (
        <>
          <p className="hint">
            Escriba su correo electrónico y le enviaremos un enlace para elegir una contraseña nueva
            de la Lanzadera web.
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
          sinOlvido={
            opciones.data?.enlacePorCorreo === false
              ? "Si no recuerda su contraseña, pida a quien administra la Lanzadera un enlace para elegir otra."
              : undefined
          }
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
