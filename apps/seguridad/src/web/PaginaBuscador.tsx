import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useEffect, useMemo, useState } from "react";
import { useLocation, useNavigate, useSearchParams } from "react-router";
import {
  type ConsultaRegistros,
  construirQueryRegistros,
  ORDEN_REGISTROS,
  type OrdenRegistros,
  POR_PAGINA_DEFECTO,
} from "../shared/buscador";
import type { Me } from "../shared/me";
import { esIdTipoValido, obtenerTipo, ofreceValoresUsados } from "../shared/tipos";
import {
  descargarExcel,
  ErrorApi,
  fetchOpcionesTipo,
  fetchRegistros,
  fetchResumenRegistro,
  fetchTipos,
  rutaExportarRegistros,
  rutaExportarTipos,
} from "./api";
import { BarraFiltros, type BorradorFiltros } from "./buscador/BarraFiltros";
import { construirChipsFiltros } from "./buscador/formato";
import { ModalCatalogoTipos } from "./buscador/ModalCatalogoTipos";
import { PanelVistaRapida } from "./buscador/PanelVistaRapida";
import { TablaResultados } from "./buscador/TablaResultados";
import { DocumentosAyuda } from "./DocumentosAyuda";
import { ModalRegistro } from "./ficha/ModalRegistro";
import { Icon } from "./Icon";

function leerFiltrosDeUrl(params: URLSearchParams): ConsultaRegistros {
  const tipoCrudo = params.get("tipo");
  const tipoNum = tipoCrudo && /^\d+$/.test(tipoCrudo) ? Number(tipoCrudo) : undefined;
  const tipo = tipoNum !== undefined && esIdTipoValido(tipoNum) ? tipoNum : undefined;

  const ordenCrudo = params.get("orden") as OrdenRegistros | null;
  const orden: OrdenRegistros =
    ordenCrudo && ORDEN_REGISTROS.includes(ordenCrudo) ? ordenCrudo : "tipo_asc";

  const paginaCruda = Number(params.get("pagina") ?? "1");
  const pagina = Number.isInteger(paginaCruda) && paginaCruda >= 1 ? paginaCruda : 1;

  const porPaginaCruda = Number(params.get("porPagina") ?? String(POR_PAGINA_DEFECTO));
  const porPagina =
    Number.isInteger(porPaginaCruda) && porPaginaCruda >= 1 && porPaginaCruda <= 100
      ? porPaginaCruda
      : POR_PAGINA_DEFECTO;

  let campos: Record<string, string> = {};
  const camposRaw = params.get("campos");
  if (tipo !== undefined && camposRaw) {
    try {
      const parsed = JSON.parse(camposRaw) as unknown;
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
        const limpios: Record<string, string> = {};
        for (const [k, v] of Object.entries(parsed as Record<string, unknown>)) {
          if (typeof v === "string" && v.trim() !== "") limpios[k] = v.trim();
        }
        campos = limpios;
      }
    } catch {
      campos = {};
    }
  }

  return {
    tipo,
    q: params.get("q")?.trim() || undefined,
    asunto: params.get("asunto")?.trim() || undefined,
    notas: params.get("notas")?.trim() || undefined,
    desde: params.get("desde")?.trim() || undefined,
    hasta: params.get("hasta")?.trim() || undefined,
    tde: params.get("tde") === "1",
    tme: params.get("tme") === "1",
    tsol: params.get("tsol") === "1",
    tis: params.get("tis") === "1",
    campos,
    pagina,
    porPagina,
    orden,
  };
}

function aBorrador(filtros: ConsultaRegistros): BorradorFiltros {
  return {
    tipo: filtros.tipo,
    q: filtros.q ?? "",
    asunto: filtros.asunto ?? "",
    notas: filtros.notas ?? "",
    desde: filtros.desde ?? "",
    hasta: filtros.hasta ?? "",
    tde: filtros.tde,
    tme: filtros.tme,
    tsol: filtros.tsol,
    tis: filtros.tis,
    campos: { ...filtros.campos },
  };
}

