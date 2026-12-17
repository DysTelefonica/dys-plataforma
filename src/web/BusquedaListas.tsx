import {
  type CSSProperties,
  type KeyboardEvent,
  type PointerEvent,
  type ReactNode,
  useEffect,
  useRef,
  useState,
} from "react";
import { useNavigate } from "react-router";
import type { NodoBusqueda, TipoNodo } from "../shared/busqueda";
import { PREGUNTA_ELIMINAR } from "../shared/eliminar";
import { ApiError } from "./api";
import { type Accion, accionesDe, destinoAlta, etiquetaE2e, type Rol } from "./busqueda-acciones";
import {
  ANCHO_MINIMO,
  ANCHOS_INICIALES,
  type Anchos,
  columnasCss,
  moverSeparador,
  PASO,
} from "./busqueda-anchos";
import {
  type ClaveColumna,
  columnasDe,
  type Lista,
  nemotecnicoDe,
  type Vistas,
} from "./busqueda-listas";
import { Dialogo } from "./Dialogo";
import { estadoClase, estadoTexto } from "./etiquetas";
import { fechaNumerica } from "./fechas";
import { Icon } from "./Icon";

const TIPO: Record<TipoNodo, { corto: string; largo: string; clase: string }> = {
  AM: { corto: "AM", largo: "Acuerdo marco", clase: "t-am" },
  C: { corto: "C", largo: "Expediente individual", clase: "t-c" },
  L: { corto: "L", largo: "Lote", clase: "t-l" },
  B: { corto: "B", largo: "Basado", clase: "t-b" },
};

const NOMBRE: Record<Lista, string> = {
  am: "Acuerdos Marco e individuales",
  lo: "Lotes",
  ba: "Basados",
};

const SIN: Record<Lista, string> = {
  am: "acuerdos marco ni individuales",
  lo: "lotes",
  ba: "basados",
};

type Definicion = {
  cabecera: string;
  /** Ancho fijo en px; sin él, la columna se reparte el resto. */
  ancho?: number;
  celda: (n: NodoBusqueda, nemotecnico: string) => ReactNode;
};

const texto = (valor: string | null | undefined) =>
  valor ? <span className="bq-tx">{valor}</span> : <span className="nul">—</span>;
const fecha = (valor: string | null) =>
  valor ? <span className="num">{fechaNumerica(valor)}</span> : <span className="nul">—</span>;

const COLUMNAS: Record<ClaveColumna, Definicion> = {
  tipo: {
    cabecera: "Tipo",
    ancho: 48,
    celda: (n) => (
      <span className={`bq-tipo ${TIPO[n.tipo].clase}`} title={TIPO[n.tipo].largo}>
        <span aria-hidden="true">{TIPO[n.tipo].corto}</span>
        <span className="sr">{TIPO[n.tipo].largo}</span>
      </span>
    ),
  },
  nemotecnico: {
    cabecera: "Nemotécnico",
    celda: (n, nem) => (
      <span className="bq-tx" title={n.titulo}>
        {nem || <span className="nul">—</span>}
      </span>
    ),
  },
  codigo: {
    cabecera: "Nº Exp.",
    ancho: 108,
    celda: (n) => (
      <span className="num bq-tx" title={n.titulo}>
        {n.codigo}
      </span>
    ),
  },
  numero: {
    cabecera: "Nº",
    ancho: 36,
    celda: (n) => <span className="num">{n.ordinal ?? "—"}</span>,
  },
  ejercito: { cabecera: "Ejército", ancho: 76, celda: (n) => texto(n.ejercito) },
  contratista: { cabecera: "Contratista", ancho: 150, celda: (n) => texto(n.contratista) },
  titulo: { cabecera: "Título", ancho: 150, celda: (n) => texto(n.titulo) },
  estado: {
    cabecera: "Estado",
    ancho: 104,
    celda: (n) =>
      n.estado === "NoAPlica" ? (
        <span className="nul" title="No aplica">
          --
        </span>
      ) : n.estado ? (
        <span className={`badge b-${estadoClase(n.estado)}`}>{estadoTexto(n.estado)}</span>
      ) : (
        <span className="nul">—</span>
      ),
  },
  inicio: { cabecera: "FInicial", ancho: 78, celda: (n) => fecha(n.inicio) },
  fin: { cabecera: "FFinal", ancho: 78, celda: (n) => fecha(n.fin) },
};

