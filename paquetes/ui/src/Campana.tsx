import { useEffect, useRef, useState } from "react";
import { TRAZOS_COMUNES, Trazo } from "./Icon";

const fecha = (iso: string) =>
  new Date(iso).toLocaleString("es-ES", { dateStyle: "medium", timeStyle: "short" });

export type DatosCampana = {
  noLeidos: number;
  avisos: { id: number; momento: string; texto: string; leido: boolean }[];
};

export type ConfirmacionPendiente = {
  clave: string;
  id: number;
  aplicacion: string;
  texto: string;
  creadoEn: string;
  caducaEn: string;
};

export type PropsCampana = {
  /** `undefined` mientras no han llegado. */
  datos: DatosCampana | undefined;
  /** Se está marcando uno como leído. */
  leyendo: boolean;
  /** No se ha podido marcar el último. */
  falla: boolean;
  onLeer: (id: number) => void;
  /** Confirmaciones pendientes de aceptar o rechazar por la persona. */
  confirmaciones?: ConfirmacionPendiente[];
  onConfirmar?: (item: ConfirmacionPendiente) => void;
  onRechazar?: (item: ConfirmacionPendiente) => void;
  /** Clave de la confirmación que se está enviando ahora, para deshabilitar sus botones. */
  resolviendoClave?: string | null;
  /** Mensaje de error al confirmar o rechazar una solicitud. */
  errorConfirmacion?: string | null;
};

/** Etiqueta accesible del botón de la campana según avisos sin leer y confirmaciones pendientes. */
export function etiquetaCampana(noLeidos: number, numConfirmaciones: number): string {
  const partes: string[] = [];
  if (numConfirmaciones > 0) {
    partes.push(
      numConfirmaciones === 1
        ? "1 pendiente de confirmar"
        : `${numConfirmaciones} pendientes de confirmar`,
    );
  }
  if (noLeidos > 0) partes.push(`${noLeidos} sin leer`);
  return partes.length > 0 ? `Notificaciones: ${partes.join(", ")}` : "Notificaciones";
}

/** Panel desplegado de la campana: confirmaciones pendientes y avisos recientes. */
export function PanelCampana({
  datos,
  leyendo,
  falla,
  onLeer,
  confirmaciones = [],
  onConfirmar,
  onRechazar,
  resolviendoClave = null,
  errorConfirmacion = null,
}: PropsCampana) {
  const tieneConfirmaciones = confirmaciones.length > 0;
  const hayAvisos = Boolean(datos && datos.avisos.length > 0);

  return (
    <section className="avisos-panel" id="panel-avisos" aria-label="Notificaciones">
      {errorConfirmacion && (
        <p className="avisos-error" role="alert">
          {errorConfirmacion}
        </p>
      )}
      {tieneConfirmaciones && (
        <div className="avisos-confirmaciones">
          <h2 className="avisos-titulo" id="avisos-confirmaciones-titulo">
            Pendientes de confirmar
          </h2>
          <ul aria-labelledby="avisos-confirmaciones-titulo">
            {confirmaciones.map((item) => {
              const ocupado = resolviendoClave === item.clave;
              return (
                <li key={item.clave} className="avisos-confirmacion">
                  <p>{item.texto}</p>
                  <p className="avisos-fechas">
                    <span>
                      Solicitada <time dateTime={item.creadoEn}>{fecha(item.creadoEn)}</time>
                    </span>
                    <span>
                      Caduca <time dateTime={item.caducaEn}>{fecha(item.caducaEn)}</time>
                    </span>
                  </p>
                  <div className="avisos-acciones">
                    <button
                      type="button"
                      className="btn pri sm"
                      disabled={ocupado}
                      onClick={() => onConfirmar?.(item)}
                    >
                      Confirmar
                    </button>
                    <button
                      type="button"
                      className="btn sm avisos-rechazar"
                      disabled={ocupado}
                      onClick={() => onRechazar?.(item)}
                    >
                      Rechazar
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>
        </div>
      )}
      {tieneConfirmaciones && (
        <h2 className="avisos-titulo" id="avisos-lista-titulo">
          Avisos
        </h2>
      )}
      {!hayAvisos ? (
        <p className="avisos-vacio">
          {tieneConfirmaciones ? "Sin otros avisos." : "No tiene avisos."}
        </p>
      ) : (
        <ul aria-labelledby={tieneConfirmaciones ? "avisos-lista-titulo" : undefined}>
          {datos?.avisos.map((a) => (
            <li key={a.id} className={a.leido ? "leido" : undefined}>
              <p>{a.texto}</p>
              <time dateTime={a.momento}>{fecha(a.momento)}</time>
              {!a.leido && (
                <button type="button" onClick={() => onLeer(a.id)} disabled={leyendo}>
                  Marcar como leído
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
      {falla && (
        <p className="avisos-error" role="alert">
          No se ha podido marcar el aviso. Inténtelo de nuevo.
        </p>
      )}
    </section>
  );
}

/** Campana de la cabecera: cuenta de pendientes y avisos sin leer, y un panel con el detalle. */
export function Campana(props: PropsCampana) {
  const { datos, confirmaciones = [] } = props;
  const [abierto, setAbierto] = useState(false);
  const contenedor = useRef<HTMLDivElement>(null);
  const boton = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!abierto) return;
    const alPulsar = (evento: KeyboardEvent) => {
      if (evento.key !== "Escape") return;
      setAbierto(false);
      boton.current?.focus();
    };
    const alHacerClic = (evento: MouseEvent) => {
      if (!contenedor.current?.contains(evento.target as Node)) setAbierto(false);
    };
    document.addEventListener("keydown", alPulsar);
    document.addEventListener("mousedown", alHacerClic);
    return () => {
      document.removeEventListener("keydown", alPulsar);
      document.removeEventListener("mousedown", alHacerClic);
    };
  }, [abierto]);

  const noLeidos = datos?.noLeidos ?? 0;
  const numConfirmaciones = confirmaciones.length;
  const total = noLeidos + numConfirmaciones;

  return (
    <div className="avisos" ref={contenedor}>
      <button
        className="iconbtn"
        type="button"
        ref={boton}
        aria-expanded={abierto}
        aria-controls="panel-avisos"
        onClick={() => setAbierto((a) => !a)}
        title="Notificaciones"
      >
        <Trazo d={TRAZOS_COMUNES.bell} />
        {total > 0 && (
          <span className="avisos-n" aria-hidden="true">
            {total}
          </span>
        )}
        <span className="sr">{etiquetaCampana(noLeidos, numConfirmaciones)}</span>
      </button>
      {abierto && <PanelCampana {...props} />}
    </div>
  );
}
