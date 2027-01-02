import { keepPreviousData, useMutation, useQuery } from "@tanstack/react-query";
import { type FormEvent, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useLocation, useNavigate, useSearchParams } from "react-router";
import type { Me } from "../shared/auth";
import type { Consulta } from "../shared/busqueda";
import type { CriteriosTecnicos } from "../shared/busqueda-tecnica";
import { exportarBusquedaTecnica, fetchBusquedaTecnica, fetchOpcionesTecnicas } from "./api";
import { BusquedaTecnicaLista, NOMBRE_TIPO } from "./BusquedaTecnicaLista";
import {
  type ClaveTecnica,
  codExpDe,
  criteriosActivos,
  ETIQUETA,
  escribirCriterios,
  leerCriterios,
  miles,
  sinCriterio,
} from "./busqueda-tecnica";
import { DialogoConsulta } from "./DialogoConsulta";
import { descargar } from "./descarga";
import { estadoTexto } from "./etiquetas";
import { Icon } from "./Icon";
import { rolDe } from "./pendientes/lista";
import { Pendientes } from "./pendientes/Pendientes";
import { parametrosActuales } from "./url-actual";

const RETARDO_PALABRA_CLAVE = 400;
const SIN_FILAS = "No hay filas que exportar ni abrir.";

type Opcion = { valor: string; texto: string };

/** Etiqueta con su «Ver Todos» (desactivado mientras el criterio no filtre). */
function Cabecera({
  clave,
  activo,
  alVerTodos,
}: {
  clave: ClaveTecnica;
  activo: boolean;
  alVerTodos: () => void;
}) {
  return (
    <div className="bt-lb">
      <label className="bt-cl" htmlFor={`bt-${clave}`}>
        {ETIQUETA[clave]}
      </label>
      <button
        type="button"
        className="bt-lnk"
        disabled={!activo}
        aria-label={`Ver Todos: ${ETIQUETA[clave]}`}
        onClick={alVerTodos}
      >
        Ver Todos
      </button>
    </div>
  );
}

/** «Todos» y las opciones; si el valor vigente no está en la lista (aún carga) se añade para mostrarlo. */
function Desplegable({
  clave,
  valor,
  opciones,
  alCambiar,
  alVerTodos,
}: {
  clave: Exclude<ClaveTecnica, "q" | "codexp">;
  valor: string | undefined;
  opciones: Opcion[];
  alCambiar: (valor: string | undefined) => void;
  alVerTodos: () => void;
}) {
  const todas =
    valor !== undefined && !opciones.some((o) => o.valor === valor)
      ? [{ valor, texto: valor }, ...opciones]
      : opciones;
  return (
    <div className="bt-fld">
      <Cabecera clave={clave} activo={valor !== undefined} alVerTodos={alVerTodos} />
      <select
        id={`bt-${clave}`}
        value={valor ?? ""}
        onChange={(e) => alCambiar(e.target.value || undefined)}
      >
        <option value="">Todos</option>
        {todas.map((o) => (
          <option key={o.valor} value={o.valor}>
            {o.texto}
          </option>
        ))}
      </select>
      <p className="bt-hint">&nbsp;</p>
    </div>
  );
}

/**
 * Búsqueda Simplificada (legacy `FormExpedientesGestionTecnica`, «Abrir como técnico»): cinco criterios
 * en AND y una lista plana de todos los expedientes, de solo lectura. Como el Access, los
 * desplegables filtran al cambiar y la palabra clave con Intro o al dejar de escribir.
 */