function mensajeError(error: unknown): string {
  if (error instanceof ErrorApi && error.texto) return error.texto;
  return "No se ha podido completar la operación. Inténtelo de nuevo.";
}

/** Unified search + 21 type-specific advanced searches with Option C split-view quick preview. */
export function PaginaBuscador({ me }: { me: Me }) {
  const [searchParams, setSearchParams] = useSearchParams();
  const location = useLocation();
  const navigate = useNavigate();
  const modoAvanzada = searchParams.get("modo") === "avanzada";
  const filtros = useMemo(() => leerFiltrosDeUrl(searchParams), [searchParams]);
  const soloLectura = me.suplantacion?.modo === "ver";

  const [borrador, setBorrador] = useState<BorradorFiltros>(() => aBorrador(filtros));
  const [masFiltrosAbierto, setMasFiltrosAbierto] = useState(
    () =>
      modoAvanzada || Boolean(filtros.asunto || filtros.notas || filtros.desde || filtros.hasta),
  );
  const [catalogoAbierto, setCatalogoAbierto] = useState(false);
  /** The new record form, with the type that comes chosen, if any. */
  const [alta, setAlta] = useState<{ idTipo: number | undefined } | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const [seleccion, setSeleccion] = useState<{ idTipo: number; id: number } | null>(null);
  const [exportandoRegistros, setExportandoRegistros] = useState(false);
  const [exportandoTipos, setExportandoTipos] = useState(false);
  const [errorExportacion, setErrorExportacion] = useState<string | null>(null);

  useEffect(() => {
    const estado = location.state as { aviso?: string } | null;
    if (estado?.aviso) {
      setAviso(estado.aviso);
      navigate(`${location.pathname}${location.search}`, { replace: true, state: null });
    }
  }, [location.pathname, location.search, location.state, navigate]);

  useEffect(() => {
    setBorrador(aBorrador(filtros));
  }, [filtros]);

  useEffect(() => {
    if (modoAvanzada) setMasFiltrosAbierto(true);
  }, [modoAvanzada]);

  const tiposQuery = useQuery({
    queryKey: ["tipos"],
    queryFn: ({ signal }) => fetchTipos(signal),
    staleTime: 5 * 60_000,
  });

  const tipos = tiposQuery.data?.tipos ?? [];
  const tipoSeleccionado = useMemo(
    () => tipos.find((t) => t.id === borrador.tipo),
    [tipos, borrador.tipo],
  );
  const tipoAplicado = useMemo(
    () => tipos.find((t) => t.id === filtros.tipo),
    [tipos, filtros.tipo],
  );

  const opcionesQuery = useQuery({
    queryKey: ["tipos-opciones", borrador.tipo],
    queryFn: ({ signal }) => fetchOpcionesTipo(borrador.tipo as number, signal),
    enabled:
      borrador.tipo !== undefined &&
      Boolean(obtenerTipo(borrador.tipo)?.campos.some(ofreceValoresUsados)),
    staleTime: 60_000,
  });

  const registrosQuery = useQuery({
    queryKey: ["registros", filtros],
    queryFn: ({ signal }) => fetchRegistros(filtros, signal),
    placeholderData: keepPreviousData,
  });

  const resumenQuery = useQuery({
    queryKey: ["registro-resumen", seleccion?.idTipo, seleccion?.id],
    queryFn: ({ signal }) =>
      fetchResumenRegistro(seleccion?.idTipo as number, seleccion?.id as number, signal),
    enabled: seleccion !== null,
  });

  const aplicarFiltros = (siguientes: ConsultaRegistros, conservarModo = true) => {
    setErrorExportacion(null);
    const params = construirQueryRegistros(siguientes, true);
    if (conservarModo && modoAvanzada) params.set("modo", "avanzada");
    setSearchParams(params);
  };

  const actualizarFiltros = (cambios: Partial<ConsultaRegistros>) => {
    aplicarFiltros({ ...filtros, ...cambios });
  };

  const alBuscar = () => {
    aplicarFiltros({
      tipo: borrador.tipo,
      q: borrador.q.trim() || undefined,
      asunto: borrador.asunto.trim() || undefined,
      notas: borrador.notas.trim() || undefined,
      desde: borrador.desde || undefined,
      hasta: borrador.hasta || undefined,
      tde: borrador.tde,
      tme: borrador.tme,
      tsol: borrador.tsol,
      tis: borrador.tis,
      campos: borrador.tipo !== undefined ? borrador.campos : {},
      pagina: 1,
      porPagina: filtros.porPagina,
      orden: filtros.orden,
    });
  };

  const alSeleccionarTipo = (idTipo: number | undefined) => {
    const siguienteBorrador: BorradorFiltros = {
      ...borrador,
      tipo: idTipo,
      campos: {},
    };
    setBorrador(siguienteBorrador);
    aplicarFiltros({
      tipo: idTipo,
      q: siguienteBorrador.q.trim() || undefined,
      asunto: siguienteBorrador.asunto.trim() || undefined,
      notas: siguienteBorrador.notas.trim() || undefined,
      desde: siguienteBorrador.desde || undefined,
      hasta: siguienteBorrador.hasta || undefined,
      tde: siguienteBorrador.tde,
      tme: siguienteBorrador.tme,
      tsol: siguienteBorrador.tsol,
      tis: siguienteBorrador.tis,
      campos: {},
      pagina: 1,
      porPagina: filtros.porPagina,
      orden: filtros.orden,
    });
  };

  const alLimpiar = () => {
    setErrorExportacion(null);
    setSeleccion(null);
    const vacio: ConsultaRegistros = {
      tipo: undefined,
      q: undefined,
      asunto: undefined,
      notas: undefined,
      desde: undefined,
      hasta: undefined,
      tde: false,
      tme: false,
      tsol: false,
      tis: false,
      campos: {},
      pagina: 1,
      porPagina: filtros.porPagina,
      orden: "tipo_asc",
    };
    setBorrador(aBorrador(vacio));
    aplicarFiltros(vacio, true);
  };

  const alExportarRegistros = async () => {
    setErrorExportacion(null);
    setExportandoRegistros(true);
    try {
      await descargarExcel(rutaExportarRegistros(filtros), "registros-seguridad.xlsx");
    } catch (error) {
      setErrorExportacion(mensajeError(error));
    } finally {
      setExportandoRegistros(false);
    }
  };

  const alExportarTipos = async (ids: number[]) => {
    setErrorExportacion(null);
    setExportandoTipos(true);
    try {
      await descargarExcel(rutaExportarTipos(ids), "tipos-registro-seguridad.xlsx");
    } catch (error) {
      setErrorExportacion(mensajeError(error));
    } finally {
      setExportandoTipos(false);
    }
  };

  const chips = construirChipsFiltros(filtros, tipoAplicado, actualizarFiltros);

  const errorConsulta = tiposQuery.error ?? registrosQuery.error;

  return (
    <div className="buscador-pagina">
      <header className="buscador-cabecera">
        <div>
          <h1>{modoAvanzada ? "Búsqueda avanzada por tipo" : "Buscador unificado"}</h1>
          <p className="intro">
            {modoAvanzada
              ? "Seleccione uno de los 21 tipos de Seguridad para desplegar sus filtros específicos y consultar registros."
              : "Consulte registros en los 21 tipos de Seguridad, filtre por campos específicos y abra la vista rápida lateral."}
          </p>
        </div>
        {!soloLectura && (
          <div className="buscador-cabecera-acciones">
            <button
              type="button"
              className="btn pri btn-compacto"
              onClick={() => setAlta({ idTipo: filtros.tipo ?? seleccion?.idTipo })}
            >
              <Icon nombre="plus" tam="sm" />
              <span>Nuevo registro</span>
            </button>
          </div>
        )}
      </header>

      {aviso && (
        <div className="note grn aviso-estado" role="status">
          <span>{aviso}</span>
          <button
            type="button"
            className="btn-icono-sutil"
            onClick={() => setAviso(null)}
            aria-label="Cerrar aviso"
          >
            <Icon nombre="x" tam="sm" />
          </button>
        </div>
      )}

      <BarraFiltros
        borrador={borrador}
        tipos={tipos}
        tipoSeleccionado={tipoSeleccionado}
        opcionesTipo={opcionesQuery.data?.opciones}
        cargandoOpciones={opcionesQuery.isFetching}
        masFiltrosAbierto={masFiltrosAbierto}
        onCambiarMasFiltros={setMasFiltrosAbierto}
        onCambiarBorrador={(cambios) => setBorrador((prev) => ({ ...prev, ...cambios }))}
        onSeleccionarTipo={alSeleccionarTipo}
        onCambiarCampo={(clave, valor) =>
          setBorrador((prev) => {
            const campos = { ...prev.campos };
            if (valor.trim() === "") delete campos[clave];
            else campos[clave] = valor;
            return { ...prev, campos };
          })
        }
        onBuscar={alBuscar}
        onLimpiar={alLimpiar}
        onAbrirCatalogo={() => setCatalogoAbierto(true)}
        destacarTipo={modoAvanzada}
      />

      {modoAvanzada && <DocumentosAyuda pantalla="busqueda" tipo={filtros.tipo} />}

      {errorConsulta && (
        <p className="note red" role="alert">
          {mensajeError(errorConsulta)}
        </p>
      )}

      {errorExportacion && (
        <p className="note amb" role="alert">
          {errorExportacion}
        </p>
      )}

      <div className={seleccion ? "buscador-split con-detalle" : "buscador-split"}>
        <TablaResultados
          respuesta={registrosQuery.data}
          cargando={registrosQuery.isFetching}
          orden={filtros.orden}
          porPagina={filtros.porPagina}
          chips={chips}
          seleccion={seleccion}
          exportando={exportandoRegistros}
          onCambiarOrden={(orden) => actualizarFiltros({ orden, pagina: 1 })}
          onCambiarPorPagina={(porPagina) => actualizarFiltros({ porPagina, pagina: 1 })}
          onCambiarPagina={(pagina) => actualizarFiltros({ pagina })}
          onSeleccionarFila={(fila) => setSeleccion({ idTipo: fila.idTipo, id: fila.id })}
          onExportar={() => void alExportarRegistros()}
          onLimpiar={alLimpiar}
          onAbrirCatalogo={() => setCatalogoAbierto(true)}
        />

        {seleccion && (
          <PanelVistaRapida
            resumen={resumenQuery.data}
            cargando={resumenQuery.isFetching}
            error={resumenQuery.error ? mensajeError(resumenQuery.error) : undefined}
            onCerrar={() => setSeleccion(null)}
          />
        )}
      </div>

      <ModalCatalogoTipos
        abierto={catalogoAbierto}
        tipos={tipos}
        exportando={exportandoTipos}
        onCerrar={() => setCatalogoAbierto(false)}
        onElegirTipo={alSeleccionarTipo}
        onNuevoRegistro={soloLectura ? undefined : (idTipo) => setAlta({ idTipo })}
        onExportarTipos={(ids) => void alExportarTipos(ids)}
      />

      {!soloLectura && (
        <ModalRegistro
          abierto={alta !== null}
          modo="crear"
          idTipoInicial={alta?.idTipo}
          me={me}
          onCerrar={() => setAlta(null)}
        />
      )}
    </div>
  );
}
