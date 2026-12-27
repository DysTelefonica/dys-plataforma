import { useMutation, useQueryClient } from "@tanstack/react-query";
import {
  type ReactNode,
  type RefObject,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { ErrorApi } from "./api";
import {
  alGrabar,
  alLlegar,
  alRechazar,
  type Conflicto,
  cambiar,
  cargarAhora,
  conservarLoMio,
  diferencias,
  empezar,
  estaSucio,
  type Valores,
} from "./edicion-ficha";
import { usePantalla } from "./FichaEditable";
import { idError } from "./NuevaCampos";
import { Fallo } from "./NuevaMarco";
import { SesionCaducada } from "./SesionCaducada";
import { SinGrabar, useGrabando, useSinGrabar } from "./SinGrabar";
import { LISTAS } from "./useFormulario";

/* Las piezas con las que se graba en la ficha y en las auditorías: el envío, el formulario, su ventana y lo que se dice si no se graba. */

/** Una escritura: nunca dos a la vez, nada si solo se está viendo y, al terminar, todo lo que la enseña se pide otra vez. */
export function useEscritura<V, T>(peticion: (valor: V) => Promise<T>) {
  const { viendo } = usePantalla();
  const cliente = useQueryClient();
  /** Se sabe antes de volver a pintar: un doble clic no graba dos veces. */
  const enviando = useRef(false);
  const { mutate, isPending } = useMutation({
    mutationFn: peticion,
    // Sin red, que falle y se diga, en vez de enviarlo solo cuando vuelva.
    networkMode: "always",
    onSuccess: () => {
      for (const clave of LISTAS) {
        void cliente.invalidateQueries({ queryKey: [clave] });
      }
    },
  });
  const terminada = useGrabando(isPending);
  const grabar = (valor: V, alTerminar: (respuesta: T) => void, alFallar: (e: unknown) => void) => {
    if (viendo || enviando.current) return;
    enviando.current = true;
    mutate(valor, {
      onSuccess: (respuesta) => {
        terminada();
        alTerminar(respuesta);
      },
      onError: alFallar,
      onSettled: () => {
        enviando.current = false;
      },
    });
  };
  return { grabar, ocupado: isPending };
}

const PRIMERO = "input, select, textarea";
const MAL = ["input", "select", "textarea"]
  .map((c) => `${c}[aria-invalid="true"]`)
  .concat('[role="radiogroup"][aria-invalid="true"] input')
  .join(", ");

/** Lo escrito en un formulario. Un rechazo no lo borra, y el foco va a lo que hay que mirar. */
export function useFormulario<V extends Valores>(guardado: V) {
  const [estado, setEstado] = useState(() => empezar(guardado));
  /** Lo último que se ha rechazado, por campos. */
  const [rechazo, setRechazo] = useState<Record<string, string | undefined>>();
  const [sinSitio, setSinSitio] = useState<string[]>([]);
  const marco = useRef<HTMLFormElement>(null);
  const aviso = useRef<HTMLDivElement>(null);
  const f = alLlegar(estado, guardado);
  if (f !== estado) setEstado(f);
  useEffect(() => {
    if (!rechazo) return;
    // Uno que ahora no se ve no puede llevar su mensaje al lado: se dice arriba.
    const suyos = Object.entries(rechazo).flatMap(([campo, mensaje]) =>
      mensaje && !document.getElementById(idError(campo)) ? [mensaje] : [],
    );
    setSinSitio(suyos);
    if (suyos.length === 0) {
      (aviso.current ?? marco.current?.querySelector<HTMLElement>(MAL))?.focus();
    }
  }, [rechazo]);
  useEffect(() => {
    if (sinSitio.length > 0) aviso.current?.focus();
  }, [sinSitio]);
  const rechazar = (error: unknown) => {
    setEstado((x) => alRechazar(x, error));
    setRechazo((error instanceof ErrorApi && { ...error.campos }) || {});
  };
  const seguir = (con: typeof cargarAhora<V>) => () => {
    setEstado(con);
    marco.current?.querySelector<HTMLElement>(PRIMERO)?.focus();
  };
  return {
    ...f,
    sinSitio,
    sucio: estaSucio(f),
    marco,
    aviso,
    poner: (cambios: Partial<V>) => setEstado((x) => cambiar(x, cambios)),
    /** El mensaje de un campo, o quitarlo, sin mover el foco. */
    marcar: (campo: string, mensaje: string | undefined) =>
      setEstado((x) => ({ ...x, errores: { ...x.errores, [campo]: mensaje } })),
    rechazar,
    /** Lo que ya se sabe aquí que no vale. */
    rechazarCampos: (campos: Record<string, string>) =>
      rechazar(new ErrorApi(400, undefined, undefined, campos)),
    grabado: (enviado: V, valores?: V) => {
      setEstado((x) => alGrabar(x, enviado, valores));
      setSinSitio([]);
    },
    /** Vuelve a lo guardado. */
    descartar: () => setEstado((x) => alGrabar(x, x.base, x.base)),
    cargar: seguir(cargarAhora),
    conservar: seguir(conservarLoMio),
  };
}
type EnCurso = Pick<
  ReturnType<typeof useFormulario<Valores>>,
  | "fallo"
  | "conflicto"
  | "base"
  | "valores"
  | "guardado"
  | "errores"
  | "cargar"
  | "conservar"
  | "sinSitio"
> & { aviso: RefObject<HTMLDivElement | null> };

/** Por qué no se ha grabado, cuando no es por un campo; si otra persona lo ha cambiado, lo de cada una. */
export function NoGrabado({
  de,
  etiquetas,
  mostrar = (_campo, valor) => valor,
}: {
  de: EnCurso;
  etiquetas: Record<string, string>;
  /** Cómo se lee un valor. */
  mostrar?: (campo: string, valor: string) => string;
}) {
  if (de.conflicto) {
    const leer = (campo: string, valor: string) => mostrar(campo, valor) || "Vacío";
    return (
      <div ref={de.aviso} tabIndex={-1} role="alert" className="note amb">
        <b>{de.conflicto.frase}</b>
        <p>Lo que ha escrito sigue aquí. Elija con qué quiere seguir y vuelva a grabar.</p>
        <dl className="datos">
          {diferencias(de).map(({ campo, ahora, suyo, tocado }) => (
            <div key={campo}>
              <dt>{etiquetas[campo] ?? campo}</dt>
              <dd>
                <b>Guardado ahora:</b> {leer(campo, ahora)}
              </dd>
              <dd>
                <b>En su pantalla:</b> {leer(campo, suyo)}
                {!tocado && " (usted no lo ha cambiado: se pondrá lo guardado ahora)"}
              </dd>
            </div>
          ))}
        </dl>
        <div className="acciones">
          <button type="button" className="btn" onClick={de.conservar}>
            Conservar lo mío
          </button>
          <button type="button" className="btn" onClick={de.cargar}>
            Cargar lo guardado ahora
          </button>
        </div>
      </div>
    );
  }
  if (de.sinSitio.length > 0) {
    return (
      <div ref={de.aviso} tabIndex={-1} role="alert" className="note red">
        <b>No se ha grabado.</b> {de.sinSitio.join(". ")}.
      </div>
    );
  }
  return (
    de.fallo !== undefined && (
      <div ref={de.aviso} tabIndex={-1}>
        <Fallo error={de.fallo} comprobar="el cambio no se ha guardado" />
      </div>
    )
  );
}

/** Al eliminar, otra persona lo ha cambiado: nada se ha perdido y se enseña lo que hay ahora. */
export const CambiadoAlEliminar = ({
  conflicto,
  antes,
  etiquetas,
  mostrar,
  ademas,
}: {
  conflicto: Conflicto;
  /** Lo que se miraba. */
  antes: Valores;
  etiquetas: Record<string, string>;
  mostrar: (campo: string, valor: string) => string;
  /** Lo que ha cambiado y no es un campo. */
  ademas?: string | undefined;
}) => (
  <div className="note amb" role="alert">
    <b>{conflicto.frase}</b>
    <p>No se ha eliminado nada. Revise lo que hay ahora antes de eliminarla.</p>
    {ademas && <p>{ademas}</p>}
    <dl className="datos">
      {Object.entries(conflicto.ahora)
        .filter(([campo, ahora]) => ahora !== antes[campo])
        .map(([campo, ahora]) => (
          <div key={campo}>
            <dt>{etiquetas[campo] ?? campo}</dt>
            <dd>
              <b>Guardado ahora:</b> {mostrar(campo, ahora) || "Vacío"}
            </dd>
            <dd>
              <b>Antes:</b> {mostrar(campo, antes[campo] ?? "") || "Vacío"}
            </dd>
          </div>
        ))}
    </dl>
  </div>
);

/** El botón que graba, con el motivo de que no se pueda. */
export function Grabar({
  texto = "Grabar",
  ocupado,
  enCurso = "Grabando…",
  peligro,
}: {
  texto?: string;
  ocupado: boolean;
  /** Lo que dice mientras tanto. */
  enCurso?: string;
  peligro?: true;
}) {
  const { viendo } = usePantalla();
  const id = useId();
  return (
    <>
      {viendo && (
        <span className="sub" id={id}>
          {viendo}
        </span>
      )}
      <button
        type="submit"
        className={viendo ? "btn" : peligro ? "btn pri dng" : "btn pri"}
        disabled={ocupado}
        aria-disabled={viendo ? true : undefined}
        aria-describedby={viendo ? id : undefined}
      >
        {ocupado ? enCurso : texto}
      </button>
    </>
  );
}

/**
 * Un formulario en una ventana. Empieza en su primer campo; con algo escrito pregunta antes de cerrarse, y al cerrarse
 * el foco vuelve a donde estaba.
 */
export function Ventana({
  titulo,
  subtitulo,
  sucio = false,
  ocupado = false,
  marco,
  boton,
  onGrabar,
  onCerrar,
  children,
}: {
  titulo: string;
  subtitulo?: string | undefined;
  sucio?: boolean;
  ocupado?: boolean;
  marco?: RefObject<HTMLFormElement | null>;
  /** El que graba. */
  boton?: ReactNode;
  onGrabar?: () => void;
  onCerrar: () => void;
  children: ReactNode;
}) {
  const ventana = useRef<HTMLDialogElement>(null);
  const [preguntando, setPreguntando] = useState(false);
  const id = useId();
  useSinGrabar(sucio);
  // Como en `Dialogo`: se cierra antes de que React lo quite de la página, para que devuelva el foco.
  useLayoutEffect(() => {
    const abierta = ventana.current;
    abierta?.showModal();
    abierta?.querySelector<HTMLElement>(`.db :is(${PRIMERO})`)?.focus();
    return () => abierta?.close();
  }, []);
  const cerrar = () => {
    if (ocupado) return;
    if (sucio) setPreguntando(true);
    else onCerrar();
  };
  return (
    <>
      <dialog
        ref={ventana}
        aria-labelledby={id}
        onCancel={(e) => {
          // También lo lanza, y sube hasta aquí, un campo de fichero al cerrar su ventana sin elegir.
          if (e.target !== e.currentTarget) return;
          e.preventDefault();
          cerrar();
        }}
        onClose={(e) => {
          if (e.target !== e.currentTarget || e.currentTarget.open) return;
          // El navegador puede cerrarla con Esc sin preguntar: lo escrito no se pierde.
          if (sucio || ocupado) e.currentTarget.showModal();
          cerrar();
        }}
      >
        <form
          noValidate
          ref={marco}
          onSubmit={(e) => {
            e.preventDefault();
            onGrabar?.();
          }}
        >
          <div className="dh">
            <div>
              <h2 id={id}>{titulo}</h2>
              {subtitulo && <p>{subtitulo}</p>}
            </div>
          </div>
          <div className="db alta">{children}</div>
          <div className="dfoot">
            <button type="button" className="btn" disabled={ocupado} onClick={cerrar}>
              Cancelar
            </button>
            {boton}
          </div>
        </form>
      </dialog>
      {preguntando && <SinGrabar onSi={onCerrar} onNo={() => setPreguntando(false)} />}
    </>
  );
}

/** Mientras llega lo que necesita una ventana, o si no llega. */
export function Preparando({ error, reintentar }: { error: unknown; reintentar: () => void }) {
  if (!error) return <p role="status">Cargando…</p>;
  const { estado, texto } = error instanceof ErrorApi ? error : {};
  if (estado === 401) return <SesionCaducada />;
  return (
    <p className="note red" role="alert">
      <b>{texto ?? "No se han podido cargar los datos."}</b>{" "}
      <button type="button" className="btn" onClick={reintentar}>
        Reintentar
      </button>
    </p>
  );
}
