import { useQuery } from "@tanstack/react-query";
import { Link, useParams, useSearchParams } from "react-router";
import { type AmbitoAnexo, type AmbitoAnexoItem, ambitoAnexoSchema } from "../shared/biblioteca";
import { ErrorApi, fetchAnexosGestion } from "./api";
import { Pendientes } from "./pendientes/Pendientes";

const AMBITOS: readonly { valor: AmbitoAnexo; etiqueta: string }[] = [
  { valor: "todos", etiqueta: "Todos los ámbitos" },
  { valor: "proyecto", etiqueta: "Proyecto" },
  { valor: "edicion", etiqueta: "Edición" },
  { valor: "riesgo", etiqueta: "Riesgo" },
  { valor: "accion", etiqueta: "Acción" },
];

const ETIQUETA_AMBITO: Record<AmbitoAnexoItem, string> = {
  proyecto: "Proyecto",
  edicion: "Edición",
  riesgo: "Riesgo",
  accion: "Acción",
};

function leerEnteroPositivo(valor: string | null): number | undefined {
  if (!valor) return undefined;
  const n = Number(valor);
  return Number.isInteger(n) && n > 0 ? n : undefined;
}

export function AnexosGestion() {
  const { id } = useParams();
  const [params, setParams] = useSearchParams();
  const idProyecto = Number(id);
  const valido = Number.isInteger(idProyecto) && idProyecto > 0;

  const edicionId = leerEnteroPositivo(params.get("edicionId"));
  const riesgoId = leerEnteroPositivo(params.get("riesgoId"));
  const ambitoParsed = ambitoAnexoSchema.safeParse(params.get("ambito") ?? "todos");
  const ambito: AmbitoAnexo = ambitoParsed.success ? ambitoParsed.data : "todos";

  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ["anexos-gestion", idProyecto, edicionId ?? null, riesgoId ?? null, ambito],
    queryFn: ({ signal }) =>
      fetchAnexosGestion(idProyecto, { edicionId, riesgoId, ambito }, signal),
    enabled: valido,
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

  const cambiarAmbito = (nuevo: AmbitoAnexo) => {
    const next = new URLSearchParams(params);
    if (nuevo === "todos") next.delete("ambito");
    else next.set("ambito", nuevo);
    setParams(next);
  };

  const limpiarFiltroNodo = () => {
    const next = new URLSearchParams(params);
    next.delete("edicionId");
    next.delete("riesgoId");
    setParams(next);
  };

  const mensajeError =
    error instanceof ErrorApi && error.texto
      ? error.texto
      : "No se han podido cargar los anexos de la gestión de riesgo.";
  const estadoError = error instanceof ErrorApi ? error.estado : undefined;

  return (
    <div className="gestiones-page">
      <header className="page-head">
        <div>
          <nav className="crumb" aria-label="Ruta de navegación">
            <Link to="/gestiones">Gestiones de riesgo</Link>
            <span aria-hidden="true">›</span>
            <Link to={`/gestiones/${idProyecto}/arbol`}>
              {data?.proyecto.proyecto ?? `Proyecto ${idProyecto}`}
            </Link>
            <span aria-hidden="true">›</span>
            <span className="cur">Anexos</span>
          </nav>
          <h1>Anexos de la gestión de riesgo</h1>
          <p className="sub">
            {data
              ? `${data.proyecto.proyecto} — ${data.proyecto.nombreProyecto} · Consulta en solo lectura.`
              : "Relación de anexos y evidencias asociadas al proyecto, sus ediciones, riesgos y acciones."}
          </p>
        </div>
        <div className="page-actions">
          <Link className="btn" to={`/gestiones/${idProyecto}/arbol`}>
            Volver al árbol
          </Link>
          <Link className="btn" to={`/gestiones/${idProyecto}/cambios`}>
            Control de cambios
          </Link>
        </div>
      </header>

      <Pendientes etiqueta="Pendiente en los anexos" lugar="anexos" />

      <section className="filtros-bar" aria-label="Filtrar anexos">
        <div className="campo">
          <label htmlFor="filtro-ambito">Ámbito</label>
          <select
            id="filtro-ambito"
            value={ambito}
            onChange={(e) => cambiarAmbito(e.target.value as AmbitoAnexo)}
          >
            {AMBITOS.map((op) => (
              <option key={op.valor} value={op.valor}>
                {op.etiqueta}
              </option>
            ))}
          </select>
        </div>
        {(edicionId != null || riesgoId != null) && (
          <div className="filtros-botones">
            <span className="gr-badge info">
              Filtrado por nodo
              {edicionId != null ? ` · Ed. ID ${edicionId}` : ""}
              {riesgoId != null ? ` · Riesgo ID ${riesgoId}` : ""}
            </span>
            <button type="button" className="btn" onClick={limpiarFiltroNodo}>
              Ver todos los anexos del proyecto
            </button>
          </div>
        )}
      </section>

      {isLoading ? (
        <p role="status">Cargando anexos…</p>
      ) : error ? (
        <div className={`note ${estadoError === 403 ? "amb" : "red"}`} role="alert">
          <b>{mensajeError}</b>{" "}
          {estadoError !== 403 && estadoError !== 404 && (
            <button type="button" className="btn" onClick={() => void refetch()}>
              Reintentar
            </button>
          )}
        </div>
      ) : !data || data.anexos.length === 0 ? (
        <div className="empty-box" role="status">
          <p>
            <b>No constan anexos para los criterios seleccionados.</b>
          </p>
          <p className="sub">
            Pruebe a seleccionar «Todos los ámbitos» o quitar el filtro de nodo si está activo.
          </p>
        </div>
      ) : (
        <section className="tabla-bloque" aria-label="Listado de anexos">
          <p className="sub" role="status">
            {data.total === 1 ? "1 anexo encontrado." : `${data.total} anexos encontrados.`}
          </p>
          <div className="tabla-wrap">
            <table className="tabla-datos">
              <thead>
                <tr>
                  <th scope="col">Fecha</th>
                  <th scope="col">Título</th>
                  <th scope="col">Archivo</th>
                  <th scope="col">Ámbito</th>
                  <th scope="col">Referencia</th>
                  <th scope="col">Evidencias</th>
                </tr>
              </thead>
              <tbody>
                {data.anexos.map((a) => (
                  <tr key={a.idAnexo}>
                    <td>{a.fechaAnexo ?? "—"}</td>
                    <td>{a.titulo}</td>
                    <td>{a.nombreArchivo ?? "—"}</td>
                    <td>
                      <span className="gr-badge neu">{ETIQUETA_AMBITO[a.ambito]}</span>
                    </td>
                    <td>
                      {a.edicion != null ? `Ed. ${a.edicion}` : "Proyecto"}
                      {a.codigoRiesgo && (
                        <>
                          {" · "}
                          {a.idRiesgo != null ? (
                            <Link
                              className="tabla-enlace"
                              to={`/gestiones/${idProyecto}/riesgos/${a.idRiesgo}`}
                            >
                              {a.codigoRiesgo}
                            </Link>
                          ) : (
                            a.codigoRiesgo
                          )}
                        </>
                      )}
                      {a.idAccionMitigacion != null && ` · Acción PM #${a.idAccionMitigacion}`}
                      {a.idAccionContingencia != null && ` · Acción PC #${a.idAccionContingencia}`}
                    </td>
                    <td>
                      <div className="det-badges">
                        {a.evidenciaUte && <span className="gr-badge ok">Evidencia UTE</span>}
                        {a.evidenciaSuministrador && (
                          <span className="gr-badge info">Evidencia suministrador</span>
                        )}
                        {!a.evidenciaUte && !a.evidenciaSuministrador && (
                          <span className="sub">—</span>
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
  );
}
