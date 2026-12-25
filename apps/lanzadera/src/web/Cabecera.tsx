import { useMutation } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import type { Me } from "../shared/auth";
import { Avisos } from "./Avisos";
import { cerrarSesion } from "./api";
import { CambiarContrasena } from "./CambiarContrasena";
import { Icon } from "./Icon";
import { Candado, enSoloLectura, explicacionBloqueo } from "./SoloLectura";

const iniciales = (nombre: string) =>
  nombre
    .split(" ")
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0])
    .join("")
    .toUpperCase();

/** Acción de escritura bloqueada en «Ver como»: se puede enfocar para leer por qué. */
function BotonBloqueado({
  icono,
  nombre,
  accion,
}: {
  icono: "catalog" | "bulb";
  nombre: string;
  accion: string;
}) {
  const explicacion = explicacionBloqueo(accion);
  return (
    <button className="iconbtn wb" type="button" aria-disabled="true" title={explicacion}>
      <Icon nombre={icono} />
      <Candado />
      <span className="sr">
        {nombre}. {explicacion}
      </span>
    </button>
  );
}

export function Cabecera({ me }: { me: Me }) {
  const bloqueado = enSoloLectura(me);
  const buscador = useRef<HTMLInputElement>(null);
  const [cambiando, setCambiando] = useState(false);
  const salir = useMutation({
    mutationFn: cerrarSesion,
    // Al recargar no queda en memoria nada de la persona que sale.
    onSuccess: () => window.location.reload(),
  });

  // "/" enfoca el buscador, salvo que ya se esté escribiendo en un campo.
  useEffect(() => {
    function atajo(e: KeyboardEvent) {
      const activo = document.activeElement?.tagName ?? "";
      if (e.key !== "/" || e.ctrlKey || e.metaKey || e.altKey) return;
      if (["INPUT", "TEXTAREA", "SELECT"].includes(activo)) return;
      e.preventDefault();
      buscador.current?.focus();
    }
    document.addEventListener("keydown", atajo);
    return () => document.removeEventListener("keydown", atajo);
  }, []);

  return (
    <header className="top">
      <a className="brand" href="/" aria-label="Lanzadera, inicio">
        <span className="logo">
          <Icon nombre="grid" />
        </span>
        <span>
          Lanzadera<small>· Defensa y Seguridad</small>
        </span>
      </a>
      <search className="search">
        <form onSubmit={(e) => e.preventDefault()}>
          <label className="sr" htmlFor="busqueda">
            Buscar en todas las aplicaciones
          </label>
          <Icon nombre="search" tam="sm" />
          <input
            id="busqueda"
            ref={buscador}
            type="search"
            placeholder="Buscar en todas tus aplicaciones…"
            autoComplete="off"
            title="La búsqueda global llegará próximamente"
          />
          <span className="kb" aria-hidden="true">
            /
          </span>
        </form>
      </search>
      <span className="grow" />
      {bloqueado ? (
        <>
          <BotonBloqueado
            icono="catalog"
            nombre="Catálogo de aplicaciones"
            accion="pedir acceso a otras aplicaciones"
          />
          <BotonBloqueado
            icono="bulb"
            nombre="Proponer una mejora"
            accion="enviar propuestas de mejora"
          />
        </>
      ) : (
        <>
          <button
            className="iconbtn"
            type="button"
            disabled
            title="Catálogo de aplicaciones · Próximamente"
          >
            <Icon nombre="catalog" />
            <span className="sr">Catálogo de aplicaciones (próximamente)</span>
          </button>
          <button
            className="iconbtn"
            type="button"
            disabled
            title="Proponer una mejora · Próximamente"
          >
            <Icon nombre="bulb" />
            <span className="sr">Proponer una mejora (próximamente)</span>
          </button>
        </>
      )}
      <Avisos />
      <div className="me">
        <span className="av" aria-hidden="true">
          {iniciales(me.usuario.nombre)}
        </span>
        <div className="me-datos">
          <b>{me.usuario.nombre}</b>
          <span>{me.usuario.cargo}</span>
        </div>
        {/* Viendo o actuando como otra persona no se cambia ninguna contraseña. */}
        {!me.suplantacion && (
          <button
            className="iconbtn"
            type="button"
            onClick={() => setCambiando(true)}
            title="Cambiar contraseña"
          >
            <Icon nombre="lock" />
            <span className="sr">Cambiar contraseña</span>
          </button>
        )}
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
      </div>
      {cambiando && <CambiarContrasena onCerrar={() => setCambiando(false)} />}
    </header>
  );
}
