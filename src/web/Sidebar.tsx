import { useQuery } from "@tanstack/react-query";
import { NavLink } from "react-router";
import type { Me } from "../shared/auth";
import { fetchTareas } from "./api";
import { Icon, type NombreIcono } from "./Icon";

const PROXIMAMENTE: { nombre: string; icono: NombreIcono }[] = [
  { nombre: "Hitos", icono: "flag" },
  { nombre: "Modificados", icono: "edit" },
  { nombre: "Suministradores", icono: "truck" },
  { nombre: "Órganos de contratación", icono: "org" },
  { nombre: "Anualidades", icono: "cal" },
  { nombre: "Garantías", icono: "shield" },
];

/** Barra lateral de la aplicación: panel, bandeja y las secciones de entidad que llegarán. */
export function Sidebar({ me }: { me: Me }) {
  const tareas = useQuery({
    queryKey: ["tareas", me.usuario.id],
    queryFn: fetchTareas,
    staleTime: 30_000,
  });
  const total = tareas.data?.tareas.reduce((suma, t) => suma + t.recuento, 0);

  return (
    <nav className="side" aria-label="Expedientes">
      <p className="eyebrow">Expedientes</p>
      <ul>
        <li>
          <NavLink className="sl" to="/" end>
            <Icon nombre="home" />
            <span>Panel</span>
          </NavLink>
        </li>
        <li>
          <NavLink className="sl" to="/bandeja">
            <Icon nombre="inbox" />
            <span>Bandeja de tareas</span>
            {total !== undefined && total > 0 && (
              <span className="nb num">
                {total}
                <span className="sr"> tareas pendientes</span>
              </span>
            )}
          </NavLink>
        </li>
        {PROXIMAMENTE.map(({ nombre, icono }) => (
          <li key={nombre}>
            <span className="sl off" aria-disabled="true">
              <Icon nombre={icono} />
              <span className="sl-t">
                {nombre}
                <small>Próximamente</small>
              </span>
            </span>
          </li>
        ))}
      </ul>
    </nav>
  );
}
