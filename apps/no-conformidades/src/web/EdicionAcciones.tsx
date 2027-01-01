import { useQuery } from "@tanstack/react-query";
import { type ComponentProps, useEffect, useRef, useState } from "react";
import { Link } from "react-router";
import type { EdicionAccion, ValoresAccion } from "../shared/acciones-proyecto";
import type { PersonaElegible } from "../shared/alta-proyecto";
import type { FichaNc } from "../shared/ficha-proyecto";
import type { EdicionTarea, ValoresTarea } from "../shared/tareas-proyecto";
import {
  borrarAccion,
  borrarTarea,
  crearAccion,
  crearTarea,
  editarAccion,
  editarTarea,
  fetchEdicionAccion,
  fetchEdicionTarea,
} from "./api-ficha";
import { CampoFichero } from "./CampoFichero";
import { Dialogo } from "./Dialogo";
import { fecha } from "./definir-busqueda";
import { AnadirDocumento } from "./EdicionDocumentos";
import {
  avisoSigueCerrada,
  comprobarFichero,
  conflictoDe,
  conPropuesto,
  fraseAlEliminar,
  fraseEstado,
  impedimento,
  opcionesResponsable,
  originalAbierta,
  pideTarea,
  preguntaAccion,
  preguntaTarea,
  tituloDe,
  valorDe,
} from "./edicion-ficha";
import { useFicha } from "./FichaEditable";
import { Acciones, type Mandos } from "./FichaPartes";
import {
  CambiadoAlEliminar,
  Grabar,
  NoGrabado,
  Preparando,
  useEscritura,
  useFormulario,
  Ventana,
} from "./Formulario";
import { useOpcionesAltaNc } from "./NcAuditoriaSecciones";
import { useOpcionesAlta } from "./Nueva";
import { Campo, ListaOTexto } from "./NuevaCampos";
import { Fallo } from "./NuevaMarco";

type Accion = FichaNc["acciones"][number];
type Tarea = Accion["tareas"][number];

/** Lo que se abre: sin `accion` o sin `tarea`, para añadirla. */
type Abierta =
  | { que: "accion"; accion?: Accion }
  | { que: "tarea"; accion: Accion; tarea?: Tarea }
  | { que: "borrar-accion"; accion: Accion }
  | { que: "borrar-tarea"; accion: Accion; tarea: Tarea }
  | { que: "documento"; original: { id: number; codigo: string }; accion: Accion; tarea: Tarea };

const ACCION_VACIA: ValoresAccion = { accion: "", responsable: "", notas: "" };
const TAREA_VACIA: ValoresTarea = {
  tarea: "",
  inicio: "",
  finPrevisto: "",
  finReal: "",
  responsable: "",
  notas: "",
};
const ETIQUETAS: Record<string, string> = {
  accion: "Acción correctiva",
  tarea: "Tarea",
  inicio: "Inicio",
  finPrevisto: "Fin previsto",
  finReal: "Fin real",
  responsable: "Responsable",
  notas: "Notas",
};
const FECHAS = ["inicio", "finPrevisto", "finReal"];

/** Lo guardado ahora, pedido al abrir y solo entonces: es la `base`, y no puede cambiar mientras se escribe. */
const useLoGuardado = <T,>(
  clave: (string | number)[],
  pedir: (signal: AbortSignal) => Promise<T>,
  hace = true,
) =>
  useQuery({
    queryKey: ["edicion", ...clave],
    queryFn: ({ signal }) => pedir(signal),
    enabled: hace,
    gcTime: 0,
    staleTime: Number.POSITIVE_INFINITY,
    refetchOnWindowFocus: false,
  });

