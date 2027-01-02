import { keepPreviousData, useQuery, useQueryClient } from "@tanstack/react-query";
import { type DragEvent, type KeyboardEvent, useEffect, useId, useRef, useState } from "react";
import type { RespuestaEmpresa } from "../shared/entidades";
import type { Suministradores as Arbol, Ficha, NodoSuministrador } from "../shared/ficha";
import { esTramitador } from "../shared/perfil";
import { type EmpresaCatalogo, MAX_EMPRESAS_CATALOGO } from "../shared/suministradores";
import {
  ApiError,
  colocarEmpresa,
  crearEmpresa,
  editarEmpresa,
  fetchEmpresa,
  fetchEmpresas,
  fetchMe,
  moverEmpresa,
  quitarEmpresa,
} from "./api";
import { Dialogo } from "./Dialogo";
import { FormularioEmpresa } from "./EntidadesEdicion";
import {
  type AccionDestino,
  buscarNodo,
  contarEmpresas,
  DEPENDENCIAS,
  etiquetaUte,
  evaluarDestino,
  idsDelArbol,
  nombreUte,
  nombreVisible,
  type Posicion,
  padreDe,
  posicionesParaAnadir,
  posicionesParaMover,
  principales,
  puedeQuitar,
  rolDelNodo,
  textoCuenta,
} from "./ficha-suministradores";
import { Icon } from "./Icon";
import type { Rol } from "./pendientes/lista";
import { Pendientes } from "./pendientes/Pendientes";

const ICONOS_EMPRESA = {
  org: "M4 21V8l8-5 8 5v13M9 21v-6h6v6M9 10h.01M12 10h.01M15 10h.01",
  empresa: "M3 21V10l6 3V10l6 3V6h3l3 1v14zM7 17h2M12 17h2M17 17h2",
  propia:
    "M9 4.8a3.2 3.2 0 1 0 0 6.4a3.2 3.2 0 1 0 0-6.4zM3 20c0-3.3 2.7-6 6-6s6 2.7 6 6M16 5.2a3.2 3.2 0 0 1 0 5.6M18 14.3c1.8.8 3 2.8 3 5.7",
  ute: "M9 6.5a5.5 5.5 0 1 0 0 11a5.5 5.5 0 1 0 0-11zM15 6.5a5.5 5.5 0 1 0 0 11a5.5 5.5 0 1 0 0-11z",
} as const;

function IconoEmpresa({ tipo, clase }: { tipo: keyof typeof ICONOS_EMPRESA; clase?: string }) {
  return (
    <span className={`fi-eic ${clase ?? ""}`.trim()}>
      <svg
        className="ic sm"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
        focusable="false"
      >
        <path d={ICONOS_EMPRESA[tipo]} />
      </svg>
    </span>
  );
}

function IconoAgarre() {
  return (
    <span className="fs-grip" aria-hidden="true">
      <svg
        width="14"
        height="14"
        viewBox="0 0 24 24"
        fill="currentColor"
        aria-hidden="true"
        focusable="false"
      >
        <circle cx="9" cy="6" r="1.6" />
        <circle cx="15" cy="6" r="1.6" />
        <circle cx="9" cy="12" r="1.6" />
        <circle cx="15" cy="12" r="1.6" />
        <circle cx="9" cy="18" r="1.6" />
        <circle cx="15" cy="18" r="1.6" />
      </svg>
    </span>
  );
}

const CLASE_ROL = (nodo: NodoSuministrador, padre: NodoSuministrador | null) =>
  padre ? "b-gry" : nodo.principal ? "b-grn" : "b-blu";

const CONSEJO_REPOSO =
  "Arrastre una empresa sobre el Órgano (contratista principal) o sobre una tarjeta (suministrador).";

/** Qué se está colocando o arrastrando: una empresa del catálogo o una relación del árbol. */
type Colocando =
  | { tipo: "anadir"; empresa: EmpresaCatalogo }
  | { tipo: "mover"; nodo: NodoSuministrador };

type EstadoFranja = {
  tipo: "idle" | "active" | "ok" | "err";
  texto: string;
};

const accionDe = (item: Colocando): AccionDestino =>
  item.tipo === "anadir"
    ? { tipo: "anadir", empresaId: item.empresa.id }
    : { tipo: "mover", nodoId: item.nodo.id };

type ContextoArbol = {
  raices: NodoSuministrador[];
  puedeEditar: boolean;
  ocupado: boolean;
  seleccionado: number | "root" | null;
  colocando: Colocando | null;
  huecos: Map<number | null, Posicion>;
  arrastrando: Colocando | null;
  sobreDestino: number | null | undefined;
  onSeleccionar: (id: number | "root") => void;
  onColocar: (posicion: Posicion) => void;
  onDragStartNodo: (nodo: NodoSuministrador, evento: DragEvent) => void;
  onDragEnd: () => void;
  onDragOverDestino: (idpadre: number | null, evento: DragEvent) => void;
  onDragLeaveDestino: (idpadre: number | null, evento: DragEvent) => void;
  onDropDestino: (idpadre: number | null, evento: DragEvent) => void;
};

