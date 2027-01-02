import { useQuery, useQueryClient } from "@tanstack/react-query";
import { type FormEvent, useState } from "react";
import { Link, useSearchParams } from "react-router";
import type { EstadoGestion, FiltrosGestiones, GestionResumen } from "../shared/gestiones";
import type { Me } from "../shared/me";
import {
  ErrorApi,
  eliminarGestion,
  fetchGestiones,
  fetchOpcionesFiltro,
  urlExportarGestiones,
} from "./api";
import { useEscritura } from "./ConfirmarActuar";
import { escribirFiltros, leerFiltros } from "./filtros-gestiones";
import { Pendientes } from "./pendientes/Pendientes";

const ESTADOS: readonly { valor: EstadoGestion; etiqueta: string }[] = [
  { valor: "todas", etiqueta: "Todas" },
  { valor: "activas", etiqueta: "Activas" },
  { valor: "cerradas", etiqueta: "Cerradas" },
];

const SIN_FILTROS: FiltrosGestiones = { q: "", estado: "todas", responsable: "", calidad: "" };

function FiltroPersona({
  id,
  etiqueta,
  valor,
  nombres = [],
  onCambio,
}: {
  id: string;
  etiqueta: string;
  valor: string;
  nombres?: readonly string[];
  onCambio: (nombre: string) => void;
}) {
  return (
    <div className="campo">
      <label htmlFor={id}>{etiqueta}</label>
      <select id={id} value={valor} onChange={(e) => onCambio(e.target.value)}>
        <option value="">Todos</option>
        {/* The applied name may have no project, or its list may not have loaded. */}
        {valor && !nombres.includes(valor) && <option value={valor}>{valor}</option>}
        {nombres.map((n) => (
          <option key={n} value={n}>
            {n}
          </option>
        ))}
      </select>
    </div>
  );
}

