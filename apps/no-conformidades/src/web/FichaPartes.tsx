import { useQuery } from "@tanstack/react-query";
import { type KeyboardEvent, type ReactNode, useRef, useState } from "react";
import { Link, useLocation, useParams } from "react-router";
import { type FichaNc, TITULOS_TAREA } from "../shared/ficha-proyecto";
import { ErrorApi } from "./api";
import { type Base, Detalle, Historial, useDetalle } from "./Detalle";
import { fecha } from "./definir-busqueda";
import { Icon } from "./Icon";
import { SesionCaducada } from "./SesionCaducada";

/* Lo que tienen igual la ficha de una NC de proyecto y la de una de auditoría. */

type Accion = FichaNc["acciones"][number];
type Tarea = Accion["tareas"][number];

/** Los del Access (Entorno.cls:325-330), que ahí llama acciones a las tareas. */
const ESTADO_ACCION: Record<Accion["estado"], [titulo: string, color: string]> = {
  SINACCIONES: ["Sin tareas", "amb"],
  PTEREREGULARIZAR: ["Alguna tarea irregular", "amb"],
  PTEREPLANIFICAR: ["Pendiente de replanificar", "red"],
  FINALIZADA: ["Finalizada", "grn"],
  ACTIVA: ["Activa", "blu"],
  REGISTRADA: ["Todas las tareas sin planificar", "gry"],
};

const COLOR_TAREA: Record<Tarea["estado"], string> = {
  ACTIVA: "blu",
  FINALIZADA: "grn",
  PTEREPLANIFICAR: "red",
  IRREGULAR: "amb",
  REGISTRADA: "gry",
};

export const Dato = ({
  rotulo,
  ancho,
  children,
}: {
  rotulo: string;
  ancho?: true;
  children: ReactNode;
}) => (
  <div className={ancho && "ancho"}>
    <dt>{rotulo}</dt>
    <dd>{children || "Sin dato"}</dd>
  </div>
);

export function EstadoTarea({ estado }: { estado: Tarea["estado"] }) {
  return <span className={`badge b-${COLOR_TAREA[estado]}`}>{TITULOS_TAREA[estado]}</span>;
}

/** Los botones para cambiarlas, si se pueden cambiar. */
export type Mandos = {
  accion: (accion: Accion) => ReactNode;
  tarea: (accion: Accion, tarea: Tarea) => ReactNode;
  /** Debajo de las tareas de cada acción. */
  pie: (accion: Accion) => ReactNode;
};

function FilaTarea({
  base,
  accion,
  tarea: t,
  mandos,
}: {
  base: Base;
  accion: Accion;
  tarea: Tarea;
  mandos: Mandos | undefined;
}) {
  const { abierto, id, boton } = useDetalle(t);
  return (
    <>
      <tr>
        <td>
          <b>
            {accion.numero}.{t.numero}
          </b>{" "}
          {t.texto}
          <div>{boton}</div>
        </td>
        <td data-l="Responsable">{t.responsable}</td>
        <td className="fecha" data-l="Inicio">
          {fecha(t.inicio)}
        </td>
        <td className="fecha" data-l="Previsto">
          {fecha(t.finPrevisto)}
        </td>
        <td className="fecha" data-l="Fin">
          {fecha(t.finReal) || "Pendiente"}
        </td>
        <td>
          <EstadoTarea estado={t.estado} />
        </td>
        {mandos && <td>{mandos.tarea(accion, t)}</td>}
      </tr>
      {abierto && (
        <tr>
          <td className="con-detalle" colSpan={mandos ? 7 : 6}>
            <Detalle {...t} base={base} id={id} de={`tareas/${t.id}`} />
          </td>
        </tr>
      )}
    </>
  );
}

function TarjetaAccion({
  base,
  accion: a,
  mandos,
}: {
  base: Base;
  accion: Accion;
  mandos: Mandos | undefined;
}) {
  const [titulo, color] = ESTADO_ACCION[a.estado];
  const { abierto, id, boton } = useDetalle(a);
  return (
    <article className="accion" aria-labelledby={`accion-${a.id}`}>
      <header>
        <div className="titulo">
          <h2 id={`accion-${a.id}`}>
            {a.numero}. {a.texto}
          </h2>
          <span className={`badge b-${color}`}>{titulo}</span>
        </div>
        <p className="sub">
          {a.responsable || "Sin responsable"} · Inicio: {fecha(a.inicio) || "sin fecha"} · Fin
          previsto: {fecha(a.finPrevisto) || "sin fecha"} · Fin real:{" "}
          {fecha(a.finReal) || "pendiente"}
        </p>
        {boton}
        {mandos?.accion(a)}
      </header>
      {abierto && <Detalle {...a} base={base} id={id} de={`acciones/${a.id}`} />}
      {a.tareas.length === 0 ? (
        <p>No tiene tareas.</p>
      ) : (
        <table className="tabla">
          <thead>
            <tr>
              {["Tarea", "Responsable", "Inicio", "Previsto", "Fin", "Estado"].map((c) => (
                <th key={c} scope="col">
                  {c}
                </th>
              ))}
              {mandos && (
                <th scope="col">
                  <span className="sr">Cambiar</span>
                </th>
              )}
            </tr>
          </thead>
          <tbody>
            {a.tareas.map((t) => (
              <FilaTarea key={t.id} base={base} accion={a} tarea={t} mandos={mandos} />
            ))}
          </tbody>
        </table>
      )}
      {mandos?.pie(a)}
    </article>
  );
}

