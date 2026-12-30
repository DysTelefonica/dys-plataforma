import type { FilaSolicitud, RespuestaSolicitudes, TipoSolicitud } from "../../shared/solicitudes";

type Props = {
  respuesta: RespuestaSolicitudes | undefined;
  cargando: boolean;
  seleccion: number | null;
  onSeleccionar: (id: number) => void;
  onCambiarPagina: (pagina: number) => void;
  onLimpiar: () => void;
};

export function claseTipo(tipo: TipoSolicitud): string {
  return tipo === "PC_SUB" || tipo === "CD_CA_SUB" ? "tag vio" : "tag blu";
}

export function claseEstado(idEstado: number): string {
  if (idEstado === 8) return "tag grn";
  if (idEstado === 9) return "tag red";
  if (idEstado === 3 || idEstado === 7) return "tag blu";
  return "tag amb";
}

const n = (valor: number) => valor.toLocaleString("es-ES");

/** Result list of the master-detail browser; each row opens the read-only preview pane. */
export function ListaSolicitudes({
  respuesta,
  cargando,
  seleccion,
  onSeleccionar,
  onCambiarPagina,
  onLimpiar,
}: Props) {
  const filas = respuesta?.filas ?? [];
  const total = respuesta?.total ?? 0;
  const pagina = respuesta?.pagina ?? 1;
  const porPagina = respuesta?.porPagina ?? 10;
  const paginas = Math.max(1, Math.ceil(total / porPagina));

  return (
    <section className="sol-lista" aria-label="Resultados de solicitudes">
      <div className="sol-lista-cabecera">
        <p className="sol-cuenta-resultados" role="status">
          {cargando
            ? "Actualizando resultados…"
            : `${n(total)} ${total === 1 ? "solicitud" : "solicitudes"} · Seleccione una fila para ver su vista previa`}
        </p>
      </div>

      {filas.length === 0 && !cargando ? (
        <div className="sol-vacio">
          <p>
            <b>No hay solicitudes que coincidan con estos filtros.</b>
          </p>
          <p className="intro">
            Pruebe a ampliar la bandeja de trabajo, desmarcar tipos o limpiar la búsqueda.
          </p>
          <button type="button" className="btn" onClick={onLimpiar}>
            Limpiar filtros
          </button>
        </div>
      ) : (
        <ul className="sol-items">
          {filas.map((fila: FilaSolicitud) => (
            <li key={fila.id}>
              <button
                type="button"
                className="sol-item"
                aria-pressed={seleccion === fila.id}
                onClick={() => onSeleccionar(fila.id)}
              >
                <span className="sol-item-top">
                  <span className="sol-item-codigo num">{fila.codigo}</span>
                  <span className={claseEstado(fila.idEstado)}>
                    {fila.idEstado} · {fila.estadoNombre}
                  </span>
                </span>
                <span className="sol-item-asunto">
                  {fila.titulo ?? "Sin asunto registrado en la ficha"}
                </span>
                <span className="sol-item-meta">
                  <span>
                    <span className={claseTipo(fila.tipo)}>{fila.tipo}</span>{" "}
                    {fila.codExpediente ?? "Expediente sin código"}
                    {fila.nemotecnico ? ` · ${fila.nemotecnico}` : ""}
                  </span>
                  <span className="num">
                    {fila.dias === null
                      ? "Sin fecha"
                      : `${fila.dias} ${fila.dias === 1 ? "día" : "días"} en estado`}
                  </span>
                </span>
                <span className="sol-item-meta">
                  <span>
                    Suministrador: {fila.suministrador ?? "N/A"} · Resp. técnico:{" "}
                    {fila.responsableTecnico ?? "N/A"}
                  </span>
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}

      <nav className="sol-paginacion" aria-label="Paginación de solicitudes">
        <button
          type="button"
          className="btn sol-btn-compacto"
          onClick={() => onCambiarPagina(pagina - 1)}
          disabled={pagina <= 1}
        >
          Anterior
        </button>
        <span className="num">
          Página {pagina} de {paginas}
        </span>
        <button
          type="button"
          className="btn sol-btn-compacto"
          onClick={() => onCambiarPagina(pagina + 1)}
          disabled={pagina >= paginas}
        >
          Siguiente
        </button>
      </nav>
    </section>
  );
}
