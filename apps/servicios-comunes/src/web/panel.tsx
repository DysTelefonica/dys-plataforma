import { useQuery } from "@tanstack/react-query";
import type { ReactNode } from "react";
import {
  type DetalleTarea,
  ETIQUETA_COLUMNA,
  PANTALLAZOS_MAX,
  type ResumenTarea,
  type Ronda,
  urlVinculo,
  type Vinculo,
} from "../shared/tablero";
import { api } from "./cliente";
import { pantallazos } from "./columnas";
import { useContexto } from "./contexto";
import { Dialogo } from "./dialogo";
import { mensajeDe } from "./errores";
import { fechaCorta } from "./fechas";
import { describirMovimiento } from "./historial";
import { Miniaturas } from "./miniaturas";
import { altaPor } from "./personas";
import { mensajeVersion } from "./version";

type Props = {
  id: number;
  /** Lo que ya se sabe de la tarea por el tablero: permite pintar la cabecera mientras carga. */
  resumen?: ResumenTarea;
  onCerrar: () => void;
};

// Las secciones plegables recuerdan si estaban abiertas entre un detalle y otro.
const ABIERTAS: Record<string, boolean> = { desc: true, rondas: true };

export function Panel({ id, resumen, onCerrar }: Props) {
  const consulta = useQuery({
    queryKey: ["detalle", id],
    queryFn: ({ signal }) => api.detalle(id, signal),
    retry: false,
  });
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
            <div className="note red" role="alert">
              <span>
                <b>No se ha podido actualizar la tarea.</b> Se muestra la última cargada.{" "}
                {mensajeDe(consulta.error, false)}
              </span>
            </div>
          )}
          <CuerpoDetalle tarea={t} />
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

function CuerpoDetalle({ tarea: t }: { tarea: DetalleTarea }) {
  // Aprobada, el rechazo ya está resuelto: queda en su ronda, no como aviso.
  const ultimoRechazo = t.columna === "aprobada" ? null : t.ultimoMotivoRechazo;
  const comentarios = t.movimientos.filter((m) => m.tipo === "comentario");
  const propuesta = t.pantallazos.filter((p) => p.ronda === null);
  const retirada = !t.aplicacionActiva;

  return (
    <div className="dr-b">
      {retirada && (
        <div className="note">
          <span>
            La aplicación de esta tarea ya no está en la configuración: solo se puede leer.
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
      <Seccion clave="desc" titulo="Descripción y pantallazos">
        <section>
          <h3>Descripción</h3>
          <p style={{ whiteSpace: "pre-wrap" }}>{t.descripcion || "Sin descripción."}</p>
        </section>
        <section>
          <h3 id="pics-h" tabIndex={-1}>
            Pantallazos de la propuesta{" "}
            <span className="num sub">
              ({propuesta.length} de {PANTALLAZOS_MAX})
            </span>
          </h3>
          <Miniaturas
            tareaId={t.id}
            lista={propuesta}
            grupo="propuesta"
            vacio="La propuesta no tiene pantallazos."
          />
        </section>
      </Seccion>
      <Seccion clave="rondas" titulo={`Rondas (${t.rondas.length})`}>
        <Rondas tarea={t} />
      </Seccion>
      <Seccion clave="coment" titulo={`Comentarios (${comentarios.length})`}>
        <ul>
          {comentarios.length === 0 && (
            <li className="sub" style={{ padding: "8px 0" }}>
              Todavía no hay comentarios.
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
      </Seccion>
      <Seccion clave="hist" titulo="Historial">
        <ol className="tl">
          {[...t.movimientos].reverse().map((m) => (
            <li key={m.id}>
              <b>{m.autor}</b>
              {m.actor && <span className="sub"> (actuando: {m.actor})</span>}
              <span className="sub"> · {fechaCorta(m.momento)}</span>
              <br />
              {describirMovimiento(m)}
            </li>
          ))}
        </ol>
      </Seccion>
    </div>
  );
}

function resultadoRonda(r: Ronda, t: DetalleTarea): { texto: string; clase: string } {
  if (r.ficha) {
    return r.ficha.resultado === "aprobada"
      ? { texto: "Aprobada", clase: "b-grn" }
      : { texto: "Rechazada", clase: "b-red" };
  }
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

function Rondas({ tarea: t }: { tarea: DetalleTarea }) {
  const { autor, creadaEn } = t;
  const propuesta = t.pantallazos.filter((p) => p.ronda === null).length;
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
                            tareaId={t.id}
                            lista={fotos}
                            grupo={`ronda ${r.numero}`}
                            vacio="Esta ronda no tiene pantallazos."
                          />
                          <span className="sub num">
                            {fotos.length} de {PANTALLAZOS_MAX}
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
                        <ListaEnlaces vinculos={r.issues} vacio="Ninguna issue." />
                      </div>
                      <div>
                        <h4>PR</h4>
                        <ListaEnlaces vinculos={r.prs} vacio="Todavía no hay ninguna PR." />
                      </div>
                    </div>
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

function ListaEnlaces({ vinculos, vacio }: { vinculos: readonly Vinculo[]; vacio: string }) {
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
        </li>
      ))}
    </ul>
  );
}
