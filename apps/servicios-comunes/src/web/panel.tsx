import { useQuery } from "@tanstack/react-query";
import { type ReactNode, useRef, useState } from "react";
import {
  type Columna,
  type DetalleTarea,
  ETIQUETA_COLUMNA,
  PANTALLAZOS_MAX,
  type ResumenTarea,
  type Ronda,
  urlVinculo,
  type Vinculo,
} from "../shared/tablero";
import { ErrorCampo, ErrorFormulario, enfocar, useAccion } from "./accion";
import { api } from "./cliente";
import { ETIQUETA_APROBADA_SIN_FICHA, pantallazos, ultimoRechazoVisible } from "./columnas";
import { CANCELADA, useContexto } from "./contexto";
import { Dialogo } from "./dialogo";
import {
  DialogoEditar,
  DialogoEnlace,
  DialogoEnlaceOlvidado,
  DialogoFecha,
  DialogoPersonas,
  DialogoQuitar,
} from "./dialogos-panel";
import { mensajeDe } from "./errores";
import { fechaCorta } from "./fechas";
import { FichaPrueba } from "./ficha";
import { validarComentario } from "./formularios";
import { describirMovimiento, viaAsistente } from "./historial";
import { Miniaturas } from "./miniaturas";
import { disponibles } from "./pantallazos";
import { esColumnaFinal } from "./pasos";
import {
  pistaDescartar,
  puedeAnadirAPropuesta,
  puedeAnadirOlvidado,
  puedeCambiarPersonas,
  puedeEditarTarea,
  puedeEnlazar,
  puedeEscribirEn,
  puedeMover,
  puedeProbarTarea,
  puedeRecolocarTarea,
  quienPrueba,
} from "./permisos";
import { altaPor } from "./personas";
import { faltan, subirPendientes } from "./subidas";
import { mensajeVersion } from "./version";
import { useColeccion, ZonaPantallazos } from "./zona-pantallazos";

type Props = {
  id: number;
  modoInicial: "detalle" | "ficha";
  /** Lo que ya se sabe de la tarea por el tablero: permite pintar la cabecera mientras carga. */
  resumen?: ResumenTarea;
  todas: readonly ResumenTarea[];
  onCerrar: () => void;
  onMover: (tarea: ResumenTarea, destino?: Columna) => void;
};

type Modo = "detalle" | "ficha" | { enviada: DetalleTarea };

// Las secciones plegables recuerdan si estaban abiertas entre un detalle y otro.
const ABIERTAS: Record<string, boolean> = { desc: true, rondas: true };

export function Panel({ id, modoInicial, resumen, todas, onCerrar, onMover }: Props) {
  const consulta = useQuery({
    queryKey: ["detalle", id],
    queryFn: ({ signal }) => api.detalle(id, signal),
    retry: false,
  });
  const [modo, setModo] = useState<Modo>(modoInicial);
  const t = consulta.data;
  const cabecera = t ?? resumen;

  return (
    <Dialogo idTitulo="dr-t" clase="drawer" onCerrar={onCerrar}>
      <header className="dr-h">
        {cabecera ? (
          <CabeceraPanel tarea={cabecera} />
        ) : (
          <h2
            id="dr-t"
            tabIndex={-1}
            style={{ fontSize: 19, color: "var(--navy)", margin: "4px 0 10px" }}
          >
            Tarea
          </h2>
        )}
        <button type="button" className="btn mini dr-x" onClick={onCerrar}>
          Cerrar
        </button>
      </header>
      {consulta.isPending ? (
        <div className="dr-b" aria-busy="true">
          <p className="sub" role="status">
            Cargando la tarea…
          </p>
          <div className="sk" />
          <div className="sk" />
        </div>
      ) : !t ? (
        <div className="dr-b">
          <div className="note red" role="alert">
            <span>
              <b>No se ha podido cargar la tarea.</b> {mensajeDe(consulta.error, false)} No se ha
              cambiado nada.
            </span>
          </div>
          <div className="acts" style={{ justifyContent: "flex-start" }}>
            <button type="button" className="btn pri" onClick={() => void consulta.refetch()}>
              Reintentar
            </button>
            <button type="button" className="btn" onClick={onCerrar}>
              Cerrar
            </button>
          </div>
        </div>
      ) : (
        <>
          {consulta.isError && (
            // El contenido se queda: puede haber algo escrito en sus formularios.
            <div className="note red" role="alert">
              <span>
                <b>No se ha podido actualizar la tarea.</b> Se muestra la última cargada.{" "}
                {mensajeDe(consulta.error, false)}
              </span>
            </div>
          )}
          {modo === "ficha" ? (
            <CuerpoFicha
              tarea={t}
              onVolver={() => setModo("detalle")}
              onEnviada={(d) => setModo({ enviada: d })}
            />
          ) : typeof modo === "object" ? (
            <Enviada detalle={modo.enviada} onCerrar={onCerrar} />
          ) : (
            <CuerpoDetalle
              tarea={t}
              todas={todas}
              onFicha={() => setModo("ficha")}
              onMover={onMover}
            />
          )}
        </>
      )}
    </Dialogo>
  );
}