type Props = {
  /** Todo lo que se ha visto: lo que devolvió la búsqueda y los hijos traídos al pulsar. */
  conocidos: ReadonlyMap<number, NodoBusqueda>;
  vistas: Vistas;
  /** La fila pulsada de cada lista (para resaltarla y habilitar «Detalle»). */
  seleccion: Record<Lista, number | null>;
  mostrarEstado: boolean;
  rol: Rol;
  /** Hay algún criterio activo: cambia el texto de las listas vacías. */
  conCriterios: boolean;
  cargando: boolean;
  alElegir: (lista: Lista, id: number) => void;
  alQuitar: () => void;
  alAbrir: (id: number) => void;
  /** Abre el diálogo de Cambiar Tipo para la fila pulsada. */
  alCambiarTipo: (id: number) => void;
  /** Elimina el expediente de esa lista; rechaza con `ApiError` (el mensaje es el del legacy) si no se puede. */
  alEliminar: (lista: Lista, id: number) => Promise<void>;
  /** Estado del enlace E2E de la fila pulsada de cada lista (para el título del botón). */
  enlazadoE2e: Record<Lista, boolean | undefined>;
  /** Enlaza o desvincula la familia de la fila pulsada; rechaza con `ApiError` si no se puede. */
  alEnlazarE2e: (lista: Lista, id: number) => Promise<void>;
  /** Dirección de descarga del Excel de una lista. */
  excelDe: (ids: number[]) => string;
};

/** Las tres columnas con sus separadores y la barra de acciones bajo cada una. */
export function BusquedaListas({
  conocidos,
  vistas,
  seleccion,
  mostrarEstado,
  rol,
  conCriterios,
  cargando,
  alElegir,
  alQuitar,
  alAbrir,
  alCambiarTipo,
  alEliminar,
  enlazadoE2e,
  alEnlazarE2e,
  excelDe,
}: Props) {
  const [anchos, setAnchos] = useState<Anchos>(ANCHOS_INICIALES);
  const comun = {
    vistas,
    seleccion,
    mostrarEstado,
    rol,
    conCriterios,
    conocidos,
    alElegir,
    alQuitar,
    alAbrir,
    alCambiarTipo,
    alEliminar,
    enlazadoE2e,
    alEnlazarE2e,
    excelDe,
  };

  return (
    <div
      className={cargando ? "bq-trio cargando-datos" : "bq-trio"}
      style={{ "--bq-cols": columnasCss(anchos) } as CSSProperties}
    >
      <Columna lista="am" {...comun} />
      <Separador i={0} anchos={anchos} alCambiar={setAnchos} nombre="Acuerdos Marco y Lotes" />
      <Columna lista="lo" {...comun} />
      <Separador i={1} anchos={anchos} alCambiar={setAnchos} nombre="Lotes y Basados" />
      <Columna lista="ba" {...comun} />
    </div>
  );
}

