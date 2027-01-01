import { useQuery, useQueryClient } from "@tanstack/react-query";
import { type FormEvent, useEffect, useState } from "react";
import { Link, useParams } from "react-router";
import type { Me } from "../shared/me";
import type { DatosGeneralesProyecto, RiesgoOferta } from "../shared/proyecto";
import type { SiNo } from "../shared/proyectos-escritura";
import {
  actualizarGestion,
  actualizarRiesgoOferta,
  crearRiesgoOferta,
  ErrorApi,
  eliminarRiesgoOferta,
  fetchBiblioteca,
  fetchDatosExpediente,
  fetchDatosProyecto,
} from "./api";
import { useEscritura } from "./ConfirmarActuar";

type PestanaProyecto = "generales" | "responsables" | "oferta" | "suministradores";

const PESTANAS: readonly { id: PestanaProyecto; etiqueta: string }[] = [
  { id: "generales", etiqueta: "Datos generales" },
  { id: "responsables", etiqueta: "Responsables" },
  { id: "oferta", etiqueta: "Riesgos de oferta" },
  { id: "suministradores", etiqueta: "Suministradores" },
];

type FormularioProyecto = {
  proyecto: string;
  nombreProyecto: string;
  juridica: string;
  cliente: string;
  codigoDocumento: string;
  nombreUsuarioCalidad: string;
  elaborado: string;
  revisado: string;
  aprobado: string;
  paraInformeAvisos: SiNo;
  enUte: SiNo;
  correoRac: string;
  fechaPrevistaCierre: string;
  fechaFirmaContrato: string;
};

type FormularioRiesgoOferta = {
  descripcion: string;
  causaRaiz: string;
  fechaDetectado: string;
  trasladar: SiNo;
  motivoNoIntegrado: string;
  codRiesgoBiblioteca: string;
};

function formularioDesdeDatos(dg: DatosGeneralesProyecto): FormularioProyecto {
  return {
    proyecto: dg.codExp ?? "",
    nombreProyecto: dg.nombreProyecto ?? "",
    juridica: dg.juridica ?? "",
    cliente: dg.cliente ?? "",
    codigoDocumento: dg.codigoDocumento ?? "",
    nombreUsuarioCalidad: dg.responsableCalidad ?? "",
    elaborado: dg.elaborado ?? "",
    revisado: dg.revisado ?? "",
    aprobado: dg.aprobado ?? "",
    paraInformeAvisos: dg.paraInformeAvisos ? "Sí" : "No",
    enUte: dg.enUte ? "Sí" : "No",
    correoRac: dg.correoRac ?? "",
    fechaPrevistaCierre: dg.fechaPrevistaCierre ?? "",
    fechaFirmaContrato: dg.fechaFirmaContrato ?? "",
  };
}

function esRiesgoRetipificar(item: {
  codigo: string;
  tipo: string | null;
  familia: string | null;
}): boolean {
  const texto = `${item.codigo} ${item.tipo ?? ""} ${item.familia ?? ""}`.toLowerCase();
  return texto.includes("retipificar");
}

