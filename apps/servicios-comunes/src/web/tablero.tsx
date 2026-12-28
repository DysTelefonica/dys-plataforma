import { useQuery } from "@tanstack/react-query";
import { type DragEvent, useEffect, useMemo, useRef, useState } from "react";
import { COLUMNAS, type Columna, ETIQUETA_COLUMNA, type ResumenTarea } from "../shared/tablero";
import {
  avisoRecuerdo,
  guardarElegida,
  hayElegidaGuardada,
  hayVariasAplicaciones,
  leerElegida,
  RETIRADAS,
  TODAS,
} from "./aplicacionElegida";
import {
  AYUDA_NUMERO,
  type Busqueda,
  coincideTexto,
  parsearBusqueda,
  repositorioDeBusqueda,
  resolverBusqueda,
} from "./busqueda";
import { api } from "./cliente";
import { tareas as nTareas, TEXTO_VACIO } from "./columnas";
import { useContexto } from "./contexto";
import { DialogoMover } from "./dialogo-mover";
import { DialogoNueva } from "./dialogo-nueva";
import { mensajeDe } from "./errores";
import { Panel } from "./panel";
import { explicarSoltar } from "./permisos";
import { Tarjeta } from "./tarjeta";

const almacenLocal = (): Storage | null => {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
};

/**
 * El panel de ayuda de la cabecera, si está abierto. Escape es primero suyo: lo cierra a él y deja lo demás. Quien
 * lo mira escucha en captura, antes de que el panel se cierre y deje de verse.
 */
const hayAyudaAbierta = (): boolean => document.querySelector(".ayuda-drawer") !== null;

/** `vez` cambia en cada apertura: pedir la ficha con el panel ya abierto lo vuelve a montar en ese modo. */
type Abierta = { id: number; modo: "detalle" | "ficha"; vez: number };

