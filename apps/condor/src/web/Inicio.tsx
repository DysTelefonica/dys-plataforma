import { BotonProximamente } from "@dys/ui/BotonProximamente";
import { Link } from "react-router";
import type { Me } from "../shared/me";
import { ContadorPendientes } from "./ContadorPendientes";
import { Icon } from "./Icon";
import { pendientesDe } from "./pendientes/lista";
import { administracionParaRol, type Entrada, seccionesParaRol } from "./secciones";

function Tarjeta({ entrada }: { entrada: Entrada }) {
  return (
    <Link className="tarjeta" to={entrada.ruta}>
      <span className="recuadro">
        <Icon nombre={entrada.icono} />
      </span>
      <span className="tx">
        <b>
          {entrada.nombre}
          {entrada.contador && <ContadorPendientes />}
        </b>
        <span className="sub">{entrada.descripcion}</span>
      </span>
    </Link>
  );
}

function Tarjetas({ entradas }: { entradas: readonly Entrada[] }) {
  return (
    <ul className="tarjetas">
      {entradas.map((entrada) => (
        <li key={entrada.nombre}>
          <Tarjeta entrada={entrada} />
        </li>
      ))}
    </ul>
  );
}

/** Home screen: orientation banner and role-filtered cards for the Condor sections. */
export function Inicio({ me }: { me: Me }) {
  const administracion = administracionParaRol(me.rol);

  return (
    <>
      <h1>Inicio</h1>
      <p className="intro">
        Bienvenido a Condor, {me.nombre}. Ya puede consultar las solicitudes y las peticiones de
        sub-suministradores. Las demás secciones se activarán de forma progresiva.
      </p>
      <section className="area" aria-labelledby="area-gestion">
        <h2 id="area-gestion">Gestión de Condor</h2>
        <Tarjetas entradas={seccionesParaRol(me.rol)} />
        {pendientesDe({ lugar: "inicio", rol: me.rol }).map((pendiente) => (
          <p key={pendiente.clave}>
            <BotonProximamente {...pendiente} />
          </p>
        ))}
      </section>
      {administracion.length > 0 && (
        <section className="area" aria-labelledby="area-administracion">
          <h2 id="area-administracion">Administración</h2>
          <Tarjetas entradas={administracion} />
        </section>
      )}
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
