import { useMutation, useQuery } from "@tanstack/react-query";
import { useId, useState } from "react";
import type { FichaNc } from "../shared/ficha-proyecto";
import { ErrorApi, fetchDocumentoNc, fetchHistorialNc } from "./api";
import { fecha } from "./definir-busqueda";
import { descargar } from "./descarga";
import { SesionCaducada } from "./SesionCaducada";

/** De qué es el histórico: lo que va entre `/api/nc-proyecto/` y `/historial`. */
type Origen = `${number}` | `acciones/${number}` | `tareas/${number}`;

const momento = (texto: string | null) => {
  const [dia = null, hora = ""] = texto?.split("T") ?? [];
  return `${fecha(dia)} ${hora.slice(0, 5)}`.trim();
};

/** El histórico de cambios, del más antiguo al más reciente. Se pide al enseñarlo. */
export function Historial({ de }: { de: Origen }) {
  const { data, error, refetch } = useQuery({
    queryKey: ["historial-nc", de],
    queryFn: ({ signal }) => fetchHistorialNc(de, signal),
  });
  if (error instanceof ErrorApi && error.estado === 401) return <SesionCaducada />;
  if (error) {
    return (
      <p className="note red" role="alert">
        <b>No se ha podido cargar el historial.</b>{" "}
        <button type="button" className="btn" onClick={() => void refetch()}>
          Reintentar
        </button>
      </p>
    );
  }
  if (!data) return <p role="status">Cargando…</p>;
  if (data.length === 0) return <p className="sub">No hay cambios registrados.</p>;
  return (
    <ol className="historial">
      {data.map((c) => (
        <li key={c.id}>
          <b>{c.titulo}</b>
          <div className="sub">{[momento(c.fecha), c.usuario].filter(Boolean).join(" · ")}</div>
          {c.lineas.length > 0 && (
            <ul>
              {c.lineas.map((linea, i) => (
                // biome-ignore lint/suspicious/noArrayIndexKey: no se reordenan y pueden repetirse.
                <li key={i}>{linea}</li>
              ))}
            </ul>
          )}
        </li>
      ))}
    </ol>
  );
}

function Documento({ documento: d }: { documento: FichaNc["documentos"][number] }) {
  const { mutate, isPending, error } = useMutation({
    mutationFn: () => fetchDocumentoNc(d.id),
    onSuccess: (fichero) => descargar(fichero, d.archivo),
  });
  const { estado, texto } = error instanceof ErrorApi ? error : {};
  return (
    <li>
      <button type="button" className="ver" disabled={isPending} onClick={() => mutate()}>
        {d.titulo} <span className="sub">{isPending ? "Descargando…" : d.archivo}</span>
      </button>
      {estado === 401 ? (
        <SesionCaducada />
      ) : (
        error && (
          <p className="note red" role="alert">
            {texto ?? "No se ha podido descargar. Vuelva a intentarlo."}
          </p>
        )
      )}
    </li>
  );
}

export function ListaDocumentos({ documentos }: { documentos: FichaNc["documentos"] }) {
  if (documentos.length === 0) return <p className="sub">No tiene documentos.</p>;
  return (
    <ul className="documentos">
      {documentos.map((d) => (
        <Documento key={d.id} documento={d} />
      ))}
    </ul>
  );
}

const cuantos = (n: number, uno: string, varios: string) =>
  n > 0 ? [`${n} ${n === 1 ? uno : varios}`] : [];

type Datos = {
  notas: string;
  cambios: number;
  /** Solo en una tarea. */
  documentos?: FichaNc["documentos"];
};

/** Si está abierto y su botón. Lo que abre va aparte: en una tarea es otra fila de la tabla. */
export function useDetalle({ notas, cambios, documentos }: Datos) {
  const [abierto, setAbierto] = useState(false);
  const id = useId();
  const tiene = [
    ...cuantos(notas ? 1 : 0, "nota", ""),
    ...cuantos(documentos?.length ?? 0, "documento", "documentos"),
    ...cuantos(cambios, "cambio", "cambios"),
  ];
  const boton = (
    <button
      type="button"
      className="ver"
      aria-expanded={abierto}
      aria-controls={abierto ? id : undefined}
      onClick={() => setAbierto(!abierto)}
    >
      {documentos ? "Notas, documentos e historial" : "Notas e historial"}{" "}
      <span className="sub">({tiene.join(", ") || "sin datos"})</span>
    </button>
  );
  return { abierto, id, boton };
}

export function Detalle({ id, de, notas, documentos }: Datos & { id: string; de: Origen }) {
  return (
    <div className="detalle" id={id}>
      <section>
        <h3>Notas</h3>
        <p className={notas ? "texto" : "sub"}>{notas || "No tiene notas."}</p>
      </section>
      {documentos && (
        <section>
          <h3>Documentos</h3>
          <ListaDocumentos documentos={documentos} />
        </section>
      )}
      <section>
        <h3>Historial</h3>
        <Historial de={de} />
      </section>
    </div>
  );
}
