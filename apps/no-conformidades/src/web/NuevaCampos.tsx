import type { ChangeEvent, ReactNode } from "react";
import type { CampoAlta } from "../shared/alta-proyecto";
import { CAMPOS_ALTA, type CambioControl, type DatosAlta, type ValoresAlta } from "./alta";

/** El control de cada campo, para enfocarlo desde el resumen. */
export const idDe = (campo: CampoAlta) => `alta-${campo}`;
export const idError = (campo: CampoAlta) => `${idDe(campo)}-error`;

export const Obligatorio = () => (
  <span className="req-m" aria-hidden="true">
    *
  </span>
);

export const ErrorCampo = ({ campo, errores }: { campo: CampoAlta } & Pick<DatosAlta, "errores">) =>
  errores[campo] && (
    <span className="err" id={idError(campo)}>
      {errores[campo]}
    </span>
  );

type Props = DatosAlta & {
  campo: CampoAlta;
  etiqueta: string;
  poner: (cambios: Partial<ValoresAlta>) => void;
  obligatorio?: true;
  ayuda?: string;
  /** Lo que le falta sin que impida grabar. */
  falta?: string | false;
  /** Sin él, un texto de una línea o, con `opciones`, una lista. */
  tipo?: "date" | "lineas";
  opciones?: { valor: string | number; texto: string }[];
};

/** Un campo con su etiqueta, su ayuda y su error. */
export function Campo({
  campo,
  etiqueta,
  poner,
  obligatorio,
  ayuda,
  falta,
  tipo,
  opciones,
  valores,
  errores,
}: Props) {
  const id = idDe(campo);
  const descrito = [
    errores[campo] && idError(campo),
    ayuda && `${id}-ayuda`,
    falta && `${id}-falta`,
  ].filter(Boolean);
  const comunes = {
    id,
    value: valores[campo],
    required: obligatorio,
    "aria-invalid": errores[campo] ? true : undefined,
    "aria-describedby": descrito.join(" ") || undefined,
    onChange: (e: ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) =>
      poner({ [campo]: e.target.value }),
  };
  let control: ReactNode;
  if (tipo === "lineas") {
    // Al enfocarlo, el navegador solo se asegura de que se vea el cursor: así tampoco lo tapa la barra de grabar.
    control = (
      <textarea {...comunes} onFocus={(e) => e.target.scrollIntoView({ block: "nearest" })} />
    );
  } else if (opciones) {
    control = (
      <select {...comunes}>
        <option value="">Elija…</option>
        {opciones.map((o) => (
          <option key={o.valor} value={o.valor}>
            {o.texto}
          </option>
        ))}
      </select>
    );
  } else control = <input type={tipo ?? "text"} autoComplete="off" {...comunes} />;
  return (
    <div className="fld">
      <label htmlFor={id}>
        {etiqueta} {obligatorio && <Obligatorio />}
      </label>
      {control}
      {ayuda && (
        <span className="hint" id={`${id}-ayuda`}>
          {ayuda}
        </span>
      )}
      {falta && (
        <span className="pendiente" id={`${id}-falta`}>
          {falta}
        </span>
      )}
      <ErrorCampo campo={campo} errores={errores} />
    </div>
  );
}

/** «¿Requiere control de eficacia?». */
export function RequiereControl({
  valores,
  errores,
  elegir,
}: DatosAlta & { elegir: (a: CambioControl["a"]) => void }) {
  const campo = "requiereControlEficacia";
  const id = idDe(campo);
  return (
    <div className="fld">
      <div
        role="radiogroup"
        aria-labelledby={`${id}-titulo`}
        aria-required="true"
        aria-invalid={errores[campo] ? true : undefined}
        aria-describedby={errores[campo] && idError(campo)}
      >
        <span className="pregunta" id={`${id}-titulo`}>
          ¿Requiere control de eficacia? <Obligatorio />
        </span>
        <div className="seg">
          {(["Sí", "No"] as const).map((v) => (
            <label key={v}>
              <input
                type="radio"
                name={campo}
                id={v === "Sí" ? id : undefined}
                checked={valores[campo] === v}
                onChange={() => elegir(v)}
              />
              {v}
            </label>
          ))}
        </div>
      </div>
      <ErrorCampo campo={campo} errores={errores} />
    </div>
  );
}

/** Todo lo que falta o no vale; cada línea lleva a su campo. */
export function Resumen({ valores, errores }: DatosAlta) {
  const campos = CAMPOS_ALTA.filter((c) => errores[c]);
  const uno = campos.length === 1;
  // Uno relleno que no vale no falta: hay que corregirlo.
  const faltan = campos.every((c) => !valores[c].trim());
  return (
    <section className="note red faltan" aria-labelledby="alta-resumen">
      <b id="alta-resumen">
        No se ha grabado. {faltan ? (uno ? "Falta" : "Faltan") : "Hay que corregir"}{" "}
        {uno ? "un dato" : `${campos.length} datos`}:
      </b>
      <ul>
        {campos.map((c) => (
          <li key={c}>
            <a
              href={`#${idDe(c)}`}
              onClick={(e) => {
                e.preventDefault();
                document.getElementById(idDe(c))?.focus();
              }}
            >
              {errores[c]}
            </a>
          </li>
        ))}
      </ul>
    </section>
  );
}
