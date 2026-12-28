import { useQuery } from "@tanstack/react-query";
import type { ReactNode } from "react";
import type { Me } from "../shared/auth";
import { APLICACIONES_CON_RESUMEN_REAL, type Resumen, type ResumenApp } from "../shared/resumen";
import { fetchResumen } from "./api";
import { Icon, iconoDe } from "./Icon";
import { useLecturasReales } from "./lecturas";
import {
  DESTACADOS_POR_TARJETA,
  diaRelativo,
  type Lectura,
  type Lecturas,
  minutosDesde,
  ordenDeInicio,
  porClave,
  totalesReales,
} from "./resumen";

type App = Me["aplicaciones"][number];

function saludo(nombre: string, ahora: Date): string {
  const h = ahora.getHours();
  const franja = h < 13 ? "Buenos días" : h < 21 ? "Buenas tardes" : "Buenas noches";
  return `${franja}, ${nombre.split(" ")[0]}`;
}

/** Lo que cuenta el número de una aplicación que se lee de verdad. */
const etiquetaReal = (clave: string) =>
  APLICACIONES_CON_RESUMEN_REAL.find((r) => r.clave === clave)?.etiqueta ?? "";

function Cabeza({ app, insignia }: { app: App; insignia: ReactNode }) {
  return (
    <div className="th">
      <span className="ico">
        <Icon nombre={iconoDe(app.clave)} tam="sm" />
      </span>
      <h3>
        {app.url ? (
          <a className="stretch" href={app.url}>
            {app.nombre}
          </a>
        ) : (
          app.nombre
        )}
      </h3>
      {insignia}
    </div>
  );
}

function Pie({ app, boton }: { app: App; boton?: ReactNode }) {
  return (
    <div className="tf">
      {app.url ? (
        <span className="go">
          Abrir {app.nombre} <Icon nombre="arrow" tam="sm" />
        </span>
      ) : (
        <span className="sub">Disponible en Access</span>
      )}
      {boton}
    </div>
  );
}

/** Una aplicación cuyo número se lee de verdad: leyendo, leído o fallido. Nada del ejemplo ocupa su sitio. */
function TeselaReal({
  app,
  lectura,
  onReintentar,
}: {
  app: App;
  lectura: Lectura;
  onReintentar: () => void;
}) {
  const datos = lectura.estado === "ok" ? lectura.datos : undefined;
  const urgentes = datos?.urgentes ?? 0;
  const alDia = datos?.pendientes === 0;
  const clase = lectura.estado === "error" ? " degr" : urgentes > 0 ? " hot" : alDia ? " ok" : "";
  return (
    <li>
      <article
        className={`tile${clase}${app.url ? "" : " sinweb"}`}
        aria-busy={lectura.estado === "cargando" ? "true" : undefined}
      >
        <Cabeza
          app={app}
          insignia={
            lectura.estado === "error" ? (
              <span className="badge b-gry">Sin lectura</span>
            ) : urgentes > 0 ? (
              <span className="badge b-red">
                <span className="num">{urgentes}</span> {urgentes === 1 ? "urgente" : "urgentes"}
              </span>
            ) : alDia ? (
              <span className="badge b-grn">
                <Icon nombre="check" />
                Al día
              </span>
            ) : null
          }
        />
        <div className="cnt">
          {datos ? (
            <span className="big num">{datos.pendientes}</span>
          ) : (
            <span className="big num sin" aria-hidden="true">
              —
            </span>
          )}
          <span className="lbl">{etiquetaReal(app.clave)}</span>
        </div>
        {/* Dos líneas reservadas: la tarjeta no cambia de alto al llegar el detalle. */}
        {datos && <p className="sub det">{datos.detalle}</p>}
        {lectura.estado === "cargando" && <p className="sub det">Leyendo…</p>}
        {lectura.estado === "error" && <p className="sub det">No se ha podido leer el número.</p>}
        <Pie
          app={app}
          boton={
            lectura.estado === "error" && (
              <button
                className="btn mini"
                type="button"
                onClick={onReintentar}
                aria-label={`Reintentar la lectura de ${app.nombre}`}
              >
                <Icon nombre="refresh" tam="sm" />
                Reintentar
              </button>
            )
          }
        />
      </article>
    </li>
  );
}

