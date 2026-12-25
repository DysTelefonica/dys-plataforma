import { useMutation, useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { ETIQUETA_DECISION } from "../shared/catalogo";
import { Cargando, NoCargado } from "./catalogo";
import { filtrarResultados, hayDiscrepancia } from "./catalogo-filtros";
import { rutaCatalogo } from "./catalogo-ruta";
import { api, excelCatalogo } from "./cliente";

const n = (x: number) => x.toLocaleString("es-ES");

/** Lo que ha respondido cada persona; la API solo se lo da al administrador general. */
export function ResultadosCatalogo({ clave }: { clave: string }) {
  const consulta = useQuery({
    queryKey: ["catalogo-resultados", clave],
    queryFn: ({ signal }) => api.resultadosCatalogo(clave, signal),
    staleTime: 0,
  });
  const [area, setArea] = useState("");
  const [soloDiscrepancias, setSoloDiscrepancias] = useState(false);

  const exportar = useMutation({
    mutationFn: () => excelCatalogo(clave),
    onSuccess: ({ libro, nombre }) => {
      const url = URL.createObjectURL(libro);
      const enlace = document.createElement("a");
      enlace.href = url;
      enlace.download = nombre;
      enlace.click();
      URL.revokeObjectURL(url);
    },
  });

  if (consulta.isError) return <NoCargado error={consulta.error} />;
  const datos = consulta.data;
  if (!datos) return <Cargando />;
  const filas = filtrarResultados(datos.funciones, datos.resultados, { area, soloDiscrepancias });
  const terminadas = datos.personas.filter((p) => p.terminado).length;

  return (
    <>
      <div className="ct-cab">
        <p className="eyebrow">Catálogo de funciones · Versión {datos.version}</p>
        <h1>{datos.nombre}: resultados del catálogo</h1>
        <p>
          Han participado {datos.personas.length} personas; {terminadas} han terminado. Solo se
          cuenta a quien ha participado: aquí no aparece quien todavía no ha respondido nada.
        </p>
        <p className="ct-acciones">
          <button
            type="button"
            className="btn"
            disabled={exportar.isPending || datos.personas.length === 0}
            onClick={() => exportar.mutate()}
          >
            {exportar.isPending ? "Exportando…" : "Exportar a Excel"}
          </button>
          <a className="lk" href={rutaCatalogo(clave)}>
            Volver al cuestionario
          </a>
        </p>
      </div>
      {exportar.isError && (
        <p className="note red" role="alert">
          {exportar.error.message}
        </p>
      )}

      {datos.personas.length > 0 && (
        <section className="card ct-res" aria-label="Progreso por persona">
          <h2>Progreso por persona</h2>
          <div className="ct-tabla">
            <table>
              <caption className="sr">Funciones respondidas por cada persona</caption>
              <thead>
                <tr>
                  <th scope="col">Persona</th>
                  <th scope="col">Respondidas</th>
                  <th scope="col">Estado</th>
                </tr>
              </thead>
              <tbody>
                {datos.personas.map((p) => (
                  <tr key={p.id}>
                    <th scope="row">{p.nombre}</th>
                    <td className="num">
                      {p.respondidas} de {datos.funciones.length}
                    </td>
                    <td>
                      {p.terminado ? (
                        <span className="badge b-grn">Ha terminado</span>
                      ) : (
                        <span className="badge b-gry">En curso</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      <section className="card ct-res" aria-label="Resultados por función">
        <h2>Resultados por función</h2>
        <div className="ct-filtros">
          <div className="fld">
            <label htmlFor="cr-area">Área</label>
            <select id="cr-area" value={area} onChange={(e) => setArea(e.target.value)}>
              <option value="">Todas las áreas</option>
              {datos.areas.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.nombre}
                </option>
              ))}
            </select>
          </div>
          <label className="ct-check">
            <input
              type="checkbox"
              checked={soloDiscrepancias}
              onChange={(e) => setSoloDiscrepancias(e.target.checked)}
            />
            Solo con discrepancias (unas personas «se queda» y otras «se depreca»)
          </label>
        </div>
        <p className="ct-dim" role="status" aria-live="polite">
          {n(filas.length)} de {n(datos.funciones.length)} funciones.
        </p>
        <div className="ct-tabla">
          <table>
            <caption className="sr">Respuestas agregadas por función</caption>
            <thead>
              <tr>
                <th scope="col">Función</th>
                <th scope="col">Se queda</th>
                <th scope="col">Se depreca</th>
                <th scope="col">No lo sé</th>
                <th scope="col">Sin respuesta</th>
                <th scope="col">Comentarios</th>
              </tr>
            </thead>
            <tbody>
              {filas.map(({ funcion, resultado }) => (
                <tr key={funcion.id} className={hayDiscrepancia(resultado) ? "flag" : undefined}>
                  <th scope="row" className="ct-nombre">
                    <span className="ct-id">{funcion.id}</span> {funcion.nombre}
                    {hayDiscrepancia(resultado) && <span className="badge b-amb">Discrepan</span>}
                  </th>
                  <td className="num">{resultado.queda}</td>
                  <td className="num">{resultado.depreca}</td>
                  <td className="num">{resultado.nose}</td>
                  <td className="num">{resultado.sinRespuesta}</td>
                  <td className="ct-com">
                    {resultado.comentarios.length > 0 && (
                      <ul className="ct-coms">
                        {resultado.comentarios.map((c) => (
                          <li key={`${c.persona}-${c.texto}`}>
                            <b>{c.persona}</b>
                            {c.decision && ` (${ETIQUETA_DECISION[c.decision]})`}: {c.texto}
                          </li>
                        ))}
                      </ul>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </>
  );
}
