import "@dys/ui/pantalla-pendiente.css";
import type { Enlace } from "@dys/ui/enlace";
import { PantallaPendiente } from "@dys/ui/PantallaPendiente";
import { loVe, type Pantallas } from "@dys/ui/pantallas";
import { Link, useNavigate, useParams, useSearchParams } from "react-router";
import type { Me } from "../shared/auth";
import { etiquetaPantallaExpedientes } from "./ayuda/catalogo";
import { DESTINOS, rutaDe } from "./pendientes/destinos";
import { PENDIENTES, rolDe } from "./pendientes/lista";
import datos from "./pendientes/pantallas.json";

const PANTALLAS = datos as Pantallas;

const enlace: Enlace = ({ destino, className, children }) => (
  <Link to={destino} className={className}>
    {children}
  </Link>
);

/** A screen that the web does not have yet, painted as it will be. */
export function PaginaPendiente({ me }: { me: Me }) {
  const { clave = "" } = useParams();
  const [filtros] = useSearchParams();
  const navegar = useNavigate();
  const rol = rolDe(me);
  const pantalla = Object.hasOwn(PANTALLAS, clave) ? PANTALLAS[clave] : undefined;
  if (!pantalla || !loVe(rol, pantalla)) {
    return (
      <>
        <div className="ph">
          <h1>Pantalla no encontrada</h1>
        </div>
        <p className="err" role="alert">
          No se ha encontrado esta pantalla.
        </p>
        <p>
          <Link to="/">Volver al inicio</Link>
        </p>
      </>
    );
  }

  const ver = filtros.get("ver") ?? "";
  const pendiente = PENDIENTES.find((p) => p.clave === ver && (!p.roles || p.roles.includes(rol)));
  const destino = pendiente && DESTINOS[pendiente.clave];
  const buscada =
    pendiente && destino?.pantalla === clave
      ? { nombre: pendiente.nombre, pestana: destino.pestana, marca: destino.marca }
      : undefined;
  const volver = pantalla.de?.startsWith("/")
    ? { destino: pantalla.de, nombre: etiquetaPantallaExpedientes(pantalla.de) }
    : undefined;
  return (
    <PantallaPendiente
      key={`${clave} ${ver}`}
      rol={rol}
      aplicacion="Expedientes"
      enlace={enlace}
      pantalla={pantalla}
      buscada={buscada}
      rutaDe={(id) => rutaDe(id)}
      volver={volver}
      onCerrar={() => navegar(volver?.destino ?? "/")}
    />
  );
}
