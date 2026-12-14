import { type FormEvent, useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router";
import { Icon } from "./Icon";

/** Búsqueda rápida del panel: lleva a la bandeja con `q`; la tecla «/» enfoca el campo. */
export function BusquedaRapida() {
  const navigate = useNavigate();
  const [texto, setTexto] = useState("");
  const campo = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const alPulsar = (evento: KeyboardEvent) => {
      const el = document.activeElement;
      const escribiendo =
        el instanceof HTMLInputElement ||
        el instanceof HTMLTextAreaElement ||
        el instanceof HTMLSelectElement ||
        (el instanceof HTMLElement && el.isContentEditable);
      const { key, ctrlKey, metaKey, altKey } = evento;
      if (key !== "/" || ctrlKey || metaKey || altKey || escribiendo) return;
      evento.preventDefault();
      campo.current?.focus();
    };
    document.addEventListener("keydown", alPulsar);
    return () => document.removeEventListener("keydown", alPulsar);
  }, []);

  const buscar = (evento: FormEvent) => {
    evento.preventDefault();
    const q = texto.trim();
    navigate(q ? `/bandeja?q=${encodeURIComponent(q)}` : "/bandeja");
  };

  return (
    <search className="card qs">
      <form className="qsf" onSubmit={buscar}>
        <div className="f">
          <label className="qs-l" htmlFor="q">
            Buscar expediente por código, título u órgano de contratación
          </label>
          <Icon nombre="search" />
          <input
            className="qs-i"
            id="q"
            ref={campo}
            type="search"
            value={texto}
            onChange={(evento) => setTexto(evento.target.value)}
            placeholder="Ej. EXP-2026-0412 o «radar de vigilancia»"
            autoComplete="off"
          />
        </div>
        <button className="btn pri qs-b" type="submit">
          Buscar
        </button>
        <span className="org">
          Atajo: <kbd>/</kbd>
        </span>
      </form>
    </search>
  );
}