function Nodo({
  nodo,
  padre,
  ctx,
}: {
  nodo: NodoSuministrador;
  padre: NodoSuministrador | null;
  ctx: ContextoArbol;
}) {
  const ute = padre ? null : etiquetaUte(nodo, ctx.raices);
  const nombre = nombreVisible(nodo);
  const seleccionada = ctx.seleccionado === nodo.id;
  const moviendo =
    (ctx.colocando?.tipo === "mover" && ctx.colocando.nodo.id === nodo.id) ||
    (ctx.arrastrando?.tipo === "mover" && ctx.arrastrando.nodo.id === nodo.id);
  const hueco = ctx.puedeEditar ? ctx.huecos.get(nodo.id) : undefined;
  const evalArrastre =
    ctx.puedeEditar && ctx.arrastrando
      ? evaluarDestino(ctx.raices, accionDe(ctx.arrastrando), nodo.id)
      : null;
  const esHover = ctx.sobreDestino === nodo.id && evalArrastre !== null;
  const esDestinoListo =
    Boolean(hueco) || (Boolean(evalArrastre?.valido) && ctx.sobreDestino !== nodo.id);

  const clases = [
    "fi-nodo",
    "fs-card",
    seleccionada ? "sel" : "",
    moviendo ? "mov" : "",
    esDestinoListo ? "drop-target-ready" : "",
    esHover ? (evalArrastre.valido ? "drop-over" : "drop-bad") : "",
  ]
    .filter(Boolean)
    .join(" ");

  const tecladoTarjeta = (evento: KeyboardEvent) => {
    if (evento.key === "Enter" || evento.key === " ") {
      evento.preventDefault();
      ctx.onSeleccionar(nodo.id);
    }
  };

  return (
    <li>
      {/* biome-ignore lint/a11y/useSemanticElements: la tarjeta admite arrastre directo y contiene botones secundarios */}
      <div
        className={clases}
        role="button"
        tabIndex={0}
        aria-pressed={seleccionada}
        data-nodo={nodo.id}
        data-foco={`nodo-${nodo.id}`}
        draggable={ctx.puedeEditar && !ctx.ocupado}
        onClick={() => ctx.onSeleccionar(nodo.id)}
        onKeyDown={tecladoTarjeta}
        onDragStart={(e) => ctx.onDragStartNodo(nodo, e)}
        onDragEnd={ctx.onDragEnd}
        onDragOver={(e) => ctx.onDragOverDestino(nodo.id, e)}
        onDragLeave={(e) => ctx.onDragLeaveDestino(nodo.id, e)}
        onDrop={(e) => ctx.onDropDestino(nodo.id, e)}
      >
        <IconoEmpresa
          tipo={nodo.empresaPropia ? "propia" : "empresa"}
          clase={nodo.empresaPropia ? "propia" : undefined}
        />
        <span className="fi-txt">
          <span>
            <b className="fi-nemo">{nombre}</b>
            {nombre !== nodo.nombre && ` · ${nodo.nombre}`}
          </span>
          <span className="fi-tags">
            <span className={`badge ${CLASE_ROL(nodo, padre)}`}>{rolDelNodo(nodo, padre)}</span>
            {ute && <span className="badge b-blu">{ute}</span>}
            {nodo.empresaPropia && <span className="badge b-amb">Empresa del grupo</span>}
            {nodo.hijos.length > 0 && (
              <span className="badge b-gry">
                {nodo.hijos.length} {nodo.hijos.length === 1 ? "subcontrata" : "subcontratas"}
              </span>
            )}
            <span className="sub num">
              <span className="sr">CIF </span>
              {nodo.cif}
            </span>
          </span>
        </span>
        {esHover && evalArrastre && (
          <span className={`fs-role-cue${evalArrastre.valido ? "" : " bad"}`}>
            {evalArrastre.valido ? evalArrastre.etiquetaSuelta : evalArrastre.motivo}
          </span>
        )}
        {hueco && !esHover && (
          <button
            type="button"
            className="btn mini pri fs-place-btn"
            data-hueco="nodo"
            disabled={ctx.ocupado}
            aria-label={hueco.etiqueta}
            onClick={(e) => {
              e.stopPropagation();
              ctx.onColocar(hueco);
            }}
          >
            Colocar aquí
          </button>
        )}
      </div>
      {nodo.hijos.length > 0 && (
        <ul aria-label={`Suministradores de ${nombre}`}>
          {nodo.hijos.map((h) => (
            <Nodo key={h.id} nodo={h} padre={nodo} ctx={ctx} />
          ))}
        </ul>
      )}
    </li>
  );
}

/** Filtro que fija el alta de una empresa nueva: el nombre en el buscador y «Nuestras Empresas» desmarcada. */
type FiltroImpuesto = { nombre: string };