/** Una aplicación con número de ejemplo (del servidor): el resto de la plataforma aún no entrega datos reales. */
function TeselaEjemplo({
  app,
  estado,
  generadoEn,
  reintentando,
  onReintentar,
}: {
  app: App;
  estado: ResumenApp | undefined;
  generadoEn: string;
  reintentando: boolean;
  onReintentar: () => void;
}) {
  const datos = estado && estado.estado !== "no_disponible" ? estado : undefined;
  const caida = estado?.estado === "no_disponible" ? estado : undefined;
  const urgentes = datos?.contadores.urgentes ?? 0;
  const alDia = datos?.contadores.pendientes === 0;
  const clase = caida ? " degr" : urgentes > 0 ? " hot" : alDia ? " ok" : "";
  return (
    <li>
      <article className={`tile${clase}${app.url ? "" : " sinweb"}`}>
        <Cabeza
          app={app}
          insignia={
            caida ? (
              <span className="badge b-gry">No disponible</span>
            ) : urgentes > 0 ? (
              <span className="badge b-red">
                <span className="num">{urgentes}</span> {urgentes === 1 ? "urgente" : "urgentes"}
              </span>
            ) : alDia ? (
              <span className="badge b-grn">
                <Icon nombre="check" />
                Al día
              </span>
            ) : null
          }
        />

        {datos && (
          <>
            <div className="cnt">
              <span className="big num">{datos.contadores.pendientes}</span>
              <span className="lbl">{datos.contadores.etiqueta}</span>
              <span className="badge b-gry ej">Ejemplo</span>
            </div>
            <p className="sub">{datos.contadores.detalle}</p>
            {datos.destacados.length > 0 && (
              <ul className="dst" aria-label={`Lo más urgente en ${app.nombre} (ejemplo)`}>
                {datos.destacados.slice(0, DESTACADOS_POR_TARJETA).map((d) => (
                  <li key={d.referencia}>
                    <div>
                      <span className="dst1">
                        <span className="ref num">{d.referencia}</span>
                        <span className={d.urgencia === "alta" ? "badge b-red" : "badge b-amb"}>
                          {d.plazo}
                        </span>
                      </span>
                      <span className="tt">{d.titulo}</span>
                    </div>
                  </li>
                ))}
              </ul>
            )}
            {datos.estado === "cache" && (
              <p className="note amb">
                Dato de hace {minutosDesde(datos.actualizadoEn, generadoEn)} min: la aplicación
                tarda en responder.
              </p>
            )}
          </>
        )}
        {caida && (
          <p className="sub" role="status">
            No se ha podido leer el resumen.{" "}
            {caida.ultimaLectura
              ? `Última lectura correcta: ${diaRelativo(caida.ultimaLectura, generadoEn)}.`
              : "Sin lecturas previas."}{" "}
            {app.url && "Puede abrirla igualmente."}
          </p>
        )}
        {!estado && <p className="sub">Cargando contadores…</p>}

        <Pie
          app={app}
          boton={
            caida && (
              <button
                className="btn mini"
                type="button"
                onClick={onReintentar}
                disabled={reintentando}
                aria-busy={reintentando}
              >
                <Icon nombre="refresh" tam="sm" />
                {reintentando ? "Reintentando…" : "Reintentar"}
              </button>
            )
          }
        />
      </article>
    </li>
  );
}

const nombresDe = (me: Me, claves: string[]) =>
  me.aplicaciones.filter((a) => claves.includes(a.clave)).map((a) => a.nombre);

/** Lo que se anuncia a quien usa un lector de pantalla, sin interrumpirle. */
function avisoDeLectura(me: Me, lecturas: Lecturas): string {
  const claves = (estado: Lectura["estado"]) =>
    Object.entries(lecturas)
      .filter(([, l]) => l.estado === estado)
      .map(([clave]) => clave);
  const leyendo = nombresDe(me, claves("cargando"));
  const fallidas = nombresDe(me, claves("error"));
  if (leyendo.length > 0) return `Leyendo los datos reales de ${leyendo.join(", ")}…`;
  if (fallidas.length > 0) return `No se ha podido leer el número de ${fallidas.join(", ")}.`;
  return Object.keys(lecturas).length > 0 ? "Datos reales leídos." : "";
}