export function BuscadorGestiones({ me }: { me: Me }) {
  const queryClient = useQueryClient();
  const [params, setParams] = useSearchParams();
  const aplicados = leerFiltros(params, me);
  const direccion = params.toString();

  const [filtros, setFiltros] = useState(aplicados);
  const [direccionLeida, setDireccionLeida] = useState(direccion);
  // Back, forward and the menu link change the URL without remounting the form.
  if (direccion !== direccionLeida) {
    setDireccionLeida(direccion);
    setFiltros(aplicados);
  }
  const [pendienteEliminar, setPendienteEliminar] = useState<GestionResumen | null>(null);
  const [avisoExito, setAvisoExito] = useState<string | null>(null);
  const [errorEliminar, setErrorEliminar] = useState<string | null>(null);

  const esCalidad = me.rol !== "tecnico";
  const modoConsulta = me.suplantacion?.modo === "ver";
  const puedeGestionar = esCalidad && !modoConsulta;

  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ["gestiones", aplicados],
    queryFn: ({ signal }) => fetchGestiones(aplicados, signal),
  });

  const { data: opciones } = useQuery({
    queryKey: ["gestiones", "opciones-filtro"],
    queryFn: ({ signal }) => fetchOpcionesFiltro(signal),
  });

  const mutacionEliminar = useEscritura({
    mutationFn: (idProyecto: number) => eliminarGestion(idProyecto),
    onSuccess: (_res, idProyecto) => {
      const nombre = pendienteEliminar?.nombreProyecto ?? `Proyecto ${idProyecto}`;
      setPendienteEliminar(null);
      setErrorEliminar(null);
      setAvisoExito(`Gestión de riesgo «${nombre}» eliminada correctamente.`);
      void queryClient.invalidateQueries({ queryKey: ["gestiones"] });
    },
    onError: (err) => {
      setErrorEliminar(
        err instanceof ErrorApi && err.texto
          ? err.texto
          : "No se ha podido eliminar la gestión de riesgo.",
      );
    },
  });

  const aplicarFiltros = (e: FormEvent) => {
    e.preventDefault();
    setParams(escribirFiltros({ ...filtros, q: filtros.q.trim() }, me));
  };

  const limpiar = () => {
    setFiltros(SIN_FILTROS);
    setParams(escribirFiltros(SIN_FILTROS, me));
  };

  const mensajeError =
    error instanceof ErrorApi && error.texto
      ? error.texto
      : "No se han podido cargar las gestiones de riesgo.";

  return (
    <div className="gestiones-page">
      <header className="page-head">
        <div>
          <h1>Gestiones de riesgo</h1>
          <p className="sub">
            Consulte las gestiones de riesgo disponibles para su perfil y acceda a su árbol de
            riesgos por edición.
          </p>
        </div>
        <div className="page-actions">
          {puedeGestionar && (
            <Link className="btn pri" to="/gestiones/nueva">
              Nueva gestión
            </Link>
          )}
          <a
            className="btn"
            href={urlExportarGestiones(aplicados)}
            download="gestiones-riesgo.xlsx"
          >
            Exportar Excel
          </a>
        </div>
      </header>

      {esCalidad && modoConsulta && (
        <p className="note amb" role="status">
          En modo «Ver como» solo se permite consultar; las acciones de alta, edición y eliminación
          están deshabilitadas.
        </p>
      )}

      {avisoExito && (
        <p className="note ok" role="status">
          {avisoExito}
        </p>
      )}

      {errorEliminar && (
        <p className="note red" role="alert">
          <b>{errorEliminar}</b>
        </p>
      )}

      {pendienteEliminar && puedeGestionar && (
        <section
          className="confirm-box"
          role="alertdialog"
          aria-label="Confirmar eliminación de gestión de riesgo"
        >
          <p>
            <b>
              ¿Desea eliminar la gestión de riesgo «{pendienteEliminar.proyecto} —{" "}
              {pendienteEliminar.nombreProyecto}»?
            </b>
          </p>
          <p>
            Esta acción eliminará de forma permanente el proyecto y todas sus ediciones, riesgos,
            planes, acciones y riesgos de oferta asociados.
          </p>
          <div className="form-actions">
            <button
              type="button"
              className="btn dng"
              disabled={mutacionEliminar.isPending}
              onClick={() => mutacionEliminar.mutate(pendienteEliminar.idProyecto)}
            >
              {mutacionEliminar.isPending ? "Eliminando…" : "Confirmar eliminación"}
            </button>
            <button
              type="button"
              className="btn"
              disabled={mutacionEliminar.isPending}
              onClick={() => {
                setPendienteEliminar(null);
                setErrorEliminar(null);
              }}
            >
              Cancelar
            </button>
          </div>
        </section>
      )}

      <Pendientes etiqueta="Pendiente sobre una gestión" lugar="gestiones" rol={me.rol} />

      <form className="filtros-bar" onSubmit={aplicarFiltros} aria-label="Filtrar gestiones">
        <div className="campo grow">
          <label htmlFor="filtro-q">Buscar</label>
          <input
            id="filtro-q"
            type="search"
            value={filtros.q}
            onChange={(e) => setFiltros({ ...filtros, q: e.target.value })}
            placeholder="Expediente, proyecto, jurídica, cliente o código documental…"
          />
        </div>
        <div className="campo">
          <label htmlFor="filtro-estado">Estado</label>
          <select
            id="filtro-estado"
            value={filtros.estado}
            onChange={(e) => setFiltros({ ...filtros, estado: e.target.value as EstadoGestion })}
          >
            {ESTADOS.map((op) => (
              <option key={op.valor} value={op.valor}>
                {op.etiqueta}
              </option>
            ))}
          </select>
        </div>
        <FiltroPersona
          id="filtro-responsable"
          etiqueta="Responsable del expediente"
          valor={filtros.responsable}
          nombres={opciones?.responsables}
          onCambio={(responsable) => setFiltros({ ...filtros, responsable })}
        />
        <FiltroPersona
          id="filtro-calidad"
          etiqueta="Responsable de Calidad"
          valor={filtros.calidad}
          nombres={opciones?.calidad}
          onCambio={(calidad) => setFiltros({ ...filtros, calidad })}
        />
        <div className="filtros-botones">
          <button type="submit" className="btn pri">
            Buscar
          </button>
          {(aplicados.q ||
            aplicados.estado !== "todas" ||
            aplicados.responsable ||
            aplicados.calidad) && (
            <button type="button" className="btn" onClick={limpiar}>
              Limpiar
            </button>
          )}
        </div>
      </form>

      {isLoading ? (
        <p role="status">Cargando gestiones de riesgo…</p>
      ) : error ? (
        <div className="note red" role="alert">
          <b>{mensajeError}</b>{" "}
          <button type="button" className="btn" onClick={() => void refetch()}>
            Reintentar
          </button>
        </div>
      ) : !data || data.gestiones.length === 0 ? (
        <div className="empty-box" role="status">
          <p>
            <b>No se han encontrado gestiones de riesgo con los criterios indicados.</b>
          </p>
          <p className="sub">
            Pruebe a modificar el texto de búsqueda, cambiar los filtros o pulsar «Limpiar» para ver
            todas las gestiones disponibles para su perfil.
          </p>
        </div>
      ) : (
        <section className="tabla-bloque" aria-label="Resultados de gestiones de riesgo">
          <p className="sub" role="status">
            {data.total === 1
              ? "1 gestión de riesgo encontrada."
              : `${data.total} gestiones de riesgo encontradas.`}
          </p>
          <div className="tabla-wrap">
            <table className="tabla-datos tabla-gestiones">
              <thead>
                <tr>
                  <th scope="col">Expediente</th>
                  <th scope="col">Proyecto</th>
                  <th scope="col">Jurídica / Cliente</th>
                  <th scope="col">Edición actual</th>
                  <th scope="col">Riesgos activos</th>
                  <th scope="col">Próxima publicación</th>
                  <th scope="col">Cierre previsto</th>
                  <th scope="col">Fecha de cierre</th>
                  <th scope="col">Responsable de Calidad</th>
                  <th scope="col">Estado</th>
                  <th scope="col">Último cambio</th>
                  {esCalidad && <th scope="col">Acciones</th>}
                </tr>
              </thead>
              <tbody>
                {data.gestiones.map((g) => (
                  <tr key={g.idProyecto}>
                    <td data-etiqueta="Expediente">
                      <Link className="tabla-enlace" to={`/gestiones/${g.idProyecto}/arbol`}>
                        {g.proyecto}
                      </Link>
                    </td>
                    <td data-etiqueta="Proyecto">
                      <Link className="tabla-enlace" to={`/gestiones/${g.idProyecto}/arbol`}>
                        {g.nombreProyecto}
                      </Link>
                      {g.codigoDocumento && <span className="tabla-sub">{g.codigoDocumento}</span>}
                    </td>
                    <td data-etiqueta="Jurídica / Cliente">
                      <span>{g.juridica ?? "—"}</span>
                      {g.cliente && <span className="tabla-sub">{g.cliente}</span>}
                    </td>
                    <td data-etiqueta="Edición actual">
                      {g.edicionActual != null ? (
                        <span className={`gr-badge ${g.edicionActivaPublicada ? "ok" : "info"}`}>
                          Ed. {g.edicionActual} ·{" "}
                          {g.edicionActivaPublicada ? "Publicada" : "En curso"}
                        </span>
                      ) : (
                        <span className="gr-badge neu">Sin ediciones</span>
                      )}
                      {g.ultimaPublicada && (
                        <span className="tabla-sub">
                          {g.edicionActivaPublicada
                            ? `El ${g.ultimaPublicada.fecha}`
                            : `Publicada: Ed. ${g.ultimaPublicada.edicion}, ${g.ultimaPublicada.fecha}`}
                        </span>
                      )}
                    </td>
                    <td className="num" data-etiqueta="Riesgos activos">
                      {g.riesgosActivos}
                    </td>
                    <td className="fecha" data-etiqueta="Próxima publicación">
                      {/* Closed projects have no next publication when listed on their own. */}
                      {(aplicados.estado !== "cerradas" && g.fechaMaxProximaPublicacion) || "—"}
                    </td>
                    <td className="fecha" data-etiqueta="Cierre previsto">
                      {g.fechaPrevistaCierre ?? "—"}
                    </td>
                    <td className="fecha" data-etiqueta="Fecha de cierre">
                      {g.fechaCierre ?? "—"}
                    </td>
                    <td data-etiqueta="Responsable de Calidad">{g.responsableCalidad || "—"}</td>
                    <td data-etiqueta="Estado">
                      <span className={`gr-badge ${g.cerrado ? "neu" : "ok"}`}>
                        {g.cerrado ? "Cerrada" : "Activa"}
                      </span>
                    </td>
                    <td data-etiqueta="Último cambio">
                      <span>{g.fechaUltimoCambio ?? "—"}</span>
                      {g.usuarioUltimoCambio && (
                        <span className="tabla-sub">{g.usuarioUltimoCambio}</span>
                      )}
                    </td>
                    {esCalidad && (
                      <td data-etiqueta="Acciones">
                        <div className="acciones-celda">
                          <Link
                            className="btn tarea-accion"
                            to={`/gestiones/${g.idProyecto}/proyecto`}
                          >
                            {puedeGestionar ? "Editar" : "Consultar"}
                          </Link>
                          {puedeGestionar && (
                            <button
                              type="button"
                              className="btn tarea-accion dng-outline"
                              onClick={() => {
                                setPendienteEliminar(g);
                                setAvisoExito(null);
                                setErrorEliminar(null);
                              }}
                            >
                              Eliminar
                            </button>
                          )}
                        </div>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </div>
  );
}
