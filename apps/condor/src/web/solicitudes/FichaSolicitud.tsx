import { useQuery } from "@tanstack/react-query";
import { Fragment, useEffect, useId, useRef } from "react";
import { Link, type To } from "react-router";
import type { Me } from "../../shared/me";
import {
  ErrorApi,
  fetchAdjuntos,
  fetchDatos,
  fetchHistorial,
  fetchRequisitos,
  fetchResumen,
  rutaDocumentoPeticion,
} from "../api";
import { Descargar } from "../Descargar";
import { Pendientes } from "../pendientes/Pendientes";
import { SesionCaducada } from "../SesionCaducada";
import { Adjuntos } from "./Adjuntos";
import { Datos } from "./Datos";
import { duracion, o } from "./formato";
import { EnviosRac, Estados, Parte, Rechazos, recuentoRechazos } from "./Historial";
import { Requisitos } from "./Requisitos";
import { AvisoRechazada, EstadoActual, Resumen } from "./Resumen";

export const estadoDe = (error: Error | null) =>
  error instanceof ErrorApi ? error.estado : undefined;

type PropsFallo = { error: Error; que: string; reintentar: () => unknown };

/** Why one part is missing. An expired session is said only once, above all of them. */
export function Fallo({ error, que, reintentar }: PropsFallo) {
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
  rol: Me["rol"];
  /** The list, with its filters. */
  lista: To;
  /** Somebody already says that the session expired. */
  caducada: boolean;
};

/** Record of a solicitud (`frmGestionSolicitud` at 26be0a2), read only. Each part loads and fails on its own. */
export function FichaSolicitud({ id, rol, lista, caducada }: Props) {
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
  const datos = useQuery({
    queryKey: ["solicitud", id, "datos"],
    queryFn: ({ signal }) => fetchDatos(id, signal),
  });
  const historial = useQuery({
    queryKey: ["solicitud", id, "historial"],
    queryFn: ({ signal }) => fetchHistorial(id, signal),
  });
  const adjuntos = useQuery({
    queryKey: ["solicitud", id, "adjuntos"],
    queryFn: ({ signal }) => fetchAdjuntos(id, signal),
  });

  // biome-ignore lint/correctness/useExhaustiveDependencies: each solicitud that opens takes the focus.
  useEffect(() => titulo.current?.focus(), [id]);

  const r = resumen.data;
  const h = historial.data;
  // The id of the state comes with its name in the history. Without the history, it is not known.
  const estado = r?.rechazada ? 9 : (h?.estados.find((e) => e.nombre === r?.estado)?.id ?? null);
  const faseConocida = estado !== null || !historial.isPending;
  const sinSesion = [resumen, requisitos, datos, historial, adjuntos].some(
    (q) => estadoDe(q.error) === 401,
  );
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
          {faseConocida && (
            <Pendientes
              etiqueta="Acciones de la solicitud"
              lugar="ficha"
              rol={rol}
              estado={estado}
            />
          )}
          {r.idPeticion !== null && (
            <div key={`peticion-${id}`}>
              <p>
                Proviene de la{" "}
                <Link to={`/peticiones/${r.idPeticion}`}>
                  solicitud de sub-suministrador {r.idPeticion}
                </Link>
              </p>
              <Descargar ruta={rutaDocumentoPeticion(r.idPeticion)}>
                Descargar el documento original
              </Descargar>
            </div>
          )}
          <h3>Resumen</h3>
          <Resumen
            resumen={r}
            tiempoCiclo={
              h
                ? `${duracion(h.tiempoCiclo.minutos)}${h.tiempoCiclo.enCurso ? " (en curso)" : ""}`
                : // Why it is missing is said only once, in its own part.
                  (historial.isPending && "Cargando…") || "Sin datos."
            }
          />
          <h3>Estado actual</h3>
          <EstadoActual resumen={r} />
          {faseConocida && (
            <Pendientes
              etiqueta={`Acciones de la fase «${o(r.estado, "Desconocido")}»`}
              lugar="fase"
              rol={rol}
              estado={estado}
              conMotivo={r.motivoRechazo !== null}
            />
          )}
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
          {!datos.data && <h3>Datos específicos</h3>}
          {datos.isPending && <p className="sub">Cargando los datos específicos…</p>}
          {datos.error && (
            <Fallo
              error={datos.error}
              que="la parte «Datos específicos»"
              reintentar={datos.refetch}
            />
          )}
          {datos.data && (
            <Parte
              key={`datos-${id}`}
              titulo="Datos específicos"
              cuenta={datos.data.guardados ? undefined : "(sin guardar)"}
            >
              <Datos datos={datos.data} />
            </Parte>
          )}
          {!h && <h3>Historial</h3>}
          {historial.isPending && <p className="sub">Cargando el historial…</p>}
          {historial.error && (
            <Fallo error={historial.error} que="el historial" reintentar={historial.refetch} />
          )}
          {h && (
            // What was opened in one solicitud does not stay open in the next one.
            <Fragment key={id}>
              <Parte titulo="Estados y tiempos">
                <Estados
                  idSolicitud={id}
                  estados={h.estados}
                  actual={r?.estado}
                  descripcionActual={r?.descripcionEstado ?? null}
                />
              </Parte>
              <Parte titulo="Rechazos de Calidad" cuenta={recuentoRechazos(h.rechazos)}>
                <Rechazos rechazos={h.rechazos} />
              </Parte>
              <Parte titulo="Envíos al RAC" cuenta={`(${h.enviosRac.length})`}>
                <EnviosRac idSolicitud={id} envios={h.enviosRac} />
              </Parte>
            </Fragment>
          )}
          {!adjuntos.data && <h3>Adjuntos</h3>}
          {adjuntos.isPending && <p className="sub">Cargando los adjuntos…</p>}
          {adjuntos.error && (
            <Fallo error={adjuntos.error} que="los adjuntos" reintentar={adjuntos.refetch} />
          )}
          {adjuntos.data && (
            <Parte key={`adjuntos-${id}`} titulo="Adjuntos" cuenta={`(${adjuntos.data.length})`}>
              <Adjuntos id={id} adjuntos={adjuntos.data} />
            </Parte>
          )}
          {adjuntos.data && r && faseConocida && (
            <Pendientes
              etiqueta="Cambiar los adjuntos"
              lugar="adjuntos"
              rol={rol}
              estado={estado}
            />
          )}
        </>
      )}
    </section>
  );
}
