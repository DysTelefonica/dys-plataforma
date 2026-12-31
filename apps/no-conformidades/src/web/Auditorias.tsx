import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { Link, Navigate } from "react-router";
import { TIPOS_AUDITORIA } from "../shared/auditorias";
import type { Me } from "../shared/me";
import { EditarAuditoria, EliminarAuditoria } from "./AuditoriaVentanas";
import { ErrorApi, fetchAuditorias } from "./api";
import { Celda } from "./BuscarTabla";
import { fecha } from "./definir-busqueda";
import { PantallaEditable, usePantalla } from "./FichaEditable";
import { HechoAlLlegar, type LoHecho } from "./Hecho";
import { Icon } from "./Icon";
import { useParametros } from "./parametros";
import type { Auditoria } from "./reglas-auditorias";
import { SesionCaducada } from "./SesionCaducada";

/** La ventana abierta: sin auditoría, para crearla. */
type Abierta = { que: "editar"; auditoria?: Auditoria } | { que: "eliminar"; auditoria: Auditoria };

function Fila({
  auditoria: a,
  busqueda,
  abrir,
}: {
  auditoria: Auditoria;
  /** Los filtros, para volver a ellos. */
  busqueda: string;
  abrir: (ventana: Abierta) => void;
}) {
  const documentos = a.documentos.length;
  const suyos = { pathname: `/auditorias/${a.id}/documentos` };
  return (
    <tr>
      <td>
        <b>{a.nombre}</b>
      </td>
      <Celda rotulo="Inicio" valor={fecha(a.inicio)} />
      <Celda rotulo="Fin" valor={fecha(a.fin)} />
      <td data-l="No conformidades">
        <span className="par">
          {a.noConformidades > 0 ? (
            <Link
              to={`/nc-auditoria?auditoria=${a.id}`}
              aria-label={`Ver (${a.noConformidades}) no conformidades de ${a.nombre}`}
            >
              Ver ({a.noConformidades})
            </Link>
          ) : (
            "Ninguna"
          )}
          <Link
            to={`/nueva-nc-auditoria?auditoria=${a.id}`}
            aria-label={`Añadir una no conformidad a ${a.nombre}`}
          >
            Añadir
          </Link>
        </span>
      </td>
      <td data-l="Documentos">
        <span className="par">
          {documentos > 0 ? (
            <Link
              to={suyos}
              state={{ busqueda }}
              aria-label={`Ver (${documentos}) documentos de ${a.nombre}`}
            >
              Ver ({documentos})
            </Link>
          ) : (
            <>
              Ninguno
              <Link
                to={suyos}
                state={{ busqueda }}
                aria-label={`Añadir un documento a ${a.nombre}`}
              >
                Añadir
              </Link>
            </>
          )}
        </span>
      </td>
      <td>
        <span className="acciones">
          <button
            type="button"
            className="btn mini"
            aria-label={`Editar ${a.nombre}`}
            onClick={() => abrir({ que: "editar", auditoria: a })}
          >
            Editar
          </button>
          <button
            type="button"
            className="btn mini rojo"
            aria-label={`Eliminar ${a.nombre}`}
            onClick={() => abrir({ que: "eliminar", auditoria: a })}
          >
            Eliminar
          </button>
        </span>
      </td>
    </tr>
  );
}

