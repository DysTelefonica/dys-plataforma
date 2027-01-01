import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { type FormEvent, useEffect, useId, useMemo, useRef, useState } from "react";
import { Link } from "react-router";
import type { ConsultaRegistros } from "../../shared/buscador";
import type { Me } from "../../shared/me";
import { TIPOS_CERTIFICADOS } from "../../shared/tipos";
import {
  crearRelacion,
  descargarExcel,
  ErrorApi,
  fetchRegistros,
  rutaExportarRegistros,
} from "../api";
import { type ClaveJuridica, formatearFecha, JURIDICAS } from "../buscador/formato";
import { Icon } from "../Icon";

export type RelacionExistenteClave = {
  idTipo: number;
  idRegistro: number;
};

type Props = {
  abierto: boolean;
  idTipoOrigen: number;
  idRegistroOrigen: number;
  asuntoOrigen: string;
  relacionesExistentes: readonly RelacionExistenteClave[];
  me: Me;
  onCerrar: () => void;
  onExito: (mensaje: string) => void;
};

type ConsultaCandidatos = Partial<ConsultaRegistros> & { pagina: number };

const ENTIDADES: readonly { clave: ClaveJuridica | ""; etiqueta: string; descripcion?: string }[] =
  [{ clave: "", etiqueta: "Todas" }, ...JURIDICAS];

