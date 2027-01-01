import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import type { Me } from "../shared/auth";
import {
  type Catalogo as DatosCatalogo,
  ETIQUETA_DECISION,
  ETIQUETA_MARCA,
  type Funcion,
  type Respuesta,
  textoPreguntado,
} from "../shared/catalogo";
import { fetchCatalogo } from "./api";
import {
  type EstadoFiltro,
  filtrarFunciones,
  notaDeUso,
  progreso,
  progresoPorArea,
} from "./catalogo-filtros";
import { Icon } from "./Icon";

/**
 * Dónde se contesta ahora el cuestionario: el catálogo de Expedientes en los servicios comunes, que cuelgan del
 * mismo sitio que esta aplicación. Una dirección relativa y una navegación completa, no la del router de aquí.
 */
export const ENLACE_CATALOGO = "/desarrollo/catalogo/expedientes";

const VACIA: Respuesta = { decision: null, comentario: "" };

/** El texto al que contestó la persona, plegado; nada si la función no ha cambiado desde entonces. */
export function TextoPreguntado({ funcion }: { funcion: Funcion }) {
  const texto = textoPreguntado(funcion);
  if (!texto) return null;
  return (
    <details className="ct-pregunta">
      <summary>
        {funcion.preguntada?.descripcion === funcion.descripcion ? "El nombre" : "La descripción"}{" "}
        ha cambiado desde que se preguntó
      </summary>
      <p>{texto}</p>
    </details>
  );
}

function TarjetaFuncion({ funcion, respuesta }: { funcion: Funcion; respuesta: Respuesta }) {
  const nota = notaDeUso(funcion.uso);
  const d = respuesta.decision;
  return (
    <article className="card ct-fn" id={`u-${funcion.id}`} data-state={d ?? undefined}>
      <header>
        <span className="ct-id">{funcion.id}</span>
        <h3>{funcion.nombre}</h3>
        <span
          className={`badge ${d === "queda" ? "b-grn" : d === "depreca" ? "b-red" : d ? "b-amb" : "b-gry"}`}
        >
          {d ? ETIQUETA_DECISION[d] : "Sin respuesta"}
        </span>
        {funcion.marca && <span className="badge b-blu">{ETIQUETA_MARCA[funcion.marca]}</span>}
      </header>
      <p>{funcion.descripcion}</p>
      <TextoPreguntado funcion={funcion} />
      <p className="ct-donde">
        <b>Dónde está:</b> {funcion.donde}
      </p>
      <p className="ct-quien">
        <b>Quién puede usarla:</b> {funcion.quien}
      </p>
      {nota && <p className="note">{nota}</p>}
      {respuesta.comentario && (
        <p className="ct-comentario">
          <b>Comentario:</b> {respuesta.comentario}
        </p>
      )}
    </article>
  );
}

/** El aviso de que el cuestionario se cierra aquí y dónde se contesta ahora. */
function AvisoCerrado({ conRespuestas }: { conRespuestas: boolean }) {
  return (
    <section className="note ct-cerrado" aria-label="Cuestionario cerrado">
      <Icon nombre="info" />
      <div>
        <b>Este cuestionario está cerrado.</b>
        <p>
          Ya no se puede contestar ni cambiar nada en esta pantalla.
          {conRespuestas && " Sus respuestas se muestran a continuación, solo para consulta."} El
          cuestionario continúa en «Desarrollo».
        </p>
        <p>
          <a className="btn pri" href={ENLACE_CATALOGO}>
            Ir al catálogo de Expedientes en Desarrollo
          </a>
        </p>
      </div>
    </section>
  );
}