/** Los que se ofrecen como responsables: en proyecto, los jefes de proyecto; en auditoría, los de Calidad. */
function useResponsables() {
  const { nc } = useFicha();
  const deProyecto = nc.base === "nc-proyecto";
  const proyecto = useOpcionesAlta(deProyecto);
  const auditoria = useOpcionesAltaNc(!deProyecto);
  const { error, refetch } = deProyecto ? proyecto : auditoria;
  const personas = deProyecto ? proyecto.data?.jefes : auditoria.data?.responsables;
  return {
    personas,
    /** En una acción de auditoría vale además el de la implantación, que es el que se propone. */
    deAccion: deProyecto ? personas : personas && conPropuesto(personas, nc.responsable),
    error,
    refetch,
  };
}

/** Cómo se lee un valor de una acción o de una tarea. */
const leer = (jefes: PersonaElegible[]) => (campo: string, valor: string) => {
  if (FECHAS.includes(campo)) return fecha(valor);
  if (campo !== "responsable") return valor;
  return jefes.find((j) => j.valor === valor)?.nombre ?? valor;
};

/** El responsable: se elige o, en auditoría, también se escribe. */
function Responsable({
  jefes,
  guardado,
  nombre,
  ...props
}: Omit<ComponentProps<typeof Campo<"responsable">>, "campo" | "etiqueta" | "opciones"> & {
  jefes: PersonaElegible[];
  /** El que tenía al abrir, y su nombre. */
  guardado: string;
  nombre: string;
  /** Lo guardado ahora: otra persona puede haber escrito otro. */
  base: { responsable: string };
}) {
  const { nc } = useFicha();
  const ahora = props.base.responsable;
  const comunes = {
    ...props,
    campo: "responsable" as const,
    etiqueta: "Responsable",
    opciones: opcionesResponsable(jefes, ahora, ahora === guardado ? nombre : ""),
  };
  return nc.base === "nc-auditoria" ? (
    <ListaOTexto
      {...comunes}
      otro="Otra persona: escribir su nombre"
      etiquetaOtro="Nombre del responsable"
    />
  ) : (
    <Campo {...comunes} />
  );
}

function FormularioAccion({
  accion,
  valores,
  jefes,
  cerrar,
}: {
  accion: Accion | undefined;
  valores: ValoresAccion;
  jefes: PersonaElegible[];
  cerrar: () => void;
}) {
  const { nc, me, avisar } = useFicha();
  const f = useFormulario(valores);
  const { grabar, ocupado } = useEscritura((v: { base: ValoresAccion; valores: ValoresAccion }) =>
    accion ? editarAccion(me, nc, accion.id, v) : crearAccion(me, nc, v.valores),
  );
  return (
    <Ventana
      titulo={`${accion ? "Editar" : "Añadir"} acción correctiva`}
      subtitulo={accion ? `${nc.codigo}. Acción ${accion.numero}` : nc.codigo}
      sucio={f.sucio}
      ocupado={ocupado}
      marco={f.marco}
      onCerrar={cerrar}
      onGrabar={() =>
        grabar(
          { base: f.base, valores: f.valores },
          (guardada) => {
            cerrar();
            avisar({
              hecho: "Acción grabada.",
              ...(accion
                ? { ademas: fraseEstado(guardada, nc.base) }
                : { atencion: avisoSigueCerrada(guardada) }),
            });
          },
          f.rechazar,
        )
      }
      boton={<Grabar ocupado={ocupado} />}
    >
      <NoGrabado de={f} etiquetas={ETIQUETAS} mostrar={leer(jefes)} />
      <Campo {...f} campo="accion" etiqueta="Acción correctiva" tipo="lineas" obligatorio />
      <Responsable
        {...f}
        obligatorio={
          (nc.base === "nc-auditoria" && (!accion || f.base.responsable !== "")) || undefined
        }
        jefes={jefes}
        guardado={valores.responsable}
        nombre={accion?.responsable ?? ""}
      />
      <Campo {...f} campo="notas" etiqueta="Notas" tipo="lineas" />
    </Ventana>
  );
}

