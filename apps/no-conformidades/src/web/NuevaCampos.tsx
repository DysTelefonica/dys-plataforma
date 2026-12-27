import { type ChangeEvent, type ReactNode, useEffect, useRef, useState } from "react";
import { CAMPOS_ALTA, type CambioControl, type DatosAlta, type Opcion } from "./alta";

/** El control de cada campo, para enfocarlo desde el resumen. */
export const idDe = (campo: string) => `alta-${campo}`;
export const idError = (campo: string) => `${idDe(campo)}-error`;

export const Obligatorio = () => (
  <span className="req-m" aria-hidden="true">
    *
  </span>
);

/** Un mensaje por cada campo que falta o no vale. */
type Errores = Record<string, string | undefined>;

export const ErrorCampo = ({ campo, errores }: { campo: string; errores: Errores }) =>
  errores[campo] && (
    <span className="err" id={idError(campo)}>
      {errores[campo]}
    </span>
  );

/** Lo que ha puesto otra persona en un campo que también ha cambiado quien edita. */
export type Ajeno = { quien: string; texto: string; usar: () => void };

export const LoAjeno = ({ campo, ajeno }: { campo: string; ajeno: Ajeno | undefined }) =>
  ajeno && (
    <div className="note amb">
      <b id={`${idDe(campo)}-ajeno`}>Lo que ha escrito {ajeno.quien}:</b>
      <span className="texto">{ajeno.texto || "Nada: lo ha dejado vacío."}</span>
      <div>
        <button
          type="button"
          className="btn"
          aria-describedby={`${idDe(campo)}-ajeno`}
          onClick={() => {
            ajeno.usar();
            // El botón desaparece: el foco pasa al campo.
            document.getElementById(idDe(campo))?.focus();
          }}
        >
          Usar este texto
        </button>
      </div>
    </div>
  );

type Props<C extends string> = {
  valores: Record<C, string>;
  errores: Errores;
  campo: C;
  etiqueta: string;
  poner: (cambios: Partial<Record<C, string>>) => void;
  obligatorio?: true | undefined;
  ayuda?: string | undefined;
  /** Lo que le falta sin que impida grabar. */
  falta?: string | false;
  /** Sin él, un texto de una línea o, con `opciones`, una lista. */
  tipo?: "date" | "lineas";
  opciones?: Opcion[];
  /** Lo que se lee en la lista cuando no se ha elegido nada. */
  vacio?: string;
  /** Se ve, pero no se cambia aquí. */
  fijo?: boolean;
  ajeno?: Ajeno | undefined;
};

/** Un campo con su etiqueta, su ayuda y su error. */
export function Campo<C extends string>({
  campo,
  etiqueta,
  poner,
  obligatorio,
  ayuda,
  falta,
  tipo,
  opciones,
  vacio = "Elija…",
  fijo,
  ajeno,
  valores,
  errores,
}: Props<C>) {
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
    disabled: fijo,
    "aria-invalid": errores[campo] ? true : undefined,
    "aria-describedby": descrito.join(" ") || undefined,
    onChange: (e: ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) =>
      poner({ [campo]: e.target.value } as Partial<Record<C, string>>),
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
        <option value="">{vacio}</option>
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
      <LoAjeno campo={campo} ajeno={ajeno} />
    </div>
  );
}

const OTRO = "(otro)";

/** Un valor de una lista o, si no está, escrito a mano. */
export function ListaOTexto<C extends string>({
  otro,
  etiquetaOtro,
  ayudaOtro,
  opciones = [],
  ...props
}: Props<C> & {
  /** La última opción de la lista. */
  otro: string;
  etiquetaOtro: string;
  ayudaOtro?: string;
}) {
  const { campo, valores, errores, poner } = props;
  const [escribiendo, setEscribiendo] = useState(false);
  const texto = useRef<HTMLDivElement>(null);
  // Al elegir «Otro» se sigue escribiendo.
  useEffect(() => {
    if (escribiendo) texto.current?.querySelector("input")?.focus();
  }, [escribiendo]);
  const cambiar = (valor: string) => poner({ [campo]: valor } as Partial<Record<C, string>>);
  // El resumen de errores lleva al campo: el control que manda es el que lleva su nombre.
  const lista = `${campo}-lista`;
  return (
    <div className="bloque">
      <Campo
        {...props}
        {...(escribiendo && {
          campo: lista as C,
          valores: { [lista]: OTRO } as Record<C, string>,
          errores: {},
          ajeno: undefined,
        })}
        opciones={[...opciones, { valor: OTRO, texto: otro }]}
        poner={(cambios) => {
          const [elegido = ""] = Object.values<string | undefined>(cambios);
          setEscribiendo(elegido === OTRO);
          cambiar(elegido === OTRO ? "" : elegido);
        }}
      />
      {escribiendo && (
        <div ref={texto}>
          <Campo
            campo={campo}
            etiqueta={etiquetaOtro}
            ayuda={ayudaOtro}
            valores={valores}
            errores={errores}
            poner={poner}
            obligatorio={props.obligatorio}
            ajeno={props.ajeno}
          />
        </div>
      )}
    </div>
  );
}

