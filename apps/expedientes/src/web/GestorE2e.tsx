import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { type KeyboardEvent, useEffect, useRef, useState } from "react";
import type { Me } from "../shared/auth";
import {
  type FilaEnlace,
  type MiembroFamilia,
  MODOS_ENLACES,
  type ModoEnlaces,
} from "../shared/e2e-gestor";
import { esTramitador } from "../shared/perfil";
import {
  ApiError,
  desvincularGestorE2e,
  exportarAhoraE2e,
  fetchColaE2e,
  fetchEnlacesE2e,
  fetchFamiliaE2e,
  generarJsonE2e,
} from "./api";
import { Dialogo } from "./Dialogo";
import { ColaPanel, type SeccionCola, SinDato } from "./GestorE2eCola";
import {
  estadoAcciones,
  fechaE2e,
  nombreDescarga,
  textoConfirmarDesvincular,
  textoContadorEnlaces,
  textoHijos,
} from "./gestor-e2e";
import { Icon } from "./Icon";
import { SinAcceso } from "./SinAcceso";

const NOMBRE_MODO: Record<ModoEnlaces, string> = {
  activos: "Activos",
  historico: "Histórico",
  todos: "Todos",
};
const TIPO_FAMILIA: Record<NonNullable<MiembroFamilia["tipo"]>, [string, string]> = {
  acuerdo_marco: ["AM", "t-am"],
  lote: ["L", "t-l"],
  basado: ["B", "t-b"],
  expediente: ["E", "t-e"],
};
const ERROR_GENERICO = "No se ha podido completar la operación. Inténtelo de nuevo.";

type Mensaje = { tipo: "ok" | "err"; texto: string; historico?: boolean };

const textoError = (error: unknown) => (error instanceof ApiError ? error.message : ERROR_GENERICO);

/** Descarga un blob con el nombre dado (como la bandeja y los resultados del catálogo). */
function descargar(blob: Blob, nombre: string) {
  const url = URL.createObjectURL(blob);
  const enlace = document.createElement("a");
  enlace.href = url;
  enlace.download = nombre;
  enlace.click();
  URL.revokeObjectURL(url);
}

/**
 * Gestor E2E (legacy `Form_FormE2EGestionEnlaces`): los enlaces raíz con E2E arriba y la cola de exportación
 * siempre a la vista debajo. Solo para tramitadores (`EsAdministrador` del legacy). En «Ver como» se ve todo
 * sin poder actuar; «Actuando como», cada escritura lleva su confirmación.
 */
