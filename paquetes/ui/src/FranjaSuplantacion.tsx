import { Fragment, type ReactNode, useLayoutEffect, useRef } from "react";
import { type Enlace, enlaceHtml } from "./enlace";
import { TRAZOS_COMUNES, Trazo } from "./Icon";

export const mmss = (segundos: number) => {
  const m = Math.floor(segundos / 60);
  const s = segundos % 60;
  return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
};

const primerNombre = (nombre: string) => nombre.split(" ")[0] ?? nombre;

export type PropsFranja = {
  modo: "ver" | "actuar";
  /** Nombre de la persona a la que se ve o como la que se actúa. */
  sujeto: string;
  motivo?: string;
  /** Segundos que quedan; `null` si no hay fin previsto. */
  segundos: number | null;
  /** Texto para el lector de pantalla cuando queda poco. */
  aviso: string;
  /** Se pulsa «Actuar como»; solo se ofrece en «Ver como». */
  onActuar?: () => void;
  /** Sin esta función no hay botón de salir. */
  onSalir?: () => void;
  saliendo?: boolean;
  /** Mensaje de lo que ha fallado al salir. */
  error?: string;
  /** Un enlace en lugar de los botones, cuando la suplantación la gestiona otra aplicación. */
  enlaceSalida?: { destino: string; texto: string };
  /** Pestañas de administración; sin ellas no hay barra. */
  pestanas?: { destino: string; exacto?: boolean; contenido: ReactNode }[];
  /** Cómo pintar los enlaces de las pestañas; por defecto, un `<a href>`. */
  enlace?: Enlace;
  /** Al final de la franja: el diálogo de «Actuar como». */
  children?: ReactNode;
};

/** La franja fija de «Ver como» y «Actuar como». Solo pinta lo que recibe. */
export function FranjaSuplantacion({
  modo,
  sujeto,
  motivo,
  segundos,
  aviso,
  onActuar,
  onSalir,
  saliendo = false,
  error,
  enlaceSalida,
  pestanas,
  enlace = enlaceHtml,
  children,
}: PropsFranja) {
  const contenedor = useRef<HTMLDivElement>(null);
  const modoActuar = modo === "actuar";

  // Altura del bloque fijo, para que el lateral y el contenido la descuenten.
  useLayoutEffect(() => {
    const el = contenedor.current;
    if (!el) return;
    const medir = () => document.documentElement.style.setProperty("--bh", `${el.offsetHeight}px`);
    medir();
    const observador = new ResizeObserver(medir);
    observador.observe(el);
    return () => {
      observador.disconnect();
      document.documentElement.style.removeProperty("--bh");
    };
  }, []);

  const cuenta = segundos !== null && (
    <time role="timer" aria-live="off" dateTime={`PT${segundos}S`}>
      {mmss(segundos)}
    </time>
  );

  return (
    <div className="vtop" ref={contenedor}>
      <section
        className={modoActuar ? "vbar actuar" : "vbar"}
        aria-label={
          modoActuar
            ? "Suplantación activa: actuando como otra persona"
            : "Suplantación activa: solo lectura"
        }
      >
        <span className="vic">
          <Trazo d={modoActuar ? TRAZOS_COMUNES.alert : TRAZOS_COMUNES.eye} tam="lg" />
        </span>
        <p className="vtx" id="vtx">
          {modoActuar ? (
            <>
              Actuando como <b>{sujeto}</b> · cada acción queda firmada con tu usuario
            </>
          ) : (
            <>
              Estás viendo como <b>{sujeto}</b>
            </>
          )}{" "}
          {motivo !== undefined && (
            <>
              · Motivo: <b>{motivo}</b>
            </>
          )}
          {!modoActuar && (
            <>
              {" "}
              · <b>Solo lectura</b>
            </>
          )}{" "}
          {cuenta && <>· quedan {cuenta}</>}
        </p>
        {enlaceSalida ? (
          <a className="vexit" href={enlaceSalida.destino}>
            {enlaceSalida.texto}
          </a>
        ) : (
          <>
            {!modoActuar && onActuar && (
              <button className="vexit actuar-btn" type="button" onClick={onActuar}>
                Actuar como {primerNombre(sujeto)}
              </button>
            )}
            {onSalir && (
              <button
                className="vexit"
                type="button"
                onClick={onSalir}
                disabled={saliendo}
                aria-busy={saliendo}
              >
                Salir
              </button>
            )}
          </>
        )}
        {error && (
          <span className="vtx" role="alert">
            {error}
          </span>
        )}
      </section>
      <p className="sr" role="status" aria-live="polite">
        {aviso}
      </p>
      {pestanas && (
        <nav className="vtabs" aria-label="Administración">
          <span className="vlab">Administración</span>
          {pestanas.map(({ destino, exacto, contenido }) => (
            <Fragment key={destino}>{enlace({ destino, exacto, children: contenido })}</Fragment>
          ))}
        </nav>
      )}
      {children}
    </div>
  );
}
