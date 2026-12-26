import { useQuery } from "@tanstack/react-query";
import { Link, useSearchParams } from "react-router";
import { TIPOS_AUDITORIA } from "../shared/auditorias";
import { ErrorApi, fetchAuditorias } from "./api";
import { Celda } from "./BuscarTabla";
import { fecha } from "./definir-busqueda";
import { Proximamente } from "./Proximamente";
import { SesionCaducada } from "./SesionCaducada";

/** «Buscar auditorías». El año y el tipo van en la dirección. */
export function Auditorias({ caducada }: { caducada: boolean }) {
  const [params, setParams] = useSearchParams();
  const { data, error, refetch } = useQuery({
    queryKey: ["auditorias", params.toString()],
    queryFn: ({ signal }) => fetchAuditorias(params, signal),
    // Al cambiar un filtro, la lista anterior sigue a la vista hasta que llega la nueva.
    placeholderData: (anterior) => anterior,
  });
  const { estado, texto } = error instanceof ErrorApi ? error : {};
  const elegir = (clave: string, valor: string) =>
    setParams((actual) => {
      const nuevos = new URLSearchParams(actual);
      if (valor) nuevos.set(clave, valor);
      else nuevos.delete(clave);
      return nuevos;
    });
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
          <Proximamente texto="Nueva auditoría" icono="plus" />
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
                  {["Auditoría", "Tipo", "Inicio", "Fin", "No conformidades", "Documentos"].map(
                    (c) => (
                      <th key={c} scope="col">
                        {c}
                      </th>
                    ),
                  )}
                </tr>
              </thead>
              <tbody>
                {data.items.map((a) => (
                  <tr key={a.id}>
                    <td>
                      <b>{a.nombre}</b>
                    </td>
                    <Celda rotulo="Tipo" valor={a.tipo} />
                    <Celda rotulo="Inicio" valor={fecha(a.inicio)} />
                    <Celda rotulo="Fin" valor={fecha(a.fin)} />
                    <td data-l="No conformidades">
                      {a.noConformidades > 0 ? (
                        <Link
                          to={`/nc-auditoria?auditoria=${a.id}`}
                          aria-label={`Ver las ${a.noConformidades} de ${a.nombre}`}
                        >
                          Ver las {a.noConformidades}
                        </Link>
                      ) : (
                        "Ninguna"
                      )}
                    </td>
                    <Celda rotulo="Documentos" valor={String(a.documentos)} />
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <div className="vacio">
              <h2>Ninguna auditoría cumple esos filtros</h2>
              <button type="button" className="btn pri" onClick={() => setParams({})}>
                Quitar los filtros
              </button>
            </div>
          )}
        </section>
      )}
    </>
  );
}
