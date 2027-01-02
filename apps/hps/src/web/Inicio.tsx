import { IconoAplicacion } from "@dys/ui/IconoAplicacion";
import { type FormEvent, useState } from "react";
import { Link } from "react-router";
import type { Me } from "../shared/me";
import { Icon } from "./Icon";
import { Pendientes } from "./pendientes/Pendientes";
import {
  AMBITOS_BUSQUEDA,
  type AmbitoBusqueda,
  type Entrada,
  type ModuloHps,
  SECCIONES_HPS,
  SECCIONES_SOLICITUDES,
} from "./secciones";

function AccesoRapido({ entrada }: { entrada: Entrada }) {
  const contenido = (
    <>
      <span className="recuadro">
        <Icon nombre={entrada.icono} />
      </span>
      <span className="tx">
        <b>{entrada.nombre}</b>
        <span className="sub">{entrada.descripcion}</span>
      </span>
      {entrada.pagina && <span className="badge b-gry">Próximamente</span>}
    </>
  );

  return (
    <Link className="acceso" to={entrada.ruta}>
      {contenido}
    </Link>
  );
}

/** Unified HPS + Solicitudes HPS home screen following the approved 02-conmutador-modulo design. */
export function Inicio({
  me,
  modulo,
  onCambiarModulo,
}: {
  me: Me;
  modulo: ModuloHps;
  onCambiarModulo: (modulo: ModuloHps) => void;
}) {
  const [ambito, setAmbito] = useState<AmbitoBusqueda>(AMBITOS_BUSQUEDA[0]);
  const [consulta, setConsulta] = useState("");
  const [avisoBusqueda, setAvisoBusqueda] = useState(false);

  const manejarBusqueda = (evento: FormEvent<HTMLFormElement>) => {
    evento.preventDefault();
    setAvisoBusqueda(true);
  };

  return (
    <>
      {me.rol === "calidad" && (
        <p className="note blu" role="status">
          <b>Modo Calidad (solo lectura):</b> podrá consultar fichas, solicitudes y exportar a
          Excel. Las operaciones de edición están reservadas al perfil Administrador.
        </p>
      )}

      <section className="hero-search" aria-labelledby="titulo-inicio">
        <div>
          <p className="eyebrow">HPS y Solicitudes HPS · Acceso unificado</p>
          <h1 id="titulo-inicio">Inicio</h1>
          <p className="intro">
            Bienvenido a HPS, {me.nombre}. Busque en una sola consulta sobre personal activo,
            histórico, SICA, subcontratas y trámites de solicitudes.
          </p>
        </div>

        <search>
          <form className="search-bar" onSubmit={manejarBusqueda}>
            <label className="search-input">
              <Icon nombre="search" />
              <input
                type="search"
                value={consulta}
                onChange={(evento) => setConsulta(evento.target.value)}
                aria-label="Búsqueda global de HPS y Solicitudes"
                placeholder="DNI, apellidos, expediente o número de solicitud…"
              />
            </label>
            <button className="btn pri" type="submit">
              Buscar
            </button>
          </form>
        </search>

        <fieldset className="chips">
          <legend className="sr">Ámbito de búsqueda</legend>
          {AMBITOS_BUSQUEDA.map((opcion) => (
            <button
              key={opcion}
              type="button"
              className="chip"
              aria-pressed={ambito === opcion}
              onClick={() => setAmbito(opcion)}
            >
              {opcion}
            </button>
          ))}
        </fieldset>

        <Pendientes lugar="inicio" rol={me.rol} etiqueta="Acciones del inicio" />

        {avisoBusqueda && (
          <p className="note amb" role="status">
            La búsqueda global sobre «{ambito}» se activará en cuanto se conecte la base de datos de
            consulta.
          </p>
        )}
      </section>

      <div className="panel-doble">
        <section className="panel" aria-labelledby="bloque-hps">
          <div className="panel-cab">
            <h2 id="bloque-hps">
              <span className="panel-ic">
                <IconoAplicacion clave="hps" tam={24} />
              </span>
              Personal y habilitaciones
            </h2>
            {modulo !== "hps" && (
              <button type="button" className="btn sm" onClick={() => onCambiarModulo("hps")}>
                Abrir en menú
              </button>
            )}
          </div>
          <ul className="lista-accesos">
            {SECCIONES_HPS.map((entrada) => (
              <li key={entrada.nombre}>
                <AccesoRapido entrada={entrada} />
              </li>
            ))}
          </ul>
        </section>

        <section className="panel" aria-labelledby="bloque-solicitudes">
          <div className="panel-cab">
            <h2 id="bloque-solicitudes">
              <span className="panel-ic">
                <IconoAplicacion clave="solicitudes-hps" tam={24} />
              </span>
              Solicitudes HPS
            </h2>
            {modulo !== "solicitudes" && (
              <button
                type="button"
                className="btn sm"
                onClick={() => onCambiarModulo("solicitudes")}
              >
                Abrir en menú
              </button>
            )}
          </div>
          <ul className="lista-accesos">
            {SECCIONES_SOLICITUDES.map((entrada) => (
              <li key={entrada.nombre}>
                <AccesoRapido entrada={entrada} />
              </li>
            ))}
          </ul>
        </section>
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