function CabeceraPanel({ tarea: t }: { tarea: ResumenTarea }) {
  const { nombreApp } = useContexto();
  const alta = altaPor(t.autor, t.solicitantes);
  return (
    <>
      <p className="dr-id">
        <span className="code num">{t.codigo}</span>
        <span className="badge b-amb">{ETIQUETA_COLUMNA[t.columna]}</span>
        <span className={`badge ${t.ronda ? "b-blu" : "b-gry"}`}>
          {t.ronda ? `Ronda ${t.ronda}` : "Sin ronda"}
        </span>
      </p>
      <h2
        id="dr-t"
        tabIndex={-1}
        style={{ fontSize: 19, margin: "4px 0 2px", color: "var(--navy)" }}
      >
        {t.titulo}
      </h2>
      <p className="sub">
        <span className="app">{nombreApp(t.aplicacion)}</span> · Creada: {fechaCorta(t.creadaEn)} ·{" "}
        {t.fechaPrevista ? `Prevista: ${fechaCorta(t.fechaPrevista)}` : "Sin fecha prevista"}
      </p>
      <dl className="kv" style={{ padding: "6px 0 10px" }}>
        <dt>Solicita</dt>
        <dd>{t.solicitantes.join(", ")}</dd>
        <dt>Resuelve</dt>
        <dd>{t.resolutores.length ? t.resolutores.join(", ") : "Sin asignar"}</dd>
        {t.pantalla && (
          <>
            <dt>Pantalla</dt>
            <dd>{t.pantalla}</dd>
          </>
        )}
        {alta && (
          <>
            <dt>Dada de alta por</dt>
            <dd>{alta}</dd>
          </>
        )}
      </dl>
    </>
  );
}

function Seccion({
  clave,
  titulo,
  children,
}: {
  clave: string;
  titulo: ReactNode;
  children: ReactNode;
}) {
  return (
    <details
      open={ABIERTAS[clave] ?? false}
      onToggle={(ev) => {
        ABIERTAS[clave] = ev.currentTarget.open;
      }}
    >
      <summary>{titulo}</summary>
      <div>{children}</div>
    </details>
  );
}

