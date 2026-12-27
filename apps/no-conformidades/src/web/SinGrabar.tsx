import {
  createContext,
  type ReactNode,
  type RefObject,
  useCallback,
  useContext,
  useEffect,
  useId,
  useRef,
  useState,
} from "react";
import { useBlocker } from "react-router";
import { Dialogo } from "./Dialogo";

/* Lo que hay escrito sin grabar en una pantalla, y la pregunta antes de perderlo. */

type Marcar = (quien: string, si: boolean) => void;
type Registro = { sucia: boolean; grabando: boolean; marcar: Marcar; marcarGrabando: Marcar };
const Contexto = createContext<Registro | undefined>(undefined);

function useRegistro(): Registro {
  const registro = useContext(Contexto);
  if (!registro) throw new Error("Falta PreguntaAlSalir");
  return registro;
}

/** Si hay algo sin grabar en la pantalla. */
export const useHaySinGrabar = () => useRegistro().sucia;
/** Si se está grabando algo en la pantalla. */
export const useSeGraba = () => useRegistro().grabando;

/** Mientras `si`, se marca con `marcar`. Devuelve cómo dejar de estarlo en el momento, sin esperar a pintar. */
function useMarca(marcar: Marcar, si: boolean): () => void {
  const quien = useId();
  useEffect(() => {
    marcar(quien, si);
    return () => marcar(quien, false);
  }, [marcar, quien, si]);
  return () => marcar(quien, false);
}

/**
 * Mientras `sucio`, se pregunta antes de cambiar de pestaña, de pantalla o de cerrar la página. Devuelve cómo dejar de
 * preguntar en el momento, para salir nada más grabar.
 */
export function useSinGrabar(sucio: boolean): () => void {
  return useMarca(useRegistro().marcar, sucio);
}

/**
 * Mientras se graba no se cambia de pestaña ni de pantalla: se guardaría igual y nadie lo diría. Con la respuesta se ve
 * qué ha pasado. Devuelve cómo dejar de retener en el momento.
 */
export function useGrabando(grabando: boolean): () => void {
  return useMarca(useRegistro().marcarGrabando, grabando);
}

export const SinGrabar = ({ onSi, onNo }: { onSi: () => void; onNo: () => void }) => (
  <Dialogo
    titulo="Hay cambios sin grabar"
    texto="Si sale ahora, se pierde lo que ha escrito."
    si="Salir sin grabar"
    no="Seguir aquí"
    onSi={onSi}
    onNo={onNo}
  />
);

type Marcas = RefObject<Set<string>>;

/** Solo está mientras hay algo sin grabar o grabándose: el enrutador admite una sola a la vez. */
function Salida({
  sucios,
  enCurso,
  grabando,
}: Record<"sucios" | "enCurso", Marcas> & { grabando: boolean }) {
  const salida = useBlocker(
    ({ currentLocation, nextLocation }) =>
      sucios.current.size + enCurso.current.size > 0 &&
      currentLocation.pathname !== nextLocation.pathname,
  );
  const retenida = salida.state === "blocked" && grabando;
  useEffect(() => {
    if (retenida) salida.reset?.();
  }, [retenida, salida]);
  useEffect(() => {
    // Al cerrar o recargar pregunta el navegador, con su propio texto.
    const preguntar = (e: BeforeUnloadEvent) => {
      if (sucios.current.size + enCurso.current.size > 0) e.preventDefault();
    };
    window.addEventListener("beforeunload", preguntar);
    return () => window.removeEventListener("beforeunload", preguntar);
  }, [sucios, enCurso]);
  return (
    salida.state === "blocked" &&
    !grabando && <SinGrabar onSi={salida.proceed} onNo={salida.reset} />
  );
}

/** Quiénes están marcados y si hay alguno. */
function useMarcas() {
  /** Se sabe antes de volver a pintar: al terminar de grabar se sale sin preguntar. */
  const marcas = useRef(new Set<string>());
  const [alguna, setAlguna] = useState(false);
  const marcar = useCallback<Marcar>((quien, si) => {
    if (si) marcas.current.add(quien);
    else marcas.current.delete(quien);
    setAlguna(marcas.current.size > 0);
  }, []);
  return { marcas, alguna, marcar };
}

/** Alrededor de lo que se puede escribir en una pantalla: uno por pantalla. */
export function PreguntaAlSalir({ children }: { children?: ReactNode }) {
  const { marcas: sucios, alguna: sucia, marcar } = useMarcas();
  const { marcas: enCurso, alguna: grabando, marcar: marcarGrabando } = useMarcas();
  return (
    <Contexto value={{ sucia, grabando, marcar, marcarGrabando }}>
      {children}
      {(sucia || grabando) && <Salida {...{ sucios, enCurso, grabando }} />}
    </Contexto>
  );
}
