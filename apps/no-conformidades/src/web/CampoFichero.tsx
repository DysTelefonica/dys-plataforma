import { EXTENSIONES_DOCUMENTO, MAX_BYTES_DOCUMENTO } from "../shared/documentos-proyecto";
import { ErrorCampo, idDe, idError, Obligatorio } from "./NuevaCampos";

const ADMITE = `Se admiten: ${EXTENSIONES_DOCUMENTO.join(", ")}. Tamaño máximo: ${MAX_BYTES_DOCUMENTO / 1024 / 1024} MB.`;

/** Un fichero, con lo que se admite a la vista antes de elegirlo. */
export function CampoFichero({
  campo,
  etiqueta,
  ayuda,
  error,
  elegir,
}: {
  campo: string;
  etiqueta: string;
  ayuda?: string;
  error: string | undefined;
  elegir: (fichero: File | undefined) => void;
}) {
  const id = idDe(campo);
  return (
    <div className="fld">
      <label htmlFor={id}>
        {etiqueta} <Obligatorio />
      </label>
      <input
        id={id}
        type="file"
        required
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? `${idError(campo)} ${id}-ayuda` : `${id}-ayuda`}
        onChange={(e) => elegir(e.target.files?.[0])}
      />
      <span className="hint" id={`${id}-ayuda`}>
        {ayuda && `${ayuda} `}
        {ADMITE}
      </span>
      <ErrorCampo campo={campo} errores={{ [campo]: error }} />
    </div>
  );
}