/** Una pregunta de «Sí» o «No». */
export function SiNo<C extends string>({
  campo,
  pregunta,
  obligatorio,
  valores,
  errores,
  elegir,
  fijo,
  ajeno,
  ayuda,
  soloNo,
}: Pick<Props<C>, "campo" | "valores" | "errores" | "obligatorio" | "fijo" | "ajeno" | "ayuda"> & {
  pregunta: string;
  elegir: (a: "Sí" | "No") => void;
  /** «Sí» no se puede elegir. */
  soloNo?: boolean;
}) {
  const id = idDe(campo);
  return (
    <div className="fld">
      <div
        role="radiogroup"
        aria-labelledby={`${id}-titulo`}
        aria-required={obligatorio}
        aria-invalid={errores[campo] ? true : undefined}
        aria-describedby={
          [errores[campo] && idError(campo), ayuda && `${id}-ayuda`].filter(Boolean).join(" ") ||
          undefined
        }
      >
        <span className="pregunta" id={`${id}-titulo`}>
          {pregunta} {obligatorio && <Obligatorio />}
        </span>
        <div className="seg">
          {(["Sí", "No"] as const).map((v) => (
            <label key={v}>
              <input
                type="radio"
                name={campo}
                id={v === (soloNo ? "No" : "Sí") ? id : undefined}
                disabled={fijo || (soloNo && v === "Sí")}
                checked={valores[campo] === v}
                onChange={() => elegir(v)}
              />
              {v}
            </label>
          ))}
        </div>
      </div>
      {ayuda && (
        <span className="hint" id={`${id}-ayuda`}>
          {ayuda}
        </span>
      )}
      <ErrorCampo campo={campo} errores={errores} />
      <LoAjeno campo={campo} ajeno={ajeno} />
    </div>
  );
}

/** «¿Requiere control de eficacia?». */
export const RequiereControl = (
  props: DatosAlta &
    Pick<Props<string>, "fijo" | "ajeno"> & { elegir: (a: CambioControl["a"]) => void },
) => (
  <SiNo
    {...props}
    campo="requiereControlEficacia"
    pregunta="¿Requiere control de eficacia?"
    obligatorio={props.fijo ? undefined : true}
  />
);

/** Los mensajes de esos campos; cada línea lleva al suyo. */
export const Lineas = ({
  mensajes,
  de = CAMPOS_ALTA,
}: {
  mensajes: Errores;
  /** Los campos, en el orden en que se rellenan. */
  de?: string[];
}) => (
  <ul>
    {de
      .filter((c) => mensajes[c])
      .map((c) => (
        <li key={c}>
          <a
            href={`#${idDe(c)}`}
            onClick={(e) => {
              e.preventDefault();
              document.getElementById(idDe(c))?.focus();
            }}
          >
            {mensajes[c]}
          </a>
        </li>
      ))}
  </ul>
);

/** Todo lo que falta o no vale; cada línea lleva a su campo. */
export function Resumen({
  valores,
  errores,
  de = CAMPOS_ALTA,
}: {
  valores: Record<string, string>;
  errores: Errores;
  /** Los campos, en el orden en que se rellenan. */
  de?: string[];
}) {
  const campos = de.filter((c) => errores[c]);
  const uno = campos.length === 1;
  // Uno relleno que no vale no falta: hay que corregirlo.
  const faltan = campos.every((c) => !valores[c]?.trim());
  return (
    <section className="note red faltan" aria-labelledby="alta-resumen">
      <b id="alta-resumen">
        No se ha grabado. {faltan ? (uno ? "Falta" : "Faltan") : "Hay que corregir"}{" "}
        {uno ? "un dato" : `${campos.length} datos`}:
      </b>
      <Lineas mensajes={errores} de={de} />
    </section>
  );
}
