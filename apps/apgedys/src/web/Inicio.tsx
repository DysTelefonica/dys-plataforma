import { Link } from "react-router";
import type { Me } from "../shared/me";
import { Icon } from "./Icon";
import { seccionesPara } from "./pendientes/lista";
import { Pendientes } from "./pendientes/Pendientes";
import { ROLES_APGEDYS } from "./secciones";

/** Home screen: one card for each menu entry and what the main menu itself does. */
export function Inicio({ me }: { me: Me }) {
  return (
    <>
      <h1>Inicio</h1>
      <p className="intro">
        Bienvenido a AGEDYS, {me.nombre} ({ROLES_APGEDYS[me.rol]}).
      </p>
      <p className="note blu" role="status">
        Todavía no se puede trabajar desde aquí. Cada apartado muestra lo que tendrá.
      </p>
      <ul className="tarjetas" aria-label="Apartados">
        {seccionesPara(me.rol).map((seccion) => (
          <li key={seccion.ruta}>
            <Link className="tarjeta" to={seccion.ruta}>
              <span className="recuadro">
                <Icon nombre={seccion.icono} />
              </span>
              <span className="tx">
                <b>{seccion.titulo}</b>
                <span className="sub">{seccion.descripcion}</span>
                <small>Próximamente</small>
              </span>
            </Link>
          </li>
        ))}
      </ul>
      <Pendientes ruta="/" rol={me.rol} />
      <p className="note blu">
        Pulse la interrogación de la cabecera o la tecla <b>«?»</b> para abrir la ayuda de esta
        pantalla, o entre en <Link to="/ayuda">«Ayuda»</Link> para consultar el Centro de Ayuda
        completo.
      </p>
    </>
  );
}
