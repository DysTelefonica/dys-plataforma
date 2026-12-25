import { useQueryClient } from "@tanstack/react-query";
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
import type { DetalleTarea } from "../shared/tablero";
import { api } from "./cliente";
import { Dialogo } from "./dialogo";
import { mensajeDe } from "./errores";
import { type Capacidades, capacidades } from "./permisos";
import { type Elemento, faltan, subirPendientes, unaALaVez } from "./subidas";

/** El resultado de una escritura que la persona no ha confirmado. */
export const CANCELADA = Symbol("cancelada");

type Opciones = { confirmarActuar?: boolean };

export type Contexto = {
  me: Me;
  caps: Capacidades;
  nombreApp: (clave: string) => string;
  anunciar: (texto: string, error?: boolean) => void;
  /**
   * Hace una escritura. En una suplantación de «actuar» pide antes confirmación explícita y la
   * acción recibe `confirmarActuar` para enviar `X-Confirmar-Actuar: 1`.
   */
  escribir: <T>(
    descripcion: string,
    accion: (opciones: Opciones) => Promise<T>,
  ) => Promise<T | typeof CANCELADA>;
  /** Guarda el detalle devuelto por una escritura y refresca el tablero. */
  aplicarDetalle: (detalle: DetalleTarea) => void;
  /** Pantallazos que no se llegaron a subir, por tarea (solo viven mientras no se recargue la página). */
  pendientes: Readonly<Record<number, readonly Elemento[]>>;
  registrarPendientes: (tareaId: number, elementos: readonly Elemento[]) => void;
  /** Vuelve a subir los que faltan. Una sola a la vez: mientras `reintentando`, otra llamada no hace nada. */
  reintentarSubida: (tareaId: number) => Promise<void>;
  reintentando: boolean;
};

const Ctx = createContext<Contexto | null>(null);

export function useContexto(): Contexto {
  const c = useContext(Ctx);
  if (!c) throw new Error("Falta el proveedor del tablero");
  return c;
}

type Aviso = { n: number; texto: string; error: boolean };
type Confirmacion = { descripcion: string; resolver: (ok: boolean) => void };

export function Proveedor({ me, children }: { me: Me; children: ReactNode }) {
  const cliente = useQueryClient();
  const caps = useMemo(() => capacidades(me), [me]);
  const [aviso, setAviso] = useState<Aviso | null>(null);
  const [confirmacion, setConfirmacion] = useState<Confirmacion | null>(null);
  const [pendientes, setPendientes] = useState<Record<number, readonly Elemento[]>>({});
  const pendientesRef = useRef(pendientes);
  pendientesRef.current = pendientes;
  const contador = useRef(0);

  const anunciar = useCallback((texto: string, error = false) => {
    setAviso({ n: ++contador.current, texto, error });
  }, []);

  const nombreApp = useCallback(
    (clave: string) => me.aplicaciones.find((a) => a.clave === clave)?.nombre ?? clave,
    [me],
  );

  const escribir = useCallback<Contexto["escribir"]>(
    async (descripcion, accion) => {
      if (!caps.confirmaActuar) return accion({});
      const ok = await new Promise<boolean>((resolver) =>
        setConfirmacion({ descripcion, resolver }),
      );
      setConfirmacion(null);
      return ok ? accion({ confirmarActuar: true }) : CANCELADA;
    },
    [caps.confirmaActuar],
  );

  const aplicarDetalle = useCallback(
    (detalle: DetalleTarea) => {
      cliente.setQueryData(["detalle", detalle.id], detalle);
      void cliente.invalidateQueries({ queryKey: ["tareas"] });
    },
    [cliente],
  );

  const registrarPendientes = useCallback((tareaId: number, elementos: readonly Elemento[]) => {
    setPendientes((p) => {
      const siguiente = { ...p };
      if (faltan(elementos).length === 0) delete siguiente[tareaId];
      else siguiente[tareaId] = elementos;
      return siguiente;
    });
  }, []);

  const reintentar = useCallback(
    async (tareaId: number) => {
      const actual = pendientesRef.current[tareaId];
      if (!actual) return;
      const r = await escribir("Subir los pantallazos que faltan", (o) =>
        subirPendientes(
          actual,
          async (e) => {
            await api.subirPantallazo(tareaId, "propuesta", e.archivo, e.tipo, o);
          },
          (e) => mensajeDe(e, true),
          (lista) => registrarPendientes(tareaId, lista),
        ),
      );
      if (r === CANCELADA) return;
      registrarPendientes(tareaId, r);
      void cliente.invalidateQueries({ queryKey: ["detalle", tareaId] });
      void cliente.invalidateQueries({ queryKey: ["tareas"] });
      const quedan = faltan(r).length;
      if (quedan === 0) anunciar("Subida completada. No se ha creado otra tarea.");
      else
        anunciar(`Aún falta subir ${quedan} ${quedan === 1 ? "pantallazo" : "pantallazos"}.`, true);
    },
    [escribir, registrarPendientes, cliente, anunciar],
  );
  const ultimoReintento = useRef(reintentar);
  ultimoReintento.current = reintentar;
  const [reintentando, setReintentando] = useState(false);
  const reintentarSubida = useMemo(() => {
    const unaVez = unaALaVez(async (tareaId: number) => {
      setReintentando(true);
      try {
        await ultimoReintento.current(tareaId);
      } finally {
        setReintentando(false);
      }
    });
    return async (tareaId: number) => void (await unaVez(tareaId));
  }, []);

  const valor = useMemo<Contexto>(
    () => ({
      me,
      caps,
      nombreApp,
      anunciar,
      escribir,
      aplicarDetalle,
      pendientes,
      registrarPendientes,
      reintentarSubida,
      reintentando,
    }),
    [
      me,
      caps,
      nombreApp,
      anunciar,
      escribir,
      aplicarDetalle,
      pendientes,
      registrarPendientes,
      reintentarSubida,
      reintentando,
    ],
  );

  return (
    <Ctx.Provider value={valor}>
      {children}
      <Avisos aviso={aviso} alCaducar={() => setAviso(null)} />
      {confirmacion && (
        <ConfirmarActuar
          me={me}
          descripcion={confirmacion.descripcion}
          onResolver={confirmacion.resolver}
        />
      )}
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

function ConfirmarActuar({
  me,
  descripcion,
  onResolver,
}: {
  me: Me;
  descripcion: string;
  onResolver: (ok: boolean) => void;
}) {
  const actor = me.impersonation?.actor ?? "otra persona";
  return (
    <Dialogo idTitulo="conf-t" clase="dlg" onCerrar={() => onResolver(false)}>
      <div className="dlgp">
        <h2 id="conf-t" tabIndex={-1}>
          Confirme la acción
        </h2>
        <p className="sub" style={{ margin: "6px 0 12px" }}>
          {descripcion}
        </p>
        <div className="note amb">
          <span>
            <b>{actor}</b> está actuando como <b>{me.name}</b>. Este cambio se hará en nombre de{" "}
            {me.name} y quedará registrado con el nombre de ambas personas.
          </span>
        </div>
        <div className="acts" style={{ marginTop: 14 }}>
          <button type="button" className="btn" onClick={() => onResolver(false)}>
            Cancelar
          </button>
          <button type="button" className="btn pri" onClick={() => onResolver(true)}>
            Confirmar y hacer el cambio
          </button>
        </div>
      </div>
    </Dialogo>
  );
}
