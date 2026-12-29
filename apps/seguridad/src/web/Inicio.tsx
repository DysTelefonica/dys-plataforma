import { Link } from "react-router";
import type { Me } from "../shared/me";
import { Icon } from "./Icon";
import { CONSULTA_SEGURIDAD, type Entrada } from "./secciones";

function Tarjeta({ entrada }: { entrada: Entrada }) {
  const contenido = (
    <>
      <span className="recuadro">
        <Icon nombre={entrada.icono} />
      </span>
      <span className="tx">
        <b>{entrada.nombre}</b>
        <span className="sub">{entrada.descripcion}</span>
        {!entrada.ruta && <small>Próximamente</small>}
      </span>
    </>
  );

  return entrada.ruta ? (
    <Link className="tarjeta" to={entrada.ruta}>
      {contenido}
    </Link>
  ) : (
    <button type="button" className="tarjeta" aria-disabled="true">
      {contenido}
    </button>
  );
}

/** Home screen: orientation banner and cards for Seguridad search and upcoming sections. */
export function Inicio({ me }: { me: Me }) {
  return (
    <>
      <h1>Inicio</h1>
      <p className="intro">
        Bienvenido a Seguridad, {me.nombre}. Desde aquí puede consultar los registros de seguridad
        con el buscador unificado, filtrar por tipo de registro o exportar listados a Excel.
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
