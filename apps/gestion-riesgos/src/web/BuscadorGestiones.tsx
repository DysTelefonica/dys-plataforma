import { useQuery, useQueryClient } from "@tanstack/react-query";
import { type FormEvent, useState } from "react";
import { Link, useSearchParams } from "react-router";
import { type EstadoGestion, estadoGestionSchema, type GestionResumen } from "../shared/gestiones";
import type { Me } from "../shared/me";
import { ErrorApi, eliminarGestion, fetchGestiones, urlExportarGestiones } from "./api";
import { useEscritura } from "./ConfirmarActuar";

const ESTADOS: readonly { valor: EstadoGestion; etiqueta: string }[] = [
  { valor: "todas", etiqueta: "Todas" },
  { valor: "activas", etiqueta: "Activas" },
  { valor: "cerradas", etiqueta: "Cerradas" },
];

export function BuscadorGestiones({ me }: { me: Me }) {
  const queryClient = useQueryClient();
  const [params, setParams] = useSearchParams();
  const qInicial = params.get("q") ?? "";
  const estadoParsed = estadoGestionSchema.safeParse(params.get("estado") ?? "todas");
  const estadoInicial: EstadoGestion = estadoParsed.success ? estadoParsed.data : "todas";

  const [texto, setTexto] = useState(qInicial);
  const [estado, setEstado] = useState<EstadoGestion>(estadoInicial);
  const [pendienteEliminar, setPendienteEliminar] = useState<GestionResumen | null>(null);
  const [avisoExito, setAvisoExito] = useState<string | null>(null);
  const [errorEliminar, setErrorEliminar] = useState<string | null>(null);

  const esCalidad = me.rol !== "tecnico";
  const modoConsulta = me.suplantacion?.modo === "ver";
  const puedeGestionar = esCalidad && !modoConsulta;

  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ["gestiones", qInicial, estadoInicial],
    queryFn: ({ signal }) => fetchGestiones(qInicial, estadoInicial, signal),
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
    const next = new URLSearchParams();
    if (texto.trim()) next.set("q", texto.trim());
    if (estado !== "todas") next.set("estado", estado);
    setParams(next);
  };

  const limpiar = () => {
    setTexto("");
    setEstado("todas");
    setParams({});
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
            href={urlExportarGestiones(qInicial, estadoInicial)}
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

      <form className="filtros-bar" onSubmit={aplicarFiltros} aria-label="Filtrar gestiones">
        <div className="campo grow">
          <label htmlFor="filtro-q">Buscar</label>
          <input
            id="filtro-q"
            type="search"
            value={texto}
            onChange={(e) => setTexto(e.target.value)}
            placeholder="Expediente, proyecto, jurídica, cliente o código documental…"
          />
        </div>
        <div className="campo">
          <label htmlFor="filtro-estado">Estado</label>
          <select
            id="filtro-estado"
            value={estado}
            onChange={(e) => setEstado(e.target.value as EstadoGestion)}
          >
            {ESTADOS.map((op) => (
              <option key={op.valor} value={op.valor}>
                {op.etiqueta}
              </option>
            ))}
          </select>
        </div>
        <div className="filtros-botones">
          <button type="submit" className="btn pri">
            Buscar
          </button>
          {(qInicial || estadoInicial !== "todas") && (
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
            Pruebe a modificar el texto de búsqueda o cambiar el filtro de estado.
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
            <table className="tabla-datos">
              <thead>
                <tr>
                  <th scope="col">Expediente</th>
                  <th scope="col">Proyecto</th>
                  <th scope="col">Jurídica / Cliente</th>
                  <th scope="col">Edición actual</th>
                  <th scope="col">Riesgos activos</th>
                  <th scope="col">Estado</th>
                  <th scope="col">Último cambio</th>
                  {esCalidad && <th scope="col">Acciones</th>}
                </tr>
              </thead>
              <tbody>
                {data.gestiones.map((g) => (
                  <tr key={g.idProyecto}>
                    <td>
                      <Link className="tabla-enlace" to={`/gestiones/${g.idProyecto}/arbol`}>
                        {g.proyecto}
                      </Link>
                    </td>
                    <td>
                      <Link className="tabla-enlace" to={`/gestiones/${g.idProyecto}/arbol`}>
                        {g.nombreProyecto}
                      </Link>
                      {g.codigoDocumento && <span className="tabla-sub">{g.codigoDocumento}</span>}
                    </td>
                    <td>
                      <span>{g.juridica ?? "—"}</span>
                      {g.cliente && <span className="tabla-sub">{g.cliente}</span>}
                    </td>
                    <td>
                      {g.edicionActual != null ? (
                        <span className={`gr-badge ${g.edicionActivaPublicada ? "ok" : "info"}`}>
                          Ed. {g.edicionActual} ·{" "}
                          {g.edicionActivaPublicada ? "Publicada" : "En curso"}
                        </span>
                      ) : (
                        <span className="gr-badge neu">Sin ediciones</span>
                      )}
                    </td>
                    <td className="num">{g.riesgosActivos}</td>
                    <td>
                      <span className={`gr-badge ${g.cerrado ? "neu" : "ok"}`}>
                        {g.cerrado ? "Cerrada" : "Activa"}
                      </span>
                    </td>
                    <td>
                      <span>{g.fechaUltimoCambio ?? "—"}</span>
                      {g.usuarioUltimoCambio && (
                        <span className="tabla-sub">{g.usuarioUltimoCambio}</span>
                      )}
                    </td>
                    {esCalidad && (
                      <td>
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
