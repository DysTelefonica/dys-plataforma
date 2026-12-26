import { useEffect, useRef, useState } from "react";
import type { Busqueda, CambiosDe, ClaveDe, ConsultaBase } from "./definir-busqueda";

const ESPERA_MS = 300;

/** Busca al dejar de escribir, sin pisar lo que se sigue escribiendo. */
function CampoTexto({
  id,
  valor,
  alCambiar,
}: {
  id: string;
  valor: string;
  alCambiar: (valor: string) => void;
}) {
  const [texto, setTexto] = useState(valor);
  const enviado = useRef(valor);
  useEffect(() => {
    // Ha cambiado desde fuera: se ha quitado el filtro o se ha vuelto atrás.
    if (valor === enviado.current) return;
    enviado.current = valor;
    setTexto(valor);
  }, [valor]);
  useEffect(() => {
    const nuevo = texto.trim();
    if (nuevo === enviado.current) return;
    const espera = setTimeout(() => {
      enviado.current = nuevo;
      alCambiar(nuevo);
    }, ESPERA_MS);
    return () => clearTimeout(espera);
  }, [texto, alCambiar]);
  return (
    <input
      id={id}
      type="search"
      maxLength={200}
      autoComplete="off"
      value={texto}
      onChange={(e) => setTexto(e.target.value)}
    />
  );
}

type Props<C extends ConsultaBase, O> = {
  busqueda: Busqueda<C, O>;
  consulta: C;
  opciones: O;
  /** `escribiendo`: no merece una entrada propia en el historial. */
  cambiar: (cambios: CambiosDe<C>, escribiendo?: boolean) => void;
};

function Campo<C extends ConsultaBase, O>({
  busqueda,
  clave,
  consulta,
  opciones,
  cambiar: enviar,
}: Props<C, O> & { clave: ClaveDe<C> }) {
  const { etiqueta, vacio, valores } = busqueda.filtros[clave];
  const cambiar = (nuevo: string, escribiendo = false) =>
    enviar({ [clave]: nuevo } as CambiosDe<C>, escribiendo);
  const id = `f-${clave}`;
  const valor = String(consulta[clave] ?? "");
  const lista = valores?.(opciones);
  return (
    <div className="cp">
      <label htmlFor={id}>{etiqueta}</label>
      {lista ? (
        <select id={id} value={valor} onChange={(e) => cambiar(e.target.value)}>
          <option value="">{vacio}</option>
          {/* La dirección puede traer uno que no está en la lista, como el código de una NC borrada. */}
          {valor && !lista.some((v) => String(v.valor) === valor) && <option>{valor}</option>}
          {lista.map((v) => (
            <option key={v.valor} value={v.valor}>
              {v.texto}
            </option>
          ))}
        </select>
      ) : (
        <CampoTexto id={id} valor={valor} alCambiar={(t) => cambiar(t, true)} />
      )}
    </div>
  );
}

export function BuscarFiltros<C extends ConsultaBase, O>(props: Props<C, O>) {
  const { claves, principales } = props.busqueda;
  const [abiertos, setAbiertos] = useState(false);
  return (
    <section className="card filtros" aria-label="Filtros">
      <div className="fijos">
        {principales.map((clave) => (
          <Campo key={clave} clave={clave} {...props} />
        ))}
        <button
          type="button"
          className="btn"
          aria-expanded={abiertos}
          aria-controls="mas-filtros"
          onClick={() => setAbiertos(!abiertos)}
        >
          {abiertos ? "Menos filtros" : "Más filtros"}
        </button>
      </div>
      <div className="mas" id="mas-filtros" hidden={!abiertos}>
        {claves
          .filter((clave) => !principales.includes(clave))
          .map((clave) => (
            <Campo key={clave} clave={clave} {...props} />
          ))}
      </div>
    </section>
  );
}
