import type { Me } from "../shared/me";
import { Icon } from "./Icon";

const ROLES: Record<Me["rol"], string> = {
  administrador: "Administrador",
  calidad: "Calidad",
  tecnico: "Técnico",
};

const iniciales = (nombre: string) =>
  nombre
    .split(" ")
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0])
    .join("")
    .toUpperCase();

export function Cabecera({ me }: { me: Me }) {
  return (
    <header className="top">
      <a className="brand" href={import.meta.env.BASE_URL} aria-label="No Conformidades, inicio">
        <span className="logo">
          <Icon nombre="nc" />
        </span>
        <span>No Conformidades</span>
      </a>
      <nav aria-label="Lanzadera">
        <a href="/">Volver a la Lanzadera</a>
      </nav>
      <span className="grow" />
      <div className="me">
        <span className="av" aria-hidden="true">
          {iniciales(me.nombre)}
        </span>
        <div className="me-datos">
          <b>{me.nombre}</b>
          <span>{ROLES[me.rol]}</span>
        </div>
      </div>
    </header>
  );
}
