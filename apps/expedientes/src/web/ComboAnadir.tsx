import { useEffect, useId, useMemo, useState } from "react";
import { type EstadoCombo, filtrarOpciones, type OpcionCombo, pulsar } from "./combo-anadir";

const CERRADO: EstadoCombo = { abierto: false, activa: -1 };

/*
 * Combo de la pestaña Entidades que añade la fila al ELEGIRLA (`AfterUpdate` del Access, L12 de
 * odd/tasks/fase3-catalogos.md). Es un `combobox` ARIA de lista filtrable (patrón APG «list autocomplete»): recorrer la
 * lista con las flechas solo resalta una opción; añaden `Intro` y el clic. Un `<select>` nativo con `onChange` añadiría
 * una fila por cada flecha pulsada con la lista cerrada (WCAG 3.2.2, cambio de contexto al introducir datos). `Escape`,
 * `Tab` y salir del campo cierran la lista sin elegir y vacían lo escrito, como el combo del Access vuelve a `Null`
 * tras añadir; tras elegir, el foco se queda en el campo.
 */
export function ComboAnadir({
  etiqueta,
  opciones,
  ocupado,
  onElegir,
}: {
  /** Nombre accesible del campo («Añadir PECAL»). */
  etiqueta: string;
  opciones: OpcionCombo[];
  /** Hay una escritura en curso: no se elige otra fila, pero el campo no se deshabilita para no perder el foco. */
  ocupado: boolean;
  onElegir: (id: number) => void;
}) {
  const base = useId();
  const [texto, setTexto] = useState("");
  const [estado, setEstado] = useState<EstadoCombo>(CERRADO);
  const filtradas = useMemo(() => filtrarOpciones(opciones, texto), [opciones, texto]);
  const idOpcion = (i: number) => `${base}-op-${i}`;
  const lista = `${base}-lista`;

  useEffect(() => {
    if (estado.activa >= 0) {
      document.getElementById(`${base}-op-${estado.activa}`)?.scrollIntoView({ block: "nearest" });
    }
  }, [base, estado.activa]);

  const elegir = (opcion: OpcionCombo) => {
    setTexto("");
    setEstado(CERRADO);
    if (!ocupado) onElegir(opcion.id);
  };

  const cerrar = () => {
    setTexto("");
    setEstado(CERRADO);
  };

  return (
    <div className="fe-combo">
      <label className="sr" htmlFor={`${base}-campo`}>
        {etiqueta}
      </label>
      <input
        id={`${base}-campo`}
        className="fe-select fe-combo-campo"
        type="text"
        role="combobox"
        aria-expanded={estado.abierto}
        aria-controls={lista}
        aria-autocomplete="list"
        aria-activedescendant={
          estado.abierto && estado.activa >= 0 ? idOpcion(estado.activa) : undefined
        }
        autoComplete="off"
        placeholder="Seleccionar…"
        value={texto}
        aria-busy={ocupado}
        disabled={opciones.length === 0}
        onChange={(evento) => {
          setTexto(evento.target.value);
          setEstado({ abierto: true, activa: -1 });
        }}
        onClick={() =>
          setEstado((actual) => (actual.abierto ? CERRADO : { abierto: true, activa: -1 }))
        }
        onBlur={cerrar}
        onKeyDown={(evento) => {
          if (evento.nativeEvent.isComposing) return;
          const resultado = pulsar(estado, evento.key, filtradas.length);
          if (resultado.consumida) evento.preventDefault();
          setEstado(resultado.estado);
          if (evento.key === "Escape" && estado.abierto) setTexto("");
          const elegida = resultado.elegir === null ? undefined : filtradas[resultado.elegir];
          if (elegida) elegir(elegida);
        }}
      />
      {estado.abierto &&
        (filtradas.length === 0 ? (
          <p
            className="fe-combo-lista fe-combo-vacio"
            role="status"
            onMouseDown={(evento) => evento.preventDefault()}
          >
            Sin coincidencias
          </p>
        ) : (
          // El clic se queda en el listbox (también en su barra de desplazamiento): sin esto el campo perdería el foco y cerraría la lista.
          <div
            className="fe-combo-lista"
            id={lista}
            role="listbox"
            aria-label={`Opciones de ${etiqueta}`}
            onMouseDown={(evento) => evento.preventDefault()}
          >
            {filtradas.map((opcion, i) => (
              // biome-ignore lint/a11y/useKeyWithClickEvents: el teclado elige desde el campo (aria-activedescendant + Intro)
              <div
                key={opcion.id}
                id={idOpcion(i)}
                role="option"
                tabIndex={-1}
                aria-selected={i === estado.activa}
                className={i === estado.activa ? "act" : undefined}
                onClick={() => elegir(opcion)}
              >
                {opcion.texto}
              </div>
            ))}
          </div>
        ))}
    </div>
  );
}
