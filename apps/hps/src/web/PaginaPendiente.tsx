import "@dys/ui/pantalla-pendiente.css";
import type { Enlace } from "@dys/ui/enlace";
import { PantallaPendiente } from "@dys/ui/PantallaPendiente";
import { fondoDe, loVe, type Pantallas } from "@dys/ui/pantallas";
import { Link, useNavigate, useSearchParams } from "react-router";
import type { Me } from "../shared/me";
import { DESTINOS, rutaDe } from "./pendientes/destinos";
import { PENDIENTES } from "./pendientes/lista";
import datos from "./pendientes/pantallas.json";

const PANTALLAS = datos as Pantallas;

const enlace: Enlace = ({ destino, className, children }) => (
  <Link to={destino} className={className}>
    {children}
  </Link>
);

/** A screen that the web does not have yet, painted as it will be. */
export function PaginaPendiente({ clave, me }: { clave: string; me: Me }) {
  const [filtros] = useSearchParams();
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
      ? { nombre: pendiente.nombre, pestana: destino.pestana, marca: destino.marca }
      : undefined;

  const anterior = [filtros.get("desde"), pantalla.de].find((id) => id !== clave && visible(id));
  const volver = anterior
    ? { destino: rutaDe(anterior), nombre: visible(anterior)?.titulo ?? "" }
    : pantalla.de?.startsWith("/")
      ? { destino: pantalla.de, nombre: "Consultas" }
      : undefined;
  // Each button says where it is pressed, so that closing or going back returns there.
  const rutaDesde = (origen: string) => (id: string) =>
    rutaDe(id, { desde: PANTALLAS[id]?.de === origen ? undefined : origen });

  const comun = { rol: me.rol, aplicacion: "HPS y Solicitudes HPS", enlace };
  const fondo = pantalla.dialogo ? fondoDe(PANTALLAS, anterior ?? undefined) : undefined;
  const debajo = visible(fondo);
  return (
    <>
      {fondo && debajo && (
        <PantallaPendiente
          key={fondo}
          {...comun}
          pantalla={debajo}
          rutaDe={rutaDesde(fondo)}
          deFondo
        />
      )}
      <PantallaPendiente
        key={`${clave} ${ver}`}
        {...comun}
        pantalla={pantalla}
        buscada={buscada}
        rutaDe={rutaDesde(clave)}
        volver={volver}
        onCerrar={() => navegar(volver?.destino ?? "/")}
      />
    </>
  );
}