function CuerpoDetalle({
  tarea: t,
  todas,
  onFicha,
  onMover,
}: {
  tarea: DetalleTarea;
  todas: readonly ResumenTarea[];
  onFicha: () => void;
  onMover: (tarea: ResumenTarea, destino?: Columna) => void;
}) {
  const { caps, pendientes, reintentarSubida, reintentando } = useContexto();
  const [dialogo, setDialogo] = useState<
    | { tipo: "fecha" | "enlace" | "personas" | "editar" }
    | { tipo: "quitar"; vinculo: Vinculo; ronda: number }
    | { tipo: "olvidado"; ronda: number }
    | null
  >(null);
  // Fuera de rechazadas, desarrollo y prueba, el rechazo ya está resuelto o no viene al caso: queda en su ronda, no como aviso.
  const ultimoRechazo = ultimoRechazoVisible(t.columna) ? t.ultimoMotivoRechazo : null;
  const falta = faltan(pendientes[t.id] ?? []);
  const comentarios = t.movimientos.filter((m) => m.tipo === "comentario");
  const propuesta = t.pantallazos.filter((p) => p.ronda === null);
  const retirada = !t.aplicacionActiva;
  const fin = esColumnaFinal(t.columna);

  return (
    <div className="dr-b">
      {puedeProbarTarea(caps, t) && (
        <div>
          <button type="button" className="btn pri" onClick={onFicha}>
            Probar: enviar la ficha
          </button>
        </div>
      )}
      {puedeEditarTarea(caps, t) && (
        <div>
          <button type="button" className="btn" onClick={() => setDialogo({ tipo: "editar" })}>
            Editar la propuesta…
          </button>
        </div>
      )}
      {quienPrueba(caps, t) && (
        <div className="note">
          <span>{quienPrueba(caps, t)}</span>
        </div>
      )}
      {t.columna === "prueba" && caps.suplantacion && (
        <div className="note amb">
          <span>
            Enviar la ficha de prueba no está disponible en una suplantación, ni siquiera en modo
            «actuar».
          </span>
        </div>
      )}
      {retirada && (
        <div className="note">
          <span>
            La aplicación de esta tarea ya no está en la configuración: solo se puede leer.
          </span>
        </div>
      )}
      {t.aprobadaSinFicha && (
        <div className="note amb">
          <span>
            <b>{ETIQUETA_APROBADA_SIN_FICHA}.</b> La aprobó la administración sin que se enviara una
            ficha de prueba: cuenta como hecha, pero no como una prueba superada.
          </span>
        </div>
      )}
      {ultimoRechazo && (
        <div className="note red">
          <span>
            <b>Último rechazo:</b> {ultimoRechazo}
          </span>
        </div>
      )}
      {falta.length > 0 && (
        <div className="note amb" role="alert">
          <span>
            <b>Falta subir {pantallazos(falta.length)}:</b>{" "}
            {falta.map((e) => `«${e.nombre}»`).join(", ")}. La tarea está creada; solo hay que
            reintentar la subida.
          </span>
          {puedeEscribirEn(caps, t) && (
            <button
              type="button"
              className="btn mini"
              disabled={reintentando}
              onClick={() => void reintentarSubida(t.id)}
            >
              {reintentando ? "Subiendo…" : "Reintentar la subida"}
            </button>
          )}
        </div>
      )}
      {caps.papel === "admin" && (
        <section className="card" style={{ padding: 14 }} aria-labelledby={`adm-${t.id}`}>
          <p className="eyebrow" id={`adm-${t.id}`}>
            Solo administración
          </p>
          {!caps.puedeAdministrar ? (
            <p className="hint" style={{ marginTop: 6 }}>
              Las acciones de administración no están disponibles en una suplantación de solo
              lectura.
            </p>
          ) : (
            <>
              <dl className="kv" style={{ margin: "8px 0 12px" }}>
                <dt>Fecha prevista</dt>
                <dd>{t.fechaPrevista ? fechaCorta(t.fechaPrevista) : "Sin fecha"}</dd>
                <dt>Planificación</dt>
                <dd>{t.columna === "backlog" ? "Sin planificar" : "Planificada"}</dd>
              </dl>
              <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                <button
                  type="button"
                  className="btn mini"
                  disabled={!puedeMover(caps, t)}
                  onClick={() => onMover(t)}
                >
                  Mover a…
                </button>
                <button
                  type="button"
                  className="btn mini"
                  disabled={retirada || fin || t.columna === "backlog"}
                  onClick={() => setDialogo({ tipo: "fecha" })}
                >
                  Cambiar fecha…
                </button>
                <button
                  type="button"
                  className="btn mini"
                  disabled={!puedeEnlazar(caps, t)}
                  onClick={() => setDialogo({ tipo: "enlace" })}
                >
                  Añadir issue o PR…
                </button>
                <button
                  type="button"
                  className="btn mini"
                  disabled={!puedeCambiarPersonas(caps, t)}
                  onClick={() => setDialogo({ tipo: "personas" })}
                >
                  Cambiar personas…
                </button>
                <button
                  type="button"
                  className="btn mini dng"
                  disabled={!puedeMover(caps, t) || t.columna !== "backlog"}
                  onClick={() => onMover(t, "descartada")}
                >
                  Descartar…
                </button>
              </div>
              <p className="hint" style={{ marginTop: 8 }}>
                {fin && !puedeRecolocarTarea(caps, t)
                  ? "Esta tarea ya no admite cambios de columna. "
                  : ""}
                {pistaDescartar(caps, t)}
                {t.columna === "backlog" ? "La fecha se pone al planificar. " : ""}
                Cada cambio de fecha pide un motivo y todo queda en el historial.
              </p>
            </>
          )}
        </section>
      )}
      <Seccion clave="desc" titulo="Descripción y pantallazos">
        <section>
          <h3>Descripción</h3>
          <p style={{ whiteSpace: "pre-wrap" }}>{t.descripcion || "Sin descripción."}</p>
        </section>
        <section>
          <h3 id="pics-h" tabIndex={-1}>
            Pantallazos de la propuesta{" "}
            <span className="num sub">
              ({disponibles(propuesta).length} de {PANTALLAZOS_MAX})
            </span>
          </h3>
          <Miniaturas
            tarea={t}
            lista={propuesta}
            grupo="propuesta"
            vacio="La propuesta no tiene pantallazos."
          />
        </section>
        <AnadirPantallazos tarea={t} existentes={disponibles(propuesta).length} />
      </Seccion>
      <Seccion clave="rondas" titulo={`Rondas (${t.rondas.length})`}>
        <Rondas
          tarea={t}
          alQuitar={(vinculo, ronda) => setDialogo({ tipo: "quitar", vinculo, ronda })}
          alAnadir={() => setDialogo({ tipo: "enlace" })}
          alAnadirOlvidado={(ronda) => setDialogo({ tipo: "olvidado", ronda })}
        />
      </Seccion>
      <Seccion clave="coment" titulo={`Comentarios (${comentarios.length})`}>
        <ul>
          {comentarios.length === 0 && (
            <li className="sub" style={{ padding: "8px 0" }}>
              Todavía no hay comentarios.
              {puedeEscribirEn(caps, t) ? " Puede escribir el primero." : ""}
            </li>
          )}
          {comentarios.map((c) => (
            <li className="cm" key={c.id}>
              <b>{c.autor}</b>
              <span className="sub"> · {fechaCorta(c.momento)}</span>
              <p style={{ whiteSpace: "pre-wrap" }}>{c.texto}</p>
            </li>
          ))}
        </ul>
        {puedeEscribirEn(caps, t) ? (
          <FormularioComentario tarea={t} />
        ) : (
          <p className="hint">
            {retirada
              ? "La aplicación está retirada: no se puede comentar."
              : "En una suplantación de solo lectura no se pueden publicar comentarios."}
          </p>
        )}
      </Seccion>
      <Seccion clave="hist" titulo="Historial">
        <ol className="tl">
          {[...t.movimientos].reverse().map((m) => (
            <li key={m.id}>
              <b>{m.autor}</b>
              {m.asistente !== undefined && <span className="sub">, {viaAsistente(m)}</span>}
              {m.actor && <span className="sub"> (actuando: {m.actor})</span>}
              <span className="sub"> · {fechaCorta(m.momento)}</span>
              <br />
              {m.tipo === "editar" ? (
                <div className="tl-prev">{describirMovimiento(m)}</div>
              ) : (
                describirMovimiento(m)
              )}
            </li>
          ))}
        </ol>
      </Seccion>
      {dialogo?.tipo === "fecha" && <DialogoFecha tarea={t} onCerrar={() => setDialogo(null)} />}
      {dialogo?.tipo === "enlace" && <DialogoEnlace tarea={t} onCerrar={() => setDialogo(null)} />}
      {dialogo?.tipo === "editar" && <DialogoEditar tarea={t} onCerrar={() => setDialogo(null)} />}
      {dialogo?.tipo === "personas" && (
        <DialogoPersonas tarea={t} todas={todas} onCerrar={() => setDialogo(null)} />
      )}
      {dialogo?.tipo === "olvidado" && (
        <DialogoEnlaceOlvidado tarea={t} ronda={dialogo.ronda} onCerrar={() => setDialogo(null)} />
      )}
      {dialogo?.tipo === "quitar" && (
        <DialogoQuitar
          tarea={t}
          vinculo={dialogo.vinculo}
          ronda={dialogo.ronda}
          onCerrar={() => setDialogo(null)}
        />
      )}
    </div>
  );
}