/** Las tres formas de ordenar del Access (Entorno.cls, ColEnumOrdenTitulo); empieza por el número. */
const ORDENES = {
  numero: "Nº",
  inicio: "Fecha de inicio",
  finPrevisto: "Fecha de fin prevista",
} as const;
type Orden = keyof typeof ORDENES;

/** Sin fecha, delante, y con la misma, por su identificador, como en el Access (Entorno.cls:131-133). */
const ordenar = <T extends { id: number } & Record<"inicio" | "finPrevisto", string | null>>(
  xs: T[],
  por: Orden,
) =>
  por === "numero"
    ? xs
    : xs.toSorted((a, b) => (a[por] ?? "").localeCompare(b[por] ?? "") || a.id - b.id);

function OrdenarPor({
  de,
  valor,
  alElegir,
}: {
  de: "acciones" | "tareas";
  valor: Orden;
  alElegir: (orden: Orden) => void;
}) {
  return (
    <div className="cp">
      <label htmlFor={`orden-${de}`}>Ordenar {de} por</label>
      <select id={`orden-${de}`} value={valor} onChange={(e) => alElegir(e.target.value as Orden)}>
        {Object.entries(ORDENES).map(([orden, texto]) => (
          <option key={orden} value={orden}>
            {texto}
          </option>
        ))}
      </select>
    </div>
  );
}

export function Acciones({
  base,
  acciones,
  mandos,
}: {
  base: Base;
  acciones: Accion[];
  mandos?: Mandos | undefined;
}) {
  const [deAcciones, setDeAcciones] = useState<Orden>("numero");
  const [deTareas, setDeTareas] = useState<Orden>("numero");
  if (acciones.length === 0) return <p>No tiene acciones correctivas.</p>;
  return (
    <>
      <div className="orden">
        <OrdenarPor de="acciones" valor={deAcciones} alElegir={setDeAcciones} />
        <OrdenarPor de="tareas" valor={deTareas} alElegir={setDeTareas} />
      </div>
      {ordenar(acciones, deAcciones).map((a) => (
        <TarjetaAccion
          key={a.id}
          base={base}
          accion={{ ...a, tareas: ordenar(a.tareas, deTareas) }}
          mandos={mandos}
        />
      ))}
    </>
  );
}

export function Eficacia({ eficacia: e }: { eficacia: NonNullable<FichaNc["eficacia"]> }) {
  return (
    <dl className="datos">
      <Dato rotulo="Fecha prevista">{fecha(e.prevista)}</Dato>
      <Dato rotulo="Fecha del resultado">{fecha(e.fecha) || "Sin hacer"}</Dato>
      <Dato rotulo="Conforme">{e.conforme || "Sin resultado"}</Dato>
      <Dato rotulo="En qué consiste" ancho>
        {e.control}
      </Dato>
      <Dato rotulo="Resultado" ancho>
        {e.resultado || "Todavía no se ha registrado."}
      </Dato>
    </dl>
  );
}

