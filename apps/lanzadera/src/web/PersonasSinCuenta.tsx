import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useRef, useState } from "react";
import type { FichaPersona, PersonaSinCuenta } from "../shared/personas";
import { ApiError, fetchFichaSinCuenta, reactivarSinCuenta } from "./api";
import { DatosFicha } from "./DatosFicha";
import { Dialogo } from "./Dialogo";
import { preguntaReactivar } from "./editar";
import { Icon } from "./Icon";
import { BotonPermisosLectura } from "./PermisosLectura";
import { DialogoConfirmar } from "./Personas";
import { iniciales } from "./personas-lista";
import { ReactivarConBaja } from "./ReactivarConBaja";

/** La ficha de una persona que solo está en Access: solo ofrece reactivarla. */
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
  const queryClient = useQueryClient();
  const cerrar = useRef<HTMLButtonElement>(null);
  // La ficha que enseña la confirmación: es la que el servidor comprueba, aunque por debajo se refresque otra.
  const [vista, setVista] = useState<FichaPersona | null>(null);
  const refrescarFicha = () =>
    queryClient.invalidateQueries({ queryKey: ["ficha-sin-cuenta", persona.id] });
  const reactivar = useMutation({
    mutationFn: (anterior: FichaPersona) => reactivarSinCuenta(persona.id, anterior),
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["personas"] }),
        refrescarFicha(),
      ]);
      // «Reactivar» ya no está: el foco no se pierde.
      cerrar.current?.focus();
    },
    onError: refrescarFicha,
  });
  // Tras un rechazo la lista puede estar anticuada. Se refresca al cerrar: antes, su fila podría irse con el mensaje.
  const cerrarFicha = () => {
    if (reactivar.isError) void queryClient.invalidateQueries({ queryKey: ["personas"] });
    onCerrar();
  };
  return (
    <Dialogo
      icono="file"
      titulo={`Ficha de ${persona.nombre}`}
      descripcion="Esta persona figura en la Lanzadera de Access, pero no tiene cuenta en la web: sus datos son de solo lectura."
      onCerrar={cerrarFicha}
    >
      <div className="db">
        <p className="hint" role="status">
          {reactivar.isSuccess ? "Persona reactivada." : ""}
        </p>
        {ficha.isPending && <p className="hint">Cargando…</p>}
        {reactivar.isError && (
          <p className="err" role="alert">
            {reactivar.error instanceof ApiError
              ? reactivar.error.message
              : "No se ha podido reactivar a esta persona. Inténtelo de nuevo."}
          </p>
        )}
        {ficha.isError && !reactivar.isError && (
          <p className="err" role="alert">
            {ficha.error instanceof ApiError
              ? ficha.error.message
              : "No se ha podido cargar la ficha."}
          </p>
        )}
        {ficha.data && <DatosFicha ficha={ficha.data} />}
      </div>
      <div className="dfoot">
        <button className="btn" type="button" ref={cerrar} onClick={cerrarFicha}>
          Cerrar
        </button>
        {ficha.data && !ficha.data.activado && (
          <button
            className="btn pri"
            type="button"
            disabled={reactivar.isPending}
            aria-busy={reactivar.isPending}
            onClick={() => setVista(ficha.data)}
          >
            Reactivar
          </button>
        )}
      </div>
      {vista && (
        <DialogoConfirmar
          titulo="Confirmar el cambio"
          descripcion={`${preguntaReactivar(persona.nombre)} Entrará solo en la Lanzadera de Access hasta que se le cree una cuenta en la web.`}
          etiquetaSi="Sí, reactivar"
          enviando={reactivar.isPending}
          onConfirmar={() => {
            setVista(null);
            reactivar.mutate(vista);
          }}
          onCerrar={() => setVista(null)}
        >
          {vista.fechaBaja && (
            <ReactivarConBaja
              baja={{ fechaBaja: vista.fechaBaja, fechaBloqueo: vista.fechaBloqueo }}
            />
          )}
        </DialogoConfirmar>
      )}
    </Dialogo>
  );
}

/** Las filas de la tabla de personas con quienes están en Access y no tienen cuenta: la ficha, desde la que se reactiva, y los permisos, solo para verlos. */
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
