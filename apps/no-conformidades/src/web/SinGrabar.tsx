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

type Registro = { sucia: boolean; marcar: (quien: string, sucio: boolean) => void };
const Contexto = createContext<Registro | undefined>(undefined);

function useRegistro(): Registro {
  const registro = useContext(Contexto);
  if (!registro) throw new Error("Falta PreguntaAlSalir");
  return registro;
}

/** Si hay algo sin grabar en la pantalla. */
export const useHaySinGrabar = () => useRegistro().sucia;

/**
 * Mientras `sucio`, se pregunta antes de cambiar de pestaña, de pantalla o de cerrar la página. Devuelve cómo dejar de
 * preguntar en el momento, para salir nada más grabar.
 */
export function useSinGrabar(sucio: boolean): () => void {
  const { marcar } = useRegistro();
  const quien = useId();
  useEffect(() => {
    marcar(quien, sucio);
    return () => marcar(quien, false);
  }, [marcar, quien, sucio]);
  return () => marcar(quien, false);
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

/** Solo está mientras hay algo sin grabar: el enrutador admite una sola a la vez. */
function Salida({ sucios }: { sucios: RefObject<Set<string>> }) {
  const salida = useBlocker(
    ({ currentLocation, nextLocation }) =>
      sucios.current.size > 0 && currentLocation.pathname !== nextLocation.pathname,
  );
  useEffect(() => {
    // Al cerrar o recargar pregunta el navegador, con su propio texto.
    const preguntar = (e: BeforeUnloadEvent) => {
      if (sucios.current.size > 0) e.preventDefault();
    };
    window.addEventListener("beforeunload", preguntar);
    return () => window.removeEventListener("beforeunload", preguntar);
  }, [sucios]);
  return salida.state === "blocked" && <SinGrabar onSi={salida.proceed} onNo={salida.reset} />;
}

/** Alrededor de lo que se puede escribir en una pantalla: uno por pantalla. */
export function PreguntaAlSalir({ children }: { children?: ReactNode }) {
  /** Se sabe antes de volver a pintar: al terminar de grabar se sale sin preguntar. */
  const sucios = useRef(new Set<string>());
  const [sucia, setSucia] = useState(false);
  const marcar = useCallback((quien: string, sucio: boolean) => {
    if (sucio) sucios.current.add(quien);
    else sucios.current.delete(quien);
    setSucia(sucios.current.size > 0);
  }, []);
  return (
    <Contexto value={{ sucia, marcar }}>
      {children}
      {sucia && <Salida sucios={sucios} />}
    </Contexto>
  );
}
