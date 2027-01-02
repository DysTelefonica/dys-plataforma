import {
  keepPreviousData,
  useMutation,
  useQueries,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import { type FormEvent, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useLocation, useNavigate, useSearchParams } from "react-router";
import type { Me } from "../shared/auth";
import {
  type Consulta,
  type CriteriosBusqueda,
  criteriosPermitidos,
  type NodoBusqueda,
} from "../shared/busqueda";
import { MENSAJES, type ResultadoCambioTipo } from "../shared/cambiar-tipo";
import { mensajeResultado } from "../shared/e2e";
import { esTramitador } from "../shared/perfil";
import {
  ApiError,
  alternarE2e,
  eliminarExpediente,
  exportarInformeUnificado,
  exportarListaBusqueda,
  fetchBusqueda,
  fetchEstadoE2e,
  fetchHijosBusqueda,
  fetchMostrarEstado,
  fetchOpcionesBusqueda,
  fetchUltimoCambio,
  guardarMostrarEstado,
} from "./api";
import { BusquedaCriterios } from "./BusquedaCriterios";
import { BusquedaListas } from "./BusquedaListas";
import { BusquedaSeleccion, etiquetaDe } from "./BusquedaSeleccion";
import { refiltraTrasE2e } from "./busqueda-acciones";
import {
  criteriosActivos,
  escribirApi,
  escribirUrl,
  leerCriterios,
  limpiar,
  TODOS,
} from "./busqueda-criterios";
import {
  ESTADO_INICIAL,
  type Estado,
  estadoPara,
  type Lista,
  pulsar,
  rutaDe,
  totales,
  vistasDe,
} from "./busqueda-listas";
import {
  claveMostrarEstado,
  debeRegistrarPorDefecto,
  seGuarda,
  valorMostrado,
} from "./busqueda-mostrar-estado";
import { CambiarTipo } from "./CambiarTipo";
import { DialogoConsulta } from "./DialogoConsulta";
import { descargar } from "./descarga";
import { rolDe } from "./pendientes/lista";
import { Pendientes } from "./pendientes/Pendientes";
import { parametrosActuales } from "./url-actual";

const RETARDO_PALABRA_CLAVE = 400;
const n = (x: number) => x.toLocaleString("es-ES");
const TIPO_NUEVO: Record<ResultadoCambioTipo["tipo"], string> = {
  AM: "ahora es un Acuerdo Marco",
  C: "ahora es un Expediente individual",
  L: "ahora es un Lote",
  B: "ahora es un Contrato basado",
};

/** Búsqueda de expedientes (legacy `FormExpedientesGestion`): criterios arriba y tres columnas AM | Lotes | Basados. */
export function Busqueda({ me }: { me: Me }) {
  const [params, setParams] = useSearchParams();
  const { search } = useLocation();
  const navigate = useNavigate();
  const criterios = useMemo(
    () => criteriosPermitidos(leerCriterios(params), me.esAdmin),
    [params, me.esAdmin],
  );
  const activos = criteriosActivos(criterios, me.esAdmin);
  const [criteriosAbiertos, setCriteriosAbiertos] = useState(true);
  const queryClient = useQueryClient();
  // «Mostrar estado» es una preferencia por persona (la del sujeto): se carga al abrir y se guarda al pulsar.
  const claveEstado = claveMostrarEstado(me);
  const sujetoEstado = claveEstado.join("/");
  const { data: preferencia } = useQuery({ queryKey: claveEstado, queryFn: fetchMostrarEstado });
  const [eleccion, setEleccion] = useState<boolean | null>(null);
  const registrado = useRef<string | null>(null);
  const [errorEstado, setErrorEstado] = useState<string | null>(null);
  const mostrarEstado = valorMostrado(eleccion, preferencia?.mostrarEstado);
  const guardarEstado = useMutation({
    mutationFn: (valor: boolean) => guardarMostrarEstado(valor, me.suplantacion?.modo === "actuar"),
    onSuccess: (guardado) => queryClient.setQueryData(claveEstado, guardado),
    // Si no se pudo guardar, vuelve a lo que hay guardado y lo dice.
    onError: () => {
      setEleccion(null);
      setErrorEstado("No se ha podido guardar «Mostrar estado». Inténtelo de nuevo.");
    },
  });
  // Al cambiar de sujeto («Ver como», «Actuar como», salir) no se arrastra la elección de otro.
  // biome-ignore lint/correctness/useExhaustiveDependencies: se reinicia solo al cambiar el sujeto
  useEffect(() => {
    setEleccion(null);
    setErrorEstado(null);
    registrado.current = null;
  }, [sujetoEstado]);
  // Como el legacy al abrir (`RegistrarMostrarEstado("Sí")`): sin fila, se guarda «Sí» una vez por sujeto.
  // biome-ignore lint/correctness/useExhaustiveDependencies: `guardarEstado.mutate` es estable
  useEffect(() => {
    if (
      registrado.current === sujetoEstado ||
      !debeRegistrarPorDefecto(me, preferencia?.guardado)
    ) {
      return;
    }
    registrado.current = sujetoEstado;
    guardarEstado.mutate(true);
  }, [sujetoEstado, preferencia?.guardado, me]);
  const elegirEstado = (valor: boolean) => {
    if (guardarEstado.isPending) return; // un guardado a la vez: los pulsos rápidos no compiten
    setEleccion(valor);
    setErrorEstado(null);
    if (seGuarda(me)) guardarEstado.mutate(valor);
  };

  // Los criterios viven en la dirección: atrás/adelante y «Volver a la búsqueda» de la ficha los conservan.
  const cambiar = useCallback(
    (cambios: Partial<CriteriosBusqueda>, reemplazar = false) =>
      setParams(escribirUrl({ ...leerCriterios(parametrosActuales()), ...cambios }), {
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
  const clave = peticion.toString();
  const resultado = useQuery({
    queryKey: ["busqueda", me.usuario.id, clave],
    queryFn: () => fetchBusqueda(peticion),
    placeholderData: keepPreviousData,
  });
  const opciones = useQuery({
    queryKey: ["busqueda-opciones", me.usuario.id],
    queryFn: fetchOpcionesBusqueda,
    staleTime: 300_000,
  });
  // Pie «Última modificación por …» (`lblUltimaModificacion`): el servidor lo da solo a quien tramita; el legacy lo
  // pinta al abrir y lo repone tras cada cambio registrado (aquí, al abrir y tras Cambiar Tipo y Eliminar).
  const ultimoCambio = useQuery({
    queryKey: ["busqueda-ultimo-cambio", me.usuario.id],
    queryFn: fetchUltimoCambio,
    enabled: esTramitador(me.perfil),
  });
  const datos = resultado.data;
  const nodos = useMemo(() => datos?.nodos ?? [], [datos]);

  // Lo pulsado vale solo para los criterios con los que se hizo: al filtrar se limpia.
  const [guardado, setGuardado] = useState<{
    para: string;
    estado: Estado;
    /** Hijos traídos al pulsar que la búsqueda no devolvió (no cumplen los criterios). */
    extra: NodoBusqueda[];
  } | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const [errorHijos, setErrorHijos] = useState(false);
  const estado = estadoPara(guardado, clave);
  const extra = guardado?.para === clave ? guardado.extra : [];
  const conocidos = useMemo(
    () => new Map([...nodos, ...extra].map((n) => [n.id, n])),
    [nodos, extra],
  );
  const vistas = useMemo(() => vistasDe(nodos, estado), [nodos, estado]);
  const cuentas = totales(vistas);
  const ruta = useMemo(
    () => (estado.ultimo === null ? [] : rutaDe(conocidos, estado.ultimo)),
    [conocidos, estado.ultimo],
  );
  // Como el legacy, al pulsar un AM o un lote se leen sus hijos directos, estén o no en los criterios.
  const elegir = async (lista: Lista, id: number) => {
    const nodo = [...vistas.am, ...vistas.lo, ...vistas.ba].find((n) => n.id === id);
    if (nodo) await pulsarNodo(lista, nodo, nodos);
  };
  const pulsarNodo = async (lista: Lista, nodo: NodoBusqueda, base: readonly NodoBusqueda[]) => {
    const id = nodo.id;
    let hijos: NodoBusqueda[] = [];
    if (lista !== "ba") {
      setOcupado(true);
      setErrorHijos(false);
      try {
        hijos = (
          await queryClient.fetchQuery({
            queryKey: ["busqueda-hijos", me.usuario.id, id],
            queryFn: () => fetchHijosBusqueda(id),
          })
        ).nodos;
      } catch {
        setErrorHijos(true);
        return;
      } finally {
        setOcupado(false);
      }
    }
    setGuardado((previo) => {
      const previa =
        previo?.para === clave
          ? previo
          : { para: clave, estado: estadoPara(null, clave), extra: [] };
      const nuevos = [...previa.extra, ...hijos];
      const mapa = new Map([...base, ...nuevos].map((n) => [n.id, n]));
      return {
        para: clave,
        extra: nuevos,
        estado: pulsar(previa.estado, lista, nodo, { conocidos: mapa, hijos }),
      };
    });
  };

  // Cambiar Tipo (legacy `m_FormCambioTipo_CambioRealizado`): al terminar se vuelve a filtrar, así que
  // el legacy borra la selección y las listas se rellenan de nuevo con los criterios.
  const [cambiando, setCambiando] = useState<number | null>(null);
  const [hecho, setHecho] = useState<string | null>(null);
  const [bloqueo, setBloqueo] = useState<string | null>(null);
  const nodoCambiando = cambiando === null ? undefined : conocidos.get(cambiando);
  const tipoCambiado = (r: ResultadoCambioTipo) => {
    setCambiando(null);
    setGuardado(null);
    setHecho(`Tipo cambiado: ${TIPO_NUEVO[r.tipo]}.`);
    void queryClient.invalidateQueries({ queryKey: ["busqueda"] });
    void queryClient.invalidateQueries({ queryKey: ["busqueda-hijos"] });
    void queryClient.invalidateQueries({ queryKey: ["busqueda-ultimo-cambio"] });
    void queryClient.invalidateQueries({ queryKey: ["ficha"] });
  };

  // `CambiarTipo` del legacy: con derivados no se abre (por lista: un individual de la lista de AM
  // recibe el mensaje del AM); el servidor lo vuelve a comprobar.
  const abrirCambiarTipo = async (id: number) => {
    setHecho(null);
    setBloqueo(null);
    const nodo = conocidos.get(id);
    if (!nodo) return;
    if (nodo.tipo === "AM" || nodo.tipo === "C" || nodo.tipo === "L") {
      setOcupado(true);
      try {
        const { nodos: hijos } = await queryClient.fetchQuery({
          queryKey: ["busqueda-hijos", me.usuario.id, id],
          queryFn: () => fetchHijosBusqueda(id),
          staleTime: 0,
        });
        if (hijos.length > 0) {
          return setBloqueo(nodo.tipo === "L" ? MENSAJES.derivadosLote : MENSAJES.derivadosAM);
        }
      } catch {
        return setErrorHijos(true);
      } finally {
        setOcupado(false);
      }
    }
    setCambiando(id);
  };

  // Como el legacy tras borrar: se vuelve a filtrar (la selección se limpia) y, si el padre sigue
  // en su lista (lote → AM, basado → lote), se vuelve a pulsar para ver sus hijos al día.
  const eliminar = async (lista: Lista, id: number) => {
    const { idpadre } = await eliminarExpediente(id, me.suplantacion?.modo === "actuar");
    setGuardado(null);
    void queryClient.invalidateQueries({ queryKey: ["busqueda-hijos"] });
    void queryClient.invalidateQueries({ queryKey: ["busqueda"] });
    void queryClient.invalidateQueries({ queryKey: ["busqueda-ultimo-cambio"] });
    const listaPadre: Lista | null = lista === "lo" ? "am" : lista === "ba" ? "lo" : null;
    if (idpadre === null || listaPadre === null) return;
    try {
      const frescos = (
        await queryClient.fetchQuery({
          queryKey: ["busqueda", me.usuario.id, clave],
          queryFn: () => fetchBusqueda(peticion),
          staleTime: 0,
        })
      ).nodos;
      const padre = vistasDe(frescos, ESTADO_INICIAL)[listaPadre].find((n) => n.id === idpadre);
      if (padre) await pulsarNodo(listaPadre, padre, frescos);
    } catch {
      // El expediente ya está eliminado: si no se puede reseleccionar el padre, la búsqueda se recarga sola.
    }
  };

  // Enlazar a E2E / Desvincular de E2E (`EnlazarDesvincular`, Form_FormExpedientesGestion.cls:3773-3830):
  // el servidor alterna según el estado; se cuenta el resultado y el título del botón se refresca. AM y
  // Lotes vuelven a filtrar, para que el cambio entre en el criterio E2E activo; Basados no.
  const rolEscribe = esTramitador(me.perfil) && me.suplantacion?.modo !== "ver";
  const estadosE2e = useQueries({
    queries: (["am", "lo", "ba"] as const).map((lista) => {
      const id = estado.sel[lista];
      return {
        queryKey: ["e2e-estado", me.usuario.id, id],
        queryFn: () => fetchEstadoE2e(id as number),
        enabled: rolEscribe && id !== null,
      };
    }),
  });
  const enlazadoE2e = {
    am: estadosE2e[0]?.data?.enlazado,
    lo: estadosE2e[1]?.data?.enlazado,
    ba: estadosE2e[2]?.data?.enlazado,
  };
  const enlazarE2e = async (lista: Lista, id: number) => {
    setHecho(null);
    setBloqueo(null);
    const r = await alternarE2e(id, me.suplantacion?.modo === "actuar");
    setHecho(mensajeResultado(r));
    void queryClient.invalidateQueries({ queryKey: ["e2e-estado"] });
    if (!refiltraTrasE2e(lista)) return;
    setGuardado(null);
    void queryClient.invalidateQueries({ queryKey: ["busqueda"] });
    void queryClient.invalidateQueries({ queryKey: ["busqueda-hijos"] });
  };

  // Los Excel de la búsqueda (`ComandoExportarExcel*` e `ComandoInformeUnificado`) preguntan antes el
  // tipo de consulta (`FormEleccionTipoConsulta`): Simple o Completa. Con una lista, sus filas; sin ella,
  // el Informe Unificado de las tres.
  const [exportando, setExportando] = useState<number[] | "unificado" | null>(null);
  const exportar = useMutation({
    mutationFn: ({ que, consulta }: { que: number[] | "unificado"; consulta: Consulta }) =>
      que === "unificado"
        ? exportarInformeUnificado(
            peticion,
            {
              am: vistas.am.map((x) => x.id),
              lo: vistas.lo.map((x) => x.id),
              ba: vistas.ba.map((x) => x.id),
            },
            consulta,
          )
        : exportarListaBusqueda(que, consulta),
    onSuccess: ({ blob, nombre }) => {
      descargar(blob, nombre);
      setBloqueo(null);
      setHecho(`Excel descargado: ${nombre}.`);
    },
    onError: (fallo) => {
      setHecho(null);
      setBloqueo(
        fallo instanceof ApiError
          ? fallo.message
          : "No se ha podido generar el Excel. Inténtelo de nuevo.",
      );
    },
  });
  const abrir = (id: number) => navigate(`/expedientes/${id}`, { state: { busqueda: search } });
  const rol = {
    tramitador: esTramitador(me.perfil),
    verComo: me.suplantacion?.modo === "ver",
  };
  const elegido = ruta[ruta.length - 1];
  const anuncio = datos
    ? `Acuerdos Marco e individuales: ${cuentas.am}. Lotes: ${cuentas.lo}. Basados: ${cuentas.ba}. ${
        elegido ? `Selección: ${etiquetaDe(elegido)}.` : "Sin selección."
      }`
    : "";

  return (
    <div className="bq-pg" data-criterios={criteriosAbiertos ? "abiertos" : "plegados"}>
      <div className="ph bq-ph">
        <h1>Búsqueda de expedientes</h1>
        <div className="bq-acts">
          <fieldset className="bq-modo">
            <legend className="bq-cl">Mostrar estado</legend>
            <div className="seg">
              <label>
                <input
                  type="radio"
                  name="bq-modo"
                  checked={mostrarEstado}
                  disabled={guardarEstado.isPending}
                  onChange={() => elegirEstado(true)}
                />
                Sí
              </label>
              <label>
                <input
                  type="radio"
                  name="bq-modo"
                  checked={!mostrarEstado}
                  disabled={guardarEstado.isPending}
                  onChange={() => elegirEstado(false)}
                />
                No
              </label>
            </div>
          </fieldset>
          {errorEstado && (
            <p className="err" role="alert">
              {errorEstado}
            </p>
          )}
          <button
            type="button"
            className="btn"
            disabled={cuentas.total === 0 || exportar.isPending}
            title="Va a generar un excel partiendo de los registros padres con los hijos en sus posiciones correspondientes"
            onClick={() => setExportando("unificado")}
          >
            Informe Unificado
          </button>
          <ul className="bq-tally num" aria-label="Contadores de resultados">
            <li>
              AMS <b>{n(cuentas.am)}</b>
            </li>
            <li>
              LOTES <b>{n(cuentas.lo)}</b>
            </li>
            <li>
              CBS <b>{n(cuentas.ba)}</b>
            </li>
            <li className="bq-tot">
              TOT <b>{n(cuentas.total)}</b>
            </li>
          </ul>
        </div>
      </div>
      <BusquedaCriterios
        criterios={criterios}
        activos={activos}
        esAdmin={me.esAdmin}
        opciones={opciones.data}
        opcionesError={opciones.isError}
        texto={texto}
        alEscribir={setTexto}
        alAplicarTexto={aplicarTexto}
        cambiar={cambiar}
        alRestablecer={() => reiniciar(limpiar())}
        alQuitarTodos={() => reiniciar(TODOS)}
        alPlegar={setCriteriosAbiertos}
      />
      {errorHijos && (
        <p className="err" role="alert">
          No se han podido cargar los elementos de esa fila.
        </p>
      )}
      {resultado.isError ? (
        <p className="err" role="alert">
          No se ha podido hacer la búsqueda.
        </p>
      ) : !datos ? (
        <p className="cargando">Cargando…</p>
      ) : (
        <BusquedaListas
          conocidos={conocidos}
          vistas={vistas}
          seleccion={estado.sel}
          mostrarEstado={mostrarEstado}
          rol={rol}
          conCriterios={activos.length > 0}
          cargando={resultado.isPlaceholderData || ocupado}
          alElegir={elegir}
          alQuitar={() => setGuardado(null)}
          alAbrir={abrir}
          alCambiarTipo={abrirCambiarTipo}
          alEliminar={eliminar}
          enlazadoE2e={enlazadoE2e}
          alEnlazarE2e={enlazarE2e}
          alExportar={setExportando}
        />
      )}
      {exportando !== null && (
        <DialogoConsulta
          onEjecutar={(consulta) => {
            exportar.mutate({ que: exportando, consulta });
            setExportando(null);
          }}
          onCerrar={() => setExportando(null)}
        />
      )}
      {bloqueo && (
        <p className="err" role="alert">
          {bloqueo}
        </p>
      )}
      {hecho && (
        <p className="ct-ok" role="status">
          {hecho}
        </p>
      )}
      {nodoCambiando && (
        <CambiarTipo
          nodo={nodoCambiando}
          conocidos={conocidos}
          actuando={me.suplantacion?.modo === "actuar"}
          onCerrar={() => setCambiando(null)}
          onHecho={tipoCambiado}
        />
      )}
      <BusquedaSeleccion ruta={ruta} alAbrir={abrir} alQuitar={() => setGuardado(null)} />
      <Pendientes etiqueta="Próximamente en la búsqueda" lugar="busqueda" rol={rolDe(me)} />
      {ultimoCambio.data?.texto != null && <p className="bq-ultimo">{ultimoCambio.data.texto}</p>}
      <div className="sr" role="status" aria-live="polite">
        {anuncio}
      </div>
    </div>
  );
}
