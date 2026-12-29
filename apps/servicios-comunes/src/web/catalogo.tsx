import { useMutation, useQuery } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import {
  COMENTARIO_MAX,
  type Cuestionario as DatosCuestionario,
  type Decision,
  ETIQUETA_DECISION,
  type Funcion,
  type Respuesta,
} from "../shared/catalogo";
import type { Me } from "../shared/me";
import {
  type EstadoFiltro,
  filtrarFunciones,
  notaDeUso,
  progreso,
  progresoPorArea,
} from "./catalogo-filtros";
import { rutaCatalogo, rutaResultados } from "./catalogo-ruta";
import { catalogosPropios } from "./catalogos";
import { api } from "./cliente";
import { CANCELADA, Proveedor, useContexto } from "./contexto";
import { ErrorApi } from "./errores";
import { serializarGuardados, vaciarEsperas } from "./guardado-serie";

const DECISIONES: Decision[] = ["queda", "depreca", "nose"];
const VACIA: Respuesta = { decision: null, comentario: "" };
/** Espera tras la última tecla antes de guardar un comentario. */
const ESPERA_COMENTARIO_MS = 700;

type Guardado = "guardando" | "guardado" | { error: string };

const SIN_RESPUESTA =
  "No se ha podido guardar. Compruebe la conexión y vuelva a marcar la respuesta o a editar el comentario.";
const mensajeDe = (error: unknown) =>
  error instanceof ErrorApi && error.estado !== 0 ? error.message : SIN_RESPUESTA;

function TarjetaFuncion({
  funcion,
  respuesta,
  guardado,
  soloLectura,
  onDecision,
  onComentario,
  onGuardarYa,
  onQuitar,
}: {
  funcion: Funcion;
  respuesta: Respuesta;
  guardado: Guardado | undefined;
  soloLectura: boolean;
  onDecision: (d: Decision) => void;
  onComentario: (texto: string) => void;
  onGuardarYa: () => void;
  onQuitar: () => void;
}) {
  const nota = notaDeUso(funcion.uso);
  const d = respuesta.decision;
  return (
    <article className="card ct-fn" id={`u-${funcion.id}`} data-state={d ?? undefined}>
      <header>
        <span className="ct-id">{funcion.id}</span>
        <h3>{funcion.nombre}</h3>
        <span
          className={`badge ${d === "queda" ? "b-grn" : d === "depreca" ? "b-red" : d ? "b-amb" : "b-gry"}`}
        >
          {d ? ETIQUETA_DECISION[d] : "Pendiente"}
        </span>
      </header>
      <p>{funcion.descripcion}</p>
      <p className="ct-donde">
        <b>Dónde está:</b> {funcion.donde}
      </p>
      <p className="ct-quien">
        <b>Quién puede usarla:</b> {funcion.quien}
      </p>
      {nota && <p className="note">{nota}</p>}
      <fieldset className="ct-op" disabled={soloLectura}>
        <legend>¿Qué debe ocurrir con esta función en la nueva aplicación web?</legend>
        <div className="seg ct-seg">
          {DECISIONES.map((opcion) => (
            <label key={opcion} className={opcion}>
              <input
                type="radio"
                name={`d-${funcion.id}`}
                value={opcion}
                checked={d === opcion}
                onChange={() => onDecision(opcion)}
              />
              {ETIQUETA_DECISION[opcion]}
            </label>
          ))}
          <button
            type="button"
            className="btn mini ct-quitar"
            onClick={onQuitar}
            disabled={!d && !respuesta.comentario}
          >
            Quitar respuesta
          </button>
        </div>
      </fieldset>
      <div className="fld ct-cm">
        <label htmlFor={`c-${funcion.id}`}>Comentario (opcional)</label>
        <textarea
          id={`c-${funcion.id}`}
          rows={2}
          maxLength={COMENTARIO_MAX}
          disabled={soloLectura}
          placeholder="Por ejemplo: «La uso a diario» o «Hace años que no la utilizo»"
          value={respuesta.comentario}
          onChange={(e) => onComentario(e.target.value)}
          onBlur={onGuardarYa}
        />
      </div>
      <p className="ct-estado" role="status" aria-live="polite">
        {guardado === "guardando" && "Guardando…"}
        {guardado === "guardado" && "Guardado"}
        {typeof guardado === "object" && <span className="ct-error">{guardado.error}</span>}
      </p>
    </article>
  );
}