function BuscadorLateral({
  ocupado,
  colocando,
  arrastrandoId,
  filtro,
  onElegir,
  onNuevo,
  onDragStart,
  onDragEnd,
}: {
  ocupado: boolean;
  colocando: Colocando | null;
  arrastrandoId: number | null;
  /** Cada alta trae un objeto nuevo, aunque el nombre se repita. */
  filtro: FiltroImpuesto | null;
  onElegir: (empresa: EmpresaCatalogo) => void;
  onNuevo: () => void;
  onDragStart: (empresa: EmpresaCatalogo, evento: DragEvent) => void;
  onDragEnd: () => void;
}) {
  const id = useId();
  const [texto, setTexto] = useState("");
  const [q, setQ] = useState("");
  const [propias, setPropias] = useState(false);
  const entrada = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const espera = setTimeout(() => setQ(texto.trim()), 200);
    return () => clearTimeout(espera);
  }, [texto]);

  // `m_FormAltaSuministrador_Alta`: tras un alta desmarca «Nuestras empresas», pone el nombre en el filtro, le da el
  // foco y recarga la lista al momento (Form_FormExpedienteSuministradores.cls:730-751); la empresa no entra en el árbol.
  useEffect(() => {
    if (!filtro) return;
    setTexto(filtro.nombre);
    setQ(filtro.nombre.trim());
    setPropias(false);
    entrada.current?.focus();
  }, [filtro]);

  const busqueda = useQuery({
    queryKey: ["empresas", q, propias],
    queryFn: () => fetchEmpresas(q, propias),
    placeholderData: keepPreviousData,
    staleTime: 0,
  });
  const empresas = busqueda.data?.empresas ?? [];

  let estado = "Buscando…";
  if (busqueda.isError) estado = "No se ha podido buscar. Inténtelo de nuevo.";
  else if (busqueda.data) {
    estado = busqueda.data.truncada
      ? `Se muestran las primeras ${MAX_EMPRESAS_CATALOGO} empresas: escriba más para afinar la búsqueda.`
      : empresas.length === 0
        ? "Ninguna empresa coincide con la búsqueda."
        : "Arrastre una fila al árbol o pulse «Colocar» para elegir destino con teclado.";
  }

  const limpiar = () => {
    setTexto("");
    setQ("");
    setPropias(false);
    entrada.current?.focus();
  };

  return (
    <aside className="fs-pane fs-catalog" aria-labelledby={`${id}-titulo`}>
      <div className="fs-pane-hd">
        <h2 id={`${id}-titulo`} className="fs-pane-title">
          Buscador de empresas
        </h2>
        <span className="fs-pane-hint num">
          {busqueda.data
            ? busqueda.data.truncada
              ? `${MAX_EMPRESAS_CATALOGO}+ empresas`
              : textoCuenta(empresas.length)
            : "…"}
        </span>
      </div>

      <div className="fs-cat-filters">
        <div className="fs-search-row">
          <div className="fs-search-wrap">
            <label className="sr" htmlFor={`${id}-q`}>
              Buscar empresa por nombre, CIF o nemotécnico
            </label>
            <span className="fs-search-ic" aria-hidden="true">
              <Icon nombre="search" tam="sm" />
            </span>
            <input
              ref={entrada}
              id={`${id}-q`}
              className="fs-search-input"
              type="search"
              value={texto}
              onChange={(e) => setTexto(e.target.value)}
              placeholder="Nombre, CIF o nemotécnico"
              autoComplete="off"
            />
          </div>
          <button
            type="button"
            className="btn mini"
            disabled={!texto && !propias}
            onClick={limpiar}
          >
            Limpiar
          </button>
        </div>

        <fieldset className="fs-pills">
          <legend className="sr">Filtro rápido por tipo de empresa</legend>
          <button
            type="button"
            className="fs-pill"
            aria-pressed={!propias}
            onClick={() => setPropias(false)}
          >
            Todas
          </button>
          <button
            type="button"
            className="fs-pill"
            aria-pressed={propias}
            onClick={() => setPropias(true)}
          >
            Nuestras Empresas
          </button>
        </fieldset>

        <p className="fs-tip" role="status" aria-live="polite">
          {estado}
        </p>
      </div>

      <div className="fs-cat-hd">
        <span>Empresa / Suministrador</span>
        <span>Arrastrar o colocar</span>
      </div>

      <ul className="fs-cat-list" aria-label="Empresas encontradas">
        {empresas.length === 0 && !busqueda.isLoading ? (
          <li className="fs-empty-list">
            <b>Sin empresas que coincidan</b>
            Pulse «Limpiar» para ver el catálogo completo.
          </li>
        ) : (
          empresas.map((e) => {
            const elegida = colocando?.tipo === "anadir" && colocando.empresa.id === e.id;
            const arrastrando = arrastrandoId === e.id;
            const nombre = nombreVisible(e);
            return (
              <li
                key={e.id}
                className={`fs-cat-item${elegida ? " picked" : ""}${arrastrando ? " dragging" : ""}`}
                data-empresa={e.id}
                draggable={!ocupado}
                onDragStart={(ev) => onDragStart(e, ev)}
                onDragEnd={onDragEnd}
              >
                <IconoAgarre />
                <IconoEmpresa
                  tipo={e.propia ? "propia" : "empresa"}
                  clase={e.propia ? "propia" : undefined}
                />
                <span className="fs-c-info">
                  <span className={`fs-c-name${e.propia ? " propia" : ""}`}>
                    {nombre}
                    {nombre !== e.nombre && <span className="fs-c-full"> · {e.nombre}</span>}
                  </span>
                  <span className="fs-c-sub">
                    <span className="num">
                      <span className="sr">CIF </span>
                      {e.cif}
                    </span>
                    {e.propia && <span className="badge b-amb">Empresa del grupo</span>}
                  </span>
                </span>
                <button
                  type="button"
                  className={`btn mini${elegida ? " pri" : ""}`}
                  disabled={ocupado}
                  onClick={() => onElegir(e)}
                >
                  {elegida ? "Elegida" : "Colocar"}
                  <span className="sr"> {e.nombre}</span>
                </button>
              </li>
            );
          })
        )}
      </ul>

      <div className="fs-pane-ft">
        <span className="fs-pane-ft-hint">¿Empresa no registrada?</span>
        <button type="button" className="btn mini pri fs-sp" disabled={ocupado} onClick={onNuevo}>
          Nuevo suministrador
        </button>
      </div>
    </aside>
  );
}