function Separador({
  i,
  anchos,
  alCambiar,
  nombre,
}: {
  i: 0 | 1;
  anchos: Anchos;
  alCambiar: (a: Anchos) => void;
  nombre: string;
}) {
  const [activo, setActivo] = useState(false);
  const total = anchos[0] + anchos[1] + anchos[2];
  const valor = anchos[i];
  const maximo = valor + (anchos[i + 1] ?? 0) - ANCHO_MINIMO;

  const alTeclear = (e: KeyboardEvent) => {
    const delta = e.key === "ArrowLeft" ? -PASO : e.key === "ArrowRight" ? PASO : 0;
    if (delta) {
      e.preventDefault();
      alCambiar(moverSeparador(anchos, i, delta));
    } else if (e.key === "Home") {
      e.preventDefault();
      alCambiar(ANCHOS_INICIALES);
    }
  };
  const alArrastrar = (e: PointerEvent<HTMLDivElement>) => {
    const trio = e.currentTarget.parentElement;
    if (!trio) return;
    e.preventDefault();
    setActivo(true);
    const x0 = e.clientX;
    const base = anchos;
    const ancho = trio.getBoundingClientRect().width;
    // En la ventana, no en el separador: el arrastre sigue aunque el puntero salga de él.
    const mover = (ev: globalThis.PointerEvent) =>
      alCambiar(moverSeparador(base, i, ((ev.clientX - x0) / ancho) * total));
    const fin = () => {
      setActivo(false);
      window.removeEventListener("pointermove", mover);
      window.removeEventListener("pointerup", fin);
      window.removeEventListener("pointercancel", fin);
    };
    window.addEventListener("pointermove", mover);
    window.addEventListener("pointerup", fin);
    window.addEventListener("pointercancel", fin);
  };

  return (
    // biome-ignore lint/a11y/useSemanticElements: separador de ventana (WAI-ARIA window splitter): un <hr> no recibe foco ni se arrastra
    <div
      className={activo ? "bq-sep on" : "bq-sep"}
      role="separator"
      tabIndex={0}
      aria-orientation="vertical"
      aria-label={`Ancho entre ${nombre}. Flechas izquierda y derecha para moverlo; Inicio lo restablece`}
      aria-valuemin={ANCHO_MINIMO}
      aria-valuemax={Math.round(maximo)}
      aria-valuenow={Math.round(valor)}
      onKeyDown={alTeclear}
      onPointerDown={alArrastrar}
      onDoubleClick={() => alCambiar(ANCHOS_INICIALES)}
    />
  );
}

type PropsColumna = Pick<
  Props,
  | "vistas"
  | "seleccion"
  | "mostrarEstado"
  | "rol"
  | "conCriterios"
  | "alElegir"
  | "alQuitar"
  | "alAbrir"
  | "alCambiarTipo"
  | "alEliminar"
  | "enlazadoE2e"
  | "alEnlazarE2e"
  | "excelDe"
> & { lista: Lista; conocidos: ReadonlyMap<number, NodoBusqueda> };

