import { useQuery } from "@tanstack/react-query";
import type { Me } from "../shared/auth";
import type { ResumenApp } from "../shared/resumen";
import { fetchResumen } from "./api";
import { Icon, iconoDe } from "./Icon";
import {
  DESTACADOS_POR_TARJETA,
  diaRelativo,
  horaDe,
  minutosDesde,
  ordenarPorUrgencia,
  porClave,
  totales,
} from "./resumen";

type App = Me["aplicaciones"][number];

function saludo(nombre: string, ahora: Date): string {
  const h = ahora.getHours();
  const franja = h < 13 ? "Buenos días" : h < 21 ? "Buenas tardes" : "Buenas noches";
  return `${franja}, ${nombre.split(" ")[0]}`;
}

function Tesela({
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
          {caida ? (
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
          ) : null}
        </div>

        {datos && (
          <>
            <div className="cnt">
              <span className="big num">{datos.contadores.pendientes}</span>
              <span className="lbl">{datos.contadores.etiqueta}</span>
            </div>
            <p className="sub">{datos.contadores.detalle}</p>
            {datos.destacados.length > 0 && (
              <ul className="dst" aria-label={`Lo más urgente en ${app.nombre}`}>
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

        <div className="tf">
          {app.url ? (
            <span className="go">
              Abrir {app.nombre} <Icon nombre="arrow" tam="sm" />
            </span>
          ) : (
            <span className="sub">Disponible en Access</span>
          )}
          {caida && (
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
          )}
        </div>
      </article>
    </li>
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
  const ahora = new Date();
  const total = resumen ? totales(resumen) : undefined;
  const nombresCaidas = total
    ? me.aplicaciones.filter((a) => total.noDisponibles.includes(a.clave)).map((a) => a.nombre)
    : [];
  const frescas = resumen?.aplicaciones.flatMap((a) =>
    a.estado === "fresco" ? [a.actualizadoEn] : [],
  );
  const ultima = frescas?.length ? frescas.sort().at(-1) : undefined;
  const conDatos = me.aplicaciones.length - nombresCaidas.length;

  return (
    <>
      <div className="hello">
        <div>
          <h1>{saludo(me.usuario.nombre, ahora)}</h1>
          {total && (
            <p>
              Tiene <b className="num">{total.pendientes}</b> pendientes en{" "}
              <span className="num">{conDatos}</span>{" "}
              {conDatos === 1 ? "aplicación" : "aplicaciones"},{" "}
              <b className="num">{total.urgentes}</b> urgentes.
              {nombresCaidas.length > 0 && (
                <span className="warn-txt">
                  {" "}
                  Sin contar {nombresCaidas.join(", ")} (no disponible).
                </span>
              )}
            </p>
          )}
        </div>
        {ultima && (
          <span className="fresh">
            <span className="pulse" aria-hidden="true" />
            Actualizado a las {horaDe(ultima)}
          </span>
        )}
      </div>

      {error && !resumen && (
        <p className="degbox" role="alert">
          <Icon nombre="alert" />
          <span>
            No se ha podido cargar el resumen.{" "}
            <button className="btn mini" type="button" onClick={() => refetch()}>
              Reintentar
            </button>
          </span>
        </p>
      )}

      <section aria-label="Resumen por aplicación">
        <ul className="tiles">
          {ordenarPorUrgencia(me.aplicaciones, resumen).map((app) => (
            <Tesela
              key={app.clave}
              app={app}
              estado={porClave(resumen, app.clave)}
              generadoEn={resumen?.generadoEn ?? ahora.toISOString()}
              reintentando={isFetching}
              onReintentar={() => refetch()}
            />
          ))}
        </ul>
      </section>

      <p className="foot">
        <span>Portal ligero: el detalle de cada tarea vive en su aplicación.</span>
        <span>Datos de demostración sintéticos.</span>
      </p>
    </>
  );
}