function FormularioComentario({ tarea }: { tarea: DetalleTarea }) {
  const { anunciar } = useContexto();
  const [texto, setTexto] = useState("");
  const [errorCampo, setErrorCampo] = useState<string>();
  const { enviando, error, ejecutar } = useAccion();
  const campo = useRef<HTMLTextAreaElement>(null);

  const publicar = async (ev: React.FormEvent) => {
    ev.preventDefault();
    const v = validarComentario(texto);
    setErrorCampo(v.ok ? undefined : v.errores.texto);
    if (!v.ok) return enfocar(`cm-${tarea.id}`);
    const r = await ejecutar(`Publicar un comentario en ${tarea.codigo}.`, (o) =>
      api.comentar(tarea.id, { texto: v.valor }, o),
    );
    if (r) {
      setTexto("");
      anunciar("Comentario publicado.");
      campo.current?.focus();
    }
  };

  return (
    <form noValidate onSubmit={publicar}>
      <div className="fld">
        <label htmlFor={`cm-${tarea.id}`}>Añadir un comentario</label>
        <textarea
          id={`cm-${tarea.id}`}
          ref={campo}
          rows={2}
          value={texto}
          aria-describedby={`cm-e-${tarea.id}`}
          aria-invalid={errorCampo ? true : undefined}
          onChange={(ev) => setTexto(ev.target.value)}
        />
        <ErrorCampo id={`cm-e-${tarea.id}`} mensaje={errorCampo} />
      </div>
      <ErrorFormulario mensaje={error} />
      <div className="acts" style={{ marginTop: -8 }}>
        <button type="submit" className="btn pri mini" disabled={enviando}>
          {enviando ? "Publicando…" : "Publicar comentario"}
        </button>
      </div>
    </form>
  );
}

