import { useMutation } from "@tanstack/react-query";
import { ErrorApi } from "./api";
import { descargar } from "./descarga";
import { Icon } from "./Icon";
import { SesionCaducada } from "./SesionCaducada";

/** El botón de exportar y, aparte, lo que se dice si falla. */
export function useExportarExcel(pedir: () => Promise<{ blob: Blob; nombre: string }>) {
  const { mutate, isPending, error } = useMutation({
    mutationFn: pedir,
    onSuccess: ({ blob, nombre }) => descargar(blob, nombre),
  });
  const { estado, texto } = error instanceof ErrorApi ? error : {};
  const boton = (hayFilas: boolean) => (
    <button
      type="button"
      className="btn"
      disabled={isPending || !hayFilas}
      onClick={() => mutate()}
    >
      <Icon nombre="file" />
      {isPending ? "Exportando…" : "Exportar a Excel"}
    </button>
  );
  const aviso =
    estado === 401 ? (
      <SesionCaducada />
    ) : (
      error && (
        <p className="note red" role="alert">
          <b>
            {estado === 400 && texto ? texto : "No se ha podido exportar. Vuelva a intentarlo."}
          </b>
        </p>
      )
    );
  return { boton, aviso };
}
