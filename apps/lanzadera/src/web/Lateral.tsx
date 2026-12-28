import { Lateral as LateralComun } from "@dys/ui/Lateral";
import { SeccionLateral } from "@dys/ui/SeccionLateral";
import type { ServiciosComunes } from "@dys/ui/servicios-comunes";
import { NavLink } from "react-router";
import type { Me } from "../shared/auth";
import type { Resumen, ResumenApp } from "../shared/resumen";
import { Icon, iconoDe } from "./Icon";
import { porClave, totales } from "./resumen";
import { Candado, enSoloLectura, explicacionBloqueo } from "./SoloLectura";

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

export function Lateral({
  me,
  resumen,
  servicios,
}: {
  me: Me;
  resumen: Resumen | undefined;
  servicios: ServiciosComunes;
}) {
  const total = resumen ? totales(resumen) : undefined;
  const bloqueado = enSoloLectura(me);
  return (
    <LateralComun etiqueta="Lanzadera">
      <SeccionLateral titulo="Tus aplicaciones">
        <li>
          <NavLink to="/" end>
            <Icon nombre="home" />
            <span className="nm">Inicio</span>
            {total && (
              <span className="nb" aria-hidden="true">
                {total.pendientes}
              </span>
            )}
          </NavLink>
        </li>
        <li className="sep" aria-hidden="true" />
        {me.aplicaciones.map((app) => (
          <li key={app.clave}>
            {app.url ? (
              <a href={app.url}>
                <Icon nombre={iconoDe(app.clave)} />
                <span className="nm">{app.nombre}</span>
                <Insignia estado={porClave(resumen, app.clave)} />
              </a>
            ) : (
              <span className="nv">
                <Icon nombre={iconoDe(app.clave)} />
                <span className="nm">
                  {app.nombre}
                  <small>En Access</small>
                </span>
                <Insignia estado={porClave(resumen, app.clave)} />
              </span>
            )}
          </li>
        ))}
      </SeccionLateral>

      {me.otrasAplicaciones.length > 0 && (
        <SeccionLateral titulo="Otras aplicaciones" claseTitulo="grp" id="otras">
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
        </SeccionLateral>
      )}

      <SeccionLateral titulo="Mi cuenta" claseTitulo="grp" id="cuenta">
        <li>
          <NavLink to="/perfil">
            <Icon nombre="users" />
            <span className="nm">Mi perfil</span>
          </NavLink>
        </li>
      </SeccionLateral>

      {me.esAdmin && (
        <SeccionLateral titulo="Administración" claseTitulo="grp" id="admin">
          <li>
            <NavLink to="/admin/personas">
              <Icon nombre="users" />
              <span className="nm">Personas</span>
            </NavLink>
          </li>
          <li>
            <NavLink to="/admin/aplicaciones">
              <Icon nombre="catalog" />
              <span className="nm">Aplicaciones</span>
            </NavLink>
          </li>
          <li>
            <NavLink to="/admin/suplantaciones">
              <Icon nombre="eye" />
              <span className="nm">Historial de suplantaciones</span>
            </NavLink>
          </li>
        </SeccionLateral>
      )}

      <div className="sep" aria-hidden="true" />
      <SeccionLateral etiqueta="Catálogo y propuestas">
        <li>
          <button
            className={bloqueado ? "nv wb" : "nv"}
            type="button"
            aria-disabled="true"
            title={bloqueado ? explicacionBloqueo("pedir acceso a otras aplicaciones") : undefined}
          >
            <Icon nombre="catalog" />
            <span className="nm">
              Catálogo de aplicaciones
              <small className="pd">Próximamente</small>
              {bloqueado && (
                <span className="sr">
                  {explicacionBloqueo("pedir acceso a otras aplicaciones")}
                </span>
              )}
            </span>
            <span className="nb" aria-hidden="true">
              {me.aplicaciones.length + me.otrasAplicaciones.length}
            </span>
            {bloqueado && <Candado />}
          </button>
        </li>
        {servicios.catalogo && (
          <li>
            <a href="/desarrollo/catalogo">
              <Icon nombre="catalog" />
              <span className="nm">Catálogo de funciones</span>
            </a>
          </li>
        )}
        {servicios.tablero && (
          <li>
            <a href="/desarrollo/">
              <Icon nombre="bulb" />
              <span className="nm">Mejoras y propuestas</span>
            </a>
          </li>
        )}
      </SeccionLateral>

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
    </LateralComun>
  );
}