export function BusquedaTecnica({ me }: { me: Me }) {
  const [params, setParams] = useSearchParams();
  const { search } = useLocation();
  const navigate = useNavigate();
  const criterios = useMemo(() => leerCriterios(params), [params]);
  const activos = criteriosActivos(criterios);
  const activo = (clave: ClaveTecnica) => criterios[clave] !== undefined;

  // Los criterios viven en la dirección: atrás/adelante y «Volver a la búsqueda» de la ficha los conservan.
  const cambiar = useCallback(
    (cambios: Partial<CriteriosTecnicos>, reemplazar = false) =>
      setParams(escribirCriterios({ ...leerCriterios(parametrosActuales()), ...cambios }), {
        replace: reemplazar,
      }),
    [setParams],
  );

  const peticion = escribirCriterios(criterios);
  const clave = peticion.toString();
  const resultado = useQuery({
    queryKey: ["busqueda-tecnica", me.usuario.id, clave],
    queryFn: () => fetchBusquedaTecnica(peticion),
    placeholderData: keepPreviousData,
  });
  const opciones = useQuery({
    queryKey: ["busqueda-tecnica-opciones", me.usuario.id],
    queryFn: fetchOpcionesTecnicas,
    staleTime: 300_000,
  });
  const codigos = opciones.data?.codigos;
  const filas = useMemo(() => resultado.data?.filas ?? [], [resultado.data]);

  // Palabra clave: se aplica al dejar de teclear o con Intro; lo demás se aplica al instante.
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

  // Nº Exp: se filtra cuando lo escrito es uno de la lista (o se vacía); si no, se avisa.
  const [codTexto, setCodTexto] = useState(criterios.codexp ?? "");
  const codAplicado = criterios.codexp;
  useEffect(() => {
    setCodTexto((previo) =>
      codExpDe(previo, codigos ?? []) === codAplicado || (!codAplicado && previo.trim() === "")
        ? previo
        : (codAplicado ?? ""),
    );
  }, [codAplicado, codigos]);
  const escribirCod = (valor: string) => {
    setCodTexto(valor);
    if (valor.trim() === "") cambiar({ codexp: undefined });
    else {
      const igual = codExpDe(valor, codigos ?? []);
      if (igual !== undefined) cambiar({ codexp: igual });
    }
  };
  const codNoExiste =
    codigos !== undefined && codTexto.trim() !== "" && !codExpDe(codTexto, codigos);

  const verTodos = (clave: ClaveTecnica) => {
    if (clave === "q") {
      aplicada.current = undefined;
      setTexto("");
    }
    if (clave === "codexp") setCodTexto("");
    cambiar({ [clave]: undefined });
  };
  const verTodosGeneral = () => {
    aplicada.current = undefined;
    setTexto("");
    setCodTexto("");
    setParams(escribirCriterios({}));
  };
  const hayAlgo = activos.length > 0 || texto.trim() !== "" || codTexto.trim() !== "";

  // Selección y acciones sobre la lista.
  const [seleccion, setSeleccion] = useState<number | null>(null);
  const elegida = filas.find((f) => f.id === seleccion) ?? null;
  const [posicion, setPosicion] = useState("");
  const abrir = (id: number) =>
    navigate(`/expedientes/${id}`, { state: { busquedaTecnica: search } });
  // El aviso de «Exportar» vale solo para los criterios con los que se hizo.
  const [descarga, setDescarga] = useState<{ para: string; texto: string } | null>(null);
  const hecho = descarga?.para === clave ? descarga.texto : null;
  // «Exportar» abre antes el diálogo «Tipo de consulta» (`FormEleccionTipoConsulta`).
  const [eligiendo, setEligiendo] = useState(false);
  const exportar = useMutation({
    mutationFn: (consulta: Consulta) => exportarBusquedaTecnica(peticion, consulta),
    onSuccess: ({ blob, nombre }) => {
      descargar(blob, nombre);
      setDescarga({
        para: clave,
        texto: `Excel descargado: ${nombre} con ${miles(filas.length)} ${filas.length === 1 ? "expediente" : "expedientes"}, por id.`,
      });
    },
  });
  const cargando = resultado.isPlaceholderData;
  const total = filas.length;
  const porque = elegida
    ? `Seleccionado: ${elegida.codExp ?? `id ${elegida.id}`} · ${NOMBRE_TIPO[elegida.tipo]}. Doble clic o Intro abre la ficha.`
    : total > 0
      ? "Seleccione una fila para abrir su ficha (solo lectura)."
      : SIN_FILAS;

  return (
    <div className="bt-pg">
      <div className="ph bt-ph">
        <div>
          <h1>Búsqueda Simplificada</h1>
          <p className="ph-sub">
            Combine los criterios que necesite; la lista se actualiza al cambiarlos
          </p>
        </div>
        <Pendientes
          etiqueta="Próximamente en la Búsqueda Simplificada"
          lugar="busqueda-tecnica"
          rol={rolDe(me)}
        />
        <span className="badge b-gry bt-ro">
          <Icon nombre="eye" tam="sm" />
          Solo lectura
        </span>
      </div>

      <section className="card bt-bar" aria-label="Criterios de búsqueda">
        <search>
          <form onSubmit={aplicarTexto}>
            <div className="bt-row">
              <div className="bt-fld">
                <Cabecera
                  clave="q"
                  activo={activo("q") || texto.trim() !== ""}
                  alVerTodos={() => verTodos("q")}
                />
                <div className="bt-sin">
                  <Icon nombre="search" tam="sm" />
                  <input
                    id="bt-q"
                    type="search"
                    value={texto}
                    placeholder="Título, nemotécnico, Nº Exp o id"
                    autoComplete="off"
                    aria-describedby="bt-hq"
                    onChange={(e) => setTexto(e.target.value)}
                  />
                </div>
                <p className="bt-hint" id="bt-hq">
                  Palabras sueltas, sin mayúsculas ni tildes
                </p>
              </div>
              <Desplegable
                clave="estado"
                valor={criterios.estado}
                opciones={(opciones.data?.estados ?? []).map((e) => ({
                  valor: e,
                  texto: estadoTexto(e),
                }))}
                alCambiar={(estado) => cambiar({ estado })}
                alVerTodos={() => verTodos("estado")}
              />
              <div className="bt-fld">
                <Cabecera
                  clave="codexp"
                  activo={activo("codexp") || codTexto.trim() !== ""}
                  alVerTodos={() => verTodos("codexp")}
                />
                <input
                  id="bt-codexp"
                  list="bt-codigos"
                  value={codTexto}
                  placeholder="Todos"
                  autoComplete="off"
                  aria-describedby="bt-hcod"
                  aria-invalid={codNoExiste || undefined}
                  onChange={(e) => escribirCod(e.target.value)}
                />
                <datalist id="bt-codigos">
                  {(codigos ?? []).map((c) => (
                    <option key={c} value={c} />
                  ))}
                </datalist>
                <p className={codNoExiste ? "bt-hint err" : "bt-hint"} id="bt-hcod">
                  {codNoExiste ? "No existe ese Nº Exp: elija uno de la lista." : "Vacío = Todos."}
                </p>
              </div>
              <Desplegable
                clave="miembro"
                valor={criterios.miembro}
                opciones={(opciones.data?.miembros ?? []).map((m) => ({ valor: m, texto: m }))}
                alCambiar={(miembro) => cambiar({ miembro })}
                alVerTodos={() => verTodos("miembro")}
              />
              <Desplegable
                clave="empresa"
                valor={criterios.empresa}
                opciones={(opciones.data?.empresas ?? []).map((m) => ({ valor: m, texto: m }))}
                alCambiar={(empresa) => cambiar({ empresa })}
                alVerTodos={() => verTodos("empresa")}
              />
            </div>
          </form>
        </search>
        {opciones.isError && (
          <p className="err" role="alert">
            No se han podido cargar las opciones de los criterios.
          </p>
        )}
        <div className="bt-sub">
          <span className="bt-cl">Activos</span>
          <ul className="bt-chips" aria-label="Criterios activos">
            {activos.length === 0 ? (
              <li className="bt-none">Sin criterios: se muestran todos los expedientes.</li>
            ) : (
              activos.map((a) => (
                <li key={a.clave} className="chip">
                  {a.etiqueta}: {a.valor}
                  <button
                    type="button"
                    className="chip-x"
                    aria-label={`Quitar «${a.etiqueta}: ${a.valor}» (Ver Todos)`}
                    onClick={() => verTodos(a.clave)}
                  >
                    <Icon nombre="x" tam="sm" />
                  </button>
                </li>
              ))
            )}
          </ul>
          <button type="button" className="btn mini" disabled={!hayAlgo} onClick={verTodosGeneral}>
            <Icon nombre="reset" tam="sm" />
            Ver Todos
          </button>
        </div>
      </section>

      {hecho && (
        <p className="bt-msg" role="status">
          <Icon nombre="check" />
          {hecho}
        </p>
      )}
      {exportar.isError && (
        <p className="err" role="alert">
          No se ha podido generar el Excel.
        </p>
      )}

      <section className="card bt-lcard" aria-labelledby="bt-h" aria-busy={cargando}>
        <div className="bt-lhd">
          <h2 id="bt-h" aria-live="polite">
            Lista de Expedientes Filtrados
            {resultado.data && (
              <>
                {" "}
                (<span className="num">{miles(total)}</span>)
              </>
            )}
          </h2>
          <span className="bt-hint bt-ord">Orden: por id</span>
          <button
            type="button"
            className="btn"
            disabled={!elegida}
            aria-describedby="bt-why"
            onClick={() => elegida && abrir(elegida.id)}
          >
            <Icon nombre="file" tam="sm" />
            Detalle
          </button>
          <button
            type="button"
            className="btn pri"
            disabled={total === 0 || cargando || exportar.isPending}
            aria-describedby="bt-why"
            onClick={() => setEligiendo(true)}
          >
            <Icon nombre="download" tam="sm" />
            Exportar
          </button>
        </div>
        {resultado.isError ? (
          <p className="err bt-vac" role="alert">
            No se ha podido hacer la búsqueda.
          </p>
        ) : !resultado.data ? (
          <p className="cargando">Cargando…</p>
        ) : total === 0 ? (
          <div className="bt-vac">
            <b>Ningún expediente coincide con los criterios</b>
            Pruebe con otras palabras o quite algún criterio.
            <br />
            <button type="button" className="btn mini" onClick={verTodosGeneral}>
              Ver Todos
            </button>
          </div>
        ) : (
          <BusquedaTecnicaLista
            filas={filas}
            seleccion={elegida?.id ?? null}
            alSeleccionar={setSeleccion}
            alAbrir={abrir}
            alMover={setPosicion}
          />
        )}
        <div className="bt-lft">
          <span className="bt-pos num">{total > 0 ? posicion : ""}</span>
          <span className="bt-hint" id="bt-why">
            {porque}
          </span>
        </div>
      </section>
      {eligiendo && (
        <DialogoConsulta
          onEjecutar={(consulta) => {
            setEligiendo(false);
            exportar.mutate(consulta);
          }}
          onCerrar={() => setEligiendo(false)}
        />
      )}
      <div className="sr" role="status" aria-live="polite">
        {resultado.data
          ? `${miles(total)} ${total === 1 ? "expediente" : "expedientes"} filtrados`
          : ""}
      </div>
    </div>
  );
}