/** `pedida`: la aplicación de la dirección, ya comprobada; manda sobre la recordada, sin sustituirla. */
export function Tablero({ pedida }: { pedida: string | null }) {
  const { me, caps, nombreApp, anunciar } = useContexto();
  const claves = useMemo(() => me.aplicaciones.map((a) => a.clave), [me]);
  const admin = caps.papel === "admin";
  const varias = hayVariasAplicaciones(claves);
  const [elegida, setElegida] = useState(
    () => pedida ?? leerElegida(almacenLocal(), me.name, claves, admin),
  );
  // «Se recuerda su elección» solo tiene sentido si ya eligió: antes (o ahora) de elegir, no se dice.
  const [haElegido, setHaElegido] = useState(() => hayElegidaGuardada(almacenLocal(), me.name));
  const [texto, setTexto] = useState("");
  const [abierta, setAbierta] = useState<Abierta | null>(null);
  const abrir = (id: number, modo: Abierta["modo"]) =>
    setAbierta((previa) => ({ id, modo, vez: (previa?.vez ?? 0) + 1 }));
  const [mover, setMover] = useState<{ tarea: ResumenTarea; destino?: Columna } | null>(null);
  const [nueva, setNueva] = useState(false);
  const [rail, setRail] = useState<Columna | null>(null);

  const consulta = useQuery({
    queryKey: ["tareas"],
    queryFn: ({ signal }) => api.tareas(signal),
  });
  const todas = consulta.data;

  // Un número suelto (123 o #123) es de la aplicación elegida o del único repositorio que hay.
  const busqueda = useMemo(
    () => resolverBusqueda(parsearBusqueda(texto), repositorioDeBusqueda(me.aplicaciones, elegida)),
    [texto, me.aplicaciones, elegida],
  );
  const porVinculo = useQuery({
    queryKey: ["vinculos", busqueda.tipo === "vinculo" ? busqueda : null],
    enabled: busqueda.tipo === "vinculo",
    queryFn: async ({ signal }) => {
      if (busqueda.tipo !== "vinculo") return [];
      const { repositorio, numero } = busqueda;
      const [issues, prs] = await Promise.all([
        api.vinculos({ repositorio, numero, tipo: "issue" }, signal),
        api.vinculos({ repositorio, numero, tipo: "pr" }, signal),
      ]);
      return [...issues, ...prs];
    },
  });

  const delAmbito = useMemo(
    () =>
      (todas ?? []).filter((t) =>
        elegida === RETIRADAS
          ? !t.aplicacionActiva
          : t.aplicacionActiva && (elegida === TODAS || t.aplicacion === elegida),
      ),
    [todas, elegida],
  );

  const { visibles, motivos } = useMemo(
    () => filtrar(delAmbito, busqueda, porVinculo.data, nombreApp),
    [delAmbito, busqueda, porVinculo.data, nombreApp],
  );

  // Escape cierra la tira de columna abierta cuando no hay ningún diálogo ni la ayuda encima.
  useEffect(() => {
    const alTeclear = (ev: KeyboardEvent) => {
      if (
        ev.code === "Escape" &&
        rail &&
        !document.querySelector("dialog[open]") &&
        !hayAyudaAbierta()
      ) {
        const cerrada = rail;
        setRail(null);
        queueMicrotask(() =>
          document.querySelector<HTMLElement>(`[data-rail="${cerrada}"]`)?.focus(),
        );
      }
    };
    document.addEventListener("keydown", alTeclear, true);
    return () => document.removeEventListener("keydown", alTeclear, true);
  }, [rail]);

  const elegir = (clave: string) => {
    setElegida(clave);
    guardarElegida(almacenLocal(), me.name, clave);
    setHaElegido(true);
    // La dirección pedía otra: al recargar tiene que valer lo que se acaba de elegir.
    if (pedida) window.history.replaceState(null, "", import.meta.env.BASE_URL);
    anunciar(`Mostrando: ${etiquetaAmbito(clave, nombreApp)}. Se recordará la próxima vez.`);
  };

  const soltarTarea = (id: number, destino: Columna) => {
    const tarea = todas?.find((t) => t.id === id);
    if (!tarea || tarea.columna === destino) return;
    const e = explicarSoltar(caps, tarea, destino);
    if (e.permitido) setMover({ tarea, destino });
    else anunciar(e.mensaje, true);
  };
  const soltar = (ev: DragEvent, destino: Columna) => {
    ev.preventDefault();
    soltarTarea(Number(ev.dataTransfer.getData("text/plain")), destino);
  };

  const unica = !varias ? (claves[0] ?? null) : null;
  const mostrarApp = elegida === TODAS || elegida === RETIRADAS;
  // Al buscar, una columna plegada con resultados se enseña como las demás: si no, parecería que no hay nada.
  const conResultados = new Set(
    texto.trim() ? TERMINALES.filter((c) => visibles.some((t) => t.columna === c)) : [],
  );
  const entradaBusqueda = useRef<HTMLInputElement>(null);
  const quitarBusqueda = () => {
    setTexto("");
    entradaBusqueda.current?.focus();
  };

  return (
    <>
      <div className="head">
        <div>
          <h1 id="h1" tabIndex={-1}>
            Tareas de desarrollo{unica ? ` · ${nombreApp(unica)}` : ""}
          </h1>
          <p className="sub">Propuestas de mejora de las aplicaciones y su estado.</p>
        </div>
        <div className="tools">
          <search className="srch">
            <label htmlFor="bus" className="sr">
              Buscar tareas
            </label>
            <input
              id="bus"
              ref={entradaBusqueda}
              type="search"
              autoComplete="off"
              placeholder="Texto, persona, DES-0012, #123 o repo#n"
              value={texto}
              onChange={(ev) => setTexto(ev.target.value)}
            />
          </search>
          {varias && (
            <SelectorAplicacion
              elegida={elegida}
              tareas={todas ?? []}
              admin={admin}
              onElegir={elegir}
            />
          )}
          <button
            type="button"
            className="btn pri"
            disabled={!caps.puedeEscribir}
            aria-describedby={caps.suplantacion ? "aviso-suplantacion" : undefined}
            onClick={() => setNueva(true)}
          >
            Nueva tarea
          </button>
        </div>
      </div>

      <div className="info">
        <span className={`badge ${admin ? "b-amb" : "b-blu"}`}>
          {admin
            ? `Administrador general · ${claves.length} ${claves.length === 1 ? "aplicación" : "aplicaciones"}`
            : unica
              ? `Tramitador de ${nombreApp(unica)}`
              : `Tramitador · ${claves.length} aplicaciones`}
        </span>
        <p className="sub" role="status">
          {consulta.isPending
            ? "Cargando las tareas…"
            : consulta.isError && !todas
              ? "Sin datos."
              : porVinculo.isFetching && busqueda.tipo === "vinculo"
                ? "Buscando…"
                : `${texto.trim() ? `${nTareas(visibles.length)} con «${texto.trim()}»` : nTareas(visibles.length)} en ${
                    elegida === TODAS
                      ? "todas sus aplicaciones"
                      : elegida === RETIRADAS
                        ? "aplicaciones retiradas (solo lectura)"
                        : `«${nombreApp(elegida)}»`
                  }.${avisoRecuerdo({ varias, haElegido })}`}
        </p>
        {texto.trim() && (
          <button type="button" className="btn mini" onClick={quitarBusqueda}>
            Quitar la búsqueda
          </button>
        )}
      </div>

      {consulta.isError && todas && (
        <div className="note red" role="alert" style={{ marginBottom: 10 }}>
          <span>
            <b>No se han podido actualizar las tareas.</b> Se muestran las últimas cargadas.{" "}
            {mensajeDe(consulta.error, false)}
          </span>{" "}
          <button type="button" className="btn mini" onClick={() => void consulta.refetch()}>
            Reintentar
          </button>
        </div>
      )}

      {consulta.isPending ? (
        <div className="bw" aria-busy="true">
          <div className="board">
            {COLUMNAS.map((c) => (
              <section key={c} className="col" aria-label={`${ETIQUETA_COLUMNA[c]} (cargando)`}>
                <header>
                  <h2>{ETIQUETA_COLUMNA[c]}</h2>
                </header>
                <div className="sk" />
                <div className="sk" style={{ marginTop: 8 }} />
              </section>
            ))}
          </div>
        </div>
      ) : consulta.isError && !todas ? (
        <div className="note red" role="alert" style={{ maxWidth: 720 }}>
          <span>
            <b>No se han podido cargar las tareas.</b> {mensajeDe(consulta.error, false)} No se ha
            cambiado nada.
          </span>{" "}
          <button type="button" className="btn mini" onClick={() => void consulta.refetch()}>
            Reintentar
          </button>
        </div>
      ) : texto.trim() && visibles.length === 0 ? (
        <SinResultados
          texto={texto.trim()}
          busqueda={busqueda}
          ambito={
            elegida === TODAS ? "todas sus aplicaciones" : `«${etiquetaAmbito(elegida, nombreApp)}»`
          }
          errorVinculo={porVinculo.isError ? mensajeDe(porVinculo.error, false) : null}
          cargando={porVinculo.isFetching}
          onQuitar={quitarBusqueda}
        />
      ) : (
        <section
          className="bw"
          // biome-ignore lint/a11y/noNoninteractiveTabindex: región desplazable: el teclado necesita enfocarla para moverla
          tabIndex={0}
          aria-label="Tablero de tareas (se desplaza hacia los lados si no cabe)"
        >
          <div
            className="board"
            style={Object.fromEntries(
              [...conResultados].map((c) => [`--ancho-${c}`, "minmax(190px, 1fr)"]),
            )}
          >
            {COLUMNAS.map((c) => {
              const lista = visibles.filter((t) => t.columna === c);
              const terminal = TERMINALES.includes(c) && !conResultados.has(c);
              const otras = (todas ?? []).filter(
                (t) => t.columna === c && t.aplicacionActiva && !delAmbito.includes(t),
              ).length;
              return (
                <section
                  key={c}
                  className={`col k-${c}${terminal ? " term" : ""}${rail === c ? " open" : ""}`}
                  aria-labelledby={`h-${c}`}
                  data-columna={c}
                  onDragOver={(ev) => ev.preventDefault()}
                  onDrop={(ev) => soltar(ev, c)}
                >
                  <header>
                    {terminal ? (
                      <button
                        type="button"
                        data-rail={c}
                        aria-expanded={rail === c}
                        aria-label={`${ETIQUETA_COLUMNA[c]}: ${nTareas(lista.length)}. Mostrar u ocultar la lista`}
                        onClick={() => setRail(rail === c ? null : c)}
                      >
                        <h2 id={`h-${c}`}>{ETIQUETA_COLUMNA[c]}</h2>
                        <span className="cnt num">{lista.length}</span>
                      </button>
                    ) : (
                      <>
                        <h2 id={`h-${c}`}>{ETIQUETA_COLUMNA[c]}</h2>
                        <span className="cnt num" role="img" aria-label={nTareas(lista.length)}>
                          {lista.length}
                        </span>
                      </>
                    )}
                  </header>
                  {lista.length ? (
                    <ul>
                      {lista.map((t) => (
                        <Tarjeta
                          key={t.id}
                          tarea={t}
                          mostrarAplicacion={mostrarApp}
                          motivoCoincidencia={motivos.get(t.id)}
                          alAbrir={abrir}
                          alMover={(tarea) => setMover({ tarea })}
                          alSoltar={soltarTarea}
                        />
                      ))}
                    </ul>
                  ) : (
                    <div className="empty">
                      <p>
                        {texto.trim()
                          ? "Ninguna coincide con la búsqueda."
                          : `${TEXTO_VACIO[c]}${elegida !== TODAS && otras ? ` Hay ${otras} en otras aplicaciones.` : ""}`}
                      </p>
                      {c === "backlog" && caps.puedeEscribir && (
                        <button
                          type="button"
                          className="btn mini"
                          style={{ justifySelf: "start" }}
                          onClick={() => setNueva(true)}
                        >
                          Proponer una tarea
                        </button>
                      )}
                    </div>
                  )}
                </section>
              );
            })}
          </div>
        </section>
      )}

      {abierta && (
        <Panel
          key={abierta.vez}
          id={abierta.id}
          modoInicial={abierta.modo}
          resumen={todas?.find((t) => t.id === abierta.id)}
          todas={todas ?? []}
          onCerrar={() => setAbierta(null)}
          onMover={(tarea, destino) => setMover({ tarea, destino })}
        />
      )}
      {mover && (
        <DialogoMover
          tarea={mover.tarea}
          destinoInicial={mover.destino}
          onCerrar={() => setMover(null)}
          onFicha={(id) => {
            setMover(null);
            abrir(id, "ficha");
          }}
        />
      )}
      {nueva && (
        <DialogoNueva
          todas={todas ?? []}
          elegida={elegida}
          onCerrar={() => setNueva(false)}
          onCreada={(aplicacion) => {
            if (varias && elegida !== TODAS && elegida !== RETIRADAS) elegir(aplicacion);
          }}
        />
      )}
    </>
  );
}

