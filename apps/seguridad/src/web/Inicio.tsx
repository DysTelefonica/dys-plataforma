import { Link } from "react-router";
import type { Me } from "../shared/me";
import { Icon } from "./Icon";
import { Pendientes } from "./pendientes/Pendientes";
import { CONSULTA_SEGURIDAD, type Entrada } from "./secciones";

function Tarjeta({ entrada }: { entrada: Entrada }) {
  return (
    <Link className="tarjeta" to={entrada.ruta}>
      <span className="recuadro">
        <Icon nombre={entrada.icono} />
      </span>
      <span className="tx">
        <b>{entrada.nombre}</b>
        <span className="sub">{entrada.descripcion}</span>
      </span>
    </Link>
  );
}

/** Home screen: orientation banner and live cards for all four Seguridad consultation sections. */
export function Inicio({ me }: { me: Me }) {
  return (
    <>
      <h1>Inicio</h1>
      <p className="intro">
        Bienvenido a Seguridad, {me.nombre}. Desde aquí puede consultar los registros en los 21
        tipos de Seguridad, revisar registros con relaciones, comprobar anexos inalcanzables y
        exportar listados a Excel.
      </p>
      <section className="area" aria-labelledby="area-consulta">
        <h2 id="area-consulta">Consulta de Seguridad</h2>
        <ul className="tarjetas">
          {CONSULTA_SEGURIDAD.map((entrada) => (
            <li key={entrada.nombre}>
              <Tarjeta entrada={entrada} />
            </li>
          ))}
        </ul>
      </section>
      <section className="area" aria-labelledby="area-proximamente">
        <h2 id="area-proximamente">Lo que falta</h2>
        <p className="intro">
          Las acciones que todavía no están llevan la etiqueta «Próximamente» en la pantalla en la
          que se usarán. Esta no tiene pantalla, porque se hará sola:
        </p>
        <Pendientes lugar="inicio" etiqueta="Lo que falta, sin pantalla propia" />
      </section>
      <section className="area" aria-labelledby="area-orientacion">
        <h2 id="area-orientacion">Orientación rápida</h2>
        <p className="note blu">
          Pulse la interrogación de la cabecera o la tecla <b>«?»</b> para abrir la ayuda de esta
          pantalla, o entre en <Link to="/ayuda">«Ayuda»</Link> para consultar el Centro de Ayuda
          completo.
        </p>
      </section>
    </>
  );
}
