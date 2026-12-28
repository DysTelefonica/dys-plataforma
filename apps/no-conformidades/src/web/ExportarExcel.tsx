import { useMutation } from "@tanstack/react-query";
import { ErrorApi } from "./api";
import { descargar } from "./descarga";
import { Icon } from "./Icon";
import { SesionCaducada } from "./SesionCaducada";

type Pedir = () => Promise<{ blob: Blob; nombre: string }>;
type Textos = { boton: string; haciendo: string; fallo: string };

/** Un botón que descarga un fichero y, aparte, lo que se dice si falla. */
function useBotonDescarga(pedir: Pedir, textos: Textos) {
  const { mutate, isPending, error } = useMutation({
    mutationFn: pedir,
    onSuccess: ({ blob, nombre }) => descargar(blob, nombre),
  });
  const { estado, texto } = error instanceof ErrorApi ? error : {};
  const boton = (hayFilas = true) => (
    <button
      type="button"
      className="btn"
      disabled={isPending || !hayFilas}
      onClick={() => mutate()}
    >
      <Icon nombre="file" />
      {isPending ? textos.haciendo : textos.boton}
    </button>
  );
  const aviso =
    estado === 401 ? (
      <SesionCaducada />
    ) : (
      error && (
        <p className="note red" role="alert">
          <b>
            {(estado === 400 || estado === 404 || estado === 503) && texto ? texto : textos.fallo}
          </b>
        </p>
      )
    );
  return { boton, aviso };
}

export const useExportarExcel = (pedir: Pedir) =>
  useBotonDescarga(pedir, {
    boton: "Exportar a Excel",
    haciendo: "Exportando…",
    fallo: "No se ha podido exportar. Vuelva a intentarlo.",
  });
export const useInformeWord = (pedir: Pedir) =>
  useBotonDescarga(pedir, {
    boton: "Informe Word",
    haciendo: "Preparando…",
    fallo: "No se ha podido preparar el informe. Vuelva a intentarlo.",
  });