const etiquetaAmbito = (clave: string, nombreApp: (c: string) => string): string =>
  clave === TODAS
    ? "Todas mis aplicaciones"
    : clave === RETIRADAS
      ? "Aplicaciones retiradas"
      : nombreApp(clave);

/** Las columnas finales, que se pliegan a una tira cuando la pantalla no es muy ancha. */
const TERMINALES: readonly Columna[] = ["aprobada", "descartada"];

/** Aplica la búsqueda; con una issue o PR, además dice por qué coincide cada tarea. */
function filtrar(
  lista: readonly ResumenTarea[],
  busqueda: Busqueda,
  coberturas:
    | readonly {
        tipo: "issue" | "pr";
        repositorio: string;
        numero: number;
        ronda: number;
        tarea: { id: number };
      }[]
    | undefined,
  nombreApp: (clave: string) => string,
): { visibles: readonly ResumenTarea[]; motivos: Map<number, string> } {
  const motivos = new Map<number, string>();
  switch (busqueda.tipo) {
    case "vacia":
      return { visibles: lista, motivos };
    case "codigo":
      return { visibles: lista.filter((t) => t.id === busqueda.id), motivos };
    case "numero":
      return { visibles: [], motivos };
    case "vinculo": {
      for (const c of coberturas ?? []) {
        motivos.set(
          c.tarea.id,
          `${c.tipo === "pr" ? "PR" : "Issue"} ${c.repositorio}#${c.numero} · ronda ${c.ronda}`,
        );
      }
      return { visibles: lista.filter((t) => motivos.has(t.id)), motivos };
    }
    case "texto":
      return {
        visibles: lista.filter((t) => coincideTexto(t, nombreApp(t.aplicacion), busqueda.palabras)),
        motivos,
      };
  }
}

