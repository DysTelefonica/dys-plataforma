import { type KeyboardEvent, useEffect, useId, useRef, useState } from "react";
import { type Enlace, enlaceHtml } from "./enlace";
import { TRAZOS_COMUNES, Trazo } from "./Icon";
import {
  type Boton,
  type Campo,
  type Destino,
  type Elemento,
  loVe,
  nombreDe,
  type Pantalla,
  type Seccion,
  seccionesPara,
  type Tabla,
} from "./pantallas";

type Props = {
  pantalla: Pantalla;
  /** El perfil de quien mira: no se pinta lo que su Access no le deja hacer. */
  rol: string;
  /** Nombre de la aplicación, encima del título. */
  aplicacion: string;
  /** La capacidad por la que se ha llegado: se dice arriba y se señala dentro. */
  buscada?: Omit<Destino, "pantalla"> & { nombre: string };
  /** La dirección de otra pantalla pendiente. */
  rutaDe: (pantalla: string) => string;
  enlace?: Enlace;
  /** El enlace para salir. En una ventana, a dónde se va al cerrarla. */
  volver?: { destino: string; nombre: string };
  /** Se ve debajo de una ventana, que es la que lleva el aviso. */
  deFondo?: boolean;
  /** Obligatorio en una ventana: la cierran Esc, la cruz y «Cerrar». */
  onCerrar?: () => void;
};

type Pintar = Pick<Props, "rutaDe"> & { enlace: Enlace; marca: readonly string[] };

const ICONO_CAMPO = { fecha: "calendario", lista: "down" } as const;
const CALENDARIO = "M5 6h14v14H5z M5 10h14 M9 3v4 M15 3v4";
const TIPOS = {
  texto: "",
  fecha: "fecha",
  lista: "lista",
  casilla: "casilla",
  nota: "texto largo",
};

const Senal = ({ visible }: { visible: boolean }) =>
  visible ? <small className="pp-senal">Señalado</small> : null;

const clase = (base: string, marcado: boolean) => (marcado ? `${base} pp-marcado` : base);

function CampoPintado({ campo, marcado }: { campo: Campo; marcado: boolean }) {
  const icono = campo.tipo === "fecha" || campo.tipo === "lista" ? ICONO_CAMPO[campo.tipo] : null;
  return (
    <li className={clase(campo.ancho ? "pp-campo ancho" : "pp-campo", marcado)}>
      <span className="pp-etiqueta">
        {campo.campo}
        {TIPOS[campo.tipo] && <span className="sr"> ({TIPOS[campo.tipo]})</span>}
        <Senal visible={marcado} />
      </span>
      <span className={`pp-caja ${campo.tipo}`} aria-hidden="true">
        {icono && <Trazo d={icono === "down" ? TRAZOS_COMUNES.down : CALENDARIO} tam="sm" />}
      </span>
    </li>
  );
}

