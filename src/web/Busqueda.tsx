import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { type FormEvent, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useLocation, useSearchParams } from "react-router";
import type { Me } from "../shared/auth";
import type { CriteriosBusqueda, ResultadoBusqueda } from "../shared/busqueda";
import { fetchBusqueda, fetchOpcionesBusqueda } from "./api";
import { BusquedaArbol } from "./BusquedaArbol";
import { BusquedaCriterios } from "./BusquedaCriterios";
import { abiertosPorDefecto, construirArbol, idsConHijos } from "./busqueda-arbol";
import {
  criteriosActivos,
  escribirApi,
  escribirUrl,
  leerCriterios,
  limpiar,
  TODOS,
} from "./busqueda-criterios";
import { Icon } from "./Icon";

const RETARDO_PALABRA_CLAVE = 400;
const n = (x: number) => x.toLocaleString("es-ES");

/** Búsqueda de expedientes (legacy `FormExpedientesGestion`): criterios a la izquierda y árbol AM ▸ Lote ▸ Basado. */
export function Busqueda({ me }: { me: Me }) {
  const [params, setParams] = useSearchParams();
  const { search } = useLocation();
  const criterios = useMemo(() => leerCriterios(params), [params]);
  const activos = criteriosActivos(criterios);

  // Los criterios viven en la dirección: atrás/adelante y «Volver a la búsqueda» de la ficha los conservan.
  const cambiar = useCallback(
    (cambios: Partial<CriteriosBusqueda>, reemplazar = false) =>
      setParams((previos) => escribirUrl({ ...leerCriterios(previos), ...cambios }), {
        replace: reemplazar,
      }),
    [setParams],
  );

  // Palabra clave: se aplica al dejar de teclear o con Enter; lo demás se aplica al instante.
  const [texto, setTexto] = useState(criterios.q ?? "");
  const aplicada = useRef(criterios.q);
  useEffect(() => {
    if (criterios.q === aplicada.current) return;
    aplicada.current = criterios.q;
    setTexto(criterios.q ?? "");
  }, [criterios.q]);
  useEffect(() => {
    const q = texto.trim() || undefined;
    if (q === aplicada.current) return;
    const temporizador = setTimeout(() => {
      aplicada.current = q;
      cambiar({ q }, true);
    }, RETARDO_PALABRA_CLAVE);
    return () => clearTimeout(temporizador);
  }, [texto, cambiar]);
  const aplicarTexto = (e: FormEvent) => {
    e.preventDefault();
    const q = texto.trim() || undefined;
    aplicada.current = q;
    cambiar({ q });
  };
  const reiniciar = (nuevos: CriteriosBusqueda) => {
    aplicada.current = nuevos.q;
    setTexto(nuevos.q ?? "");
    setParams(escribirUrl(nuevos));
  };

  const peticion = escribirApi(criterios);
  const resultado = useQuery({
    queryKey: ["busqueda", me.usuario.id, peticion.toString()],
    queryFn: () => fetchBusqueda(peticion),
    placeholderData: keepPreviousData,
  });
  const opciones = useQuery({
    queryKey: ["busqueda-opciones", me.usuario.id],
    queryFn: fetchOpcionesBusqueda,
    staleTime: 300_000,
  });
  const datos = resultado.data;

  const arbol = useMemo(() => (datos ? construirArbol(datos.nodos) : undefined), [datos]);
  // Abiertos de partida: el camino hasta lo que coincide; «Expandir/Contraer todo» y los botones lo sustituyen.
  const [manual, setManual] = useState<{ para: ResultadoBusqueda; ids: Set<number> } | null>(null);
  const abiertos = useMemo(
    () =>
      manual && manual.para === datos
        ? manual.ids
        : arbol
          ? abiertosPorDefecto(arbol)
          : new Set<number>(),
    [manual, datos, arbol],
  );
  const fijarAbiertos = (ids: Set<number>) => datos && setManual({ para: datos, ids });
  const alternar = (id: number) => {
    const siguientes = new Set(abiertos);
    if (!siguientes.delete(id)) siguientes.add(id);
    fijarAbiertos(siguientes);
  };

  const total = datos
    ? datos.recuentos.am +
      datos.recuentos.individuales +
      datos.recuentos.lotes +
      datos.recuentos.basados
    : 0;

  return (
    <div className="bq">
      <BusquedaCriterios
        criterios={criterios}
        opciones={opciones.data}
        opcionesError={opciones.isError}
        texto={texto}
        alEscribir={setTexto}
        alAplicarTexto={aplicarTexto}
        cambiar={cambiar}
        alLimpiar={() => reiniciar(limpiar())}
      />
      <div className="bq-res">
        <div className="ph">
          <div>
            <h1>Búsqueda de expedientes</h1>
            <p className="ph-sub" aria-live="polite">
              {datos
                ? `${n(total)} ${total === 1 ? "expediente" : "expedientes"} · Acuerdo marco ▸ Lote ▸ Basado`
                : "Cargando…"}
            </p>
          </div>
          {total > 0 ? (
            <a className="btn" href={`/api/busqueda/exportar?${peticion.toString()}`}>
              <Icon nombre="download" />
              Exportar a Excel
            </a>
          ) : (
            <button type="button" className="btn" disabled>
              <Icon nombre="download" />
              Exportar a Excel
            </button>
          )}
        </div>
        {activos.length > 0 ? (
          <ul className="bj-chips" aria-label="Criterios activos">
            {activos.map((a) => (
              <li key={a.clave}>
                <span className="chip">
                  {a.etiqueta}: {a.valor}
                  <button
                    type="button"
                    className="chip-x"
                    onClick={() => reiniciar({ ...criterios, [a.clave]: undefined })}
                  >
                    <Icon nombre="x" tam="sm" />
                    <span className="sr">
                      Quitar el criterio {a.etiqueta}: {a.valor}
                    </span>
                  </button>
                </span>
              </li>
            ))}
            <li>
              <button type="button" className="btn mini" onClick={() => reiniciar(TODOS)}>
                Quitar todos
              </button>
            </li>
          </ul>
        ) : (
          <p className="bq-sin ph-sub">Sin criterios activos · se muestran todos los expedientes</p>
        )}
        {resultado.isError ? (
          <p className="err" role="alert">
            No se ha podido hacer la búsqueda.
          </p>
        ) : !datos || !arbol ? (
          <p className="cargando">Cargando…</p>
        ) : datos.nodos.length === 0 ? (
          <div className="card empty">
            {activos.length > 0 ? (
              <>
                <b>Ningún expediente coincide con los criterios</b>
                Quita alguno o vuelve a «Todos».
                <div className="bj-vacio">
                  <button type="button" className="btn" onClick={() => reiniciar(TODOS)}>
                    Quitar todos los criterios
                  </button>
                </div>
              </>
            ) : (
              <>
                <b>Aún no hay expedientes</b>
                Cuando se den de alta aparecerán aquí.
              </>
            )}
          </div>
        ) : (
          <section className="card bq-card" aria-labelledby="bq-rt">
            <div className="bq-bar">
              <h2 id="bq-rt">Resultados</h2>
              <span className="bq-sp" />
              <button
                type="button"
                className="btn"
                onClick={() => fijarAbiertos(idsConHijos(arbol))}
              >
                Expandir todo
              </button>
              <button type="button" className="btn" onClick={() => fijarAbiertos(new Set())}>
                Contraer todo
              </button>
              <ul className="bq-tally num" aria-live="polite">
                <li>
                  Acuerdos marco <b>{n(datos.recuentos.am)}</b>
                </li>
                <li>
                  Exp. individuales <b>{n(datos.recuentos.individuales)}</b>
                </li>
                <li>
                  Lotes <b>{n(datos.recuentos.lotes)}</b>
                </li>
                <li>
                  Basados <b>{n(datos.recuentos.basados)}</b>
                </li>
                <li className="bq-tot">
                  Total <b>{n(total)}</b>
                </li>
              </ul>
            </div>
            <div className={resultado.isPlaceholderData ? "bq-arbol cargando-datos" : "bq-arbol"}>
              <BusquedaArbol
                arbol={arbol}
                abiertos={abiertos}
                alternar={alternar}
                recuentos={datos.recuentos}
                busqueda={search}
              />
            </div>
          </section>
        )}
      </div>
    </div>
  );
}