export function GestorE2e({ me }: { me: Me }) {
  const tramitador = esTramitador(me.perfil);
  const verComo = me.suplantacion?.modo === "ver";
  const actuando = me.suplantacion?.modo === "actuar";
  const cliente = useQueryClient();

  const [modo, setModo] = useState<ModoEnlaces>("activos");
  const [texto, setTexto] = useState("");
  const [q, setQ] = useState("");
  const [seleccion, setSeleccion] = useState<number | null>(null);
  const [mensaje, setMensaje] = useState<Mensaje | null>(null);
  const [confirmando, setConfirmando] = useState(false);
  const [seccion, setSeccion] = useState<SeccionCola>("ahora");
  const [nuevo, setNuevo] = useState<number | null>(null);
  const [actualizada, setActualizada] = useState("");

  // La búsqueda se lanza al dejar de escribir.
  useEffect(() => {
    const t = setTimeout(() => setQ(texto.trim()), 300);
    return () => clearTimeout(t);
  }, [texto]);

  const enlaces = useQuery({
    queryKey: ["e2e", "enlaces", me.usuario.id, modo, q],
    queryFn: () => fetchEnlacesE2e(modo, q || undefined),
    enabled: tramitador,
    placeholderData: keepPreviousData,
  });
  const filas = enlaces.data?.filas ?? [];
  const fila = filas.find((f) => f.idEnlace === seleccion) ?? null;

  const familia = useQuery({
    queryKey: ["e2e", "familia", me.usuario.id, fila?.idExpediente],
    queryFn: () => fetchFamiliaE2e(fila?.idExpediente as number),
    enabled: tramitador && fila !== null,
  });
  const cola = useQuery({
    queryKey: ["e2e", "cola", me.usuario.id],
    queryFn: fetchColaE2e,
    enabled: tramitador,
  });

  const refrescarCola = async () => {
    const r = await cola.refetch();
    if (r.data) setActualizada(`Cola actualizada a las ${r.data.generadoEl.slice(11, 19)}`);
  };
  const recargarEnlaces = () => cliente.invalidateQueries({ queryKey: ["e2e", "enlaces"] });

  const exportar = useMutation({
    mutationFn: (id: number) => exportarAhoraE2e(id, actuando),
    onSuccess: async (r) => {
      setMensaje({
        tipo: "ok",
        texto: `${r.mensaje} Fila ${r.idCola} de la cola, con ${r.miembros} ${r.miembros === 1 ? "expediente" : "expedientes"}, en estado «Pendiente».`,
      });
      setSeccion("ahora");
      setNuevo(r.idCola);
      await Promise.all([
        refrescarCola(),
        recargarEnlaces(),
        cliente.invalidateQueries({ queryKey: ["e2e", "familia"] }),
      ]);
    },
    onError: (e) => setMensaje({ tipo: "err", texto: textoError(e) }),
  });

  const json = useMutation({
    mutationFn: async (id: number) => {
      const { blob, contentDisposition } = await generarJsonE2e(id, actuando);
      const nombre = nombreDescarga(contentDisposition, id);
      descargar(blob, nombre);
      return nombre;
    },
    onSuccess: async (nombre) => {
      setMensaje({ tipo: "ok", texto: `JSON generado: ${nombre} (descargado en su navegador).` });
      // «Generar JSON» guarda los ordinales que faltaban: la lista y la familia los reflejan.
      await Promise.all([
        recargarEnlaces(),
        cliente.invalidateQueries({ queryKey: ["e2e", "familia"] }),
      ]);
    },
    onError: (e) => setMensaje({ tipo: "err", texto: textoError(e) }),
  });

  const desvincular = useMutation({
    mutationFn: (id: number) => desvincularGestorE2e(id, actuando),
    onSuccess: async (r) => {
      setConfirmando(false);
      setSeleccion(null);
      setMensaje({ tipo: "ok", texto: r.mensaje, historico: true });
      await Promise.all([
        recargarEnlaces(),
        cliente.invalidateQueries({ queryKey: ["e2e", "familia"] }),
      ]);
    },
    onError: (e) => {
      setConfirmando(false);
      setMensaje({ tipo: "err", texto: textoError(e) });
    },
  });

  if (!tramitador) return <SinAcceso titulo="Solo para personas tramitadoras" />;

  const ocupado = exportar.isPending || json.isPending || desvincular.isPending;
  const acc = estadoAcciones({
    verComo,
    fila,
    familia: familia.data
      ? { miembros: familia.data.miembros.length, enlazados: familia.data.enlazados }
      : undefined,
  });
  const elegir = (id: number) => {
    setSeleccion(id);
    setMensaje(null);
  };
  const cambiarModo = (m: ModoEnlaces) => {
    setModo(m);
    setMensaje(null);
  };
  const teclas = (e: KeyboardEvent<HTMLTableRowElement>, f: FilaEnlace) => {
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      elegir(f.idEnlace);
    } else if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      const vecino =
        e.key === "ArrowDown"
          ? e.currentTarget.nextElementSibling
          : e.currentTarget.previousElementSibling;
      if (vecino instanceof HTMLElement) {
        e.preventDefault();
        vecino.focus();
      }
    }
  };
  const vacioSinFiltro = enlaces.data && filas.length === 0 && !q && modo === "todos";

  return (
    <div className="ge">
      <div className="ph">
        <div>
          <h1>Gestor E2E</h1>
          <p className="ph-sub">Exporte un enlace y vea al instante cómo entra en la cola</p>
        </div>
      </div>

      {mensaje && (
        <div
          className={`ge-msg ${mensaje.tipo}`}
          role={mensaje.tipo === "err" ? "alert" : "status"}
        >
          <Icon nombre={mensaje.tipo === "err" ? "alert" : "check"} />
          <p>
            {mensaje.texto}
            {mensaje.historico && (
              <>
                {" "}
                <button
                  className="lnk"
                  type="button"
                  onClick={() => {
                    setModo("historico");
                    setMensaje(null);
                  }}
                >
                  Ver en Histórico
                </button>
              </>
            )}
          </p>
          <button
            className="x"
            type="button"
            aria-label="Cerrar mensaje"
            onClick={() => setMensaje(null)}
          >
            <Icon nombre="x" tam="sm" />
          </button>
        </div>
      )}

      <section className="card ge-top" aria-labelledby="ge-h-enl">
        <div className="ge-hd">
          <h2 className="cl big" id="ge-h-enl">
            GESTIÓN DE ENLACES E2E
          </h2>
          <search className="ge-tb">
            <form
              className="ge-tf"
              aria-label="Buscar enlaces"
              onSubmit={(e) => e.preventDefault()}
            >
              <fieldset className="g1">
                <legend className="cl">Mostrar</legend>
                <div className="seg">
                  {MODOS_ENLACES.map((m) => (
                    <label key={m}>
                      <input
                        type="radio"
                        name="ge-modo"
                        value={m}
                        checked={modo === m}
                        onChange={() => cambiarModo(m)}
                      />
                      {NOMBRE_MODO[m]}
                    </label>
                  ))}
                </div>
              </fieldset>
              <div className="g1 grow">
                <label className="cl" htmlFor="ge-q">
                  Buscar
                </label>
                <div className="sin">
                  <Icon nombre="search" tam="sm" />
                  <input
                    className="ctl"
                    id="ge-q"
                    type="search"
                    placeholder="Título, nemotécnico, código exacto o id"
                    value={texto}
                    onChange={(e) => setTexto(e.target.value)}
                    autoComplete="off"
                    maxLength={200}
                  />
                </div>
              </div>
              <p className="cnt">
                <span className="num" aria-live="polite">
                  {enlaces.data ? textoContadorEnlaces(filas.length) : ""}
                </span>{" "}
                · Orden: F. alta, más reciente primero
              </p>
            </form>
          </search>
        </div>

        <div className="ge-lw">
          {enlaces.isError ? (
            <p className="ge-vac" role="alert">
              <b>No se ha podido cargar la lista de enlaces.</b>
            </p>
          ) : !enlaces.data ? (
            <p className="ge-vac">Cargando enlaces…</p>
          ) : filas.length === 0 ? (
            <div className="ge-vac">
              <b>
                {q
                  ? `Ningún enlace coincide con «${q}»`
                  : vacioSinFiltro
                    ? "Todavía no hay expedientes enlazados con E2E"
                    : "No hay enlaces en este modo"}
              </b>
              {vacioSinFiltro
                ? "Enlace un expediente desde la búsqueda de expedientes con «Enlazar a E2E» y aparecerá aquí."
                : `Modo: ${NOMBRE_MODO[modo]}. ${q ? "Pruebe con otro título, nemotécnico, código exacto o id." : ""}`}
              {q && (
                <button
                  className="btn mini"
                  type="button"
                  onClick={() => {
                    setTexto("");
                    setQ("");
                  }}
                >
                  Limpiar la búsqueda
                </button>
              )}
            </div>
          ) : (
            <table className="ge-tabla ge-sel" aria-label="Enlaces E2E (expedientes raíz)">
              <thead>
                <tr>
                  <th scope="col">Nemotécnico</th>
                  <th scope="col" className="tt">
                    Título
                  </th>
                  <th scope="col" className="r">
                    Ordinal
                  </th>
                  <th scope="col">F. alta</th>
                  <th scope="col">F. baja</th>
                  <th scope="col">Motivo</th>
                </tr>
              </thead>
              <tbody>
                {filas.map((f) => (
                  <tr
                    key={f.idEnlace}
                    tabIndex={0}
                    aria-current={f.idEnlace === seleccion ? "true" : undefined}
                    onClick={() => elegir(f.idEnlace)}
                    onKeyDown={(e) => teclas(e, f)}
                  >
                    <td>
                      {f.nemotecnico ? (
                        <b>{f.nemotecnico}</b>
                      ) : (
                        <SinDato lectura="Sin nemotécnico" />
                      )}
                    </td>
                    <td className="tt" title={f.titulo ?? undefined}>
                      {f.titulo ?? <SinDato lectura="Sin título" />}
                    </td>
                    <td className="r num">{f.ordinal ?? <SinDato lectura="Sin ordinal" />}</td>
                    <td className="num">{fechaE2e(f.fechaAlta)}</td>
                    <td className="num">
                      {fechaE2e(f.fechaBaja) ?? <SinDato lectura="Sin baja" />}
                    </td>
                    <td title={f.motivoBaja ?? undefined}>
                      {f.motivoBaja ?? <SinDato lectura="Sin motivo" />}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>

        <div className="ge-foot">
          <div className="ge-fl">
            <p className="famn" aria-live="polite">
              {fila ? textoHijos(fila.hijos) : "Familia: —"}
            </p>
            {fila && familia.data && (
              <details className="ge-mm">
                <summary>Ver miembros</summary>
                <div className="ge-mmp">
                  <p className="eyebrow">
                    {familia.data.miembros.length}{" "}
                    {familia.data.miembros.length === 1 ? "expediente" : "expedientes"} en la
                    exportación
                  </p>
                  <ul className="ge-fam">
                    {familia.data.miembros.map((m) => {
                      const [letra, clase] = m.tipo ? TIPO_FAMILIA[m.tipo] : ["?", "t-e"];
                      return (
                        <li key={m.idExpediente} data-d={Math.min(m.nivel, 2)}>
                          <span className={`tipo ${clase}`}>{letra}</span>
                          <span className="tx" title={m.titulo ?? undefined}>
                            {m.titulo ?? m.nemotecnico ?? `Expediente ${m.idExpediente}`}
                          </span>
                          <span className="ord num" title="Ordinal E2E">
                            {m.ordinal === null ? (
                              <SinDato lectura="Sin ordinal" />
                            ) : (
                              `#${m.ordinal}`
                            )}
                          </span>
                        </li>
                      );
                    })}
                  </ul>
                </div>
              </details>
            )}
            {fila && familia.isError && (
              <span className="why">No se ha podido cargar la familia.</span>
            )}
          </div>
          <p className="why" id="ge-why">
            <Icon nombre={acc.icono} tam="sm" />
            <span>{acc.motivo}</span>
          </p>
          <div className="ge-acts">
            <button
              className="btn dng"
              type="button"
              disabled={!acc.desvincular || !familia.data || ocupado}
              aria-describedby="ge-why"
              onClick={() => {
                setMensaje(null);
                setConfirmando(true);
              }}
            >
              <Icon nombre="unlink" tam="sm" />
              Desvincular
            </button>
            <button
              className="btn pri"
              type="button"
              disabled={!acc.exportar || ocupado}
              aria-describedby="ge-why"
              onClick={() => {
                setMensaje(null);
                if (fila) exportar.mutate(fila.idExpediente);
              }}
            >
              <Icon nombre="send" tam="sm" />
              Exportar a E2E ahora
            </button>
            <button
              className="btn"
              type="button"
              disabled={!acc.json || ocupado}
              aria-describedby="ge-why"
              onClick={() => {
                setMensaje(null);
                if (fila) json.mutate(fila.idExpediente);
              }}
            >
              <Icon nombre="download" tam="sm" />
              Generar JSON
            </button>
          </div>
        </div>
      </section>

      <ColaPanel
        panel={cola.data}
        cargando={cola.isFetching}
        error={cola.isError}
        seccion={seccion}
        onSeccion={setSeccion}
        nuevo={nuevo}
        onRefrescar={() => {
          setNuevo(null);
          void refrescarCola();
        }}
        actualizada={actualizada}
      />

      {confirmando && fila && familia.data && (
        <ConfirmarDesvincular
          texto={textoConfirmarDesvincular(fila.nemotecnico, familia.data.enlazados)}
          ocupado={desvincular.isPending}
          onConfirmar={() => desvincular.mutate(fila.idExpediente)}
          onCancelar={() => setConfirmando(false)}
        />
      )}
    </div>
  );
}

function ConfirmarDesvincular({
  texto,
  ocupado,
  onConfirmar,
  onCancelar,
}: {
  texto: string;
  ocupado: boolean;
  onConfirmar: () => void;
  onCancelar: () => void;
}) {
  const cancelar = useRef<HTMLButtonElement>(null);
  useEffect(() => cancelar.current?.focus(), []);
  return (
    <Dialogo titulo="¿Desvincular de E2E?" descripcion={texto} icono="unlink" onCerrar={onCancelar}>
      <div className="dfoot">
        <button type="button" className="btn" onClick={onCancelar} ref={cancelar}>
          Cancelar
        </button>
        <button type="button" className="btn pri dng" disabled={ocupado} onClick={onConfirmar}>
          Desvincular
        </button>
      </div>
    </Dialogo>
  );
}