export function FormularioTarea({
  accion,
  guardada,
  jefes,
  nombreResponsable,
  cerrar,
}: {
  accion: Accion;
  /** Sin ella, es nueva. */
  guardada: (EdicionTarea & { id: number }) | undefined;
  jefes: PersonaElegible[];
  nombreResponsable: string;
  cerrar: () => void;
}) {
  const { nc, me, avisar } = useFicha();
  const [inicial] = useState(() => ({
    ...(guardada?.valores ?? {
      ...TAREA_VACIA,
      responsable: valorDe(jefes, accion.responsable),
    }),
    motivo: "",
    tituloEvidencia: "",
  }));
  const f = useFormulario(inicial);
  const [fichero, setFichero] = useState<File>();
  const { grabar, ocupado } = useEscritura((v: typeof inicial) => {
    const { motivo, tituloEvidencia, ...valores } = v;
    const evidencia = pide.evidencia && fichero && { fichero, titulo: tituloEvidencia };
    if (!guardada) return crearTarea(me, nc, accion.id, valores, evidencia || undefined);
    const { motivo: _m, tituloEvidencia: _t, ...base } = f.base;
    const cuerpo = { base, valores, motivo: pide.motivo ? motivo : "" };
    return editarTarea(me, nc, guardada.id, cuerpo, evidencia || undefined);
  });
  const segunFechas = pideTarea(f.valores, guardada && f.base, guardada?.documentos ?? 0);
  // Si el servidor pide la evidencia, se enseña aunque aquí no constara que hiciera falta.
  const pide = {
    ...segunFechas,
    evidencia: segunFechas.evidencia || (f.valores.finReal !== "" && !!f.errores.evidencia),
  };
  const elegir = (elegido: File | undefined) => {
    const propuesto = fichero ? tituloDe(fichero.name) : "";
    setFichero(elegido);
    if (elegido && f.valores.tituloEvidencia === propuesto) {
      f.poner({ tituloEvidencia: tituloDe(elegido.name) });
    }
    // Se dice al elegirlo, sin esperar a grabar.
    f.marcar("evidencia", elegido && comprobarFichero(elegido));
  };
  return (
    <Ventana
      titulo={`${guardada ? "Editar" : "Añadir"} tarea`}
      subtitulo={`Acción ${accion.numero}. ${accion.texto}`}
      sucio={f.sucio || fichero !== undefined}
      ocupado={ocupado}
      marco={f.marco}
      onCerrar={cerrar}
      onGrabar={() => {
        const malo = pide.evidencia && fichero && comprobarFichero(fichero);
        if (malo) {
          f.rechazarCampos({ evidencia: malo });
          return;
        }
        grabar(
          f.valores,
          (respuesta) => {
            cerrar();
            avisar({ hecho: "Tarea grabada.", ademas: fraseEstado(respuesta, nc.base) });
          },
          f.rechazar,
        );
      }}
      boton={
        <Grabar
          ocupado={ocupado}
          {...(pide.evidencia && fichero && { enCurso: "Subiendo el fichero…" })}
        />
      }
    >
      <NoGrabado de={f} etiquetas={ETIQUETAS} mostrar={leer(jefes)} />
      <Campo {...f} campo="tarea" etiqueta="Tarea" tipo="lineas" obligatorio />
      <div className="fechas">
        <Campo {...f} campo="inicio" etiqueta="Inicio" tipo="date" />
        <Campo {...f} campo="finPrevisto" etiqueta="Fin previsto" tipo="date" />
        <Campo {...f} campo="finReal" etiqueta="Fin real" tipo="date" />
      </div>
      <p className={pide.finAntesDelInicio ? "pendiente" : "sr"} role="status">
        {pide.finAntesDelInicio && "El fin previsto es anterior al inicio. Se puede grabar así."}
      </p>
      {pide.motivo && (
        <Campo
          {...f}
          campo="motivo"
          etiqueta="Motivo de la replanificación"
          ayuda="Ha cambiado el fin previsto. Queda anotado en «Replanificaciones»."
          tipo="lineas"
          obligatorio
        />
      )}
      {pide.evidencia && (
        <>
          <CampoFichero
            campo="evidencia"
            etiqueta="Evidencia"
            ayuda="Para terminar una tarea hay que adjuntar un documento que lo demuestre."
            error={f.errores.evidencia}
            elegir={elegir}
          />
          <Campo {...f} campo="tituloEvidencia" etiqueta="Título de la evidencia" />
        </>
      )}
      <Responsable
        {...f}
        ayuda="Si lo deja vacío, el de la acción."
        jefes={jefes}
        guardado={inicial.responsable}
        nombre={nombreResponsable}
      />
      <Campo {...f} campo="notas" etiqueta="Notas" tipo="lineas" />
    </Ventana>
  );
}