/** Más pantallazos para la propuesta desde el detalle (en «Para prueba» van con la ficha). */
function AnadirPantallazos({ tarea: t, existentes }: { tarea: DetalleTarea; existentes: number }) {
  const { caps, escribir, anunciar } = useContexto();
  const [abierto, setAbierto] = useState(false);
  const [mensaje, setMensaje] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);
  const ocupada = useRef(false);
  const { aplicarDetalle } = useContexto();
  const hueco = Math.max(0, PANTALLAZOS_MAX - existentes);
  const coleccion = useColeccion(hueco);
  const boton = useRef<HTMLButtonElement>(null);

  if (!puedeAnadirAPropuesta(caps, t)) return null;
  if (hueco === 0)
    return (
      <p className="hint">La propuesta ya tiene los {PANTALLAZOS_MAX} pantallazos permitidos.</p>
    );
  if (!abierto) {
    return (
      <div>
        <button ref={boton} type="button" className="btn mini" onClick={() => setAbierto(true)}>
          Añadir pantallazos…
        </button>
      </div>
    );
  }

  const subir = async () => {
    if (ocupada.current) return;
    if (coleccion.elementos.length === 0) {
      setMensaje("Añada al menos un pantallazo antes de subirlos.");
      return;
    }
    ocupada.current = true;
    setEnviando(true);
    setMensaje(null);
    try {
      const r = await escribir(`Añadir pantallazos a ${t.codigo}.`, (o) =>
        subirPendientes(
          coleccion.elementos,
          async (e) => {
            await api.subirPantallazo(t.id, "propuesta", e.archivo, e.tipo, o);
          },
          (e) => mensajeDe(e, true),
          coleccion.reemplazar,
        ),
      );
      if (r === CANCELADA) return;
      // Los subidos pasan a la lista de la propuesta: si siguieran aquí, contarían dos veces para el máximo.
      for (const e of r) if (e.estado === "subido" && e.vista) URL.revokeObjectURL(e.vista);
      coleccion.reemplazar(faltan(r));
      // Se refresca la tarea para ver los pantallazos subidos, tanto si han ido todos como si no.
      aplicarDetalle(await api.detalle(t.id));
      if (faltan(r).length === 0) {
        anunciar(
          `${pantallazos(r.length)} ${r.length === 1 ? "añadido" : "añadidos"} a ${t.codigo}.`,
        );
        coleccion.reiniciar();
        setAbierto(false);
      } else {
        setMensaje(
          `No se han podido subir ${faltan(r)
            .map((e) => `«${e.nombre}»`)
            .join(
              ", ",
            )}. Los demás ya están subidos; pulse «Subir los pantallazos» para reintentar solo esos.`,
        );
      }
    } catch (e) {
      setMensaje(mensajeDe(e, true));
    } finally {
      ocupada.current = false;
      setEnviando(false);
    }
  };

  return (
    <>
      <ZonaPantallazos
        coleccion={coleccion}
        titulo="Añadir pantallazos a la propuesta"
        ayuda={`Caben ${hueco} más.`}
      />
      <ErrorFormulario mensaje={mensaje} />
      <div className="acts" style={{ justifyContent: "flex-start", margin: 0 }}>
        <button
          type="button"
          className="btn pri mini"
          disabled={enviando}
          onClick={() => void subir()}
        >
          {enviando ? "Subiendo…" : "Subir los pantallazos"}
        </button>
        <button
          type="button"
          className="btn mini"
          onClick={() => {
            coleccion.reiniciar();
            setMensaje(null);
            setAbierto(false);
          }}
        >
          Cancelar
        </button>
      </div>
    </>
  );
}