/** Reusable modal to search certified records and link one to the current record. */
export function ModalAnadirRelacion({
  abierto,
  idTipoOrigen,
  idRegistroOrigen,
  asuntoOrigen,
  relacionesExistentes,
  me,
  onCerrar,
  onExito,
}: Props) {
  const queryClient = useQueryClient();
  const prefijoId = useId();
  const modoActuar = me.suplantacion?.modo === "actuar";

  const [tipoSeleccionado, setTipoSeleccionado] = useState<string>("");
  const [entidad, setEntidad] = useState<ClaveJuridica | "">("");
  const [textoBusqueda, setTextoBusqueda] = useState<string>("");
  const [consulta, setConsulta] = useState<ConsultaCandidatos | null>(null);
  const [avisoFiltro, setAvisoFiltro] = useState<string | null>(null);
  const [confirmarActuar, setConfirmarActuar] = useState(false);
  const tipoRef = useRef<HTMLSelectElement>(null);
  const listaRef = useRef<HTMLDivElement>(null);

  const clavesExistentes = useMemo(() => {
    const conjunto = new Set<string>();
    for (const rel of relacionesExistentes) {
      conjunto.add(`${rel.idTipo}:${rel.idRegistro}`);
    }
    return conjunto;
  }, [relacionesExistentes]);

  const busquedaQuery = useQuery({
    queryKey: ["relacion-candidatos", consulta],
    queryFn: ({ signal }) => fetchRegistros(consulta ?? {}, signal),
    enabled: abierto && consulta !== null,
    placeholderData: keepPreviousData,
  });

  // Each new page is read from its top.
  const { isPlaceholderData } = busquedaQuery;
  // biome-ignore lint/correctness/useExhaustiveDependencies: a page already in memory arrives with the query itself.
  useEffect(() => {
    if (!isPlaceholderData) listaRef.current?.scrollTo(0, 0);
  }, [consulta, isPlaceholderData]);

  const mutacion = useMutation({
    mutationFn: ({
      idTipoDestino,
      idRegistroDestino,
      confirmado,
    }: {
      idTipoDestino: number;
      idRegistroDestino: number;
      confirmado: boolean;
    }) =>
      crearRelacion(
        idTipoOrigen,
        idRegistroOrigen,
        { idTipoDestino, idRegistroDestino },
        confirmado,
      ),
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["registro-ficha"] }),
        queryClient.invalidateQueries({ queryKey: ["registro-resumen"] }),
        queryClient.invalidateQueries({ queryKey: ["registros"] }),
        queryClient.invalidateQueries({ queryKey: ["relaciones"] }),
        queryClient.invalidateQueries({ queryKey: ["relaciones-detalle"] }),
      ]);
      onCerrar();
      onExito("Relación añadida correctamente.");
    },
  });

  const exportacion = useMutation({
    mutationFn: (filtros: ConsultaCandidatos) =>
      descargarExcel(rutaExportarRegistros(filtros), "registros-seguridad.xlsx"),
  });
  // Only with the search it belongs to: the export may end after the dialog is closed or searches again.
  const errorExportacion = exportacion.variables === consulta ? exportacion.error : null;

  const { isPending, reset } = mutacion;

  useEffect(() => {
    if (!abierto) {
      reset();
      setTipoSeleccionado("");
      setEntidad("");
      setTextoBusqueda("");
      setConsulta(null);
      setAvisoFiltro(null);
      setConfirmarActuar(false);
      return;
    }
    const alTecla = (evento: KeyboardEvent) => {
      if (evento.defaultPrevented) return;
      if (evento.key === "Escape" && !isPending) onCerrar();
    };
    window.addEventListener("keydown", alTecla);
    return () => window.removeEventListener("keydown", alTecla);
  }, [abierto, isPending, onCerrar, reset]);

  // The focus goes into the dialog, and back to where it was when it closes.
  useEffect(() => {
    if (!abierto) return;
    const anterior = document.activeElement;
    tipoRef.current?.focus();
    return () => {
      if (anterior instanceof HTMLElement) anterior.focus();
    };
  }, [abierto]);

  if (!abierto) return null;

  const consultar = (siguiente: ConsultaCandidatos | null) => {
    mutacion.reset();
    setAvisoFiltro(null);
    setConsulta(siguiente);
  };

  /** Any of the three criteria is enough; together, they narrow each other. */
  const filtrar = (tipoCrudo: string, juridica: ClaveJuridica | "") => {
    const q = textoBusqueda.trim() || undefined;
    const hayCriterio = Boolean(tipoCrudo || juridica || q);
    consultar(
      hayCriterio
        ? {
            tipo: tipoCrudo ? Number(tipoCrudo) : undefined,
            q,
            ...(juridica && { [juridica]: true }),
            pagina: 1,
          }
        : null,
    );
    return hayCriterio;
  };

  const alEnviar = (evento: FormEvent<HTMLFormElement>) => {
    evento.preventDefault();
    if (!filtrar(tipoSeleccionado, entidad)) {
      setAvisoFiltro(
        "Seleccione un tipo de registro o una entidad jurídica, o escriba un término de búsqueda.",
      );
    }
  };

  const errorBusquedaTexto = busquedaQuery.error
    ? busquedaQuery.error instanceof ErrorApi
      ? (busquedaQuery.error.texto ??
        "No se han podido consultar los registros disponibles. Inténtelo de nuevo.")
      : "No se ha podido conectar con el servidor. Inténtelo de nuevo."
    : null;

  const errorMutacionTexto = mutacion.error
    ? mutacion.error instanceof ErrorApi
      ? (mutacion.error.texto ?? "No se ha podido añadir la relación. Inténtelo de nuevo.")
      : "No se ha podido conectar con el servidor. Inténtelo de nuevo."
    : null;

  const respuesta = consulta ? busquedaQuery.data : undefined;
  const filas = respuesta?.filas ?? [];
  const total = respuesta?.total ?? 0;
  const pagina = respuesta?.pagina ?? 1;
  const porPagina = respuesta?.porPagina ?? 1;
  const totalPaginas = Math.ceil(total / porPagina);
  const buscando = consulta !== null && (busquedaQuery.isPending || isPlaceholderData);
  const primera = (pagina - 1) * porPagina + 1;
  const conteo = buscando
    ? "Buscando registros…"
    : !respuesta
      ? ""
      : filas.length === 0
        ? "No se han encontrado registros con esos criterios."
        : total === 1
          ? "1 registro encontrado"
          : `Mostrando ${primera.toLocaleString("es-ES")} a ${(primera + filas.length - 1).toLocaleString("es-ES")} de ${total.toLocaleString("es-ES")} registros`;

  // Not «disabled»: the button that is pressed would lose the focus.
  const botonPagina = (texto: string, destino: number) => {
    const inactivo =
      destino < 1 || destino > totalPaginas || buscando || consulta === null || isPending;
    return (
      <button
        type="button"
        className="btn btn-compacto"
        aria-disabled={inactivo}
        onClick={() => {
          if (!inactivo) consultar({ ...consulta, pagina: destino });
        }}
      >
        {texto}
      </button>
    );
  };

  const idSelectTipo = `${prefijoId}-tipo`;
  const idInputBuscar = `${prefijoId}-q`;

  return (
    <div
      className="modal-fondo"
      role="dialog"
      aria-modal="true"
      aria-labelledby="titulo-anadir-relacion"
      onClick={(e) => {
        if (e.target === e.currentTarget && !mutacion.isPending) onCerrar();
      }}
      onKeyDown={(e) => {
        if (e.key === "Escape" && !mutacion.isPending) {
          e.preventDefault();
          onCerrar();
        }
      }}
    >
      <div className="modal-caja modal-relacion">
        <div className="modal-cabecera">
          <div>
            <h2 id="titulo-anadir-relacion">Añadir relación</h2>
            <p className="intro">
              Desde #{idRegistroOrigen} · {asuntoOrigen || "(Sin asunto)"}
            </p>
          </div>
          <button
            type="button"
            className="btn-icono"
            onClick={onCerrar}
            disabled={mutacion.isPending}
            aria-label="Cerrar buscador de relaciones"
          >
            <Icon nombre="x" tam="sm" />
          </button>
        </div>

        <form className="relacion-buscador-form" onSubmit={alEnviar}>
          <div className="campo-form">
            <label htmlFor={idSelectTipo}>Tipo de registro</label>
            <select
              id={idSelectTipo}
              ref={tipoRef}
              value={tipoSeleccionado}
              disabled={mutacion.isPending}
              onChange={(e) => {
                const nuevoTipo = e.target.value;
                setTipoSeleccionado(nuevoTipo);
                filtrar(nuevoTipo, entidad);
              }}
            >
              <option value="">Todos los tipos</option>
              {TIPOS_CERTIFICADOS.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.id}. {t.nombre}
                </option>
              ))}
            </select>
          </div>

          <div className="campo-form">
            <label htmlFor={idInputBuscar}>Buscar registro</label>
            <input
              id={idInputBuscar}
              type="search"
              placeholder="Asunto, notas o n.º de registro…"
              value={textoBusqueda}
              disabled={mutacion.isPending}
              onChange={(e) => setTextoBusqueda(e.target.value)}
            />
          </div>

          <div className="relacion-buscador-boton">
            <button type="submit" className="btn pri btn-compacto" disabled={mutacion.isPending}>
              <Icon nombre="search" tam="sm" />
              <span>Buscar</span>
            </button>
          </div>

          <fieldset className="campo-form campo-juridicas-grupo" disabled={mutacion.isPending}>
            <legend className="etiqueta-grupo">Entidad jurídica</legend>
            <div className="juridicas-pills-form">
              {ENTIDADES.map((j) => (
                <label
                  key={j.clave}
                  className={entidad === j.clave ? "pill-check activo" : "pill-check"}
                  title={j.descripcion}
                >
                  <input
                    type="radio"
                    name={`${prefijoId}-entidad`}
                    checked={entidad === j.clave}
                    onChange={() => {
                      setEntidad(j.clave);
                      filtrar(tipoSeleccionado, j.clave);
                    }}
                  />
                  <span>{j.etiqueta}</span>
                </label>
              ))}
            </div>
          </fieldset>
        </form>

        <div className="relacion-candidatos-contenedor" ref={listaRef}>
          {avisoFiltro && (
            <p className="note blu" role="status">
              {avisoFiltro}
            </p>
          )}

          {errorBusquedaTexto && (
            <p className="note red" role="alert">
              {errorBusquedaTexto}
            </p>
          )}

          {errorExportacion && (
            <p className="note amb" role="alert">
              {(errorExportacion instanceof ErrorApi && errorExportacion.texto) ||
                "No se ha podido completar la operación. Inténtelo de nuevo."}
            </p>
          )}

          {consulta === null ? (
            !avisoFiltro && (
              <p className="intro">
                Seleccione un tipo de registro o una entidad jurídica, o escriba un asunto, nota o
                número de registro y pulse «Buscar», para localizar el registro que desea vincular.
              </p>
            )
          ) : (
            <>
              <div className="toolbar-resultados">
                <p className="resumen-conteo" role="status">
                  {conteo}
                </p>
                {total > 0 && (
                  <button
                    type="button"
                    className="btn btn-compacto"
                    aria-disabled={buscando || exportacion.isPending}
                    onClick={() => {
                      if (!buscando && !exportacion.isPending) exportacion.mutate(consulta);
                    }}
                  >
                    <Icon nombre="download" tam="sm" />
                    <span>{exportacion.isPending ? "Exportando…" : "Exportar Excel"}</span>
                  </button>
                )}
              </div>
              <ul className="relacion-candidatos">
                {filas.map((fila) => {
                  const esActual = fila.idTipo === idTipoOrigen && fila.id === idRegistroOrigen;
                  const yaRelacionado = clavesExistentes.has(`${fila.idTipo}:${fila.id}`);
                  const deshabilitado =
                    esActual ||
                    yaRelacionado ||
                    mutacion.isPending ||
                    (modoActuar && !confirmarActuar);

                  return (
                    <li key={`${fila.idTipo}-${fila.id}`} className="relacion-candidato-item">
                      <div className="relacion-candidato-info">
                        <div className="ficha-relacion-top">
                          <span className="insignia-tipo">{fila.tipoAlias}</span>
                          <span className="item-meta">{formatearFecha(fila.fecha)}</span>
                        </div>
                        <span className="ficha-relacion-asunto">
                          #{fila.id} · {fila.asunto || "(Sin asunto)"}
                        </span>
                      </div>
                      <div className="relacion-candidato-accion">
                        <Link
                          to={`/registros/${fila.idTipo}/${fila.id}`}
                          target="_blank"
                          rel="noopener"
                          className="btn btn-compacto"
                          aria-label={`Abrir ${fila.tipoAlias} #${fila.id} en otra pestaña`}
                          title="Abrir en otra pestaña"
                        >
                          Abrir
                        </Link>
                        {esActual ? (
                          <span className="pill-lectura">Registro actual</span>
                        ) : yaRelacionado ? (
                          <span className="pill-lectura">Ya relacionado</span>
                        ) : (
                          <button
                            type="button"
                            className="btn pri btn-compacto"
                            disabled={deshabilitado}
                            onClick={() =>
                              mutacion.mutate({
                                idTipoDestino: fila.idTipo,
                                idRegistroDestino: fila.id,
                                confirmado: modoActuar && confirmarActuar,
                              })
                            }
                          >
                            <Icon nombre="link" tam="sm" />
                            <span>{mutacion.isPending ? "Vinculando…" : "Vincular"}</span>
                          </button>
                        )}
                      </div>
                    </li>
                  );
                })}
              </ul>
            </>
          )}
        </div>

        <div className="formulario-pie">
          {/* Out of the list, which may be scrolled. */}
          {errorMutacionTexto && (
            <p className="note red" role="alert">
              {errorMutacionTexto}
            </p>
          )}

          {modoActuar && (
            <div className="confirmacion-actuar">
              <label className="confirmacion-actuar-label">
                <input
                  type="checkbox"
                  checked={confirmarActuar}
                  onChange={(e) => setConfirmarActuar(e.target.checked)}
                  disabled={mutacion.isPending}
                />
                <span>
                  Confirmo que deseo añadir esta relación actuando en nombre de <b>{me.nombre}</b>
                </span>
              </label>
            </div>
          )}

          <div className="formulario-pie-acciones">
            {totalPaginas > 1 && (
              <nav className="paginacion" aria-label="Paginación de resultados">
                {botonPagina("Anterior", pagina - 1)}
                <span className="paginacion-estado">
                  Página <strong>{pagina}</strong> de <strong>{totalPaginas}</strong>
                </span>
                {botonPagina("Siguiente", pagina + 1)}
              </nav>
            )}
            <button
              type="button"
              className="btn btn-compacto"
              onClick={onCerrar}
              disabled={mutacion.isPending}
            >
              Cerrar
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
