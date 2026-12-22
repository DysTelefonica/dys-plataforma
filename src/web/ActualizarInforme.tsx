import { useMutation, useQuery } from "@tanstack/react-query";
import { esTramitador } from "../shared/perfil";
import { ApiError, actualizarInforme, fetchMe } from "./api";
import { Icon } from "./Icon";

export const TEXTO_INFORME = "Datos del expediente actualizados para el informe.";

/**
 * «Actualizar para informe» (EXP-074, `ComandoActualizarCompleto`, Form_FormExpediente.cls:10-31): solo tramitadoras, y
 * no en «Ver como» (la suplantación de solo lectura no escribe); «Actuar como» exige su confirmación.
 */
export function ActualizarInforme({ expediente }: { expediente: number }) {
  const me = useQuery({ queryKey: ["me"], queryFn: fetchMe, retry: false, staleTime: 60_000 });
  const modo = me.data?.suplantacion?.modo;
  const puede = !!me.data && esTramitador(me.data.perfil) && modo !== "ver";
  const actualizar = useMutation({
    mutationFn: () => actualizarInforme(expediente, modo === "actuar"),
  });
  if (!puede) return null;
  return (
    <>
      <button
        type="button"
        className="btn"
        disabled={actualizar.isPending}
        onClick={() => actualizar.mutate()}
      >
        <Icon nombre="reset" tam="sm" /> Actualizar para informe
      </button>
      {actualizar.isSuccess && (
        <p className="ph-sub" role="status">
          {TEXTO_INFORME}
        </p>
      )}
      {actualizar.isError && (
        <p className="err" role="alert">
          {actualizar.error instanceof ApiError
            ? actualizar.error.message
            : "No se ha podido actualizar el expediente. Inténtelo de nuevo."}
        </p>
      )}
    </>
  );
}
