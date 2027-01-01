import { useId, useState } from "react";
import { Selector } from "../solicitudes/FiltrosSolicitudes";
import { o } from "../solicitudes/formato";
import type { Linea, Registro } from "./definiciones";
import type { Filtros } from "./filtros";

type Props<Fila extends Linea> = {
  registro: Registro<Fila>;
  filtros: Filtros;
  /** Undefined while loading and after an error. */
  opciones: Record<string, string[]> | undefined;
  /** What is wrong with the typed filter. */
  aviso: string | undefined;
  cambiar: (cambios: Filtros) => void;
  quitar: () => void;
};

/** Filters of `frmVerLogCambios` and `frmVerLogErrores` at 26be0a2. */
export function FiltrosRegistro<Fila extends Linea>(props: Props<Fila>) {
  const { registro, filtros, opciones, aviso, cambiar, quitar } = props;
  const { campo, etiqueta } = registro.texto;
  const id = useId();
  const enDireccion = filtros[campo] ?? "";
  const [texto, setTexto] = useState(enDireccion);
  const [aplicado, setAplicado] = useState(enDireccion);
  // The URL changed from outside: back or forward.
  if (enDireccion !== aplicado) {
    setAplicado(enDireccion);
    setTexto(enDireccion);
  }
  // As in the Access, what is typed counts from any control.
  const aplicar = (cambios: Filtros = {}) => cambiar({ [campo]: texto.trim(), ...cambios });

  /** Also the one of a shared link that is no longer in use: without it, the list would read «Todos». */
  const valoresDe = (valores: string, elegido: string | undefined) => {
    const enUso = opciones?.[valores] ?? [];
    return elegido && !enUso.includes(elegido) ? [...enUso, elegido] : enUso;
  };

  return (
    <search
      className="sol-filtros reg-filtros"
      aria-label={`Filtros del ${registro.titulo.toLowerCase()}`}
    >
      <h2>Filtros</h2>
      {registro.listas.map((lista) => (
        <Selector
          key={lista.campo}
          etiqueta={lista.etiqueta}
          valor={filtros[lista.campo]}
          opciones={valoresDe(lista.valores, filtros[lista.campo]).map((valor) => ({
            id: valor,
            nombre: o(valor),
          }))}
          alCambiar={(valor) => aplicar({ [lista.campo]: valor })}
        />
      ))}
      <form
        className="sol-campo"
        onSubmit={(e) => {
          e.preventDefault();
          aplicar();
        }}
      >
        <label htmlFor={id}>{etiqueta}</label>
        <div className="reg-busqueda">
          <input
            id={id}
            type="search"
            inputMode={registro.texto.aviso ? "numeric" : undefined}
            maxLength={120}
            autoComplete="off"
            value={texto}
            aria-invalid={aviso ? true : undefined}
            aria-describedby={aviso ? `${id}aviso` : undefined}
            onChange={(e) => {
              setTexto(e.target.value);
              if (!e.target.value && enDireccion) aplicar({ [campo]: "" });
            }}
          />
          <button type="submit" className="btn sm">
            Buscar
          </button>
        </div>
        {aviso && (
          <p id={`${id}aviso`} className="err" role="alert">
            {aviso}
          </p>
        )}
      </form>
      <button
        type="button"
        className="btn sm"
        onClick={() => {
          setTexto("");
          quitar();
        }}
      >
        Quitar filtros
      </button>
    </search>
  );
}
