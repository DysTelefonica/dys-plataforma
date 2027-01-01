import { useMutation } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { ErrorApi, fetchDocumento } from "./api";
import { SesionCaducada } from "./SesionCaducada";

function guardar({ blob, nombre }: { blob: Blob; nombre: string }) {
  const url = URL.createObjectURL(blob);
  const enlace = document.createElement("a");
  enlace.href = url;
  enlace.download = nombre;
  enlace.click();
  URL.revokeObjectURL(url);
}

type Props = {
  ruta: string;
  /** There is nothing to save. */
  disabled?: boolean;
  children: ReactNode;
};

/** Saves a document of the API. If it cannot, it says why here: the page stays and no file is saved. */
export function Descargar({ ruta, disabled, children }: Props) {
  const { mutate, isPending, error } = useMutation({
    mutationFn: () => fetchDocumento(ruta),
    onSuccess: guardar,
    // Without connection it fails and says so, instead of downloading by itself later.
    networkMode: "always",
  });
  const { estado, texto } = error instanceof ErrorApi ? error : {};
  return (
    <>
      <button
        type="button"
        className="descarga"
        disabled={disabled}
        // While it is saving, not `disabled`, which would lose the focus.
        aria-disabled={isPending}
        onClick={() => isPending || mutate()}
      >
        {children}
        {isPending && " (descargando…)"}
      </button>
      {estado === 401 ? (
        <SesionCaducada />
      ) : (
        error && (
          <p className="note red" role="alert">
            {texto ?? "No se ha podido descargar el documento. Vuelva a intentarlo."}
          </p>
        )
      )}
    </>
  );
}
