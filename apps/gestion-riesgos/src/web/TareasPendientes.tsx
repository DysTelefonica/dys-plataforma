import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Link, useSearchParams } from "react-router";
import type { Me } from "../shared/me";
import {
  type AlcanceTareas,
  alcanceTareasSchema,
  type CategoriaTarea,
  type ClaveCategoriaTarea,
  type ElementoTarea,
} from "../shared/tareas";
import { ErrorApi, fetchTareas, visarAceptacionRiesgo, visarRetiradaRiesgo } from "./api";
import { DecisionNcModal } from "./DecisionNcModal";

type TareaVisadoActiva = {
  tipo: "aceptacion" | "retirada";
  elemento: ElementoTarea;
};

function fechaHoyIso(): string {
  const ahora = new Date();
  const y = ahora.getFullYear();
  const m = String(ahora.getMonth() + 1).padStart(2, "0");
  const d = String(ahora.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function textoPendientes(total: number): string {
  return total === 1 ? "1 tarea pendiente" : `${total} tareas pendientes`;
}

function SeccionCategoria({
  categoria,
  mostrarResponsable,
  puedeVisar,
  onAbrirVisado,
  onAbrirDecisionNc,
}: {
  categoria: CategoriaTarea;
  mostrarResponsable: boolean;
  puedeVisar: boolean;
  onAbrirVisado: (tarea: TareaVisadoActiva) => void;
  onAbrirDecisionNc: (elemento: ElementoTarea) => void;
}) {
  const tipoVisado: "aceptacion" | "retirada" | null =
    categoria.clave === "RIESGOSACEPTADOSPORVISAR"
      ? "aceptacion"
      : categoria.clave === "RIESGOSRETIRADOSPORVISAR"
        ? "retirada"
        : null;
  const esMaterializadosPorDecidir = categoria.clave === "RIESGOSMATERIALIZADOSPORDECIDIR";

  return (
    <section
      className="sec-box tarea-bloque"
      aria-labelledby={`cat-${categoria.clave}`}
      data-categoria={categoria.clave}
    >
      <div className="tarea-bloque-head">
        <div>
          <h2 id={`cat-${categoria.clave}`}>{categoria.titulo}</h2>
          <p className="sub">{categoria.explicacion}</p>
        </div>
        <span
          className={`gr-badge ${categoria.total === 0 ? "neu" : categoria.urgente ? "err" : "warn"}`}
        >
          {categoria.total}
        </span>
      </div>

      {categoria.elementos.length === 0 ? (
        <p className="sub">No hay elementos pendientes en esta categoría.</p>
      ) : (
        <div className="tabla-wrap">
          <table className="tabla-datos">
            <thead>
              <tr>
                <th scope="col">Expediente</th>
                <th scope="col">Proyecto</th>
                <th scope="col">Edición / Riesgo</th>
                {mostrarResponsable && <th scope="col">Calidad</th>}
                <th scope="col">Fecha</th>
                <th scope="col">Detalle</th>
                <th scope="col">Acción</th>
              </tr>
            </thead>
            <tbody>
              {categoria.elementos.map((el) => (
                <tr key={el.id}>
                  <td>
                    <Link className="tabla-enlace" to={el.rutaDestino}>
                      {el.proyecto}
                    </Link>
                  </td>
                  <td>{el.nombreProyecto}</td>
                  <td>
                    <span className="gr-badge info">Ed. {el.edicion}</span>
                    {el.codigoRiesgo && (
                      <span className="gr-badge neu tarea-cod">{el.codigoRiesgo}</span>
                    )}
                  </td>
                  {mostrarResponsable && <td>{el.responsableCalidad ?? "—"}</td>}
                  <td>
                    <span>{el.fechaReferencia ?? "—"}</span>
                    {el.diasHastaLimite != null && (
                      <span
                        className={`tabla-sub ${el.diasHastaLimite <= 0 ? "tarea-vencida" : ""}`}
                      >
                        {el.diasHastaLimite < 0
                          ? `Hace ${Math.abs(el.diasHastaLimite)} d`
                          : el.diasHastaLimite === 0
                            ? "Hoy"
                            : `En ${el.diasHastaLimite} d`}
                      </span>
                    )}
                  </td>
                  <td>{el.detalle ?? "—"}</td>
                  <td>
                    <div className="acciones-celda">
                      {puedeVisar && tipoVisado && el.idRiesgo != null && (
                        <button
                          type="button"
                          className="btn pri tarea-accion"
                          onClick={() => onAbrirVisado({ tipo: tipoVisado, elemento: el })}
                        >
                          Visar…
                        </button>
                      )}
                      {puedeVisar && esMaterializadosPorDecidir && el.idRiesgo != null && (
                        <button
                          type="button"
                          className="btn pri tarea-accion"
                          onClick={() => onAbrirDecisionNc(el)}
                        >
                          Decidir NC…
                        </button>
                      )}
                      <Link className="btn tarea-accion" to={el.rutaDestino}>
                        {el.tipoDestino === "ficha" ? "Abrir ficha" : "Abrir árbol"}
                      </Link>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

export function TareasPendientes({ me }: { me: Me }) {
  const queryClient = useQueryClient();
  const esCalidadOAdmin = me.rol === "calidad" || me.rol === "administrador";
  const puedeVisarEnBandeja = esCalidadOAdmin && !me.suplantacion;
  const alcanceDefecto: AlcanceTareas = me.rol === "administrador" ? "todas" : "mias";
  const [params, setParams] = useSearchParams();
  const alcanceParsed = alcanceTareasSchema.safeParse(params.get("alcance"));
  const alcance: AlcanceTareas =
    esCalidadOAdmin && alcanceParsed.success ? alcanceParsed.data : alcanceDefecto;

  const [categoriaActiva, setCategoriaActiva] = useState<ClaveCategoriaTarea | "todas">("todas");
  const [tareaVisado, setTareaVisado] = useState<TareaVisadoActiva | null>(null);
  const [tareaDecisionNc, setTareaDecisionNc] = useState<ElementoTarea | null>(null);
  const [fechaVisado, setFechaVisado] = useState(fechaHoyIso);
  const [mensajeVisado, setMensajeVisado] = useState<string | null>(null);
  const [errorVisado, setErrorVisado] = useState<string | null>(null);

  const hoy = fechaHoyIso();

  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ["tareas", me.rol, esCalidadOAdmin ? alcance : "mias"],
    queryFn: ({ signal }) => fetchTareas(esCalidadOAdmin ? alcance : undefined, signal),
  });

  const mutacionVisar = useMutation({
    mutationFn: (entrada: { tarea: TareaVisadoActiva; accion: "aprobar" | "rechazar" }) => {
      const idRiesgo = entrada.tarea.elemento.idRiesgo;
      if (idRiesgo == null) {
        throw new Error("Falta el identificador del riesgo para visar.");
      }
      if (entrada.tarea.tipo === "aceptacion") {
        return visarAceptacionRiesgo(entrada.tarea.elemento.idProyecto, idRiesgo, {
          accion: entrada.accion,
          fecha: fechaVisado,
        });
      }
      return visarRetiradaRiesgo(entrada.tarea.elemento.idProyecto, idRiesgo, {
        accion: entrada.accion,
        fecha: fechaVisado,
      });
    },
    onSuccess: (res, vars) => {
      const el = vars.tarea.elemento;
      const tipoTxt = vars.tarea.tipo === "aceptacion" ? "Aceptación" : "Retirada";
      const accionTxt = vars.accion === "aprobar" ? "aprobada" : "rechazada";
      const cerradas = res.accionesCerradas ?? 0;
      const detalleCerradas =
        vars.tarea.tipo === "retirada" && vars.accion === "aprobar" && cerradas > 0
          ? ` (${cerradas} ${cerradas === 1 ? "acción cerrada" : "acciones cerradas"})`
          : "";

      setTareaVisado(null);
      setErrorVisado(null);
      setMensajeVisado(
        `${tipoTxt} de ${el.codigoRiesgo ?? "riesgo"} (${el.proyecto}) ${accionTxt} correctamente.${detalleCerradas}`,
      );
      void queryClient.invalidateQueries({ queryKey: ["tareas"] });
      void queryClient.invalidateQueries({ queryKey: ["tareas-resumen"] });
      void queryClient.invalidateQueries({ queryKey: ["arbol-riesgos", el.idProyecto] });
      void queryClient.invalidateQueries({ queryKey: ["gestiones"] });
      if (el.idRiesgo != null) {
        void queryClient.invalidateQueries({
          queryKey: ["ficha-riesgo", el.idProyecto, el.idRiesgo],
        });
      }
    },
    onError: (err) => {
      setErrorVisado(
        err instanceof ErrorApi && err.texto
          ? err.texto
          : "No se ha podido registrar la decisión de visado.",
      );
    },
  });

  const cambiarAlcance = (nuevo: AlcanceTareas) => {
    setCategoriaActiva("todas");
    const next = new URLSearchParams(params);
    if (nuevo === alcanceDefecto) next.delete("alcance");
    else next.set("alcance", nuevo);
    setParams(next);
  };

  const abrirModalVisado = (tarea: TareaVisadoActiva) => {
    setErrorVisado(null);
    setMensajeVisado(null);
    setFechaVisado(fechaHoyIso());
    setTareaVisado(tarea);
  };

  const ejecutarVisado = (accion: "aprobar" | "rechazar") => {
    if (!tareaVisado) return;
    if (!fechaVisado || fechaVisado > hoy) {
      setErrorVisado(`La fecha de visado no puede ser posterior a hoy (${hoy}).`);
      return;
    }
    setErrorVisado(null);
    mutacionVisar.mutate({ tarea: tareaVisado, accion });
  };

  const mensajeError =
    error instanceof ErrorApi && error.texto
      ? error.texto
      : "No se han podido cargar las tareas pendientes.";

  const categoriasVisibles = data
    ? categoriaActiva === "todas"
      ? data.categorias.filter((c) => c.total > 0)
      : data.categorias.filter((c) => c.clave === categoriaActiva)
    : [];

  return (
    <div className="gestiones-page tareas-page">
      <header className="page-head">
        <div>
          <h1>Tareas pendientes</h1>
          <p className="sub">
            {esCalidadOAdmin
              ? "Seguimiento de publicaciones, vencimientos, visados y decisiones pendientes para Calidad."
              : "Ediciones próximas a publicar y elementos rechazados por Calidad en sus proyectos asignados."}
          </p>
        </div>
        {esCalidadOAdmin && (
          <fieldset className="alcance-tabs" aria-label="Ámbito de proyectos">
            <button
              type="button"
              className={`btn${alcance === "mias" ? " pri" : ""}`}
              aria-pressed={alcance === "mias"}
              onClick={() => cambiarAlcance("mias")}
            >
              Mis proyectos
            </button>
            <button
              type="button"
              className={`btn${alcance === "todas" ? " pri" : ""}`}
              aria-pressed={alcance === "todas"}
              onClick={() => cambiarAlcance("todas")}
            >
              Todos los proyectos
            </button>
          </fieldset>
        )}
      </header>

      {mensajeVisado && (
        <p className="note ok" role="status">
          {mensajeVisado}
        </p>
      )}

      {errorVisado && !tareaVisado && (
        <p className="note red" role="alert">
          <b>{errorVisado}</b>
        </p>
      )}

      {tareaVisado && (
        <div
          className="modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-labelledby="modal-visado-titulo"
        >
          <div className="modal-panel">
            <header className="modal-head">
              <div>
                <h2 id="modal-visado-titulo">
                  {tareaVisado.tipo === "aceptacion"
                    ? "Visar aceptación de riesgo"
                    : "Visar retirada de riesgo"}
                </h2>
                <p className="sub">
                  {tareaVisado.elemento.proyecto} — {tareaVisado.elemento.nombreProyecto} · Ed.{" "}
                  {tareaVisado.elemento.edicion} · {tareaVisado.elemento.codigoRiesgo}
                </p>
              </div>
              <button
                type="button"
                className="btn"
                disabled={mutacionVisar.isPending}
                onClick={() => setTareaVisado(null)}
              >
                Cerrar
              </button>
            </header>

            <dl className="kv">
              <div className="kv-item">
                <dt>Fecha de solicitud</dt>
                <dd>{tareaVisado.elemento.fechaReferencia ?? "—"}</dd>
              </div>
              <div className="kv-item">
                <dt>Riesgo</dt>
                <dd>{tareaVisado.elemento.codigoRiesgo ?? "—"}</dd>
              </div>
              <div className="kv-item full">
                <dt>Descripción / detalle</dt>
                <dd>{tareaVisado.elemento.detalle ?? "—"}</dd>
              </div>
            </dl>

            {tareaVisado.tipo === "retirada" && (
              <p className="note amb" role="status">
                Si aprueba la retirada, se cerrarán automáticamente todas las acciones abiertas de
                los planes de mitigación y contingencia de este riesgo con la fecha de visado.
              </p>
            )}

            {errorVisado && (
              <p className="note red" role="alert">
                <b>{errorVisado}</b>
              </p>
            )}

            <div className="campo">
              <label htmlFor="modal-visado-fecha">Fecha de visado *</label>
              <input
                id="modal-visado-fecha"
                type="date"
                max={hoy}
                value={fechaVisado}
                onChange={(e) => setFechaVisado(e.target.value)}
              />
            </div>

            <div className="form-actions">
              <button
                type="button"
                className="btn pri"
                disabled={mutacionVisar.isPending}
                onClick={() => ejecutarVisado("aprobar")}
              >
                {mutacionVisar.isPending ? "Guardando…" : "Aprobar"}
              </button>
              <button
                type="button"
                className="btn dng"
                disabled={mutacionVisar.isPending}
                onClick={() => ejecutarVisado("rechazar")}
              >
                {mutacionVisar.isPending ? "Guardando…" : "Rechazar"}
              </button>
              <button
                type="button"
                className="btn"
                disabled={mutacionVisar.isPending}
                onClick={() => setTareaVisado(null)}
              >
                Cancelar
              </button>
            </div>
          </div>
        </div>
      )}

      {tareaDecisionNc && tareaDecisionNc.idRiesgo != null && (
        <DecisionNcModal
          idProyecto={tareaDecisionNc.idProyecto}
          idRiesgo={tareaDecisionNc.idRiesgo}
          idMatInicial={tareaDecisionNc.idMaterializacion}
          onCerrar={() => setTareaDecisionNc(null)}
          onGuardado={(msg) => {
            setErrorVisado(null);
            setMensajeVisado(msg);
          }}
        />
      )}

      {isLoading ? (
        <p role="status">Cargando tareas pendientes…</p>
      ) : error ? (
        <div className="note red" role="alert">
          <b>{mensajeError}</b>{" "}
          <button type="button" className="btn" onClick={() => void refetch()}>
            Reintentar
          </button>
        </div>
      ) : !data ? null : (
        <>
          <div className="tareas-resumen" role="status">
            <span className={`gr-badge ${data.total === 0 ? "ok" : "info"}`}>
              {textoPendientes(data.total)}
            </span>
            {data.urgentes > 0 && (
              <span className="gr-badge err">
                {data.urgentes === 1 ? "1 urgente" : `${data.urgentes} urgentes`}
              </span>
            )}
            <span className="sub">Referencia: {data.fechaReferencia}</span>
          </div>

          <fieldset className="cat-pills" aria-label="Filtrar por categoría de tarea">
            <button
              type="button"
              className={`cat-pill${categoriaActiva === "todas" ? " activa" : ""}`}
              aria-pressed={categoriaActiva === "todas"}
              onClick={() => setCategoriaActiva("todas")}
            >
              <span>Todas</span>
              <span className="cat-count">{data.total}</span>
            </button>
            {data.categorias.map((c) => (
              <button
                key={c.clave}
                type="button"
                className={`cat-pill${categoriaActiva === c.clave ? " activa" : ""}${
                  c.total > 0 && c.urgente ? " urgente" : ""
                }`}
                aria-pressed={categoriaActiva === c.clave}
                onClick={() => setCategoriaActiva(c.clave)}
              >
                <span>{c.titulo}</span>
                <span className="cat-count">{c.total}</span>
              </button>
            ))}
          </fieldset>

          {data.total === 0 && categoriaActiva === "todas" ? (
            <div className="empty-box" role="status">
              <p>
                <b>No tiene tareas pendientes.</b>
              </p>
              <p className="sub">Todas las ediciones y riesgos dentro de su ámbito están al día.</p>
            </div>
          ) : (
            <div className="tareas-grupos">
              {categoriasVisibles.map((cat) => (
                <SeccionCategoria
                  key={cat.clave}
                  categoria={cat}
                  mostrarResponsable={esCalidadOAdmin && alcance === "todas"}
                  puedeVisar={puedeVisarEnBandeja}
                  onAbrirVisado={abrirModalVisado}
                  onAbrirDecisionNc={(el) => {
                    setErrorVisado(null);
                    setMensajeVisado(null);
                    setTareaDecisionNc(el);
                  }}
                />
              ))}
            </div>
          )}
        </>
      )}
    </div>
  );
}
