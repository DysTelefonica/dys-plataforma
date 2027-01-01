import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import type { Me } from "../shared/auth";
import { ApiError, fetchPerfil } from "./api";
import { CambiarContrasena } from "./CambiarContrasena";
import { DatosFicha } from "./DatosFicha";
import { permisosLegibles } from "./ficha";
import { Icon } from "./Icon";

/** «Mi perfil»: los datos y los permisos de la persona que se ve, bloqueados. Con «Ver como», los de esa persona. */
export function Perfil({ me }: { me: Me }) {
  // Cada persona vista tiene su propia entrada: al empezar o terminar una suplantación no se reutiliza la anterior.
  const perfil = useQuery({
    queryKey: ["perfil", me.usuario.id],
    queryFn: fetchPerfil,
    gcTime: 0,
  });
  const [cambiando, setCambiando] = useState(false);

  return (
    <>
      <div className="pagehd">
        <div>
          <p className="eyebrow">Mi cuenta</p>
          <h1>Mi perfil</h1>
          <p>
            <Icon nombre="lock" tam="sm" /> Los datos se muestran bloqueados para que no se puedan
            editar.
          </p>
        </div>
        {/* Viendo o actuando como otra persona no se cambia ninguna contraseña. */}
        {!me.suplantacion && (
          <button className="btn" type="button" onClick={() => setCambiando(true)}>
            <Icon nombre="lock" />
            Cambiar contraseña
          </button>
        )}
      </div>
      {cambiando && <CambiarContrasena onCerrar={() => setCambiando(false)} />}
      {perfil.isPending && <p className="hint">Cargando…</p>}
      {perfil.isError && (
        <p className="degbox" role="alert">
          <Icon nombre="alert" />
          <span>
            {perfil.error instanceof ApiError
              ? perfil.error.message
              : "No se ha podido cargar el perfil."}
          </span>
        </p>
      )}
      {perfil.data && (
        <>
          <section className="card panel" aria-labelledby="perfil-datos">
            <h2 id="perfil-datos" className="sr">
              Datos personales
            </h2>
            <DatosFicha ficha={perfil.data} propia />
          </section>
          <section className="card panel" aria-labelledby="perfil-permisos">
            <h2 id="perfil-permisos" className="ficha-titulo">
              Permisos por aplicación
            </h2>
            {perfil.data.administrador && (
              <p className="hint">
                Tiene la administración global: ve todas las aplicaciones, tenga o no permisos
                guardados en ellas.
              </p>
            )}
            <div className="tblw">
              <table className="tbl">
                <caption className="sr">Permisos por aplicación</caption>
                <thead>
                  <tr>
                    <th scope="col">Aplicación</th>
                    <th scope="col">Permisos</th>
                  </tr>
                </thead>
                <tbody>
                  {perfil.data.aplicaciones.map((a) => (
                    <tr key={a.clave}>
                      <td data-l="Aplicación">{a.nombre}</td>
                      <td data-l="Permisos">{permisosLegibles(a.permisos)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        </>
      )}
    </>
  );
}