function ConfirmarQuitar({
  nodo,
  padre,
  ocupado,
  onConfirmar,
  onCancelar,
}: {
  nodo: NodoSuministrador;
  padre: NodoSuministrador | null;
  ocupado: boolean;
  onConfirmar: () => void;
  onCancelar: () => void;
}) {
  const cancelar = useRef<HTMLButtonElement>(null);
  useEffect(() => cancelar.current?.focus(), []);
  return (
    <Dialogo
      titulo={`¿Quitar ${nombreVisible(nodo)} del expediente?`}
      descripcion={`Se quitará ${nodo.nombre} de este expediente, donde figura como ${rolEnPalabras(nodo, padre)}. La empresa sigue en el catálogo.`}
      icono="trash"
      onCerrar={onCancelar}
    >
      <div className="dfoot">
        <button type="button" className="btn" onClick={onCancelar} ref={cancelar}>
          Cancelar
        </button>
        <button type="button" className="btn pri dng" disabled={ocupado} onClick={onConfirmar}>
          Quitar del expediente
        </button>
      </div>
    </Dialogo>
  );
}

/**
 * «Ver detalle» (`cmdVerDetalle_Click`, Form_FormExpedienteSuministradores.cls:584-594): abre el formulario de la empresa
 * (`FormSuministrador`, el mismo del Gestor de entidades) con la empresa de la relación seleccionada. Lo abre cualquiera
 * que vea la ficha; guardar solo con permiso de tramitador y fuera de «Ver como» (Form_FormSuministrador.cls:218), y
 * entonces es la misma edición que en Entidades (con su aviso a E2E al renombrar).
 */
function DetalleEmpresa({
  idEmpresa,
  puedeEditar,
  actuando,
  onGuardada,
  onCerrar,
}: {
  idEmpresa: number;
  puedeEditar: boolean;
  actuando: boolean;
  onGuardada: (empresa: RespuestaEmpresa) => void;
  onCerrar: () => void;
}) {
  const empresa = useQuery({
    queryKey: ["empresa", idEmpresa],
    queryFn: () => fetchEmpresa(idEmpresa),
    staleTime: Number.POSITIVE_INFINITY,
    gcTime: 0,
    retry: false,
  });
  if (empresa.data) {
    return (
      <FormularioEmpresa
        fila={empresa.data}
        soloLectura={!puedeEditar}
        onCerrar={onCerrar}
        onGuardar={async (cuerpo) => {
          const guardada = await editarEmpresa(idEmpresa, cuerpo, actuando);
          onGuardada(guardada);
          return guardada;
        }}
      />
    );
  }
  return (
    <Dialogo titulo="Detalle de la empresa" icono="info" onCerrar={onCerrar}>
      <div className="db">
        {empresa.isError ? (
          <p className="err fi-error" role="alert">
            <Icon nombre="alert" tam="sm" />{" "}
            {empresa.error instanceof ApiError
              ? empresa.error.message
              : "No se ha podido cargar la empresa. Inténtelo de nuevo."}
          </p>
        ) : (
          <p role="status">Cargando…</p>
        )}
      </div>
      <div className="dfoot">
        <button type="button" className="btn pri" onClick={onCerrar}>
          Cerrar
        </button>
      </div>
    </Dialogo>
  );
}

/** El rol dentro de una frase: sin mayúscula inicial y conservando el nombre del padre. */
const rolEnPalabras = (nodo: NodoSuministrador, padre: NodoSuministrador | null) =>
  padre
    ? `suministrador de ${nombreVisible(padre)}`
    : nodo.principal
      ? "contratista principal"
      : "participación de Telefónica";

const textoError = (error: unknown) =>
  error instanceof ApiError
    ? error.message
    : "No se ha podido guardar el cambio. Inténtelo de nuevo.";

