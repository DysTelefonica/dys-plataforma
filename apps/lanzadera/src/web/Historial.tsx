import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import type { Me } from "../shared/auth";
import type { SuplantacionHistorial } from "../shared/suplantacion";
import { fetchHistorial } from "./api";
import { mmss } from "./Banner";
import { Icon } from "./Icon";
import { SinAcceso } from "./SinAcceso";

/** HPS y Seguridad: abrirlas durante una suplantación marca la sesión para revisión. */
const SENSIBLES = new Set(["hps", "seguridad"]);
const esSensible = (s: SuplantacionHistorial) =>
  s.aplicacionesAbiertas.some((a) => SENSIBLES.has(a.clave));

const dia = new Intl.DateTimeFormat("es-ES", {
  day: "2-digit",
  month: "short",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
});
const hora = new Intl.DateTimeFormat("es-ES", { hour: "2-digit", minute: "2-digit" });

function Duracion({ s }: { s: SuplantacionHistorial }) {
  if (!s.enCurso) return <>{mmss(s.duracionSegundos)}</>;
  const total = Math.round((Date.parse(s.finPrevisto) - Date.parse(s.inicio)) / 1000);
  return (
    <>
      {mmss(s.duracionSegundos)} de {mmss(total)}
    </>
  );
}

function Fila({ s, desde }: { s: SuplantacionHistorial; desde: string | null }) {
  // Antes de que se registraran las entradas, que no conste ninguna no quiere decir que no se abriera nada.
  const sinDatos = desde === null || Date.parse(s.inicio) < Date.parse(desde);
  const sensible = esSensible(s);
  return (
    <tr className={`${sensible ? "flag" : ""} ${s.enCurso ? "live" : ""}`.trim()}>
      <td data-l="Quién">
        <b>{s.actor.nombre}</b>
      </td>
      <td data-l="A quién">{s.sujeto.nombre}</td>
      <td data-l="Motivo" className="mot">
        {s.motivo}
        {s.motivoActuar && <span className="s2">Actuó: {s.motivoActuar}</span>}
      </td>
      <td data-l="Modo">
        {s.modo === "actuar" ? (
          <span className="badge b-red">Actuar como</span>
        ) : (
          <span className="badge b-gry">Solo lectura</span>
        )}
        {s.escriturasSinResultado > 0 && (
          <span className="s2">Escrituras sin resultado: {s.escriturasSinResultado}</span>
        )}
      </td>
      <td data-l="Inicio – fin">
        {dia.format(new Date(s.inicio))}
        {s.fin && ` – ${hora.format(new Date(s.fin))}`}
        {s.enCurso && (
          <>
            {" "}
            <span className="badge b-amb">
              <Icon nombre="clock" />
              En curso
            </span>
          </>
        )}
        {s.finalizadaPor === "caducada" && <span className="s2">Terminó por tiempo</span>}
      </td>
      <td data-l="Duración" className="num">
        <Duracion s={s} />
      </td>
      <td data-l="Aplicaciones abiertas">
        {s.aplicacionesAbiertas.length === 0 ? (
          <span className="s2">{sinDatos ? "Sin datos" : "Ninguna"}</span>
        ) : (
          <div className="apps2">
            {s.aplicacionesAbiertas.map((a) =>
              SENSIBLES.has(a.clave) ? (
                <span key={a.clave} className="badge sensible">
                  <Icon nombre="flag" />
                  {a.nombre}
                  <span className="sr"> (aplicación sensible)</span>
                  <span aria-hidden="true"> · sensible</span>
                </span>
              ) : (
                <span key={a.clave} className="badge b-gry">
                  {a.nombre}
                </span>
              ),
            )}
          </div>
        )}
        {sensible && (
          <span className="s2 rev">
            <Icon nombre="flag" tam="sm" /> Marcada para revisión
          </span>
        )}
      </td>
    </tr>
  );
}

