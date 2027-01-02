import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { Link, useSearchParams } from "react-router";
import type { Me } from "../shared/me";
import {
  type AlcanceTareas,
  alcanceTareasSchema,
  type CategoriaTarea,
  type ClaveCategoriaTarea,
} from "../shared/tareas";
import { ErrorApi, fetchTareas } from "./api";
import { Pendientes } from "./pendientes/Pendientes";

function textoPendientes(total: number): string {
  return total === 1 ? "1 tarea pendiente" : `${total} tareas pendientes`;
}

function SeccionCategoria({
  categoria,
  mostrarResponsable,
  rol,
}: {
  rol: Me["rol"];
  categoria: CategoriaTarea;
  mostrarResponsable: boolean;
}) {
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

      <Pendientes
        etiqueta={`Pendiente en ${categoria.titulo}`}
        lugar="categoria"
        rol={rol}
        categoria={categoria.clave}
      />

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
                    <Link className="btn tarea-accion" to={el.rutaDestino}>
                      {el.tipoDestino === "ficha" ? "Abrir ficha" : "Abrir árbol"}
                    </Link>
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
  const esCalidadOAdmin = me.rol === "calidad" || me.rol === "administrador";
  const alcanceDefecto: AlcanceTareas = me.rol === "administrador" ? "todas" : "mias";
  const [params, setParams] = useSearchParams();
  const alcanceParsed = alcanceTareasSchema.safeParse(params.get("alcance"));
  const alcance: AlcanceTareas =
    esCalidadOAdmin && alcanceParsed.success ? alcanceParsed.data : alcanceDefecto;

  const [categoriaActiva, setCategoriaActiva] = useState<ClaveCategoriaTarea | "todas">("todas");

  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ["tareas", me.rol, esCalidadOAdmin ? alcance : "mias"],
    queryFn: ({ signal }) => fetchTareas(esCalidadOAdmin ? alcance : undefined, signal),
  });

  const cambiarAlcance = (nuevo: AlcanceTareas) => {
    setCategoriaActiva("todas");
    const next = new URLSearchParams(params);
    if (nuevo === alcanceDefecto) next.delete("alcance");
    else next.set("alcance", nuevo);
    setParams(next);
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

      <Pendientes etiqueta="Pendiente en las tareas" lugar="tareas" rol={me.rol} />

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
                  rol={me.rol}
                  mostrarResponsable={esCalidadOAdmin && alcance === "todas"}
                />
              ))}
            </div>
          )}
        </>
      )}
    </div>
  );
}