export function Suministradores({ ficha, rol }: { ficha: Ficha; rol: Rol }) {
  const s = ficha.suministradores;
  const cliente = useQueryClient();
  const me = useQuery({ queryKey: ["me"], queryFn: fetchMe, retry: false, staleTime: 60_000 });
  const modo = me.data?.suplantacion?.modo;
  const puedeEditar = !!me.data && esTramitador(me.data.perfil) && modo !== "ver";
  const actuando = modo === "actuar";

  const raiz = useRef<HTMLDivElement>(null);
  const foco = useRef<string | null>(null);
  const arrastrandoRef = useRef<Colocando | null>(null);

  const [seleccionado, setSeleccionado] = useState<number | "root" | null>(null);
  const [colocando, setColocando] = useState<Colocando | null>(null);
  const [arrastrando, setArrastrando] = useState<Colocando | null>(null);
  const [sobreDestino, setSobreDestino] = useState<number | null | undefined>(undefined);
  const [quitando, setQuitando] = useState<NodoSuministrador | null>(null);
  const [viendoDetalle, setViendoDetalle] = useState<boolean>(false);
  const [nuevoSuministrador, setNuevoSuministrador] = useState(false);
  const [filtro, setFiltro] = useState<FiltroImpuesto | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const [estado, setEstado] = useState<EstadoFranja>({ tipo: "idle", texto: CONSEJO_REPOSO });

  const seleccionada = typeof seleccionado === "number" ? buscarNodo(s.nodos, seleccionado) : null;

  // Si el nodo seleccionado ya no existe tras recargar, limpiar selección.
  useEffect(() => {
    if (typeof seleccionado === "number" && !buscarNodo(s.nodos, seleccionado)) {
      setSeleccionado(null);
      setViendoDetalle(false);
    }
  }, [s.nodos, seleccionado]);

  // Lleva el foco al elemento pedido en cuanto existe (tras refrescar el árbol o abrir colocación).
  useEffect(() => {
    const clave = foco.current;
    if (!clave) return;
    const raizDom = raiz.current;
    const destino =
      clave === "primer-hueco"
        ? (raizDom?.querySelector<HTMLElement>('[data-hueco="raiz"]') ??
          raizDom?.querySelector<HTMLElement>("[data-hueco]"))
        : raizDom?.querySelector<HTMLElement>(`[data-foco="${clave}"]`);
    if (destino) {
      destino.focus();
      foco.current = null;
    }
  });

  const aviso = (texto: string, tipo: EstadoFranja["tipo"] = "ok") => {
    setEstado({ tipo, texto });
  };

  const posiciones: Posicion[] = !colocando
    ? []
    : colocando.tipo === "anadir"
      ? posicionesParaAnadir(s.nodos, colocando.empresa.id)
      : posicionesParaMover(s.nodos, colocando.nodo.id);
  const huecos = new Map(posiciones.map((p) => [p.idpadre, p]));

  const cancelar = () => {
    if (colocando?.tipo === "mover") foco.current = `nodo-${colocando.nodo.id}`;
    setColocando(null);
    setEstado({ tipo: "idle", texto: CONSEJO_REPOSO });
  };

  const elegirEmpresa = (empresa: EmpresaCatalogo) => {
    if (colocando?.tipo === "anadir" && colocando.empresa.id === empresa.id) {
      cancelar();
      return;
    }
    if (posicionesParaAnadir(s.nodos, empresa.id).length === 0) {
      aviso(`${nombreVisible(empresa)} ya figura en todas las posiciones posibles.`, "err");
      return;
    }
    setColocando({ tipo: "anadir", empresa });
    foco.current = "primer-hueco";
    aviso(`Añadir ${nombreVisible(empresa)}: elija una posición del árbol.`, "active");
  };

  /** Lo que cambia una empresa del catálogo lo ven el árbol de la ficha, el buscador y el Gestor de entidades. */
  const refrescarEmpresas = () =>
    Promise.all(
      ["ficha", "empresas", "entidades"].map((clave) =>
        cliente.invalidateQueries({ queryKey: [clave] }),
      ),
    );

  const detalleGuardado = (empresa: RespuestaEmpresa) => {
    setViendoDetalle(false);
    void refrescarEmpresas();
    aviso(`Empresa «${empresa.nombre}» guardada.`);
  };

  // `m_FormAltaSuministrador_Alta` (Form_FormExpedienteSuministradores.cls:730-751): solo filtra la lista por el nombre
  // nuevo; no la añade al árbol (L13 de odd/tasks/fase3-catalogos.md): la persona la coloca después como cualquier otra.
  const altaGuardada = (empresa: RespuestaEmpresa) => {
    setNuevoSuministrador(false);
    setFiltro({ nombre: empresa.nombre });
    void refrescarEmpresas();
    aviso(
      `Empresa «${empresa.nombre}» dada de alta. Aún no está en el expediente: colóquela desde el buscador.`,
    );
  };

  const empezarMover = (nodo: NodoSuministrador) => {
    if (posicionesParaMover(s.nodos, nodo.id).length === 0) {
      aviso(`${nombreVisible(nodo)} no tiene otra posición a la que moverse.`, "err");
      return;
    }
    setColocando({ tipo: "mover", nodo });
    foco.current = "primer-hueco";
    aviso(`Mover ${nombreVisible(nodo)}: elija una posición del árbol.`, "active");
  };

  const empezarQuitar = (nodo: NodoSuministrador) => {
    if (!puedeQuitar(nodo)) {
      aviso(DEPENDENCIAS, "err");
      return;
    }
    setQuitando(nodo);
  };

  /** Una escritura: el árbol de la respuesta sustituye al de la ficha; si falla, se mantiene lo que había. */
  const ejecutar = async (
    operacion: () => Promise<Arbol>,
    resultado: (nuevo: Arbol) => { mensaje: string; seleccion?: number | null; foco?: string },
  ) => {
    setOcupado(true);
    try {
      const nuevo = await operacion();
      cliente.setQueriesData<Ficha>({ queryKey: ["ficha"] }, (previa) =>
        previa && previa.id === ficha.id ? { ...previa, suministradores: nuevo } : previa,
      );
      const fin = resultado(nuevo);
      if (fin.seleccion !== undefined) setSeleccionado(fin.seleccion);
      if (fin.foco) foco.current = fin.foco;
      setColocando(null);
      setQuitando(null);
      aviso(fin.mensaje, "ok");
    } catch (fallo) {
      if (fallo instanceof ApiError && fallo.status === 404) {
        void cliente.invalidateQueries({ queryKey: ["ficha"] });
        setColocando(null);
      }
      setQuitando(null);
      aviso(textoError(fallo), "err");
    } finally {
      setOcupado(false);
    }
  };

  const ejecutarColocacion = (item: Colocando, posicion: Posicion) => {
    if (item.tipo === "anadir") {
      const { empresa } = item;
      const antes = idsDelArbol(s.nodos);
      void ejecutar(
        () =>
          colocarEmpresa(
            ficha.id,
            { idsuministrador: empresa.id, idpadre: posicion.idpadre },
            actuando,
          ),
        (nuevo) => {
          const creada = idsDelArbol(nuevo.nodos).find((i) => !antes.includes(i));
          return {
            mensaje: `${nombreVisible(empresa)} añadida como ${posicion.rol}.`,
            seleccion: creada ?? null,
            foco: creada ? `nodo-${creada}` : undefined,
          };
        },
      );
    } else {
      const { nodo } = item;
      void ejecutar(
        () => moverEmpresa(ficha.id, nodo.id, { idpadre: posicion.idpadre }, actuando),
        () => ({
          mensaje: `${nombreVisible(nodo)} pasa a ser ${posicion.rol}.`,
          seleccion: nodo.id,
          foco: `nodo-${nodo.id}`,
        }),
      );
    }
  };

  const colocar = (posicion: Posicion) => {
    if (!colocando) return;
    ejecutarColocacion(colocando, posicion);
  };

  const quitar = () => {
    if (!quitando) return;
    const nodo = quitando;
    const padre = padreDe(s.nodos, nodo.id);
    void ejecutar(
      () => quitarEmpresa(ficha.id, nodo.id, actuando),
      () => ({
        mensaje: `${nombreVisible(nodo)} quitada del expediente.`,
        seleccion: padre,
        foco: padre !== null ? `nodo-${padre}` : "raiz",
      }),
    );
  };

  const iniciarArrastreEmpresa = (empresa: EmpresaCatalogo, evento: DragEvent) => {
    if (!puedeEditar || ocupado) {
      evento.preventDefault();
      return;
    }
    const item: Colocando = { tipo: "anadir", empresa };
    arrastrandoRef.current = item;
    setArrastrando(item);
    setColocando(null);
    evento.dataTransfer.effectAllowed = "copy";
    evento.dataTransfer.setData("text/plain", `anadir:${empresa.id}`);
    aviso(
      `Arrastrando «${nombreVisible(empresa)}»: suelte sobre el Órgano o sobre una empresa del árbol.`,
      "active",
    );
  };

  const iniciarArrastreNodo = (nodo: NodoSuministrador, evento: DragEvent) => {
    if (!puedeEditar || ocupado) {
      evento.preventDefault();
      return;
    }
    evento.stopPropagation();
    const item: Colocando = { tipo: "mover", nodo };
    arrastrandoRef.current = item;
    setArrastrando(item);
    setColocando(null);
    evento.dataTransfer.effectAllowed = "move";
    evento.dataTransfer.setData("text/plain", `mover:${nodo.id}`);
    aviso(
      `Moviendo «${nombreVisible(nodo)}»: suelte sobre el Órgano o sobre otra empresa del árbol.`,
      "active",
    );
  };

  const terminarArrastre = () => {
    arrastrandoRef.current = null;
    setArrastrando(null);
    setSobreDestino(undefined);
    setEstado((actual) =>
      actual.tipo === "active" ? { tipo: "idle", texto: CONSEJO_REPOSO } : actual,
    );
  };

  const sobreUnDestino = (idpadre: number | null, evento: DragEvent) => {
    const activo = arrastrandoRef.current;
    if (!puedeEditar || ocupado || !activo) return;
    evento.preventDefault();
    evento.stopPropagation();
    evento.dataTransfer.dropEffect = activo.tipo === "anadir" ? "copy" : "move";
    if (sobreDestino !== idpadre) setSobreDestino(idpadre);
  };

  const salirDeDestino = (idpadre: number | null, evento: DragEvent) => {
    if (evento.currentTarget.contains(evento.relatedTarget as Node | null)) return;
    if (sobreDestino === idpadre) setSobreDestino(undefined);
  };

  const soltarEnDestino = (idpadre: number | null, evento: DragEvent) => {
    evento.preventDefault();
    evento.stopPropagation();
    const activo = arrastrandoRef.current;
    arrastrandoRef.current = null;
    setArrastrando(null);
    setSobreDestino(undefined);
    if (!puedeEditar || ocupado || !activo) return;
    const evalRes = evaluarDestino(s.nodos, accionDe(activo), idpadre);
    if (!evalRes.valido) {
      aviso(evalRes.motivo, "err");
      return;
    }
    ejecutarColocacion(activo, evalRes.posicion);
  };

  const teclado = (evento: KeyboardEvent) => {
    if (
      evento.key === "Escape" &&
      colocando &&
      !quitando &&
      !viendoDetalle &&
      !nuevoSuministrador
    ) {
      evento.preventDefault();
      cancelar();
    }
  };

  const ctx: ContextoArbol = {
    raices: s.nodos,
    puedeEditar,
    ocupado,
    seleccionado,
    colocando,
    huecos,
    arrastrando,
    sobreDestino,
    onSeleccionar: setSeleccionado,
    onColocar: colocar,
    onDragStartNodo: iniciarArrastreNodo,
    onDragEnd: terminarArrastre,
    onDragOverDestino: sobreUnDestino,
    onDragLeaveDestino: salirDeDestino,
    onDropDestino: soltarEnDestino,
  };

  const ps = principales(s.nodos);
  const nombreDeUte = nombreUte(s.nodos);
  const otras = s.nodos.filter((n) => !n.principal);
  const lista = (nodos: NodoSuministrador[]) =>
    nodos.map((n) => <Nodo key={n.id} nodo={n} padre={null} ctx={ctx} />);

  const huecoRaiz = puedeEditar ? huecos.get(null) : undefined;
  const evalRaiz =
    puedeEditar && arrastrando ? evaluarDestino(s.nodos, accionDe(arrastrando), null) : null;
  const raizHover = sobreDestino === null && evalRaiz !== null;
  const raizClases = [
    "fi-org",
    "fs-root-drop",
    seleccionado === "root" ? "sel" : "",
    huecoRaiz || (evalRaiz?.valido && sobreDestino !== null) ? "drop-target-ready" : "",
    raizHover ? (evalRaiz.valido ? "drop-over" : "drop-bad") : "",
  ]
    .filter(Boolean)
    .join(" ");

  const pistaPie = seleccionada
    ? `Seleccionada: ${nombreVisible(seleccionada.nodo)}`
    : seleccionado === "root"
      ? "Órgano de contratación seleccionado"
      : "Seleccione una empresa del árbol";

  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: Esc cancela la colocación desde cualquier punto del panel
    <div ref={raiz} onKeyDown={teclado}>
      {!puedeEditar && (
        <div className="fi-aviso" role="note">
          <Icon nombre="lock" tam="sm" />
          {modo === "ver" ? (
            <span>
              <b>Solo lectura en «Ver como».</b> Las empresas del expediente no se pueden modificar
              mientras se consulta con la identidad de otra persona.
            </span>
          ) : (
            <span>
              <b>Solo lectura.</b> Las empresas del expediente se consultan aquí; para modificarlas
              utilice, por ahora, la aplicación de Access.
            </span>
          )}
        </div>
      )}
      {!puedeEditar && (
        <Pendientes etiqueta="Próximamente en las empresas" lugar="ficha-empresas" rol={rol} />
      )}

      <div className={`fs-split${puedeEditar ? "" : " readonly"}`}>
        <section className="fs-pane" aria-label="Árbol de empresas del expediente">
          <div className="fs-pane-hd">
            <h2 className="fs-pane-title">
              Empresas del expediente{" "}
              <span className="badge b-gry num">{textoCuenta(contarEmpresas(s.nodos))}</span>
            </h2>
            <span className="fs-pane-hint">
              {puedeEditar ? "Suelte sobre el Órgano o cualquier tarjeta" : "Solo lectura"}
            </span>
          </div>

          <div className="fs-pane-body">
            {puedeEditar && (
              <div
                className={`fs-live ${estado.tipo}`}
                role={estado.tipo === "err" ? "alert" : "status"}
                aria-live={estado.tipo === "err" ? "assertive" : "polite"}
              >
                <span>
                  {estado.tipo === "err" && <Icon nombre="alert" tam="sm" />} {estado.texto}
                </span>
                {colocando && (
                  <button type="button" className="btn mini" disabled={ocupado} onClick={cancelar}>
                    Cancelar
                  </button>
                )}
              </div>
            )}

            <div className="fi-arbol fs-arbol">
              {/* biome-ignore lint/a11y/useSemanticElements: cabecera raíz interactiva y destino de suelta */}
              <div
                className={raizClases}
                role="button"
                tabIndex={0}
                aria-pressed={seleccionado === "root"}
                data-foco="raiz"
                data-destino="raiz"
                onClick={() => setSeleccionado("root")}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    setSeleccionado("root");
                  }
                }}
                onDragOver={(e) => sobreUnDestino(null, e)}
                onDragLeave={(e) => salirDeDestino(null, e)}
                onDrop={(e) => soltarEnDestino(null, e)}
              >
                <span className="fs-root-left">
                  <IconoEmpresa tipo="org" clase="org" />
                  <span>Órgano de contratación{s.organo ? ` (${s.organo})` : ""}</span>
                </span>
                {raizHover && evalRaiz && (
                  <span className={`fs-role-cue${evalRaiz.valido ? "" : " bad"}`}>
                    {evalRaiz.valido ? evalRaiz.etiquetaSuelta : evalRaiz.motivo}
                  </span>
                )}
                {huecoRaiz && !raizHover && (
                  <button
                    type="button"
                    className="btn mini pri fs-place-btn"
                    data-hueco="raiz"
                    disabled={ocupado}
                    onClick={(e) => {
                      e.stopPropagation();
                      colocar(huecoRaiz);
                    }}
                  >
                    {huecoRaiz.etiqueta}
                    {huecoRaiz.aviso ? ` · ${huecoRaiz.aviso}` : ""}
                  </button>
                )}
              </div>

              <div className="fi-raiz fs-branch">
                {s.nodos.length === 0 ? (
                  <p className="nul fs-empty">Este expediente aún no tiene empresas.</p>
                ) : (
                  <>
                    {nombreDeUte ? (
                      <section
                        className="fi-ute"
                        aria-label={`Unión temporal de empresas: ${ps.map(nombreVisible).join(", ")}`}
                      >
                        <div className="fi-uh">
                          <IconoEmpresa tipo="ute" clase="ute" />
                          <span>{nombreDeUte}</span>
                        </div>
                        <ul className="fi-nivel" aria-label="Contratistas principales">
                          {lista(ps)}
                        </ul>
                      </section>
                    ) : (
                      <ul className="fi-nivel" aria-label="Empresas del expediente">
                        {lista(s.nodos)}
                      </ul>
                    )}
                    {nombreDeUte && otras.length > 0 && (
                      <ul className="fi-nivel" aria-label="Participaciones de Telefónica">
                        {lista(otras)}
                      </ul>
                    )}
                  </>
                )}
              </div>
            </div>
          </div>

          <div className="fs-pane-ft">
            {puedeEditar && (
              <>
                <button
                  type="button"
                  className="btn mini dng"
                  disabled={ocupado || !seleccionada}
                  onClick={() => seleccionada && empezarQuitar(seleccionada.nodo)}
                >
                  <Icon nombre="trash" tam="sm" />
                  Quitar de expediente
                </button>
                <button
                  type="button"
                  className="btn mini"
                  disabled={ocupado || !seleccionada}
                  onClick={() => seleccionada && empezarMover(seleccionada.nodo)}
                >
                  <Icon nombre="move" tam="sm" />
                  Mover
                </button>
              </>
            )}
            <button
              type="button"
              className="btn mini"
              disabled={!seleccionada}
              onClick={() => seleccionada && setViendoDetalle(true)}
            >
              <Icon nombre="eye" tam="sm" />
              Ver detalle
            </button>
            <span className="fs-pane-ft-hint fs-sp">{pistaPie}</span>
          </div>
        </section>

        {puedeEditar && (
          <BuscadorLateral
            ocupado={ocupado}
            colocando={colocando}
            arrastrandoId={arrastrando?.tipo === "anadir" ? arrastrando.empresa.id : null}
            filtro={filtro}
            onElegir={elegirEmpresa}
            onNuevo={() => setNuevoSuministrador(true)}
            onDragStart={iniciarArrastreEmpresa}
            onDragEnd={terminarArrastre}
          />
        )}
      </div>

      {quitando && (
        <ConfirmarQuitar
          nodo={quitando}
          padre={buscarNodo(s.nodos, quitando.id)?.padre ?? null}
          ocupado={ocupado}
          onConfirmar={quitar}
          onCancelar={() => setQuitando(null)}
        />
      )}

      {viendoDetalle && seleccionada && (
        <DetalleEmpresa
          idEmpresa={seleccionada.nodo.suministradorId}
          puedeEditar={puedeEditar}
          actuando={actuando}
          onGuardada={detalleGuardado}
          onCerrar={() => setViendoDetalle(false)}
        />
      )}

      {nuevoSuministrador && puedeEditar && (
        <FormularioEmpresa
          fila={null}
          onCerrar={() => setNuevoSuministrador(false)}
          onGuardar={async (cuerpo) => {
            const creada = await crearEmpresa(cuerpo, actuando);
            altaGuardada(creada);
            return creada;
          }}
        />
      )}
    </div>
  );
}
