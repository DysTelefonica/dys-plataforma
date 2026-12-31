import { useMutation, useQuery } from "@tanstack/react-query";
import { useState } from "react";
import type { Me } from "../shared/auth";
import { ETIQUETA_DECISION, ETIQUETA_MARCA, sePregunto } from "../shared/catalogo";
import { exportarResultadosCatalogo, fetchCatalogo, fetchResultadosCatalogo } from "./api";
import { TextoPreguntado } from "./Catalogo";
import { filtrarResultados, hayDiscrepancia } from "./catalogo-filtros";
import { Icon } from "./Icon";
import { SinAcceso } from "./SinAcceso";

const n = (x: number) => x.toLocaleString("es-ES");

function Resultados() {
  const resultados = useQuery({
    queryKey: ["catalogo-resultados"],
    queryFn: fetchResultadosCatalogo,
  });
  const catalogo = useQuery({
    queryKey: ["catalogo-contenido"],
    queryFn: fetchCatalogo,
    staleTime: 300_000,
  });
  const [area, setArea] = useState("");
  const [soloDiscrepancias, setSoloDiscrepancias] = useState(false);

  const exportar = useMutation({
    mutationFn: exportarResultadosCatalogo,
    onSuccess: ({ blob, nombre }) => {
      const url = URL.createObjectURL(blob);
      const enlace = document.createElement("a");
      enlace.href = url;
      enlace.download = nombre;
      enlace.click();
      URL.revokeObjectURL(url);
    },
  });

  const datos = resultados.data;
  const funciones = catalogo.data?.funciones ?? [];
  const filas =
    datos && catalogo.data
      ? filtrarResultados(funciones, datos.funciones, { area, soloDiscrepancias })
      : [];
  // No tienen resultado que enseñar: van al final, sin recuentos, y no pueden discrepar.
  const posteriores = soloDiscrepancias
    ? []
    : funciones.filter((f) => !sePregunto(f) && (!area || f.area === area));
  const terminadas = datos?.personas.filter((p) => p.terminado).length ?? 0;

  return (
    <>
      <div className="ph">
        <div>
          <p className="eyebrow">Administración · Catálogo de funciones</p>
          <h1>Resultados del catálogo</h1>
          <p className="ph-sub" aria-live="polite">
            {datos
              ? `Versión ${datos.version} · ${terminadas} de ${datos.personas.length} personas han terminado`
              : "Cargando…"}
          </p>
        </div>
        <button
          type="button"
          className="btn"
          disabled={exportar.isPending || !datos}
          onClick={() => exportar.mutate()}
        >
          <Icon nombre="download" />
          {exportar.isPending ? "Exportando…" : "Exportar a Excel"}
        </button>
      </div>
      {exportar.isError && (
        <p className="note red" role="alert">
          {exportar.error.message}
        </p>
      )}
      {(resultados.isError || catalogo.isError) && (
        <p className="degbox" role="alert">
          <Icon nombre="alert" />
          <span>No se han podido cargar los resultados.</span>
        </p>
      )}

      {datos && (
        <section className="card panel ct-res" aria-label="Progreso por persona">
          <h2>Progreso por persona</h2>
          <div className="tblw">
            <table className="tbl">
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
                    <td className="num" data-l="Respondidas">
                      {p.respondidas} de {datos.totalFunciones}
                    </td>
                    <td data-l="Estado">
                      {p.terminado ? (
                        <span className="badge b-grn">
                          <Icon nombre="check" /> Ha terminado
                        </span>
                      ) : (
                        <span className="badge b-gry">
                          {p.respondidas ? "En curso" : "Sin empezar"}
                        </span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {datos && catalogo.data && (
        <section className="card panel ct-res" aria-label="Resultados por función">
          <h2>Resultados por función</h2>
          <div className="ct-filtros">
            <div className="fld">
              <label htmlFor="cr-area">Área</label>
              <select id="cr-area" value={area} onChange={(e) => setArea(e.target.value)}>
                <option value="">Todas las áreas</option>
                {catalogo.data.areas.map((a) => (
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
          <div className="tblw">
            <table className="tbl">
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
                      {funcion.marca && (
                        <span className="badge b-blu">{ETIQUETA_MARCA[funcion.marca]}</span>
                      )}
                      {hayDiscrepancia(resultado) && <span className="badge b-amb">Discrepan</span>}
                      <TextoPreguntado funcion={funcion} />
                    </th>
                    <td className="num" data-l="Se queda">
                      {resultado.queda}
                    </td>
                    <td className="num" data-l="Se depreca">
                      {resultado.depreca}
                    </td>
                    <td className="num" data-l="No lo sé">
                      {resultado.nose}
                    </td>
                    <td className="num" data-l="Sin respuesta">
                      {resultado.sinRespuesta}
                    </td>
                    <td className="ct-com" data-l="Comentarios">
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
                {posteriores.map((f) => (
                  <tr key={f.id}>
                    <th scope="row" className="ct-nombre">
                      <span className="ct-id">{f.id}</span> {f.nombre}
                      <span className="badge b-blu">{ETIQUETA_MARCA.posterior}</span>
                    </th>
                    <td colSpan={5} data-l="Respuestas">
                      No se preguntó
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </>
  );
}

export function CatalogoResultados({ me }: { me: Me }) {
  return me.esAdmin ? <Resultados /> : <SinAcceso />;
}
