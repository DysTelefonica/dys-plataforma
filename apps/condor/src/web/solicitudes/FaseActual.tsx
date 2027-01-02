import type { ReactNode, SyntheticEvent } from "react";
import type { HistorialSolicitud } from "../../shared/historial";
import type { Me } from "../../shared/me";
import type { CambiosRechazo } from "../../shared/rechazo";
import type { Requisito } from "../../shared/requisitos";
import type { ResumenSolicitud } from "../../shared/solicitud";
import type { Pendiente } from "../pendientes/lista";
import { Pendientes } from "../pendientes/Pendientes";
import { fechaYHora, o } from "./formato";
import { libre, Tabla } from "./Historial";
import { Requisitos } from "./Requisitos";

/** `tbestados` ids (`modEnumeradores.bas` at 26be0a2). */
const PREREGISTRO = 1;
const DESARROLLO_TECNICO = 3;
const REVISION = 6;
const APROBADA = 8;
const RECHAZADA = 9;

const LAPIZ = "M4 20h4L19 9l-4-4L4 16z M13.5 6.5l4 4";

/** Mark of the current phase when it is not the play arrow: a pencil while Calidad reviews the corrections. */
export const trazoDeFase = (resumen: ResumenSolicitud) =>
  resumen.avisoEstado?.titulo?.startsWith("Revisión de Subsanación") ? LAPIZ : undefined;

/** `GetVersionActualBorrador` (`ValidacionRevisionRepositorio.bas` at 26be0a2): the open round or the next one. */
export function versionBorrador(envios: HistorialSolicitud["enviosRac"]): string {
  const abierta = envios.find((e) => e.recepcion === null && e.vuelta !== null);
  return `v${abierta?.vuelta ?? Math.max(0, ...envios.map((e) => e.vuelta ?? 0)) + 1}`;
}

/**
 * `getTransicionesValidas` only offers to advance when the destination accepts the solicitud
 * (`WorkflowServicio.cls:1006` and `:1052` at 26be0a2). Without the data to know it, it is offered.
 */
export function puedeAvanzar(
  estado: number | null,
  requisitos: Requisito[] | undefined,
  resumen: ResumenSolicitud,
): boolean {
  const cumplido = (clave: string) =>
    requisitos?.find((r) => r.clave === clave)?.estado !== "pendiente";
  if (estado === PREREGISTRO) return cumplido("datos-generales");
  if (estado !== DESARROLLO_TECNICO) return true;
  // Returned by Calidad, it also needs changes made since then.
  if (resumen.motivoRechazo !== null && !resumen.verCambiosRechazo) return false;
  return cumplido("parte-tecnica");
}

/** Role of each notice of the Access (`WorkflowServicio.cls:161-268`): warning, progress or neutral. */
function tonoAviso(estado: number | null, titulo: string | null | undefined): string {
  if (estado === RECHAZADA) return "red";
  if (estado !== DESARROLLO_TECNICO) return "blu";
  return titulo === "Cambios detectados:" ? "grn" : "red";
}

const cerrar = (e: SyntheticEvent<HTMLElement>) => {
  const plegado = e.currentTarget.closest("details");
  if (plegado) plegado.open = false;
  plegado?.querySelector("summary")?.focus();
};

/** What the Access opens in a separate window: here it unfolds under its button. */
export function Ventana({
  id,
  boton,
  titulo,
  cierre = "Salir",
  children,
}: {
  id?: string;
  boton: string;
  titulo: string;
  /** Caption of the button that closes it: «Salir» is the one of the viewer window. */
  cierre?: string;
  children: ReactNode;
}) {
  return (
    <div id={id}>
      <details className="sol-ventana">
        <summary className="btn sm">{boton}</summary>
        <div className="sol-ventana-cuerpo">
          <p className="sol-ventana-titulo">{titulo}</p>
          {children}
          <button type="button" className="btn sm" onClick={cerrar}>
            {cierre}
          </button>
        </div>
      </details>
    </div>
  );
}

/** `GenerarHTML_DeltasRechazo` (`WorkflowServicio.cls:3942` at 26be0a2), of the last rejection. */
export function Delta({ cambios }: { cambios: CambiosRechazo | null | undefined }) {
  const hay = cambios?.bloques.some((b) => b.campos.length > 0);
  if (cambios?.ilegible) {
    return (
      <p className="note amb">Hay cambios guardados tras este rechazo, pero no se pueden leer.</p>
    );
  }
  if (!cambios || !hay) {
    return <p>No se han detectado cambios técnicos registrados para este rechazo.</p>;
  }
  return (
    <>
      <p>
        Modificado por: <b>{o(cambios.modificadoPor, "")}</b>
        {cambios.fecha && ` el ${fechaYHora(cambios.fecha)}`}
      </p>
      {cambios.bloques.map(({ nombre, campos }) => (
        <Tabla
          key={nombre}
          nombre={nombre}
          conTitulo
          columnas={["Campo", "Antes", "Después"]}
          filas={
            campos.length === 0
              ? [{ clave: nombre, celdas: ["Sin cambios"] }]
              : campos.map((c) => ({
                  clave: c.campo,
                  celdas: [libre(c.campo), libre(c.antes, "(Vacío)"), libre(c.despues, "(Vacío)")],
                }))
          }
        />
      ))}
    </>
  );
}