function TablaPintada({ tabla, marcado }: { tabla: Tabla; marcado: boolean }) {
  const id = useId();
  return (
    <div className={clase("pp-tabla", marcado)}>
      <p className="pp-etiqueta" id={id}>
        {tabla.tabla}
        <Senal visible={marcado} />
      </p>
      {tabla.columnas.length > 0 ? (
        // biome-ignore lint/a11y/noNoninteractiveTabindex: se desplaza en horizontal, también con el teclado.
        <section className="tblw" aria-labelledby={id} tabIndex={0}>
          <table className="tbl" aria-labelledby={id}>
            <thead>
              <tr>
                {tabla.columnas.map((columna) => (
                  <th key={columna} scope="col">
                    {columna}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              <tr>
                <td className="pp-vacia" colSpan={tabla.columnas.length}>
                  Aquí se verá la lista.
                </td>
              </tr>
            </tbody>
          </table>
        </section>
      ) : (
        <p className="pp-vacia pp-lista">Aquí se verá la lista.</p>
      )}
    </div>
  );
}

function BotonPintado({
  boton,
  marcado,
  rutaDe,
  enlace,
}: { boton: Boton; marcado: boolean } & Pintar) {
  const contenido = (
    <>
      {boton.boton}
      <Senal visible={marcado} />
    </>
  );
  return boton.abre ? (
    enlace({
      destino: rutaDe(boton.abre),
      className: clase("btn sm", marcado),
      children: contenido,
    })
  ) : (
    <button type="button" className={clase("btn sm", marcado)} aria-disabled="true">
      {contenido}
    </button>
  );
}

const tipoDe = (e: Elemento) =>
  "campo" in e ? "campo" : "tabla" in e ? "tabla" : "boton" in e ? "boton" : "texto";

/** Los elementos seguidos del mismo tipo van juntos: los campos en rejilla y los botones en fila. */
function enGrupos(elementos: readonly Elemento[]) {
  const grupos: { tipo: ReturnType<typeof tipoDe>; elementos: Elemento[] }[] = [];
  for (const elemento of elementos) {
    const ultimo = grupos.at(-1);
    if (ultimo?.tipo === tipoDe(elemento)) ultimo.elementos.push(elemento);
    else grupos.push({ tipo: tipoDe(elemento), elementos: [elemento] });
  }
  return grupos;
}

function SeccionPintada({
  seccion,
  nivel,
  ...pintar
}: { seccion: Seccion; nivel: 2 | 3 } & Pintar) {
  const id = useId();
  const Titulo = `h${nivel}` as const;
  const marcado = (e: Elemento) => pintar.marca.includes(nombreDe(e));
  return (
    <section className="pp-seccion" aria-labelledby={seccion.titulo ? id : undefined}>
      {seccion.titulo && <Titulo id={id}>{seccion.titulo}</Titulo>}
      {enGrupos(seccion.elementos).map((grupo, i) => {
        // La descripción no cambia mientras se ve: el sitio identifica a cada elemento.
        const clave = (n: number) => `${i}-${n}`;
        if (grupo.tipo === "campo") {
          return (
            <ul className="pp-campos" key={clave(0)}>
              {grupo.elementos.map((e, n) => (
                <CampoPintado key={clave(n)} campo={e as Campo} marcado={marcado(e)} />
              ))}
            </ul>
          );
        }
        if (grupo.tipo === "boton") {
          return (
            <div className="pp-botones" key={clave(0)}>
              {grupo.elementos.map((e, n) => (
                <BotonPintado key={clave(n)} boton={e as Boton} marcado={marcado(e)} {...pintar} />
              ))}
            </div>
          );
        }
        return grupo.elementos.map((e, n) =>
          "tabla" in e ? (
            <TablaPintada key={clave(n)} tabla={e} marcado={marcado(e)} />
          ) : (
            <p key={clave(n)}>{nombreDe(e)}</p>
          ),
        );
      })}
    </section>
  );
}

function Pestanas({
  pantalla,
  rol,
  inicial,
  nivel,
  ...pintar
}: { pantalla: Pantalla; rol: string; inicial?: string; nivel: 2 | 3 } & Pintar) {
  const id = useId();
  const lista = useRef<HTMLDivElement>(null);
  const pestanas = pantalla.pestanas ?? [];
  const [abierta, setAbierta] = useState(() =>
    Math.max(
      0,
      pestanas.findIndex((p) => p.titulo === inicial),
    ),
  );

  const conTeclado = (evento: KeyboardEvent) => {
    const ultima = pestanas.length - 1;
    const destino = {
      ArrowRight: abierta === ultima ? 0 : abierta + 1,
      ArrowLeft: abierta === 0 ? ultima : abierta - 1,
      Home: 0,
      End: ultima,
    }[evento.key];
    if (destino === undefined) return;
    evento.preventDefault();
    setAbierta(destino);
    lista.current?.querySelectorAll<HTMLElement>('[role="tab"]')[destino]?.focus();
  };

  return (
    <>
      <div
        className="pp-pestanas"
        role="tablist"
        aria-label={`Apartados de ${pantalla.titulo}`}
        ref={lista}
      >
        {pestanas.map((p, n) => (
          <button
            key={p.titulo}
            type="button"
            role="tab"
            id={`${id}-t${n}`}
            aria-controls={`${id}-p${n}`}
            aria-selected={n === abierta}
            tabIndex={n === abierta ? 0 : -1}
            onClick={() => setAbierta(n)}
            onKeyDown={conTeclado}
          >
            {p.titulo}
          </button>
        ))}
      </div>
      {pestanas.map((p, n) => (
        <div
          key={p.titulo}
          className="pp-panel"
          role="tabpanel"
          id={`${id}-p${n}`}
          aria-labelledby={`${id}-t${n}`}
          hidden={n !== abierta}
        >
          {seccionesPara(rol, p.secciones).map((seccion) => (
            <SeccionPintada
              key={seccion.titulo ?? ""}
              seccion={seccion}
              nivel={nivel}
              {...pintar}
              // La misma palabra puede estar en otra pestaña, donde no es lo que se buscaba.
              marca={inicial === undefined || inicial === p.titulo ? pintar.marca : []}
            />
          ))}
        </div>
      ))}
    </>
  );
}

function Aviso({ buscada }: Pick<Props, "buscada">) {
  return (
    <div className="pp-aviso" role="note" aria-label="Próximamente">
      <Trazo d={TRAZOS_COMUNES.clock} />
      <p>
        <b>Próximamente.</b> Así será esta pantalla. Todavía no funciona y no enseña datos.
        {buscada && (
          <span className="pp-buscada">
            Aquí estará: <b>{buscada.nombre}</b>
            {buscada.marca?.length
              ? ". Está señalado en la pantalla."
              : buscada.pestana
                ? `. Es toda la pestaña «${buscada.pestana}».`
                : ". Es toda la pantalla."}
          </span>
        )}
      </p>
    </div>
  );
}

/**
 * Pinta una pantalla que tiene el Access y la web todavía no, a partir de su descripción: se ve entera y no se puede
 * escribir ni pulsar nada, salvo lo que lleva a otra pantalla. Necesita `@dys/ui/pantalla-pendiente.css`.
 */
export function PantallaPendiente({
  pantalla,
  rol,
  aplicacion,
  buscada,
  rutaDe,
  enlace = enlaceHtml,
  volver,
  deFondo = false,
  onCerrar,
}: Props) {
  const id = useId();
  const dialogo = useRef<HTMLDialogElement>(null);
  const titulo = useRef<HTMLHeadingElement>(null);
  // Quien llega desde otra pantalla empieza por el título, no por donde estaba.
  const llega = buscada !== undefined || volver !== undefined;
  useEffect(() => {
    if (llega) titulo.current?.focus();
  }, [llega]);
  useEffect(() => {
    if (dialogo.current && !dialogo.current.open) dialogo.current.showModal();
  }, []);

  if (!loVe(rol, pantalla)) return null;
  const nivel = pantalla.dialogo ? 3 : 2;
  const pintar: Pintar = { rutaDe, enlace, marca: buscada?.marca ?? [] };
  const cuerpo = (
    <>
      {!deFondo && <Aviso buscada={buscada} />}
      <div className={pantalla.dialogo ? "pp-cuerpo" : "pp-cuerpo card"}>
        {pantalla.pestanas && (
          <Pestanas
            pantalla={pantalla}
            rol={rol}
            inicial={buscada?.pestana}
            nivel={nivel}
            {...pintar}
          />
        )}
        {seccionesPara(rol, pantalla.secciones).map((seccion) => (
          <SeccionPintada key={seccion.titulo ?? ""} seccion={seccion} nivel={nivel} {...pintar} />
        ))}
      </div>
    </>
  );

  if (pantalla.dialogo) {
    return (
      <dialog ref={dialogo} className="pp-ventana" aria-labelledby={id} onClose={onCerrar}>
        <div className="dh">
          <h2 id={id}>{pantalla.titulo}</h2>
          <button className="iconbtn x" type="button" onClick={onCerrar} aria-label="Cerrar">
            <Trazo d={TRAZOS_COMUNES.x} />
          </button>
        </div>
        <div className="db">{cuerpo}</div>
        <div className="dfoot">
          <button className="btn sm" type="button" onClick={onCerrar}>
            Cerrar
          </button>
        </div>
      </dialog>
    );
  }
  return (
    <div className="pp">
      <div className="pagehd">
        <div>
          <p className="eyebrow">{aplicacion}</p>
          <h1 ref={titulo} tabIndex={-1}>
            {pantalla.titulo}
          </h1>
        </div>
        {volver &&
          enlace({
            destino: volver.destino,
            className: "btn sm",
            children: `Volver a ${volver.nombre}`,
          })}
      </div>
      {cuerpo}
    </div>
  );
}