function TablaHistorial() {
  const [soloSensibles, setSoloSensibles] = useState(false);
  const historial = useQuery({
    queryKey: ["suplantaciones"],
    // La primera vez la abre la persona; después se actualiza sola.
    queryFn: ({ client, queryKey }) => fetchHistorial(client.getQueryData(queryKey) !== undefined),
    refetchInterval: (q) => (q.state.data?.suplantaciones.some((s) => s.enCurso) ? 15_000 : false),
  });
  const todas = historial.data?.suplantaciones ?? [];
  const visibles = soloSensibles ? todas.filter(esSensible) : todas;
  const actores = new Set(todas.map((s) => s.actor.id)).size;

  return (
    <>
      <div className="pagehd">
        <div>
          <p className="eyebrow">Administración · Suplantaciones</p>
          <h1>Historial de suplantaciones</h1>
          <p>
            Quién vio la Lanzadera como quién, por qué motivo, cuánto tiempo y qué aplicaciones
            abrió. Solo lo ven las personas administradoras; no se puede editar ni borrar.
          </p>
        </div>
        <label className="chk2">
          <input
            type="checkbox"
            checked={soloSensibles}
            onChange={(e) => setSoloSensibles(e.target.checked)}
          />
          Solo sesiones con aplicaciones sensibles
        </label>
      </div>
      {historial.isError && (
        <p className="degbox" role="alert">
          <Icon nombre="alert" />
          <span>No se ha podido cargar el historial.</span>
        </p>
      )}
      {historial.data && (
        <>
          <div className="sum">
            <div className="card">
              <b className="num">{todas.length}</b>
              <span>sesiones registradas</span>
            </div>
            <div className="card">
              <b className="num">{todas.filter(esSensible).length}</b>
              <span>con aplicaciones sensibles</span>
            </div>
            <div className="card">
              <b className="num">{actores}</b>
              <span>{actores === 1 ? "persona administradora" : "personas administradoras"}</span>
            </div>
          </div>
          <p className="hint" style={{ marginBottom: 10 }}>
            {historial.data.aplicacionesDesde
              ? `Las aplicaciones abiertas constan desde el ${dia.format(new Date(historial.data.aplicacionesDesde))}.`
              : "Todavía no constan aplicaciones abiertas."}
          </p>
          <section className="card panel" aria-label="Sesiones">
            <div className="tblw">
              <table className="tbl">
                <caption className="sr">Sesiones de «Ver como»</caption>
                <thead>
                  <tr>
                    <th scope="col">Quién</th>
                    <th scope="col">A quién</th>
                    <th scope="col">Motivo</th>
                    <th scope="col">Modo</th>
                    <th scope="col">Inicio – fin</th>
                    <th scope="col">Duración</th>
                    <th scope="col">Aplicaciones abiertas</th>
                  </tr>
                </thead>
                <tbody>
                  {visibles.length === 0 ? (
                    <tr>
                      <td colSpan={7}>
                        <div className="empty">
                          <b>Ninguna sesión</b>
                          {soloSensibles
                            ? "Ninguna sesión ha abierto aplicaciones sensibles."
                            : "Todavía no se ha hecho ninguna suplantación."}
                        </div>
                      </td>
                    </tr>
                  ) : (
                    visibles.map((s) => (
                      <Fila key={s.id} s={s} desde={historial.data.aplicacionesDesde} />
                    ))
                  )}
                </tbody>
              </table>
            </div>
            <p className="hint" style={{ marginTop: 10 }}>
              <Icon nombre="flag" tam="sm" /> <b>HPS y Seguridad son aplicaciones sensibles</b>{" "}
              (habilitaciones del personal y seguridad de la información): abrirlas durante una
              suplantación marca la sesión para que otra persona administradora la revise.
            </p>
          </section>
        </>
      )}
    </>
  );
}

export function Historial({ me }: { me: Me }) {
  return me.esAdmin || me.suplantacion ? <TablaHistorial /> : <SinAcceso />;
}
