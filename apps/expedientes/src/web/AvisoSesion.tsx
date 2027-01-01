import { useState } from "react";
import type { Me } from "../shared/auth";
import { ApiError } from "./api";

/** En lugar de la aplicación, cuando no se ha podido saber quién entra. */
export function SinEntrar({ error }: { error: Error }) {
  if (!(error instanceof ApiError) || error.status >= 500) {
    return <p className="cargando">Servidor no disponible</p>;
  }
  return (
    <main id="main" className="cargando">
      <h1>No ha podido entrar en Expedientes</h1>
      <p>
        {error.status === 401
          ? "No se ha podido comprobar su sesión. Vuelva a la Lanzadera y entre de nuevo; si se repite, avise a quien administra la aplicación."
          : error.message}
      </p>
      <a href="/">Volver a la Lanzadera</a>
    </main>
  );
}

/**
 * Aviso fijo cuando la sesión caduca o cambia la persona (empieza, termina o cambia una suplantación) con la
 * página abierta. Nunca se recarga sola: puede haber algo escrito que copiar antes.
 */
export function AvisoSesion({ usuario, caducada }: { usuario: Me["usuario"]; caducada: boolean }) {
  const [inicial] = useState(usuario.id);
  if (!caducada && usuario.id === inicial) return null;
  return (
    <div className="aviso-sesion" role="alert">
      <p>
        {caducada
          ? "La sesión ha caducado. Copie lo que no haya guardado y recargue la página."
          : `Ahora está en Expedientes como ${usuario.nombre}. Copie lo que no haya guardado y recargue la página.`}
      </p>
      <button className="btn pri" type="button" onClick={() => window.location.reload()}>
        Recargar
      </button>
    </div>
  );
}
