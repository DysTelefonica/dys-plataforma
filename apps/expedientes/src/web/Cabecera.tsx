import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Link, NavLink } from "react-router";
import type { Me } from "../shared/auth";
import { Avisos } from "./Avisos";
import { cerrarSesion } from "./api";
import { Icon } from "./Icon";

const iniciales = (nombre: string) =>
  nombre
    .split(" ")
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0])
    .join("")
    .toUpperCase();

export function Cabecera({ me }: { me: Me }) {
  const queryClient = useQueryClient();
  const salir = useMutation({
    mutationFn: cerrarSesion,
    onSuccess: () => {
      queryClient.removeQueries({ queryKey: ["avisos"] });
      queryClient.removeQueries({ queryKey: ["personas"] });
      queryClient.setQueryData(["me"], null);
    },
  });

  return (
    <header className="top">
      <Link className="brand" to="/" aria-label="Expedientes, inicio">
        <span className="logo">
          <Icon nombre="file" />
        </span>
        <span>Expedientes</span>
      </Link>
      {me.esAdmin && !me.suplantacion && !me.porLanzadera && (
        <nav aria-label="Administración">
          <NavLink to="/admin/personas">Personas</NavLink>
        </nav>
      )}
      {me.porLanzadera && (
        <nav aria-label="Lanzadera">
          <a href="/">Volver a la Lanzadera</a>
        </nav>
      )}
      <span className="grow" />
      <Avisos />
      <div className="me">
        <span className="av" aria-hidden="true">
          {iniciales(me.usuario.nombre)}
        </span>
        <div className="me-datos">
          <b>{me.usuario.nombre}</b>
          <span>{me.perfil}</span>
        </div>
        {!me.porLanzadera && (
          <button
            className="iconbtn"
            type="button"
            onClick={() => salir.mutate()}
            disabled={salir.isPending}
            title="Cerrar sesión"
          >
            <Icon nombre="logout" />
            <span className="sr">Cerrar sesión</span>
          </button>
        )}
      </div>
    </header>
  );
}
