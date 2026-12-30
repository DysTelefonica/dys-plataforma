import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  type CSSProperties,
  type FormEvent,
  type KeyboardEvent,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { Link, useLocation, useParams, useSearchParams } from "react-router";
import type {
  AccionArbol,
  ArbolRespuesta,
  EdicionDetalle,
  PlanArbol,
  RiesgoArbol,
} from "../shared/arbol";
import type { Me } from "../shared/me";
import { type TipoPlanRuta, tipoPlanARuta } from "../shared/planes-escritura";
import {
  actualizarEdicion,
  ErrorApi,
  eliminarAccionPlan,
  eliminarEdicion,
  eliminarPlan,
  eliminarRiesgo,
  fetchArbol,
  fetchOpcionesRiesgo,
  marcarUltimaPublicacion,
  reabrirEdicion,
  urlExportarArbol,
} from "./api";
import { invalidarCachesRiesgo } from "./FormularioRiesgo";
import { esRiesgoCompletoParaPlan, FormularioAccion, FormularioPlan } from "./PlanesEditor";

type Nodo =
  | { id: string; tipo: "edicion"; edicion: EdicionDetalle; children: Nodo[] }
  | { id: string; tipo: "riesgo"; riesgo: RiesgoArbol; children: Nodo[] }
  | { id: string; tipo: "plan"; plan: PlanArbol; children: Nodo[] }
  | { id: string; tipo: "accion"; accion: AccionArbol; children: Nodo[] };

function construirRaiz(datos: ArbolRespuesta, mostrarRetirados: boolean): Nodo {
  const riesgosOrdenados = [...datos.riesgos].sort((a, b) => {
    if (!mostrarRetirados) {
      const pa = a.priorizacion ?? Number.MAX_SAFE_INTEGER;
      const pb = b.priorizacion ?? Number.MAX_SAFE_INTEGER;
      if (pa !== pb) return pa - pb;
    }
    const cmp = a.codigo.localeCompare(b.codigo, "es", { numeric: true });
    return cmp !== 0 ? cmp : a.idRiesgo - b.idRiesgo;
  });

  return {
    id: datos.edicion.id,
    tipo: "edicion",
    edicion: datos.edicion,
    children: riesgosOrdenados.map((r) => ({
      id: r.id,
      tipo: "riesgo",
      riesgo: r,
      children: r.planes.map((p) => ({
        id: p.id,
        tipo: "plan",
        plan: p,
        children: p.acciones.map((a) => ({
          id: a.id,
          tipo: "accion",
          accion: a,
          children: [],
        })),
      })),
    })),
  };
}

function esNodoIncompleto(nodo: Nodo, publicada: boolean): boolean {
  if (publicada) return false;
  if (nodo.tipo === "accion") return false;
  if (nodo.tipo === "edicion") return nodo.edicion.incompleto;
  if (nodo.tipo === "riesgo") return nodo.riesgo.incompleto;
  return nodo.plan.incompleto;
}

function textoNodo(nodo: Nodo): string {
  if (nodo.tipo === "edicion")
    return `ed.${nodo.edicion.edicion} ${nodo.edicion.comentarios ?? ""}`;
  if (nodo.tipo === "riesgo") {
    return [
      nodo.riesgo.codigo,
      nodo.riesgo.descripcion,
      nodo.riesgo.estado,
      nodo.riesgo.causaRaiz,
      nodo.riesgo.detectadoPor,
    ]
      .filter(Boolean)
      .join(" ")
      .toLowerCase();
  }
  if (nodo.tipo === "plan") {
    return [nodo.plan.codigo, nodo.plan.tipo, nodo.plan.disparador, nodo.plan.estado]
      .filter(Boolean)
      .join(" ")
      .toLowerCase();
  }
  return [nodo.accion.codigo, nodo.accion.descripcion, nodo.accion.responsable, nodo.accion.estado]
    .filter(Boolean)
    .join(" ")
    .toLowerCase();
}

function coincideFiltro(
  nodo: Nodo,
  query: string,
  mostrarRetirados: boolean,
  soloIncompletos: boolean,
  publicada: boolean,
): boolean {
  if (nodo.tipo === "riesgo" && nodo.riesgo.retirado && !mostrarRetirados) return false;
  if (nodo.tipo === "edicion") return true;
  const q = query.trim().toLowerCase();
  const selfQ = !q || textoNodo(nodo).includes(q);
  const selfInc = !soloIncompletos || esNodoIncompleto(nodo, publicada);
  const childMatch = nodo.children.some((c) =>
    coincideFiltro(c, query, mostrarRetirados, soloIncompletos, publicada),
  );
  if (soloIncompletos) return (selfInc && selfQ) || childMatch;
  return selfQ || childMatch;
}

function buscarConRuta(
  nodo: Nodo,
  objetivoId: string,
  ruta: Nodo[] = [],
): { nodo: Nodo; ruta: Nodo[] } | null {
  const sig = [...ruta, nodo];
  if (nodo.id === objetivoId) return { nodo, ruta: sig };
  for (const h of nodo.children) {
    const encontrado = buscarConRuta(h, objetivoId, sig);
    if (encontrado) return encontrado;
  }
  return null;
}

function etiquetaMiga(nodo: Nodo): string {
  if (nodo.tipo === "edicion") return `Ed. ${nodo.edicion.edicion}`;
  if (nodo.tipo === "riesgo") return nodo.riesgo.codigo;
  if (nodo.tipo === "plan") return nodo.plan.codigo;
  return nodo.accion.codigo;
}

function anexosDelNodo(nodo: Nodo, totalProyecto: number): number {
  if (nodo.tipo === "edicion") return nodo.edicion.anexos || totalProyecto;
  if (nodo.tipo === "riesgo") return nodo.riesgo.anexos;
  if (nodo.tipo === "plan") return nodo.plan.anexos;
  return nodo.accion.anexos;
}

function IconoPublicabilidad({ incompleto }: { incompleto: boolean }) {
  if (incompleto) {
    return (
      <span
        className="pub-ico err"
        role="img"
        title="Pendiente de completar para publicar"
        aria-label="Incompleto"
      >
        <svg width="15" height="15" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
          <path d="M12 3.2 2.4 20h19.2L12 3.2Zm1 13.8h-2v-2h2v2Zm0-3.5h-2V9h2v4.5Z" />
        </svg>
      </span>
    );
  }
  return (
    <span className="pub-ico ok" role="img" title="Listo para publicación" aria-label="Completo">
      <svg
        width="15"
        height="15"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        aria-hidden="true"
      >
        <circle cx="12" cy="12" r="9" />
        <path d="m8.5 12.5 2.3 2.3 4.7-5" />
      </svg>
    </span>
  );
}

type EditorArbol =
  | { modo: "crear-plan"; idRiesgo: number; tipo: TipoPlanRuta }
  | { modo: "editar-plan"; idRiesgo: number; plan: PlanArbol }
  | { modo: "crear-accion"; idRiesgo: number; plan: PlanArbol; fechaMaterializado: string | null }
  | {
      modo: "editar-accion";
      idRiesgo: number;
      plan: PlanArbol;
      accion: AccionArbol;
      fechaMaterializado: string | null;
    };