function Cuestionario({ clave, datos, me }: { clave: string; datos: DatosCuestionario; me: Me }) {
  const { escribir } = useContexto();
  const modo = me.impersonation?.mode;
  const soloLectura = modo === "ver";
  const actuando = modo === "actuar";

  const [respuestas, setRespuestas] = useState(datos.respuestas);
  const [guardados, setGuardados] = useState<Record<string, Guardado>>({});
  const [terminado, setTerminado] = useState(datos.terminado);
  const [filtro, setFiltro] = useState<{ estado: EstadoFiltro; area: string; texto: string }>({
    estado: "todas",
    area: "",
    texto: "",
  });
  const ultimas = useRef(respuestas);
  const esperas = useRef(new Map<string, ReturnType<typeof setTimeout>>());

  // Un PUT en vuelo por función: así una respuesta lenta no pisa a otra posterior.
  const guardarEnSerie = useRef(
    serializarGuardados<{ respuesta: Respuesta; actuando: boolean; keepalive: boolean }>(
      async (id, v) => {
        await api.responder(clave, id, v.respuesta, {
          confirmarActuar: v.actuando,
          keepalive: v.keepalive,
        });
      },
    ),
  );

  const enviar = async (id: string, keepalive = false) => {
    clearTimeout(esperas.current.get(id));
    esperas.current.delete(id);
    setGuardados((g) => ({ ...g, [id]: "guardando" }));
    try {
      await guardarEnSerie.current(id, {
        respuesta: ultimas.current[id] ?? VACIA,
        actuando,
        keepalive,
      });
      setGuardados((g) => ({ ...g, [id]: "guardado" }));
    } catch (error) {
      setGuardados((g) => ({ ...g, [id]: { error: mensajeDe(error) } }));
    }
  };
  const enviarRef = useRef(enviar);
  enviarRef.current = enviar;

  // Al salir de la página (otra ruta, cerrar o recargar la pestaña) se guardan los comentarios
  // que aún esperaban su turno; al cerrar, con `keepalive` para que el envío no se corte.
  useEffect(() => {
    const pendientes = esperas.current;
    const vaciar = () => vaciarEsperas(pendientes, (id) => void enviarRef.current(id, true));
    const alOcultar = () => {
      if (document.visibilityState === "hidden") vaciar();
    };
    window.addEventListener("pagehide", vaciar);
    document.addEventListener("visibilitychange", alOcultar);
    return () => {
      window.removeEventListener("pagehide", vaciar);
      document.removeEventListener("visibilitychange", alOcultar);
      vaciarEsperas(pendientes, (id) => void enviarRef.current(id));
    };
  }, []);

  const cambiar = (id: string, cambios: Partial<Respuesta>, diferido: boolean) => {
    const nueva = { ...(ultimas.current[id] ?? VACIA), ...cambios };
    const siguientes = { ...ultimas.current };
    if (nueva.decision || nueva.comentario.trim()) siguientes[id] = nueva;
    else delete siguientes[id];
    ultimas.current = siguientes;
    setRespuestas(siguientes);
    clearTimeout(esperas.current.get(id));
    if (diferido) {
      esperas.current.set(
        id,
        setTimeout(() => void enviar(id), ESPERA_COMENTARIO_MS),
      );
    } else {
      void enviar(id);
    }
  };

  const cierre = useMutation({
    mutationFn: (valor: boolean) =>
      escribir(
        valor ? "Marcar el cuestionario como terminado" : "Seguir respondiendo el cuestionario",
        (opciones) => api.terminarCatalogo(clave, valor, opciones),
      ),
    onSuccess: (r) => {
      if (r !== CANCELADA) setTerminado(r.terminado);
    },
  });

  const { respondidas, total, porcentaje } = progreso(datos.funciones, respuestas);
  const porArea = progresoPorArea(datos.funciones, respuestas);
  const visibles = filtrarFunciones(datos.funciones, respuestas, filtro);
  const prefijo = datos.funciones[0]?.id.split("-")[0];

  return (
    <>
      <div className="ct-cab">
        <p className="eyebrow">Versión del documento: {datos.version}</p>
        <h1>{datos.nombre}: ¿qué funciones deben pasar a la nueva aplicación web?</h1>
        {me.adminGeneral && (
          <a className="lk" href={rutaResultados(clave)}>
            Ver los resultados
          </a>
        )}
        <p className="ct-lead">
          Esta lista recoge, en lenguaje sencillo, todo lo que hoy permite hacer la herramienta «
          {datos.nombre}» y dónde se encuentra cada función. Les pedimos que indiquen, función por
          función, si <b>se queda</b> en la nueva aplicación web o si <b>se depreca</b> (no se
          trasladará porque ya no se utiliza).
        </p>
      </div>

      <section className="note ct-como" aria-label="Cómo responder">
        <div>
          <b>Cómo responder</b>
          <ul>
            <li>
              Cada función aparece con su explicación y el lugar exacto donde se encuentra hoy.
            </li>
            <li>
              Elija <b>Se queda</b>, <b>Se depreca</b> o <b>No lo sé</b>. Si lo desea, añada un
              comentario.
            </li>
            <li>
              Sus respuestas se guardan automáticamente con su usuario; puede cerrar y volver más
              tarde, y cambiarlas cuando quiera. Al terminar, pulse «He terminado».
            </li>
          </ul>
        </div>
      </section>

      {soloLectura && (
        <p className="note red" role="status">
          <span>
            Está viendo como otra persona (solo lectura): puede ver sus respuestas, pero no
            cambiarlas.
          </span>
        </p>
      )}

      <div className="ct-wrap">
        <aside className="ct-aside" aria-label="Panel de control">
          <section className="card ct-panel">
            <h2>Su participación</h2>
            <p className="ct-fuerte" role="status" aria-live="polite">
              Ha respondido {respondidas} de {total} funciones ({porcentaje} %).
            </p>
            <progress max={total} value={respondidas} aria-label="Progreso de respuestas" />
            <p className="ct-dim">
              Sus respuestas se guardan automáticamente; puede cerrar y volver más tarde.
            </p>
            {terminado && <p className="badge b-grn">Ha marcado el cuestionario como terminado</p>}
            <button
              type="button"
              className={terminado ? "btn" : "btn pri"}
              disabled={soloLectura || cierre.isPending}
              onClick={() => cierre.mutate(!terminado)}
            >
              {terminado ? "Seguir respondiendo" : "He terminado"}
            </button>
            {!terminado && respondidas < total && (
              <p className="ct-dim">
                Aún quedan {total - respondidas} sin responder; puede terminar igualmente.
              </p>
            )}
            {cierre.isError && (
              <p className="ct-error" role="alert">
                {mensajeDe(cierre.error)}
              </p>
            )}
          </section>

          <section className="card ct-panel">
            <h2>Filtrar</h2>
            <div className="fld">
              <label htmlFor="ct-estado">Mostrar</label>
              <select
                id="ct-estado"
                value={filtro.estado}
                onChange={(e) => setFiltro({ ...filtro, estado: e.target.value as EstadoFiltro })}
              >
                <option value="todas">Todas las funciones</option>
                <option value="pend">Pendientes de responder</option>
                <option value="resp">Ya respondidas</option>
                <option value="queda">Las que se quedan</option>
                <option value="depreca">Las que se deprecan</option>
                <option value="nose">Las que no sé</option>
              </select>
            </div>
            <div className="fld">
              <label htmlFor="ct-area">Área</label>
              <select
                id="ct-area"
                value={filtro.area}
                onChange={(e) => setFiltro({ ...filtro, area: e.target.value })}
              >
                <option value="">Todas las áreas</option>
                {datos.areas.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.nombre}
                  </option>
                ))}
              </select>
            </div>
            <div className="fld">
              <label htmlFor="ct-texto">Buscar texto</label>
              <input
                id="ct-texto"
                type="search"
                placeholder={`Palabra o código ${prefijo}-…`}
                value={filtro.texto}
                onChange={(e) => setFiltro({ ...filtro, texto: e.target.value })}
              />
            </div>
            <p className="ct-dim" role="status" aria-live="polite">
              Se muestran {visibles.length} de {total} funciones.
            </p>
          </section>

          <nav className="card ct-panel" aria-label="Áreas">
            <h2>Áreas</h2>
            <ul>
              {datos.areas.map((a) => (
                <li key={a.id}>
                  <a href={`#a-${a.id}`}>
                    <span>{a.nombre}</span>
                    <span className="num">
                      {porArea[a.id]?.respondidas ?? 0}/{porArea[a.id]?.total ?? 0}
                    </span>
                  </a>
                </li>
              ))}
            </ul>
          </nav>
        </aside>

        <div className="ct-lista">
          {datos.areas.map((area) => {
            const funciones = visibles.filter((f) => f.area === area.id);
            if (funciones.length === 0) return null;
            return (
              <section key={area.id} id={`a-${area.id}`} aria-labelledby={`h-${area.id}`}>
                <h2 id={`h-${area.id}`}>{area.nombre}</h2>
                <p className="ct-dim">
                  Respondidas {porArea[area.id]?.respondidas ?? 0} de {porArea[area.id]?.total ?? 0}{" "}
                  en esta área.
                </p>
                {funciones.map((f) => (
                  <TarjetaFuncion
                    key={f.id}
                    funcion={f}
                    respuesta={respuestas[f.id] ?? VACIA}
                    guardado={guardados[f.id]}
                    soloLectura={soloLectura}
                    onDecision={(d) => cambiar(f.id, { decision: d }, false)}
                    onComentario={(texto) => cambiar(f.id, { comentario: texto }, true)}
                    onGuardarYa={() => {
                      if (esperas.current.has(f.id)) void enviar(f.id);
                    }}
                    onQuitar={() => cambiar(f.id, { decision: null, comentario: "" }, false)}
                  />
                ))}
              </section>
            );
          })}
          {visibles.length === 0 && (
            <p className="card ct-vacio">Ninguna función coincide con el filtro elegido.</p>
          )}
        </div>
      </div>
    </>
  );
}

