import { Lateral as LateralComun } from "@dys/ui/Lateral";
import { SeccionLateral } from "@dys/ui/SeccionLateral";
import type { ServiciosComunes } from "@dys/ui/servicios-comunes";
import { NavLink } from "react-router";
import type { Me } from "../shared/auth";
import type { Resumen, ResumenApp } from "../shared/resumen";
import { Icon, iconoDe } from "./Icon";
import { type Lectura, type Lecturas, porClave, totalesReales } from "./resumen";
import { Candado, enSoloLectura, explicacionBloqueo } from "./SoloLectura";

const NO_DISPONIBLE = (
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

/** El número de una aplicación que se lee de verdad: leyendo, leído o fallido. */
function InsigniaReal({ lectura }: { lectura: Lectura }) {
  if (lectura.estado === "error") return NO_DISPONIBLE;
  if (lectura.estado === "cargando") {
    return (
      <>
        <span className="nb ca" aria-hidden="true">
          …
        </span>
        <span className="sr">Leyendo el número. </span>
      </>
    );
  }
  const { pendientes, urgentes } = lectura.datos;
  return (
    <>
      <span className={urgentes > 0 ? "nb u" : "nb"} aria-hidden="true">
        {pendientes}
      </span>
      <span className="sr">
        {pendientes} pendientes{urgentes > 0 ? `, ${urgentes} urgentes` : ""}
      </span>
    </>
  );
}

/** El número de ejemplo del servidor: se distingue por su texto «Ej.» y por lo que se lee en voz alta, no por el color. */
function InsigniaEjemplo({ estado }: { estado: ResumenApp | undefined }) {
  if (!estado) return null;
  if (estado.estado === "no_disponible") return NO_DISPONIBLE;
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
      <span className={urgentes > 0 ? "nb ej u" : "nb ej"} aria-hidden="true">
        Ej. {pendientes}
      </span>
      <span className="sr">
        Ejemplo: {pendientes} pendientes{urgentes > 0 ? `, ${urgentes} urgentes` : ""}
      </span>
    </>
  );
}

/** Real si se lee de verdad esa aplicación; si no, de ejemplo. */
function Insignia({
  lectura,
  estado,
}: {
  lectura: Lectura | undefined;
  estado: ResumenApp | undefined;
}) {
  return lectura ? <InsigniaReal lectura={lectura} /> : <InsigniaEjemplo estado={estado} />;
}

export function Lateral({
  me,
  resumen,
  lecturas = {},
  servicios,
}: {
  me: Me;
  /** Los números de ejemplo del servidor. */
  resumen: Resumen | undefined;
  /** Lo que se lee de verdad; solo esto suma en «Inicio». */
  lecturas?: Lecturas;
  servicios: ServiciosComunes;
}) {
  const total = totalesReales(lecturas);
  const bloqueado = enSoloLectura(me);
  return (
    <LateralComun etiqueta="Lanzadera">
      <SeccionLateral titulo="Sus aplicaciones">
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
                <Insignia lectura={lecturas[app.clave]} estado={porClave(resumen, app.clave)} />
              </a>
            ) : (
              <span className="nv">
                <Icon nombre={iconoDe(app.clave)} />
                <span className="nm">
                  {app.nombre}
                  <small>En Access</small>
                </span>
                <Insignia lectura={lecturas[app.clave]} estado={porClave(resumen, app.clave)} />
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
        {me.tokens && (
          <li>
            <NavLink to="/tokens">
              <Icon nombre="shield" />
              <span className="nm">Tokens</span>
            </NavLink>
          </li>
        )}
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
              <span className="nm">Fichas de aplicaciones</span>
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
      <SeccionLateral etiqueta="Ayuda">
        <li>
          <NavLink to="/ayuda">
            <Icon nombre="help" />
            <span className="nm">Ayuda</span>
          </NavLink>
        </li>
      </SeccionLateral>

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
          <span className="nb ej" aria-hidden="true">
            Ej.
          </span>
          Número de ejemplo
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
