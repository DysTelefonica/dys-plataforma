import { type FocusEvent, useEffect, useRef, useState } from "react";
import { TRAZOS_COMUNES, Trazo } from "./Icon";
import { IconoAplicacion } from "./IconoAplicacion";
import type { AplicacionMarco } from "./marco";

export type PropsSelectorAplicaciones = {
  /** Nombre de la aplicación abierta. */
  nombre: string;
  /** Clave de la aplicación abierta; `null` en la Lanzadera, que no está en su propia lista. */
  clave: string | null;
  /** Las de la persona, en el orden en que se enseñan. */
  aplicaciones: AplicacionMarco[];
};

/** El panel desplegado: el inicio de la Lanzadera y las aplicaciones de la persona. Solo pinta lo que recibe. */
export function PanelAplicaciones({
  clave,
  aplicaciones,
  onElegir,
}: {
  clave: string | null;
  aplicaciones: AplicacionMarco[];
  /** Se elige un enlace: el selector se cierra. */
  onElegir: () => void;
}) {
  return (
    <section className="apps-panel" id="panel-aplicaciones" aria-label="Aplicaciones">
      <a className="apps-item" href="/" onClick={onElegir}>
        <IconoAplicacion clave="lanzadera" />
        <span>Inicio de la Lanzadera</span>
      </a>
      {aplicaciones.length > 0 && (
        <>
          <p className="eyebrow" id="apps-titulo">
            Tus aplicaciones
          </p>
          <ul aria-labelledby="apps-titulo">
            {aplicaciones.map((app) => {
              const icono = <IconoAplicacion clave={app.clave} />;
              if (!app.url) {
                return (
                  <li key={app.clave}>
                    <span className="apps-item">
                      {icono}
                      <span>
                        {app.nombre}
                        <small>En Access</small>
                      </span>
                    </span>
                  </li>
                );
              }
              const abierta = app.clave === clave;
              return (
                <li key={app.clave}>
                  <a
                    className="apps-item"
                    href={app.url}
                    aria-current={abierta ? "true" : undefined}
                    onClick={onElegir}
                  >
                    {icono}
                    <span>
                      {app.nombre}
                      {abierta && <small>Abierta</small>}
                    </span>
                  </a>
                </li>
              );
            })}
          </ul>
        </>
      )}
    </section>
  );
}

/**
 * El botón de la cabecera para cambiar de aplicación, en el sitio de la marca. Los enlaces son `<a href>`: otra
 * aplicación es otra página. Se cierra con Escape (y devuelve el foco al botón), al pulsar fuera, al salir el foco y
 * al elegir.
 */
export function SelectorAplicaciones({ nombre, clave, aplicaciones }: PropsSelectorAplicaciones) {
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

  // Solo si el foco pasa a otro elemento: un clic en un hueco del panel no lo deja en ninguno y no debe cerrarlo.
  const alSalirElFoco = (evento: FocusEvent<HTMLDivElement>) => {
    const destino = evento.relatedTarget;
    if (destino instanceof Node && !evento.currentTarget.contains(destino)) setAbierto(false);
  };

  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: solo recoge el cambio de foco de sus hijos, que ya son interactivos.
    <div className="cambio-app" ref={contenedor} onBlur={alSalirElFoco}>
      <button
        className="cambio"
        type="button"
        ref={boton}
        aria-expanded={abierto}
        aria-controls="panel-aplicaciones"
        onClick={() => setAbierto((a) => !a)}
      >
        <span className="logo">
          <IconoAplicacion clave={clave ?? "lanzadera"} />
        </span>
        <span className="sr">Cambiar de aplicación. Está en </span>
        {nombre}
        <Trazo d={TRAZOS_COMUNES.down} />
      </button>
      {abierto && (
        <PanelAplicaciones
          clave={clave}
          aplicaciones={aplicaciones}
          onElegir={() => setAbierto(false)}
        />
      )}
    </div>
  );
}