function VentanaAccion({ accion, cerrar }: { accion: Accion | undefined; cerrar: () => void }) {
  const { nc } = useFicha();
  const responsables = useResponsables();
  const guardada = useLoGuardado(
    ["accion", nc.base, nc.id, accion?.id ?? 0],
    (signal) => fetchEdicionAccion(nc, accion?.id ?? 0, signal),
    accion !== undefined,
  );
  const jefes = responsables.deAccion;
  const valores = accion
    ? guardada.data?.valores
    : jefes && { ...ACCION_VACIA, responsable: valorDe(jefes, nc.responsable) };
  if (!jefes || !valores) {
    return (
      <Ventana
        titulo={`${accion ? "Editar" : "Añadir"} acción correctiva`}
        subtitulo={nc.codigo}
        onCerrar={cerrar}
      >
        <Preparando
          error={responsables.error ?? guardada.error}
          reintentar={() => {
            if (responsables.error) void responsables.refetch();
            if (guardada.error) void guardada.refetch();
          }}
        />
      </Ventana>
    );
  }
  return <FormularioAccion {...{ accion, valores, jefes, cerrar }} />;
}

function VentanaTarea({
  accion,
  tarea,
  cerrar,
}: {
  accion: Accion;
  tarea: Tarea | undefined;
  cerrar: () => void;
}) {
  const { nc } = useFicha();
  const responsables = useResponsables();
  const guardada = useLoGuardado(
    ["tarea", nc.base, nc.id, tarea?.id ?? 0],
    (signal) => fetchEdicionTarea(nc, tarea?.id ?? 0, signal),
    tarea !== undefined,
  );
  const jefes = responsables.personas;
  if (!jefes || (tarea && !guardada.data)) {
    return (
      <Ventana
        titulo={`${tarea ? "Editar" : "Añadir"} tarea`}
        subtitulo={`Acción ${accion.numero}. ${accion.texto}`}
        onCerrar={cerrar}
      >
        <Preparando
          error={responsables.error ?? guardada.error}
          reintentar={() => {
            if (responsables.error) void responsables.refetch();
            if (guardada.error) void guardada.refetch();
          }}
        />
      </Ventana>
    );
  }
  return (
    <FormularioTarea
      accion={accion}
      guardada={tarea && guardada.data && { ...guardada.data, id: tarea.id }}
      jefes={jefes}
      nombreResponsable={tarea?.responsable ?? ""}
      cerrar={cerrar}
    />
  );
}

