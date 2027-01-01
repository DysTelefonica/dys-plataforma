import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import type { PersonaSinCuenta } from "../shared/personas";
import { ApiError, fetchFichaSinCuenta } from "./api";
import { DatosFicha } from "./DatosFicha";
import { Dialogo } from "./Dialogo";
import { Icon } from "./Icon";
import { BotonPermisosLectura } from "./PermisosLectura";
import { iniciales } from "./personas-lista";

/** La ficha de una persona que solo está en Access: no ofrece ningún cambio. */
function DialogoFichaSinCuenta({
  persona,
  onCerrar,
}: {
  persona: PersonaSinCuenta;
  onCerrar: () => void;
}) {
  const ficha = useQuery({
    queryKey: ["ficha-sin-cuenta", persona.id],
    queryFn: () => fetchFichaSinCuenta(persona.id),
    gcTime: 0,
  });
  return (
    <Dialogo
      icono="file"
      titulo={`Ficha de ${persona.nombre}`}
      descripcion="Esta persona figura en la Lanzadera de Access, pero no tiene cuenta en la web: sus datos son de solo lectura."
      onCerrar={onCerrar}
    >
      <div className="db">
        {ficha.isPending && <p className="hint">Cargando…</p>}
        {ficha.isError && (
          <p className="err" role="alert">
            {ficha.error instanceof ApiError
              ? ficha.error.message
              : "No se ha podido cargar la ficha."}
          </p>
        )}
        {ficha.data && <DatosFicha ficha={ficha.data} />}
      </div>
      <div className="dfoot">
        <button className="btn" type="button" onClick={onCerrar}>
          Cerrar
        </button>
      </div>
    </Dialogo>
  );
}

/** Las filas de la tabla de personas con quienes están en Access y no tienen cuenta: la ficha y los permisos, solo para verlos. */
export function FilasSinCuenta({ personas }: { personas: PersonaSinCuenta[] }) {
  const [conFicha, setConFicha] = useState<PersonaSinCuenta | null>(null);
  return personas.map((p) => (
    <tr key={`access-${p.id}`}>
      <td data-l="Persona">
        <div className="nm2">
          <span className={p.esAdmin ? "pav adm" : "pav"} aria-hidden="true">
            {iniciales(p.nombre)}
          </span>
          <span>
            <b>{p.nombre}</b>
            <small>{p.email || "Sin correo"}</small>
          </span>
        </div>
      </td>
      <td data-l="Rol">
        {p.esAdmin ? (
          <span className="badge b-vio">Administrador global</span>
        ) : (
          <span className="badge b-gry">Persona usuaria</span>
        )}
        {!p.activa && <span className="badge b-amb">Desactivada</span>}
        <span className="badge b-gry">Sin cuenta en la web</span>
      </td>
      <td className="r" data-l="Acciones">
        <div className="acciones">
          <div className="vwrap">
            <button className="btn sm" type="button" onClick={() => setConFicha(p)}>
              <Icon nombre="file" />
              Ficha<span className="sr"> de {p.nombre}</span>
            </button>
          </div>
          <BotonPermisosLectura persona={p} sinCuenta />
        </div>
        {conFicha?.id === p.id && (
          <DialogoFichaSinCuenta persona={p} onCerrar={() => setConFicha(null)} />
        )}
      </td>
    </tr>
  ));
}
