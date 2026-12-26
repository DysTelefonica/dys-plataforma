import { useQuery } from "@tanstack/react-query";
import { type KeyboardEvent, type ReactNode, useRef, useState } from "react";
import { Link, useLocation, useParams } from "react-router";
import type { FichaNc } from "../shared/ficha-proyecto";
import type { Me } from "../shared/me";
import { ErrorApi, fetchFichaNc } from "./api";
import { Estado } from "./BuscarTabla";
import { Detalle, Historial, ListaDocumentos, useDetalle } from "./Detalle";
import { fecha } from "./definir-busqueda";
import { Proximamente } from "./Proximamente";
import { SesionCaducada } from "./SesionCaducada";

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

/** Los títulos del Access (Entorno.cls:240-244). */
const ESTADO_TAREA: Record<Tarea["estado"], [titulo: string, color: string]> = {
  ACTIVA: ["Activa", "blu"],
  FINALIZADA: ["Finalizada", "grn"],
  PTEREPLANIFICAR: ["Pendiente de replanificar", "red"],
  IRREGULAR: ["Estado irregular", "amb"],
  REGISTRADA: ["Registrada", "gry"],
};

const Dato = ({ rotulo, ancho, children }: { rotulo: string; ancho?: true; children: string }) => (
  <div className={ancho && "ancho"}>
    <dt>{rotulo}</dt>
    <dd>{children || "Sin dato"}</dd>
  </div>
);

function General({ general: g }: { general: FichaNc["general"] }) {
  return (
    <dl className="datos">
      <Dato rotulo="Expediente">{g.expediente}</Dato>
      <Dato rotulo="Jurídica">{g.juridica.split("|").join(", ")}</Dato>
      <Dato rotulo="Tipo">{g.tipo}</Dato>
      <Dato rotulo="Entidad responsable">{g.entidadResponsable}</Dato>
      <Dato rotulo="Detectado por">{g.detectadoPor}</Dato>
      <Dato rotulo="Responsable de Calidad">{g.responsableCalidad}</Dato>
      <Dato rotulo="Jefe de proyecto">{g.jefeProyecto}</Dato>
      <Dato rotulo="Vehículo">{g.vehiculo}</Dato>
      <Dato rotulo="Concesión asociada">{g.concesion}</Dato>
      <Dato rotulo="¿Requiere control de eficacia?">{g.requiereControl}</Dato>
      <Dato rotulo="Apertura">{fecha(g.apertura)}</Dato>
      <Dato rotulo="Cierre previsto">{fecha(g.cierrePrevisto)}</Dato>
      <Dato rotulo="Cierre">{fecha(g.cierre) || "Sin cerrar"}</Dato>
      {g.motivoNoRequiere && (
        <Dato rotulo="Motivo de que no requiera control de eficacia" ancho>
          {g.motivoNoRequiere}
        </Dato>
      )}
      <Dato rotulo="Causa raíz y análisis" ancho>
        {g.causa}
      </Dato>
      <Dato rotulo="Riesgos asociados" ancho>
        {g.riesgos.map((r) => `${r.codigo} ${r.descripcion}`.trim()).join(", ") || "Ninguno"}
      </Dato>
    </dl>
  );
}

function FilaTarea({ accion, tarea: t }: { accion: Accion; tarea: Tarea }) {
  const [titulo, color] = ESTADO_TAREA[t.estado];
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
        <td data-l="Inicio">{fecha(t.inicio)}</td>
        <td data-l="Previsto">{fecha(t.finPrevisto)}</td>
        <td data-l="Fin">{fecha(t.finReal) || "Pendiente"}</td>
        <td>
          <span className={`badge b-${color}`}>{titulo}</span>
        </td>
      </tr>
      {abierto && (
        <tr>
          <td className="con-detalle" colSpan={6}>
            <Detalle {...t} id={id} de={`tareas/${t.id}`} />
          </td>
        </tr>
      )}
    </>
  );
}

function TarjetaAccion({ accion: a }: { accion: Accion }) {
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
      </header>
      {abierto && <Detalle {...a} id={id} de={`acciones/${a.id}`} />}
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
            </tr>
          </thead>
          <tbody>
            {a.tareas.map((t) => (
              <FilaTarea key={t.id} accion={a} tarea={t} />
            ))}
          </tbody>
        </table>
      )}
    </article>
  );
}

function Acciones({ acciones }: { acciones: Accion[] }) {
  if (acciones.length === 0) return <p>No tiene acciones correctivas.</p>;
  return acciones.map((a) => <TarjetaAccion key={a.id} accion={a} />);
}