/** La pregunta antes de eliminar, con lo que se va y lo que se queda según lo guardado ahora. */
function Eliminar<G extends { valores: Record<string, string> }>({
  titulo,
  guardada,
  pregunta,
  borrar,
  hecho,
  cerrar,
}: {
  titulo: string;
  guardada: ReturnType<typeof useLoGuardado<G>>;
  pregunta: (g: G) => string;
  borrar: (g: G) => ReturnType<typeof borrarAccion>;
  hecho: string;
  cerrar: () => void;
}) {
  const { avisar, nc, viendo } = useFicha();
  const { personas = [] } = useResponsables();
  const { grabar, ocupado } = useEscritura(borrar);
  const [rechazo, setRechazo] = useState<{ error: unknown; antes: G }>();
  const conflicto = conflictoDe(rechazo?.error);
  const aviso = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (rechazo) aviso.current?.focus();
  }, [rechazo]);
  const { data, isFetching } = guardada;
  const mostrar = leer(personas);
  return (
    <Dialogo
      titulo={titulo}
      texto={data ? pregunta(data) : ""}
      si={ocupado ? "Eliminando…" : "Eliminar"}
      no="Cancelar"
      peligro
      ocupado={ocupado}
      espera={!data || isFetching}
      impedido={viendo}
      onNo={cerrar}
      onSi={() =>
        data &&
        grabar(
          data,
          (respuesta) => {
            cerrar();
            const atencion = respuesta.aviso ?? undefined;
            avisar({ hecho, ademas: fraseAlEliminar(respuesta, nc.base), atencion });
          },
          (error) => {
            setRechazo({ error, antes: data });
            // Lo que se pregunta pasa a ser lo que hay ahora.
            if (conflictoDe(error)) void guardada.refetch();
          },
        )
      }
    >
      {!data && <Preparando error={guardada.error} reintentar={() => void guardada.refetch()} />}
      {rechazo && (
        <div ref={aviso} tabIndex={-1}>
          {conflicto ? (
            <CambiadoAlEliminar
              conflicto={conflicto}
              antes={rechazo.antes.valores}
              etiquetas={ETIQUETAS}
              mostrar={mostrar}
            />
          ) : (
            <Fallo error={rechazo.error} comprobar="no se ha eliminado" />
          )}
        </div>
      )}
    </Dialogo>
  );
}

function EliminarAccion({ accion, cerrar }: { accion: Accion; cerrar: () => void }) {
  const { nc, me } = useFicha();
  const guardada = useLoGuardado<EdicionAccion>(["accion", nc.base, nc.id, accion.id], (signal) =>
    fetchEdicionAccion(nc, accion.id, signal),
  );
  return (
    <Eliminar
      titulo={`¿Eliminar la acción ${accion.numero}?`}
      guardada={guardada}
      pregunta={(g) => preguntaAccion(g.valores.accion, g.tareas.length, g)}
      borrar={(g) => borrarAccion(me, nc, accion.id, { ...g.valores, huella: g.huella })}
      hecho="Acción eliminada."
      cerrar={cerrar}
    />
  );
}

function EliminarTarea({
  accion,
  tarea,
  cerrar,
}: {
  accion: Accion;
  tarea: Tarea;
  cerrar: () => void;
}) {
  const { nc, me } = useFicha();
  const guardada = useLoGuardado<EdicionTarea>(["tarea", nc.base, nc.id, tarea.id], (signal) =>
    fetchEdicionTarea(nc, tarea.id, signal),
  );
  return (
    <Eliminar
      titulo={`¿Eliminar la tarea ${accion.numero}.${tarea.numero}?`}
      guardada={guardada}
      pregunta={(g) => preguntaTarea(g.valores.tarea, g)}
      borrar={(g) => borrarTarea(me, nc, tarea.id, { ...g.valores, huella: g.huella })}
      hecho="Tarea eliminada."
      cerrar={cerrar}
    />
  );
}

