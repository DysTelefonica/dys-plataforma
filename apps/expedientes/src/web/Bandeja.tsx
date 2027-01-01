import { keepPreviousData, useMutation, useQuery } from "@tanstack/react-query";
import { type FormEvent, useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router";
import type { Me } from "../shared/auth";
import { type ConsultaExpedientes, PAGINA_MAX, RANGOS_FECHA } from "../shared/expedientes";
import { TAREAS } from "../shared/tareas";
import { exportarExpedientes, fetchExpedientes, fetchFiltros } from "./api";
import { BandejaFiltros } from "./BandejaFiltros";
import { BandejaTabla } from "./BandejaTabla";
import { escribirConsulta, leerConsulta } from "./bandeja-url";
import { estadoTexto, TIPO_TEXTO } from "./etiquetas";
import { fechaNumericaLarga } from "./fechas";
import { Icon } from "./Icon";
import { parametrosActuales } from "./url-actual";

const TAMANOS = [25, 50, 100, PAGINA_MAX];
const n = (x: number) => x.toLocaleString("es-ES");

type Chip = { clave: string; texto: string; quitar: Partial<ConsultaExpedientes> };

/** Un chip por filtro activo, con lo que hay que cambiar para quitarlo. */
function chipsDe(c: ConsultaExpedientes, organo: string | undefined): Chip[] {
  const chips: Chip[] = [];
  if (c.q) chips.push({ clave: "q", texto: `Texto: «${c.q}»`, quitar: { q: undefined } });
  if (c.tarea) {
    const t = TAREAS.find((x) => x.id === c.tarea);
    chips.push({ clave: "tarea", texto: `Lista: ${t?.nombre}`, quitar: { tarea: undefined } });
  }
  if (c.estado) {
    chips.push({
      clave: "estado",
      texto: `Estado: ${estadoTexto(c.estado)}`,
      quitar: { estado: undefined },
    });
  }
  if (c.organo) {
    chips.push({
      clave: "organo",
      texto: `Órgano: ${organo ?? c.organo}`,
      quitar: { organo: undefined },
    });
  }
  if (c.tipo)
    chips.push({
      clave: "tipo",
      texto: `Tipo: ${TIPO_TEXTO[c.tipo]}`,
      quitar: { tipo: undefined },
    });
  if (c.adjudicado) {
    chips.push({
      clave: "adj",
      texto: `Adjudicado: ${c.adjudicado}`,
      quitar: { adjudicado: undefined },
    });
  }
  for (const { clave, etiqueta } of RANGOS_FECHA) {
    const desde = c[`${clave}Desde`];
    const hasta = c[`${clave}Hasta`];
    if (!desde && !hasta) continue;
    const rango =
      desde && hasta
        ? `${fechaNumericaLarga(desde)} – ${fechaNumericaLarga(hasta)}`
        : desde
          ? `desde ${fechaNumericaLarga(desde)}`
          : `hasta ${fechaNumericaLarga(hasta as string)}`;
    chips.push({
      clave,
      texto: `${etiqueta}: ${rango}`,
      quitar: { [`${clave}Desde`]: undefined, [`${clave}Hasta`]: undefined },
    });
  }
  return chips;
}

/** La bandeja: rejilla de expedientes con filtros, búsqueda, orden y paginación en el servidor. */
export function Bandeja({ me }: { me: Me }) {
  const [params, setParams] = useSearchParams();
  const { consulta, invalida } = leerConsulta(params);
  const [abiertos, setAbiertos] = useState(false);
  const [texto, setTexto] = useState(consulta.q ?? "");
  useEffect(() => setTexto(consulta.q ?? ""), [consulta.q]);

  const cambiar = (cambios: Partial<ConsultaExpedientes>) =>
    setParams(
      escribirConsulta({ ...leerConsulta(parametrosActuales()).consulta, page: 1, ...cambios }),
    );
  const irA = (page: number) => setParams(escribirConsulta({ ...consulta, page }));

  const peticion = escribirConsulta(consulta);
  const pagina = useQuery({
    queryKey: ["expedientes", me.usuario.id, peticion.toString()],
    queryFn: () => fetchExpedientes(peticion),
    placeholderData: keepPreviousData,
  });
  const filtros = useQuery({ queryKey: ["filtros"], queryFn: fetchFiltros, staleTime: 300_000 });
  const nombreOrgano = filtros.data?.organos.find((x) => x.id === consulta.organo)?.nombre;
  const chips = chipsDe(consulta, nombreOrgano);
  const datos = pagina.data;

  // Exporta lo que se ve: los mismos filtros, búsqueda y orden, y todas las páginas.
  const exportar = useMutation({
    mutationFn: () => {
      const filtros = new URLSearchParams(peticion);
      filtros.delete("page");
      filtros.delete("size");
      return exportarExpedientes(filtros);
    },
    onSuccess: ({ blob, nombre }) => {
      const url = URL.createObjectURL(blob);
      const enlace = document.createElement("a");
      enlace.href = url;
      enlace.download = nombre;
      enlace.click();
      URL.revokeObjectURL(url);
    },
  });

  const buscar = (e: FormEvent) => {
    e.preventDefault();
    cambiar({ q: texto.trim() || undefined });
  };
  const quitarTodo = () =>
    setParams(
      escribirConsulta({
        ...consulta,
        ...Object.fromEntries(chips.flatMap((c) => Object.entries(c.quitar))),
        page: 1,
      }),
    );

  const desde = datos && datos.total > 0 ? (datos.page - 1) * datos.size + 1 : 0;
  const hasta = datos ? Math.min(datos.page * datos.size, datos.total) : 0;

  return (
    <>
      <div className="ph">
        <div>
          <h1>Bandeja de expedientes</h1>
          <p className="ph-sub" aria-live="polite">
            {datos
              ? datos.total === 0
                ? "Sin resultados"
                : `${n(datos.total)} ${datos.total === 1 ? "expediente" : "expedientes"}${chips.length ? " con los filtros aplicados" : ""}`
              : "Cargando…"}
          </p>
        </div>
        <div className="it-acciones">
          {/* El informe es de toda la lista de la tarea (`ComandoVerInforme`), no de lo filtrado. */}
          {consulta.tarea && (
            <Link className="btn" to={`/tareas/${consulta.tarea}/informe`}>
              <Icon nombre="file" />
              Ver informe
            </Link>
          )}
          <button
            type="button"
            className="btn"
            disabled={exportar.isPending || !datos || datos.total === 0}
            onClick={() => exportar.mutate()}
          >
            <Icon nombre="download" />
            {exportar.isPending ? "Exportando…" : "Exportar a Excel"}
          </button>
        </div>
      </div>
      {exportar.isError && (
        <p className="note red" role="alert">
          {exportar.error.message}
        </p>
      )}
      {invalida && (
        <p className="note red" role="alert">
          Algunos parámetros de la dirección no son válidos y se han ignorado.
        </p>
      )}
      <search className="card qs bj-busca">
        <form className="qsf" onSubmit={buscar}>
          <div className="f">
            <label className="qs-l" htmlFor="bj-q">
              Buscar por código, título u órgano de contratación
            </label>
            <Icon nombre="search" />
            <input
              className="qs-i"
              id="bj-q"
              type="search"
              value={texto}
              onChange={(e) => setTexto(e.target.value)}
              placeholder="Ej. EXP-2026-0412 o «radar de vigilancia»"
              autoComplete="off"
            />
          </div>
          <button className="btn pri qs-b" type="submit">
            Buscar
          </button>
          <button
            className="btn qs-b"
            type="button"
            aria-expanded={abiertos}
            aria-controls="bj-filtros"
            onClick={() => setAbiertos((a) => !a)}
          >
            Filtros{chips.length > 0 && <span className="nb num">{chips.length}</span>}
          </button>
        </form>
      </search>
      {abiertos && <BandejaFiltros consulta={consulta} cambiar={cambiar} />}
      {chips.length > 0 && (
        <ul className="bj-chips" aria-label="Filtros aplicados">
          {chips.map((c) => (
            <li key={c.clave}>
              <span className="chip">
                {c.texto}
                <button type="button" className="chip-x" onClick={() => cambiar(c.quitar)}>
                  <Icon nombre="x" tam="sm" />
                  <span className="sr">Quitar el filtro {c.texto}</span>
                </button>
              </span>
            </li>
          ))}
          <li>
            <button type="button" className="btn mini" onClick={quitarTodo}>
              Quitar todos
            </button>
          </li>
        </ul>
      )}
      {pagina.isError ? (
        <p className="err" role="alert">
          No se han podido cargar los expedientes.
        </p>
      ) : datos && datos.total === 0 ? (
        <div className="card empty">
          {chips.length > 0 ? (
            <>
              <b>Ningún expediente coincide</b>
              Prueba con otros filtros o con menos palabras.
              <div className="bj-vacio">
                <button type="button" className="btn" onClick={quitarTodo}>
                  Quitar los filtros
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
        <div className={`card bj ${pagina.isPlaceholderData ? "cargando-datos" : ""}`}>
          <BandejaTabla
            filas={datos?.items}
            sort={consulta.sort}
            dir={consulta.dir}
            alOrdenar={(sort, dir) => cambiar({ sort, dir })}
            cargando={pagina.isFetching}
          />
          {datos && (
            <nav className="bj-pie" aria-label="Paginación">
              <span className="num">
                {n(desde)}–{n(hasta)} de {n(datos.total)}
              </span>
              <label className="bj-tam">
                Filas
                <select
                  value={consulta.size}
                  onChange={(e) => cambiar({ size: Number(e.target.value) })}
                >
                  {TAMANOS.map((t) => (
                    <option key={t} value={t}>
                      {t}
                    </option>
                  ))}
                </select>
              </label>
              <span className="grow" />
              <button
                type="button"
                className="btn mini"
                disabled={datos.page <= 1}
                onClick={() => irA(1)}
              >
                Primera
              </button>
              <button
                type="button"
                className="btn mini"
                disabled={datos.page <= 1}
                onClick={() => irA(datos.page - 1)}
              >
                Anterior
              </button>
              <span className="num">
                Página {n(datos.page)} de {n(Math.max(datos.paginas, 1))}
              </span>
              <button
                type="button"
                className="btn mini"
                disabled={datos.page >= datos.paginas}
                onClick={() => irA(datos.page + 1)}
              >
                Siguiente
              </button>
              <button
                type="button"
                className="btn mini"
                disabled={datos.page >= datos.paginas}
                onClick={() => irA(datos.paginas)}
              >
                Última
              </button>
            </nav>
          )}
        </div>
      )}
    </>
  );
}
