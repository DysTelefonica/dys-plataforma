import { Link } from "react-router";
import type { Me } from "../shared/me";
import { Icon } from "./Icon";
import { bloquesParaRol, type Entrada, ROLES_APGEDYS } from "./secciones";

function Tarjeta({ entrada, economico }: { entrada: Entrada; economico: boolean }) {
  const contenido = (
    <>
      <span className={economico ? "recuadro ico-eco" : "recuadro"}>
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

/** Home screen: Phase 1 read-only welcome with parallel technical/economic columns. */
export function Inicio({ me }: { me: Me }) {
  const bloques = bloquesParaRol(me.rol);

  return (
    <>
      <h1>Inicio</h1>
      <p className="intro">
        Bienvenido a APGEDYS, {me.nombre} ({ROLES_APGEDYS[me.rol]}). Esta aplicación unifica la
        gestión técnica y económica en una sola interfaz web.
      </p>
      <p className="note blu" role="status">
        <b>Fase 1 (solo lectura):</b> los tableros, buscadores y fichas de trabajo de los ámbitos
        técnico y económico se incorporarán en las siguientes entregas.
      </p>
      <div className="inicio-cols">
        {bloques.map((bloque) => {
          const economico = bloque.id === "ambito-economico";
          return (
            <section className="pane" key={bloque.id} aria-labelledby={`area-${bloque.id}`}>
              <div className="pane-head">
                <h2 id={`area-${bloque.id}`}>{bloque.titulo}</h2>
                <span className="soon-pill">Próximamente</span>
              </div>
              <div className="pane-body">
                <ul className="tarjetas">
                  {bloque.entradas.map((entrada) => (
                    <li key={entrada.nombre}>
                      <Tarjeta entrada={entrada} economico={economico} />
                    </li>
                  ))}
                </ul>
              </div>
              <div className="pane-foot">
                {economico ? (
                  <Link className="link-a" to="/ayuda">
                    Abrir Centro de Ayuda
                  </Link>
                ) : (
                  <a className="link-a" href="/desarrollo/catalogo/apgedys">
                    Consultar catálogo de funciones
                  </a>
                )}
              </div>
            </section>
          );
        })}
      </div>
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
