import { useEffect, useRef, useState } from "react";
import { TRAZOS_COMUNES, Trazo } from "./Icon";

const fecha = (iso: string) =>
  new Date(iso).toLocaleString("es-ES", { dateStyle: "medium", timeStyle: "short" });

export type DatosCampana = {
  noLeidos: number;
  avisos: { id: number; momento: string; texto: string; leido: boolean }[];
};

export type PropsCampana = {
  /** `undefined` mientras no han llegado. */
  datos: DatosCampana | undefined;
  /** Se está marcando uno como leído. */
  leyendo: boolean;
  /** No se ha podido marcar el último. */
  falla: boolean;
  onLeer: (id: number) => void;
};

/** Campana de la cabecera: cuenta de avisos sin leer y un panel con los recientes. Los datos se los da la aplicación. */
export function Campana({ datos, leyendo, falla, onLeer }: PropsCampana) {
  const [abierto, setAbierto] = useState(false);
  const contenedor = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!abierto) return;
    const alPulsar = (evento: KeyboardEvent) => {
      if (evento.key === "Escape") setAbierto(false);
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
  return (
    <div className="avisos" ref={contenedor}>
      <button
        className="iconbtn"
        type="button"
        aria-expanded={abierto}
        aria-controls="panel-avisos"
        onClick={() => setAbierto((a) => !a)}
        title="Notificaciones"
      >
        <Trazo d={TRAZOS_COMUNES.bell} />
        {noLeidos > 0 && (
          <span className="avisos-n" aria-hidden="true">
            {noLeidos}
          </span>
        )}
        <span className="sr">Notificaciones{noLeidos > 0 ? `: ${noLeidos} sin leer` : ""}</span>
      </button>
      {abierto && (
        <section className="avisos-panel" id="panel-avisos" aria-label="Notificaciones">
          {!datos || datos.avisos.length === 0 ? (
            <p className="avisos-vacio">No tienes avisos.</p>
          ) : (
            <ul>
              {datos.avisos.map((a) => (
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
          {falla && <p role="alert">No se ha podido marcar el aviso. Inténtalo de nuevo.</p>}
        </section>
      )}
    </div>
  );
}