function Eficacia({ eficacia: e }: { eficacia: NonNullable<FichaNc["eficacia"]> }) {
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

function Replanificaciones({ filas }: { filas: FichaNc["replanificaciones"] }) {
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
            <td data-l="Replanificada el">{fecha(r.fecha)}</td>
            <td data-l="Fecha anterior">{fecha(r.antes)}</td>
            <td data-l="Fecha nueva">{fecha(r.despues)}</td>
            <td data-l={r.observaciones && "Motivo"}>{r.observaciones}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

type Pestana = { id: string; titulo: string; cuantas?: number; contenido: ReactNode };

function Pestanas({ pestanas }: { pestanas: Pestana[] }) {
  const [elegida, setElegida] = useState(0);
  const botones = useRef<(HTMLButtonElement | null)[]>([]);
  const mover = (e: KeyboardEvent, i: number) => {
    const n = pestanas.length;
    const destino = { ArrowRight: i + 1, ArrowLeft: i - 1 + n, Home: 0, End: n - 1 }[e.key];
    if (destino === undefined) return;
    e.preventDefault();
    setElegida(destino % n);
    botones.current[destino % n]?.focus();
  };
  const actual = pestanas[elegida] ?? pestanas[0];
  return (
    <>
      <div className="pestanas" role="tablist" aria-label="Partes de la no conformidad">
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
            onClick={() => setElegida(i)}
            onKeyDown={(e) => mover(e, i)}
          >
            {p.titulo}
            {p.cuantas !== undefined && <span className="cuantas"> ({p.cuantas})</span>}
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

function Contenido({ nc, tecnico }: { nc: FichaNc; tecnico: boolean }) {
  const [historial, setHistorial] = useState(false);
  const { original, eficacia, notas, acciones, replanificaciones, documentos } = nc;
  const pestanas: Pestana[] = [
    { id: "general", titulo: "General", contenido: <General general={nc.general} /> },
    {
      id: "acciones",
      titulo: "Acciones y tareas",
      cuantas: acciones.length,
      contenido: <Acciones acciones={acciones} />,
    },
    ...(eficacia
      ? [
          {
            id: "eficacia",
            titulo: "Control de eficacia",
            contenido: <Eficacia eficacia={eficacia} />,
          },
        ]
      : []),
    {
      id: "replanificaciones",
      titulo: "Replanificaciones",
      cuantas: replanificaciones.length,
      contenido: <Replanificaciones filas={replanificaciones} />,
    },
    {
      id: "notas",
      titulo: "Notas",
      contenido: <p className="texto">{notas || "No tiene notas."}</p>,
    },
    {
      id: "documentos",
      titulo: "Documentos",
      cuantas: documentos.length,
      contenido: <ListaDocumentos documentos={documentos} />,
    },
  ];
  return (
    <>
      <div className="ph">
        <div className="titulo">
          <h1>{nc.codigo}</h1>
          <Estado estado={nc.estado} />
        </div>
        <div className="acciones">
          {!tecnico && (
            <button
              type="button"
              className="btn"
              aria-expanded={historial}
              aria-controls={historial ? "historial" : undefined}
              onClick={() => setHistorial(!historial)}
            >
              Historial
            </button>
          )}
          <Proximamente texto="Informe Word" icono="file" />
          {!tecnico && <Proximamente texto="Enviar por correo" />}
          {!tecnico && nc.estado !== "BORRADA" && !original && <Proximamente texto="Editar" />}
        </div>
      </div>
      <p className="entradilla">{nc.general.descripcion}</p>
      {original && (
        <div className="note amb">
          <p>
            <b>
              Vinculada a <Link to={`/proyecto/${original.id}`}>{original.codigo}</Link>,
            </b>{" "}
            cuyo estado es: <Estado estado={original.estado} />
          </p>
          <p>
            Son de esa no conformidad la causa, el tipo, la entidad responsable, el vehículo, el
            cierre, el control de eficacia, las replanificaciones, las notas y los documentos.
          </p>
        </div>
      )}
      {nc.motivoBorrado !== null && (
        <p className="note red">
          <b>Borrada.</b> Motivo: {nc.motivoBorrado || "no consta."}
        </p>
      )}
      {historial && (
        <section className="card panel" id="historial" aria-labelledby="titulo-historial">
          <h2 id="titulo-historial">Historial de la no conformidad</h2>
          <Historial de={`${nc.id}`} />
        </section>
      )}
      <Pestanas pestanas={pestanas} />
    </>
  );
}

/** La ficha de una NC de proyecto, de solo lectura, en su propia dirección. */
export function Ficha({ me, caducada }: { me: Me; caducada: boolean }) {
  const { id = "" } = useParams();
  // La lista deja aquí su búsqueda; el navegador la conserva al recargar.
  const { state } = useLocation();
  const { data, error, refetch } = useQuery({
    queryKey: ["ficha-nc", id],
    queryFn: ({ signal }) => fetchFichaNc(id, signal),
  });
  const { estado, texto } = error instanceof ErrorApi ? error : {};
  const noExiste = estado === 404 || estado === 400;

  return (
    <>
      <p>
        <Link to={{ pathname: "/proyecto", search: state?.busqueda }}>Volver a los resultados</Link>
      </p>
      {(!data || noExiste) && <h1>No conformidad de proyecto</h1>}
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
      {data && !noExiste ? (
        // Otra NC empieza por su primera pestaña.
        <Contenido key={data.id} nc={data} tecnico={me.rol === "tecnico"} />
      ) : (
        !error && !caducada && <p role="status">Cargando…</p>
      )}
    </>
  );
}
