import { useQuery } from "@tanstack/react-query";
import { useEffect, useId, useRef } from "react";
import { Link, type To } from "react-router";
import { ErrorApi, fetchRequisitos, fetchResumen, fetchTiempoCiclo } from "../api";
import { SesionCaducada } from "../SesionCaducada";
import { duracion, o } from "./formato";
import { Requisitos } from "./Requisitos";
import { AvisoRechazada, EstadoActual, Resumen } from "./Resumen";

const estadoDe = (error: Error | null) => (error instanceof ErrorApi ? error.estado : undefined);

type PropsFallo = { error: Error; que: string; reintentar: () => unknown };

/** Why one part is missing. An expired session is said only once, above all of them. */
function Fallo({ error, que, reintentar }: PropsFallo) {
  const estado = estadoDe(error);
  if (estado === 401) return <p className="sub">Sin datos.</p>;
  const noExiste = estado === 400 || estado === 404;
  const delServidor = error instanceof ErrorApi && (noExiste || estado === 503) && error.texto;
  return (
    <p className="note red" role="alert">
      <b>{delServidor || `No se ha podido cargar ${que}.`}</b>{" "}
      {!noExiste && (
        <button type="button" className="btn sm" onClick={() => reintentar()}>
          Reintentar
        </button>
      )}
    </p>
  );
}

type Props = {
  id: string;
  /** The list, with its filters. */
  lista: To;
  /** Somebody already says that the session expired. */
  caducada: boolean;
};

/** Record of a solicitud (`frmGestionSolicitud` at 26be0a2), read only. Each part loads and fails on its own. */
export function FichaSolicitud({ id, lista, caducada }: Props) {
  const titulo = useRef<HTMLHeadingElement>(null);
  const idTitulo = useId();
  const resumen = useQuery({
    queryKey: ["solicitud", id],
    queryFn: ({ signal }) => fetchResumen(id, signal),
  });
  const requisitos = useQuery({
    queryKey: ["solicitud", id, "requisitos"],
    queryFn: ({ signal }) => fetchRequisitos(id, signal),
  });
  const ciclo = useQuery({
    queryKey: ["solicitud", id, "historial"],
    queryFn: ({ signal }) => fetchTiempoCiclo(id, signal),
  });

  // biome-ignore lint/correctness/useExhaustiveDependencies: each solicitud that opens takes the focus.
  useEffect(() => titulo.current?.focus(), [id]);

  const r = resumen.data;
  const sinSesion = [resumen, requisitos, ciclo].some((q) => estadoDe(q.error) === 401);
  // These answers are about the solicitud or the database, so the other parts would only repeat them.
  const sinSolicitud = !r && [400, 404, 503].includes(estadoDe(resumen.error) ?? 0);

  return (
    <section className="sol-ficha" aria-labelledby={idTitulo}>
      <div className="sol-ficha-cabecera">
        <h2 id={idTitulo} ref={titulo} tabIndex={-1}>
          {r ? `Solicitud ${r.codigo}` : "Solicitud"}
        </h2>
        {r && <span className="badge b-gry">{o(r.estado, "Desconocido")}</span>}
        <Link className="btn sm" to={lista}>
          Cerrar la ficha
        </Link>
      </div>
      <p role="status" className={r ? "sr" : "sub"}>
        {r ? `Solicitud ${r.codigo} cargada.` : resumen.isPending && "Cargando la solicitud…"}
      </p>
      {sinSesion && !caducada && <SesionCaducada />}
      {resumen.error && (
        <Fallo error={resumen.error} que="el resumen" reintentar={resumen.refetch} />
      )}
      {r && (
        <>
          <AvisoRechazada resumen={r} />
          {r.idPeticion !== null && (
            <p>Proviene de la solicitud de sub-suministrador {r.idPeticion}</p>
          )}
          <h3>Resumen</h3>
          <Resumen
            resumen={r}
            tiempoCiclo={
              <>
                {ciclo.isPending && "Cargando…"}
                {ciclo.data &&
                  `${duracion(ciclo.data.minutos)}${ciclo.data.enCurso ? " (en curso)" : ""}`}
                {ciclo.error && (
                  <Fallo error={ciclo.error} que="el tiempo de ciclo" reintentar={ciclo.refetch} />
                )}
              </>
            }
          />
          <h3>Estado actual</h3>
          <EstadoActual resumen={r} />
        </>
      )}
      {!sinSolicitud && (
        <>
          <h3>Requisitos</h3>
          {requisitos.isPending && <p className="sub">Cargando los requisitos…</p>}
          {requisitos.error && (
            <Fallo
              error={requisitos.error}
              que="la lista de requisitos"
              reintentar={requisitos.refetch}
            />
          )}
          {requisitos.data && <Requisitos requisitos={requisitos.data} />}
        </>
      )}
    </section>
  );
}