export function ArbolRiesgos({ me }: { me: Me }) {
  const { id } = useParams();
  const location = useLocation();
  const queryClient = useQueryClient();
  const [searchParams, setSearchParams] = useSearchParams();
  const idProyecto = Number(id);
  const edicionParam = searchParams.get("edicion");
  const edicionIdParam = searchParams.get("edicionId");
  const edicionSolicitada = edicionParam ? Number(edicionParam) : undefined;
  const edicionIdSolicitada = edicionIdParam ? Number(edicionIdParam) : undefined;

  const estadoNav = location.state as { mensaje?: string } | null;
  const [mensajeArbol, setMensajeArbol] = useState<string | null>(estadoNav?.mensaje ?? null);
  const [errorArbol, setErrorArbol] = useState<string | null>(null);
  const [riesgoPendienteEliminar, setRiesgoPendienteEliminar] = useState<RiesgoArbol | null>(null);
  const [planPendienteEliminar, setPlanPendienteEliminar] = useState<{
    idRiesgo: number;
    plan: PlanArbol;
  } | null>(null);
  const [accionPendienteEliminar, setAccionPendienteEliminar] = useState<{
    idRiesgo: number;
    plan: PlanArbol;
    accion: AccionArbol;
  } | null>(null);
  const [editorArbol, setEditorArbol] = useState<EditorArbol | null>(null);

  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ["arbol-riesgos", idProyecto, edicionSolicitada ?? null, edicionIdSolicitada ?? null],
    queryFn: ({ signal }) => fetchArbol(idProyecto, edicionSolicitada, signal, edicionIdSolicitada),
    enabled: Number.isInteger(idProyecto) && idProyecto > 0,
  });

  const { data: opciones } = useQuery({
    queryKey: ["opciones-riesgo", idProyecto],
    queryFn: ({ signal }) => fetchOpcionesRiesgo(idProyecto, signal),
    enabled: Number.isInteger(idProyecto) && idProyecto > 0,
    retry: false,
  });

  const mutacionEliminarRiesgo = useMutation({
    mutationFn: (idRiesgo: number) => eliminarRiesgo(idProyecto, idRiesgo),
    onSuccess: (_res, idRiesgo) => {
      const codigo = riesgoPendienteEliminar?.codigo ?? `#${idRiesgo}`;
      setRiesgoPendienteEliminar(null);
      setErrorArbol(null);
      setMensajeArbol(`Riesgo ${codigo} eliminado correctamente.`);
      invalidarCachesRiesgo(queryClient, idProyecto, idRiesgo);
    },
    onError: (err) => {
      setRiesgoPendienteEliminar(null);
      setErrorArbol(
        err instanceof ErrorApi && err.texto
          ? err.texto
          : "No se ha podido eliminar el riesgo seleccionado.",
      );
    },
  });

  const mutacionEliminarPlan = useMutation({
    mutationFn: ({ idRiesgo, plan }: { idRiesgo: number; plan: PlanArbol }) =>
      eliminarPlan(idProyecto, idRiesgo, tipoPlanARuta(plan.tipo), plan.idPlan),
    onSuccess: (_res, { idRiesgo, plan }) => {
      setPlanPendienteEliminar(null);
      setEditorArbol(null);
      setErrorArbol(null);
      setMensajeArbol(`Plan ${plan.codigo} eliminado correctamente.`);
      nodoObjetivoPendienteRef.current = `R|${idRiesgo}`;
      invalidarCachesRiesgo(queryClient, idProyecto, idRiesgo);
    },
    onError: (err) => {
      setPlanPendienteEliminar(null);
      setErrorArbol(
        err instanceof ErrorApi && err.texto
          ? err.texto
          : "No se ha podido eliminar el plan seleccionado.",
      );
    },
  });

  const mutacionEliminarAccion = useMutation({
    mutationFn: ({
      idRiesgo,
      plan,
      accion,
    }: {
      idRiesgo: number;
      plan: PlanArbol;
      accion: AccionArbol;
    }) =>
      eliminarAccionPlan(
        idProyecto,
        idRiesgo,
        tipoPlanARuta(plan.tipo),
        plan.idPlan,
        accion.idAccion,
      ),
    onSuccess: (res, { idRiesgo, plan, accion }) => {
      setAccionPendienteEliminar(null);
      setEditorArbol(null);
      setErrorArbol(null);
      setMensajeArbol(
        `Acción ${accion.codigo} eliminada correctamente (estado del plan: ${res.estadoPlan}).`,
      );
      nodoObjetivoPendienteRef.current = plan.id;
      invalidarCachesRiesgo(queryClient, idProyecto, idRiesgo);
    },
    onError: (err) => {
      setAccionPendienteEliminar(null);
      setErrorArbol(
        err instanceof ErrorApi && err.texto
          ? err.texto
          : "No se ha podido eliminar la acción seleccionada.",
      );
    },
  });

  const [mostrarRetirados, setMostrarRetirados] = useState(false);
  const [mostrarDescripcion, setMostrarDescripcion] = useState(true);
  const [soloIncompletos, setSoloIncompletos] = useState(false);
  const [busqueda, setBusqueda] = useState("");
  const [seleccionadoId, setSeleccionadoId] = useState<string>("");
  const [abiertos, setAbiertos] = useState<Set<string>>(() => new Set());
  const [anchoArbol, setAnchoArbol] = useState<number>(44);
  const [arrastrando, setArrastrando] = useState(false);
  const [editandoEdicion, setEditandoEdicion] = useState(false);
  const [confirmandoAccion, setConfirmandoAccion] = useState<"reabrir" | "eliminar" | null>(null);
  const [avisoEdicion, setAvisoEdicion] = useState<{ tipo: "ok" | "err"; texto: string } | null>(
    null,
  );
  const [formEdicion, setFormEdicion] = useState({
    elaborado: "",
    revisado: "",
    aprobado: "",
    fechaMaxProximaPublicacion: "",
    entregadoACliente: false,
    comentarios: "",
  });
  const arbolRef = useRef<HTMLDivElement>(null);
  const workspaceRef = useRef<HTMLDivElement>(null);
  const mantenerNodoEdicionRef = useRef(false);

  const invalidarTrasMutacion = async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ["arbol-riesgos", idProyecto] }),
      queryClient.invalidateQueries({ queryKey: ["gestiones"] }),
      queryClient.invalidateQueries({ queryKey: ["tareas"] }),
      queryClient.invalidateQueries({ queryKey: ["tareas-resumen"] }),
    ]);
  };

  const mutGuardarEdicion = useMutation({
    mutationFn: (idEdicion: number) =>
      actualizarEdicion(idProyecto, idEdicion, {
        elaborado: formEdicion.elaborado,
        revisado: formEdicion.revisado,
        aprobado: formEdicion.aprobado,
        fechaMaxProximaPublicacion: formEdicion.fechaMaxProximaPublicacion.trim() || null,
        entregadoACliente: formEdicion.entregadoACliente,
        comentarios: formEdicion.comentarios.trim() || null,
      }),
    onSuccess: async () => {
      mantenerNodoEdicionRef.current = true;
      setEditandoEdicion(false);
      setAvisoEdicion({
        tipo: "ok",
        texto: "Los datos de la edición se han guardado correctamente.",
      });
      await invalidarTrasMutacion();
    },
    onError: (err) => {
      setAvisoEdicion({
        tipo: "err",
        texto:
          err instanceof ErrorApi && err.texto
            ? err.texto
            : "No se han podido guardar los datos de la edición.",
      });
    },
  });

  const mutUltimaPublicacion = useMutation({
    mutationFn: ({ idEdicion, valor }: { idEdicion: number; valor: boolean }) =>
      marcarUltimaPublicacion(idProyecto, idEdicion, valor),
    onSuccess: async (res) => {
      mantenerNodoEdicionRef.current = true;
      setAvisoEdicion({
        tipo: "ok",
        texto: res.propuestaEsUltimaEdicion
          ? "La edición queda marcada como última publicación (modo cierre)."
          : "La edición queda marcada como publicación ordinaria.",
      });
      await invalidarTrasMutacion();
    },
    onError: (err) => {
      setAvisoEdicion({
        tipo: "err",
        texto:
          err instanceof ErrorApi && err.texto
            ? err.texto
            : "No se ha podido actualizar la marca de última publicación.",
      });
    },
  });

  const mutReabrirEdicion = useMutation({
    mutationFn: (idEdicion: number) => reabrirEdicion(idProyecto, idEdicion),
    onSuccess: async (res) => {
      mantenerNodoEdicionRef.current = true;
      setConfirmandoAccion(null);
      setAvisoEdicion({
        tipo: "ok",
        texto: `La edición ${res.edicion} se ha reabierto como edición activa.`,
      });
      await invalidarTrasMutacion();
    },
    onError: (err) => {
      setConfirmandoAccion(null);
      setAvisoEdicion({
        tipo: "err",
        texto:
          err instanceof ErrorApi && err.texto
            ? err.texto
            : "No se ha podido reabrir la edición seleccionada.",
      });
    },
  });

  const mutEliminarEdicion = useMutation({
    mutationFn: (idEdicion: number) => eliminarEdicion(idProyecto, idEdicion),
    onSuccess: async (res) => {
      mantenerNodoEdicionRef.current = true;
      setConfirmandoAccion(null);
      setEditandoEdicion(false);
      setAvisoEdicion({
        tipo: "ok",
        texto: `La edición ${res.edicionEliminada} se ha eliminado. La edición ${res.edicionActivaSiguiente} queda activa.`,
      });
      const next = new URLSearchParams(searchParams);
      next.delete("edicionId");
      next.set("edicion", String(res.edicionActivaSiguiente));
      setSearchParams(next);
      await invalidarTrasMutacion();
    },
    onError: (err) => {
      setConfirmandoAccion(null);
      setAvisoEdicion({
        tipo: "err",
        texto:
          err instanceof ErrorApi && err.texto
            ? err.texto
            : "No se ha podido eliminar la edición seleccionada.",
      });
    },
  });

  const ultimaEdicionInicializadaRef = useRef<string | null>(null);
  const nodoObjetivoPendienteRef = useRef<string | null>(null);

  const raiz = useMemo(
    () => (data ? construirRaiz(data, mostrarRetirados) : null),
    [data, mostrarRetirados],
  );

  const opcionesFirmantes = useMemo(() => {
    const base = new Set<string>(data?.firmantes ?? []);
    for (const nombre of [
      data?.edicion.elaborado,
      data?.edicion.revisado,
      data?.edicion.aprobado,
    ]) {
      if (nombre?.trim()) base.add(nombre.trim());
    }
    return Array.from(base).sort((a, b) => a.localeCompare(b, "es"));
  }, [data?.firmantes, data?.edicion.elaborado, data?.edicion.revisado, data?.edicion.aprobado]);

  // Initialize open nodes and selection when loading a different edition, or preserve selection across refetches.
  useEffect(() => {
    if (!data || !raiz) return;
    const edId = data.edicion.id;
    if (data.edicion.publicada) setSoloIncompletos(false);

    if (ultimaEdicionInicializadaRef.current !== edId) {
      ultimaEdicionInicializadaRef.current = edId;
      nodoObjetivoPendienteRef.current = null;
      const mantenerEdicion = mantenerNodoEdicionRef.current;
      mantenerNodoEdicionRef.current = false;
      const primerRiesgo = data.riesgos.find((r) => !r.retirado) ?? data.riesgos[0];
      const iniciales = new Set<string>([edId]);
      if (primerRiesgo) {
        iniciales.add(primerRiesgo.id);
        for (const p of primerRiesgo.planes) iniciales.add(p.id);
      }
      setAbiertos(iniciales);
      setSeleccionadoId(mantenerEdicion ? edId : (primerRiesgo?.id ?? edId));
      setEditorArbol(null);
      setPlanPendienteEliminar(null);
      setAccionPendienteEliminar(null);
      setRiesgoPendienteEliminar(null);
      return;
    }

    if (mantenerNodoEdicionRef.current) {
      mantenerNodoEdicionRef.current = false;
      setSeleccionadoId(edId);
      return;
    }

    const objetivo = nodoObjetivoPendienteRef.current;
    if (objetivo) {
      const hallado = buscarConRuta(raiz, objetivo);
      if (hallado) {
        nodoObjetivoPendienteRef.current = null;
        setAbiertos((prev) => {
          const next = new Set(prev);
          for (const ancestro of hallado.ruta) next.add(ancestro.id);
          return next;
        });
        setSeleccionadoId(hallado.nodo.id);
        return;
      }
    }

    if (seleccionadoId && !buscarConRuta(raiz, seleccionadoId)) {
      setSeleccionadoId(edId);
    }
  }, [data, raiz, seleccionadoId]);

  const seleccionarNodo = (nuevoId: string) => {
    setSeleccionadoId(nuevoId);
    setEditorArbol(null);
    setPlanPendienteEliminar(null);
    setAccionPendienteEliminar(null);
    setRiesgoPendienteEliminar(null);
  };

  const publicada = data?.edicion.publicada ?? false;
  const filtroIncompletos = publicada ? false : soloIncompletos;

  const abrirTodos = () => {
    if (!raiz) return;
    const todos = new Set<string>();
    const recorrer = (n: Nodo) => {
      todos.add(n.id);
      for (const h of n.children) recorrer(h);
    };
    recorrer(raiz);
    setAbiertos(todos);
  };

  const contraerTodos = () => {
    if (!raiz) return;
    setAbiertos(new Set([raiz.id]));
  };

  const alternarAbierto = (nodoId: string) => {
    setAbiertos((prev) => {
      const next = new Set(prev);
      if (next.has(nodoId)) next.delete(nodoId);
      else next.add(nodoId);
      return next;
    });
  };

  const alPulsarTecla = (e: KeyboardEvent<HTMLDivElement>) => {
    const contenedor = arbolRef.current;
    if (!contenedor) return;
    const filas = [...contenedor.querySelectorAll<HTMLButtonElement>(".tree-row")];
    const idx = filas.findIndex((r) => r.dataset.id === seleccionadoId);
    if (idx < 0) return;

    const enfocar = (idObjetivo: string) => {
      requestAnimationFrame(() => {
        contenedor
          .querySelector<HTMLButtonElement>(`.tree-row[data-id="${CSS.escape(idObjetivo)}"]`)
          ?.focus();
      });
    };

    if (e.key === "ArrowDown" && idx < filas.length - 1) {
      e.preventDefault();
      const sig = filas[idx + 1]?.dataset.id;
      if (sig) {
        seleccionarNodo(sig);
        enfocar(sig);
      }
    } else if (e.key === "ArrowUp" && idx > 0) {
      e.preventDefault();
      const ant = filas[idx - 1]?.dataset.id;
      if (ant) {
        seleccionarNodo(ant);
        enfocar(ant);
      }
    } else if (e.key === "ArrowRight") {
      e.preventDefault();
      setAbiertos((prev) => new Set(prev).add(seleccionadoId));
      enfocar(seleccionadoId);
    } else if (e.key === "ArrowLeft") {
      e.preventDefault();
      setAbiertos((prev) => {
        const next = new Set(prev);
        next.delete(seleccionadoId);
        return next;
      });
      enfocar(seleccionadoId);
    }
  };

  const iniciarRedimension = () => {
    setArrastrando(true);
    const alMover = (ev: MouseEvent) => {
      const caja = workspaceRef.current?.getBoundingClientRect();
      if (!caja || caja.width <= 0) return;
      const pct = Math.min(58, Math.max(26, ((ev.clientX - caja.left) / caja.width) * 100));
      setAnchoArbol(pct);
    };
    const alSoltar = () => {
      setArrastrando(false);
      window.removeEventListener("mousemove", alMover);
      window.removeEventListener("mouseup", alSoltar);
    };
    window.addEventListener("mousemove", alMover);
    window.addEventListener("mouseup", alSoltar);
  };

  if (!Number.isInteger(idProyecto) || idProyecto <= 0) {
    return (
      <div className="gestiones-page">
        <p className="note red" role="alert">
          El identificador del proyecto no es válido.
        </p>
        <p>
          <Link to="/gestiones">Volver a Gestiones de riesgo</Link>
        </p>
      </div>
    );
  }

  if (isLoading) {
    return (
      <div className="gestiones-page">
        <p role="status">Cargando árbol de riesgos…</p>
      </div>
    );
  }

  if (error || !data || !raiz) {
    const estadoError = error instanceof ErrorApi ? error.estado : undefined;
    const textoError =
      error instanceof ErrorApi && error.texto
        ? error.texto
        : "No se ha podido cargar el árbol de riesgos.";
    return (
      <div className="gestiones-page">
        <div className={`note ${estadoError === 403 ? "amb" : "red"}`} role="alert">
          <b>{textoError}</b>{" "}
          {estadoError !== 403 && estadoError !== 404 && (
            <button type="button" className="btn" onClick={() => void refetch()}>
              Reintentar
            </button>
          )}
        </div>
        <p>
          <Link to="/gestiones">Volver a Gestiones de riesgo</Link>
        </p>
      </div>
    );
  }

  const verComo = me.suplantacion?.modo === "ver";
  const esCalidad = me.rol !== "tecnico";
  const esUltimaEdicion =
    data.edicion.esUltimaEdicion ?? data.ediciones[0]?.idEdicion === data.edicion.idEdicion;
  const esPrimeraEdicion =
    data.edicion.esPrimeraEdicion ??
    data.ediciones[data.ediciones.length - 1]?.idEdicion === data.edicion.idEdicion;
  const esActiva = data.edicion.esActiva ?? (esUltimaEdicion && !publicada);
  const propuestaEsUltimaEdicion = data.edicion.propuestaEsUltimaEdicion ?? false;
  const hayPropuesta = Boolean(data.edicion.fechaPreparadaParaPublicar);
  const puedeEditarMetadatos = esActiva && !verComo;
  const puedeCambiarUltimaMarca = me.rol === "tecnico" && !verComo && esActiva && !hayPropuesta;
  const puedeReabrirEdicion = esCalidad && !verComo && publicada && esUltimaEdicion;
  const puedeEliminarEdicion = esCalidad && !verComo && esActiva && !esPrimeraEdicion;

  const abrirEditorEdicion = () => {
    setFormEdicion({
      elaborado: data.edicion.elaborado ?? "",
      revisado: data.edicion.revisado ?? "",
      aprobado: data.edicion.aprobado ?? "",
      fechaMaxProximaPublicacion: data.edicion.fechaMaxProximaPublicacion ?? "",
      entregadoACliente: data.edicion.entregadoACliente,
      comentarios: data.edicion.comentarios ?? "",
    });
    setConfirmandoAccion(null);
    setAvisoEdicion(null);
    setEditandoEdicion(true);
  };

  const alGuardarEdicion = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (
      formEdicion.elaborado.trim() &&
      formEdicion.revisado.trim() &&
      formEdicion.elaborado.trim().toLowerCase() === formEdicion.revisado.trim().toLowerCase()
    ) {
      setAvisoEdicion({
        tipo: "err",
        texto: "La persona que elabora no puede ser la misma que revisa.",
      });
      return;
    }
    setAvisoEdicion(null);
    mutGuardarEdicion.mutate(data.edicion.idEdicion);
  };

  const motivoBloqueoUltimaMarca = verComo
    ? "En modo «Ver como» solo se permite consultar; no puede modificar datos."
    : esCalidad
      ? "Solo el técnico puede cambiar si es la última publicación. Calidad puede rechazar la propuesta de publicación indicando que no es la última."
      : !esActiva
        ? "La edición no está activa: ya no se puede cambiar si es la última publicación."
        : hayPropuesta
          ? "La edición está propuesta para publicación: para cambiar si es la última publicación, quite antes la propuesta (o que Calidad la rechace)."
          : "Si marca «Sí», se evalúa en modo cierre (no se exigen planes ni priorización) y al publicar se cerrará el proyecto.";

  const encontrado = buscarConRuta(raiz, seleccionadoId) ?? { nodo: raiz, ruta: [raiz] };
  const nodoActual = encontrado.nodo;
  const rutaActual = encontrado.ruta;
  const incActual = esNodoIncompleto(nodoActual, publicada);
  const anexosActual = anexosDelNodo(nodoActual, data.totalAnexosProyecto);
  const urlAnexosNodo =
    nodoActual.tipo === "riesgo"
      ? `/gestiones/${data.proyecto.idProyecto}/anexos?edicionId=${data.edicion.idEdicion}&riesgoId=${nodoActual.riesgo.idRiesgo}`
      : nodoActual.tipo === "plan"
        ? `/gestiones/${data.proyecto.idProyecto}/anexos?edicionId=${data.edicion.idEdicion}&ambito=plan`
        : `/gestiones/${data.proyecto.idProyecto}/anexos?edicionId=${data.edicion.idEdicion}`;
  const urlPublicacion = `/gestiones/${data.proyecto.idProyecto}/publicacion?edicionId=${data.edicion.idEdicion}`;

  const puedeEditarEdicion =
    !publicada &&
    !me.suplantacion &&
    Boolean(opciones?.puedeEditar) &&
    opciones?.idEdicionActiva === data.edicion.idEdicion;

  const puedeEliminarSeleccionado =
    puedeEditarEdicion &&
    nodoActual.tipo === "riesgo" &&
    Boolean(opciones?.riesgosEliminablesIds.includes(nodoActual.riesgo.idRiesgo));

  const fechaBaseProyecto =
    opciones?.fechaBaseProyecto ??
    data.ediciones
      .map((e) => e.fechaEdicion)
      .filter((f): f is string => Boolean(f))
      .sort()[0] ??
    data.edicion.fechaEdicion;

  const nodoRiesgoPadre = rutaActual.find((n) => n.tipo === "riesgo");
  const riesgoPadre = nodoRiesgoPadre?.tipo === "riesgo" ? nodoRiesgoPadre.riesgo : null;
  const nodoPlanPadre = rutaActual.find((n) => n.tipo === "plan");
  const planPadre = nodoPlanPadre?.tipo === "plan" ? nodoPlanPadre.plan : null;
  const responsablesAutorizados = opciones?.responsablesAutorizados ?? [];
  const urlPriorizacion = `/gestiones/${data.proyecto.idProyecto}/priorizacion?edicion=${data.edicion.edicion}`;

  const renderNodo = (nodo: Nodo) => {
    if (!coincideFiltro(nodo, busqueda, mostrarRetirados, filtroIncompletos, publicada)) {
      return null;
    }
    const hijos = nodo.children.filter((h) =>
      coincideFiltro(h, busqueda, mostrarRetirados, filtroIncompletos, publicada),
    );
    const tieneHijos = hijos.length > 0;
    const abierto = abiertos.has(nodo.id) || Boolean(busqueda.trim()) || filtroIncompletos;
    const inc = esNodoIncompleto(nodo, publicada);
    const seleccionado = nodoActual.id === nodo.id;
    const retirado = nodo.tipo === "riesgo" && nodo.riesgo.retirado;

    let etiquetaIzq = null;
    let codigo = "";
    let titulo = "";
    let pildoraDer = null;

    if (nodo.tipo === "edicion") {
      etiquetaIzq = <span className="type-tag ed">Ed. {nodo.edicion.edicion}</span>;
      codigo = data.proyecto.nombreProyecto;
      titulo = publicada ? "(Publicada)" : "(Activa)";
    } else if (nodo.tipo === "riesgo") {
      const prio =
        nodo.riesgo.priorizacion != null ? String(nodo.riesgo.priorizacion).padStart(2, "0") : "--";
      etiquetaIzq = (
        <span className="prio" title="Priorización">
          {prio}
        </span>
      );
      codigo = nodo.riesgo.codigo;
      titulo = mostrarDescripcion ? nodo.riesgo.descripcion : nodo.riesgo.estado;
      if (inc) pildoraDer = <span className="node-pill err">Incompleto</span>;
      else if (nodo.riesgo.retirado) pildoraDer = <span className="node-pill neu">Retirado</span>;
    } else if (nodo.tipo === "plan") {
      const cls = nodo.plan.tipo === "PM" ? "pm" : "pc";
      etiquetaIzq = <span className={`type-tag ${cls}`}>{nodo.plan.tipo}</span>;
      codigo = nodo.plan.codigo;
      titulo = nodo.plan.disparador || nodo.plan.estado || "Plan sin descripción";
      pildoraDer = inc ? (
        <span className="node-pill err">0 acc. · Incompleto</span>
      ) : (
        <span className="node-pill neu">{nodo.plan.acciones.length} acc.</span>
      );
    } else {
      etiquetaIzq = <span className="type-tag ac">{nodo.accion.tipoPlan}</span>;
      codigo = nodo.accion.codigo;
      titulo = nodo.accion.descripcion || "Acción sin descripción";
    }

    return (
      <div key={nodo.id} className="tree-node">
        <button
          type="button"
          role="treeitem"
          aria-expanded={tieneHijos ? abierto : undefined}
          aria-selected={seleccionado}
          className={`tree-row${inc ? " incomplete" : ""}${retirado ? " retired" : ""}`}
          data-id={nodo.id}
          onClick={(ev) => {
            const target = ev.target as HTMLElement;
            if (target.closest("[data-toggle]") && tieneHijos) {
              alternarAbierto(nodo.id);
            } else {
              seleccionarNodo(nodo.id);
            }
          }}
        >
          <span
            className={`twisty${tieneHijos ? "" : " leaf"}`}
            data-toggle={tieneHijos ? nodo.id : undefined}
            data-open={abierto ? "true" : "false"}
            aria-hidden="true"
          >
            <svg
              width="13"
              height="13"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.2"
              aria-hidden="true"
            >
              <path d="m9 6 6 6-6 6" />
            </svg>
          </span>
          <IconoPublicabilidad incompleto={inc} />
          {etiquetaIzq}
          <span className="node-main">
            <span className="node-code">{codigo}</span>
            <span className="node-title">{titulo}</span>
          </span>
          {pildoraDer}
        </button>
        {tieneHijos && abierto && <div className="branch">{hijos.map((h) => renderNodo(h))}</div>}
      </div>
    );
  };

  return (
    <div className="arbol-shell">
      <section className="proj-bar" aria-label="Cabecera de la gestión de riesgo">
        <div className="proj-left">
          <Link className="back-link" to="/gestiones">
            ← Gestiones de riesgo
          </Link>
          <div className="proj-title">
            <h1>
              {data.proyecto.proyecto} · {data.proyecto.nombreProyecto}
            </h1>
            <select
              className="ed-select"
              aria-label="Seleccionar edición"
              value={data.edicion.edicion}
              onChange={(e) => {
                setEditandoEdicion(false);
                setConfirmandoAccion(null);
                setAvisoEdicion(null);
                const next = new URLSearchParams(searchParams);
                next.delete("edicionId");
                next.set("edicion", e.target.value);
                setSearchParams(next);
              }}
            >
              {data.ediciones.map((ed) => (
                <option key={ed.idEdicion} value={ed.edicion}>
                  Ed. {ed.edicion} ({ed.publicada ? "Publicada" : "Activa"})
                </option>
              ))}
            </select>
            <span className={`gr-badge ${publicada ? "ok" : "info"}`}>
              {publicada
                ? "Publicada · Solo lectura"
                : verComo
                  ? "Activa · Solo lectura (Ver como)"
                  : puedeEditarEdicion
                    ? "Activa · Editable"
                    : "Activa · Solo lectura"}
            </span>
          </div>
        </div>
        <div className="proj-actions">
          {puedeEditarEdicion && (
            <Link className="btn pri" to={`/gestiones/${data.proyecto.idProyecto}/riesgos/nuevo`}>
              Nuevo riesgo
            </Link>
          )}
          <a
            className="btn"
            href={urlExportarArbol(data.proyecto.idProyecto, data.edicion.edicion)}
            download={`arbol-riesgos-${data.proyecto.proyecto}-ed${data.edicion.edicion}.xlsx`}
          >
            Exportar Excel
          </a>
          <Link className="btn" to={urlAnexosNodo}>
            Anexos del nodo ({anexosActual})
          </Link>
          <Link className="btn" to={`/gestiones/${data.proyecto.idProyecto}/cambios`}>
            Control de cambios
          </Link>
          {me.rol !== "tecnico" && (
            <Link className="btn" to={`/gestiones/${data.proyecto.idProyecto}/proyecto`}>
              Datos del proyecto
            </Link>
          )}
          <Link className="btn" to={urlPriorizacion}>
            Priorización de riesgos
          </Link>
          <Link className="btn pri" to={urlPublicacion}>
            Publicación
          </Link>
        </div>
      </section>

      <div
        className="workspace"
        ref={workspaceRef}
        style={{ "--tree-w": `${anchoArbol}%` } as CSSProperties}
      >
        <aside className="tree-pane" aria-label="Árbol de riesgos">
          <div className="tree-tools">
            <div className="search-wrap">
              <svg
                width="15"
                height="15"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                aria-hidden="true"
              >
                <circle cx="11" cy="11" r="7" />
                <path d="m20 20-4-4" />
              </svg>
              <input
                type="search"
                aria-label="Filtrar árbol de riesgos"
                value={busqueda}
                onChange={(e) => setBusqueda(e.target.value)}
                placeholder="Filtrar código, causa, plan o acción…"
              />
            </div>
            <div className="chip-row">
              <button
                type="button"
                className="chip-btn"
                aria-pressed={mostrarRetirados}
                onClick={() => setMostrarRetirados((v) => !v)}
              >
                Mostrar retirados
              </button>
              <button
                type="button"
                className="chip-btn"
                aria-pressed={mostrarDescripcion}
                onClick={() => setMostrarDescripcion((v) => !v)}
              >
                {mostrarDescripcion ? "Etiqueta: Descripción" : "Etiqueta: Estado"}
              </button>
              {!publicada && (
                <button
                  type="button"
                  className="chip-btn err-chip"
                  aria-pressed={soloIncompletos}
                  onClick={() => setSoloIncompletos((v) => !v)}
                >
                  Solo incompletos ({data.publicabilidad.totalIncompletos})
                </button>
              )}
            </div>
            <div className="tree-meta">
              <span>
                Orden: {mostrarRetirados ? "ID de riesgo" : "Prioridad"} · 4 niveles (Edición ›
                Riesgo › PM/PC › Acción)
              </span>
              <span>
                <button type="button" className="mini-link" onClick={abrirTodos}>
                  Expandir
                </button>{" "}
                ·{" "}
                <button type="button" className="mini-link" onClick={contraerTodos}>
                  Contraer
                </button>
              </span>
            </div>
          </div>

          <div className="tree-scroll">
            <div
              ref={arbolRef}
              className="tree"
              role="tree"
              aria-label="Jerarquía de riesgos de la edición"
              onKeyDown={alPulsarTecla}
            >
              {renderNodo(raiz)}
            </div>
          </div>
        </aside>

        <hr
          className={`resizer${arrastrando ? " dragging" : ""}`}
          aria-orientation="vertical"
          aria-label="Ajustar ancho del árbol"
          aria-valuenow={Math.round(anchoArbol)}
          aria-valuemin={26}
          aria-valuemax={58}
          tabIndex={0}
          onMouseDown={iniciarRedimension}
          onKeyDown={(e) => {
            if (e.key === "ArrowLeft") setAnchoArbol((w) => Math.max(26, w - 3));
            if (e.key === "ArrowRight") setAnchoArbol((w) => Math.min(58, w + 3));
          }}
        />

        <section
          className="detail-pane"
          aria-label="Detalle del nodo seleccionado"
          aria-live="polite"
        >
          <nav className="crumb" aria-label="Ruta del nodo">
            {rutaActual.map((p, i) => (
              <span key={p.id} className="crumb-seg">
                {i > 0 && <span aria-hidden="true">›</span>}
                <span className={i === rutaActual.length - 1 ? "cur" : undefined}>
                  {etiquetaMiga(p)}
                </span>
              </span>
            ))}
          </nav>

          {mensajeArbol && (
            <p className="note ok" role="status">
              {mensajeArbol}
            </p>
          )}

          {errorArbol && (
            <p className="note red" role="alert">
              <b>{errorArbol}</b>
            </p>
          )}

          {riesgoPendienteEliminar && (
            <div
              className="confirm-box"
              role="alertdialog"
              aria-label="Confirmar eliminación de riesgo"
            >
              <p>
                <b>
                  ¿Desea eliminar el riesgo {riesgoPendienteEliminar.codigo} («
                  {riesgoPendienteEliminar.descripcion}»)?
                </b>{" "}
                Se eliminarán también sus planes, acciones y anexos vinculados. Esta acción no se
                puede deshacer.
              </p>
              <div className="form-actions">
                <button
                  type="button"
                  className="btn dng"
                  disabled={mutacionEliminarRiesgo.isPending}
                  onClick={() => mutacionEliminarRiesgo.mutate(riesgoPendienteEliminar.idRiesgo)}
                >
                  {mutacionEliminarRiesgo.isPending ? "Eliminando…" : "Confirmar eliminación"}
                </button>
                <button
                  type="button"
                  className="btn"
                  onClick={() => setRiesgoPendienteEliminar(null)}
                >
                  Cancelar
                </button>
              </div>
            </div>
          )}

          {planPendienteEliminar && (
            <div
              className="confirm-box"
              role="alertdialog"
              aria-label="Confirmar eliminación de plan"
            >
              <p>
                <b>
                  ¿Desea eliminar el plan {planPendienteEliminar.plan.codigo} («
                  {planPendienteEliminar.plan.disparador || "Sin descripción"}»)?
                </b>{" "}
                Se eliminarán también todas sus acciones (
                {planPendienteEliminar.plan.acciones.length}) y anexos vinculados. Esta acción no se
                puede deshacer.
              </p>
              <div className="form-actions">
                <button
                  type="button"
                  className="btn dng"
                  disabled={mutacionEliminarPlan.isPending}
                  onClick={() => mutacionEliminarPlan.mutate(planPendienteEliminar)}
                >
                  {mutacionEliminarPlan.isPending ? "Eliminando…" : "Confirmar eliminación"}
                </button>
                <button
                  type="button"
                  className="btn"
                  onClick={() => setPlanPendienteEliminar(null)}
                >
                  Cancelar
                </button>
              </div>
            </div>
          )}

          {accionPendienteEliminar && (
            <div
              className="confirm-box"
              role="alertdialog"
              aria-label="Confirmar eliminación de acción"
            >
              <p>
                <b>
                  ¿Desea eliminar la acción {accionPendienteEliminar.accion.codigo} («
                  {accionPendienteEliminar.accion.descripcion || "Sin descripción"}»)?
                </b>{" "}
                Se recalculará automáticamente el estado del plan padre. Esta acción no se puede
                deshacer.
              </p>
              <div className="form-actions">
                <button
                  type="button"
                  className="btn dng"
                  disabled={mutacionEliminarAccion.isPending}
                  onClick={() => mutacionEliminarAccion.mutate(accionPendienteEliminar)}
                >
                  {mutacionEliminarAccion.isPending ? "Eliminando…" : "Confirmar eliminación"}
                </button>
                <button
                  type="button"
                  className="btn"
                  onClick={() => setAccionPendienteEliminar(null)}
                >
                  Cancelar
                </button>
              </div>
            </div>
          )}

          {nodoActual.tipo === "edicion" && (
            <>
              <div className="det-head">
                <div>
                  <h2>
                    Edición {nodoActual.edicion.edicion} · {publicada ? "Publicada" : "Activa"}
                  </h2>
                  <p className="det-sub">
                    {data.proyecto.codigoDocumento ?? data.proyecto.proyecto}
                    {data.proyecto.juridica ? ` · ${data.proyecto.juridica}` : ""}
                  </p>
                  <div className="det-badges">
                    <span className={`gr-badge ${publicada ? "ok" : "info"}`}>
                      {publicada ? "Histórica de solo lectura" : "Edición activa"}
                    </span>
                    {propuestaEsUltimaEdicion && (
                      <span className="gr-badge warn">Última publicación (modo cierre)</span>
                    )}
                    {hayPropuesta && (
                      <span className="gr-badge info">
                        Propuesta para publicación ({nodoActual.edicion.fechaPreparadaParaPublicar})
                      </span>
                    )}
                    {publicada && nodoActual.edicion.fechaPublicacion ? (
                      <span className="gr-badge ok">
                        Publicada el {nodoActual.edicion.fechaPublicacion}
                      </span>
                    ) : data.publicabilidad.totalIncompletos > 0 ? (
                      <span className="gr-badge warn">
                        {data.publicabilidad.totalIncompletos} elementos pendientes de completar
                      </span>
                    ) : (
                      <span className="gr-badge ok">Lista para publicar</span>
                    )}
                  </div>
                </div>
                <div className="page-actions">
                  {puedeEditarMetadatos && !editandoEdicion && (
                    <button type="button" className="btn pri" onClick={abrirEditorEdicion}>
                      Editar edición
                    </button>
                  )}
                  <Link className="btn pri" to={urlPublicacion}>
                    Publicación
                  </Link>
                  <Link className="btn" to={urlPriorizacion}>
                    Priorización de riesgos
                  </Link>
                  {puedeEditarEdicion && (
                    <Link
                      className="btn"
                      to={`/gestiones/${data.proyecto.idProyecto}/riesgos/nuevo`}
                    >
                      Nuevo riesgo
                    </Link>
                  )}
                  {puedeEditarMetadatos && (
                    <button
                      type="button"
                      className="btn"
                      disabled
                      title="La pantalla de publicación estará disponible en la fase de publicación"
                    >
                      Publicación · Próximamente
                    </button>
                  )}
                  {puedeReabrirEdicion && (
                    <button
                      type="button"
                      className="btn"
                      disabled={mutReabrirEdicion.isPending}
                      onClick={() => {
                        setAvisoEdicion(null);
                        setConfirmandoAccion("reabrir");
                      }}
                    >
                      Reabrir edición
                    </button>
                  )}
                  {puedeEliminarEdicion && (
                    <button
                      type="button"
                      className="btn dng-outline"
                      disabled={mutEliminarEdicion.isPending}
                      onClick={() => {
                        setAvisoEdicion(null);
                        setEditandoEdicion(false);
                        setConfirmandoAccion("eliminar");
                      }}
                    >
                      Eliminar edición
                    </button>
                  )}
                </div>
              </div>

              {avisoEdicion && (
                <div
                  className={`alert-box ${avisoEdicion.tipo === "ok" ? "ok" : "err"}`}
                  role={avisoEdicion.tipo === "err" ? "alert" : "status"}
                >
                  <span>{avisoEdicion.texto}</span>
                </div>
              )}

              {confirmandoAccion === "reabrir" && (
                <div
                  className="confirm-box warn"
                  role="alertdialog"
                  aria-label="Confirmar reapertura de edición"
                >
                  <strong>
                    ¿Desea realmente quitar la última publicación y convertir la edición{" "}
                    {nodoActual.edicion.edicion} en la edición activa?
                  </strong>
                  <p>
                    Se eliminará la fecha de publicación y el vínculo al informe publicado sin
                    borrar el registro documental, se restaurarán las fechas de fin real de las
                    acciones desde las tablas reversa y se reabrirá el proyecto si estaba cerrado.
                  </p>
                  <div className="form-actions">
                    <button
                      type="button"
                      className="btn pri"
                      disabled={mutReabrirEdicion.isPending}
                      onClick={() => mutReabrirEdicion.mutate(nodoActual.edicion.idEdicion)}
                    >
                      {mutReabrirEdicion.isPending ? "Reabriendo…" : "Confirmar reapertura"}
                    </button>
                    <button
                      type="button"
                      className="btn"
                      disabled={mutReabrirEdicion.isPending}
                      onClick={() => setConfirmandoAccion(null)}
                    >
                      Cancelar
                    </button>
                  </div>
                </div>
              )}

              {confirmandoAccion === "eliminar" && (
                <div
                  className="confirm-box"
                  role="alertdialog"
                  aria-label="Confirmar eliminación de edición"
                >
                  <strong>
                    ¿Desea realmente eliminar completamente la edición {nodoActual.edicion.edicion}?
                  </strong>
                  {nodoActual.edicion.tieneCambiosConEdicionAnterior && (
                    <p>
                      Aviso: se han registrado cambios en esta edición respecto a la edición
                      anterior.
                    </p>
                  )}
                  <p>
                    Esta acción elimina permanentemente la edición activa, sus riesgos, planes,
                    acciones y anexos asociados, y vuelve a activar la edición anterior.
                  </p>
                  <div className="form-actions">
                    <button
                      type="button"
                      className="btn dng"
                      disabled={mutEliminarEdicion.isPending}
                      onClick={() => mutEliminarEdicion.mutate(nodoActual.edicion.idEdicion)}
                    >
                      {mutEliminarEdicion.isPending ? "Eliminando…" : "Confirmar eliminación"}
                    </button>
                    <button
                      type="button"
                      className="btn"
                      disabled={mutEliminarEdicion.isPending}
                      onClick={() => setConfirmandoAccion(null)}
                    >
                      Cancelar
                    </button>
                  </div>
                </div>
              )}

              {nodoActual.edicion.propuestaRechazadaFecha && (
                <div className="alert-box warn" role="status">
                  <span>
                    <strong>
                      Propuesta rechazada el {nodoActual.edicion.propuestaRechazadaFecha}:
                    </strong>{" "}
                    {nodoActual.edicion.propuestaRechazadaMotivo ??
                      "Sin motivo detallado registrado."}
                  </span>
                </div>
              )}

              {incActual && nodoActual.edicion.motivosIncompleto.length > 0 && (
                <div className="alert-box err" role="status">
                  <div>
                    <strong>Publicabilidad de edición:</strong>{" "}
                    {nodoActual.edicion.motivosIncompleto.join(" ")}
                  </div>
                </div>
              )}

              {publicada && (
                <div className="alert-box ok">
                  <span>
                    Esta edición está publicada: se muestra en modo histórico de solo lectura y sin
                    avisos de publicabilidad.
                  </span>
                </div>
              )}

              {editandoEdicion ? (
                <section className="sec-box">
                  <h3>Editar datos de la edición</h3>
                  <form className="form-grid" onSubmit={alGuardarEdicion}>
                    <div className="campo">
                      <label htmlFor="ed-elaborado">Elaborado por *</label>
                      {opcionesFirmantes.length > 0 ? (
                        <select
                          id="ed-elaborado"
                          aria-label="Elaborado por"
                          value={formEdicion.elaborado}
                          onChange={(e) =>
                            setFormEdicion((prev) => ({ ...prev, elaborado: e.target.value }))
                          }
                          required
                        >
                          <option value="">Seleccione una persona…</option>
                          {opcionesFirmantes.map((nombre) => (
                            <option key={nombre} value={nombre}>
                              {nombre}
                            </option>
                          ))}
                        </select>
                      ) : (
                        <input
                          id="ed-elaborado"
                          type="text"
                          aria-label="Elaborado por"
                          value={formEdicion.elaborado}
                          onChange={(e) =>
                            setFormEdicion((prev) => ({ ...prev, elaborado: e.target.value }))
                          }
                          required
                        />
                      )}
                    </div>
                    <div className="campo">
                      <label htmlFor="ed-revisado">Revisado por *</label>
                      {opcionesFirmantes.length > 0 ? (
                        <select
                          id="ed-revisado"
                          aria-label="Revisado por"
                          value={formEdicion.revisado}
                          onChange={(e) =>
                            setFormEdicion((prev) => ({ ...prev, revisado: e.target.value }))
                          }
                          required
                        >
                          <option value="">Seleccione una persona…</option>
                          {opcionesFirmantes.map((nombre) => (
                            <option key={nombre} value={nombre}>
                              {nombre}
                            </option>
                          ))}
                        </select>
                      ) : (
                        <input
                          id="ed-revisado"
                          type="text"
                          aria-label="Revisado por"
                          value={formEdicion.revisado}
                          onChange={(e) =>
                            setFormEdicion((prev) => ({ ...prev, revisado: e.target.value }))
                          }
                          required
                        />
                      )}
                    </div>
                    <div className="campo">
                      <label htmlFor="ed-aprobado">Aprobado por *</label>
                      {opcionesFirmantes.length > 0 ? (
                        <select
                          id="ed-aprobado"
                          aria-label="Aprobado por"
                          value={formEdicion.aprobado}
                          onChange={(e) =>
                            setFormEdicion((prev) => ({ ...prev, aprobado: e.target.value }))
                          }
                          required
                        >
                          <option value="">Seleccione una persona…</option>
                          {opcionesFirmantes.map((nombre) => (
                            <option key={nombre} value={nombre}>
                              {nombre}
                            </option>
                          ))}
                        </select>
                      ) : (
                        <input
                          id="ed-aprobado"
                          type="text"
                          aria-label="Aprobado por"
                          value={formEdicion.aprobado}
                          onChange={(e) =>
                            setFormEdicion((prev) => ({ ...prev, aprobado: e.target.value }))
                          }
                          required
                        />
                      )}
                    </div>
                    <label className="campo">
                      <span>Próxima publicación</span>
                      <input
                        type="date"
                        aria-label="Próxima publicación"
                        value={formEdicion.fechaMaxProximaPublicacion}
                        onChange={(e) =>
                          setFormEdicion((prev) => ({
                            ...prev,
                            fechaMaxProximaPublicacion: e.target.value,
                          }))
                        }
                      />
                    </label>
                    <label className="campo">
                      <span>Entregado a cliente / RAC</span>
                      <select
                        aria-label="Entregado a cliente / RAC"
                        value={formEdicion.entregadoACliente ? "Sí" : "No"}
                        onChange={(e) =>
                          setFormEdicion((prev) => ({
                            ...prev,
                            entregadoACliente: e.target.value === "Sí",
                          }))
                        }
                      >
                        <option value="No">No</option>
                        <option value="Sí">Sí</option>
                      </select>
                    </label>
                    <label className="campo full">
                      <span>Comentarios</span>
                      <textarea
                        aria-label="Comentarios"
                        rows={3}
                        value={formEdicion.comentarios}
                        onChange={(e) =>
                          setFormEdicion((prev) => ({ ...prev, comentarios: e.target.value }))
                        }
                      />
                    </label>
                    <div className="form-actions campo full">
                      <button
                        type="submit"
                        className="btn pri"
                        disabled={mutGuardarEdicion.isPending}
                      >
                        {mutGuardarEdicion.isPending ? "Guardando…" : "Guardar cambios"}
                      </button>
                      <button
                        type="button"
                        className="btn"
                        disabled={mutGuardarEdicion.isPending}
                        onClick={() => {
                          setEditandoEdicion(false);
                          setAvisoEdicion(null);
                        }}
                      >
                        Cancelar
                      </button>
                    </div>
                  </form>
                </section>
              ) : (
                <section className="sec-box">
                  <h3>Datos de la edición</h3>
                  <dl className="kv three">
                    <div className="kv-item">
                      <dt>{publicada ? "Fecha de edición" : "Fecha publicación anterior"}</dt>
                      <dd>
                        {(publicada
                          ? nodoActual.edicion.fechaPublicacion
                          : nodoActual.edicion.fechaEdicion) ?? "—"}
                      </dd>
                    </div>
                    <div className="kv-item">
                      <dt>Próxima publicación</dt>
                      <dd>{nodoActual.edicion.fechaMaxProximaPublicacion ?? "—"}</dd>
                    </div>
                    <div className="kv-item">
                      <dt>Fin previsto expediente</dt>
                      <dd>{data.proyecto.fechaPrevistaCierre ?? "—"}</dd>
                    </div>
                    <div className="kv-item">
                      <dt>Elaborado por</dt>
                      <dd>{nodoActual.edicion.elaborado ?? "—"}</dd>
                    </div>
                    <div className="kv-item">
                      <dt>Revisado por</dt>
                      <dd>{nodoActual.edicion.revisado ?? "—"}</dd>
                    </div>
                    <div className="kv-item">
                      <dt>Aprobado por</dt>
                      <dd>{nodoActual.edicion.aprobado ?? "—"}</dd>
                    </div>
                    <div className="kv-item">
                      <dt>Entregado a cliente / RAC</dt>
                      <dd>{nodoActual.edicion.entregadoACliente ? "Sí" : "No"}</dd>
                    </div>
                    <div className="kv-item">
                      <dt>Suministradores en edición</dt>
                      <dd>{nodoActual.edicion.suministradores}</dd>
                    </div>
                    <div className="kv-item">
                      <dt>En UTE</dt>
                      <dd>{data.proyecto.enUte ? "Sí" : "No"}</dd>
                    </div>
                    {nodoActual.edicion.comentarios && (
                      <div className="kv-item full">
                        <dt>Comentarios</dt>
                        <dd>{nodoActual.edicion.comentarios}</dd>
                      </div>
                    )}
                  </dl>
                </section>
              )}

              <section className="sec-box">
                <h3>Alcance de publicación</h3>
                <div className="form-grid two">
                  <label className="campo">
                    <span>¿Es última publicación?</span>
                    <select
                      aria-label="¿Es última publicación?"
                      value={propuestaEsUltimaEdicion ? "Sí" : "No"}
                      disabled={!puedeCambiarUltimaMarca || mutUltimaPublicacion.isPending}
                      onChange={(e) => {
                        setAvisoEdicion(null);
                        mutUltimaPublicacion.mutate({
                          idEdicion: nodoActual.edicion.idEdicion,
                          valor: e.target.value === "Sí",
                        });
                      }}
                    >
                      <option value="No">No</option>
                      <option value="Sí">Sí</option>
                    </select>
                    <span className="campo-ayuda">{motivoBloqueoUltimaMarca}</span>
                  </label>
                </div>
              </section>
            </>
          )}

          {nodoActual.tipo === "riesgo" && (
            <>
              <div className="det-head">
                <div>
                  <h2>
                    {nodoActual.riesgo.codigo} · {nodoActual.riesgo.descripcion}
                  </h2>
                  <p className="det-sub">
                    {nodoActual.riesgo.codigoUnico}
                    {nodoActual.riesgo.origen ? ` · Origen: ${nodoActual.riesgo.origen}` : ""}
                    {nodoActual.riesgo.codigoBiblioteca
                      ? ` (${nodoActual.riesgo.codigoBiblioteca})`
                      : ""}
                  </p>
                  <div className="det-badges">
                    <span className={`gr-badge ${nodoActual.riesgo.retirado ? "warn" : "info"}`}>
                      {nodoActual.riesgo.estado}
                    </span>
                    {nodoActual.riesgo.esAlto && (
                      <span className="gr-badge warn">Riesgo alto / muy alto</span>
                    )}
                    {nodoActual.riesgo.esPrincipal && (
                      <span className="gr-badge neu">Riesgo principal</span>
                    )}
                    <span className={`gr-badge ${incActual ? "err" : "ok"}`}>
                      {incActual ? "Bloquea publicación" : "Listo para publicar"}
                    </span>
                  </div>
                </div>
                <div className="page-actions">
                  <Link
                    className="btn pri"
                    to={`/gestiones/${data.proyecto.idProyecto}/riesgos/${nodoActual.riesgo.idRiesgo}`}
                  >
                    Abrir ficha completa
                  </Link>
                  {puedeEditarEdicion && (
                    <>
                      <button
                        type="button"
                        className="btn"
                        disabled={!esRiesgoCompletoParaPlan(nodoActual.riesgo)}
                        onClick={() => {
                          setMensajeArbol(null);
                          setErrorArbol(null);
                          setRiesgoPendienteEliminar(null);
                          setEditorArbol({
                            modo: "crear-plan",
                            idRiesgo: nodoActual.riesgo.idRiesgo,
                            tipo: "mitigacion",
                          });
                        }}
                      >
                        Nuevo plan de mitigación
                      </button>
                      <button
                        type="button"
                        className="btn"
                        disabled={!esRiesgoCompletoParaPlan(nodoActual.riesgo)}
                        onClick={() => {
                          setMensajeArbol(null);
                          setErrorArbol(null);
                          setRiesgoPendienteEliminar(null);
                          setEditorArbol({
                            modo: "crear-plan",
                            idRiesgo: nodoActual.riesgo.idRiesgo,
                            tipo: "contingencia",
                          });
                        }}
                      >
                        Nuevo plan de contingencia
                      </button>
                    </>
                  )}
                  {puedeEliminarSeleccionado && (
                    <button
                      type="button"
                      className="btn dng-outline"
                      onClick={() => {
                        setMensajeArbol(null);
                        setErrorArbol(null);
                        setEditorArbol(null);
                        setRiesgoPendienteEliminar(nodoActual.riesgo);
                      }}
                    >
                      Eliminar riesgo
                    </button>
                  )}
                </div>
              </div>

              {puedeEditarEdicion && !esRiesgoCompletoParaPlan(nodoActual.riesgo) && (
                <p className="note amb" role="status">
                  Complete antes todos los datos obligatorios de identificación y valoración del
                  riesgo en su ficha completa para poder dar de alta planes de mitigación o
                  contingencia.
                </p>
              )}

              {editorArbol?.modo === "crear-plan" &&
                editorArbol.idRiesgo === nodoActual.riesgo.idRiesgo && (
                  <FormularioPlan
                    key={`crear-plan-${nodoActual.riesgo.idRiesgo}-${editorArbol.tipo}`}
                    idProyecto={data.proyecto.idProyecto}
                    idRiesgo={nodoActual.riesgo.idRiesgo}
                    tipo={editorArbol.tipo}
                    onGuardado={(res) => {
                      const prefijo = res.tipo === "mitigacion" ? "PM" : "PC";
                      setEditorArbol(null);
                      setErrorArbol(null);
                      setMensajeArbol(`Plan ${res.codigo} creado correctamente.`);
                      nodoObjetivoPendienteRef.current = `${prefijo}|${res.idPlan}`;
                    }}
                    onCancelar={() => setEditorArbol(null)}
                  />
                )}

              {incActual && nodoActual.riesgo.motivoIncompleto && (
                <div className="alert-box err" role="status">
                  <span>
                    <strong>Publicabilidad:</strong> {nodoActual.riesgo.motivoIncompleto}
                  </span>
                </div>
              )}

              <section className="sec-box">
                <h3>Detalle del riesgo</h3>
                <dl className="kv">
                  <div className="kv-item full">
                    <dt>Causa raíz</dt>
                    <dd>{nodoActual.riesgo.causaRaiz ?? "—"}</dd>
                  </div>
                  <div className="kv-item">
                    <dt>Impacto global</dt>
                    <dd>{nodoActual.riesgo.impactoGlobal ?? "Sin valorar"}</dd>
                  </div>
                  <div className="kv-item">
                    <dt>Valoración / Vulnerabilidad</dt>
                    <dd>
                      {nodoActual.riesgo.valoracion ?? "Sin valorar"}
                      {nodoActual.riesgo.vulnerabilidad
                        ? ` · Vulnerabilidad ${nodoActual.riesgo.vulnerabilidad}`
                        : ""}
                    </dd>
                  </div>
                  <div className="kv-item">
                    <dt>Mitigación / Contingencia</dt>
                    <dd>
                      {nodoActual.riesgo.mitigacion ?? "—"} /{" "}
                      {nodoActual.riesgo.contingencia ?? "—"}
                    </dd>
                  </div>
                  <div className="kv-item">
                    <dt>Fecha de estado</dt>
                    <dd>{nodoActual.riesgo.fechaEstado ?? "—"}</dd>
                  </div>
                  <div className="kv-item">
                    <dt>Detectado</dt>
                    <dd>
                      {nodoActual.riesgo.fechaDetectado ?? "—"}
                      {nodoActual.riesgo.detectadoPor ? ` · ${nodoActual.riesgo.detectadoPor}` : ""}
                    </dd>
                  </div>
                  <div className="kv-item">
                    <dt>Entidad que detecta</dt>
                    <dd>{nodoActual.riesgo.entidadDetecta ?? "—"}</dd>
                  </div>
                </dl>
              </section>

              <section className="sec-box">
                <h3>Histórico de estados hasta esta edición</h3>
                {nodoActual.riesgo.historico.length === 0 ? (
                  <p className="sub">Sin registros históricos disponibles.</p>
                ) : (
                  <table className="hist">
                    <thead>
                      <tr>
                        <th scope="col">Edición</th>
                        <th scope="col">Fecha</th>
                        <th scope="col">Estado</th>
                        <th scope="col">Valoración</th>
                      </tr>
                    </thead>
                    <tbody>
                      {nodoActual.riesgo.historico.map((h) => (
                        <tr key={`${h.edicion}-${h.estado}`}>
                          <td>Ed. {h.edicion}</td>
                          <td>{h.fecha ?? "—"}</td>
                          <td>{h.estado}</td>
                          <td>{h.valoracion ?? "—"}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </section>
            </>
          )}

          {nodoActual.tipo === "plan" && (
            <>
              <div className="det-head">
                <div>
                  <h2>
                    {nodoActual.plan.codigo} ·{" "}
                    {nodoActual.plan.tipo === "PM" ? "Plan de Mitigación" : "Plan de Contingencia"}
                  </h2>
                  <p className="det-sub">
                    {nodoActual.plan.disparador || "Sin disparador definido"}
                  </p>
                  <div className="det-badges">
                    <span className={`gr-badge ${nodoActual.plan.tipo === "PM" ? "info" : "orc"}`}>
                      {nodoActual.plan.tipo === "PM"
                        ? "Plan de Mitigación"
                        : "Plan de Contingencia"}
                    </span>
                    <span className="gr-badge neu">{nodoActual.plan.estado ?? "Sin estado"}</span>
                    <span className={`gr-badge ${incActual ? "err" : "ok"}`}>
                      {incActual
                        ? "Sin acciones · Incompleto"
                        : `${nodoActual.plan.acciones.length} acciones`}
                    </span>
                  </div>
                </div>
                {puedeEditarEdicion && riesgoPadre && (
                  <div className="page-actions">
                    <button
                      type="button"
                      className="btn pri"
                      onClick={() => {
                        setMensajeArbol(null);
                        setErrorArbol(null);
                        setPlanPendienteEliminar(null);
                        setEditorArbol({
                          modo: "crear-accion",
                          idRiesgo: riesgoPadre.idRiesgo,
                          plan: nodoActual.plan,
                          fechaMaterializado: riesgoPadre.fechaMaterializado ?? null,
                        });
                      }}
                    >
                      Nueva acción
                    </button>
                    <button
                      type="button"
                      className="btn"
                      onClick={() => {
                        setMensajeArbol(null);
                        setErrorArbol(null);
                        setPlanPendienteEliminar(null);
                        setEditorArbol({
                          modo: "editar-plan",
                          idRiesgo: riesgoPadre.idRiesgo,
                          plan: nodoActual.plan,
                        });
                      }}
                    >
                      Editar plan
                    </button>
                    <button
                      type="button"
                      className="btn dng-outline"
                      onClick={() => {
                        setMensajeArbol(null);
                        setErrorArbol(null);
                        setEditorArbol(null);
                        setPlanPendienteEliminar({
                          idRiesgo: riesgoPadre.idRiesgo,
                          plan: nodoActual.plan,
                        });
                      }}
                    >
                      Eliminar plan
                    </button>
                  </div>
                )}
              </div>

              {editorArbol?.modo === "editar-plan" &&
                editorArbol.plan.id === nodoActual.plan.id && (
                  <FormularioPlan
                    key={`editar-plan-${nodoActual.plan.id}`}
                    idProyecto={data.proyecto.idProyecto}
                    idRiesgo={editorArbol.idRiesgo}
                    tipo={tipoPlanARuta(nodoActual.plan.tipo)}
                    planExistente={nodoActual.plan}
                    onGuardado={(res) => {
                      setEditorArbol(null);
                      setErrorArbol(null);
                      setMensajeArbol(`Plan ${res.codigo} actualizado correctamente.`);
                    }}
                    onCancelar={() => setEditorArbol(null)}
                  />
                )}

              {editorArbol?.modo === "crear-accion" &&
                editorArbol.plan.id === nodoActual.plan.id && (
                  <FormularioAccion
                    key={`crear-accion-${nodoActual.plan.id}`}
                    idProyecto={data.proyecto.idProyecto}
                    idRiesgo={editorArbol.idRiesgo}
                    idPlan={nodoActual.plan.idPlan}
                    tipo={tipoPlanARuta(nodoActual.plan.tipo)}
                    responsablesAutorizados={responsablesAutorizados}
                    fechaBaseProyecto={fechaBaseProyecto}
                    fechaMaterializado={editorArbol.fechaMaterializado}
                    onGuardado={(res) => {
                      const prefijo = res.tipo === "mitigacion" ? "PMA" : "PCA";
                      setEditorArbol(null);
                      setErrorArbol(null);
                      setMensajeArbol(
                        `Acción ${res.codigo} añadida correctamente (estado del plan: ${res.estadoPlan}).`,
                      );
                      nodoObjetivoPendienteRef.current = `${prefijo}|${res.idAccion}`;
                    }}
                    onCancelar={() => setEditorArbol(null)}
                  />
                )}

              {incActual && nodoActual.plan.motivoIncompleto && (
                <div className="alert-box err" role="status">
                  <span>
                    <strong>Publicabilidad:</strong> {nodoActual.plan.motivoIncompleto}
                  </span>
                </div>
              )}

              <section className="sec-box">
                <h3>Datos del plan</h3>
                <dl className="kv">
                  <div className="kv-item full">
                    <dt>Disparador / denominación del plan</dt>
                    <dd>{nodoActual.plan.disparador || "—"}</dd>
                  </div>
                  <div className="kv-item">
                    <dt>Estado</dt>
                    <dd>{nodoActual.plan.estado ?? "—"}</dd>
                  </div>
                  <div className="kv-item">
                    <dt>Acciones asociadas</dt>
                    <dd>{nodoActual.plan.acciones.length}</dd>
                  </div>
                  <div className="kv-item">
                    <dt>Fecha de activación</dt>
                    <dd>{nodoActual.plan.fechaActivacion ?? "—"}</dd>
                  </div>
                  <div className="kv-item">
                    <dt>Fecha de desactivación</dt>
                    <dd>{nodoActual.plan.fechaDesactivacion ?? "—"}</dd>
                  </div>
                </dl>
              </section>
            </>
          )}

          {nodoActual.tipo === "accion" && (
            <>
              <div className="det-head">
                <div>
                  <h2>
                    {nodoActual.accion.codigo} · Acción de{" "}
                    {nodoActual.accion.tipoPlan === "PM" ? "Mitigación" : "Contingencia"}
                  </h2>
                  <p className="det-sub">{nodoActual.accion.descripcion || "Sin descripción"}</p>
                  <div className="det-badges">
                    <span className="gr-badge ok">Sin bloqueos de publicación</span>
                    {nodoActual.accion.vencida ? (
                      <span className="gr-badge warn">
                        Necesita replanificación · Fecha prevista superada
                      </span>
                    ) : (
                      <span className="gr-badge neu">{nodoActual.accion.estado ?? "En plazo"}</span>
                    )}
                  </div>
                </div>
                {puedeEditarEdicion && riesgoPadre && planPadre && (
                  <div className="page-actions">
                    <button
                      type="button"
                      className="btn pri"
                      onClick={() => {
                        setMensajeArbol(null);
                        setErrorArbol(null);
                        setAccionPendienteEliminar(null);
                        setEditorArbol({
                          modo: "editar-accion",
                          idRiesgo: riesgoPadre.idRiesgo,
                          plan: planPadre,
                          accion: nodoActual.accion,
                          fechaMaterializado: riesgoPadre.fechaMaterializado ?? null,
                        });
                      }}
                    >
                      Editar acción
                    </button>
                    <button
                      type="button"
                      className="btn dng-outline"
                      onClick={() => {
                        setMensajeArbol(null);
                        setErrorArbol(null);
                        setEditorArbol(null);
                        setAccionPendienteEliminar({
                          idRiesgo: riesgoPadre.idRiesgo,
                          plan: planPadre,
                          accion: nodoActual.accion,
                        });
                      }}
                    >
                      Eliminar acción
                    </button>
                  </div>
                )}
              </div>

              {editorArbol?.modo === "editar-accion" &&
                editorArbol.accion.id === nodoActual.accion.id && (
                  <FormularioAccion
                    key={`editar-accion-${nodoActual.accion.id}`}
                    idProyecto={data.proyecto.idProyecto}
                    idRiesgo={editorArbol.idRiesgo}
                    idPlan={editorArbol.plan.idPlan}
                    tipo={tipoPlanARuta(editorArbol.plan.tipo)}
                    responsablesAutorizados={responsablesAutorizados}
                    fechaBaseProyecto={fechaBaseProyecto}
                    fechaMaterializado={editorArbol.fechaMaterializado}
                    accionExistente={nodoActual.accion}
                    onGuardado={(res) => {
                      setEditorArbol(null);
                      setErrorArbol(null);
                      setMensajeArbol(
                        `Acción ${res.codigo} actualizada correctamente (estado del plan: ${res.estadoPlan}).`,
                      );
                    }}
                    onCancelar={() => setEditorArbol(null)}
                  />
                )}

              {nodoActual.accion.vencida && (
                <div className="alert-box info">
                  <span>
                    Esta acción tiene la fecha prevista vencida. Por criterio de negocio no marca el
                    árbol como incompleto; su seguimiento se gestiona desde{" "}
                    <strong>Tareas pendientes</strong>.
                  </span>
                </div>
              )}

              <section className="sec-box">
                <h3>Detalle de la acción</h3>
                <dl className="kv">
                  <div className="kv-item full">
                    <dt>Descripción de la acción</dt>
                    <dd>{nodoActual.accion.descripcion || "—"}</dd>
                  </div>
                  <div className="kv-item">
                    <dt>Responsable</dt>
                    <dd>{nodoActual.accion.responsable ?? "—"}</dd>
                  </div>
                  <div className="kv-item">
                    <dt>Estado</dt>
                    <dd>{nodoActual.accion.estado ?? "—"}</dd>
                  </div>
                  <div className="kv-item">
                    <dt>Fecha de inicio</dt>
                    <dd>{nodoActual.accion.fechaInicio ?? "—"}</dd>
                  </div>
                  <div className="kv-item">
                    <dt>Fecha fin prevista</dt>
                    <dd>{nodoActual.accion.fechaFinPrevista ?? "—"}</dd>
                  </div>
                  <div className="kv-item">
                    <dt>Fecha fin real</dt>
                    <dd>{nodoActual.accion.fechaFinReal ?? "—"}</dd>
                  </div>
                </dl>
              </section>
            </>
          )}
        </section>
      </div>

      <footer className="foot-bar">
        <span>
          {nodoActual.tipo === "riesgo" && nodoActual.riesgo.retiradoSinVisar ? (
            <span className="foot-warn">Riesgo retirado sin visar</span>
          ) : publicada ? (
            `Edición ${data.edicion.edicion} publicada (histórica): solo lectura, sin avisos de publicabilidad.`
          ) : data.publicabilidad.totalIncompletos > 0 ? (
            `Estado de publicabilidad: ${data.publicabilidad.totalIncompletos} elementos pendientes de completar en Ed. ${data.edicion.edicion}`
          ) : (
            `Estado de publicabilidad: Edición ${data.edicion.edicion} lista para publicación.`
          )}
        </span>
        <span>
          {data.edicion.fechaUltimoCambio || data.edicion.usuarioUltimoCambio
            ? `Último cambio: ${data.edicion.fechaUltimoCambio ?? "—"}${data.edicion.usuarioUltimoCambio ? ` · ${data.edicion.usuarioUltimoCambio}` : ""}`
            : "Sin registro de último cambio"}
        </span>
      </footer>
    </div>
  );
}
