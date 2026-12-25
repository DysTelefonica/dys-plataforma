import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import type { Me } from "../shared/me";
import { type Capacidades, capacidades } from "./permisos";

export type Contexto = {
  me: Me;
  caps: Capacidades;
  nombreApp: (clave: string) => string;
  anunciar: (texto: string, error?: boolean) => void;
};

const Ctx = createContext<Contexto | null>(null);

export function useContexto(): Contexto {
  const c = useContext(Ctx);
  if (!c) throw new Error("Falta el proveedor del tablero");
  return c;
}

type Aviso = { n: number; texto: string; error: boolean };

export function Proveedor({ me, children }: { me: Me; children: ReactNode }) {
  const caps = useMemo(() => capacidades(me), [me]);
  const [aviso, setAviso] = useState<Aviso | null>(null);
  const contador = useRef(0);

  const anunciar = useCallback((texto: string, error = false) => {
    setAviso({ n: ++contador.current, texto, error });
  }, []);

  const nombreApp = useCallback(
    (clave: string) => me.aplicaciones.find((a) => a.clave === clave)?.nombre ?? clave,
    [me],
  );

  const valor = useMemo<Contexto>(
    () => ({ me, caps, nombreApp, anunciar }),
    [me, caps, nombreApp, anunciar],
  );

  return (
    <Ctx.Provider value={valor}>
      {children}
      <Avisos aviso={aviso} alCaducar={() => setAviso(null)} />
    </Ctx.Provider>
  );
}

/**
 * Mensajes breves. Van en un `popover` para quedar por encima de los diálogos modales, y en una
 * región `status` (o `alert` si son un error) para que se anuncien.
 */
function Avisos({ aviso, alCaducar }: { aviso: Aviso | null; alCaducar: () => void }) {
  const refOk = useRef<HTMLDivElement>(null);
  const refError = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!aviso) return;
    const el = aviso.error ? refError.current : refOk.current;
    const otro = aviso.error ? refOk.current : refError.current;
    otro?.hidePopover?.();
    if (el?.matches(":popover-open")) el.hidePopover();
    el?.showPopover?.();
    const temporizador = setTimeout(
      () => {
        el?.hidePopover?.();
        alCaducar();
      },
      aviso.error ? 9000 : 5500,
    );
    return () => clearTimeout(temporizador);
  }, [aviso, alCaducar]);
  return (
    <>
      <div ref={refOk} className="toast" popover="manual" role="status">
        {aviso && !aviso.error ? aviso.texto : ""}
      </div>
      <div ref={refError} className="toast err2" popover="manual" role="alert">
        {aviso?.error ? aviso.texto : ""}
      </div>
    </>
  );
}