function SinResultados({
  texto,
  busqueda,
  ambito,
  errorVinculo,
  cargando,
  onQuitar,
}: {
  texto: string;
  busqueda: Busqueda;
  ambito: string;
  errorVinculo: string | null;
  cargando: boolean;
  onQuitar: () => void;
}) {
  if (cargando) return null;
  return (
    <div className="empty" style={{ maxWidth: 640 }}>
      {errorVinculo ? (
        <p role="alert">
          <b>No se ha podido buscar «{texto}».</b> {errorVinculo}
        </p>
      ) : (
        <p>
          <b>Ninguna tarea coincide con «{texto}»</b> en {ambito}.
        </p>
      )}
      <p>
        {busqueda.tipo === "numero"
          ? AYUDA_NUMERO
          : "Pruebe con otra palabra, con el nombre de una persona, con un código como DES-0012 o con una issue o PR como propietario/repo#123."}
      </p>
      <button
        type="button"
        className="btn mini"
        style={{ justifySelf: "start" }}
        onClick={onQuitar}
      >
        Quitar la búsqueda
      </button>
    </div>
  );
}

function SelectorAplicacion({
  elegida,
  tareas,
  admin,
  onElegir,
}: {
  elegida: string;
  tareas: readonly ResumenTarea[];
  admin: boolean;
  onElegir: (clave: string) => void;
}) {
  const { me, nombreApp } = useContexto();
  const [abierto, setAbierto] = useState(false);
  const [q, setQ] = useState("");
  const raiz = useRef<HTMLDivElement>(null);
  const boton = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!abierto) return;
    raiz.current?.querySelector<HTMLElement>(".pop input, .pop button")?.focus();
    const fuera = (ev: MouseEvent) => {
      if (raiz.current && !raiz.current.contains(ev.target as Node)) setAbierto(false);
    };
    const esc = (ev: KeyboardEvent) => {
      if (ev.code === "Escape" && !hayAyudaAbierta()) {
        setAbierto(false);
        boton.current?.focus();
      }
    };
    document.addEventListener("mousedown", fuera);
    document.addEventListener("keydown", esc, true);
    return () => {
      document.removeEventListener("mousedown", fuera);
      document.removeEventListener("keydown", esc, true);
    };
  }, [abierto]);

  const cuenta = (clave: string) => {
    const lista = tareas.filter((t) =>
      clave === TODAS
        ? t.aplicacionActiva
        : clave === RETIRADAS
          ? !t.aplicacionActiva
          : t.aplicacion === clave,
    );
    return { total: lista.length, prueba: lista.filter((t) => t.columna === "prueba").length };
  };
  const fila = (clave: string, nombre: string, extra?: string) => {
    const c = cuenta(clave);
    return (
      <li key={clave}>
        <button
          type="button"
          aria-current={elegida === clave ? "true" : undefined}
          onClick={() => {
            onElegir(clave);
            setAbierto(false);
            boton.current?.focus();
          }}
        >
          <span>
            {nombre}
            {extra && <span className="badge b-gry"> {extra}</span>}
          </span>
          <span className="sub num">
            {c.total}
            {c.prueba > 0 && (
              <>
                {" · "}
                <b style={{ color: "var(--amb)" }}>{c.prueba} para prueba</b>
              </>
            )}
          </span>
        </button>
      </li>
    );
  };
  const filtro = q.trim().toLowerCase();
  const coinciden = me.aplicaciones.filter((a) => a.nombre.toLowerCase().includes(filtro));
  return (
    <div ref={raiz}>
      <button
        ref={boton}
        type="button"
        className="sel"
        aria-expanded={abierto}
        aria-controls="pop"
        onClick={() => {
          setAbierto(!abierto);
          setQ("");
        }}
      >
        <span className="sub">Aplicación:</span> <b>{etiquetaAmbito(elegida, nombreApp)}</b>{" "}
        <span aria-hidden="true">▾</span>
      </button>
      {/* biome-ignore lint/a11y/useSemanticElements: grupo con nombre dentro de un menú desplegable */}
      <div className="pop" id="pop" role="group" aria-label="Elegir aplicación" hidden={!abierto}>
        {me.aplicaciones.length > 6 && (
          <input
            type="search"
            aria-label="Buscar aplicación"
            placeholder={`Buscar entre ${me.aplicaciones.length} aplicaciones`}
            value={q}
            onChange={(ev) => setQ(ev.target.value)}
          />
        )}
        <ul>
          {!filtro && fila(TODAS, "Todas mis aplicaciones")}
          {coinciden.map((a) => fila(a.clave, a.nombre))}
          {admin && !filtro && (
            <>
              <li className="eyebrow" style={{ padding: "8px 8px 2px" }}>
                Retiradas
              </li>
              {fila(RETIRADAS, "Aplicaciones retiradas", "solo lectura")}
            </>
          )}
        </ul>
        {filtro && coinciden.length === 0 && (
          <p className="sub" style={{ padding: 8 }}>
            Ninguna aplicación coincide con «{q}».
          </p>
        )}
      </div>
    </div>
  );
}
