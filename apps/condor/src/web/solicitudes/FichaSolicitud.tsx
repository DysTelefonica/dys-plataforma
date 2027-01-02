import { useQuery } from "@tanstack/react-query";
import { Fragment, useEffect, useId, useRef } from "react";
import { Link, type To } from "react-router";
import type { EstadoHistorial } from "../../shared/historial";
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
import { Delta, FaseActual, trazoDeFase, Ventana } from "./FaseActual";
import { DetalleFase, Fases, fasesVisibles, idFaseActual } from "./Fases";
import { duracion } from "./formato";
import { EnviosRac, Estados, Parte, Rechazos, recuentoRechazos } from "./Historial";
import { type Destino, Panel } from "./Panel";
import { AvisoRechazada, Resumen } from "./Resumen";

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

/** `tbestados` ids (`modEnumeradores.bas` at 26be0a2). */
const DESARROLLO_TECNICO = 3;
const MODIFICACION = 4;
const VALIDACION = 5;
const REVISION = 6;

/** Opens that part, takes the focus to its title and brings it into sight. */
function irA(id: string) {
  const parte = document.getElementById(id);
  if (!parte) return;
  const plegable = parte.querySelector("details");
  if (plegable) plegable.open = true;
  (parte.querySelector<HTMLElement>(":scope > details > summary") ?? parte).focus({
    preventScroll: true,
  });
  parte.scrollIntoView({ block: "start" });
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
  const ir = (destino: Destino) => irA(`${idTitulo}-${destino}`);
  const idActual = r && h ? idFaseActual(r, h.estados) : undefined;
  const hayLinea = h !== undefined && idActual !== undefined;
  const fases = hayLinea ? fasesVisibles(h.estados, idActual) : [];
  /** The Access keeps each list in its finished phase: before reaching it, the current one has it. */
  const sinLlegar = (fase: number) =>
    !fases.some((f) => f.estado.id === fase && f.situacion === "terminada");
  const parteRechazos = h && (
    <Parte titulo="Rechazos de Calidad" cuenta={recuentoRechazos(h.rechazos)}>
      <Rechazos rechazos={h.rechazos} />
    </Parte>
  );
  const parteRac = h && (
    <Parte titulo="Envíos al RAC" cuenta={`(${h.enviosRac.length})`}>
      <EnviosRac idSolicitud={id} envios={h.enviosRac} />
    </Parte>
  );
  const parteRechazosSi = h && h.rechazos.length > 0 && parteRechazos;
  const parteRacSi = h && h.enviosRac.length > 0 && parteRac;
  const siguiente = hayLinea
    ? fases[fases.findIndex((f) => f.situacion === "actual") + 1]?.estado.nombre
    : undefined;

  // These answers are about the solicitud or the database, so the other parts would only repeat them.
  const sinSolicitud = !r && [400, 404, 503].includes(estadoDe(resumen.error) ?? 0);

  // In the current phase, the Access has a link to the rounds in Validación and Revisión.
  // In Validación it is only for Calidad and Administrador (`WorkflowServicio.cls:271`).
  const enlaceRac = idActual === REVISION || (idActual === VALIDACION && rol !== "tecnico");
  const contenidoActual = (
    <FaseActual
      base={idTitulo}
      rol={rol}
      resumen={r}
      estado={estado}
      faseConocida={faseConocida}
      requisitos={requisitos.data}
      carga={
        <>
          {requisitos.isPending && <p className="sub">Cargando los requisitos…</p>}
          {requisitos.error && (
            <Fallo
              error={requisitos.error}
              que="la lista de requisitos"
              reintentar={requisitos.refetch}
            />
          )}
        </>
      }
      historial={h}
      siguiente={siguiente}
      partes={
        h && (
          <>
            {!hayLinea && parteRechazos}
            {hayLinea && idActual !== undefined && sinLlegar(MODIFICACION) && parteRechazosSi}
            {!hayLinea && parteRac}
            {hayLinea && h.enviosRac.length > 0 && enlaceRac && (
              <Parte titulo="Ver historial de validación y revisión" cerrada>
                <EnviosRac
                  idSolicitud={id}
                  envios={h.enviosRac}
                  titulo="Historial de Validación y Revisión"
                />
              </Parte>
            )}
            {hayLinea && !enlaceRac && sinLlegar(VALIDACION) && parteRacSi}
          </>
        )
      }
    />
  );
  const detalleDe = (e: EstadoHistorial) => (
    <>
      <DetalleFase idSolicitud={id} estado={e} />
      {e.id === DESARROLLO_TECNICO && h && (
        <Ventana boton="Ver Detalle (Forense)" titulo="Cambios detectados (Subsanación)">
          <Delta cambios={h.rechazos[0]?.cambios} />
        </Ventana>
      )}
      {e.id === MODIFICACION && h && h.rechazos.length > 0 && (
        <>
          <h5 className="sol-ventana-titulo">Rechazos de Calidad</h5>
          <Rechazos rechazos={h.rechazos} />
        </>
      )}
      {(e.id === VALIDACION || e.id === REVISION) && h && h.enviosRac.length > 0 && (
        <>
          <h5 className="sol-ventana-titulo">Hitos RAC</h5>
          <EnviosRac idSolicitud={id} envios={h.enviosRac} />
        </>
      )}
    </>
  );

  return (
    <section className="sol-ficha" aria-labelledby={idTitulo}>
      <div className="sol-ficha-cabecera">
        <h2 id={idTitulo} ref={titulo} tabIndex={-1}>
          {r ? `Solicitud ${r.codigo}` : "Solicitud"}
        </h2>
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
      {r && <AvisoRechazada resumen={r} />}
      {r && r.idPeticion !== null && (
        <div className="sol-origen" key={`peticion-${id}`}>
          <p>Proviene de la solicitud de sub-suministrador {r.idPeticion}</p>
          <div className="sol-origen-botones">
            <div>
              <Descargar ruta={rutaDocumentoPeticion(r.idPeticion)}>
                Ver documento original
              </Descargar>
            </div>
            <Link className="btn sm" to={`/peticiones/${r.idPeticion}`}>
              Ver solicitud SUB
            </Link>
          </div>
        </div>
      )}
      {!sinSolicitud && (
        <>
          <div className={r ? "sol-flujo" : undefined}>
            {r && (
              <Panel resumen={r} rol={rol} estado={estado} faseConocida={faseConocida} ir={ir} />
            )}
            <div className="sol-linea">
              <h3 className={hayLinea ? "sr" : undefined}>Fases de la solicitud</h3>
              {historial.isPending && <p className="sub">Cargando el historial…</p>}
              {historial.error && (
                <Fallo error={historial.error} que="el historial" reintentar={historial.refetch} />
              )}
              {hayLinea ? (
                // What was opened in one solicitud does not stay open in the next one.
                <Fases
                  key={id}
                  estados={h.estados}
                  idActual={idActual}
                  actual={contenidoActual}
                  detalle={detalleDe}
                  trazoActual={r && trazoDeFase(r)}
                />
              ) : (
                <Fragment key={id}>{contenidoActual}</Fragment>
              )}
            </div>
          </div>
          {r && (
            <div id={`${idTitulo}-resumen`} className="sol-destino" tabIndex={-1}>
              <h3>Resumen</h3>
              <Resumen
                resumen={r}
                verDetalle={() => irA(`${idTitulo}-motivo`)}
                tiempoCiclo={
                  h
                    ? `${duracion(h.tiempoCiclo.minutos)}${h.tiempoCiclo.enCurso ? " (en curso)" : ""}`
                    : // Why it is missing is said only once, in its own part.
                      (historial.isPending && "Cargando…") || "Sin datos."
                }
              />
            </div>
          )}
          <div id={`${idTitulo}-datos`} className="sol-destino" tabIndex={-1}>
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
          </div>
          <div id={`${idTitulo}-tiempos`} className="sol-destino" tabIndex={-1}>
            {h && (
              <Parte key={`tiempos-${id}`} titulo="Tiempos por Fase (Acumulado)" cerrada>
                <Estados estados={h.estados} />
                <p>
                  <b>Tiempo Total de Ciclo:</b> {duracion(h.tiempoCiclo.minutos)}
                  {h.tiempoCiclo.enCurso && " (en curso)"}
                </p>
              </Parte>
            )}
          </div>
          <div id={`${idTitulo}-adjuntos`} className="sol-destino" tabIndex={-1}>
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
          </div>
          {r && faseConocida && (
            <div>
              <h3>Sin pulsar nada</h3>
              <Pendientes
                etiqueta="Correos automáticos"
                lugar="correos"
                rol={rol}
                estado={estado}
              />
            </div>
          )}
        </>
      )}
    </section>
  );
}
