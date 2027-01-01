import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { ApiError, fetchPermisosLectura } from "./api";
import { ListaDeDatos } from "./DatosFicha";
import { Dialogo } from "./Dialogo";
import { permisosLegibles } from "./ficha";
import { Icon } from "./Icon";
import { explicacionPermisos } from "./personas-lista";

type Props = { persona: { id: number; nombre: string }; sinCuenta?: boolean };

function DialogoPermisosLectura({
  persona,
  sinCuenta = false,
  onCerrar,
}: Props & { onCerrar: () => void }) {
  const permisos = useQuery({
    queryKey: ["permisos-lectura", sinCuenta, persona.id],
    queryFn: () => fetchPermisosLectura(persona.id, sinCuenta),
    gcTime: 0,
  });
  const explicacion = permisos.data && explicacionPermisos(permisos.data, sinCuenta);
  return (
    <Dialogo
      icono="lock"
      titulo={`Permisos de ${persona.nombre}`}
      descripcion="Son de solo lectura: desde aquí no se pueden cambiar."
      onCerrar={onCerrar}
    >
      <div className="db">
        {permisos.isPending && <p className="hint">Cargando…</p>}
        {permisos.isError && (
          <p className="err" role="alert">
            {permisos.error instanceof ApiError
              ? permisos.error.message
              : "No se han podido cargar los permisos."}
          </p>
        )}
        {permisos.data && (
          <>
            {explicacion && (
              <p className="note" style={{ marginBottom: 14 }}>
                {explicacion}
              </p>
            )}
            <ListaDeDatos
              filas={permisos.data.aplicaciones.map((a) => ({
                etiqueta: a.nombre,
                valor: permisosLegibles(a.permisos),
              }))}
            />
          </>
        )}
      </div>
      <div className="dfoot">
        <button className="btn" type="button" onClick={onCerrar}>
          Cerrar
        </button>
      </div>
    </Dialogo>
  );
}

/** El botón «Permisos» de quien no se le pueden cambiar: los enseña guardados, sin casillas ni nada que guardar. */
export function BotonPermisosLectura({ persona, sinCuenta }: Props) {
  const [abierto, setAbierto] = useState(false);
  return (
    <>
      <div className="vwrap">
        <button className="btn sm" type="button" onClick={() => setAbierto(true)}>
          <Icon nombre="users" />
          Permisos<span className="sr"> de {persona.nombre}</span>
        </button>
      </div>
      {abierto && (
        <DialogoPermisosLectura
          persona={persona}
          sinCuenta={sinCuenta}
          onCerrar={() => setAbierto(false)}
        />
      )}
    </>
  );
}