function resultadoRonda(r: Ronda, t: DetalleTarea): { texto: string; clase: string } {
  if (r.ficha) {
    return r.ficha.resultado === "aprobada"
      ? { texto: "Aprobada", clase: "b-grn" }
      : { texto: "Rechazada", clase: "b-red" };
  }
  if (r.cerrada) return { texto: "Cerrada sin ficha", clase: "b-amb" };
  if (r.numero === t.ronda && t.columna === "prueba")
    return { texto: "Pendiente de prueba", clase: "b-amb" };
  if (r.numero === t.ronda && t.columna === "desarrollo")
    return { texto: "En desarrollo", clase: "b-blu" };
  return { texto: "Sin ficha", clase: "b-gry" };
}

const enlace = (v: Vinculo) => (
  <a
    className="lk"
    href={urlVinculo(v.tipo, v.repositorio, v.numero)}
    target="_blank"
    rel="noreferrer"
    aria-label={`${v.tipo === "pr" ? "PR" : "Issue"} ${v.repositorio} número ${v.numero} (se abre el repositorio en otra pestaña)`}
  >
    {v.repositorio}#{v.numero}
  </a>
);

function Rondas({
  tarea: t,
  alQuitar,
  alAnadir,
  alAnadirOlvidado,
}: {
  tarea: DetalleTarea;
  alQuitar: (v: Vinculo, ronda: number) => void;
  alAnadir: () => void;
  alAnadirOlvidado: (ronda: number) => void;
}) {
  const { caps } = useContexto();
  const olvidable = puedeAnadirOlvidado(caps, t);
  const { autor, creadaEn } = t;
  const propuesta = disponibles(t.pantallazos.filter((p) => p.ronda === null)).length;
  const editable = puedeEnlazar(caps, t);
  return (
    <>
      <p className="sub">
        De la propuesta a la aprobación, en orden. Cada ronda guarda sus enlaces, su versión y su
        ficha. Una ficha enviada no se edita.
      </p>
      <ol className="trace">
        <li className="tr-s">
          <b>Propuesta</b>{" "}
          <span className="sub">
            · creada el {fechaCorta(creadaEn)} por {autor}
            {propuesta ? ` · ${pantallazos(propuesta)}` : ""}
          </span>
        </li>
        {t.rondas.map((r) => {
          const res = resultadoRonda(r, t);
          const abierta = r.numero === t.ronda;
          const f = r.ficha;
          const fotos = t.pantallazos.filter((p) => p.ronda === r.numero);
          const v = f
            ? mensajeVersion({
                versionCambiada: f.versionCambiada,
                versionProbada: r.version,
                versionAlEnviar: f.version,
              })
            : null;
          return (
            <li key={r.numero}>
              <details className="rnd" open={abierta}>
                <summary>
                  <span>Ronda {r.numero}</span>{" "}
                  <span className={`badge ${res.clase}`}>{res.texto}</span>{" "}
                  <span className="rs sub">
                    {f ? `por ${f.autor}, ${fechaCorta(f.enviadaEn)} · ` : ""}
                    {r.version ? `versión ${r.version} · ` : ""}
                    {r.issues.length} {r.issues.length === 1 ? "issue" : "issues"} ·{" "}
                    {r.prs.length ? `${r.prs.length} PR` : "sin PR"}
                  </span>
                </summary>
                <div>
                  <dl className="kv">
                    {r.cerrada && (
                      <>
                        <dt>Cerrada sin ficha</dt>
                        <dd>
                          {fechaCorta(r.cerrada.en)} · {r.cerrada.motivo}
                        </dd>
                      </>
                    )}
                    {r.version && (
                      <>
                        <dt>Versión probada</dt>
                        <dd className="num">{r.version}</dd>
                      </>
                    )}
                    {f && (
                      <>
                        <dt>Versión al enviar la ficha</dt>
                        <dd className="num">{f.version ?? "No se pudo leer"}</dd>
                        <dt>Versión</dt>
                        <dd>{v?.texto}</dd>
                        <dt>Qué probó</dt>
                        <dd style={{ whiteSpace: "pre-wrap" }}>{f.probado}</dd>
                        {f.mal && (
                          <>
                            <dt>Qué estaba mal</dt>
                            <dd>
                              <span
                                className="rej"
                                style={{ display: "inline-block", whiteSpace: "pre-wrap" }}
                              >
                                {f.mal}
                              </span>
                            </dd>
                          </>
                        )}
                      </>
                    )}
                    <dt>Pantallazos de la ronda</dt>
                    <dd>
                      {!f && fotos.length === 0 ? (
                        <span className="sub">Se añaden al enviar la ficha.</span>
                      ) : (
                        <>
                          <Miniaturas
                            tarea={t}
                            lista={fotos}
                            grupo={`ronda ${r.numero}`}
                            vacio="Esta ronda no tiene pantallazos."
                          />
                          <span className="sub num">
                            {disponibles(fotos).length} de {PANTALLAZOS_MAX}
                          </span>
                        </>
                      )}
                    </dd>
                  </dl>
                  <div className="code-b">
                    <p className="eyebrow">Código · información técnica</p>
                    <div className="cols2">
                      <div>
                        <h4>Issues</h4>
                        <ListaEnlaces
                          vinculos={r.issues}
                          vacio="Ninguna issue."
                          puedeQuitar={editable && abierta && !f}
                          alQuitar={(v) => alQuitar(v, r.numero)}
                        />
                      </div>
                      <div>
                        <h4>PR</h4>
                        <ListaEnlaces
                          vinculos={r.prs}
                          vacio="Todavía no hay ninguna PR."
                          puedeQuitar={editable && abierta && !f}
                          alQuitar={(v) => alQuitar(v, r.numero)}
                        />
                      </div>
                    </div>
                    {editable && abierta && !f && (
                      <button type="button" className="btn mini" onClick={alAnadir}>
                        Añadir issue o PR…
                      </button>
                    )}
                    {olvidable && f && (
                      <>
                        <p className="hint">
                          Esta ronda está cerrada: nada de lo que tiene se cambia ni se quita. Si
                          faltó una issue o PR, se puede añadir con un motivo; quedará marcada como
                          añadida después.
                        </p>
                        <button
                          type="button"
                          className="btn mini"
                          onClick={() => alAnadirOlvidado(r.numero)}
                        >
                          Añadir un enlace olvidado…
                        </button>
                      </>
                    )}
                  </div>
                </div>
              </details>
            </li>
          );
        })}
      </ol>
      {t.rondas.length === 0 && (
        <p className="sub">
          Todavía no hay rondas: la primera empieza al vincular la primera issue.
        </p>
      )}
    </>
  );
}

