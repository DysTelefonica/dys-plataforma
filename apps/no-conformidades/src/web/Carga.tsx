import { ErrorApi } from "./api";
import { SesionCaducada } from "./SesionCaducada";

/** Lo que se lee mientras no llega lo que enseña una pantalla, o si no llega. Lo que ya hay en ella se queda. */
export function Carga({
  consulta: { data, error, refetch },
  caducada,
  fallo,
}: {
  consulta: { data: unknown; error: unknown; refetch: () => unknown };
  caducada: boolean;
  /** Lo que se dice si no llega. */
  fallo: string;
}) {
  const { estado, texto } = error instanceof ErrorApi ? error : {};
  if (caducada || estado === 401) return <SesionCaducada />;
  if (!error) return !data && <p role="status">Cargando…</p>;
  return (
    <p className="note red" role="alert">
      <b>{estado === 503 && texto ? texto : fallo}</b>{" "}
      <button type="button" className="btn" onClick={() => void refetch()}>
        Reintentar
      </button>
    </p>
  );
}
