import type { Me } from "../shared/auth";
import type { Resumen, ResumenApp } from "../shared/resumen";
import { Icon, iconoDe } from "./Icon";
import { porClave, totales } from "./resumen";

function Insignia({ estado }: { estado: ResumenApp | undefined }) {
  if (!estado) return null;
  if (estado.estado === "no_disponible") {
    return (
      <>
        <span className="st warn" title="Contadores no disponibles">
          <Icon nombre="alert" />
        </span>
        <span className="sr">Contadores no disponibles; se puede abrir. </span>
        <span className="nb na" aria-hidden="true">
          —
        </span>
      </>
    );
  }
  const { pendientes, urgentes } = estado.contadores;
  return (
    <>
      {estado.estado === "cache" && (
        <>
          <span className="st" title="Datos en caché">
            <Icon nombre="clock" />
          </span>
          <span className="sr">Datos en caché. </span>
        </>
      )}
      <span className={urgentes > 0 ? "nb u" : "nb"} aria-hidden="true">
        {pendientes}
      </span>
      <span className="sr">
        {pendientes} pendientes{urgentes > 0 ? `, ${urgentes} urgentes` : ""}
      </span>
    </>
  );
}

export function Lateral({ me, resumen }: { me: Me; resumen: Resumen | undefined }) {
  const total = resumen ? totales(resumen) : undefined;
  return (
    <nav className="side" aria-label="Lanzadera">
      <p className="eyebrow">Tus aplicaciones</p>
      <ul>
        <li>
          <a href="/" aria-current="page">
            <Icon nombre="home" />
            <span className="nm">Inicio</span>
            {total && (
              <span className="nb" aria-hidden="true">
                {total.pendientes}
              </span>
            )}
          </a>
        </li>
        <li className="sep" aria-hidden="true" />
        {me.aplicaciones.map((app) => (
          <li key={app.clave}>
            <a href={`/${app.clave}`}>
              <Icon nombre={iconoDe(app.clave)} />
              <span className="nm">{app.nombre}</span>
              <Insignia estado={porClave(resumen, app.clave)} />
            </a>
          </li>
        ))}
      </ul>

      {me.otrasAplicaciones.length > 0 && (
        <>
          <p className="eyebrow grp" id="otras">
            Otras aplicaciones
          </p>
          <ul aria-labelledby="otras">
            {me.otrasAplicaciones.map((app) => (
              <li key={app.clave}>
                <span className="nv lk">
                  <Icon nombre="lock" />
                  <span className="nm">
                    {app.nombre}
                    <small>Sin acceso</small>
                  </span>
                </span>
              </li>
            ))}
          </ul>
        </>
      )}

      <div className="sep" aria-hidden="true" />
      <ul aria-label="Catálogo y propuestas">
        <li>
          <button className="nv" type="button" aria-disabled="true">
            <Icon nombre="catalog" />
            <span className="nm">
              Catálogo de aplicaciones
              <small className="pd">Próximamente</small>
            </span>
            <span className="nb" aria-hidden="true">
              {me.aplicaciones.length + me.otrasAplicaciones.length}
            </span>
          </button>
        </li>
        <li>
          <button className="nv" type="button" aria-disabled="true">
            <Icon nombre="bulb" />
            <span className="nm">
              Mejoras y propuestas
              <small className="pd">Próximamente</small>
            </span>
          </button>
        </li>
      </ul>

      <div className="legend">
        <p>
          <span className="sw" aria-hidden="true" />
          Rojo: tiene tareas urgentes
        </p>
        <p>
          <Icon nombre="clock" />
          Datos en caché
        </p>
        <p>
          <span className="warn-ic">
            <Icon nombre="alert" />
          </span>
          Sin contadores · se puede abrir
        </p>
        <p>
          <Icon nombre="lock" />
          Sin acceso a esta aplicación
        </p>
      </div>
    </nav>
  );
}
