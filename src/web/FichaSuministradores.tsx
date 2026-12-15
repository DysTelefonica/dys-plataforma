import { keepPreviousData, useQuery, useQueryClient } from "@tanstack/react-query";
import { type KeyboardEvent, useEffect, useId, useRef, useState } from "react";
import type { Suministradores as Arbol, Ficha, NodoSuministrador } from "../shared/ficha";
import { esTramitador } from "../shared/perfil";
import { type EmpresaCatalogo, MAX_EMPRESAS_CATALOGO } from "../shared/suministradores";
import {
  ApiError,
  colocarEmpresa,
  fetchEmpresas,
  fetchMe,
  moverEmpresa,
  quitarEmpresa,
} from "./api";
import { Dialogo } from "./Dialogo";
import {
  contarEmpresas,
  DEPENDENCIAS,
  etiquetaUte,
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

const CLASE_ROL = (nodo: NodoSuministrador, padre: NodoSuministrador | null) =>
  padre ? "b-gry" : nodo.principal ? "b-grn" : "b-blu";

/** Qué se está colocando: una empresa del catálogo que se añade, o una relación del árbol que se mueve. */
type Colocando =
  | { tipo: "anadir"; empresa: EmpresaCatalogo }
  | { tipo: "mover"; nodo: NodoSuministrador };

/** Lo que el árbol necesita para editar; sin él, es de solo lectura. */
type Edicion = {
  /** Huecos ofrecidos por posición (clave null = la raíz); vacío si no se está colocando nada. */
  huecos: Map<number | null, Posicion>;
  moviendo: number | null;
  ocupado: boolean;
  onColocar: (posicion: Posicion) => void;
  onMover: (nodo: NodoSuministrador) => void;
  onQuitar: (nodo: NodoSuministrador) => void;
};

function Hueco({ posicion, edicion }: { posicion: Posicion; edicion: Edicion }) {
  return (
    <button
      type="button"
      className="fi-hueco"
      data-hueco={posicion.idpadre === null ? "raiz" : "nodo"}
      disabled={edicion.ocupado}
      onClick={() => edicion.onColocar(posicion)}
    >
      <Icon nombre="plus" tam="sm" />
      <span>{posicion.etiqueta}</span>
      {posicion.aviso && <small>{posicion.aviso}</small>}
    </button>
  );
}

function Nodo({
  nodo,
  padre,
  raices,
  edicion,
}: {
  nodo: NodoSuministrador;
  padre: NodoSuministrador | null;
  raices: NodoSuministrador[];
  edicion: Edicion | null;
}) {
  const ute = padre ? null : etiquetaUte(nodo, raices);
  const nombre = nombreVisible(nodo);
  const hueco = edicion?.huecos.get(nodo.id);
  return (
    <li>
      <div className={`fi-nodo${edicion?.moviendo === nodo.id ? " mov" : ""}`}>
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
            <span className="sub num">
              <span className="sr">CIF </span>
              {nodo.cif}
            </span>
          </span>
        </span>
        {edicion && (
          <span className="fi-acc">
            <button
              type="button"
              className="btn mini"
              data-foco={`mover-${nodo.id}`}
              disabled={edicion.ocupado}
              onClick={() => edicion.onMover(nodo)}
            >
              <Icon nombre="move" tam="sm" />
              Mover<span className="sr"> {nombre}</span>
            </button>
            <button
              type="button"
              className="btn mini dng"
              data-foco={`quitar-${nodo.id}`}
              disabled={edicion.ocupado}
              onClick={() => edicion.onQuitar(nodo)}
            >
              <Icon nombre="trash" tam="sm" />
              Quitar<span className="sr"> {nombre}</span>
            </button>
          </span>
        )}
      </div>
      {(nodo.hijos.length > 0 || hueco) && (
        <ul aria-label={`Suministradores de ${nombre}`}>
          {nodo.hijos.map((h) => (
            <Nodo key={h.id} nodo={h} padre={nodo} raices={raices} edicion={edicion} />
          ))}
          {hueco && edicion && (
            <li>
              <Hueco posicion={hueco} edicion={edicion} />
            </li>
          )}
        </ul>
      )}
    </li>
  );
}

function BuscadorEmpresas({
  onElegir,
  onCerrar,
}: {
  onElegir: (empresa: EmpresaCatalogo) => void;
  onCerrar: () => void;
}) {
  const id = useId();
  const [texto, setTexto] = useState("");
  const [q, setQ] = useState("");
  const [propias, setPropias] = useState(false);
  const entrada = useRef<HTMLInputElement>(null);

  useEffect(() => {
    entrada.current?.focus();
  }, []);
  useEffect(() => {
    const espera = setTimeout(() => setQ(texto.trim()), 250);
    return () => clearTimeout(espera);
  }, [texto]);

  const busqueda = useQuery({
    queryKey: ["empresas", q, propias],
    queryFn: () => fetchEmpresas(q, propias),
    placeholderData: keepPreviousData,
    staleTime: 0,
  });
  const empresas = busqueda.data?.empresas ?? [];

  const teclado = (evento: KeyboardEvent) => {
    if (evento.key !== "Escape") return;
    evento.preventDefault();
    evento.stopPropagation();
    onCerrar();
  };

  let estado = "Buscando…";
  if (busqueda.isError) estado = "No se ha podido buscar. Inténtelo de nuevo.";
  else if (busqueda.data) {
    estado = busqueda.data.truncada
      ? `Se muestran las primeras ${MAX_EMPRESAS_CATALOGO} empresas: escriba más para afinar la búsqueda.`
      : empresas.length === 0
        ? "Ninguna empresa coincide con la búsqueda."
        : `${textoCuenta(empresas.length)} en el catálogo.`;
  }

  return (
    <fieldset className="fi-pop" onKeyDown={teclado}>
      <legend className="sr">Buscar empresa para añadir</legend>
      <div className="fi-sin">
        <label className="sr" htmlFor={`${id}-q`}>
          Buscar empresa por nombre, CIF o nemotécnico
        </label>
        <Icon nombre="search" tam="sm" />
        <input
          ref={entrada}
          id={`${id}-q`}
          type="search"
          value={texto}
          onChange={(e) => setTexto(e.target.value)}
          placeholder="Nombre, CIF o nemotécnico"
          autoComplete="off"
        />
      </div>
      <div className="fi-pie-pop">
        <label className="chk2">
          <input type="checkbox" checked={propias} onChange={(e) => setPropias(e.target.checked)} />
          Nuestras Empresas
        </label>
        <button type="button" className="btn mini" onClick={onCerrar}>
          Cerrar
        </button>
      </div>
      {empresas.length > 0 && (
        <ul className="fi-res" aria-label="Empresas encontradas">
          {empresas.map((e) => (
            <li key={e.id}>
              <button type="button" onClick={() => onElegir(e)}>
                <IconoEmpresa
                  tipo={e.propia ? "propia" : "empresa"}
                  clase={e.propia ? "propia" : undefined}
                />
                <span className="fi-txt">
                  <span>
                    <b className="fi-nemo">{nombreVisible(e)}</b>
                    {nombreVisible(e) !== e.nombre && ` · ${e.nombre}`}
                  </span>
                  <span className="sub num">
                    <span className="sr">CIF </span>
                    {e.cif}
                    {e.propia && <span className="badge b-amb">Empresa del grupo</span>}
                  </span>
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
      <p className="hint" role="status" aria-live="polite">
        {estado}
      </p>
    </fieldset>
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
  // El diálogo se abre en el efecto de `Dialogo` (hijo), que corre antes que este: la opción segura toma el foco después.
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

export function Suministradores({ ficha }: { ficha: Ficha }) {
  const s = ficha.suministradores;
  const cliente = useQueryClient();
  const me = useQuery({ queryKey: ["me"], queryFn: fetchMe, retry: false, staleTime: 60_000 });
  const modo = me.data?.suplantacion?.modo;
  const puedeEditar = !!me.data && esTramitador(me.data.perfil) && modo !== "ver";
  const actuando = modo === "actuar";

  const raiz = useRef<HTMLDivElement>(null);
  const foco = useRef<string | null>(null);
  const [buscando, setBuscando] = useState(false);
  const [colocando, setColocando] = useState<Colocando | null>(null);
  const [quitando, setQuitando] = useState<NodoSuministrador | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [anuncio, setAnuncio] = useState("");

  // Lleva el foco al elemento pedido en cuanto existe (tras refrescar el árbol o cerrar un panel).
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

  const aviso = (mensaje: string, esError = false) => {
    setError(esError ? mensaje : null);
    setAnuncio(mensaje);
  };

  const posiciones: Posicion[] = !colocando
    ? []
    : colocando.tipo === "anadir"
      ? posicionesParaAnadir(s.nodos, colocando.empresa.id)
      : posicionesParaMover(s.nodos, colocando.nodo.id);
  const huecos = new Map(posiciones.map((p) => [p.idpadre, p]));

  const cancelar = () => {
    foco.current = colocando?.tipo === "mover" ? `mover-${colocando.nodo.id}` : "anadir";
    setColocando(null);
    aviso("Colocación cancelada.");
  };

  const elegirEmpresa = (empresa: EmpresaCatalogo) => {
    setBuscando(false);
    if (posicionesParaAnadir(s.nodos, empresa.id).length === 0) {
      foco.current = "anadir";
      aviso(`${nombreVisible(empresa)} ya figura en todas las posiciones posibles.`, true);
      return;
    }
    setColocando({ tipo: "anadir", empresa });
    foco.current = "primer-hueco";
    aviso(`${nombreVisible(empresa)} elegida. Marque su posición en el árbol.`);
  };

  const empezarMover = (nodo: NodoSuministrador) => {
    setBuscando(false);
    if (posicionesParaMover(s.nodos, nodo.id).length === 0) {
      aviso(`${nombreVisible(nodo)} no tiene otra posición a la que moverse.`, true);
      return;
    }
    setColocando({ tipo: "mover", nodo });
    foco.current = "primer-hueco";
    aviso(`Elija la nueva posición de ${nombreVisible(nodo)}.`);
  };

  const empezarQuitar = (nodo: NodoSuministrador) => {
    setBuscando(false);
    if (!puedeQuitar(nodo)) {
      foco.current = `quitar-${nodo.id}`;
      aviso(DEPENDENCIAS, true);
      return;
    }
    setError(null);
    setQuitando(nodo);
  };

  const cerrarQuitar = () => {
    if (quitando) foco.current = `quitar-${quitando.id}`;
    setQuitando(null);
  };

  /** Una escritura: el árbol de la respuesta sustituye al de la ficha; si falla, se mantiene lo que había. */
  const ejecutar = async (
    operacion: () => Promise<Arbol>,
    resultado: (nuevo: Arbol) => { mensaje: string; foco: string },
  ) => {
    setOcupado(true);
    setError(null);
    try {
      const nuevo = await operacion();
      cliente.setQueriesData<Ficha>({ queryKey: ["ficha"] }, (previa) =>
        previa && previa.id === ficha.id ? { ...previa, suministradores: nuevo } : previa,
      );
      const fin = resultado(nuevo);
      foco.current = fin.foco;
      setColocando(null);
      setQuitando(null);
      aviso(fin.mensaje);
    } catch (fallo) {
      // Un 404 indica que el árbol cambió desde otro sitio: se vuelve a cargar.
      if (fallo instanceof ApiError && fallo.status === 404) {
        void cliente.invalidateQueries({ queryKey: ["ficha"] });
        setColocando(null);
      }
      if (quitando) foco.current = `quitar-${quitando.id}`;
      setQuitando(null);
      aviso(textoError(fallo), true);
    } finally {
      setOcupado(false);
    }
  };

  const colocar = (posicion: Posicion) => {
    if (!colocando) return;
    if (colocando.tipo === "anadir") {
      const { empresa } = colocando;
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
            foco: creada ? `mover-${creada}` : "anadir",
          };
        },
      );
    } else {
      const { nodo } = colocando;
      void ejecutar(
        () => moverEmpresa(ficha.id, nodo.id, { idpadre: posicion.idpadre }, actuando),
        () => ({
          mensaje: `${nombreVisible(nodo)} pasa a ser ${posicion.rol}.`,
          foco: `mover-${nodo.id}`,
        }),
      );
    }
  };

  const quitar = () => {
    if (!quitando) return;
    const nodo = quitando;
    const padre = padreDe(s.nodos, nodo.id);
    void ejecutar(
      () => quitarEmpresa(ficha.id, nodo.id, actuando),
      () => ({
        mensaje: `${nombreVisible(nodo)} quitada del expediente.`,
        foco: padre === null ? "anadir" : `mover-${padre}`,
      }),
    );
  };

  const edicion: Edicion | null = puedeEditar
    ? {
        huecos,
        moviendo: colocando?.tipo === "mover" ? colocando.nodo.id : null,
        ocupado,
        onColocar: colocar,
        onMover: empezarMover,
        onQuitar: empezarQuitar,
      }
    : null;

  const teclado = (evento: KeyboardEvent) => {
    if (evento.key === "Escape" && colocando && !quitando) {
      evento.preventDefault();
      cancelar();
    }
  };

  const ps = principales(s.nodos);
  const nombreDeUte = nombreUte(s.nodos);
  const otras = s.nodos.filter((n) => !n.principal);
  const lista = (nodos: NodoSuministrador[]) =>
    nodos.map((n) => <Nodo key={n.id} nodo={n} padre={null} raices={s.nodos} edicion={edicion} />);
  const huecoRaiz = huecos.get(null);
  const nombreColocado = colocando
    ? nombreVisible(colocando.tipo === "anadir" ? colocando.empresa : colocando.nodo)
    : "";

  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: Esc cancela la colocación desde cualquier punto del árbol
    <div ref={raiz} onKeyDown={teclado}>
      <div className="fi-barra">
        <h2>
          Empresas del expediente{" "}
          <span className="badge b-gry num">{textoCuenta(contarEmpresas(s.nodos))}</span>
        </h2>
        {edicion && (
          <button
            type="button"
            className="btn pri fi-anadir"
            data-foco="anadir"
            aria-expanded={buscando}
            disabled={ocupado}
            onClick={() => {
              setColocando(null);
              setBuscando(!buscando);
            }}
          >
            <Icon nombre="plus" tam="sm" />
            Añadir empresa
          </button>
        )}
      </div>
      {edicion && buscando && (
        <BuscadorEmpresas
          onElegir={elegirEmpresa}
          onCerrar={() => {
            foco.current = "anadir";
            setBuscando(false);
          }}
        />
      )}
      {!edicion && (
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
      {colocando && (
        <div className="fi-colocando" role="status">
          <span>
            {colocando.tipo === "anadir" ? "Añadir" : "Mover"} <b>{nombreColocado}</b>: elija una
            posición del árbol.
          </span>
          <button type="button" className="btn mini" onClick={cancelar} disabled={ocupado}>
            Cancelar
          </button>
        </div>
      )}
      {error && (
        <p className="err fi-error" role="alert">
          <Icon nombre="alert" tam="sm" /> {error}
        </p>
      )}
      <div className="fi-arbol">
        <div className="fi-org">
          <IconoEmpresa tipo="org" clase="org" />
          <span>Órgano de contratación{s.organo ? ` (${s.organo})` : ""}</span>
        </div>
        <div className="fi-raiz">
          {s.nodos.length === 0 ? (
            <p className="nul">Este expediente aún no tiene empresas.</p>
          ) : (
            <>
              {nombreDeUte ? (
                <section
                  className="fi-ute"
                  aria-label={`Unión temporal de empresas: ${ps.map(nombreVisible).join(", ")}`}
                >
                  <div className="fi-uh">
                    <IconoEmpresa tipo="ute" clase="ute" />
                    {nombreDeUte}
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
          {huecoRaiz && edicion && <Hueco posicion={huecoRaiz} edicion={edicion} />}
        </div>
      </div>
      <div className="sr" role="status" aria-live="polite">
        {anuncio}
      </div>
      {quitando && (
        <ConfirmarQuitar
          nodo={quitando}
          padre={padreNodo(s.nodos, quitando.id)}
          ocupado={ocupado}
          onConfirmar={quitar}
          onCancelar={cerrarQuitar}
        />
      )}
    </div>
  );
}

/** El nodo del que cuelga `nodoId`, para decir su rol en palabras. */
function padreNodo(raices: NodoSuministrador[], nodoId: number): NodoSuministrador | null {
  const idPadre = padreDe(raices, nodoId);
  if (idPadre === null) return null;
  const buscar = (nodos: NodoSuministrador[]): NodoSuministrador | null => {
    for (const n of nodos) {
      if (n.id === idPadre) return n;
      const dentro = buscar(n.hijos);
      if (dentro) return dentro;
    }
    return null;
  };
  return buscar(raices);
}