type Props = {
  /** Prefix of the ids of the record, so that the summary can open the reason. */
  base: string;
  rol: Me["rol"];
  resumen: ResumenSolicitud | undefined;
  /** Id of the state; null if it cannot be known. */
  estado: number | null;
  /** Without knowing the phase, no pending action is announced yet. */
  faseConocida: boolean;
  requisitos: Requisito[] | undefined;
  /** While the requirements load or if they fail. */
  carga?: ReactNode;
  historial: HistorialSolicitud | undefined;
  /** Name of the next phase. */
  siguiente?: string;
  /** The parts of the history that show in this phase. */
  partes?: ReactNode;
};

/**
 * What the Access draws inside the current phase (`GenerarHTML_VisualizadorDeEstado`,
 * `WorkflowServicio.cls:150-390` at 26be0a2), each thing in its order.
 */
export function FaseActual({
  base,
  rol,
  resumen,
  estado,
  faseConocida,
  requisitos,
  carga,
  historial,
  siguiente,
  partes,
}: Props) {
  const ultimosCambios = historial?.rechazos[0]?.cambios;
  const devuelta = estado === DESARROLLO_TECNICO && resumen && resumen.motivoRechazo !== null;
  const subsanacion = resumen !== undefined && trazoDeFase(resumen) !== undefined;
  const gestiona = rol !== "tecnico";
  const avanza = resumen ? puedeAvanzar(estado, requisitos, resumen) : true;
  const borrador = historial && versionBorrador(historial.enviosRac);
  const acciones = (nombre: string, filtro: (p: Pendiente) => boolean) =>
    resumen &&
    faseConocida && (
      <Pendientes
        etiqueta={`Acciones de la fase «${o(resumen.estado, "Desconocido")}»${nombre}`}
        lugar="fase"
        rol={rol}
        estado={estado}
        conMotivo={resumen.motivoRechazo !== null}
        filtro={filtro}
        siguiente={siguiente}
        borrador={borrador}
      />
    );
  const botones = acciones(
    "",
    (p) => !p.peligro && p.clave !== "corregir-motivo" && (avanza || !p.aSiguiente),
  );
  // An approved one only goes back while the last round of the RAC is approved (`:1198`).
  const sinVuelta = estado === APROBADA && historial?.enviosRac[0]?.resultado !== "APROBADO";
  const visibles = requisitos?.filter((r) => !r.oculto);
  // The Access shows no list where it has none (Aprobada, Rechazada and after a rejection).
  const lista = (
    <>
      {carga}
      {visibles && visibles.length > 0 && <Requisitos requisitos={visibles} />}
    </>
  );

  return (
    <div className="sol-actual">
      {resumen?.descripcionEstado && <p>{resumen.descripcionEstado}</p>}
      {resumen?.avisoEstado && (
        <div className={`note ${tonoAviso(estado, resumen.avisoEstado.titulo)}`}>
          <p>
            {resumen.avisoEstado.titulo && <b>{resumen.avisoEstado.titulo} </b>}
            {resumen.avisoEstado.texto}
          </p>
          {subsanacion && ultimosCambios && (
            <Ventana boton="Ver Cambios (Delta)" titulo="Cambios detectados (Subsanación)">
              <Delta cambios={ultimosCambios} />
            </Ventana>
          )}
        </div>
      )}
      {devuelta && (
        <>
          <Ventana
            id={`${base}-motivo`}
            cierre={gestiona && !resumen.verCambiosRechazo ? "Cancelar" : "Cerrar"}
            boton={`Ver Motivos Rechazo${gestiona && resumen.verCambiosRechazo ? " (Solo Lectura)" : ""}`}
            titulo={
              gestiona && !resumen.verCambiosRechazo
                ? "Actualizar motivo de rechazo"
                : "Motivo de rechazo"
            }
          >
            <p>
              <b>Comentarios</b>
            </p>
            <p className="sol-texto">{o(resumen.motivoRechazo)}</p>
            {!resumen.verCambiosRechazo &&
              acciones(": motivo", (p) => p.clave === "corregir-motivo")}
          </Ventana>
          {resumen.verCambiosRechazo && (
            <Ventana boton="Ver cambios" titulo="Cambios detectados (Subsanación)">
              <Delta cambios={ultimosCambios} />
            </Ventana>
          )}
        </>
      )}
      {estado === REVISION ? (
        <>
          {botones}
          {partes}
          {lista}
        </>
      ) : (
        <>
          {lista}
          {botones}
          {partes}
        </>
      )}
      <div className="sol-peligro">
        {acciones(": deshacer", (p) => Boolean(p.peligro) && !sinVuelta)}
      </div>
    </div>
  );
}