function CargarCuestionario({ clave, me }: { clave: string; me: Me }) {
  // Sin caché entre visitas ni recarga al volver a la pestaña: el cuestionario arranca con lo último guardado.
  const consulta = useQuery({
    queryKey: ["catalogo", clave],
    queryFn: ({ signal }) => api.catalogo(clave, signal),
    gcTime: 0,
    staleTime: 0,
    refetchOnWindowFocus: false,
  });
  if (consulta.isError) return <NoCargado error={consulta.error} />;
  if (!consulta.data) return <Cargando />;
  return <Cuestionario clave={clave} datos={consulta.data} me={me} />;
}

export const Cargando = () => (
  <p className="sub" role="status">
    Cargando…
  </p>
);

export const NoCargado = ({ error }: { error: unknown }) => (
  <p className="note red" role="alert">
    <span>
      <b>No se ha podido cargar el catálogo.</b>{" "}
      {error instanceof ErrorApi &&
        (error.estado === 404
          ? "Esta aplicación no tiene catálogo o usted no tiene acceso a ella."
          : error.message)}
    </span>
  </p>
);

/** Los catálogos que la persona puede responder; con uno solo, se abre directamente. */
function Lista({ me }: { me: Me }) {
  const consulta = useQuery({ ...catalogosPropios(), staleTime: 0 });
  if (consulta.isError) return <NoCargado error={consulta.error} />;
  if (!consulta.data) return <Cargando />;
  const [unico, ...resto] = consulta.data;
  if (unico && resto.length === 0) return <CargarCuestionario clave={unico.clave} me={me} />;
  return (
    <>
      <div className="ct-cab">
        <h1>Catálogo de funciones</h1>
        <p className="ct-lead">
          {unico
            ? "Elija la aplicación para indicar qué funciones deben pasar a la nueva aplicación web."
            : "Ahora mismo no hay ningún catálogo que pueda responder. Solo se muestran los de las aplicaciones a las que tiene acceso."}
        </p>
      </div>
      <ul className="ct-apps">
        {consulta.data.map((c) => (
          <li key={c.clave}>
            <a className="card" href={rutaCatalogo(c.clave)}>
              <b>{c.nombre}</b>
              <span className="ct-dim">
                Ha respondido {c.respondidas} de {c.totalFunciones} funciones.
              </span>
              {c.terminado && <span className="badge b-grn">Terminado</span>}
            </a>
          </li>
        ))}
      </ul>
    </>
  );
}

/** `clave` es la aplicación de la dirección; sin ella, la lista. */
export function Catalogo({ clave, me }: { clave: string | null; me: Me }) {
  useEffect(() => {
    document.title = "Catálogo de funciones";
  }, []);
  return (
    <Proveedor me={me}>
      {clave ? <CargarCuestionario clave={clave} me={me} /> : <Lista me={me} />}
    </Proveedor>
  );
}