function Columna({
  lista,
  vistas,
  seleccion,
  mostrarEstado,
  rol,
  conCriterios,
  conocidos,
  alElegir,
  alQuitar,
  alAbrir,
  alCambiarTipo,
  alEliminar,
  enlazadoE2e,
  alEnlazarE2e,
  excelDe,
}: PropsColumna) {
  const filas = vistas[lista];
  const elegida = seleccion[lista];
  const [foco, setFoco] = useState<number | null>(null);
  const columnas = columnasDe(lista, mostrarEstado);
  const idCabecera = `bq-h-${lista}`;
  // Una sola fila con tabindex 0: la que tiene el foco, la pulsada o la primera.
  const conFoco =
    filas.find((n) => n.id === foco)?.id ?? filas.find((n) => n.id === elegida)?.id ?? filas[0]?.id;

  const alTeclear = (e: KeyboardEvent<HTMLTableRowElement>, id: number) => {
    const fila = e.currentTarget;
    const mover = (destino: Element | null) => {
      if (!(destino instanceof HTMLElement)) return;
      e.preventDefault();
      setFoco(Number(destino.dataset.id));
      destino.focus();
      destino.scrollIntoView({ block: "nearest" });
    };
    if (e.key === "ArrowDown") mover(fila.nextElementSibling);
    else if (e.key === "ArrowUp") mover(fila.previousElementSibling);
    else if (e.key === "Home") mover(fila.parentElement?.firstElementChild ?? null);
    else if (e.key === "End") mover(fila.parentElement?.lastElementChild ?? null);
    else if (e.key === "Enter") {
      e.preventDefault();
      alAbrir(id);
    } else if (e.key === " ") {
      e.preventDefault();
      alElegir(lista, id);
    } else if (e.key === "Escape") {
      e.preventDefault();
      alQuitar();
    }
  };

  const vacio = conCriterios
    ? `No hay ${SIN[lista]} que cumplan los criterios actuales.`
    : "Aún no hay expedientes.";

  return (
    <section className={`bq-lc bq-lc-${lista}`} aria-labelledby={idCabecera}>
      <div className="bq-lh">
        <h2 id={idCabecera} title={vistas.titulos[lista]}>
          {vistas.titulos[lista]}
        </h2>
        <span className="bq-n num" role="img" aria-label={`${filas.length} filas`}>
          {filas.length}
        </span>
      </div>
      <div className="bq-lw">
        {/* biome-ignore lint/a11y/noNoninteractiveElementToInteractiveRole: rejilla de filas seleccionables (patrón grid de WAI-ARIA) */}
        <table className="bq-lst" role="grid" aria-labelledby={idCabecera}>
          <colgroup>
            {columnas.map((c) => (
              <col
                key={c.clave}
                className={c.extra ? "bq-x" : undefined}
                style={COLUMNAS[c.clave].ancho ? { width: COLUMNAS[c.clave].ancho } : undefined}
              />
            ))}
          </colgroup>
          <thead>
            <tr>
              {columnas.map((c) => (
                <th key={c.clave} scope="col" className={c.extra ? "bq-x" : undefined}>
                  {COLUMNAS[c.clave].cabecera}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {filas.map((n) => (
              <tr
                key={n.id}
                data-id={n.id}
                tabIndex={n.id === conFoco ? 0 : -1}
                aria-selected={n.id === elegida}
                data-ctx={vistas.contexto.has(n.id) ? "" : undefined}
                onClick={() => {
                  setFoco(n.id);
                  alElegir(lista, n.id);
                }}
                onDoubleClick={() => alAbrir(n.id)}
                onFocus={() => setFoco(n.id)}
                onKeyDown={(e) => alTeclear(e, n.id)}
              >
                {columnas.map((c) => (
                  <td key={c.clave} className={c.extra ? "bq-x" : undefined}>
                    {COLUMNAS[c.clave].celda(
                      n,
                      nemotecnicoDe(n, conocidos, lista === "lo" && vistas.loCalculado),
                    )}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
        {filas.length === 0 && (
          <p className="bq-vac">
            <b>Sin {SIN[lista]}</b>
            {vacio}
          </p>
        )}
      </div>
      <Acciones
        lista={lista}
        elegida={elegida}
        filas={filas}
        rol={rol}
        alAbrir={alAbrir}
        alCambiarTipo={alCambiarTipo}
        alEliminar={alEliminar}
        enlazado={enlazadoE2e[lista]}
        alEnlazarE2e={alEnlazarE2e}
        excelDe={excelDe}
      />
    </section>
  );
}

function Acciones({
  lista,
  elegida,
  filas,
  rol,
  alAbrir,
  alCambiarTipo,
  alEliminar,
  enlazado,
  alEnlazarE2e,
  excelDe,
}: {
  lista: Lista;
  elegida: number | null;
  filas: NodoBusqueda[];
  rol: Rol;
  alAbrir: (id: number) => void;
  alCambiarTipo: (id: number) => void;
  alEliminar: (lista: Lista, id: number) => Promise<void>;
  enlazado: boolean | undefined;
  alEnlazarE2e: (lista: Lista, id: number) => Promise<void>;
  excelDe: (ids: number[]) => string;
}) {
  const [confirmando, setConfirmando] = useState<number | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Como el MsgBox del legacy: solo tras confirmar, y con el mensaje del servidor si se rechaza.
  const eliminar = async (id: number) => {
    setOcupado(true);
    setError(null);
    try {
      await alEliminar(lista, id);
    } catch (fallo) {
      setError(
        fallo instanceof ApiError
          ? fallo.message
          : "No se ha podido eliminar el expediente. Inténtelo de nuevo.",
      );
    } finally {
      setOcupado(false);
      setConfirmando(null);
    }
  };
  // Enlazar a E2E / Desvincular de E2E: sin confirmación, como el legacy; el resultado lo cuenta la página.
  const alternarE2e = async (id: number) => {
    setOcupado(true);
    setError(null);
    try {
      await alEnlazarE2e(lista, id);
    } catch (fallo) {
      setError(
        fallo instanceof ApiError
          ? fallo.message
          : "No se ha podido enlazar o desvincular el expediente. Inténtelo de nuevo.",
      );
    } finally {
      setOcupado(false);
    }
  };
  const navegar = useNavigate();
  const boton = (a: Accion) => {
    if (a.id === "alta" || a.id === "alta-derivado") {
      const destino = destinoAlta(
        lista,
        a.id,
        filas.find((n) => n.id === elegida),
      );
      return (
        <button
          key={a.id}
          type="button"
          className="btn mini"
          disabled={destino === null}
          onClick={() => destino !== null && navegar(destino)}
        >
          {a.etiqueta}
        </button>
      );
    }
    if (a.id === "excel") {
      const etiqueta = `Exportar a Excel: ${NOMBRE[lista]}`;
      return filas.length > 0 ? (
        <a
          key={a.id}
          className="btn mini"
          href={excelDe(filas.map((n) => n.id))}
          aria-label={etiqueta}
          title={etiqueta}
        >
          <Icon nombre="download" tam="sm" />
          {a.etiqueta}
        </a>
      ) : (
        <button key={a.id} type="button" className="btn mini" disabled aria-label={etiqueta}>
          <Icon nombre="download" tam="sm" />
          {a.etiqueta}
        </button>
      );
    }
    if (a.id === "detalle") {
      return (
        <button
          key={a.id}
          type="button"
          className="btn mini"
          disabled={elegida === null}
          onClick={() => elegida !== null && alAbrir(elegida)}
        >
          {a.etiqueta}
        </button>
      );
    }
    if (a.id === "cambiar-tipo") {
      return (
        <button
          key={a.id}
          type="button"
          className="btn mini"
          disabled={elegida === null}
          onClick={() => elegida !== null && alCambiarTipo(elegida)}
        >
          {a.etiqueta}
        </button>
      );
    }
    if (a.id === "enlazar-e2e") {
      return (
        <button
          key={a.id}
          type="button"
          className="btn mini"
          disabled={elegida === null || ocupado}
          onClick={() => elegida !== null && void alternarE2e(elegida)}
        >
          {etiquetaE2e(lista, enlazado)}
        </button>
      );
    }
    if (a.id === "eliminar") {
      return (
        <button
          key={a.id}
          type="button"
          className="btn mini"
          disabled={elegida === null || ocupado}
          onClick={() => {
            setError(null);
            setConfirmando(elegida);
          }}
        >
          {a.etiqueta}
        </button>
      );
    }
    // Acción que aún no existe: se ve, se enfoca y explica por qué no hace nada.
    return (
      <button
        key={a.id}
        type="button"
        className="btn mini"
        aria-disabled="true"
        title={a.proximamente}
        aria-description={a.proximamente}
      >
        {a.etiqueta}
      </button>
    );
  };
  return (
    <>
      {error && (
        <p className="err bq-err" role="alert">
          {error}
        </p>
      )}
      <div className="bq-lf" role="toolbar" aria-label={`Acciones: ${NOMBRE[lista]}`}>
        {accionesDe(lista, rol).map(boton)}
      </div>
      {confirmando !== null && (
        <ConfirmarEliminar
          alConfirmar={() => void eliminar(confirmando)}
          alCancelar={() => setConfirmando(null)}
          ocupado={ocupado}
        />
      )}
    </>
  );
}

/** El MsgBox del legacy: título «Eliminar», Sí/No y «No» por defecto. */
function ConfirmarEliminar({
  alConfirmar,
  alCancelar,
  ocupado,
}: {
  alConfirmar: () => void;
  alCancelar: () => void;
  /** Mientras se borra, «Sí» no reenvía la petición (un doble clic daría un 404 falso). */
  ocupado: boolean;
}) {
  // El diálogo se abre en el efecto de `Dialogo` (hijo), que corre antes que este: «No» toma el foco después.
  const no = useRef<HTMLButtonElement>(null);
  useEffect(() => no.current?.focus(), []);
  return (
    <Dialogo titulo="Eliminar" descripcion={PREGUNTA_ELIMINAR} icono="trash" onCerrar={alCancelar}>
      <div className="dfoot">
        <button type="button" className="btn" onClick={alCancelar} ref={no}>
          No
        </button>
        <button type="button" className="btn pri dng" onClick={alConfirmar} disabled={ocupado}>
          Sí
        </button>
      </div>
    </Dialogo>
  );
}