export function Replanificaciones({ filas }: { filas: FichaNc["replanificaciones"] }) {
  if (filas.length === 0) return <p>No se ha replanificado ninguna tarea.</p>;
  return (
    <table className="tabla">
      <thead>
        <tr>
          {["Tarea", "Replanificada el", "Fecha anterior", "Fecha nueva", "Motivo"].map((c) => (
            <th key={c} scope="col">
              {c}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {filas.map((r) => (
          <tr key={r.id}>
            <td>
              <b>
                {r.numeroAccion}.{r.numeroTarea}
              </b>{" "}
              {r.tarea}
              <div className="sub">Acción: {r.accion}</div>
            </td>
            <td className="fecha" data-l="Replanificada el">
              {fecha(r.fecha)}
            </td>
            <td className="fecha" data-l="Fecha anterior">
              {fecha(r.antes)}
            </td>
            <td className="fecha" data-l="Fecha nueva">
              {fecha(r.despues)}
            </td>
            <td data-l={r.observaciones && "Motivo"}>{r.observaciones}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

export type Pestana = {
  id: string;
  titulo: string;
  cuantas?: number;
  contenido: ReactNode;
  /** Le falta algo: el Access la pinta de otro color. */
  falta?: boolean;
};

/** Con `elegida` y `alElegir` manda quien la usa; sin ellos, empieza por la primera. */
export function Pestanas({
  pestanas,
  nombre = "Partes de la no conformidad",
  impedir,
  ...control
}: {
  pestanas: Pestana[];
  nombre?: string;
  elegida?: number;
  alElegir?: (i: number) => void;
  /** Dice si de momento no se puede pasar a esa. */
  impedir?: (i: number) => boolean;
}) {
  const [propia, setPropia] = useState(0);
  const elegida = control.elegida ?? propia;
  const setElegida = control.alElegir ?? setPropia;
  const botones = useRef<(HTMLButtonElement | null)[]>([]);
  const mover = (e: KeyboardEvent, i: number) => {
    const n = pestanas.length;
    const destino = { ArrowRight: i + 1, ArrowLeft: i - 1 + n, Home: 0, End: n - 1 }[e.key];
    if (destino === undefined) return;
    e.preventDefault();
    if (impedir?.(destino % n)) return;
    setElegida(destino % n);
    botones.current[destino % n]?.focus();
  };
  const actual = pestanas[elegida] ?? pestanas[0];
  return (
    <>
      <div className="pestanas" role="tablist" aria-label={nombre}>
        {pestanas.map((p, i) => (
          <button
            key={p.id}
            ref={(boton) => {
              botones.current[i] = boton;
            }}
            type="button"
            role="tab"
            id={`pestana-${p.id}`}
            aria-controls="panel"
            aria-selected={p === actual}
            tabIndex={p === actual ? 0 : -1}
            onClick={() => !impedir?.(i) && setElegida(i)}
            onKeyDown={(e) => mover(e, i)}
          >
            {p.titulo}
            {p.cuantas !== undefined && <span className="cuantas"> ({p.cuantas})</span>}
            {p.falta && " "}
            {p.falta && (
              <span className="falta">
                <Icon nombre="alert" />
                Por completar
              </span>
            )}
          </button>
        ))}
      </div>
      {actual && (
        <section
          className="card panel"
          role="tabpanel"
          id="panel"
          aria-labelledby={`pestana-${actual.id}`}
        >
          {actual.contenido}
        </section>
      )}
    </>
  );
}

/** El botón «Historial» y lo que abre, que va aparte. */
export function useHistorial(base: Base, id: number) {
  const [abierto, setAbierto] = useState(false);
  const boton = (
    <button
      type="button"
      className="btn"
      aria-expanded={abierto}
      aria-controls={abierto ? "historial" : undefined}
      onClick={() => setAbierto(!abierto)}
    >
      Historial
    </button>
  );
  const historial = abierto && (
    <section className="card panel" id="historial" aria-labelledby="titulo-historial">
      <h2 id="titulo-historial">Historial de la no conformidad</h2>
      <Historial base={base} de={`${id}`} />
    </section>
  );
  return { boton, historial };
}

export const Borrada = ({ motivo }: { motivo: string | null }) =>
  motivo !== null && (
    <p className="note red">
      <b>Borrada.</b> Motivo: {motivo || "no consta."}
    </p>
  );

/** Pide la ficha que dice la dirección, con sus avisos y el enlace para volver a la búsqueda. */
export function MarcoFicha<F>({
  titulo,
  lista,
  clave,
  pedir,
  caducada,
  children,
}: {
  titulo: string;
  /** La dirección de la búsqueda. */
  lista: string;
  clave: string;
  pedir: (id: string, signal: AbortSignal) => Promise<F>;
  caducada: boolean;
  children: (ficha: F) => ReactNode;
}) {
  const { id = "" } = useParams();
  // La lista deja aquí su búsqueda, y Seguimiento, su dirección; el navegador la conserva al recargar.
  const { state } = useLocation();
  const { data, error, refetch } = useQuery({
    queryKey: [clave, id],
    queryFn: ({ signal }) => pedir(id, signal),
  });
  const { estado, texto } = error instanceof ErrorApi ? error : {};
  const noExiste = estado === 404 || estado === 400;

  return (
    <>
      <p>
        {state?.volver ? (
          <Link to={state.volver}>Volver a Seguimiento</Link>
        ) : (
          <Link to={{ pathname: lista, search: state?.busqueda }}>Volver a los resultados</Link>
        )}
      </p>
      {(!data || noExiste) && <h1>{titulo}</h1>}
      {caducada || estado === 401 ? (
        <SesionCaducada />
      ) : noExiste ? (
        <p className="note amb" role="alert">
          <b>Esa no conformidad no existe o ya no está.</b>
        </p>
      ) : (
        error && (
          <p className="note red" role="alert">
            <b>{estado === 503 && texto ? texto : "No se ha podido cargar la no conformidad."}</b>{" "}
            <button type="button" className="btn" onClick={() => void refetch()}>
              Reintentar
            </button>
          </p>
        )
      )}
      {data && !noExiste ? children(data) : !error && !caducada && <p role="status">Cargando…</p>}
    </>
  );
}
