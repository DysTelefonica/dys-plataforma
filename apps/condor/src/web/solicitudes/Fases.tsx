import { TRAZOS_COMUNES, Trazo } from "@dys/ui/Icon";
import { type ReactNode, useEffect, useId, useRef, useState } from "react";
import type { EstadoHistorial } from "../../shared/historial";
import type { ResumenSolicitud } from "../../shared/solicitud";
import { rutaAdjunto } from "../api";
import { Descargar } from "../Descargar";
import { duracion, fechaYHora } from "./formato";

/** `tbestados` ids (`modEnumeradores.bas` at 26be0a2). */
const DESARROLLO_TECNICO = 3;
const MODIFICACION = 4;
const VALIDACION = 5;
const REVISION = 6;
const APROBADA = 8;
const RECHAZADA = 9;

export type Situacion = "terminada" | "actual" | "pendiente";
export type Fase = { estado: EstadoHistorial; situacion: Situacion };

/** The summary names the state and the history has its number. A rejected one needs neither. */
export function idFaseActual(
  resumen: Pick<ResumenSolicitud, "estado" | "rechazada">,
  estados: EstadoHistorial[],
): number | undefined {
  if (resumen.rechazada) return RECHAZADA;
  return estados.find((e) => e.nombre === resumen.estado)?.id;
}

/**
 * Steps of `GenerarHTML_VisualizadorDeEstado` (`WorkflowServicio.cls:98` at 26be0a2), in the order of the catalog:
 * «Rechazado» only when it is the current one, and then without «Aprobada».
 */
export function fasesVisibles(estados: EstadoHistorial[], idActual: number): Fase[] {
  const actual = estados.findIndex((e) => e.id === idActual);
  return estados.flatMap((estado, i) => {
    if (estado.id === RECHAZADA && idActual !== RECHAZADA) return [];
    if (estado.id === APROBADA && idActual === RECHAZADA) return [];
    const situacion: Situacion = i < actual ? "terminada" : i === actual ? "actual" : "pendiente";
    return [{ estado, situacion }];
  });
}

const PALABRAS: Record<Situacion, string> = {
  terminada: "Fase terminada",
  actual: "Fase actual",
  pendiente: "Fase no alcanzada",
};
const PLAY = "M9 7l8 5-8 5z";

function marca({ estado, situacion }: Fase): string | undefined {
  if (situacion === "terminada" || (situacion === "actual" && estado.id === APROBADA)) {
    return TRAZOS_COMUNES.check;
  }
  if (situacion === "pendiente") return undefined;
  return estado.id === RECHAZADA ? TRAZOS_COMUNES.x : PLAY;
}

const cuando = (guardada: string | null) => (guardada ? fechaYHora(guardada) : "-");

/** «Ciclos» of the Access: rejections in the technical phases and RAC rounds in the other two. */
function ciclos({ id, detalle }: EstadoHistorial): string | null {
  const vueltas = detalle?.vueltas;
  if (!vueltas) return null;
  if (id === VALIDACION || id === REVISION) return `v${vueltas}`;
  if (id !== DESARROLLO_TECNICO && id !== MODIFICACION) return `${vueltas}`;
  // The same wording for any number.
  return `${vueltas} iteraciones`;
}

/** What the magnifier of a finished phase opens (`WorkflowServicio.cls:447` at 26be0a2). */
export function DetalleFase({
  idSolicitud,
  estado,
}: {
  idSolicitud: string;
  estado: EstadoHistorial;
}) {
  const d = estado.detalle;
  if (!d) return null;
  const vueltas = ciclos(estado);
  return (
    <>
      <dl className="sol-fase-datos">
        <dt>Inicio:</dt>
        <dd>{cuando(d.inicio)}</dd>
        <dt>Fin:</dt>
        <dd>{cuando(d.fin)}</dd>
        <dt>Total:</dt>
        <dd>{duracion(estado.minutos)}</dd>
        <dt>Actor cierre:</dt>
        <dd>{d.cerradoPor}</dd>
        {vueltas && (
          <>
            <dt>Ciclos:</dt>
            <dd>{vueltas}</dd>
          </>
        )}
      </dl>
      {d.idAdjunto !== null && (
        <div>
          <Descargar ruta={rutaAdjunto(idSolicitud, d.idAdjunto)}>
            Abrir Word<span className="sr"> de {estado.nombre}</span>
          </Descargar>
        </div>
      )}
    </>
  );
}

