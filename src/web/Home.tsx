import { useQuery } from "@tanstack/react-query";
import type { Me } from "../shared/auth";
import type { Resumen, ResumenApp } from "../shared/resumen";
import { fetchResumen } from "./api";
import { Cabecera } from "./Cabecera";
import { Icon, iconoDe } from "./Icon";
import { Lateral } from "./Lateral";
import { diaRelativo, horaDe, minutosDesde, paraAtencion, porClave, totales } from "./resumen";

type App = Me["aplicaciones"][number];

function saludo(nombre: string, ahora: Date): string {
  const h = ahora.getHours();
  const franja = h < 13 ? "Buenos días" : h < 21 ? "Buenas tardes" : "Buenas noches";
  return `${franja}, ${nombre.split(" ")[0]}`;
}

const fechaLarga = (d: Date) => {
  const t = new Intl.DateTimeFormat("es-ES", {
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
  }).format(d);
  return t.charAt(0).toUpperCase() + t.slice(1);
};

function Atencion({ resumen, apps }: { resumen: Resumen; apps: App[] }) {
  const nombres = new Map(apps.map((a) => [a.clave, a.nombre]));
  const lista = paraAtencion(resumen, nombres);
  const { urgentes } = totales(resumen);
  return (
    <section className="card attn" aria-labelledby="atencion">
      <header>
        <h2 id="atencion">
          <Icon nombre="alert" />
          Requiere tu atención hoy
        </h2>
        {lista.length > 0 && (
          <span>
            Los {lista.length} más urgentes de <span className="num">{urgentes}</span> · cada uno
            abre su aplicación
          </span>
        )}
      </header>
      {lista.length === 0 ? (
        <p className="sub">Nada urgente por ahora.</p>
      ) : (
        <ol>
          {lista.map((d) => (
            <li key={`${d.clave}-${d.referencia}`}>
              <a className={`att ${d.urgencia}`} href={d.enlace}>
                <span className="top1">
                  <span className="chip">
                    <Icon nombre={iconoDe(d.clave)} tam="sm" />
                    {d.aplicacion}
                  </span>
                  <span className={d.urgencia === "alta" ? "badge b-red" : "badge b-amb"}>
                    <Icon nombre={d.urgencia === "alta" ? "alert" : "clock"} />
                    {d.plazo}
                  </span>
                </span>
                <span className="tt">{d.titulo}</span>
                <span className="ref num">{d.referencia}</span>
                <span className="go">
                  Abrir en {d.aplicacion} <Icon nombre="arrow" tam="sm" />
                </span>
              </a>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}

function Pie({ estado, generadoEn }: { estado: ResumenApp; generadoEn: string }) {
  if (estado.estado === "fresco") {
    return <span className="upd">Act. {horaDe(estado.actualizadoEn)}</span>;
  }
  if (estado.estado === "cache") {
    return (
      <span className="upd">
        <Icon nombre="clock" tam="sm" />
        Datos de hace {minutosDesde(estado.actualizadoEn, generadoEn)} min (caché)
      </span>
    );
  }
  return (
    <span className="upd">
      {estado.ultimaLectura
        ? `Última lectura ${diaRelativo(estado.ultimaLectura, generadoEn)}`
        : "Sin lecturas previas"}
    </span>
  );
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
  const caida = estado?.estado === "no_disponible";
  const urgente = estado && estado.estado !== "no_disponible" && estado.contadores.urgentes > 0;
  return (
    <li>
      <article className={`tile${caida ? " degr" : ""}${urgente ? " hot" : ""}`}>
        <div className="th">
          <span className="ico">
            <Icon nombre={iconoDe(app.clave)} />
          </span>
          <div>
            <h3>
              <a className="stretch" href={`/${app.clave}`}>
                {app.nombre}
              </a>
            </h3>
            <p className="d">{app.descripcion}</p>
          </div>
        </div>

        {estado && estado.estado !== "no_disponible" && (
          <>
            <div className="cnt">
              <span className="big num">{estado.contadores.pendientes}</span>
              <span className="lbl">{estado.contadores.etiqueta}</span>
              {estado.contadores.urgentes > 0 ? (
                <span className="badge b-red">
                  <Icon nombre="alert" />
                  <span className="num">{estado.contadores.urgentes}</span>{" "}
                  {estado.contadores.urgentes === 1 ? "urgente" : "urgentes"}
                </span>
              ) : estado.contadores.pendientes === 0 ? (
                <span className="badge b-grn">
                  <Icon nombre="check" />
                  Al día
                </span>
              ) : (
                <span className="badge b-gry">Sin urgentes</span>
              )}
            </div>
            <p className="sub">{estado.contadores.detalle}</p>
          </>
        )}
        {caida && (
          <div className="degbox" role="status">
            <Icon nombre="alert" />
            <div>
              <b>Contadores no disponibles</b>
              <span>La aplicación no ha respondido. Puedes abrirla igualmente.</span>
            </div>
          </div>
        )}
        {!estado && <p className="sub">Cargando contadores…</p>}

        <div className="tf">
          {estado ? <Pie estado={estado} generadoEn={generadoEn} /> : <span />}
          {caida ? (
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
          ) : (
            <span className="go">
              Abrir <Icon nombre="arrow" tam="sm" />
            </span>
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
    queryKey: ["resumen"],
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

  return (
    <>
      <a className="skip" href="#main">
        Saltar al contenido
      </a>
      <Cabecera me={me} />
      <div className="shell">
        <Lateral me={me} resumen={resumen} />
        <main id="main">
          <div className="hello">
            <div>
              <h1>{saludo(me.usuario.nombre, ahora)}</h1>
              <p>
                {fechaLarga(ahora)}
                {total && (
                  <>
                    {" · "}
                    <b className="num">{total.pendientes} tareas</b> pendientes en tus aplicaciones,{" "}
                    <b className="num">{total.urgentes} urgentes</b>.
                    {nombresCaidas.length > 0 && (
                      <span className="warn-txt">
                        {" "}
                        Sin contar {nombresCaidas.join(", ")} (no disponible).
                      </span>
                    )}
                  </>
                )}
              </p>
            </div>
            {ultima && (
              <span className="fresh">
                <span className="pulse" aria-hidden="true" />
                Contadores sincronizados a las {horaDe(ultima)}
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

          {resumen && <Atencion resumen={resumen} apps={me.aplicaciones} />}

          <section aria-labelledby="apps">
            <div className="sect">
              <h2 id="apps">Tus aplicaciones</h2>
              <span>
                Solo ves las <span className="num">{me.aplicaciones.length}</span> a las que tienes
                acceso · cada tarjeta muestra los contadores que aporta su aplicación
              </span>
            </div>
            <ul className="tiles">
              {me.aplicaciones.map((app) => (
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
        </main>
      </div>
    </>
  );
}
