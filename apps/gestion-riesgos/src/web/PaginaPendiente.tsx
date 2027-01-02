import "@dys/ui/pantalla-pendiente.css";
import type { Enlace } from "@dys/ui/enlace";
import { PantallaPendiente } from "@dys/ui/PantallaPendiente";
import { fondoDe, loVe, type Pantallas } from "@dys/ui/pantallas";
import { Link, useNavigate, useParams, useSearchParams } from "react-router";
import type { Me } from "../shared/me";
import { etiquetaPantallaRiesgos } from "./ayuda/catalogo";
import { destinoDe, numero, type Origen, rutaDe } from "./pendientes/destinos";
import { PENDIENTES } from "./pendientes/lista";
import datos from "./pendientes/pantallas.json";

const PANTALLAS = datos as Pantallas;

const enlace: Enlace = ({ destino, className, children }) => (
  <Link to={destino} className={className}>
    {children}
  </Link>
);

/** The address of a screen that the web already has; without its gestión, the list to choose one. */
function rutaHecha(de: string, { gestion, riesgo }: Origen): string {
  if (!de.includes(":id")) return de;
  if (!gestion) return "/gestiones";
  // What is done with a risk is opened from the tree or from its record.
  if (riesgo && de === "/gestiones/:id/arbol") return `/gestiones/${gestion}/riesgos/${riesgo}`;
  return de.replace(":id", gestion);
}

/** A screen that the web does not have yet, painted as it will be. */
export function PaginaPendiente({ clave, me }: { clave: string; me: Me }) {
  const [filtros] = useSearchParams();
  const { id } = useParams();
  const navegar = useNavigate();
  const visible = (otra: string | null | undefined) => {
    const pantalla = otra && Object.hasOwn(PANTALLAS, otra) ? PANTALLAS[otra] : undefined;
    return pantalla && loVe(me.rol, pantalla) ? pantalla : undefined;
  };
  const pantalla = visible(clave);
  if (!pantalla) {
    return (
      <div className="gestiones-page">
        <h1>Pantalla no encontrada</h1>
        <p className="note amb">No se ha encontrado esta pantalla.</p>
        <p>
          <Link to="/">Volver al inicio</Link>
        </p>
      </div>
    );
  }

  const origen: Origen = {
    gestion: numero(id ?? filtros.get("gestion")),
    riesgo: numero(filtros.get("riesgo")),
  };
  const ver = filtros.get("ver") ?? "";
  const pendiente = PENDIENTES.find(
    (p) => p.clave === ver && (!p.roles || p.roles.includes(me.rol)),
  );
  const destino = pendiente && destinoDe(pendiente.clave, me.rol);
  const buscada =
    pendiente && destino?.pantalla === clave
      ? { nombre: pendiente.nombre, pestana: destino.pestana, marca: destino.marca }
      : undefined;

  // The Técnico has a publication screen of their own.
  const suya = me.rol === "tecnico" && pantalla.de === "publicacion" ? "publicacion-tecnico" : null;
  const anterior = [filtros.get("desde"), suya, pantalla.de].find(
    (otra) => otra !== clave && visible(otra),
  );
  const hecha = pantalla.de?.startsWith("/") ? rutaHecha(pantalla.de, origen) : undefined;
  const volver = anterior
    ? { destino: rutaDe(anterior, origen), nombre: visible(anterior)?.titulo ?? "" }
    : hecha
      ? { destino: hecha, nombre: etiquetaPantallaRiesgos(hecha) }
      : undefined;
  // Each button says where it is pressed, so that closing or going back returns there.
  const rutaDesde = (pulsada: string) => (otra: string) =>
    rutaDe(otra, { ...origen, desde: PANTALLAS[otra]?.de === pulsada ? undefined : pulsada });

  const comun = { rol: me.rol, aplicacion: "Gestión de Riesgos", enlace };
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
