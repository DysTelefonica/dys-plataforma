import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { type FormEvent, useEffect, useId, useMemo, useState } from "react";
import type { FilaRegistro } from "../../shared/buscador";
import type { Me } from "../../shared/me";
import { TIPOS_CERTIFICADOS } from "../../shared/tipos";
import { crearRelacion, ErrorApi, fetchRegistros } from "../api";
import { formatearFecha } from "../buscador/formato";
import { Icon } from "../Icon";
import { Pendientes } from "../pendientes/Pendientes";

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

type ConsultaCandidatos = {
  tipo?: number;
  q?: string;
};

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
  const [textoBusqueda, setTextoBusqueda] = useState<string>("");
  const [consulta, setConsulta] = useState<ConsultaCandidatos | null>(null);
  const [avisoFiltro, setAvisoFiltro] = useState<string | null>(null);
  const [confirmarActuar, setConfirmarActuar] = useState(false);

  const clavesExistentes = useMemo(() => {
    const conjunto = new Set<string>();
    for (const rel of relacionesExistentes) {
      conjunto.add(`${rel.idTipo}:${rel.idRegistro}`);
    }
    return conjunto;
  }, [relacionesExistentes]);

  const busquedaQuery = useQuery({
    queryKey: ["relacion-candidatos", consulta?.tipo, consulta?.q],
    queryFn: ({ signal }) =>
      fetchRegistros(
        {
          tipo: consulta?.tipo,
          q: consulta?.q,
          pagina: 1,
          porPagina: 25,
        },
        signal,
      ),
    enabled: abierto && consulta !== null,
  });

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

  const { isPending, reset } = mutacion;

  useEffect(() => {
    if (!abierto) {
      reset();
      setTipoSeleccionado("");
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

  if (!abierto) return null;

  const lanzarBusqueda = (tipoCrudo: string, textoCrudo: string) => {
    mutacion.reset();
    const tipo = tipoCrudo ? Number(tipoCrudo) : undefined;
    const q = textoCrudo.trim() || undefined;
    if (tipo === undefined && q === undefined) {
      setConsulta(null);
      setAvisoFiltro("Seleccione un tipo de registro o escriba un término de búsqueda.");
      return;
    }
    setAvisoFiltro(null);
    setConsulta({ tipo, q });
  };

  const alEnviar = (evento: FormEvent<HTMLFormElement>) => {
    evento.preventDefault();
    lanzarBusqueda(tipoSeleccionado, textoBusqueda);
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

  const filas: readonly FilaRegistro[] = busquedaQuery.data?.filas ?? [];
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
              value={tipoSeleccionado}
              disabled={mutacion.isPending}
              onChange={(e) => {
                const nuevoTipo = e.target.value;
                setTipoSeleccionado(nuevoTipo);
                if (nuevoTipo || textoBusqueda.trim()) {
                  lanzarBusqueda(nuevoTipo, textoBusqueda);
                } else {
                  setConsulta(null);
                  setAvisoFiltro(null);
                }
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
        </form>
        <Pendientes lugar="relacion-criterios" etiqueta="Lo que falta al buscar" />

        <div className="relacion-candidatos-contenedor">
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

          {errorMutacionTexto && (
            <p className="note red" role="alert">
              {errorMutacionTexto}
            </p>
          )}

          {consulta === null && !avisoFiltro ? (
            <p className="intro">
              Seleccione un tipo de registro o escriba un asunto, nota o número de registro y pulse
              «Buscar» para localizar el registro que desea vincular.
            </p>
          ) : busquedaQuery.isFetching ? (
            <p className="intro" role="status">
              Buscando registros…
            </p>
          ) : filas.length === 0 ? (
            <p className="intro">No se han encontrado registros con esos criterios.</p>
          ) : (
            <>
              <p className="resumen-conteo" role="status">
                Mostrando <strong>{filas.length}</strong> de{" "}
                <strong>
                  {(busquedaQuery.data?.total ?? filas.length).toLocaleString("es-ES")}
                </strong>{" "}
                registros
              </p>
              <Pendientes
                lugar="relacion-encontrados"
                etiqueta="Lo que falta con los registros encontrados"
              />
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
