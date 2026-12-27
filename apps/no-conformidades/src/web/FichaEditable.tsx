import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useId,
  useRef,
  useState,
} from "react";
import { useBlocker } from "react-router";
import type { FichaNc } from "../shared/ficha-proyecto";
import type { Me } from "../shared/me";
import { Dialogo } from "./Dialogo";
import { type Pestana, Pestanas } from "./FichaPartes";

/* Lo que comparten las pestañas de la ficha que se pueden cambiar: qué se ha hecho, qué queda sin grabar y cuál se ve. */

type Aviso = {
  titulo: string;
  detalle?: string | undefined;
  /** Algo que hay que mirar, aunque se haya grabado. */
  atencion?: string | null | undefined;
};

type Compartido = {
  nc: FichaNc;
  me: Me;
  /** Por qué no puede grabar nada, si solo está viendo la aplicación como otra persona. */
  viendo: string | false;
  avisar: (aviso: Aviso) => void;
  marcar: (quien: string, sucio: boolean) => void;
  sucia: boolean;
  pestana: string;
  irA: (pestana: string) => void;
  /** Hay que empezar «Acciones y tareas» añadiendo una acción. */
  planificando: boolean;
  planificar: () => void;
};
const Contexto = createContext<Compartido | undefined>(undefined);

export function useFicha(): Compartido {
  const compartido = useContext(Contexto);
  if (!compartido) throw new Error("Falta FichaEditable");
  return compartido;
}

/** Mientras `sucio`, se pregunta antes de cambiar de pestaña, de pantalla o de cerrar la página. */
export function useSinGrabar(sucio: boolean) {
  const { marcar } = useFicha();
  const quien = useId();
  useEffect(() => {
    marcar(quien, sucio);
    return () => marcar(quien, false);
  }, [marcar, quien, sucio]);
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
function Salida() {
  const salida = useBlocker(
    ({ currentLocation, nextLocation }) => currentLocation.pathname !== nextLocation.pathname,
  );
  useEffect(() => {
    // Al cerrar o recargar pregunta el navegador, con su propio texto.
    const preguntar = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", preguntar);
    return () => window.removeEventListener("beforeunload", preguntar);
  }, []);
  return salida.state === "blocked" && <SinGrabar onSi={salida.proceed} onNo={salida.reset} />;
}

/** Recibe el foco: así se ve y lo dicen los lectores de pantalla, esté donde esté lo que se ha pulsado. */
function Hecho({ titulo, detalle, atencion }: Aviso) {
  const marco = useRef<HTMLDivElement>(null);
  useEffect(() => marco.current?.focus(), []);
  return (
    <div className="hecho" role="status" tabIndex={-1} ref={marco}>
      <div className="note grn">
        <b>{titulo}</b>
        {detalle && <span>{detalle}</span>}
      </div>
      {atencion && (
        <p className="note amb">
          <b>{atencion}</b>
        </p>
      )}
    </div>
  );
}

export function FichaEditable({ nc, me, children }: { nc: FichaNc; me: Me; children?: ReactNode }) {
  const [aviso, setAviso] = useState<Aviso & { vez: number }>();
  const [sucios, setSucios] = useState<string[]>([]);
  const [pestana, setPestana] = useState("general");
  const [planificando, setPlanificando] = useState(false);
  const marcar = useCallback(
    (quien: string, sucio: boolean) =>
      setSucios((xs) => {
        if (xs.includes(quien) === sucio) return xs;
        return sucio ? [...xs, quien] : xs.filter((x) => x !== quien);
      }),
    [],
  );
  const { vez, ...hecho } = aviso ?? { vez: 0, titulo: "" };
  return (
    <Contexto
      value={{
        nc,
        me,
        viendo:
          me.suplantacion?.modo === "ver" &&
          "Está viendo la aplicación como otra persona, en solo lectura: no puede grabar.",
        avisar: (nuevo) => setAviso((antes) => ({ ...nuevo, vez: (antes?.vez ?? 0) + 1 })),
        marcar,
        sucia: sucios.length > 0,
        pestana,
        irA: (id) => {
          setPestana(id);
          setPlanificando(false);
          setAviso(undefined);
        },
        planificando,
        planificar: () => {
          setPestana("acciones");
          setPlanificando(true);
        },
      }}
    >
      {aviso && <Hecho key={vez} {...hecho} />}
      {children}
      {sucios.length > 0 && <Salida />}
    </Contexto>
  );
}

/** Las pestañas de la ficha, que preguntan antes de perder lo escrito en una. */
export function PestanasFicha({ pestanas }: { pestanas: Pestana[] }) {
  const { pestana, irA, sucia } = useFicha();
  const [destino, setDestino] = useState<string>();
  // Por su identificador: al cambiar la ficha puede haber una más o una menos.
  const elegida = Math.max(
    0,
    pestanas.findIndex((p) => p.id === pestana),
  );
  const id = (i: number) => pestanas[i]?.id ?? pestana;
  return (
    <>
      <Pestanas
        pestanas={pestanas}
        elegida={elegida}
        alElegir={(i) => i !== elegida && irA(id(i))}
        impedir={(i) => {
          if (!sucia || i === elegida) return false;
          setDestino(id(i));
          return true;
        }}
      />
      {destino && (
        <SinGrabar
          onSi={() => {
            irA(destino);
            setDestino(undefined);
          }}
          onNo={() => setDestino(undefined)}
        />
      )}
    </>
  );
}
