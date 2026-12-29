import { type FocusEvent, type KeyboardEvent, useEffect, useId, useRef, useState } from "react";
import {
  aplicarTema,
  guardarPreferenciaTema,
  iniciarTema,
  leerPreferenciaTema,
  type PreferenciaTema,
  resolverTema,
} from "./tema";

export const OPCIONES_TEMA: readonly { valor: PreferenciaTema; etiqueta: string }[] = [
  { valor: "sistema", etiqueta: "Como el equipo" },
  { valor: "claro", etiqueta: "Claro" },
  { valor: "oscuro", etiqueta: "Oscuro" },
];

const TRAZO_TEMA: Record<PreferenciaTema, string> = {
  sistema: "M3 5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z M8 21h8 M12 17v4",
  claro:
    "M12 7a5 5 0 1 0 0 10a5 5 0 1 0 0-10z M12 2v2 M12 20v2 M4.93 4.93l1.41 1.41 M17.66 17.66l1.41 1.41 M2 12h2 M20 12h2 M6.34 17.66l-1.41 1.41 M19.07 4.93l-1.41 1.41",
  oscuro: "M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z",
};

function IconoTema({ tipo }: { tipo: PreferenciaTema }) {
  return (
    <svg
      className="ic"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      <path d={TRAZO_TEMA[tipo]} />
    </svg>
  );
}

/** Calcula el siguiente índice al navegar el menú de tema con teclado. */
export function siguienteIndiceTema(actual: number, tecla: string, total: number): number | null {
  if (total <= 0) return null;
  if (tecla === "ArrowDown") return (actual + 1) % total;
  if (tecla === "ArrowUp") return (actual - 1 + total) % total;
  if (tecla === "Home") return 0;
  if (tecla === "End") return total - 1;
  return null;
}

export function PanelTema({
  id,
  preferencia,
  onElegir,
  onTeclaOpcion,
}: {
  id: string;
  preferencia: PreferenciaTema;
  onElegir: (nueva: PreferenciaTema) => void;
  onTeclaOpcion?: (indice: number, evento: KeyboardEvent<HTMLButtonElement>) => void;
}) {
  return (
    <div className="tema-panel" id={id} role="menu" aria-label="Elegir tema">
      {OPCIONES_TEMA.map((opcion, indice) => {
        const activa = opcion.valor === preferencia;
        return (
          <button
            key={opcion.valor}
            type="button"
            role="menuitemradio"
            aria-checked={activa}
            className="tema-opcion"
            onClick={() => onElegir(opcion.valor)}
            onKeyDown={(evento) => onTeclaOpcion?.(indice, evento)}
          >
            <IconoTema tipo={opcion.valor} />
            <span>{opcion.etiqueta}</span>
          </button>
        );
      })}
    </div>
  );
}

export type PropsSelectorTema = {
  /** Variante visual: `"cabecera"` sobre la barra corporativa o `"superficie"` en pantallas de acceso. */
  variante?: "cabecera" | "superficie";
  /** Muestra la etiqueta junto al icono (útil en pantallas de inicio de sesión). */
  mostrarEtiqueta?: boolean;
  /** Preferencia inicial opcional para renderizado determinista o pruebas. */
  preferenciaInicial?: PreferenciaTema;
  /** Aviso al cambiar de preferencia. */
  onCambio?: (preferencia: PreferenciaTema) => void;
};

/**
 * Selector accesible de tres opciones («Como el equipo», «Claro», «Oscuro»).
 * Se cierra con Escape (devolviendo el foco al botón), al pulsar fuera o al elegir una opción.
 */
export function SelectorTema({
  variante = "cabecera",
  mostrarEtiqueta = false,
  preferenciaInicial,
  onCambio,
}: PropsSelectorTema) {
  const panelId = useId();
  const [preferencia, setPreferencia] = useState<PreferenciaTema>(
    () => preferenciaInicial ?? leerPreferenciaTema(),
  );
  const [abierto, setAbierto] = useState(false);
  const contenedor = useRef<HTMLDivElement>(null);
  const boton = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    return iniciarTema();
  }, []);

  useEffect(() => {
    if (!abierto) return;
    const alPulsar = (evento: globalThis.KeyboardEvent) => {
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

  const alSalirElFoco = (evento: FocusEvent<HTMLDivElement>) => {
    const destino = evento.relatedTarget;
    if (destino instanceof Node && !evento.currentTarget.contains(destino)) setAbierto(false);
  };

  const elegir = (nueva: PreferenciaTema) => {
    setPreferencia(nueva);
    guardarPreferenciaTema(nueva);
    aplicarTema(resolverTema(nueva));
    onCambio?.(nueva);
    setAbierto(false);
    boton.current?.focus();
  };

  const alTeclaOpcion = (indice: number, evento: KeyboardEvent<HTMLButtonElement>) => {
    const siguiente = siguienteIndiceTema(indice, evento.key, OPCIONES_TEMA.length);
    if (siguiente === null) return;
    evento.preventDefault();
    const botones =
      contenedor.current?.querySelectorAll<HTMLButtonElement>('[role="menuitemradio"]');
    botones?.[siguiente]?.focus();
  };

  const etiquetaActual =
    OPCIONES_TEMA.find((o) => o.valor === preferencia)?.etiqueta ?? "Como el equipo";
  const claseBoton =
    variante === "superficie"
      ? "tema-btn tema-btn-superficie"
      : mostrarEtiqueta
        ? "tema-btn tema-btn-texto"
        : "iconbtn tema-btn";

  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: solo recoge el cambio de foco de sus hijos interactivos.
    <div
      className={variante === "superficie" ? "tema-wrap tema-wrap-superficie" : "tema-wrap"}
      ref={contenedor}
      onBlur={alSalirElFoco}
    >
      <button
        type="button"
        ref={boton}
        className={claseBoton}
        aria-haspopup="menu"
        aria-expanded={abierto}
        aria-controls={panelId}
        aria-label={`Tema: ${etiquetaActual}`}
        title={`Tema: ${etiquetaActual}`}
        onClick={() => setAbierto((a) => !a)}
      >
        <IconoTema tipo={preferencia} />
        {mostrarEtiqueta ? (
          <span>{etiquetaActual}</span>
        ) : (
          <span className="sr">Tema: {etiquetaActual}</span>
        )}
      </button>
      {abierto && (
        <PanelTema
          id={panelId}
          preferencia={preferencia}
          onElegir={elegir}
          onTeclaOpcion={alTeclaOpcion}
        />
      )}
    </div>
  );
}