/** «Acciones y tareas», con lo necesario para cambiarlas. */
export function EdicionAcciones() {
  const { nc, me, planificando } = useFicha();
  const [abierta, setAbierta] = useState<Abierta>();
  const anadir = useRef<HTMLButtonElement>(null);
  const motivo = impedimento(nc, me.rol, "acciones");
  const borrada = nc.estado === "BORRADA";
  const incompleta = nc.porCompletar.includes("general");
  const cerrar = () => setAbierta(undefined);

  // Tras un control no conforme se empieza añadiendo una. El foco, antes en el botón: es adonde vuelve al cerrar.
  useEffect(() => {
    if (!planificando || !anadir.current) return;
    anadir.current.focus();
    setAbierta({ que: "accion" });
  }, [planificando]);

  const original = originalAbierta(nc, me.rol);
  const soloDocumentos: Mandos | undefined = original && {
    accion: () => null,
    tarea: (accion, tarea) => (
      <button
        type="button"
        className="btn mini"
        aria-label={`Añadir un documento a la tarea ${accion.numero}.${tarea.numero}`}
        onClick={() => setAbierta({ que: "documento", original, accion, tarea })}
      >
        Añadir documento
      </button>
    ),
    pie: () => null,
  };
  const mandos: Mandos | undefined = motivo
    ? soloDocumentos
    : {
        accion: (accion) => (
          <div className="acciones">
            <button
              type="button"
              className="btn mini"
              disabled={borrada}
              aria-label={`Editar la acción ${accion.numero}`}
              onClick={() => setAbierta({ que: "accion", accion })}
            >
              Editar
            </button>
            <button
              type="button"
              className="btn mini rojo"
              aria-label={`Eliminar la acción ${accion.numero}`}
              onClick={() => setAbierta({ que: "borrar-accion", accion })}
            >
              Eliminar
            </button>
          </div>
        ),
        tarea: (accion, tarea) => (
          <div className="acciones">
            <button
              type="button"
              className="btn mini"
              disabled={borrada}
              aria-label={`Editar la tarea ${accion.numero}.${tarea.numero}`}
              onClick={() => setAbierta({ que: "tarea", accion, tarea })}
            >
              Editar
            </button>
            <button
              type="button"
              className="btn mini rojo"
              aria-label={`Eliminar la tarea ${accion.numero}.${tarea.numero}`}
              onClick={() => setAbierta({ que: "borrar-tarea", accion, tarea })}
            >
              Eliminar
            </button>
          </div>
        ),
        pie: (accion) =>
          !incompleta && (
            <div className="pie">
              <button
                type="button"
                className="btn mini"
                aria-label={`Añadir una tarea a la acción ${accion.numero}`}
                onClick={() => setAbierta({ que: "tarea", accion })}
              >
                Añadir tarea
              </button>
            </div>
          ),
      };
  return (
    <>
      {nc.original && (
        <p className="note">
          Está vinculada a <Link to={`/proyecto/${nc.original.id}`}>{nc.original.codigo}</Link>: las
          acciones y tareas son las de la original y se cambian allí.
          {original && " Desde aquí solo se pueden añadir documentos a sus tareas."}
        </p>
      )}
      {motivo ? (
        // En una vinculada ya está dicho; a un técnico, además, que él no las cambia.
        (!nc.original || me.rol === "tecnico") && <p className="note">{motivo}</p>
      ) : incompleta ? (
        <p className="note">Faltan datos en «General». Complételos para poder añadir acciones.</p>
      ) : (
        <div className="ph">
          <h2>Acciones correctivas</h2>
          <button
            type="button"
            className="btn pri"
            ref={anadir}
            onClick={() => setAbierta({ que: "accion" })}
          >
            Añadir acción
          </button>
        </div>
      )}
      {!motivo && borrada && (
        <p className="note">
          Está borrada. Puede añadir y eliminar acciones y tareas, confirmándolo; para editarlas,
          primero hay que habilitarla.
        </p>
      )}
      <Acciones base={nc.base} acciones={nc.acciones} mandos={mandos} />
      {abierta?.que === "accion" && <VentanaAccion accion={abierta.accion} cerrar={cerrar} />}
      {abierta?.que === "tarea" && (
        <VentanaTarea accion={abierta.accion} tarea={abierta.tarea} cerrar={cerrar} />
      )}
      {abierta?.que === "borrar-accion" && (
        <EliminarAccion accion={abierta.accion} cerrar={cerrar} />
      )}
      {abierta?.que === "borrar-tarea" && (
        <EliminarTarea accion={abierta.accion} tarea={abierta.tarea} cerrar={cerrar} />
      )}
      {abierta?.que === "documento" && (
        <AnadirDocumento
          dueno={{ ...abierta.original, base: nc.base, tareas: [] }}
          tarea={{
            id: abierta.tarea.id,
            nombre: `la tarea ${abierta.accion.numero}.${abierta.tarea.numero} de ${abierta.original.codigo}`,
          }}
          cerrar={cerrar}
        />
      )}
    </>
  );
}