/** Con `nueva`, empieza por la ventana de crearla: al cerrarla se sigue en la lista. */
function Contenido({ caducada, nueva }: { caducada: boolean; nueva: boolean }) {
  const { avisar } = usePantalla();
  const [abierta, setAbierta] = useState<Abierta | undefined>(
    nueva ? { que: "editar" } : undefined,
  );
  const [creada, setCreada] = useState<LoHecho>();
  const { params, ultimos, cambiarParams } = useParametros();
  const { data, error, refetch } = useQuery({
    queryKey: ["auditorias", params.toString()],
    queryFn: ({ signal }) => fetchAuditorias(params, signal),
    // Al cambiar un filtro, la lista anterior sigue a la vista hasta que llega la nueva.
    placeholderData: (anterior) => anterior,
  });
  const { estado, texto } = error instanceof ErrorApi ? error : {};
  const cerrar = () => setAbierta(undefined);
  const elegir = (clave: string, valor: string) => {
    const nuevos = new URLSearchParams(ultimos());
    if (valor) nuevos.set(clave, valor);
    else nuevos.delete(clave);
    cambiarParams(nuevos);
  };
  const filtro = (clave: string, etiqueta: string, vacio: string, valores: string[]) => (
    <div className="cp">
      <label htmlFor={`f-${clave}`}>{etiqueta}</label>
      <select
        id={`f-${clave}`}
        value={params.get(clave) ?? ""}
        onChange={(e) => elegir(clave, e.target.value)}
      >
        <option value="">{vacio}</option>
        {valores.map((v) => (
          <option key={v}>{v}</option>
        ))}
      </select>
    </div>
  );
  return (
    <>
      <div className="ph">
        <h1>Auditorías</h1>
        <div className="acciones">
          <button type="button" className="btn pri" onClick={() => setAbierta({ que: "editar" })}>
            <Icon nombre="plus" />
            Nueva auditoría
          </button>
        </div>
      </div>
      {caducada || estado === 401 ? (
        <SesionCaducada />
      ) : estado === 400 ? (
        <p className="note amb" role="alert">
          La dirección no es válida. <Link to="/auditorias">Ver todas las auditorías</Link>
        </p>
      ) : (
        error && (
          <p className="note red" role="alert">
            <b>{estado === 503 && texto ? texto : "No se han podido cargar las auditorías."}</b>{" "}
            <button type="button" className="btn" onClick={() => void refetch()}>
              Reintentar
            </button>
          </p>
        )
      )}
      {data && (
        <section className="card filtros dos" aria-label="Filtros">
          {filtro("anio", "Año", "Todos", data.anios.map(String))}
          {filtro("tipo", "Tipo", "Todas", [...TIPOS_AUDITORIA])}
        </section>
      )}
      <p className="cuenta" role="status">
        {data ? (
          <b>
            {data.items.length} {data.items.length === 1 ? "auditoría" : "auditorías"}
          </b>
        ) : (
          !error && !caducada && "Cargando…"
        )}
      </p>
      {data && (
        <section className="card resultados" aria-label="Resultados">
          {data.items.length > 0 ? (
            <table className="tabla">
              <thead>
                <tr>
                  {["Auditoría", "Inicio", "Fin", "No conformidades", "Documentos"].map((c) => (
                    <th key={c} scope="col">
                      {c}
                    </th>
                  ))}
                  <th scope="col">
                    <span className="sr">Cambiar</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {data.items.map((a) => (
                  <Fila key={a.id} auditoria={a} busqueda={params.toString()} abrir={setAbierta} />
                ))}
              </tbody>
            </table>
          ) : params.size === 0 ? (
            <div className="vacio">
              <h2>Todavía no hay ninguna auditoría</h2>
              <p>Empiece con «Nueva auditoría».</p>
            </div>
          ) : (
            <div className="vacio">
              <h2>Ninguna auditoría cumple esos filtros</h2>
              <button
                type="button"
                className="btn pri"
                onClick={() => cambiarParams(new URLSearchParams())}
              >
                Quitar los filtros
              </button>
            </div>
          )}
        </section>
      )}
      {abierta?.que === "editar" && (
        <EditarAuditoria
          auditoria={abierta.auditoria}
          cerrar={cerrar}
          alTerminar={(hecho) => {
            // Con un filtro, la recién grabada podría no verse.
            if (nueva) setCreada(hecho);
            else {
              avisar(hecho);
              if (params.size > 0) cambiarParams(new URLSearchParams());
            }
          }}
        />
      )}
      {abierta?.que === "eliminar" && (
        <EliminarAuditoria auditoria={abierta.auditoria} cerrar={cerrar} alTerminar={avisar} />
      )}
      {nueva && !abierta && <Navigate to="/auditorias" replace state={creada} />}
    </>
  );
}

/** «Buscar auditorías». El año y el tipo van en la dirección. */
export const Auditorias = ({
  me,
  caducada,
  nueva = false,
}: {
  me: Me;
  caducada: boolean;
  nueva?: boolean;
}) => (
  <>
    {!nueva && <HechoAlLlegar />}
    <PantallaEditable me={me}>
      <Contenido caducada={caducada} nueva={nueva} />
    </PantallaEditable>
  </>
);
