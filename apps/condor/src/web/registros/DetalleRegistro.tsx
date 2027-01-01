import { Fragment, useEffect, useId, useRef } from "react";
import type { Linea, Registro } from "./definiciones";
import { fechaYHora, textoDe } from "./TablaRegistro";

type Props<Fila extends Linea> = {
  registro: Registro<Fila>;
  fila: Fila;
  alCerrar: () => void;
};

/**
 * Everything that a line has. It is a dialog with its own copy of the line: the list loads again on coming
 * back to the tab, as after pasting the text somewhere else, and a new line would move an unfolded one.
 */
export function DetalleRegistro<Fila extends Linea>({ registro, fila, alCerrar }: Props<Fila>) {
  const dialogo = useRef<HTMLDialogElement>(null);
  const id = useId();
  useEffect(() => dialogo.current?.showModal(), []);

  const datos = registro.campos.map((campo) => ({ ...campo, valor: textoDe(fila, campo.clave) }));
  const enCuadro = datos.filter(({ largo, valor }) => largo && valor !== "N/A");

  return (
    <dialog ref={dialogo} className="reg-detalle" aria-labelledby={id} onClose={alCerrar}>
      <div className="dh">
        <h2 id={id}>Detalle del {registro.singular}</h2>
        <button type="button" className="btn sm x" onClick={() => dialogo.current?.close()}>
          Cerrar
        </button>
      </div>
      <div className="db">
        <p className="sub">
          Puede contener datos personales y rutas internas: revíselo antes de copiarlo fuera de
          Condor.
        </p>
        <dl className="sol-kv">
          <dt>N.º de línea</dt>
          <dd>{fila.id}</dd>
          <dt>Fecha y hora</dt>
          <dd>{fechaYHora(fila.fecha)}</dd>
          {datos
            .filter((dato) => !enCuadro.includes(dato))
            .map(({ etiqueta, valor }) => (
              <Fragment key={etiqueta}>
                <dt>{etiqueta}</dt>
                <dd className="sol-texto">{valor}</dd>
              </Fragment>
            ))}
        </dl>
        {/* In a box, Ctrl+A takes that text only and whole, with its line breaks. */}
        {enCuadro.map(({ etiqueta, clave }) => (
          <div key={etiqueta} className="sol-campo">
            <label htmlFor={`${id}${clave}`}>{etiqueta}</label>
            {/* Without `autoComplete`, the browser can keep the text with the history of the tab. */}
            <textarea
              id={`${id}${clave}`}
              readOnly
              rows={4}
              autoComplete="off"
              value={String(fila[clave])}
            />
          </div>
        ))}
      </div>
    </dialog>
  );
}
