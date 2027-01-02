import "@dys/ui/pantalla-pendiente.css";
import type { Enlace } from "@dys/ui/enlace";
import { PantallaPendiente } from "@dys/ui/PantallaPendiente";
import { fondoDe, loVe, type Pantallas } from "@dys/ui/pantallas";
import { Link, useLocation, useNavigate, useParams, useSearchParams } from "react-router";
import type { Me } from "../shared/me";
import { DESTINOS, rutaDe, salidaDe } from "./pendientes/destinos";
import { PENDIENTES } from "./pendientes/lista";
import datos from "./pendientes/pantallas.json";

const PANTALLAS = datos as Pantallas;

/** A screen that the web does not have yet, painted as it will be. */
export function PaginaPendiente({ me }: { me: Me }) {
  const { clave = "" } = useParams();
  const [filtros] = useSearchParams();
  const estado = useLocation().state as { desde?: unknown } | null;
  const navegar = useNavigate();
  const visible = (id: string | null | undefined) => {
    const pantalla = id && Object.hasOwn(PANTALLAS, id) ? PANTALLAS[id] : undefined;
    return pantalla && loVe(me.rol, pantalla) ? pantalla : undefined;
  };
  const pantalla = visible(clave);
  if (!pantalla) {
    return (
      <>
        <h1>Pantalla no encontrada</h1>
        <p className="note amb">No se ha encontrado esta pantalla.</p>
        <p>
          <Link to="/">Volver al inicio</Link>
        </p>
      </>
    );
  }

  const ver = filtros.get("ver") ?? "";
  const pendiente = PENDIENTES.find(
    (p) => p.clave === ver && (!p.roles || p.roles.includes(me.rol)),
  );
  const destino = pendiente && DESTINOS[pendiente.clave];
  const buscada =
    pendiente && destino?.pantalla === clave
      ? { nombre: pendiente.nombre, marca: destino.marca }
      : undefined;

  const salida = salidaDe(estado?.desde);
  const pintada = [filtros.get("desde"), pantalla.de].find((id) => id !== clave && visible(id));
  // An action pressed in a screen of the web goes back to it, and not to the painted one it usually opens from.
  const anterior = ver && salida ? undefined : pintada;
  const volver = anterior
    ? { destino: rutaDe(anterior), nombre: visible(anterior)?.titulo ?? "" }
    : (salida ?? salidaDe(pantalla.de) ?? { destino: "/", nombre: "Inicio" });

  // The state goes on from one painted screen to the next: in the end, it returns to the same record.
  const enlace: Enlace = ({ destino: a, className, children }) => (
    <Link to={a} state={estado} className={className}>
      {children}
    </Link>
  );
  // Each button says where it is pressed, so that closing or going back returns there.
  const rutaDesde = (origen: string) => (id: string) =>
    rutaDe(id, { desde: PANTALLAS[id]?.de === origen ? undefined : origen });

  const comun = { rol: me.rol, aplicacion: "Condor", enlace };
  const fondo = pantalla.dialogo ? fondoDe(PANTALLAS, pintada ?? undefined) : undefined;
  const debajo = visible(fondo);
  return (
    <>
      {fondo && debajo ? (
        <PantallaPendiente
          key={fondo}
          {...comun}
          pantalla={debajo}
          rutaDe={rutaDesde(fondo)}
          deFondo
        />
      ) : (
        pantalla.dialogo && (
          <>
            <h1>{pantalla.titulo}</h1>
            <p className="intro">Esta ventana se abre desde {volver.nombre}.</p>
          </>
        )
      )}
      <PantallaPendiente
        key={`${clave} ${ver}`}
        {...comun}
        pantalla={pantalla}
        buscada={buscada}
        rutaDe={rutaDesde(clave)}
        volver={volver}
        onCerrar={() => navegar(volver.destino, { state: anterior ? estado : undefined })}
      />
    </>
  );
}