/**
 * El inicio, sin pedir nada: las tarjetas de las aplicaciones que se leen de verdad (`lecturas`) y las de ejemplo (`resumen`).
 * Los totales y el orden salen solo de lo leído.
 */
export function Inicio({
  me,
  resumen,
  lecturas,
  errorEjemplo = false,
  reintentandoEjemplo,
  onReintentarEjemplo,
  onReintentar,
}: {
  me: Me;
  resumen: Resumen | undefined;
  lecturas: Lecturas;
  errorEjemplo?: boolean;
  reintentandoEjemplo: boolean;
  onReintentarEjemplo: () => void;
  onReintentar: (clave: string) => void;
}) {
  const ahora = new Date();
  const total = totalesReales(lecturas);
  const leyendo = Object.values(lecturas).some((l) => l.estado === "cargando");
  const fallidas = Object.values(lecturas).some((l) => l.estado === "error");
  const sinContar = total ? nombresDe(me, total.sinContar) : [];

  return (
    <>
      <p className="sr" role="status" aria-live="polite">
        {avisoDeLectura(me, lecturas)}
      </p>
      <div className="hello">
        <div>
          <h1>{saludo(me.usuario.nombre, ahora)}</h1>
          {total ? (
            <p className="frase">
              Tiene <b className="num">{total.pendientes}</b> pendientes en{" "}
              <span className="num">{total.aplicaciones}</span>{" "}
              {total.aplicaciones === 1 ? "aplicación" : "aplicaciones"} con datos reales,{" "}
              <b className="num">{total.urgentes}</b> urgentes.
              {sinContar.length > 0 && (
                <span className="warn-txt">
                  {" "}
                  Sin contar {sinContar.join(", ")} (no se ha podido leer).
                </span>
              )}
            </p>
          ) : leyendo ? (
            // Reserva el sitio de la frase para que las tarjetas no bajen cuando llegue.
            <p className="frase carga" aria-hidden="true">
              Tiene xx pendientes en x aplicación con datos reales, xx urgentes.
            </p>
          ) : fallidas ? (
            <p className="frase warn-txt">No se han podido leer los datos reales.</p>
          ) : null}
        </div>
      </div>

      {errorEjemplo && !resumen && (
        <p className="degbox" role="alert">
          <Icon nombre="alert" />
          <span>
            No se ha podido cargar el resumen de ejemplo.{" "}
            <button className="btn mini" type="button" onClick={onReintentarEjemplo}>
              Reintentar
            </button>
          </span>
        </p>
      )}

      <section aria-label="Resumen por aplicación">
        <ul className="tiles">
          {ordenDeInicio(me.aplicaciones, lecturas, ahora.toISOString()).map((app) => {
            const lectura = lecturas[app.clave];
            return lectura ? (
              <TeselaReal
                key={app.clave}
                app={app}
                lectura={lectura}
                onReintentar={() => onReintentar(app.clave)}
              />
            ) : (
              <TeselaEjemplo
                key={app.clave}
                app={app}
                estado={porClave(resumen, app.clave)}
                generadoEn={resumen?.generadoEn ?? ahora.toISOString()}
                reintentando={reintentandoEjemplo}
                onReintentar={onReintentarEjemplo}
              />
            );
          })}
        </ul>
      </section>

      <p className="foot">
        <span>Portal ligero: el detalle de cada tarea vive en su aplicación.</span>
        <span>Los datos marcados «Ejemplo» son de demostración sintéticos.</span>
      </p>
    </>
  );
}

export function Home({ me }: { me: Me }) {
  const {
    data: resumen,
    error,
    isFetching,
    refetch,
  } = useQuery({
    queryKey: ["resumen", me.usuario.id],
    queryFn: fetchResumen,
  });
  const { lecturas, reintentar } = useLecturasReales(me);
  return (
    <Inicio
      me={me}
      resumen={resumen}
      lecturas={lecturas}
      errorEjemplo={Boolean(error)}
      reintentandoEjemplo={isFetching}
      onReintentarEjemplo={() => refetch()}
      onReintentar={reintentar}
    />
  );
}