/** Las respuestas de la persona, de solo lectura: nada de lo que se ve aquí se puede cambiar. */
export function Cuestionario({ datos }: { datos: DatosCatalogo }) {
  const respuestas = datos.respuestas;
  const [filtro, setFiltro] = useState<{ area: string; texto: string }>({ area: "", texto: "" });

  const contestadas = datos.funciones.filter((f) => respuestas[f.id] !== undefined);
  const { respondidas, total, porcentaje } = progreso(datos.funciones, respuestas);
  const porArea = progresoPorArea(datos.funciones, respuestas);
  const visibles = filtrarFunciones(contestadas, respuestas, { estado: "todas", ...filtro });

  return (
    <>
      <div className="ph">
        <div>
          <p className="eyebrow">Versión del documento: {datos.version}</p>
          <h1>Expedientes: ¿qué funciones deben pasar a la nueva aplicación web?</h1>
          <p className="ph-sub ct-lead">
            Esta lista recogía, en lenguaje sencillo, todo lo que hoy permite hacer la herramienta
            «Expedientes» y dónde se encuentra cada función, para indicar si <b>se queda</b> en la
            nueva aplicación web o si <b>se depreca</b>.
          </p>
        </div>
      </div>

      <AvisoCerrado conRespuestas={contestadas.length > 0} />

      {contestadas.length === 0 ? (
        <p className="card ct-vacio">No hay respuestas guardadas a su nombre.</p>
      ) : (
        <div className="ct-wrap">
          <aside className="ct-aside" aria-label="Panel de control">
            <section className="card ct-panel">
              <h2>Su participación</h2>
              <p className="ct-fuerte" role="status">
                Respondió {respondidas} de {total} funciones ({porcentaje} %).
              </p>
              <progress max={total} value={respondidas} aria-label="Progreso de respuestas" />
              {datos.terminado && (
                <p className="badge b-grn">
                  <Icon nombre="check" /> Marcó el cuestionario como terminado
                </p>
              )}
            </section>

            <section className="card ct-panel">
              <h2>Filtrar</h2>
              <div className="fld">
                <label htmlFor="ct-area">Área</label>
                <select
                  id="ct-area"
                  value={filtro.area}
                  onChange={(e) => setFiltro({ ...filtro, area: e.target.value })}
                >
                  <option value="">Todas las áreas</option>
                  {datos.areas.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.nombre}
                    </option>
                  ))}
                </select>
              </div>
              <div className="fld">
                <label htmlFor="ct-texto">Buscar texto</label>
                <input
                  id="ct-texto"
                  type="search"
                  placeholder="Palabra o código EXP-…"
                  value={filtro.texto}
                  onChange={(e) => setFiltro({ ...filtro, texto: e.target.value })}
                />
              </div>
              <p className="ct-dim" role="status" aria-live="polite">
                Se muestran {visibles.length} de {contestadas.length} funciones con respuesta.
              </p>
            </section>

            <nav className="card ct-panel" aria-label="Áreas">
              <h2>Áreas</h2>
              <ul>
                {datos.areas.map((a) => (
                  <li key={a.id}>
                    <a href={`#a-${a.id}`}>
                      <span>{a.nombre}</span>
                      <span className="num">
                        {porArea[a.id]?.respondidas ?? 0}/{porArea[a.id]?.total ?? 0}
                      </span>
                    </a>
                  </li>
                ))}
              </ul>
            </nav>
          </aside>

          <div className="ct-lista">
            {datos.areas.map((area) => {
              const funciones = visibles.filter((f) => f.area === area.id);
              if (funciones.length === 0) return null;
              return (
                <section key={area.id} id={`a-${area.id}`} aria-labelledby={`h-${area.id}`}>
                  <h2 id={`h-${area.id}`}>{area.nombre}</h2>
                  {funciones.map((f) => (
                    <TarjetaFuncion key={f.id} funcion={f} respuesta={respuestas[f.id] ?? VACIA} />
                  ))}
                </section>
              );
            })}
            {visibles.length === 0 && (
              <p className="card ct-vacio">Ninguna respuesta coincide con el filtro elegido.</p>
            )}
          </div>
        </div>
      )}
    </>
  );
}

export function Catalogo({ me }: { me: Me }) {
  // Sin caché entre visitas: se muestra lo último guardado en el servidor.
  const catalogo = useQuery({
    queryKey: ["catalogo", me.usuario.id],
    queryFn: fetchCatalogo,
    gcTime: 0,
    staleTime: 0,
  });
  if (catalogo.isError) {
    return (
      <p className="degbox" role="alert">
        <Icon nombre="alert" />
        <span>No se ha podido cargar el cuestionario.</span>
      </p>
    );
  }
  if (!catalogo.data) return <p className="sr">Cargando…</p>;
  return <Cuestionario datos={catalogo.data} />;
}