/**
 * Brings a step to the middle of the box that scrolls it, as the Access does on opening (`WorkflowServicio.cls:513`).
 * The page itself is left where it is, and so is the focus.
 */
function centrar(paso: Element | null | undefined) {
  let caja = paso?.parentElement;
  while (caja && !/auto|scroll/.test(getComputedStyle(caja).overflowY)) caja = caja.parentElement;
  if (!paso || !caja || caja === document.body || caja === document.documentElement) return;
  const { top, height } = paso.getBoundingClientRect();
  const margen = Math.max(0, (caja.clientHeight - height) / 2);
  caja.scrollTo({
    top: caja.scrollTop + top - caja.getBoundingClientRect().top - margen,
    behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth",
  });
}

type Props = {
  estados: EstadoHistorial[];
  idActual: number;
  /** What the current phase shows instead of its description. */
  actual: ReactNode;
  /** What the magnifier of a finished phase opens. */
  detalle: (estado: EstadoHistorial) => ReactNode;
  /** Mark of the current phase, if it is not the usual one. */
  trazoActual?: string;
};

/** Every phase of the solicitud, one under the other and joined by a line. */
export function Fases({ estados, idActual, actual, detalle, trazoActual }: Props) {
  const base = useId();
  const lista = useRef<HTMLOListElement>(null);
  // In the next frame: the record takes the focus to its title when it opens, which would undo it.
  useEffect(() => {
    const cuadro = requestAnimationFrame(() =>
      centrar(lista.current?.querySelector('[aria-current="step"]')),
    );
    return () => cancelAnimationFrame(cuadro);
  }, []);
  const [abiertas, setAbiertas] = useState<ReadonlySet<number>>(new Set());
  const alternar = (id: number) =>
    setAbiertas((antes) => {
      const ahora = new Set(antes);
      if (!ahora.delete(id)) ahora.add(id);
      return ahora;
    });
  return (
    <ol className="sol-fases" aria-label="Fases de la solicitud" ref={lista}>
      {fasesVisibles(estados, idActual).map((fase) => {
        const { estado, situacion } = fase;
        const abierta = abiertas.has(estado.id);
        const trazo = (situacion === "actual" && trazoActual) || marca(fase);
        return (
          <li
            key={estado.id}
            className={`sol-fase ${situacion}${estado.id === RECHAZADA ? " rechazada" : ""}`}
            aria-current={situacion === "actual" ? "step" : undefined}
          >
            <span className={`sol-fase-marca${trazo === PLAY ? " play" : ""}`} aria-hidden="true">
              {trazo && <Trazo d={trazo} tam="sm" />}
            </span>
            <div className="sol-fase-cuerpo">
              <div className="sol-fase-titulo">
                <h4>
                  <span className="sol-fase-nombre">{estado.nombre}</span>
                  <span className="sr">. {PALABRAS[situacion]}</span>
                </h4>
                {situacion === "terminada" && (
                  <button
                    type="button"
                    className="sol-lupa"
                    aria-label={`Ver detalle de ${estado.nombre}`}
                    title="Ver detalle"
                    aria-expanded={abierta}
                    aria-controls={abierta ? `${base}-${estado.id}` : undefined}
                    onClick={() => alternar(estado.id)}
                  >
                    <Trazo d={TRAZOS_COMUNES.search} tam="sm" />
                  </button>
                )}
              </div>
              {situacion === "actual" ? (
                actual
              ) : (
                <p className="sol-fase-desc">{estado.descripcion}</p>
              )}
              {situacion === "terminada" && abierta && (
                <div className="sol-fase-detalle" id={`${base}-${estado.id}`}>
                  {detalle(estado)}
                </div>
              )}
            </div>
          </li>
        );
      })}
    </ol>
  );
}