function ListaEnlaces({
  vinculos,
  vacio,
  puedeQuitar,
  alQuitar,
}: {
  vinculos: readonly Vinculo[];
  vacio: string;
  puedeQuitar: boolean;
  alQuitar: (v: Vinculo) => void;
}) {
  return (
    <ul className="lks">
      {vinculos.length === 0 && <li className="sub">{vacio}</li>}
      {vinculos.map((v) => (
        <li key={v.id}>
          {enlace(v)}{" "}
          <span className="sub">
            · {v.autor}, {fechaCorta(v.creadoEn)}
          </span>
          {v.motivoTarde !== null && (
            <>
              {" "}
              <span className="badge b-amb">Añadido después</span>
              <span className="hint" style={{ display: "block" }}>
                Se añadió con la ronda ya cerrada. Motivo: {v.motivoTarde}
              </span>
            </>
          )}
          {puedeQuitar && (
            <>
              {" "}
              <button
                type="button"
                className="btn mini"
                aria-label={`Quitar ${v.tipo === "pr" ? "la PR" : "la issue"} ${v.repositorio}#${v.numero}`}
                onClick={() => alQuitar(v)}
              >
                Quitar
              </button>
            </>
          )}
        </li>
      ))}
    </ul>
  );
}

function CuerpoFicha({
  tarea,
  onVolver,
  onEnviada,
}: {
  tarea: DetalleTarea;
  onVolver: () => void;
  onEnviada: (d: DetalleTarea) => void;
}) {
  const ultimoRechazo = tarea.ultimoMotivoRechazo;
  const propuesta = tarea.pantallazos.filter((p) => p.ronda === null);
  return (
    <div className="dr-b">
      <button
        type="button"
        className="btn mini"
        style={{ justifySelf: "start" }}
        onClick={onVolver}
      >
        ← Volver al detalle
      </button>
      {ultimoRechazo && (
        <div className="note red">
          <span>
            <b>Último rechazo:</b> {ultimoRechazo}
          </span>
        </div>
      )}
      <Seccion clave="fdesc" titulo="Descripción y pantallazos de la tarea">
        <p style={{ whiteSpace: "pre-wrap" }}>{tarea.descripcion || "Sin descripción."}</p>
        <Miniaturas
          tarea={tarea}
          lista={propuesta}
          grupo="propuesta"
          vacio="La propuesta no tiene pantallazos."
        />
      </Seccion>
      <FichaPrueba tarea={tarea} onVolver={onVolver} onEnviada={onEnviada} />
    </div>
  );
}

function Enviada({ detalle, onCerrar }: { detalle: DetalleTarea; onCerrar: () => void }) {
  const ronda = detalle.rondas.at(-1);
  const f = ronda?.ficha;
  const v = f
    ? mensajeVersion({
        versionCambiada: f.versionCambiada,
        versionProbada: ronda?.version ?? null,
        versionAlEnviar: f.version,
      })
    : null;
  return (
    <div className="dr-b">
      <div className={`note ${detalle.columna === "rechazada" ? "red" : ""}`} role="status">
        <span>
          <b>Ficha enviada.</b> {detalle.codigo} está ahora en «{ETIQUETA_COLUMNA[detalle.columna]}
          ».
          {v ? ` ${v.texto}` : ""}
        </span>
      </div>
      <button type="button" className="btn pri" style={{ justifySelf: "start" }} onClick={onCerrar}>
        Volver al tablero
      </button>
    </div>
  );
}