function fechaHoyIso(): string {
  const ahora = new Date();
  const y = ahora.getFullYear();
  const m = String(ahora.getMonth() + 1).padStart(2, "0");
  const d = String(ahora.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export function DatosProyecto({ me }: { me: Me }) {
  const queryClient = useQueryClient();
  const { id } = useParams();
  const idProyecto = Number(id);
  const valido = Number.isInteger(idProyecto) && idProyecto > 0;
  const [pestana, setPestana] = useState<PestanaProyecto>("generales");
  const [riesgoSeleccionadoId, setRiesgoSeleccionadoId] = useState<number | null>(null);

  const modoConsulta = me.suplantacion?.modo === "ver";
  const puedeEditar = me.rol !== "tecnico" && !modoConsulta;

  // General data edit state.
  const [formProyecto, setFormProyecto] = useState<FormularioProyecto | null>(null);
  const [hayCambiosProyecto, setHayCambiosProyecto] = useState(false);
  const [confirmarRecargaExp, setConfirmarRecargaExp] = useState(false);
  const [recargandoExp, setRecargandoExp] = useState(false);
  const [mensajeProyecto, setMensajeProyecto] = useState<string | null>(null);
  const [errorProyecto, setErrorProyecto] = useState<string | null>(null);

  // Offer risk CRUD state.
  const [modoOferta, setModoOferta] = useState<
    { tipo: "crear" } | { tipo: "editar"; riesgo: RiesgoOferta } | null
  >(null);
  const [formOferta, setFormOferta] = useState<FormularioRiesgoOferta>({
    descripcion: "",
    causaRaiz: "",
    fechaDetectado: fechaHoyIso(),
    trasladar: "Sí",
    motivoNoIntegrado: "",
    codRiesgoBiblioteca: "",
  });
  const [descripcionBloqueada, setDescripcionBloqueada] = useState(false);
  const [filtroBiblioteca, setFiltroBiblioteca] = useState("");
  const [mensajeOferta, setMensajeOferta] = useState<string | null>(null);
  const [errorOferta, setErrorOferta] = useState<string | null>(null);
  const [pendienteEliminarOferta, setPendienteEliminarOferta] = useState<RiesgoOferta | null>(null);

  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ["datos-proyecto", idProyecto],
    queryFn: ({ signal }) => fetchDatosProyecto(idProyecto, signal),
    enabled: valido,
  });

  const { data: biblioteca } = useQuery({
    queryKey: ["biblioteca-oferta", "activos"],
    queryFn: ({ signal }) => fetchBiblioteca({ soloActivos: true }, signal),
    enabled: modoOferta !== null,
  });

  useEffect(() => {
    if (data?.datosGenerales && !hayCambiosProyecto) {
      setFormProyecto(formularioDesdeDatos(data.datosGenerales));
    }
  }, [data, hayCambiosProyecto]);

  const mutacionGuardarProyecto = useEscritura({
    mutationFn: (cuerpo: FormularioProyecto) =>
      actualizarGestion(idProyecto, {
        proyecto: cuerpo.proyecto.trim(),
        nombreProyecto: cuerpo.nombreProyecto.trim(),
        juridica: cuerpo.juridica.trim(),
        cliente: cuerpo.cliente.trim() || null,
        codigoDocumento: cuerpo.codigoDocumento.trim(),
        nombreUsuarioCalidad: cuerpo.nombreUsuarioCalidad.trim(),
        elaborado: cuerpo.elaborado.trim(),
        revisado: cuerpo.revisado.trim(),
        aprobado: cuerpo.aprobado.trim(),
        paraInformeAvisos: cuerpo.paraInformeAvisos,
        enUte: cuerpo.enUte,
        correoRac: cuerpo.correoRac.trim() || null,
        fechaPrevistaCierre: cuerpo.fechaPrevistaCierre.trim() || null,
        fechaFirmaContrato: cuerpo.fechaFirmaContrato.trim() || null,
      }),
    onSuccess: () => {
      setHayCambiosProyecto(false);
      setErrorProyecto(null);
      setMensajeProyecto("Datos del proyecto guardados correctamente.");
      void queryClient.invalidateQueries({ queryKey: ["datos-proyecto", idProyecto] });
      void queryClient.invalidateQueries({ queryKey: ["gestiones"] });
    },
    onError: (err) => {
      setErrorProyecto(
        err instanceof ErrorApi && err.texto
          ? err.texto
          : "No se han podido guardar los datos del proyecto.",
      );
    },
  });

  const mutacionGuardarOferta = useEscritura({
    mutationFn: async () => {
      const payload = {
        descripcion: formOferta.descripcion.trim(),
        causaRaiz: formOferta.causaRaiz.trim() || null,
        trasladar: formOferta.trasladar,
        motivoNoIntegrado:
          formOferta.trasladar === "No" ? formOferta.motivoNoIntegrado.trim() || null : null,
        codRiesgoBiblioteca: formOferta.codRiesgoBiblioteca.trim() || null,
      };
      if (modoOferta?.tipo === "editar") {
        return actualizarRiesgoOferta(idProyecto, modoOferta.riesgo.idRiesgoExt, payload);
      }
      return crearRiesgoOferta(idProyecto, {
        ...payload,
        fechaDetectado: formOferta.fechaDetectado.trim(),
      });
    },
    onSuccess: (res) => {
      const eraEdicion = modoOferta?.tipo === "editar";
      setModoOferta(null);
      setErrorOferta(null);
      setRiesgoSeleccionadoId(res.idRiesgoExt);
      setMensajeOferta(
        eraEdicion
          ? `Riesgo de oferta ${res.codRiesgo} actualizado correctamente.`
          : `Riesgo de oferta ${res.codRiesgo} creado correctamente.`,
      );
      void queryClient.invalidateQueries({ queryKey: ["datos-proyecto", idProyecto] });
      void queryClient.invalidateQueries({ queryKey: ["arbol", idProyecto] });
    },
    onError: (err) => {
      setErrorOferta(
        err instanceof ErrorApi && err.texto
          ? err.texto
          : "No se ha podido guardar el riesgo de oferta.",
      );
    },
  });

  const mutacionEliminarOferta = useEscritura({
    mutationFn: (idRiesgoExt: number) => eliminarRiesgoOferta(idProyecto, idRiesgoExt),
    onSuccess: (_res, idRiesgoExt) => {
      const cod = pendienteEliminarOferta?.codRiesgo ?? `OF-${idRiesgoExt}`;
      setPendienteEliminarOferta(null);
      setErrorOferta(null);
      setMensajeOferta(`Riesgo de oferta ${cod} eliminado correctamente.`);
      if (riesgoSeleccionadoId === idRiesgoExt) setRiesgoSeleccionadoId(null);
      void queryClient.invalidateQueries({ queryKey: ["datos-proyecto", idProyecto] });
      void queryClient.invalidateQueries({ queryKey: ["arbol", idProyecto] });
    },
    onError: (err) => {
      setErrorOferta(
        err instanceof ErrorApi && err.texto
          ? err.texto
          : "No se ha podido eliminar el riesgo de oferta.",
      );
    },
  });

  if (!valido) {
    return (
      <div className="gestiones-page">
        <p className="note amb" role="alert">
          El identificador de gestión de riesgo no es válido.
        </p>
        <p>
          <Link to="/gestiones">Volver a Gestiones de riesgo</Link>
        </p>
      </div>
    );
  }

  const estadoError = error instanceof ErrorApi ? error.estado : undefined;
  const mensajeError =
    error instanceof ErrorApi && error.texto
      ? error.texto
      : "No se han podido cargar los datos del proyecto.";

  const riesgoSeleccionado: RiesgoOferta | null =
    data && data.riesgosOferta.length > 0
      ? (data.riesgosOferta.find((r) => r.idRiesgoExt === riesgoSeleccionadoId) ??
        data.riesgosOferta[0] ??
        null)
      : null;

  const dg = data?.datosGenerales;
  const codigoProyecto = dg?.codExp ?? `Proyecto ${idProyecto}`;
  const esEdicionUnoActiva =
    data?.edicionActiva != null &&
    data.edicionActiva.edicion === 1 &&
    !data.edicionActiva.publicada;
  const requiereBiblioteca = dg?.requiereRiesgoDeBiblioteca ?? true;

  const opcionesFirmantes = Array.from(
    new Set(
      [
        ...(data?.firmantes ?? []),
        ...(data?.responsables.map((r) => r.nombre) ?? []),
        dg?.elaborado ?? "",
        dg?.revisado ?? "",
        dg?.aprobado ?? "",
        dg?.responsableCalidad ?? "",
        formProyecto?.elaborado ?? "",
        formProyecto?.revisado ?? "",
        formProyecto?.aprobado ?? "",
      ].filter((v) => v.trim().length > 0),
    ),
  ).sort((a, b) => a.localeCompare(b, "es"));

  const bibliotecaElegible = (biblioteca?.elementos ?? []).filter((item) => {
    if (!item.activo || esRiesgoRetipificar(item)) return false;
    if (!filtroBiblioteca.trim()) return true;
    const q = filtroBiblioteca.trim().toLowerCase();
    return (
      item.codigo.toLowerCase().includes(q) ||
      item.descripcion.toLowerCase().includes(q) ||
      (item.familia ?? "").toLowerCase().includes(q)
    );
  });

  const actualizarCampoProyecto = <K extends keyof FormularioProyecto>(
    campo: K,
    valor: FormularioProyecto[K],
  ) => {
    if (!formProyecto) return;
    setFormProyecto({ ...formProyecto, [campo]: valor });
    setHayCambiosProyecto(true);
    setMensajeProyecto(null);
  };

  const ejecutarRecargaExpediente = async () => {
    if (!dg?.idExpediente || !formProyecto) return;
    setConfirmarRecargaExp(false);
    setRecargandoExp(true);
    setErrorProyecto(null);
    setMensajeProyecto(null);
    try {
      const fresco = await fetchDatosExpediente(dg.idExpediente);
      setFormProyecto({
        ...formProyecto,
        proyecto: fresco.codExp,
        juridica: fresco.juridicas || formProyecto.juridica,
        codigoDocumento: fresco.codigoDocumentoSugerido,
        nombreUsuarioCalidad: fresco.responsableCalidad ?? formProyecto.nombreUsuarioCalidad,
        enUte: fresco.enUteSugerido ? "Sí" : "No",
        fechaPrevistaCierre: fresco.fechaFinContrato ?? formProyecto.fechaPrevistaCierre,
        fechaFirmaContrato: fresco.fechaFirmaContrato ?? formProyecto.fechaFirmaContrato,
      });
      setHayCambiosProyecto(true);
      setMensajeProyecto(
        "Campos actualizados desde el expediente. Pulse «Guardar cambios» para aplicarlos.",
      );
    } catch (err) {
      setErrorProyecto(
        err instanceof ErrorApi && err.texto
          ? err.texto
          : "No se han podido recargar los datos desde el expediente.",
      );
    } finally {
      setRecargandoExp(false);
    }
  };

  const solicitarRecargaExpediente = () => {
    if (!puedeEditar || !dg?.idExpediente) return;
    if (hayCambiosProyecto) {
      setConfirmarRecargaExp(true);
      return;
    }
    void ejecutarRecargaExpediente();
  };

  const guardarProyecto = (e: FormEvent) => {
    e.preventDefault();
    if (!puedeEditar || !formProyecto) return;

    const errores: string[] = [];
    if (!formProyecto.proyecto.trim()) errores.push("El código de expediente es obligatorio.");
    if (!formProyecto.nombreProyecto.trim()) errores.push("El nombre del proyecto es obligatorio.");
    if (!formProyecto.juridica.trim()) errores.push("La jurídica es obligatoria.");
    if (!formProyecto.codigoDocumento.trim())
      errores.push("El código de documento es obligatorio.");
    if (!formProyecto.nombreUsuarioCalidad.trim()) {
      errores.push("El responsable de Calidad es obligatorio.");
    }
    if (!formProyecto.elaborado.trim()) errores.push("La persona que elabora es obligatoria.");
    if (!formProyecto.revisado.trim()) errores.push("La persona que revisa es obligatoria.");
    if (!formProyecto.aprobado.trim()) errores.push("La persona que aprueba es obligatoria.");
    if (
      formProyecto.elaborado.trim() &&
      formProyecto.revisado.trim() &&
      formProyecto.elaborado.trim().toLowerCase() === formProyecto.revisado.trim().toLowerCase()
    ) {
      errores.push("La persona que elabora no puede ser la misma que revisa.");
    }

    if (errores.length > 0) {
      setErrorProyecto(errores.join(" "));
      return;
    }

    setErrorProyecto(null);
    mutacionGuardarProyecto.mutate(formProyecto);
  };

  const abrirCrearOferta = () => {
    setMensajeOferta(null);
    setErrorOferta(null);
    setPendienteEliminarOferta(null);
    setFiltroBiblioteca("");
    setFormOferta({
      descripcion: "",
      causaRaiz: "",
      fechaDetectado: fechaHoyIso(),
      trasladar: "Sí",
      motivoNoIntegrado: "",
      codRiesgoBiblioteca: "",
    });
    setDescripcionBloqueada(requiereBiblioteca);
    setModoOferta({ tipo: "crear" });
  };

  const abrirEditarOferta = (riesgo: RiesgoOferta) => {
    setMensajeOferta(null);
    setErrorOferta(null);
    setPendienteEliminarOferta(null);
    setFiltroBiblioteca("");
    setFormOferta({
      descripcion: riesgo.descripcion ?? "",
      causaRaiz: riesgo.causaRaiz ?? "",
      fechaDetectado: riesgo.fechaDetectado ?? "",
      trasladar: riesgo.trasladar ? "Sí" : "No",
      motivoNoIntegrado: riesgo.motivoNoIntegrado ?? "",
      codRiesgoBiblioteca: riesgo.codRiesgoBiblioteca ?? "",
    });
    setDescripcionBloqueada(requiereBiblioteca);
    setModoOferta({ tipo: "editar", riesgo });
  };

  const guardarOferta = (e: FormEvent) => {
    e.preventDefault();
    if (!puedeEditar || !esEdicionUnoActiva) return;

    const errores: string[] = [];
    if (!formOferta.descripcion.trim()) {
      errores.push("La descripción del riesgo de oferta es obligatoria.");
    }
    if (modoOferta?.tipo === "crear") {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(formOferta.fechaDetectado.trim())) {
        errores.push("La fecha de detección es obligatoria.");
      } else if (formOferta.fechaDetectado.trim() > fechaHoyIso()) {
        errores.push("La fecha de detección no puede ser posterior a la fecha actual.");
      }
    }
    if (formOferta.trasladar === "No" && !formOferta.motivoNoIntegrado.trim()) {
      errores.push("Debe indicar el motivo de no integración cuando el riesgo no se traslada.");
    }
    if (requiereBiblioteca) {
      if (!formOferta.codRiesgoBiblioteca.trim()) {
        errores.push("Debe seleccionar un riesgo de la biblioteca.");
      }
      if (!formOferta.causaRaiz.trim()) {
        errores.push("La causa raíz es obligatoria.");
      }
    }

    if (errores.length > 0) {
      setErrorOferta(errores.join(" "));
      return;
    }

    setErrorOferta(null);
    mutacionGuardarOferta.mutate();
  };

  return (
    <div className="gestiones-page">
      <header className="page-head">
        <div>
          <nav className="crumb" aria-label="Ruta de navegación">
            <Link to="/gestiones">Gestiones de riesgo</Link>
            <span aria-hidden="true">›</span>
            <Link to={`/gestiones/${idProyecto}/arbol`}>{codigoProyecto}</Link>
            <span aria-hidden="true">›</span>
            <span className="cur">Datos del proyecto</span>
          </nav>
          <h1>Datos del proyecto</h1>
          <p className="sub">
            {dg
              ? `${codigoProyecto} — ${dg.nombreProyecto} · Gestión de datos del proyecto y riesgos de oferta para Calidad y Administración.`
              : "Información general del expediente, responsables, riesgos de oferta y suministradores."}
          </p>
        </div>
        <div className="page-actions">
          <Link className="btn pri" to={`/gestiones/${idProyecto}/arbol`}>
            Ir al árbol de riesgos
          </Link>
        </div>
      </header>

      {isLoading ? (
        <p role="status">Cargando datos del proyecto…</p>
      ) : error ? (
        <div className={`note ${estadoError === 403 ? "amb" : "red"}`} role="alert">
          <b>{mensajeError}</b>{" "}
          {estadoError !== 403 && estadoError !== 404 && (
            <button type="button" className="btn" onClick={() => void refetch()}>
              Reintentar
            </button>
          )}
        </div>
      ) : !data || !dg ? null : (
        <>
          <div
            className="proyecto-tabs"
            role="tablist"
            aria-label="Secciones de datos del proyecto"
          >
            {PESTANAS.map((tab) => {
              const activa = pestana === tab.id;
              const contador =
                tab.id === "responsables"
                  ? data.responsables.length
                  : tab.id === "oferta"
                    ? data.riesgosOferta.length
                    : tab.id === "suministradores"
                      ? data.suministradores.length
                      : null;
              return (
                <button
                  key={tab.id}
                  id={`tab-proyecto-${tab.id}`}
                  type="button"
                  role="tab"
                  aria-selected={activa}
                  aria-controls={`panel-proyecto-${tab.id}`}
                  className={`proyecto-tab${activa ? " activa" : ""}`}
                  onClick={() => setPestana(tab.id)}
                >
                  <span>{tab.etiqueta}</span>
                  {contador != null && <span className="cat-count">{contador}</span>}
                </button>
              );
            })}
          </div>

          {pestana === "generales" && (
            <div
              id="panel-proyecto-generales"
              role="tabpanel"
              aria-labelledby="tab-proyecto-generales"
              className="tareas-grupos"
            >
              <section className="sec-box">
                <h3>Resumen contractual y situación</h3>
                <dl className="kv three">
                  <div className="kv-item">
                    <dt>Código de expediente</dt>
                    <dd>{dg.codExp ?? "—"}</dd>
                  </div>
                  <div className="kv-item">
                    <dt>Código de documento</dt>
                    <dd>{dg.codigoDocumento ?? "—"}</dd>
                  </div>
                  <div className="kv-item">
                    <dt>Indicadores del proyecto</dt>
                    <dd className="det-badges">
                      <span className={`gr-badge ${dg.enUte ? "info" : "neu"}`}>
                        {dg.enUte ? "En UTE: Sí" : "En UTE: No"}
                      </span>
                      <span className={`gr-badge ${dg.paraInformeAvisos ? "ok" : "neu"}`}>
                        {dg.paraInformeAvisos ? "Informe de avisos: Sí" : "Informe de avisos: No"}
                      </span>
                    </dd>
                  </div>
                  <div className="kv-item full">
                    <dt>Título del expediente</dt>
                    <dd>{dg.titulo ?? "—"}</dd>
                  </div>
                  <div className="kv-item">
                    <dt>Inicio de contrato</dt>
                    <dd>{dg.fechaInicioContrato ?? "—"}</dd>
                  </div>
                  <div className="kv-item">
                    <dt>Fin de contrato</dt>
                    <dd>{dg.fechaFinContrato ?? "—"}</dd>
                  </div>
                  <div className="kv-item">
                    <dt>Fecha de cierre</dt>
                    <dd>{dg.fechaCierre ?? "Abierto"}</dd>
                  </div>
                  <div className="kv-item">
                    <dt>Fecha máxima próxima publicación</dt>
                    <dd>{dg.fechaMaxProximaPublicacion ?? "—"}</dd>
                  </div>
                </dl>
              </section>

              {modoConsulta && (
                <p className="note amb" role="status">
                  En modo «Ver como» solo se permite consultar; los campos de edición están
                  deshabilitados.
                </p>
              )}

              {formProyecto && (
                <section className="sec-box" aria-label="Edición de datos del proyecto">
                  <div className="tarea-bloque-head">
                    <div>
                      <h3>Editar datos del proyecto</h3>
                      <p className="sub">
                        Actualice los datos de identificación, indicadores y firmas de la edición
                        activa.
                      </p>
                    </div>
                    {dg.idExpediente != null && dg.idExpediente > 0 && (
                      <button
                        type="button"
                        className="btn"
                        disabled={!puedeEditar || recargandoExp}
                        onClick={solicitarRecargaExpediente}
                      >
                        {recargandoExp ? "Actualizando…" : "Actualizar desde expediente"}
                      </button>
                    )}
                  </div>

                  {confirmarRecargaExp && (
                    <div
                      className="confirm-box warn"
                      role="alertdialog"
                      aria-label="Confirmar actualización desde expediente"
                    >
                      <p>
                        <b>Tiene cambios sin guardar.</b> Si actualiza desde el expediente, se
                        sobrescribirán los campos derivados del contrato. ¿Desea continuar?
                      </p>
                      <div className="form-actions">
                        <button
                          type="button"
                          className="btn pri"
                          onClick={() => void ejecutarRecargaExpediente()}
                        >
                          Confirmar actualización
                        </button>
                        <button
                          type="button"
                          className="btn"
                          onClick={() => setConfirmarRecargaExp(false)}
                        >
                          Cancelar
                        </button>
                      </div>
                    </div>
                  )}

                  {mensajeProyecto && (
                    <p className="note ok" role="status">
                      {mensajeProyecto}
                    </p>
                  )}

                  {errorProyecto && (
                    <p className="note red" role="alert">
                      <b>{errorProyecto}</b>
                    </p>
                  )}

                  {formProyecto.paraInformeAvisos === "No" && (
                    <p className="note amb" role="status">
                      Al marcar «No» en <b>Para informes y avisos</b>, esta gestión quedará excluida
                      de los informes y avisos periódicos.
                    </p>
                  )}

                  <form
                    onSubmit={guardarProyecto}
                    className="tareas-grupos"
                    aria-label="Formulario datos del proyecto"
                  >
                    <div className="form-grid">
                      <div className="campo">
                        <label htmlFor="dp-proyecto">Código de expediente</label>
                        <input
                          id="dp-proyecto"
                          type="text"
                          required
                          disabled={!puedeEditar}
                          value={formProyecto.proyecto}
                          onChange={(e) => actualizarCampoProyecto("proyecto", e.target.value)}
                        />
                      </div>

                      <div className="campo span-2">
                        <label htmlFor="dp-nombre">Nombre del proyecto</label>
                        <input
                          id="dp-nombre"
                          type="text"
                          required
                          disabled={!puedeEditar}
                          value={formProyecto.nombreProyecto}
                          onChange={(e) =>
                            actualizarCampoProyecto("nombreProyecto", e.target.value)
                          }
                        />
                      </div>

                      <div className="campo">
                        <label htmlFor="dp-juridica">Jurídica</label>
                        <input
                          id="dp-juridica"
                          type="text"
                          required
                          disabled={!puedeEditar}
                          value={formProyecto.juridica}
                          onChange={(e) => actualizarCampoProyecto("juridica", e.target.value)}
                        />
                      </div>

                      <div className="campo">
                        <label htmlFor="dp-cliente">Cliente</label>
                        <input
                          id="dp-cliente"
                          type="text"
                          disabled={!puedeEditar}
                          value={formProyecto.cliente}
                          onChange={(e) => actualizarCampoProyecto("cliente", e.target.value)}
                        />
                      </div>

                      <div className="campo">
                        <label htmlFor="dp-codigo-doc">Código de documento</label>
                        <input
                          id="dp-codigo-doc"
                          type="text"
                          required
                          disabled={!puedeEditar}
                          value={formProyecto.codigoDocumento}
                          onChange={(e) =>
                            actualizarCampoProyecto("codigoDocumento", e.target.value)
                          }
                        />
                      </div>

                      <div className="campo">
                        <label htmlFor="dp-calidad">Responsable de Calidad</label>
                        <input
                          id="dp-calidad"
                          type="text"
                          required
                          disabled={!puedeEditar}
                          value={formProyecto.nombreUsuarioCalidad}
                          onChange={(e) =>
                            actualizarCampoProyecto("nombreUsuarioCalidad", e.target.value)
                          }
                        />
                      </div>

                      <div className="campo">
                        <label htmlFor="dp-correo-rac">Correo RAC</label>
                        <input
                          id="dp-correo-rac"
                          type="email"
                          disabled={!puedeEditar}
                          value={formProyecto.correoRac}
                          onChange={(e) => actualizarCampoProyecto("correoRac", e.target.value)}
                        />
                      </div>

                      <div className="campo">
                        <label htmlFor="dp-fecha-cierre">Fecha prevista de cierre</label>
                        <input
                          id="dp-fecha-cierre"
                          type="date"
                          disabled={!puedeEditar}
                          value={formProyecto.fechaPrevistaCierre}
                          onChange={(e) =>
                            actualizarCampoProyecto("fechaPrevistaCierre", e.target.value)
                          }
                        />
                      </div>

                      <div className="campo">
                        <label htmlFor="dp-informes">Para informes y avisos</label>
                        <select
                          id="dp-informes"
                          disabled={!puedeEditar}
                          value={formProyecto.paraInformeAvisos}
                          onChange={(e) =>
                            actualizarCampoProyecto("paraInformeAvisos", e.target.value as SiNo)
                          }
                        >
                          <option value="Sí">Sí</option>
                          <option value="No">No</option>
                        </select>
                      </div>

                      <div className="campo">
                        <label htmlFor="dp-ute">En UTE</label>
                        <select
                          id="dp-ute"
                          disabled={!puedeEditar}
                          value={formProyecto.enUte}
                          onChange={(e) => actualizarCampoProyecto("enUte", e.target.value as SiNo)}
                        >
                          <option value="No">No</option>
                          <option value="Sí">Sí</option>
                        </select>
                      </div>
                    </div>

                    <div className="form-grid">
                      <div className="campo">
                        <label htmlFor="dp-elaborado">Elaborado</label>
                        <select
                          id="dp-elaborado"
                          required
                          disabled={!puedeEditar}
                          value={formProyecto.elaborado}
                          onChange={(e) => actualizarCampoProyecto("elaborado", e.target.value)}
                        >
                          <option value="">Seleccione una persona…</option>
                          {opcionesFirmantes.map((nombre) => (
                            <option key={nombre} value={nombre}>
                              {nombre}
                            </option>
                          ))}
                        </select>
                      </div>

                      <div className="campo">
                        <label htmlFor="dp-revisado">Revisado</label>
                        <select
                          id="dp-revisado"
                          required
                          disabled={!puedeEditar}
                          value={formProyecto.revisado}
                          onChange={(e) => actualizarCampoProyecto("revisado", e.target.value)}
                        >
                          <option value="">Seleccione una persona…</option>
                          {opcionesFirmantes.map((nombre) => (
                            <option key={nombre} value={nombre}>
                              {nombre}
                            </option>
                          ))}
                        </select>
                      </div>

                      <div className="campo">
                        <label htmlFor="dp-aprobado">Aprobado</label>
                        <select
                          id="dp-aprobado"
                          required
                          disabled={!puedeEditar}
                          value={formProyecto.aprobado}
                          onChange={(e) => actualizarCampoProyecto("aprobado", e.target.value)}
                        >
                          <option value="">Seleccione una persona…</option>
                          {opcionesFirmantes.map((nombre) => (
                            <option key={nombre} value={nombre}>
                              {nombre}
                            </option>
                          ))}
                        </select>
                      </div>
                    </div>

                    <div className="form-actions">
                      <button
                        type="submit"
                        className="btn pri"
                        disabled={!puedeEditar || mutacionGuardarProyecto.isPending}
                      >
                        {mutacionGuardarProyecto.isPending ? "Guardando…" : "Guardar cambios"}
                      </button>
                      {hayCambiosProyecto && puedeEditar && (
                        <button
                          type="button"
                          className="btn"
                          onClick={() => {
                            setFormProyecto(formularioDesdeDatos(dg));
                            setHayCambiosProyecto(false);
                            setErrorProyecto(null);
                            setMensajeProyecto(null);
                          }}
                        >
                          Restablecer
                        </button>
                      )}
                      <Link className="btn" to={`/gestiones/${idProyecto}/arbol`}>
                        Ir al árbol de riesgos
                      </Link>
                    </div>
                  </form>
                </section>
              )}
            </div>
          )}

          {pestana === "responsables" && (
            <div
              id="panel-proyecto-responsables"
              role="tabpanel"
              aria-labelledby="tab-proyecto-responsables"
            >
              {data.responsables.length === 0 ? (
                <div className="empty-box" role="status">
                  <p>
                    <b>No constan responsables asignados al expediente de este proyecto.</b>
                  </p>
                </div>
              ) : (
                <section className="tabla-bloque" aria-label="Responsables del proyecto">
                  <div className="tabla-wrap">
                    <table className="tabla-datos">
                      <thead>
                        <tr>
                          <th scope="col">Responsable</th>
                          <th scope="col">Jefe de proyecto</th>
                          <th scope="col">Preventa</th>
                          <th scope="col">Correo siempre</th>
                        </tr>
                      </thead>
                      <tbody>
                        {data.responsables.map((r) => (
                          <tr key={r.nombre}>
                            <td>
                              <strong>{r.nombre}</strong>
                            </td>
                            <td>
                              <span className={`gr-badge ${r.esJefeProyecto ? "info" : "neu"}`}>
                                {r.esJefeProyecto ? "Sí" : "No"}
                              </span>
                            </td>
                            <td>
                              <span className={`gr-badge ${r.esPreventa ? "info" : "neu"}`}>
                                {r.esPreventa ? "Sí" : "No"}
                              </span>
                            </td>
                            <td>
                              <span className={`gr-badge ${r.correoSiempre ? "ok" : "neu"}`}>
                                {r.correoSiempre ? "Sí" : "No"}
                              </span>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </section>
              )}
            </div>
          )}

          {pestana === "oferta" && (
            <div
              id="panel-proyecto-oferta"
              role="tabpanel"
              aria-labelledby="tab-proyecto-oferta"
              className="tareas-grupos"
            >
              <div className="tarea-bloque-head">
                <p className="sub">
                  Seleccione un riesgo de oferta para consultar su detalle completo y, si ha sido
                  trasladado, acceder directamente a su ficha.
                </p>
                {puedeEditar && esEdicionUnoActiva && (
                  <button type="button" className="btn pri" onClick={abrirCrearOferta}>
                    Nuevo riesgo de oferta
                  </button>
                )}
              </div>

              {modoConsulta && (
                <p className="note amb" role="status">
                  En modo «Ver como» solo se permite consultar; no puede crear, editar ni eliminar
                  riesgos de oferta.
                </p>
              )}

              {puedeEditar && !esEdicionUnoActiva && (
                <p className="note info" role="status">
                  La creación, edición y eliminación de riesgos de oferta solo están disponibles
                  cuando la edición activa es la edición 1 sin publicar.
                </p>
              )}

              {mensajeOferta && (
                <p className="note ok" role="status">
                  {mensajeOferta}
                </p>
              )}

              {errorOferta && (
                <p className="note red" role="alert">
                  <b>{errorOferta}</b>
                </p>
              )}

              {pendienteEliminarOferta && puedeEditar && esEdicionUnoActiva && (
                <section
                  className="confirm-box"
                  role="alertdialog"
                  aria-label="Confirmar eliminación de riesgo de oferta"
                >
                  <p>
                    <b>
                      ¿Desea eliminar el riesgo de oferta{" "}
                      {pendienteEliminarOferta.codRiesgo ??
                        `OF-${pendienteEliminarOferta.idRiesgoExt}`}
                      ?
                    </b>
                  </p>
                  <p>
                    {pendienteEliminarOferta.idRiesgoTrasladado != null
                      ? `También se eliminará el riesgo trasladado (${pendienteEliminarOferta.codigoRiesgoTrasladado ?? `#${pendienteEliminarOferta.idRiesgoTrasladado}`}) y sus anexos vinculados.`
                      : "Esta acción eliminará el riesgo de oferta de forma permanente."}
                  </p>
                  <div className="form-actions">
                    <button
                      type="button"
                      className="btn dng"
                      disabled={mutacionEliminarOferta.isPending}
                      onClick={() =>
                        mutacionEliminarOferta.mutate(pendienteEliminarOferta.idRiesgoExt)
                      }
                    >
                      {mutacionEliminarOferta.isPending ? "Eliminando…" : "Confirmar eliminación"}
                    </button>
                    <button
                      type="button"
                      className="btn"
                      disabled={mutacionEliminarOferta.isPending}
                      onClick={() => setPendienteEliminarOferta(null)}
                    >
                      Cancelar
                    </button>
                  </div>
                </section>
              )}

              {modoOferta && puedeEditar && esEdicionUnoActiva && (
                <section className="sec-box" aria-label="Formulario de riesgo de oferta">
                  <h3>
                    {modoOferta.tipo === "crear"
                      ? "Nuevo riesgo de oferta"
                      : `Editar riesgo de oferta (${modoOferta.riesgo.codRiesgo ?? `OF-${modoOferta.riesgo.idRiesgoExt}`})`}
                  </h3>
                  <form onSubmit={guardarOferta} className="tareas-grupos">
                    <div className="form-grid two">
                      {requiereBiblioteca && (
                        <>
                          <div className="campo">
                            <label htmlFor="ro-filtro-bib">Filtrar biblioteca de riesgos</label>
                            <input
                              id="ro-filtro-bib"
                              type="search"
                              value={filtroBiblioteca}
                              onChange={(e) => setFiltroBiblioteca(e.target.value)}
                              placeholder="Buscar por código, familia o descripción…"
                            />
                          </div>

                          <div className="campo">
                            <label htmlFor="ro-biblioteca">
                              Riesgo de biblioteca (obligatorio)
                            </label>
                            <select
                              id="ro-biblioteca"
                              required
                              value={formOferta.codRiesgoBiblioteca}
                              onChange={(e) => {
                                const codigo = e.target.value;
                                const elegido = bibliotecaElegible.find((b) => b.codigo === codigo);
                                setDescripcionBloqueada(!elegido);
                                setFormOferta((prev) => ({
                                  ...prev,
                                  codRiesgoBiblioteca: codigo,
                                  descripcion: elegido?.descripcion ?? prev.descripcion,
                                }));
                              }}
                            >
                              <option value="">Seleccione un riesgo tipo…</option>
                              {formOferta.codRiesgoBiblioteca &&
                                !bibliotecaElegible.some(
                                  (b) => b.codigo === formOferta.codRiesgoBiblioteca,
                                ) && (
                                  <option value={formOferta.codRiesgoBiblioteca}>
                                    {formOferta.codRiesgoBiblioteca}
                                  </option>
                                )}
                              {bibliotecaElegible.map((item) => (
                                <option key={item.idRiesgoTipo} value={item.codigo}>
                                  {item.codigo} — {item.descripcion}
                                </option>
                              ))}
                            </select>
                          </div>
                        </>
                      )}

                      <div className="campo full">
                        <label htmlFor="ro-descripcion">Descripción</label>
                        <textarea
                          id="ro-descripcion"
                          required
                          disabled={descripcionBloqueada}
                          aria-describedby={requiereBiblioteca ? "ro-descripcion-ayuda" : undefined}
                          value={formOferta.descripcion}
                          onChange={(e) =>
                            setFormOferta({ ...formOferta, descripcion: e.target.value })
                          }
                        />
                        {requiereBiblioteca && (
                          <span id="ro-descripcion-ayuda" className="campo-ayuda">
                            Se rellena al elegir un riesgo de la biblioteca; después puede
                            ajustarla.
                          </span>
                        )}
                      </div>

                      <div className="campo full">
                        <label htmlFor="ro-causa-raiz">
                          Causa raíz{requiereBiblioteca ? " (obligatoria)" : ""}
                        </label>
                        <input
                          id="ro-causa-raiz"
                          type="text"
                          required={requiereBiblioteca}
                          disabled={!requiereBiblioteca}
                          value={formOferta.causaRaiz}
                          onChange={(e) =>
                            setFormOferta({ ...formOferta, causaRaiz: e.target.value })
                          }
                        />
                      </div>

                      <div className="campo">
                        <label htmlFor="ro-fecha">Fecha detectado</label>
                        <input
                          id="ro-fecha"
                          type="date"
                          required
                          max={fechaHoyIso()}
                          disabled={modoOferta.tipo === "editar"}
                          value={formOferta.fechaDetectado}
                          onChange={(e) =>
                            setFormOferta({ ...formOferta, fechaDetectado: e.target.value })
                          }
                        />
                      </div>

                      <div className="campo">
                        <label htmlFor="ro-origen">Origen</label>
                        <input
                          id="ro-origen"
                          type="text"
                          disabled
                          value={
                            (modoOferta.tipo === "editar" && modoOferta.riesgo.origen) || "Oferta"
                          }
                        />
                      </div>

                      <div className="campo">
                        <label htmlFor="ro-trasladar">Trasladar al árbol de riesgos</label>
                        <select
                          id="ro-trasladar"
                          value={formOferta.trasladar}
                          onChange={(e) =>
                            setFormOferta({ ...formOferta, trasladar: e.target.value as SiNo })
                          }
                        >
                          <option value="Sí">Sí</option>
                          <option value="No">No</option>
                        </select>
                      </div>

                      {formOferta.trasladar === "No" && (
                        <div className="campo full">
                          <label htmlFor="ro-motivo">Motivo de no integración</label>
                          <textarea
                            id="ro-motivo"
                            required
                            value={formOferta.motivoNoIntegrado}
                            onChange={(e) =>
                              setFormOferta({ ...formOferta, motivoNoIntegrado: e.target.value })
                            }
                          />
                        </div>
                      )}
                    </div>

                    <div className="form-actions">
                      <button
                        type="submit"
                        className="btn pri"
                        disabled={mutacionGuardarOferta.isPending}
                      >
                        {mutacionGuardarOferta.isPending
                          ? "Guardando…"
                          : modoOferta.tipo === "crear"
                            ? "Crear riesgo de oferta"
                            : "Guardar riesgo de oferta"}
                      </button>
                      <button
                        type="button"
                        className="btn"
                        disabled={mutacionGuardarOferta.isPending}
                        onClick={() => {
                          setModoOferta(null);
                          setErrorOferta(null);
                        }}
                      >
                        Cancelar
                      </button>
                    </div>
                  </form>
                </section>
              )}

              {data.riesgosOferta.length === 0 ? (
                <div className="empty-box" role="status">
                  <p>
                    <b>No constan riesgos de oferta registrados en este proyecto.</b>
                  </p>
                </div>
              ) : (
                <>
                  <section className="tabla-bloque" aria-label="Listado de riesgos de oferta">
                    <div className="tabla-wrap">
                      <table className="tabla-datos">
                        <thead>
                          <tr>
                            <th scope="col">Código</th>
                            <th scope="col">Edición</th>
                            <th scope="col">Origen</th>
                            <th scope="col">Descripción</th>
                            <th scope="col">Estado</th>
                            <th scope="col">Acciones</th>
                          </tr>
                        </thead>
                        <tbody>
                          {data.riesgosOferta.map((r) => {
                            const seleccionado = riesgoSeleccionado?.idRiesgoExt === r.idRiesgoExt;
                            return (
                              <tr
                                key={r.idRiesgoExt}
                                className={seleccionado ? "fila-seleccionada" : undefined}
                              >
                                <td>
                                  <strong>{r.codRiesgo ?? `OF-${r.idRiesgoExt}`}</strong>
                                </td>
                                <td>{r.edicion != null ? `Ed. ${r.edicion}` : "—"}</td>
                                <td>{r.origen ?? "—"}</td>
                                <td>{r.descripcion ?? "—"}</td>
                                <td>
                                  {r.idRiesgoTrasladado != null ? (
                                    <span className="gr-badge ok">
                                      Trasladado
                                      {r.codigoRiesgoTrasladado
                                        ? ` (${r.codigoRiesgoTrasladado})`
                                        : ""}
                                    </span>
                                  ) : r.trasladar ? (
                                    <span className="gr-badge info">Pendiente de traslado</span>
                                  ) : (
                                    <span className="gr-badge neu">No integrado</span>
                                  )}
                                </td>
                                <td>
                                  <div className="acciones-celda">
                                    <button
                                      type="button"
                                      className={`btn tarea-accion${seleccionado ? " pri" : ""}`}
                                      aria-pressed={seleccionado}
                                      onClick={() => setRiesgoSeleccionadoId(r.idRiesgoExt)}
                                    >
                                      {seleccionado ? "Seleccionado" : "Ver detalle"}
                                    </button>
                                    {puedeEditar && esEdicionUnoActiva && (
                                      <>
                                        <button
                                          type="button"
                                          className="btn tarea-accion"
                                          onClick={() => abrirEditarOferta(r)}
                                        >
                                          Editar
                                        </button>
                                        <button
                                          type="button"
                                          className="btn tarea-accion dng-outline"
                                          onClick={() => {
                                            setPendienteEliminarOferta(r);
                                            setModoOferta(null);
                                            setMensajeOferta(null);
                                            setErrorOferta(null);
                                          }}
                                        >
                                          Eliminar
                                        </button>
                                      </>
                                    )}
                                  </div>
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  </section>

                  {riesgoSeleccionado && (
                    <section
                      className="sec-box"
                      aria-label="Detalle del riesgo de oferta seleccionado"
                    >
                      <div className="det-head">
                        <div>
                          <h2>
                            {riesgoSeleccionado.codRiesgo ?? `OF-${riesgoSeleccionado.idRiesgoExt}`}
                            {riesgoSeleccionado.edicion != null
                              ? ` · Ed. ${riesgoSeleccionado.edicion}`
                              : ""}
                          </h2>
                          <p className="det-sub">
                            {riesgoSeleccionado.origen
                              ? `Origen: ${riesgoSeleccionado.origen}`
                              : "Riesgo procedente de oferta"}
                          </p>
                        </div>
                        {riesgoSeleccionado.idRiesgoTrasladado != null && (
                          <Link
                            className="btn pri"
                            to={`/gestiones/${idProyecto}/riesgos/${riesgoSeleccionado.idRiesgoTrasladado}`}
                          >
                            Ir al riesgo trasladado
                            {riesgoSeleccionado.codigoRiesgoTrasladado
                              ? ` (${riesgoSeleccionado.codigoRiesgoTrasladado})`
                              : ""}
                          </Link>
                        )}
                      </div>
                      <dl className="kv three">
                        <div className="kv-item full">
                          <dt>Descripción</dt>
                          <dd>{riesgoSeleccionado.descripcion ?? "—"}</dd>
                        </div>
                        <div className="kv-item full">
                          <dt>Causa raíz</dt>
                          <dd>{riesgoSeleccionado.causaRaiz ?? "—"}</dd>
                        </div>
                        <div className="kv-item">
                          <dt>Fecha detectado</dt>
                          <dd>{riesgoSeleccionado.fechaDetectado ?? "—"}</dd>
                        </div>
                        <div className="kv-item">
                          <dt>Código de biblioteca</dt>
                          <dd>{riesgoSeleccionado.codRiesgoBiblioteca ?? "—"}</dd>
                        </div>
                        <div className="kv-item">
                          <dt>Marcado para trasladar</dt>
                          <dd>{riesgoSeleccionado.trasladar ? "Sí" : "No"}</dd>
                        </div>
                        <div className="kv-item full">
                          <dt>Motivo de no integración</dt>
                          <dd>{riesgoSeleccionado.motivoNoIntegrado ?? "—"}</dd>
                        </div>
                      </dl>
                    </section>
                  )}
                </>
              )}
            </div>
          )}

          {pestana === "suministradores" && (
            <div
              id="panel-proyecto-suministradores"
              role="tabpanel"
              aria-labelledby="tab-proyecto-suministradores"
            >
              {data.suministradores.length === 0 ? (
                <div className="empty-box" role="status">
                  <p>
                    <b>No constan suministradores asociados a las ediciones de este proyecto.</b>
                  </p>
                </div>
              ) : (
                <section className="tabla-bloque" aria-label="Listado de suministradores">
                  <div className="tabla-wrap">
                    <table className="tabla-datos">
                      <thead>
                        <tr>
                          <th scope="col">Edición</th>
                          <th scope="col">Suministrador</th>
                          <th scope="col">CIF</th>
                          <th scope="col">Anexo asociado</th>
                          <th scope="col">Evidencias</th>
                        </tr>
                      </thead>
                      <tbody>
                        {data.suministradores.map((s) => (
                          <tr key={s.id}>
                            <td>
                              {s.edicion != null ? (
                                <span className="gr-badge info">Ed. {s.edicion}</span>
                              ) : (
                                "—"
                              )}
                            </td>
                            <td>
                              <strong>{s.nombre}</strong>
                            </td>
                            <td>{s.cif ?? "—"}</td>
                            <td>
                              {s.anexoTitulo || s.anexoArchivo ? (
                                <>
                                  <span>{s.anexoTitulo ?? s.anexoArchivo}</span>
                                  {s.anexoTitulo && s.anexoArchivo && (
                                    <span className="tabla-sub">{s.anexoArchivo}</span>
                                  )}
                                </>
                              ) : (
                                "Sin anexo"
                              )}
                            </td>
                            <td>
                              <div className="det-badges">
                                {s.evidenciaUte && (
                                  <span className="gr-badge info">Evidencia UTE</span>
                                )}
                                {s.evidenciaSuministrador && (
                                  <span className="gr-badge ok">Evidencia suministrador</span>
                                )}
                                {!s.evidenciaUte && !s.evidenciaSuministrador && (
                                  <span className="gr-badge neu">Sin evidencia</span>
                                )}
                              </div>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </section>
              )}
            </div>
          )}
        </>
      )}
    </div>
  );
}
